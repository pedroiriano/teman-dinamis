const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { base32, otp } = require('./smoke-drafts.cjs');

function docker(args, input) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', timeout: 45000, windowsHide: true });
  if (result.status !== 0) {
    const detail = result.stderr?.trim().split(/\r?\n/).at(-1)?.replace(/[a-f0-9]{32,}/gi, '[disamarkan]');
    throw Error(`Docker ${args[0]} gagal pada fixture akses sistem${detail ? ' · ' + detail : ''}`);
  }
  return result.stdout.trim();
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function eventually(check) {
  for (let attempt = 0; attempt < 35; attempt++) {
    if (await check().catch(() => false)) return;
    await pause(350);
  }
  throw Error('Layanan fixture akses sistem belum siap');
}

function fromBase32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...value].map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
}

async function main() {
  const name = 'td-system-access-' + randomUUID().slice(0, 10);
  const postgres = name + '-pg', iam = name + '-iam';
  const dir = mkdtempSync(resolve('.local', 'system-access-'));
  const secretNames = ['admin', 'runtime', 'mfa', 'key', 'profile'];
  const fixtureSecrets = Object.fromEntries(secretNames.map((key) => [key, randomBytes(32).toString('hex')]));
  for (const [key, value] of Object.entries(fixtureSecrets)) writeFileSync(join(dir, key), value);
  const secretMount = ['--mount', `type=bind,source=${dir},target=/fixture,readonly`];
  const entityA = randomUUID(), entityB = randomUUID(), futureEntity = randomUUID();
  const pgImage = 'teman-dinamis-postgres:18.7-alpine';
  const iamImage = 'teman-dinamis-iam:local';
  const origin = 'http://127.0.0.1:18080';
  const first = {};
  try {
    docker(['network', 'create', name]);
    first.network = true;
    docker(['run', '--pull=never', '-d', '--name', postgres, '--network', name, '--network-alias', 'postgres',
      '--tmpfs', '/var/lib/postgresql:mode=0711', ...secretMount, '--mount',
      `type=bind,source=${resolve('services/iam-rbac-service/migrations')},target=/migrations,readonly`,
      '-e', 'POSTGRES_DB=teman_dinamis', '-e', 'POSTGRES_USER=teman_admin',
      '-e', 'POSTGRES_PASSWORD_FILE=/fixture/admin',
      '-e', 'POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=en-US --locale=C.UTF-8', pgImage]);
    first.postgres = true;
    const psql = ['exec', '-i', postgres, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'teman_admin', '-d', 'teman_dinamis'];
    await eventually(async () => {
      docker(['exec', postgres, 'pg_isready', '-h', '127.0.0.1', '-U', 'teman_admin']);
      return true;
    });
    // The isolated database has no access to the application's project volume.
    docker(['exec', postgres, 'sh', '-ec', 'export IAM_DB_PASSWORD=$(cat /fixture/runtime); psql -Xq -v ON_ERROR_STOP=1 -U teman_admin -d teman_dinamis ' +
      '$(for file in /migrations/[0-9]*.sql; do printf -- "-f %s " "$file"; done)']);
    const names = ['bootstrap', 'scoped', 'new-system', 'second-system'];
    const actors = names.map((label) => ({ email: label + '@example.invalid', password: randomBytes(24).toString('hex'), totpSecret: base32(randomBytes(20)) }));
    const [bootstrap, scoped, system, second] = actors;
    const provision = (plan) => docker(['run', '--pull=never', '--rm', '-i', '--network', name, ...secretMount,
      '-e', 'IAM_ADMIN_PASSWORD_FILE=/fixture/admin', '-e', 'IAM_MFA_KEY_FILE=/fixture/mfa', iamImage, '-provision'], JSON.stringify(plan));
    provision({ accounts: [bootstrap, scoped], entities: [{ id: entityA, name: 'Dinas A', category: 'GOVERNMENT' },
      { id: entityB, name: 'Dinas B', category: 'GOVERNMENT' }],
      assignments: [{ email: bootstrap.email, entityId: entityA, role: 'ROLE_SUPER_ADMIN' },
        { email: bootstrap.email, entityId: entityB, role: 'ROLE_SUPER_ADMIN' },
        { email: scoped.email, entityId: entityA, role: 'ROLE_SUPER_ADMIN' }] });
    docker(['run', '--pull=never', '-d', '--name', iam, '--network', name, '-p', '127.0.0.1::8081', ...secretMount,
      '-e', 'IAM_DB_PASSWORD_FILE=/fixture/runtime', '-e', 'IAM_MFA_KEY_FILE=/fixture/mfa',
      '-e', 'IAM_FORM_KEY_FILE=/fixture/key', '-e', 'IAM_PROFILE_KEY_FILE=/fixture/profile', '-e', 'IAM_PUBLIC_ORIGIN=' + origin, iamImage]);
    first.iam = true;
    const base = 'http://' + docker(['port', iam, '8081/tcp']);
    await eventually(async () => (await fetch(base + '/health/ready', { signal: AbortSignal.timeout(1000) })).ok);
    const call = async (path, method = 'GET', body, actor) => {
      const reply = await fetch(base + path, {
        method, signal: AbortSignal.timeout(5000), headers: { Origin: origin, 'Content-Type': 'application/json', ...(actor?.cookie && { Cookie: actor.cookie }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: reply.status, data: await reply.json().catch(() => null), cookie: reply.headers.get('set-cookie') };
    };
    const login = async (actor) => {
      const logged = await call('/login', 'POST', { email: actor.email, password: actor.password, code: otp(fromBase32(actor.totpSecret)) });
      assert.equal(logged.status, 200, 'login dengan MFA fixture');
      actor.cookie = logged.cookie.split(';')[0];
    };
    const users = `/entities/${entityA}/rbac/users`;
    const createSystem = (actor, target) => call(users, 'POST', { email: target.email, password: target.password,
      full_name: 'Administrator sintetis', access: { mode: 'SYSTEM', role: 'ROLE_SUPER_ADMIN' } }, actor);
    await login(bootstrap);
    await login(scoped);
    assert.equal((await createSystem(scoped, system)).status, 403, 'admin satu entitas ditolak');
    if (process.argv.includes('--operator')) {
      const scopedID = docker(psql, `SELECT id FROM iam.accounts WHERE email='${scoped.email}';`);
      const bootstrapID = docker(psql, `SELECT id FROM iam.accounts WHERE email='${bootstrap.email}';`);
      assert.equal((await call(`/entities/${entityB}/access`, 'GET', undefined, scoped)).status, 403);
      assert.throws(() => provision({ BootstrapSystemAccountID: randomUUID() }), /requires an enabled existing Super Admin/);
      provision({ BootstrapSystemAccountID: scopedID });
      provision({ BootstrapSystemAccountID: scopedID });
      assert.throws(() => provision({ BootstrapSystemAccountID: bootstrapID }), /system bootstrap already completed/);
      assert.equal((await call(`/entities/${entityB}/access`, 'GET', undefined, scoped)).status, 200, 'operator memilih admin pertama secara eksplisit');
      assert.equal((await createSystem(scoped, system)).status, 201);
      console.log('PASS penetapan awal oleh operator, idempotensi, dan akses global pada sesi yang sama');
      return;
    }
    const granted = await createSystem(bootstrap, system);
    assert.equal(granted.status, 201, 'bootstrap dengan penugasan di semua entitas');
    assert.equal(granted.data.user.system_access, true);
    system.totpSecret = granted.data.mfa_secret;
    await login(system);
    const listed = await call('/entities', 'GET', undefined, system);
    assert.equal(listed.status, 200);
    assert.deepEqual(new Set(listed.data.map(({ id }) => id)), new Set([entityA, entityB]));
    assert.equal((await createSystem(bootstrap, second)).status, 403, 'bootstrap hanya dapat dipakai pertama kali');
    assert.equal((await call(`${users}/${granted.data.user.id}/status`, 'POST', { enabled: false }, scoped)).status, 403);
    assert.equal((await call(`${users}/${granted.data.user.id}/reset-mfa`, 'POST', {}, scoped)).status, 403, 'admin entitas tidak dapat mengambil alih MFA akun sistem');
    const revoke = `/entities/${entityA}/rbac/assignments?account_id=${granted.data.user.id}&role=ROLE_SUPER_ADMIN`;
    assert.equal((await call(revoke, 'DELETE', undefined, system)).status, 403, 'proyeksi global tidak dicabut per entitas');
    docker(psql, `INSERT INTO iam.entities(id,name) VALUES('${futureEntity}','Dinas baru');`);
    assert.equal((await call(`/entities/${futureEntity}/access`, 'GET', undefined, system)).status, 200, 'entitas baru memperoleh penugasan global');
    assert.equal((await call(`/entities/${futureEntity}/access`, 'GET', undefined, scoped)).status, 403);
    assert.equal((await createSystem(system, second)).status, 201, 'administrator global dapat menambahkan administrator global');
    docker(psql, `DELETE FROM iam.entities WHERE id='${futureEntity}';`);
    assert.equal((await call(`/entities/${futureEntity}/access`, 'GET', undefined, system)).status, 403, 'proyeksi entitas yang dihapus ikut dibersihkan');
    console.log('PASS API Akses Sistem, bootstrap, MFA, proteksi akun dan proyeksi entitas baru');
  } finally {
    if (first.iam) docker(['rm', '-f', iam]);
    if (first.postgres) docker(['rm', '-f', postgres]);
    if (first.network) docker(['network', 'rm', name]);
    for (const key of secretNames) unlinkSync(join(dir, key));
    rmdirSync(dir);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

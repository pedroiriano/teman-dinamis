const { spawnSync } = require('node:child_process');
const { randomBytes, randomUUID, createHmac } = require('node:crypto');
const { resolve } = require('node:path');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const port = process.env.TEMAN_DINAMIS_PORT || '18080';
const origin = 'http://127.0.0.1:' + port;
const composeVersion = readFileSync(resolve(__dirname, 'compose.version'), 'utf8').trim();
const composeBinary = resolve(__dirname, '..', '.local', 'tools', composeVersion, 'docker-compose' + (process.platform === 'win32' ? '.exe' : ''));
const makeID = () => randomUUID();
const fixture = {
  entity: makeID(), other: makeID(), unit1: makeID(), unit2: makeID(),
  hidden: makeID(), foreignUnit: makeID(),
};
const accounts = ['owner', 'creator', 'peer', 'manager', 'verifier'].map((role) => ({
  email: 'f21-' + role + '-' + makeID() + '@example.invalid',
  password: randomBytes(24).toString('hex'), secret: randomBytes(20), role,
}));
function base32(key) {
  const bits = [...key].map((n) => n.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{5}/g).map((part) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(part, 2)]).join('');
}
function otp(key) {
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const bytes = createHmac('sha1', key).update(step).digest();
  return ((bytes.readUInt32BE(bytes.at(-1) & 15) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
function compose(args, input) {
  const result = spawnSync(composeBinary, ['--file', 'compose.yaml', '--project-name', 'teman-dinamis', ...args],
    { input, encoding: 'utf8', windowsHide: true, timeout: 90000 });
  if (result.status !== 0) throw Error('Compose failed: ' + args[0]);
  return result.stdout.trim();
}
function query(sql) {
  return compose(['exec', '-T', 'postgres', 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
    '-U', 'teman_admin', '-d', 'teman_dinamis', '-c', sql]);
}
async function api(path, cookie = '', method = 'GET', body, from = origin) {
  const headers = { Origin: from };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(origin + path, { method, headers,
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const data = await response.json().catch(() => null);
  return { status: response.status, data, headers: response.headers };
}
function assertStatus(result, status, label) {
  assert.equal(result.status, status, label);
}
async function loginFixture(user) {
  // Hanya akun sintetis milik pengujian. Jangan mengubah limiter aplikasi
  // atau mengulang kredensial invalid; hormati 429 dan perbarui kode TOTP.
  for (let attempt = 0; attempt < 8; attempt++) {
    const result = await api('/api/iam/login', '', 'POST', {email:user.email,password:user.password,code:otp(user.secret)});
    if (result.status !== 429) return result;
    await new Promise(done => setTimeout(done, 6000));
  }
  throw Error('Anggaran tunggu rate limit fixture login habis.');
}
function drafts(entity = fixture.entity, unit = fixture.unit1, id = '') {
  return '/api/forms/entities/' + entity + '/drafts' + (id ? '/' + id : '') + '?unit=' + unit;
}
const content = (title = 'Survei sintetis') => ({
  title, field: { type: 'text_short', label: 'Nama panggilan', required: false },
});
async function main() {
  compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
    accounts: accounts.map(({email,password,secret}) => ({email,password,totpSecret:base32(secret)})),
    entities: [
      {id:fixture.entity,name:'F2.1 Instansi',category:'GOVERNMENT'},
      {id:fixture.other,name:'F2.1 Organisasi',category:'ORGANIZATION'},
      {id:fixture.hidden,name:'F2.1 Privat',category:'PERSONAL'},
    ],
    units: [
      {id:fixture.unit1,entityId:fixture.entity,name:'F2.1 Unit 1'},
      {id:fixture.unit2,entityId:fixture.entity,name:'F2.1 Unit 2'},
      {id:fixture.foreignUnit,entityId:fixture.other,name:'F2.1 Unit luar'},
    ],
    assignments: [
      {email:accounts[0].email,entityId:fixture.entity,role:'ROLE_ENTITY_OWNER'},
      {email:accounts[0].email,entityId:fixture.other,role:'ROLE_ENTITY_OWNER'},
      {email:accounts[1].email,entityId:fixture.entity,role:'ROLE_FORM_CREATOR'},
      {email:accounts[2].email,entityId:fixture.entity,role:'ROLE_FORM_CREATOR'},
      {email:accounts[3].email,entityId:fixture.entity,unitId:fixture.unit1,role:'ROLE_UNIT_MANAGER'},
      {email:accounts[4].email,entityId:fixture.entity,role:'ROLE_VERIFIER'},
    ],
  }));
  try {
    for (const user of accounts) {
      const result = await loginFixture(user);
      assertStatus(result, 200, 'login fixture');
      user.cookie = result.headers.get('set-cookie').split(';')[0];
    }
    const [owner, creator, peer, manager, verifier] = accounts;
    assertStatus(await api(drafts()), 401, 'anonymous read');
    assertStatus(await api('/api/iam/internal/entities/' + fixture.entity + '/form-access', owner.cookie), 404, 'internal route hidden');
    assertStatus(await api(drafts(), owner.cookie, 'POST', content(), 'https://cross-origin.example'), 403, 'CSRF create');
    assertStatus(await api(drafts(fixture.entity, fixture.foreignUnit), owner.cookie), 403, 'foreign unit');
    assertStatus(await api(drafts(fixture.hidden, ''), owner.cookie), 403, 'hidden entity');
    assert.deepEqual((await api(drafts(), verifier.cookie)).data.items, [], 'verifier sees only own or shared drafts');
    assertStatus(await api(drafts(fixture.entity, fixture.unit2), manager.cookie), 403, 'unit manager sibling denied');
    assertStatus(await api(drafts(), creator.cookie, 'POST', {...content(), created_by: makeID()}), 400, 'unknown fields rejected');
    assertStatus(await api(drafts(), creator.cookie, 'POST', {...content(),title:' '}), 422, 'empty title rejected');

    let response = await api(drafts(), creator.cookie, 'POST', content());
    assertStatus(response, 201, 'create draft');
    const first = response.data;
    assert.equal(first.revision, 1);
    assert.match(first.field.id, /^[0-9a-f-]{36}$/);
    assertStatus(await api(drafts(fixture.other, fixture.foreignUnit, first.id), owner.cookie), 404, 'draft foreign entity');
    assertStatus(await api(drafts(fixture.entity, fixture.unit2, first.id), owner.cookie), 404, 'draft sibling scope');
    assertStatus(await api(drafts(fixture.entity, fixture.unit1, first.id), peer.cookie), 404, 'peer creator cannot read');
    assert.equal((await api(drafts(), peer.cookie)).data.items.length, 0);
    assertStatus(await api(drafts(fixture.entity, fixture.unit1, first.id), peer.cookie, 'PUT',
      {title:'Hijack',revision:1,field:first.field}), 404, 'peer creator cannot update');

    const changed = {title:'Survei revisi',revision:1,field:{...first.field,label:'Nama pilihan',required:true}};
    const concurrency = await Promise.all([
      api(drafts(fixture.entity, fixture.unit1, first.id), creator.cookie, 'PUT', changed),
      api(drafts(fixture.entity, fixture.unit1, first.id), creator.cookie, 'PUT', changed),
    ]);
    assert.deepEqual(concurrency.map((item) => item.status).sort(), [200,409], 'one concurrent update commits');
    response = await api(drafts(fixture.entity, fixture.unit1, first.id), creator.cookie);
    assertStatus(response, 200, 'read persisted');
    assert.equal(response.data.revision, 2);
    assert.equal(response.data.title, changed.title);
    assert.equal(response.data.field.id, first.field.id);
    assert.equal(response.data.field.required, true);
    assertStatus(await api(drafts(fixture.entity, fixture.unit1, first.id), creator.cookie, 'PUT',
      {...changed,revision:2,field:{...first.field,id:makeID()}}), 422, 'field identity immutable');

    for (let i = 0; i < 21; i++) {
      assertStatus(await api(drafts(), creator.cookie, 'POST', content('Pagination '+i)),201,'page fixture');
    }
    const page1 = await api(drafts(), creator.cookie);
    assert.equal(page1.data.items.length, 20);
    assert(page1.data.next_cursor);
    const page2 = await api(drafts() + '&before=' + page1.data.next_cursor, creator.cookie);
    assert.equal(page2.data.items.length, 2);
    assert.equal(new Set([...page1.data.items,...page2.data.items].map((item)=>item.id)).size,22);
    const actor = query("SELECT id FROM iam.accounts WHERE email='" + creator.email + "'");
    const counts = query("SET ROLE form_runtime; SELECT count(*) FROM form_schema.drafts; BEGIN; " +
      "SELECT set_config('td.entity_id','" + fixture.entity + "',true); SELECT set_config('td.unit_id','" + fixture.unit1 +
      "',true); SELECT set_config('td.actor_id','" + actor + "',true); SELECT set_config('td.manage_all','false',true); " +
      "SELECT count(*) FROM form_schema.drafts; COMMIT; SELECT count(*) FROM form_schema.drafts;");
    assert.equal(counts.split(/\r?\n/).filter((item)=>/^\d+$/.test(item)).join(','),'0,22,0','RLS context reset');
    assert.equal(query("SELECT has_table_privilege('form_runtime','iam.accounts','SELECT')"),'f','no IAM schema reads');
    assert.equal(query("SELECT has_column_privilege('form_runtime','form_schema.drafts','created_by','UPDATE')"),'f');

    // Draf tetap tersimpan setelah proses layanan Form Schema dimulai ulang.
    compose(['restart','form-schema-service']);
    for (let attempt=0; attempt<30; attempt++) {
      response = await api(drafts(fixture.entity, fixture.unit1, first.id), creator.cookie);
      if(response.status===200) break;
      await new Promise(done=>setTimeout(done,1000));
    }
    assertStatus(response,200,'persistent after service restart');
    assert.equal(response.data.revision,2);

    compose(['run','--rm','-T','--no-deps','iam-admin'],JSON.stringify({
      revokeAssignments:[{email:creator.email,entityId:fixture.entity,role:'ROLE_FORM_CREATOR'}],
    }));
    assertStatus(await api(drafts(),creator.cookie),403,'revoked actor rejected');
    assert.equal(query("SELECT count(*) FROM form_schema.drafts WHERE entity_id='"+fixture.entity+"'"),'22');
    console.log('PASS draf persisten, konflik konkuren, ID stabil, CSRF, tenant/unit/pemilik, kursor, RLS dan pencabutan izin.');
  } finally {
    query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"','"+fixture.hidden+
        "'); DELETE FROM iam.accounts WHERE email IN ("+accounts.map(a=>"'"+a.email+"'").join(',')+
        "); DELETE FROM iam.units WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+
        "'); DELETE FROM iam.entities WHERE id IN ('"+fixture.entity+"','"+fixture.other+"','"+fixture.hidden+"'); COMMIT;");
  }
}
module.exports = {api, query, compose, composeBinary, otp, base32, accounts, fixture, drafts, content, origin, assertStatus, loginFixture};
if (require.main === module) main().catch((error)=>{console.error(error.message);process.exit(1);});

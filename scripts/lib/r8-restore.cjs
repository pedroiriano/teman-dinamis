const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { compose, composeBinary: binary, query } = require('../smoke-drafts.cjs');

const source = ['--file', 'compose.yaml', '--project-name', 'teman-dinamis', 'exec', '-T', 'postgres'];
const database = ['-U', 'teman_admin', '-d', 'teman_dinamis'];

function runDocker(args, input) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', windowsHide: true, timeout: 90000 });
  if (result.status !== 0) throw new Error('Restore fixture gagal pada Docker ' + args[0] + ': ' + (result.stderr || '').split(/\r?\n/, 1)[0]);
  return result.stdout.trim();
}

function streamDump(scratch) {
  // The compressed backup travels directly to the network-isolated container.
  // Its tmpfs owns the only backup copy. Never print or persist it on the host.
  const dump = spawn(binary, [...source, 'pg_dump', ...database, '-Fc'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  const receive = spawn('docker', ['exec', '-i', scratch, 'sh', '-c', 'umask 077; cat > /var/tmp/r8.dump'],
    { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  receive.stdin.on('error', () => dump.kill());
  dump.stdout.pipe(receive.stdin);
  const completed = (process) => new Promise((resolve, reject) => {
    process.once('error', reject);
    process.once('close', resolve);
  });
  const timeout = setTimeout(() => { dump.kill(); receive.kill(); }, 90000);
  return Promise.all([completed(dump), completed(receive)]).then((codes) => {
    assert.deepEqual(codes, [0, 0], 'aliran pg_dump ke tmpfs');
  }).finally(() => clearTimeout(timeout));
}

async function verifyRestore(quizForm, attendanceForm) {
  for (const id of [quizForm, attendanceForm]) assert.match(id, /^[0-9a-f-]{36}$/);
  const scratch = 'teman-dinamis-r8-restore-' + randomUUID();
  const container = compose(['ps', '-q', 'postgres']);
  const image = runDocker(['inspect', '--format', '{{.Image}}', container]);
  const tables = {
    responses: 'submission.responses', ledgers: 'submission.intake_ledger', grades: 'submission.response_grades',
    signatures: 'submission.attachment_assets', outbox: 'submission.response_outbox',
  };
  const sql = Object.entries(tables).map(([key, table]) => {
    // Delivery fields can advance independently during the backup window.
    const content = key === 'outbox' ? 'to_jsonb(t.id)::text || t.event_type || t.payload::text' : 'to_jsonb(t)::text';
    return `SELECT '${key}',count(*),md5(string_agg(md5(${content}),'' ORDER BY md5(${content})))
      FROM ${table} t WHERE form_id IN ('${quizForm}','${attendanceForm}')`;
  }).join(' UNION ALL ') + ' ORDER BY 1';
  const reference = query(sql);
  for (const line of reference.split(/\r?\n/)) assert.ok(Number(line.split('|')[1]) > 0, 'fixture lengkap untuk ' + line.split('|')[0]);
  const roles = query("SELECT format('CREATE ROLE %I NOLOGIN;', rolname) FROM pg_roles WHERE rolname ~ '^(iam|form|submission|analytics|notification)_' ORDER BY rolname");
  const started = performance.now();
  let created = false;
  try {
    runDocker(['run', '-d', '--name', scratch, '--network', 'none', '--tmpfs', '/var/lib/postgresql:rw,size=1024m',
      '--tmpfs', '/var/tmp:rw,size=512m', '--env', 'POSTGRES_HOST_AUTH_METHOD=trust', '--env', 'POSTGRES_USER=teman_admin',
      '--env', 'POSTGRES_DB=teman_dinamis', image, '-c', 'listen_addresses=']);
    created = true;
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        // PID 1 is the final server, while the entrypoint runs a temporary PostgreSQL first.
        runDocker(['exec', scratch, 'sh', '-c', 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U teman_admin -d teman_dinamis']);
        ready = true;
        break;
      } catch { await sleep(500); }
    }
    assert.ok(ready, 'PostgreSQL restore terisolasi siap');
    runDocker(['exec', '-i', scratch, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', ...database], roles);
    const snapshotTime = Date.now();
    await streamDump(scratch);
    runDocker(['exec', scratch, 'pg_restore', '--exit-on-error', '--single-transaction', ...database, '/var/tmp/r8.dump']);
    const restored = runDocker(['exec', scratch, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', ...database, '-c', sql]);
    assert.equal(restored.replaceAll('\r', ''), reference.replaceAll('\r', ''), 'fingerprint fixture restore harus identik');
    console.log(JSON.stringify({ restoreSeconds: Number(((performance.now() - started) / 1000).toFixed(2)),
      snapshotAgeSeconds: Number(((Date.now() - snapshotTime) / 1000).toFixed(2)), verified: Object.keys(tables) }));
    console.log('PASS restore database pada instance terpisah, termasuk byte aset privat, nilai, ledger dan outbox');
  } finally {
    if (created) runDocker(['rm', '-f', '-v', scratch]);
  }
}

module.exports = { verifyRestore };

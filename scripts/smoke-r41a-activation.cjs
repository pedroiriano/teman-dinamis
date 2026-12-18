const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query } = require('./smoke-drafts.cjs');
const portable = require('../services/form-schema-service/internal/schema/testdata/r32.json');

async function main() {
  const [owner] = accounts;
  const { entity, unit1, unit2 } = fixture;
  const base = '/api/forms/entities/' + entity;
  const request = (path, method = 'GET', body) => api(base + path + '?unit=' + unit1, owner.cookie, method, body);
  const probe = (command, mutate = {}, flags = [], extra = {}) => JSON.parse(compose(
    ['run', '--rm', '-T', '--no-deps', 'form-publisher', '-activation-probe', ...flags],
    JSON.stringify({ command_id: command, mutate, ...extra })));
  const command = (form) => query("SELECT id FROM form_schema.commands WHERE draft_id='" + form + "' ORDER BY sequence DESC LIMIT 1");
  const state = (form) => query("SELECT status||':'||sequence FROM submission.form_gates WHERE form_id='" + form + "'");
  const poll = async (check, label, timeout = 30000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await check()) return;
      await new Promise((done) => setTimeout(done, 500));
    }
    throw Error(label);
  };
  async function create(fields, title) {
    const result = await request('/drafts', 'POST', { title, fields });
    assertStatus(result, 201, 'buat formulir fixture');
    return result.data;
  }
  async function act(form, action) {
    const draft = (await request('/drafts/' + form)).data;
    const workflow = (await request('/drafts/' + form + '/workflow')).data.workflow;
    const result = await request('/drafts/' + form + '/workflow/' + action, 'POST', {
      revision: workflow.revision, draft_revision: draft.revision, request_id: randomUUID(),
    });
    assertStatus(result, 200, 'tindakan pemilik ' + action);
    return result.data.workflow;
  }
  const one = { id: randomUUID(), type: 'text_short', label: 'Sintetis', required: true };
  try {
    compose(['stop', 'form-publisher']);
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'R4.1a Transport Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Aktivasi' }, { id: unit2, entityId: entity, name: 'Unit Asing' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }],
    }));
    const login = await loginFixture(owner);
    assertStatus(login, 200, 'login fixture');
    owner.cookie = login.headers.get('set-cookie').split(';')[0];

    const form = await create([one], 'Aktivasi aktual');
    await act(form.id, 'publish');
    const original = command(form.id);
    assert.equal(probe(original, {}, [], { no_certificate: true }).code, 'Unavailable', 'mTLS menolak tanpa sertifikat');
    const wrongPeer = JSON.parse(compose(['run', '--rm', '-T', '--no-deps', 'form-publisher', '-material-probe'],
      JSON.stringify({ command_id: original })));
    assert.equal(wrongPeer.code, 'Unavailable', 'URI peer yang salah ditolak walau CA sama');
    assert.equal(probe(original, {}, ['-probe-deadline=1ns']).code, 'DeadlineExceeded', 'deadline transport');
    assert.equal(state(form.id), '', 'timeout sebelum kirim tidak mengaktifkan gerbang');
    const first = probe(original);
    assert.equal(first.code, 'OK', 'consumer pertama harus commit');
    assert.equal(state(form.id), 'PUBLISHED:1');
    assert.equal((await request('/drafts/' + form.id + '/workflow')).data.workflow.pending, true,
      'balasan consumer yang belum diterima publisher mempertahankan status tertunda');
    const replay = probe(original);
    assert.equal(replay.ack_digest, first.ack_digest, 'ACK identik setelah balasan pertama sengaja diabaikan');
    assert.equal(query("SELECT count(*) FROM submission.activation_ledger WHERE form_id='" + form.id + "'"), '1');
    assert.equal(probe(original, { version_hash: 'f'.repeat(64) }).code, 'AlreadyExists', 'ID sama dengan isi berbeda');
    assert.equal(probe(original, { unit_id: unit2 }).code, 'PermissionDenied', 'isolasi unit');
    assert.equal(probe(original, { entity_id: randomUUID() }).code, 'PermissionDenied', 'isolasi entitas');
    assert.equal(state(form.id), 'PUBLISHED:1');
    const gatewayID = compose(['ps', '-q', 'gateway']);
    compose(['restart', 'submission-engine-service']);
    compose(['up', '-d', '--force-recreate', '--no-deps', '--wait', '--wait-timeout', '60', 'form-schema-service']);
    await poll(() => request('/drafts/' + form.id).then((value) => value.status === 200).catch(() => false), 'Form Schema tidak pulih');
    assert.equal(compose(['ps', '-q', 'gateway']), gatewayID, 'gateway tetap sama setelah alamat Form Schema diperbarui');
    assert.equal(state(form.id), 'PUBLISHED:1', 'snapshot dan ledger bertahan setelah restart');
    compose(['start', 'form-publisher']);
    await poll(async () => !(await request('/drafts/' + form.id + '/workflow')).data.workflow.pending, 'ACK aktual tidak diterapkan');
    assert.equal((await request('/drafts/' + form.id + '/workflow')).data.workflow.effective_status, 'PUBLISHED');

    compose(['stop', 'submission-engine-service']);
    await act(form.id, 'close');
    const closing = command(form.id);
    await poll(() => query("SELECT last_error FROM form_schema.commands WHERE id='" + closing + "'") === 'UNAVAILABLE', 'retry tidak tercatat');
    assert.equal((await request('/drafts/' + form.id + '/workflow')).data.workflow.pending, true);
    assert.equal(state(form.id), 'PUBLISHED:1', 'consumer berhenti mempertahankan gerbang terdahulu');
    compose(['up', '-d', '--wait', '--wait-timeout', '60', 'submission-engine-service']);
    await poll(async () => !(await request('/drafts/' + form.id + '/workflow')).data.workflow.pending, 'retry sesudah restart gagal');
    assert.equal(state(form.id), 'CLOSED:2');
    assert.equal(probe(original).ack_digest, first.ack_digest, 'balasan duplikat lama tetap identik');
    assert.equal(state(form.id), 'CLOSED:2', 'balasan lama tidak membuka kembali');

    compose(['stop', 'form-publisher']);
    const outOfOrder = await create([{ ...one, id: randomUUID() }], 'Urutan terbalik');
    await act(outOfOrder.id, 'publish');
    const older = command(outOfOrder.id);
    await act(outOfOrder.id, 'archive');
    const newest = command(outOfOrder.id);
    assert.equal(probe(newest).code, 'OK', 'command terbaru melompati urutan terdahulu');
    assert.equal(probe(older).code, 'FailedPrecondition', 'urutan lama ditolak');
    assert.equal(state(outOfOrder.id), 'ARCHIVED:2');
    const empty = await create([{ ...one, id: randomUUID() }], 'Arsip tanpa versi');
    await act(empty.id, 'archive');
    assert.equal(probe(command(empty.id)).code, 'OK');
    assert.equal(state(empty.id), 'ARCHIVED:1');

    const v2 = await create(portable.suites.find((suite) => suite.name === 'linear-zero').fields, 'Profil dua');
    await act(v2.id, 'publish');
    assert.equal(probe(command(v2.id)).code, 'OK');
    const quiz = await create([{ ...one, id: randomUUID() }], 'Kuis privat');
    const privateConfig = { schema_version: 1, release_policy: 'MANUAL', visibility: { total_score: true },
      questions: [{ field_id: quiz.fields[0].id, strategy: 'AUTO', points: 1, text_match: 'EXACT',
        text_answers: ['kunci-privat-sintetis-r41a'], feedback: { general: 'umpan-balik-privat-r41a' } }] };
    assertStatus(await request('/drafts/' + quiz.id + '/quiz', 'PUT', { revision: 1, mode: 'QUIZ', config: privateConfig }), 200, 'kuis privat');
    await act(quiz.id, 'publish');
    assert.equal(probe(command(quiz.id)).code, 'OK', 'kanal privat kuis aktual');
    assert.equal(query("SELECT grading #>> '{questions,0,text_answers,0}' FROM submission.form_versions WHERE form_id='" + quiz.id + "'"),
      'kunci-privat-sintetis-r41a');
    assert.equal(query("SELECT projection::text LIKE '%kunci-privat-sintetis-r41a%' FROM submission.form_versions WHERE form_id='" + quiz.id + "'"), 'f');
    const blockID = randomUUID(), sectionID = randomUUID();
    const structured = await create([{ ...one, id: randomUUID() }], 'Profil tiga');
    const structuredContent = {
      title: structured.title, revision: 1, fields: structured.fields,
      metadata: { layout: { sections: [{ id: sectionID, title: 'Awal', items: [
        { id: structured.fields[0].id, kind: 'field' }, { id: blockID, kind: 'text', title: 'Keterangan' },
      ] }] } },
    };
    assertStatus(await request('/drafts/' + structured.id, 'PUT', structuredContent), 200, 'simpan profil tiga');
    await act(structured.id, 'publish');
    assert.equal(probe(command(structured.id)).code, 'OK');
    const matrixFields = Array.from({ length: 20 }, (_, index) => ({
      id: randomUUID(), type: 'matrix_grid', label: 'Matriks ' + (index + 1), required: false,
      rows: Array.from({ length: 100 }, () => ({ id: randomUUID(), label: 'R' })),
      columns: Array.from({ length: 100 }, () => ({ id: randomUUID(), label: 'C' })),
    }));
    assert(Buffer.byteLength(JSON.stringify({ title: 'Matriks besar', fields: matrixFields })) < 256 * 1024);
    const large = await create(matrixFields, 'Matriks besar');
    await act(large.id, 'publish');
    const largeCommand = command(large.id);
    const bytes = Number(query("SELECT octet_length(envelope::text) FROM form_schema.commands WHERE id='" + largeCommand + "'"));
    assert(bytes > 512 * 1024, 'fixture membuktikan ekspansi skema melebihi batas wire kecil');
    assert.equal(probe(largeCommand).code, 'OK', 'snapshot matriks besar harus dapat dipasang');
    console.log('PASS snapshot matriks besar, envelope ' + bytes + ' byte.');
    assert.equal(query("SELECT has_schema_privilege('form_runtime','submission','USAGE')"), 'f');
    assert.equal(query("SELECT has_schema_privilege('submission_runtime','form_schema','USAGE')"), 'f');
    compose(['start', 'form-publisher']);
    await poll(() => query("SELECT count(*) FROM form_schema.commands WHERE entity_id='" + entity + "' AND status='PENDING'") === '0',
      'publisher belum menyelesaikan command fixture');
    console.log('PASS R4.1a: gRPC/mTLS aktual, ACK durable, retry/restart, deduplikasi, urutan, scope, profil v1/v2/v3 dan material kuis privat.');
  } finally {
    // Bersihkan hanya data sintetis yang dibuat runner ini pada kedua pemilik.
    query("BEGIN; DELETE FROM submission.form_gates WHERE entity_id='" + entity +
      "'; DELETE FROM form_schema.drafts WHERE entity_id='" + entity +
      "'; DELETE FROM iam.accounts WHERE email='" + owner.email +
      "'; DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id='" + entity + "'; COMMIT;");
    compose(['up', '-d', '--wait', '--wait-timeout', '90', 'submission-engine-service', 'form-publisher']);
  }
}
main().catch((failure) => { console.error(failure.message); process.exitCode = 1; });

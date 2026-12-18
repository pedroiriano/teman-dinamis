const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query } = require('./smoke-drafts.cjs');
const { fields } = require('../services/form-schema-service/internal/schema/testdata/quiz-r34.json');

async function main() {
  const [owner, editor, viewer, admin, grader] = accounts;
  const { entity, unit1, unit2, other } = fixture;
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  const call = (path, actor = owner, method = 'GET', body, unit = unit1, scope = entity) =>
    api('/api/forms/entities/' + scope + path + '?unit=' + unit, actor.cookie, method, body);
  const feedback = 'umpan-balik-privat-sintetis-r34';
  const textKey = 'kunci-teks-privat-r34';
  const config = {
    schema_version: 1, release_policy: 'MANUAL',
    visibility: { total_score: true, item_points: false, incorrect_items: false, correct_answers: false, feedback: false },
    questions: [
      { field_id: fields[0].id, strategy: 'AUTO', points: 2, answer: fields[0].options[0].id, feedback: { correct: feedback } },
      { field_id: fields[2].id, strategy: 'AUTO', points: 3, text_answers: [textKey], text_match: 'EXACT', feedback: {} },
      { field_id: fields[3].id, strategy: 'MANUAL', points: 4, rubric: [{ label: 'Rubrik privat sintetis', points: 4 }], feedback: {} },
    ],
  };
  const safe = (body) => {
    const json = JSON.stringify(body);
    for (const marker of [feedback, textKey, 'Rubrik privat sintetis', '"text_answers"', '"release_policy"', '"rubric"']) {
      assert(!json.includes(marker), 'private marker leaked in public structure');
    }
  };
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: accounts.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R3.4 Kuis Sintetis', category: 'GOVERNMENT' }, { id: other, name: 'R3.4 Asing Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Kuis' }, { id: unit2, entityId: entity, name: 'Unit Asing' }],
      assignments: [...accounts.map(({ email }, index) => ({ email, entityId: entity, role: index === 3 ? 'ROLE_SUPER_ADMIN' : 'ROLE_FORM_CREATOR' })),
        { email: owner.email, entityId: other, role: 'ROLE_FORM_CREATOR' }],
    }));
    for (const actor of accounts) {
      const result = await loginFixture(actor);
      assertStatus(result, 200, 'login fixture');
      actor.cookie = result.headers.get('set-cookie').split(';')[0];
      actor.id = query("SELECT id FROM iam.accounts WHERE email='" + actor.email + "'");
    }
    const created = await call('/drafts', owner, 'POST', { title: 'Kuis sintetis', fields });
    assertStatus(created, 201, 'buat draf lama');
    const form = '/drafts/' + created.data.id;
    const getQuiz = () => call(form + '/quiz');
    const putQuiz = (revision, mode, settings = config, actor = owner) =>
      call(form + '/quiz', actor, 'PUT', { revision, mode, config: settings });
    const publish = async (revision) => {
      const workflow = (await call(form + '/workflow')).data.workflow;
      return call(form + '/workflow/publish', owner, 'POST',
        { revision: workflow.revision, draft_revision: revision, request_id: randomUUID() });
    };
    assert.equal((await getQuiz()).data.mode, 'FORM');
    for (const [actor, role, grading] of [[editor, 'EDIT', false], [viewer, 'VIEW', false], [grader, 'NONE', true]]) {
      assertStatus(await call(form + '/access/' + actor.id, owner, 'PUT', { revision: 0, access_role: role, grader: grading }), 200, 'grant sintetis');
    }
    assertStatus(await call(form + '/grading-access', grader), 200, 'penilai ditugaskan');
    for (const actor of [editor, viewer, admin, grader]) {
      assertStatus(await call(form + '/quiz', actor), 404, 'kunci hanya milik pemilik');
      assertStatus(await putQuiz(1, 'QUIZ', config, actor), 404, 'nonpemilik tidak mengubah kuis');
    }
    assertStatus(await call(form + '/quiz', owner, 'GET', undefined, unit2), 404, 'isolasi unit');
    assertStatus(await call(form + '/quiz', owner, 'GET', undefined, '', other), 404, 'isolasi entitas');
    const bad = structuredClone(config);
    bad.questions[0].answer = fields[1].options[0].id;
    assertStatus(await putQuiz(1, 'QUIZ', bad), 422, 'tolak kunci lintas pertanyaan');
    const concurrent = await Promise.all([putQuiz(1, 'QUIZ'), putQuiz(1, 'QUIZ')]);
    assert.deepEqual(concurrent.map((result) => result.status).sort(), [200, 409], 'CAS konfigurasi kuis');
    assert.deepEqual((await getQuiz()).data.config, config);
    const current = (await call(form)).data;
    assert.equal(current.revision, 2);
    assert.equal(current.metadata.mode, 'QUIZ');
    assertStatus(await call(form, editor, 'PUT', { title: current.title, revision: 2, fields: current.fields,
      metadata: { ...current.metadata, mode: 'FORM' } }), 422, 'mode tidak dapat diubah lewat API konten');
    assertStatus(await publish(2), 200, 'publikasikan konfigurasi privat');
    const oldVersion = (await call(form + '/versions/1')).data;
    const oldQuiz = (await call(form + '/versions/1/quiz')).data;
    assert.equal(oldQuiz.mode, 'QUIZ');
    assert.deepEqual(oldQuiz.config, config);
    const envelope = JSON.parse(query("SELECT envelope::text FROM form_schema.commands WHERE draft_id='" + created.data.id + "'"));
    assert.equal(envelope.projection.mode, 'QUIZ');
    safe(envelope);
    for (const path of [form, '/drafts', form + '/revisions/2', form + '/versions', form + '/versions/1']) {
      const response = await call(path, editor);
      assertStatus(response, 200, 'baca konten bersama');
      safe(response.data);
    }
    const comparison = await api('/api/forms/entities/' + entity + form + '/compare?unit=' + unit1 + '&from=1&to=1', editor.cookie);
    assertStatus(comparison, 200, 'perbandingan versi bersama');
    safe(comparison.data);
    for (const actor of [editor, viewer, admin, grader]) {
      assertStatus(await call(form + '/versions/1/quiz', actor), 404, 'kunci versi privat');
    }
    const tableCount = query("BEGIN; SET LOCAL ROLE form_runtime; SET LOCAL td.actor_id='" + editor.id +
      "'; SET LOCAL td.entity_id='" + entity + "'; SET LOCAL td.unit_id='" + unit1 +
      "'; SELECT count(*) FROM form_schema.quiz_revisions; ROLLBACK;");
    assert.equal(tableCount, '0', 'RLS menyembunyikan tabel privat dari editor');
    assert.equal(query("SELECT has_table_privilege('form_runtime','form_schema.quiz_revisions','UPDATE')"), 'f');
    const altered = await call(form, editor, 'PUT', { title: 'Label baru', revision: 2, fields: current.fields,
      metadata: { description: 'Sunting bersama' } });
    assertStatus(altered, 200, 'edit konten tanpa akses kunci');
    assert.equal(altered.data.metadata.mode, 'QUIZ');
    assert.deepEqual((await getQuiz()).data.config, config);
    const fieldsWithoutText = altered.data.fields.filter((field) => field.id !== fields[2].id);
    const stale = await call(form, editor, 'PUT', { title: 'Hapus pertanyaan', revision: 3, fields: fieldsWithoutText });
    assertStatus(stale, 200, 'edit tidak menjadi oracle kunci');
    assert((await getQuiz()).data.validation_error, 'pemilik melihat konfigurasi yang perlu diperbaiki');
    assertStatus(await publish(4), 409, 'publikasi kedua menunggu ACK teknis');
    const unqueued = await call('/drafts', owner, 'POST', { title: 'Kuis tanpa command', fields });
    assertStatus(unqueued, 201, 'buat kuis terisolasi');
    const unqueuedForm = '/drafts/' + unqueued.data.id;
    assertStatus(await call(unqueuedForm + '/quiz', owner, 'PUT', { revision: 1, mode: 'QUIZ', config }), 200, 'konfigurasi kuis terisolasi');
    assertStatus(await call(unqueuedForm, owner, 'PUT', { revision: 2, title: 'Konten berubah', fields: fieldsWithoutText }), 200, 'ubah skema kunci');
    const unqueuedWorkflow = (await call(unqueuedForm + '/workflow')).data.workflow;
    assertStatus(await call(unqueuedForm + '/workflow/publish', owner, 'POST', {
      revision: unqueuedWorkflow.revision, draft_revision: 3, request_id: randomUUID(),
    }), 422, 'publikasi memerlukan kunci sesuai konten');
    assertStatus(await call(unqueuedForm + '/quiz', owner, 'PUT', { revision: 3, mode: 'FORM', config }), 200,
      'kuis dengan kunci usang dapat dinonaktifkan sambil mempertahankan konfigurasi');
    assertStatus(await call(unqueuedForm + '/quiz', owner, 'PUT', { revision: 4, mode: 'QUIZ', config }), 422,
      'pengaktifan ulang memvalidasi kunci dorman');
    const fixed = structuredClone(config);
    fixed.questions = fixed.questions.filter((rule) => rule.field_id !== fields[2].id);
    fixed.release_policy = 'WHEN_GRADED';
    fixed.visibility.feedback = true;
    assertStatus(await putQuiz(4, 'QUIZ', fixed), 200, 'perbaiki konfigurasi');
    assertStatus(await putQuiz(5, 'SURVEY', fixed), 200, 'nonaktifkan kuis tanpa kehilangan konfigurasi');
    assert.equal((await getQuiz()).data.mode, 'SURVEY');
    assert.deepEqual((await call(form + '/versions/1/quiz')).data, oldQuiz);
    assert.deepEqual((await call(form + '/versions/1')).data, oldVersion);
    const restore = await call(form + '/revisions/2/restore', owner, 'POST', { revision: 6 });
    assertStatus(restore, 200, 'restore konten dan kunci atomik');
    assert.equal((await getQuiz()).data.mode, 'QUIZ');
    assert.deepEqual((await getQuiz()).data.config, config);
    assertStatus(await call(form + '/revisions/6/restore', editor, 'POST', { revision: 7 }), 200, 'editor restore konten saja');
    assert.equal((await getQuiz()).data.mode, 'QUIZ');
    assert.deepEqual((await getQuiz()).data.config, config);
    const copy = await call(form + '/duplicate', owner, 'POST');
    assertStatus(copy, 201, 'duplikasi konten');
    assert.equal(copy.data.metadata.mode, 'FORM');
    const copiedQuiz = await call('/drafts/' + copy.data.id + '/quiz');
    assert.equal(copiedQuiz.data.config.questions.length, 0);
    const template = await call(form + '/templates', owner, 'POST', { title: 'Template kuis', audience: 'PERSONAL', revision: 8 });
    assertStatus(template, 201, 'simpan template struktur');
    safe((await call('/templates/' + template.data.id)).data);
    const foreign = await call('/drafts', editor, 'POST', { title: 'Tujuan impor', fields: [fields[0]] });
    assertStatus(foreign, 201, 'tujuan impor');
    const imported = await call('/drafts/' + foreign.data.id + '/import-questions', editor, 'POST',
      { source_id: created.data.id, source_revision: 8, field_ids: [fields[0].id] });
    assertStatus(imported, 200, 'impor tidak menyertakan penilaian');
    safe(imported.data);
    assert.equal((await call(form + '/workflow')).data.workflow.pending, true, 'ACK tetap teknis dan tertunda');
    console.log('PASS R3.4 API: mode/kunci/rubrik privat, CAS, RLS, riwayat immutable, restore, konten bersama dan proyeksi aman.');
  } finally {
    query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id IN ('" + entity + "','" + other +
      "'); DELETE FROM form_schema.templates WHERE entity_id='" + entity +
      "'; DELETE FROM iam.accounts WHERE email IN (" + accounts.map(({ email }) => "'" + email + "'").join(',') +
      "); DELETE FROM iam.units WHERE entity_id='" + entity +
      "'; DELETE FROM iam.entities WHERE id IN ('" + entity + "','" + other + "'); COMMIT;");
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

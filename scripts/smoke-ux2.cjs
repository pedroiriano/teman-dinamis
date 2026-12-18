const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query, origin } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, editor, viewer, admin, grader] = accounts;
  const { entity, unit1, unit2, other } = fixture;
  const call = (path, actor = owner, method = 'GET', body, unit = unit1, scope = entity) =>
    api('/api/forms/entities/' + scope + path + '?unit=' + unit, actor.cookie, method, body);
  const rpc = (id, action, body = {}, actor = owner, channel = 'responses', unit = unit1, scope = entity) =>
    call('/drafts/' + id + '/' + channel + '/' + action, actor, 'POST', body, unit, scope);
  const publicPath = (id) => '/api/respond/forms/' + id;
  const wait = async (check, label) => {
    const until = Date.now() + 30000;
    while (Date.now() < until) { if (await check()) return; await new Promise((done) => setTimeout(done, 400)); }
    throw Error(label);
  };
  async function act(id, name, patch = {}) {
    const draft = (await call('/drafts/' + id)).data, workflow = (await call('/drafts/' + id + '/workflow')).data.workflow;
    const result = await call('/drafts/' + id + '/workflow/' + name, owner, 'POST', { draft_revision: draft.revision,
      revision: workflow.revision, request_id: randomUUID(), ...patch });
    assertStatus(result, 200, name);
    if (name !== 'configure') await wait(async () => !(await call('/drafts/' + id + '/workflow')).data.workflow.pending, 'ACK aktual belum efektif');
    return result;
  }
  async function grant(id, actor, access_role, grading) {
    const current = (await call('/drafts/' + id + '/access/' + actor.id)).data;
    const result = await call('/drafts/' + id + '/access/' + actor.id, owner, 'PUT', { access_role, grader: grading, revision: current.revision });
    assertStatus(result, 200, 'grant sintetis');
  }
  async function make(title, fields, metadata = {}) {
    const created = await call('/drafts', owner, 'POST', { title, fields, metadata });
    assertStatus(created, 201, 'buat fixture'); return created.data;
  }
  async function snapshot(id) {
    let result;
    await wait(async () => { result = await api(publicPath(id)); return ![502, 503].includes(result.status); }, 'routing intake belum pulih');
    assertStatus(result, 200, 'snapshot publik'); return result.data;
  }
  const one = { id: randomUUID(), type: 'radio_group', label: 'Pelayanan hari ini', required: true,
    options: [{ id: randomUUID(), label: 'Baik' }, { id: randomUUID(), label: 'Perlu perbaikan' }] };
  const manual = { id: randomUUID(), type: 'text_long', label: 'Jelaskan alasan Anda', required: true };
  const note = { id: randomUUID(), type: 'text_short', label: 'Catatan tambahan', required: false };
  const nik = { id: randomUUID(), type: 'text_short', label: 'NIK sintetis', required: false, config: { format: 'nik16' } };
  const fields = [one, manual, note, nik], privateMarker = 'umpan-balik-privat-sintetis-ux2';
  const config = { schema_version: 1, release_policy: 'MANUAL',
    visibility: { total_score: true, item_points: true, incorrect_items: false, correct_answers: false, feedback: false },
    questions: [
      { field_id: one.id, strategy: 'AUTO', points: 3, answer: one.options[0].id, feedback: { correct: privateMarker } },
      { field_id: manual.id, strategy: 'MANUAL', points: 4, rubric: [{ label: 'Alasan jelas', points: 4 }], feedback: { general: privateMarker } },
    ] };
  let form;
  try {
    await wait(async () => { try { return (await fetch(origin + '/api/iam/health/ready')).ok; } catch { return false; } }, 'gateway lokal belum siap');
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: accounts.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'UX2 Sintetis', category: 'GOVERNMENT' }, { id: other, name: 'UX2 Asing', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Utama' }, { id: unit2, entityId: entity, name: 'Unit Kedua' }],
      assignments: accounts.map((actor) => ({ email: actor.email, entityId: entity, role: actor === admin ? 'ROLE_SUPER_ADMIN' : 'ROLE_FORM_CREATOR' }))
        .concat([{ email: owner.email, entityId: other, role: 'ROLE_FORM_CREATOR' }]),
    }));
    for (const actor of [owner, editor, admin, grader]) {
      const result = await loginFixture(actor); assertStatus(result, 200, 'login fixture'); actor.cookie = result.headers.get('set-cookie').split(';')[0];
      actor.id = query("SELECT id FROM iam.accounts WHERE email='" + actor.email + "'");
    }
    if (process.argv.includes('--regression-only')) {
      const field = { id: randomUUID(), type: 'text_short', label: 'Catatan sintetis', required: true };
      const legacy = await make('Kompatibilitas tema UX2', [field], { theme: { palette: 'MINT', font: 'SANS', header: 'BANNER' } });
      const empty = await rpc(legacy.id, 'summary'); assertStatus(empty, 200, 'tab respons draf belum terbit');
      assert.equal(empty.data.total, 0); assert.deepEqual(empty.data.fields, []); assert.deepEqual(empty.data.versions, []);
      if (process.argv.includes('--verify-ui')) await require('./lib/ux2-browser.cjs').checkEmptyAndNavigation({ owner, entity, unit1, form: legacy });
      await act(legacy.id, 'publish');
      // Bentuk wire sebelum tema ikut dikirim. Mutasi terbatas pada fixture
      // yang dibuat runner ini dan dibersihkan pada blok finally.
      query("BEGIN; UPDATE form_schema.commands SET envelope=envelope #- '{projection,theme}' WHERE draft_id='" + legacy.id + "'; UPDATE submission.form_versions SET projection=projection-'theme' WHERE form_id='" + legacy.id + "'; COMMIT;");
      await act(legacy.id, 'close');
      const closed = await call('/drafts/' + legacy.id + '/workflow'); assert.equal(closed.data.workflow.effective_status, 'CLOSED');
      const policy = await fetch(origin + '/f/' + legacy.id);
      assert((policy.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));
      assert.equal((await fetch(origin + '/api/respond/frame-policy', { headers: { 'X-Original-URI': '/f/' + legacy.id } })).status, 404);
      await act(legacy.id, 'reopen');
      const resumedPolicy = await fetch(origin + '/f/' + legacy.id);
      assert((resumedPolicy.headers.get('content-security-policy') || '').includes("frame-ancestors 'self'"));
      const old = await snapshot(legacy.id); assert.equal(old.version, 1); assert(!old.form.theme, 'wire historis tetap identik');
      const accepted = await api(publicPath(legacy.id) + '/responses', '', 'POST', { ticket: old.ticket, request_id: randomUUID(), version: old.version, version_hash: old.version_hash, answers: { [field.id]: 'Catatan untuk pemilik' } });
      assertStatus(accepted, 201, 'penerimaan versi historis');
      await grant(legacy.id, grader, 'NONE', true);
      const hidden = await rpc(legacy.id, 'list', {}, grader, 'grading-responses'); assertStatus(hidden, 200, 'daftar penilai'); assert.deepEqual(hidden.data.items, []);
      assertStatus(await rpc(legacy.id, 'read', { response_id: accepted.data.receipt.id }, grader, 'grading-responses'), 404, 'penilai tidak dapat membaca nonkuis');
      assertStatus(await rpc(legacy.id, 'read', { response_id: accepted.data.receipt.id }), 200, 'pemilik tetap dapat membaca nonkuis');
      assert.equal((await rpc(legacy.id, 'list')).data.items.length, 1);
      console.log('PASS respons draf kosong, isolasi Penilai dari nonkuis, tutup/buka kembali wire versi lama dan intake historis.');
      return;
    }
    form = await make('Kuis Layanan UX2', fields, { description: 'Fixture sintetis untuk pengalaman formulir.',
      theme: { palette: 'MINT', font: 'ROUNDED', header: 'BANNER', accent: '#286348', background: '#edf7f0', header_art: 'BOTANICAL' } });
    let q = await call('/drafts/' + form.id + '/quiz', owner, 'PUT', { revision: form.revision, mode: 'QUIZ', config });
    assertStatus(q, 200, 'konfigurasi kuis');
    await grant(form.id, editor, 'EDIT', false); await grant(form.id, grader, 'NONE', true);
    await act(form.id, 'publish');
    const source = await snapshot(form.id);
    assert.equal(source.form.theme.header_art, 'BOTANICAL');
    assert(!JSON.stringify(source).includes(privateMarker));
    const submission = { ticket: source.ticket, request_id: randomUUID(), version: source.version, version_hash: source.version_hash,
      answers: { [one.id]: one.options[0].id, [manual.id]: 'Alasan sintetis', [note.id]: '=SUM(1,2)', [nik.id]: '0012345678901234' } };
    const accepted = await api(publicPath(form.id) + '/responses', '', 'POST', submission); assertStatus(accepted, 201, 'penerimaan dan grade atomik');
    const responseID = accepted.data.receipt.id;
    const resultToken = accepted.data.result_access_token;
    assert(resultToken && !JSON.stringify(accepted.data.receipt).includes(resultToken), 'kemampuan hasil terpisah dari receipt');
    const replayReceipt = await api(publicPath(form.id) + '/responses', '', 'POST', submission);
    assertStatus(replayReceipt, 200, 'replay intake'); assert.equal(replayReceipt.data.result_access_token, resultToken);
    assertStatus(await api(publicPath(form.id) + '/responses', '', 'POST', { ...submission, request_id: randomUUID(), ticket: resultToken }), 403, 'token hasil bukan tiket submit');
    assertStatus(await api(publicPath(form.id) + '/result', '', 'POST', { access_token: resultToken + 'x' }), 403, 'token hasil palsu');
    assertStatus(await api(publicPath(form.id) + '/result', '', 'POST', { response_id: responseID }), 400, 'ID receipt bukan bukti akses');
    assert.equal((await api(publicPath(form.id) + '/result', '', 'POST', { access_token: resultToken })).data.status, 'PENDING_MANUAL');
    const result = () => api(publicPath(form.id) + '/result', '', 'POST', { ticket: source.ticket, request_id: submission.request_id });
    if (!process.argv.includes('--ui-only') && !process.argv.includes('--embed-only')) {
    assert.equal((await result()).data.status, 'PENDING_MANUAL');
    assert.equal(query("SELECT accepted_count FROM submission.form_gates WHERE form_id='" + form.id + "'"), '1');
    assert.equal(query("SELECT count(*) FROM submission.response_grades WHERE form_id='" + form.id + "'"), '1');
    assertStatus(await rpc(form.id, 'summary', {}, editor), 403, 'EDIT bukan hak respons');
    assertStatus(await rpc(form.id, 'summary', {}, admin), 403, 'admin nonpemilik');
    assertStatus(await rpc(form.id, 'summary', {}, owner, 'responses', unit2), 403, 'unit dimanipulasi');
    assertStatus(await rpc(form.id, 'summary', {}, owner, 'responses', unit1, other), 403, 'entitas dimanipulasi');
    assertStatus(await rpc(form.id, 'summary', {}, grader), 403, 'penilai tidak mendapat analitik');
    assertStatus(await api('/api/forms/entities/' + entity + '/drafts/' + form.id + '/responses/export?unit=' + unit1 + '&version=1', grader.cookie), 403, 'penilai tidak mendapat ekspor');
    const read = await rpc(form.id, 'read', { response_id: responseID }, grader, 'grading-responses'); assertStatus(read, 200, 'penilai eksplisit dapat membaca target penilaian');
    assert.equal(read.data.access, 'GRADER'); assert.equal(read.data.grade.result.score, null); assert.equal(read.data.grade.result.marks[0].points, 3);
    const change = { response_id: responseID, revision: 1, request_id: randomUUID(), scores: [{ field_id: manual.id, points: 2, feedback: 'Alasan cukup.' }] };
    assertStatus(await rpc(form.id, 'grade', { ...change, scores: [{ field_id: manual.id }] }, grader, 'grading-responses'), 422, 'points wajib eksplisit');
    assertStatus(await rpc(form.id, 'grade', { ...change, scores: [{ field_id: manual.id, points: 5, feedback: '' }] }, grader, 'grading-responses'), 422, 'nilai di luar maksimum');
    const competing = { ...change, request_id: randomUUID() };
    const concurrent = await Promise.all([rpc(form.id, 'grade', change, grader, 'grading-responses'), rpc(form.id, 'grade', competing, grader, 'grading-responses')]);
    assert.deepEqual(concurrent.map((item) => item.status).sort(), [200,409], 'dua penyunting satu revisi hanya satu commit');
    if (concurrent[1].status === 200) change.request_id = competing.request_id;
    const graded = concurrent.find((item) => item.status === 200); assertStatus(graded, 200, 'penilaian parsial'); assert.equal(graded.data.result.score, 5);
    assert.deepEqual((await rpc(form.id, 'grade', change, grader, 'grading-responses')).data, graded.data, 'replay nilai tidak menggandakan revisi');
    assertStatus(await rpc(form.id, 'grade', { ...change, scores: [{ field_id: manual.id, points: 3, feedback: '' }] }, grader, 'grading-responses'), 409, 'key sama payload berbeda');
    assertStatus(await rpc(form.id, 'grade', { ...change, request_id: randomUUID() }), 409, 'revisi nilai kedaluwarsa');
    assert.equal((await result()).data.status, 'HELD');
    assertStatus(await rpc(form.id, 'release', { response_id: responseID, revision: 2, request_id: randomUUID() }, grader, 'grading-responses'), 403, 'penilai tidak melepas nilai');
    await grant(form.id, grader, 'NONE', false);
    assertStatus(await rpc(form.id, 'read', { response_id: responseID }, grader, 'grading-responses'), 403, 'pencabutan berlaku pada sesi sama');
    const released = await rpc(form.id, 'release', { response_id: responseID, revision: 2, request_id: randomUUID() }); assertStatus(released, 200, 'pelepasan owner');
    let participant = (await result()).data; assert.equal(participant.status, 'RELEASED'); assert.equal(participant.score, 5);
    const safeResult = JSON.stringify(participant); for (const forbidden of [privateMarker, 'correct_answer', 'text_answers', 'rubric', 'release_policy']) assert(!safeResult.includes(forbidden), 'visibilitas peserta');
    assert.equal((await api(publicPath(form.id) + '/result', '', 'POST', { access_token: resultToken })).data.score, 5);
    const otherForm = await make('Objek pembanding', [{ id: randomUUID(), type: 'text_short', label: 'Satu' }]);
    assertStatus(await api(publicPath(otherForm.id) + '/result', '', 'POST', { access_token: resultToken }), 403, 'token terikat formulir');
    assertStatus(await rpc(otherForm.id, 'read', { response_id: responseID }), 404, 'respons objek lain');
    assertStatus(await rpc(otherForm.id, 'grade', change, grader, 'grading-responses'), 403, 'grant tidak melintasi objek');
    assertStatus(await rpc(otherForm.id, 'grade', { ...change, request_id: randomUUID() }), 404, 'owner B tidak mengubah respons A');
    assertStatus(await rpc(form.id, 'grade', { ...change, revision: 3, request_id: randomUUID() }), 409, 'nilai dilepas memerlukan konfirmasi koreksi');
    const correction = await rpc(form.id, 'grade', { ...change, revision: 3, request_id: randomUUID(), correct_released: true, scores: [{ field_id: manual.id, points: 4, feedback: 'Lengkap.' }] });
    assertStatus(correction, 200, 'koreksi terevisi'); assert.equal(correction.data.result.score, 7); assert.equal((await result()).data.status, 'HELD');
    assertStatus(await rpc(form.id, 'release', { response_id: responseID, revision: 4, request_id: randomUUID() }), 200, 'lepas koreksi');
    console.log('PASS respons/kuis: owner/penilai, isolasi objek/unit/entitas, revocation, manual null/parsial, idempotensi/CAS, koreksi, release dan batas visibilitas.');

    const current = (await call('/drafts/' + form.id)).data;
    const config2 = { ...config, release_policy: 'WHEN_GRADED', questions: [{ ...config.questions[0], answer: one.options[1].id }] };
    assertStatus(await call('/drafts/' + form.id + '/quiz', owner, 'PUT', { revision: current.revision, mode: 'QUIZ', config: config2 }), 200, 'kunci versi kedua');
    await act(form.id, 'publish');
    assert.equal((await result()).data.score, 7, 'kunci baru tidak mengubah hasil lama');
    const version2 = await snapshot(form.id), secondBody = { ...submission, request_id: randomUUID(), ticket: version2.ticket, version: version2.version, version_hash: version2.version_hash };
    assertStatus(await api(publicPath(form.id) + '/responses', '', 'POST', secondBody), 201, 'respons versi kedua');
    const automatic = await api(publicPath(form.id) + '/result', '', 'POST', { ticket: secondBody.ticket, request_id: secondBody.request_id });
    assert.equal(automatic.data.status, 'RELEASED'); assert.equal(automatic.data.score, 0); assert.equal(automatic.data.maximum, 3);
    const summary = await rpc(form.id, 'summary', { version: 1 }); assertStatus(summary, 200, 'ringkasan nyata'); assert.equal(summary.data.total, 1); assert.equal(Number(summary.data.average_score), 7);
    const distribution = await rpc(form.id, 'summary', { version: 1, field_id: one.id }); assert.equal(distribution.data.buckets[0].answer, one.options[0].id); assert.equal(distribution.data.buckets[0].count, 1);
    const csv = await fetch(origin + '/api/forms/entities/' + entity + '/drafts/' + form.id + '/responses/export?unit=' + unit1 + '&version=1', { headers: { Cookie: owner.cookie } });
    assert.equal(csv.status, 200); const csvText = await csv.text(); assert(csvText.includes("'=SUM(1,2)"), 'CSV formula aman'); assert(csvText.includes('0012345678901234')); assert(!csvText.includes(privateMarker));
    console.log('PASS snapshot v1/v2, auto-grade segera, grafik bersumber data dan ekspor CSV versi aman.');

    // Seed hanya milik runner untuk menguji pagination tanpa 21 pengiriman/penilaian berulang.
    for (let index = 0; index < 21; index++) {
      const id = randomUUID(), requestID = randomUUID(), time = new Date(Date.now() + index).toISOString();
      const receipt = { id, form_id: form.id, version: 2, received_at: time, retry_until: new Date(Date.now() + 86400000).toISOString() };
      const sql = "INSERT INTO submission.responses(received_at,id,form_id,entity_id,unit_id,version,version_hash,answers) VALUES('" + time + "','" + id + "','" + form.id + "','" + entity + "','" + unit1 + "',2,'" + version2.version_hash + "','" + JSON.stringify(submission.answers) + "');" +
        "INSERT INTO submission.intake_ledger(form_id,request_id,entity_id,unit_id,ticket_hash,payload_hash,receipt,retry_until) VALUES('" + form.id + "','" + requestID + "','" + entity + "','" + unit1 + "','fixture','fixture','" + JSON.stringify(receipt) + "','" + receipt.retry_until + "');";
      query('BEGIN;' + sql + 'COMMIT;');
    }
    query("UPDATE submission.form_gates SET accepted_count=accepted_count+21 WHERE form_id='" + form.id + "'");
    const firstPage = await rpc(form.id, 'list', { version: 2 }); assert.equal(firstPage.data.items.length, 20); assert(firstPage.data.next_cursor);
    const nextPage = await rpc(form.id, 'list', { version: 2, before: firstPage.data.next_cursor }); assert.equal(nextPage.data.items.length, 2);
    assertStatus(await rpc(form.id, 'list', { version: 1, before: firstPage.data.next_cursor }), 422, 'kursor terikat versi');
    const literal = await rpc(form.id, 'list', { q: '%' }); assertStatus(literal, 200, 'pencarian literal'); assert.equal(literal.data.items.length, 0);
    console.log('PASS pagination server 20+2, binding kursor dan pencarian literal.');
    }
    const embedForm = await make('Formulir Embed UX2', [{ id: randomUUID(), type: 'text_short', label: 'Nama sintetis' }]);
    const embedSettings = (await call('/drafts/' + embedForm.id + '/workflow')).data.workflow.settings;
    await act(embedForm.id, 'configure', { settings: { ...embedSettings, embed_origins: ['https://portal.example.invalid'] } });
    await act(embedForm.id, 'publish');
    let framed = await fetch(origin + '/f/' + embedForm.id + '?embed=1'); assert.equal(framed.status, 200); assert(framed.headers.get('content-security-policy').includes("frame-ancestors 'self' https://portal.example.invalid"));
    let currentEmbed = (await call('/drafts/' + embedForm.id + '/workflow')).data.workflow;
    assertStatus(await call('/drafts/' + embedForm.id + '/workflow/configure', owner, 'POST', { revision: currentEmbed.revision, draft_revision: embedForm.revision, request_id: randomUUID(), settings: { ...currentEmbed.settings, embed_origins: ['*'] } }), 422, 'wildcard ditolak');
    await grant(embedForm.id, editor, 'EDIT', false);
    assertStatus(await call('/drafts/' + embedForm.id + '/workflow/configure', editor, 'POST', { revision: currentEmbed.revision, draft_revision: embedForm.revision, request_id: randomUUID(), settings: currentEmbed.settings }), 404, 'nonpemilik tidak mengatur domain');
    await act(embedForm.id, 'configure', { settings: { ...currentEmbed.settings, embed_origins: [] } }); await act(embedForm.id, 'publish');
    framed = await fetch(origin + '/f/' + embedForm.id); assert(framed.headers.get('content-security-policy').includes("frame-ancestors 'self'")); assert(!framed.headers.get('content-security-policy').includes('portal.example.invalid'));
    assert((await fetch(origin)).headers.get('content-security-policy').includes("frame-ancestors 'none'"));
    assert.equal((await fetch(origin + '/_td_frame_policy')).status, 404);
    assert((await fetch(origin + '/result/' + form.id)).headers.get('content-security-policy').includes("frame-ancestors 'none'"));
    console.log('PASS kemampuan hasil privat, replay stabil, pemisahan tujuan kriptografi, origin embed per formulir, invalid/nonpemilik ditolak dan CSP privat.');
    if (!process.argv.includes('--api-only') && !process.argv.includes('--embed-only')) await require('./lib/ux2-browser.cjs')({ owner, editor, grader, entity, unit1, form, fields, config, act, call, rpc, make, snapshot, responseID, privateMarker, embedForm, resultToken });
  } finally {
    query("BEGIN; DELETE FROM submission.form_gates WHERE entity_id='" + entity + "'; DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email IN(" + accounts.map((actor) => "'" + actor.email + "'").join(',') + ")); DELETE FROM form_schema.drafts WHERE entity_id='" + entity + "'; DELETE FROM iam.accounts WHERE email IN(" + accounts.map((actor) => "'" + actor.email + "'").join(',') + "); DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id IN('" + entity + "','" + other + "'); COMMIT;");
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

const assert = require('node:assert/strict');
const { createHmac, randomBytes, randomUUID } = require('node:crypto');
const { api, assertStatus, base32, compose, origin, query } = require('./smoke-drafts.cjs');

function decodeBase32(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
    }
  }
  return Buffer.from(out);
}

function totpFromBase32(secretBase32) {
  const secret = decodeBase32(secretBase32);
  const step = Math.floor(Date.now() / 30000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

async function loginWithBase32(email, password, secretBase32) {
  const response = await fetch(origin + '/api/iam/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email, password, code: totpFromBase32(secretBase32) }),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, headers: response.headers, data };
}

async function waitPublished(path, cookie, expectedVersion) {
  let last = null;
  for (let i = 0; i < 40; i++) {
    const res = await api(path, cookie);
    last = res;
    if (res.status === 200 && res.data?.workflow?.effective_status === 'PUBLISHED' &&
      res.data.workflow.effective_version >= expectedVersion && !res.data.workflow.pending) {
      return res.data.workflow;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Timeout menunggu PUBLISHED untuk ' + path + ' last=' + JSON.stringify(last?.data));
}

async function respondReq(path, body) {
  const res = await fetch(origin + '/api/respond' + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json', Origin: origin } : { Origin: origin },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  const run = randomBytes(4).toString('hex');
  const entityId = randomUUID();
  const unitId = randomUUID();
  const mkAcc = (tag) => ({
    email: `r5-${tag}-${run}@example.invalid`,
    password: `R5Sandi!${run}99`,
    secret: base32(randomBytes(20)),
  });
  const owner = mkAcc('own');
  const grader = mkAcc('grd');

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, grader].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [{ id: entityId, name: 'R5 Instansi Uji ' + run, category: 'GOVERNMENT' }],
      units: [{ id: unitId, entityId, name: 'Unit Ujian R5 ' + run }],
      assignments: [
        { email: owner.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
        { email: grader.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
      ],
    }));

    for (const acc of [owner, grader]) {
      const login = await loginWithBase32(acc.email, acc.password, acc.secret);
      assertStatus(login, 200, 'login ' + acc.email);
      acc.cookie = login.headers.get('set-cookie').split(';')[0];
      acc.id = query(`SELECT id FROM iam.accounts WHERE email='${acc.email}'`).trim();
    }

    // === 1. R5.2a: Bank Soal Berizin (Tag, Kesulitan, & Reuse dengan UUID Baru) ===
    const optCorrect = randomUUID();
    const optWrong = randomUUID();
    const bankFieldId = randomUUID();
    const bankCreate = await api(`/api/forms/entities/${entityId}/question-bank?unit=${unitId}`, owner.cookie, 'POST', {
      title: 'Ibu Kota Jawa Barat',
      field: {
        id: bankFieldId,
        type: 'radio_group',
        label: 'Apa ibu kota Provinsi Jawa Barat?',
        required: true,
        options: [{ id: optCorrect, label: 'Bandung' }, { id: optWrong, label: 'Depok' }],
        config: { layout: 'vertical' },
      },
      quiz_rule: {
        field_id: bankFieldId,
        strategy: 'AUTO',
        points: 4,
        answer: optCorrect,
        feedback: { correct: 'Tepat sekali!', incorrect: 'Jawaban yang benar Bandung.' },
      },
      tags: ['geografi', 'depok'],
      difficulty: 'EASY',
      visibility: 'UNIT',
    });
    assertStatus(bankCreate, 201, 'create question bank item');
    const bankItemId = bankCreate.data.id;

    const bankList = await api(`/api/forms/entities/${entityId}/question-bank?unit=${unitId}&tag=geografi&difficulty=EASY`, owner.cookie);
    assertStatus(bankList, 200, 'filter question bank');
    assert.ok(bankList.data.items.some((i) => i.id === bankItemId), 'bank item found by tag & difficulty');

    // Buat draf kuis dengan 2 soal awal lalu impor 1 soal dari Bank Soal
    const draftRes = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, owner.cookie, 'POST', {
      title: 'Ujian Layanan Publik R5 ' + run,
      fields: [
        { type: 'text_short', label: 'Singkatan Pemerintah Kota', required: true },
        { type: 'text_long', label: 'Jelaskan asas pelayanan publik', required: true },
      ],
    });
    assertStatus(draftRes, 201, 'create quiz draft');
    const formId = draftRes.data.id;

    const impRes = await api(`/api/forms/entities/${entityId}/drafts/${formId}/import-bank?unit=${unitId}`, owner.cookie, 'POST', {
      revision: draftRes.data.revision,
      item_ids: [bankItemId],
    });
    assertStatus(impRes, 200, 'import question from bank');
    assert.equal(impRes.data.imported, 1);
    const updatedDraft = impRes.data.draft;
    const fShort = updatedDraft.fields[0];
    const fEssay = updatedDraft.fields[1];
    const fBankCloned = updatedDraft.fields[2];
    assert.notEqual(fBankCloned.id, bankFieldId, 'imported field must receive fresh UUID');
    assert.notEqual(fBankCloned.options[0].id, optCorrect, 'imported options must receive fresh UUIDs');
    const clonedBandungId = fBankCloned.options.find((o) => o.label === 'Bandung').id;
    const clonedDepokId = fBankCloned.options.find((o) => o.label === 'Depok').id;
    console.log('[PASS] R5.2a: Bank Soal berizin (tag/kesulitan) dan impor dengan UUID baru + pemetaan kunci lulus');

    // === 2. Simpan konfigurasi Kuis R5.2 (Timer 180s, Max 2 percobaan, Ambang 75%, Acak soal & opsi) ===
    const quizSave = await api(`/api/forms/entities/${entityId}/drafts/${formId}/quiz?unit=${unitId}`, owner.cookie, 'PUT', {
      revision: updatedDraft.revision,
      mode: 'QUIZ',
      config: {
        schema_version: 1,
        release_policy: 'MANUAL',
        visibility: { total_score: true, item_points: true, incorrect_items: true, correct_answers: true, feedback: true },
        exam: {
          timer_seconds: 180,
          max_attempts: 2,
          retry_policy: 'HIGHEST',
          pass_threshold: 75,
          randomize_questions: true,
          randomize_options: true,
        },
        questions: [
          { field_id: fShort.id, strategy: 'AUTO', points: 2, text_answers: ['Pemkot'], text_match: 'FOLD', feedback: { general: 'Singkatan baku' }, tags: ['dasar'], difficulty: 'EASY' },
          { field_id: fEssay.id, strategy: 'MANUAL', points: 4, rubric: [{ label: 'Kejelasan', points: 2 }, { label: 'Kelengkapan', points: 2 }], feedback: { general: 'Dinilai penilai' }, tags: ['esai'], difficulty: 'HARD' },
          { field_id: fBankCloned.id, strategy: 'AUTO', points: 4, answer: clonedBandungId, feedback: { correct: 'Benar!', incorrect: 'Salah.' }, tags: ['geografi'], difficulty: 'EASY' },
        ],
      },
    });
    assertStatus(quizSave, 200, 'save R5.2 quiz config');

    // Tugaskan grader ke formulir
    const graderAcl = await api(`/api/forms/entities/${entityId}/drafts/${formId}/access/${grader.id}?unit=${unitId}`, owner.cookie);
    assertStatus(graderAcl, 200, 'read grader acl');
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/access/${grader.id}?unit=${unitId}`, owner.cookie, 'PUT', {
      access_role: 'NONE',
      grader: true,
      revision: graderAcl.data.revision,
    }), 200, 'assign grader');

    // Terbitkan kuis v1
    const wf = await api(`/api/forms/entities/${entityId}/drafts/${formId}/workflow?unit=${unitId}`, owner.cookie);
    assertStatus(wf, 200, 'get quiz workflow');
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/workflow/publish?unit=${unitId}`, owner.cookie, 'POST', {
      revision: wf.data.workflow.revision,
      draft_revision: quizSave.data.revision,
      request_id: randomUUID(),
    }), 200, 'publish quiz v1');
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${formId}/workflow?unit=${unitId}`, owner.cookie, 1);

    // === 3. R5.2b: Uji Proyeksi Bebas Kunci, Paket Acak Beku, Refresh Safety, Max Attempts, & Server Deadline ===
    const open = await respondReq(`/forms/${formId}`);
    assertStatus(open, 200, 'open public quiz');
    assert.equal(open.data.form.exam?.timer_seconds, 180);
    assert.equal(open.data.form.exam?.max_attempts, 2);
    assert.equal(open.data.form.exam?.pass_threshold, 75);
    assert.ok(!JSON.stringify(open.data).includes('Pemkot'), 'answer key must not leak in participant projection');

    // Submit tanpa attempt_token harus ditolak 403 ATTEMPT_REQUIRED
    const noAttSub = await respondReq(`/forms/${formId}/responses`, {
      ticket: open.data.ticket, request_id: randomUUID(), version: open.data.version, version_hash: open.data.version_hash,
      answers: { [fShort.id]: 'Pemkot', [fEssay.id]: 'Transparan', [fBankCloned.id]: clonedBandungId },
    });
    assertStatus(noAttSub, 403, 'reject exam submit without attempt_token');

    // Mulai Attempt 1
    const att1 = await respondReq(`/forms/${formId}/attempt`, { ticket: open.data.ticket });
    assertStatus(att1, 200, 'start attempt 1');
    assert.equal(att1.data.attempt_number, 1);
    assert.equal(att1.data.resumed, false);
    assert.equal(att1.data.question_order.length, 3);
    assert.ok(att1.data.deadline_at, 'server deadline set');

    // Simulasikan Refresh/Reconnect: panggil /attempt lagi dengan session_key sama -> HARUS mengembalikan paket & deadline identik!
    const att1Resume = await respondReq(`/forms/${formId}/attempt`, { ticket: open.data.ticket, session_key: att1.data.session_key });
    assertStatus(att1Resume, 200, 'resume attempt 1 after refresh');
    assert.equal(att1Resume.data.resumed, true);
    assert.equal(att1Resume.data.attempt_id, att1.data.attempt_id, 'attempt_id unchanged on refresh');
    assert.equal(att1Resume.data.attempt_number, 1, 'attempt_number unchanged on refresh');
    assert.deepEqual(att1Resume.data.question_order, att1.data.question_order, 'frozen question order unchanged on refresh');
    assert.deepEqual(att1Resume.data.option_orders, att1.data.option_orders, 'frozen option orders unchanged on refresh');
    assert.equal(Date.parse(att1Resume.data.deadline_at), Date.parse(att1.data.deadline_at), 'server deadline unchanged on refresh');

    // Kirim Attempt 1 (jawaban sempurna pada AUTO: 2 + 4 = 6, menunggu manual 4)
    const reqId1 = randomUUID();
    const sub1Payload = {
      ticket: open.data.ticket,
      request_id: reqId1,
      version: open.data.version,
      version_hash: open.data.version_hash,
      attempt_token: att1.data.attempt_token,
      answers: { [fShort.id]: 'pemkot', [fEssay.id]: 'Transparan, akuntabel, cepat.', [fBankCloned.id]: clonedBandungId },
    };
    const sub1 = await respondReq(`/forms/${formId}/responses`, sub1Payload);
    assertStatus(sub1, 201, 'submit attempt 1');
    const resp1Id = sub1.data.receipt.id;
    const access1 = sub1.data.result_access_token;

    // Retry idempoten dengan request_id sama harus tetap mengembalikan receipt 1
    const sub1Retry = await respondReq(`/forms/${formId}/responses`, sub1Payload);
    assertStatus(sub1Retry, 200, 'idempotent retry attempt 1');
    assert.equal(sub1Retry.data.receipt.id, resp1Id);

    // Sebelum dinilai manual -> status PENDING_MANUAL (bukan nol, tanpa kunci)
    const partPending = await respondReq(`/forms/${formId}/result`, { access_token: access1 });
    assertStatus(partPending, 200, 'participant pending result');
    assert.equal(partPending.data.status, 'PENDING_MANUAL');
    assert.equal(partPending.data.score, undefined);

    // Mulai & kirim Attempt 2 (salah pada radio -> 2 + 0 = 2, menunggu manual 4)
    const att2 = await respondReq(`/forms/${formId}/attempt`, { ticket: open.data.ticket, session_key: att1.data.session_key });
    assertStatus(att2, 200, 'start attempt 2');
    assert.equal(att2.data.attempt_number, 2);
    const sub2 = await respondReq(`/forms/${formId}/responses`, {
      ticket: open.data.ticket,
      request_id: randomUUID(),
      version: open.data.version,
      version_hash: open.data.version_hash,
      attempt_token: att2.data.attempt_token,
      answers: { [fShort.id]: 'Pemkot', [fEssay.id]: 'Jawaban singkat.', [fBankCloned.id]: clonedDepokId },
    });
    assertStatus(sub2, 201, 'submit attempt 2');
    const resp2Id = sub2.data.receipt.id;
    const access2 = sub2.data.result_access_token;

    // Coba Attempt 3 -> ditolak 403 ATTEMPT_LIMIT_REACHED
    const att3 = await respondReq(`/forms/${formId}/attempt`, { ticket: open.data.ticket, session_key: att1.data.session_key });
    assertStatus(att3, 403, 'reject attempt 3 over max_attempts');
    assert.equal(att3.data.code, 'ATTEMPT_LIMIT_REACHED');
    const sameTicket = await respondReq(`/forms/${formId}/attempt`, { ticket: open.data.ticket });
    assertStatus(sameTicket, 403, 'same ticket cannot reset the attempt budget');
    assert.equal(sameTicket.data.code, 'ATTEMPT_LIMIT_REACHED');

    // Peserta anonim baru membuka formulir untuk mendapat tiket sendiri.
    const fresh = await respondReq(`/forms/${formId}`);
    assertStatus(fresh, 200, 'new participant opens public quiz');
    const attExp = await respondReq(`/forms/${formId}/attempt`, { ticket: fresh.data.ticket });
    assertStatus(attExp, 200, 'start attempt for expiry check');
    query(`UPDATE submission.quiz_attempts SET deadline_at = now() - interval '10 seconds' WHERE id = '${attExp.data.attempt_id}'`);
    const subExpired = await respondReq(`/forms/${formId}/responses`, {
      ticket: fresh.data.ticket,
      request_id: randomUUID(),
      version: fresh.data.version,
      version_hash: fresh.data.version_hash,
      attempt_token: attExp.data.attempt_token,
      answers: { [fShort.id]: 'Pemkot', [fEssay.id]: 'Telat', [fBankCloned.id]: clonedBandungId },
    });
    assertStatus(subExpired, 409, 'reject submit after server deadline');
    assert.equal(subExpired.data.code, 'ATTEMPT_EXPIRED');
    console.log('[PASS] R5.2b: Paket acak beku, refresh-safe resume, retry idempoten, batas percobaan 403, & deadline jam server 409 lulus');

    // === 4. R5.1a: Penilaian Per Soal (QUESTION_ANSWERS & GRADE_QUESTION) oleh Grader ===
    const qAns = await api(`/api/forms/entities/${entityId}/drafts/${formId}/grading-responses/question-answers?unit=${unitId}`, grader.cookie, 'POST', {
      version: 1,
      field_id: fEssay.id,
    });
    assertStatus(qAns, 200, 'grader list question-answers');
    assert.equal(qAns.data.items.length, 2);

    // Grader dilarang memanggil regrade-version (403)
    const graderRegrade = await api(`/api/forms/entities/${entityId}/drafts/${formId}/grading-responses/regrade-version?unit=${unitId}`, grader.cookie, 'POST', {
      version: 1, request_id: randomUUID(), reason: 'Grader mencoba regrade massal', questions: [],
    });
    assertStatus(graderRegrade, 403, 'grader blocked from bulk regrade');

    // Grader menilai 2 peserta sekaligus pada soal esai (resp1=3 -> 9/10=90% LULUS; resp2=2 -> 4/10=40% BELUM LULUS)
    const r1Row = qAns.data.items.find((it) => it.response_id === resp1Id);
    const r2Row = qAns.data.items.find((it) => it.response_id === resp2Id);
    const batchGrade = await api(`/api/forms/entities/${entityId}/drafts/${formId}/grading-responses/grade-question?unit=${unitId}`, grader.cookie, 'POST', {
      field_id: fEssay.id,
      request_id: randomUUID(),
      items: [
        { response_id: resp1Id, revision: r1Row.grade_revision, points: 3, feedback: 'Sangat jelas.' },
        { response_id: resp2Id, revision: r2Row.grade_revision, points: 2, feedback: 'Perlu dilengkapi.' },
      ],
    });
    assertStatus(batchGrade, 200, 'grader batch grade-question');
    assert.equal(batchGrade.data.updated_count, 2);

    // Owner melepas nilai kedua respons
    for (const [respId, rev] of [[resp1Id, r1Row.grade_revision + 1], [resp2Id, r2Row.grade_revision + 1]]) {
      assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/release?unit=${unitId}`, owner.cookie, 'POST', {
        response_id: respId, revision: rev, request_id: randomUUID(),
      }), 200, 'release grade ' + respId);
    }

    const res1Final = await respondReq(`/forms/${formId}/result`, { access_token: access1 });
    assertStatus(res1Final, 200, 'released participant 1 result');
    assert.equal(res1Final.data.score, 9);
    assert.equal(res1Final.data.percentage, 90);
    assert.equal(res1Final.data.passed, true, '90% >= 75% must pass');

    const res2Final = await respondReq(`/forms/${formId}/result`, { access_token: access2 });
    assertStatus(res2Final, 200, 'released participant 2 result');
    assert.equal(res2Final.data.score, 4);
    assert.equal(res2Final.data.percentage, 40);
    assert.equal(res2Final.data.passed, false, '40% < 75% must fail');
    console.log('[PASS] R5.1a: Penilaian per soal oleh Grader, pelepasan Owner, persentase & ambang kelulusan lulus');

    // === 5. R5.1b: Regrade Massal Berversi + Audit submission.grade_history + Idempotensi ===
    const regradeReqId = randomUUID();
    const regradeRes = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/regrade-version?unit=${unitId}`, owner.cookie, 'POST', {
      version: 1,
      request_id: regradeReqId,
      reason: 'Koreksi kunci soal pilihan ganda: kedua opsi diterima setelah tinjauan panitia.',
      keep_released: true,
      questions: [
        { field_id: fBankCloned.id, strategy: 'AUTO', points: 4, answer: clonedDepokId, feedback: { correct: 'Kunci diperbarui', incorrect: 'Kunci diperbarui' } },
      ],
    });
    assertStatus(regradeRes, 200, 'versioned bulk regrade');
    assert.equal(regradeRes.data.regraded_count, 2);

    // Replay regrade dengan request_id sama harus idempoten
    const regradeReplay = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/regrade-version?unit=${unitId}`, owner.cookie, 'POST', {
      version: 1,
      request_id: regradeReqId,
      reason: 'Koreksi kunci soal pilihan ganda: kedua opsi diterima setelah tinjauan panitia.',
      keep_released: true,
      questions: [
        { field_id: fBankCloned.id, strategy: 'AUTO', points: 4, answer: clonedDepokId, feedback: { correct: 'Kunci diperbarui', incorrect: 'Kunci diperbarui' } },
      ],
    });
    assertStatus(regradeReplay, 200, 'idempotent regrade replay');
    assert.equal(regradeReplay.data.idempotent_replay, true);

    // Cek hasil peserta 2 berubah menjadi 2 (short) + 2 (manual tetap terjaga!) + 4 (radio baru) = 8/10 = 80% LULUS!
    const res2AfterRegrade = await respondReq(`/forms/${formId}/result`, { access_token: access2 });
    assertStatus(res2AfterRegrade, 200, 'participant 2 result after regrade');
    assert.equal(res2AfterRegrade.data.score, 8, 'manual score preserved + auto key regraded');
    assert.equal(res2AfterRegrade.data.passed, true, '80% >= 75% after regrade');

    // Cek tabel audit submission.grade_history merekam 2 entri lengkap dengan alasan
    const histCount = Number(query(`SELECT count(*) FROM submission.grade_history WHERE form_id='${formId}' AND request_id='${regradeReqId}'`).trim());
    assert.equal(histCount, 2, '2 grade_history audit rows recorded');
    console.log('[PASS] R5.1b: Regrade massal berversi menjaga skor manual, idempoten, & tercatat di submission.grade_history');

    console.log('\n=== SELURUH SKENARIO SMOKE R5 (R5.1 & R5.2) LULUS ===');
  } finally {
    const emails = [owner.email, grader.email].map((e) => `'${e}'`).join(',');
    try {
      query(`BEGIN;
        DELETE FROM analytics.form_daily_aggregates WHERE entity_id = '${entityId}';
        DELETE FROM analytics.processed_events WHERE entity_id = '${entityId}';
        DELETE FROM notification.deliveries WHERE entity_id = '${entityId}';
        DELETE FROM notification.events WHERE entity_id = '${entityId}';
        DELETE FROM submission.grade_history WHERE entity_id = '${entityId}';
        DELETE FROM submission.quiz_attempts WHERE entity_id = '${entityId}';
        DELETE FROM submission.grade_commands WHERE entity_id = '${entityId}';
        DELETE FROM submission.response_grades WHERE entity_id = '${entityId}';
        DELETE FROM submission.response_outbox WHERE entity_id = '${entityId}';
        DELETE FROM submission.intake_ledger WHERE entity_id = '${entityId}';
        DELETE FROM submission.responses WHERE entity_id = '${entityId}';
        DELETE FROM submission.form_versions WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.form_gates WHERE entity_id = '${entityId}';
        DELETE FROM submission.activation_ledger WHERE entity_id = '${entityId}';
        DELETE FROM form_schema.question_bank WHERE entity_id = '${entityId}';
        DELETE FROM form_schema.drafts WHERE entity_id = '${entityId}';
        DELETE FROM iam.rbac_audit_logs WHERE entity_id = '${entityId}';
        DELETE FROM iam.assignments WHERE entity_id = '${entityId}';
        DELETE FROM iam.entity_accounts WHERE entity_id = '${entityId}';
        DELETE FROM iam.role_definitions WHERE entity_id = '${entityId}';
        DELETE FROM iam.account_profiles WHERE account_id IN (SELECT id FROM iam.accounts WHERE email IN (${emails}));
        UPDATE iam.units SET parent_unit_id = NULL WHERE entity_id = '${entityId}';
        DELETE FROM iam.units WHERE entity_id = '${entityId}';
        DELETE FROM iam.entities WHERE id = '${entityId}';
        DELETE FROM iam.accounts WHERE email IN (${emails});
        COMMIT;`);
    } catch (e) {
      console.error('Cleanup warning:', e.message);
    }
  }
}

main().catch((err) => {
  console.error('SMOKE R5 GAGAL:', err);
  process.exit(1);
});

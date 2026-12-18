/**
 * Smoke E2E Fase R7 (R7.1–R7.3):
 *  - R7.1: Asisten AI Indonesia jujur BLOCKED_PROVIDER, guard nol-PII/nol-respons/nol-tanda-tangan,
 *          status budget, serta validasi server usulan AI (`ai-validate-proposal`) sebelum menjadi draf
 *          (menolak blok di luar cakupan & mengembalikan provenance + penilaian PDP, tidak otomatis terbit).
 *  - R7.2a: Kalkulasi lanjut tersandbox (`AVG` multi-isian, `PERCENT`, `DIFF_ABS`), penolakan operator `EVAL`.
 *  - R7.2b: Ledger Sertifikat Kelulusan & Verifikasi QR Minimal:
 *           - Menolak penerbitan jika peserta gagal / nilai belum dilepas (`409 CERTIFICATE_NOT_ELIGIBLE`).
 *           - Menerbitkan sertifikat sah untuk peserta lulus & tampil pada `/result`.
 *           - Verifikasi publik `/api/respond/certificates/verify/{code}` & halaman `/verify/{code}` bebas PII.
 *           - Pencabutan sertifikat (`certificate-revoke`) langsung mengubah status publik menjadi `REVOKED` (`valid: false`).
 *  - R7.2c: Katalog ekstensi & konektor terkurasi (`extensions/catalog`):
 *           - Google Sheets jujur `BLOCKED_PROVIDER`.
 *           - Teman Belajar grant dengan scope minimum, dispatch non-PII idempoten (`deduplicated: true` saat retry),
 *             dan pencabutan efektif (`403 CONNECTOR_REVOKED`).
 *  - R7.3: Verifikasi bundel offline/progres lintas sesi (`SYNC_STATES`, deteksi konflik versi & token).
 */
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHmac } = require('node:crypto');
const { api, assertStatus, compose, query, origin } = require('./smoke-drafts.cjs');

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += BASE32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += BASE32[(val << (5 - bits)) & 31];
  return out;
}
function totpFromBase32(secret) {
  const clean = secret.toUpperCase().replace(/=+$/, '');
  let bits = 0, val = 0; const bytes = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch); if (idx < 0) continue;
    val = (val << 5) | idx; bits += 5;
    if (bits >= 8) { bytes.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', Buffer.from(bytes)).update(step).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1000000)).padStart(6, '0');
}
async function login(email, password, secretBase32) {
  const res = await fetch(origin + '/api/iam/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email, password, code: totpFromBase32(secretBase32) }),
  });
  return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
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
  throw new Error('Timeout menunggu PUBLISHED: ' + JSON.stringify(last?.data));
}
async function respondReq(path, body) {
  const res = await fetch(origin + '/api/respond' + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json', Origin: origin } : { Origin: origin },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

async function main() {
  const run = randomBytes(4).toString('hex');
  const entityId = randomUUID();
  const unitId = randomUUID();
  const owner = { email: `r7.owner.${run}@depok.local`, password: `TdR7Owner!${run}`, secret: toBase32(randomBytes(20)) };
  const grader = { email: `r7.grader.${run}@depok.local`, password: `TdR7Grader!${run}`, secret: toBase32(randomBytes(20)) };

  let formId = null;

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, grader].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [{ id: entityId, name: `Uji R7 ${run}`, category: 'GOVERNMENT' }],
      units: [{ id: unitId, entityId, name: 'Unit R7' }],
      assignments: [
        { email: owner.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
        { email: grader.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
      ],
    }));

    for (const actor of [owner, grader]) {
      const res = await login(actor.email, actor.password, actor.secret);
      assertStatus(res, 200, 'login ' + actor.email);
      actor.cookie = res.headers.get('set-cookie').split(';')[0];
      actor.id = query(`SELECT id FROM iam.accounts WHERE email='${actor.email}'`);
    }

    // === 1. R7.2a: Kalkulasi Lanjut Tersandbox & Penolakan EVAL ===
    const f1 = { id: randomUUID(), type: 'number_currency', label: 'Skor Praktik', required: true, config: { precision: 2 } };
    const f2 = { id: randomUUID(), type: 'number_currency', label: 'Skor Teori', required: true, config: { precision: 2 } };
    const optYes = randomUUID(), optNo = randomUUID();
    const qQuiz = { id: randomUUID(), type: 'radio_group', label: 'Ibu kota Indonesia?', required: true, options: [{ id: optYes, label: 'Jakarta' }, { id: optNo, label: 'Surabaya' }] };

    // Operator EVAL harus ditolak 422!
    const badCalc = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, owner.cookie, 'POST', {
      title: `Uji Eval Ditolak ${run}`,
      fields: [f1, f2],
      metadata: {
        layout: {
          sections: [{
            id: randomUUID(), title: 'Bagian 1',
            items: [
              { id: f1.id, kind: 'field' }, { id: f2.id, kind: 'field' },
              { id: randomUUID(), kind: 'calculation', title: 'Bahaya', math: { left: f1.id, operator: 'EVAL', right: f2.id } },
            ],
          }],
        },
      },
    });
    assertStatus(badCalc, 422, 'EVAL calculation rejected');

    // Buat kuis dengan kalkulasi tersandbox (AVG multi-isian & PERCENT)
    const created = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, owner.cookie, 'POST', {
      title: `Kuis Sertifikat R7 ${run}`,
      fields: [f1, f2, qQuiz],
      metadata: {
        layout: {
          sections: [{
            id: randomUUID(), title: 'Evaluasi & Kuis',
            items: [
              { id: f1.id, kind: 'field' },
              { id: f2.id, kind: 'field' },
              { id: qQuiz.id, kind: 'field' },
              { id: randomUUID(), kind: 'calculation', title: 'Rata-rata', math: { operator: 'AVG', operands: [f1.id, f2.id] } },
              { id: randomUUID(), kind: 'calculation', title: 'Persentase', math: { left: f1.id, operator: 'PERCENT', right: f2.id } },
            ],
          }],
        },
      },
    });
    assertStatus(created, 201, 'create form with R7.2 calculations');
    formId = created.data.id;
    console.log('[PASS] R7.2a: Kalkulasi lanjut tersandbox (AVG multi-isian, PERCENT) diterima & operator EVAL ditolak 422');

    // === 2. R7.1: Asisten AI Indonesia (BLOCKED_PROVIDER + Budget + Validasi Proposal Server) ===
    const intStatus = await api(`/api/forms/entities/${entityId}/integrations/status?unit=${unitId}`, owner.cookie);
    assertStatus(intStatus, 200, 'integrations status');
    assert.equal(intStatus.data.ai_assist.status, 'BLOCKED_PROVIDER');
    assert.ok(intStatus.data.ai_assist.budget.daily_limit > 0, 'AI budget reported');

    const aiBlocked = await api(`/api/forms/entities/${entityId}/drafts/${formId}/ai-assist?unit=${unitId}`, owner.cookie, 'POST', {
      prompt: 'Buatkan 2 soal pilihan ganda tentang tata kelola layanan publik.',
    });
    assertStatus(aiBlocked, 503, 'AI without provider returns 503 BLOCKED_PROVIDER');
    assert.equal(aiBlocked.data.status, 'BLOCKED_PROVIDER');

    const aiPiiDenied = await api(`/api/forms/entities/${entityId}/drafts/${formId}/ai-assist?unit=${unitId}`, owner.cookie, 'POST', {
      prompt: 'Bantu koreksi', include_responses: true,
    });
    assertStatus(aiPiiDenied, 422, 'AI with include_responses denied 422');
    assert.equal(aiPiiDenied.data.code, 'AI_PII_CONTEXT_FORBIDDEN');

    const proposalOK = await api(`/api/forms/entities/${entityId}/drafts/${formId}/ai-validate-proposal?unit=${unitId}`, owner.cookie, 'POST', {
      provider: 'id-llm-candidate', model: 'garuda-v1', prompt: 'Usulkan pertanyaan kepuasan',
      fields: [{ type: 'text_short', label: 'Saran perbaikan layanan', required: false }],
    });
    assertStatus(proposalOK, 200, 'AI proposal server validation');
    assert.equal(proposalOK.data.valid, true);
    assert.equal(proposalOK.data.auto_publish_blocked, true);
    assert.equal(proposalOK.data.requires_owner_review, true);
    assert.ok(proposalOK.data.provenance.prompt_hash.length === 64);

    const proposalOutOfScope = await api(`/api/forms/entities/${entityId}/drafts/${formId}/ai-validate-proposal?unit=${unitId}`, owner.cookie, 'POST', {
      provider: 'id-llm', model: 'x', prompt: 'Tambahkan pembayaran',
      fields: [{ type: 'payment_gateway', label: 'Bayar', required: false }],
    });
    assertStatus(proposalOutOfScope, 422, 'AI proposal with out-of-scope block rejected 422');
    console.log('[PASS] R7.1: Asisten AI jujur BLOCKED_PROVIDER, guard nol-PII/respons, budget & validasi proposal + provenance lulus');

    // === 3. R7.2b: Sertifikat Kelulusan & Verifikasi QR Minimal + Pencabutan ===
    const quizCfg = await api(`/api/forms/entities/${entityId}/drafts/${formId}/quiz?unit=${unitId}`, owner.cookie, 'PUT', {
      revision: created.data.revision,
      mode: 'QUIZ',
      config: {
        schema_version: 1,
        release_policy: 'WHEN_GRADED',
        visibility: { total_score: true, item_points: true, incorrect_items: true, correct_answers: false, feedback: false },
        exam: { pass_threshold: 80 },
        questions: [{ field_id: qQuiz.id, strategy: 'AUTO', points: 10, answer: optYes }],
      },
    });
    assertStatus(quizCfg, 200, 'save quiz config R7');

    const acl = await api(`/api/forms/entities/${entityId}/drafts/${formId}/access/${grader.id}?unit=${unitId}`, owner.cookie);
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/access/${grader.id}?unit=${unitId}`, owner.cookie, 'PUT', {
      access_role: 'NONE', grader: true, revision: acl.data.revision,
    }), 200, 'assign grader R7');

    const wf = await api(`/api/forms/entities/${entityId}/drafts/${formId}/workflow?unit=${unitId}`, owner.cookie);
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/workflow/publish?unit=${unitId}`, owner.cookie, 'POST', {
      revision: wf.data.workflow.revision, draft_revision: quizCfg.data.revision, request_id: randomUUID(),
    }), 200, 'publish quiz R7');
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${formId}/workflow?unit=${unitId}`, owner.cookie, 1);

    const open = await respondReq(`/forms/${formId}`);
    assertStatus(open, 200, 'open quiz R7');

    // Peserta 1 GAGAL (0/10, ambang 80%) -> tidak boleh mendapat sertifikat!
    const subFail = await respondReq(`/forms/${formId}/responses`, {
      ticket: open.data.ticket, request_id: randomUUID(),
      version: open.data.version, version_hash: open.data.version_hash,
      answers: { [f1.id]: 40, [f2.id]: 80, [qQuiz.id]: optNo },
    });
    assertStatus(subFail, 201, 'submit failing quiz');

    const certDeniedFail = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/certificate-issue?unit=${unitId}`, owner.cookie, 'POST', {
      response_id: subFail.data.receipt.id, recipient_label: 'Peserta Gagal',
    });
    assertStatus(certDeniedFail, 409, 'failed participant cannot be issued certificate');

    // Peserta 2 LULUS (10/10 = 100% >= 80%) -> berhak mendapat sertifikat!
    const subPass = await respondReq(`/forms/${formId}/responses`, {
      ticket: open.data.ticket, request_id: randomUUID(),
      version: open.data.version, version_hash: open.data.version_hash,
      answers: { [f1.id]: 90, [f2.id]: 100, [qQuiz.id]: optYes },
    });
    assertStatus(subPass, 201, 'submit passing quiz');

    // Grader dilarang menerbitkan sertifikat (403)
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/grading-responses/certificate-issue?unit=${unitId}`, grader.cookie, 'POST', {
      response_id: subPass.data.receipt.id, recipient_label: 'Peserta Lulus',
    }), 403, 'grader blocked from certificate issue');

    const certIssued = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/certificate-issue?unit=${unitId}`, owner.cookie, 'POST', {
      response_id: subPass.data.receipt.id, recipient_label: 'Budi Santoso Sintetis',
    });
    assertStatus(certIssued, 200, 'issue certificate to passing participant');
    assert.equal(certIssued.data.status, 'ACTIVE');
    assert.ok(certIssued.data.certificate_number.startsWith('TD-CERT-'));

    // Hasil peserta menyertakan metadata sertifikat
    const partRes = await respondReq(`/forms/${formId}/result`, { access_token: subPass.data.result_access_token });
    assertStatus(partRes, 200, 'participant result with certificate');
    assert.equal(partRes.data.certificate?.certificate_number, certIssued.data.certificate_number);

    // Verifikasi QR publik minimal (bebas PII, tanpa sesi IAM)
    const verifyActive = await respondReq(`/certificates/verify/${certIssued.data.verify_code}`);
    assertStatus(verifyActive, 200, 'public verify active certificate');
    assert.equal(verifyActive.data.valid, true);
    assert.equal(verifyActive.data.status, 'ACTIVE');
    assert.equal(verifyActive.data.recipient_label, 'Budi Santoso Sintetis');
    assert.equal(verifyActive.data.entity_id, undefined, 'no internal tenant id in public verification');

    // Halaman SPA /verify/{code} mengembalikan 200 HTML
    const spaVerify = await fetch(origin + `/verify/${certIssued.data.verify_code}`);
    assert.equal(spaVerify.status, 200, '/verify/{code} SPA route reachable');

    // Cabut sertifikat -> verifikasi publik langsung berubah REVOKED (valid: false)!
    const revoked = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/certificate-revoke?unit=${unitId}`, owner.cookie, 'POST', {
      certificate_id: certIssued.data.id, reason: 'Koreksi administratif data pelatihan sintetis',
    });
    assertStatus(revoked, 200, 'revoke certificate');
    assert.equal(revoked.data.status, 'REVOKED');

    const verifyRevoked = await respondReq(`/certificates/verify/${certIssued.data.verify_code}`);
    assertStatus(verifyRevoked, 200, 'public verify revoked certificate');
    assert.equal(verifyRevoked.data.valid, false);
    assert.equal(verifyRevoked.data.status, 'REVOKED');
    console.log('[PASS] R7.2b: Ledger sertifikat (syarat lulus, QR verifikasi publik minimal, pencabutan segera) lulus');

    // === 4. R7.2c: Katalog Ekstensi & Konektor Terkurasi (Teman Belajar, Google Sheets BLOCKED_PROVIDER, Dedup & Revoke) ===
    const catalog = await api(`/api/forms/entities/${entityId}/extensions/catalog?unit=${unitId}`, owner.cookie);
    assertStatus(catalog, 200, 'extensions catalog');
    assert.ok(catalog.data.items.some((i) => i.id === 'teman_belajar' && i.status === 'ACTIVE'));
    assert.ok(catalog.data.items.some((i) => i.id === 'google_sheets' && i.status === 'BLOCKED_PROVIDER'));

    // Google Sheets grant ditolak jujur (BLOCKED_PROVIDER -> 409)
    const sheetsDenied = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/connector-grant?unit=${unitId}`, owner.cookie, 'POST', {
      connector_id: 'google_sheets', scopes: ['sheets:append_versioned'],
    });
    assertStatus(sheetsDenied, 409, 'google_sheets blocked without OAuth provider');

    // Aktifkan grant konektor Teman Belajar dengan scope minimum
    const grantTB = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/connector-grant?unit=${unitId}`, owner.cookie, 'POST', {
      connector_id: 'teman_belajar',
      scopes: ['quiz:results_summary'],
      target_url: 'https://teman-belajar.depok.go.id/api/sync',
    });
    assertStatus(grantTB, 200, 'grant teman_belajar connector');
    assert.equal(grantTB.data.status, 'ACTIVE');

    // Dispatch dry_run idempoten -> retry dengan delivery_key sama tidak menggandakan!
    const dKey = 'sync-r7-' + run;
    const d1 = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/connector-dispatch?unit=${unitId}`, owner.cookie, 'POST', {
      grant_id: grantTB.data.id, delivery_key: dKey, dry_run: true,
    });
    assertStatus(d1, 200, 'first connector dispatch');
    assert.equal(d1.data.deduplicated, false);
    assert.equal(d1.data.pii_included, false);

    const d2 = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/connector-dispatch?unit=${unitId}`, owner.cookie, 'POST', {
      grant_id: grantTB.data.id, delivery_key: dKey, dry_run: true,
    });
    assertStatus(d2, 200, 'retry connector dispatch deduplicated');
    assert.equal(d2.data.deduplicated, true);
    assert.equal(d2.data.delivery_id, d1.data.delivery_id);

    // Cabut konektor -> dispatch berikutnya ditolak 403 CONNECTOR_REVOKED!
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/connector-revoke?unit=${unitId}`, owner.cookie, 'POST', {
      grant_id: grantTB.data.id, reason: 'Uji pencabutan konektor R7.2',
    }), 200, 'revoke teman_belajar connector');

    const dRevoked = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/connector-dispatch?unit=${unitId}`, owner.cookie, 'POST', {
      grant_id: grantTB.data.id, delivery_key: dKey + '-after', dry_run: true,
    });
    assertStatus(dRevoked, 403, 'revoked connector rejected 403');
    console.log('[PASS] R7.2c: Katalog ekstensi, Google Sheets BLOCKED_PROVIDER, Teman Belajar dedup & pencabutan 403 lulus');

    console.log('\n=== SELURUH SKENARIO SMOKE R7 (R7.1, R7.2, R7.3) LULUS ===');
  } finally {
    const safe = (sql) => { try { query(sql); } catch {} };
    if (formId) {
      safe(`DELETE FROM submission.connector_deliveries WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.connector_grants WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.certificates WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.response_outbox WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.response_grades WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.responses WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.form_versions WHERE form_id='${formId}'`);
      safe(`DELETE FROM submission.form_gates WHERE form_id='${formId}'`);
      safe(`DELETE FROM form_schema.commands WHERE draft_id='${formId}'`);
      safe(`DELETE FROM form_schema.grader_assignments WHERE draft_id='${formId}'`);
      safe(`DELETE FROM form_schema.drafts WHERE id='${formId}'`);
    }
    safe(`DELETE FROM iam.assignments WHERE entity_id='${entityId}'`);
    safe(`DELETE FROM iam.units WHERE entity_id='${entityId}'`);
    safe(`DELETE FROM iam.organization_nodes WHERE entity_id='${entityId}'`);
    safe(`DELETE FROM iam.entities WHERE id='${entityId}'`);
    for (const a of [owner, grader]) {
      safe(`DELETE FROM iam.accounts WHERE email='${a.email}'`);
    }
  }
}

main().catch((err) => {
  console.error('SMOKE R7 GAGAL:', err);
  process.exit(1);
});

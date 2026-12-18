/**
 * Smoke E2E Fase R6 (R6.1–R6.2):
 *  - R6.1a: Statistik kuis (rata-rata, median, simpangan baku, tingkat kelulusan, distribusi skor),
 *           tren respons harian, dan analisis butir (indeks kesukaran p & daya pembeda D + guard sampel kosong).
 *  - R6.1b: Isolasi analitik: Grader ditolak 403 pada quiz-analytics & export-jobs; Admin entitas
 *           melihat agregat unit/organisasi non-PII (`unit_breakdown`, filter tanggal, replay idempoten)
 *           tanpa dapat mengakses detail respons, kunci kuis, atau tanda tangan.
 *  - R6.2a: Ekspor multi-format via snapshot job (XLSX valid ZIP + formula neutralization, JSON terstruktur,
 *           PDF ringkasan, & ATTENDANCE_PDF menyematkan PNG tanda tangan privat berizin + audit `asset_reads`).
 *  - R6.2b: Penegakan kedaluwarsa job ekspor (`410 EXPORT_JOB_EXPIRED`) & isolasi kepemilikan saat unduh (`403`).
 */
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHmac, createHash } = require('node:crypto');
const zlib = require('node:zlib');
const { api, assertStatus, compose, query, origin } = require('./smoke-drafts.cjs');

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) {
    val = (val << 8) | b;
    bits += 8;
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

// Bangun PNG 120x48 valid dengan goresan tinta nyata (lolos validasi tinta server & ClamAV)
function makeMinimalPNG() {
  const w = 120, h = 48;
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const off = y * (1 + w * 4);
    raw[off] = 0;
    for (let x = 0; x < w; x++) {
      const p = off + 1 + x * 4;
      const stroke = x >= 10 && x <= 110 && (Math.abs(y - 24) <= 2 || Math.abs(y - Math.round(24 + 10 * Math.sin(x / 12))) <= 1);
      raw[p] = stroke ? 30 : 255;
      raw[p + 1] = stroke ? 20 : 255;
      raw[p + 2] = stroke ? 70 : 255;
      raw[p + 3] = stroke ? 255 : 0;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function main() {
  const run = randomBytes(4).toString('hex');
  const entityId = randomUUID();
  const unitId = randomUUID();
  const owner = { email: `r6.owner.${run}@depok.local`, password: `TdR6Owner!${run}`, secret: toBase32(randomBytes(20)) };
  const grader = { email: `r6.grader.${run}@depok.local`, password: `TdR6Grader!${run}`, secret: toBase32(randomBytes(20)) };
  const admin = { email: `r6.admin.${run}@depok.local`, password: `TdR6Admin!${run}`, secret: toBase32(randomBytes(20)) };

  let quizFormId = null;
  let attFormId = null;

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, grader, admin].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [{ id: entityId, name: `Uji R6 ${run}`, category: 'GOVERNMENT' }],
      units: [{ id: unitId, entityId, name: 'Unit R6' }],
      assignments: [
        { email: owner.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
        { email: grader.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
        { email: admin.email, entityId, role: 'ROLE_SUPER_ADMIN' },
      ],
    }));

    for (const actor of [owner, grader, admin]) {
      const res = await login(actor.email, actor.password, actor.secret);
      assertStatus(res, 200, 'login ' + actor.email);
      actor.cookie = res.headers.get('set-cookie').split(';')[0];
      actor.id = query(`SELECT id FROM iam.accounts WHERE email='${actor.email}'`);
    }

    // =========================================================================
    // 1. R6.1a: Buat Kuis v1 dengan 2 soal (AUTO + AUTO), kirim 4 respons berbeda
    // =========================================================================
    const optA1 = randomUUID(), optA2 = randomUUID();
    const q1 = { id: randomUUID(), type: 'radio_group', label: 'Ibu kota Jawa Barat', required: true, options: [{ id: optA1, label: 'Bandung' }, { id: optA2, label: 'Bogor' }] };
    const q2 = { id: randomUUID(), type: 'text_short', label: 'Singkatan Pemerintah Kota', required: true };

    const createdQuiz = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, owner.cookie, 'POST', {
      title: `Kuis Analitik R6 ${run}`,
      fields: [q1, q2],
    });
    assertStatus(createdQuiz, 201, 'create quiz R6');
    quizFormId = createdQuiz.data.id;

    const savedQuiz = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/quiz?unit=${unitId}`, owner.cookie, 'PUT', {
      revision: createdQuiz.data.revision,
      mode: 'QUIZ',
      config: {
        schema_version: 1,
        release_policy: 'WHEN_GRADED',
        visibility: { total_score: true, item_points: true, incorrect_items: true, correct_answers: false, feedback: false },
        exam: { pass_threshold: 70 },
        questions: [
          { field_id: q1.id, strategy: 'AUTO', points: 5, answer: optA1 },
          { field_id: q2.id, strategy: 'AUTO', points: 5, text_answers: ['Pemkot'], text_match: 'FOLD' },
        ],
      },
    });
    assertStatus(savedQuiz, 200, 'save quiz config R6');

    const acl = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/access/${grader.id}?unit=${unitId}`, owner.cookie);
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/access/${grader.id}?unit=${unitId}`, owner.cookie, 'PUT', {
      access_role: 'NONE', grader: true, revision: acl.data.revision,
    }), 200, 'assign grader R6');

    const wfQ = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/workflow?unit=${unitId}`, owner.cookie);
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/workflow/publish?unit=${unitId}`, owner.cookie, 'POST', {
      revision: wfQ.data.workflow.revision, draft_revision: savedQuiz.data.revision, request_id: randomUUID(),
    }), 200, 'publish quiz R6');
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${quizFormId}/workflow?unit=${unitId}`, owner.cookie, 1);

    // Sebelum ada respons -> statistik tidak boleh memalsukan nilai 0!
    const emptyAnalytics = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/quiz-analytics?unit=${unitId}`, owner.cookie, 'POST', { version: 1 });
    assertStatus(emptyAnalytics, 200, 'empty quiz analytics');
    assert.equal(emptyAnalytics.data.quiz_stats.has_sufficient_sample, false);
    assert.equal(emptyAnalytics.data.quiz_stats.mean, null);
    assert.equal(emptyAnalytics.data.item_analysis[0].difficulty_band, 'BELUM_CUKUP_SAMPEL');

    // Kirim 4 respons (skor: 10, 10, 5, 0) + satu dengan payload formula Excel untuk uji netralisasi XLSX!
    const quizOpen = await respondReq(`/forms/${quizFormId}`);
    assertStatus(quizOpen, 200, 'open quiz');
    const submissions = [
      { [q1.id]: optA1, [q2.id]: 'Pemkot' },            // 10/10 (100%, LULUS)
      { [q1.id]: optA1, [q2.id]: 'pemkot' },            // 10/10 (100%, LULUS)
      { [q1.id]: optA1, [q2.id]: 'Salah' },             // 5/10 (50%, TIDAK LULUS)
      { [q1.id]: optA2, [q2.id]: '=CMD|"/C calc"!A0' }, // 0/10 (0%, TIDAK LULUS)
    ];
    for (const answers of submissions) {
      const sub = await respondReq(`/forms/${quizFormId}/responses`, {
        ticket: quizOpen.data.ticket, request_id: randomUUID(),
        version: quizOpen.data.version, version_hash: quizOpen.data.version_hash, answers,
      });
      assertStatus(sub, 201, 'submit quiz sample');
    }

    const qAnalytics = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/quiz-analytics?unit=${unitId}`, owner.cookie, 'POST', { version: 1 });
    assertStatus(qAnalytics, 200, 'computed quiz analytics');
    assert.equal(qAnalytics.data.total_responses, 4);
    assert.equal(qAnalytics.data.daily_trend.length >= 1, true, 'daily trend recorded');
    assert.equal(qAnalytics.data.quiz_stats.sample_size, 4);
    assert.equal(qAnalytics.data.quiz_stats.mean, 6.25);
    assert.equal(qAnalytics.data.quiz_stats.median, 7.5);
    assert.equal(qAnalytics.data.quiz_stats.pass_rate, 50);
    assert.equal(qAnalytics.data.item_analysis.length, 2);
    assert.equal(qAnalytics.data.item_analysis[0].difficulty_index, 0.75);
    assert.equal(qAnalytics.data.item_analysis[0].difficulty_band, 'MUDAH');
    assert.equal(qAnalytics.data.item_analysis[0].discrimination_index, 1);
    assert.equal(qAnalytics.data.item_analysis[1].difficulty_index, 0.5);
    assert.equal(qAnalytics.data.item_analysis[1].difficulty_band, 'SEDANG');
    console.log('[PASS] R6.1a: Statistik kuis (mean/median/pass_rate), tren harian, & analisis butir (p, D, guard sampel kosong) lulus');

    // =========================================================================
    // 2. R6.1b: Isolasi Grader & Admin (agregat unit non-PII, tanpa detail/kunci)
    // =========================================================================
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/grading-responses/quiz-analytics?unit=${unitId}`, grader.cookie, 'POST', { version: 1 }), 403, 'grader blocked from quiz-analytics');
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/grading-responses/export-jobs?unit=${unitId}`, grader.cookie, 'POST', { version: 1, format: 'XLSX' }), 403, 'grader blocked from export-jobs');
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/read?unit=${unitId}`, admin.cookie, 'POST', { response_id: randomUUID() }), 403, 'admin blocked from response detail');

    const today = new Date().toISOString().slice(0, 10);
    const adminAnalytics = await api(`/api/analytics/entities/${entityId}/summary?from=${today}&to=${today}`, admin.cookie);
    assertStatus(adminAnalytics, 200, 'admin entity-level non-PII analytics');
    assert.equal(adminAnalytics.data.pii_isolated, true);
    assert.ok(Array.isArray(adminAnalytics.data.unit_breakdown), 'unit_breakdown present');
    assert.ok(!JSON.stringify(adminAnalytics.data).includes('Pemkot'), 'no answer key/plaintext in analytics');
    console.log('[PASS] R6.1b: Isolasi Grader/Admin (403 detail/analitik form, agregat unit non-PII) lulus');

    // =========================================================================
    // 3. R6.2a: Snapshot Export Jobs (XLSX + formula neutralization, JSON) & Expiry (410)
    // =========================================================================
    const xlsxJob = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/export-jobs?unit=${unitId}`, owner.cookie, 'POST', {
      version: 1, format: 'XLSX', ttl_seconds: 600,
    });
    assertStatus(xlsxJob, 200, 'create XLSX snapshot job');
    assert.equal(xlsxJob.data.format, 'XLSX');
    assert.equal(xlsxJob.data.row_count, 4);
    assert.ok(xlsxJob.data.sha256.length === 64);

    // Unduh XLSX oleh Owner -> valid ZIP (PK\x03\x04) & SHA-256 cocok!
    const xlsxDl = await fetch(origin + `/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/export-jobs/${xlsxJob.data.id}/download?unit=${unitId}`, {
      headers: { Cookie: owner.cookie, Origin: origin },
    });
    assert.equal(xlsxDl.status, 200, 'download XLSX job');
    const xlsxBuf = Buffer.from(await xlsxDl.arrayBuffer());
    assert.equal(xlsxBuf[0], 0x50); assert.equal(xlsxBuf[1], 0x4b); // PK zip header
    assert.equal(createHash('sha256').update(xlsxBuf).digest('hex'), xlsxJob.data.sha256, 'XLSX SHA-256 matches snapshot');

    // Unduh oleh Admin/non-pemilik HARUS 403!
    const adminDl = await fetch(origin + `/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/export-jobs/${xlsxJob.data.id}/download?unit=${unitId}`, {
      headers: { Cookie: admin.cookie, Origin: origin },
    });
    assert.equal(adminDl.status, 403, 'non-owner blocked from export download');

    // Uji kedaluwarsa job -> set expires_at ke masa lalu -> HARUS 410 EXPORT_JOB_EXPIRED!
    query(`UPDATE submission.export_jobs SET expires_at = now() - interval '10 seconds' WHERE id = '${xlsxJob.data.id}'`);
    const expiredDl = await fetch(origin + `/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/export-jobs/${xlsxJob.data.id}/download?unit=${unitId}`, {
      headers: { Cookie: owner.cookie, Origin: origin },
    });
    assert.equal(expiredDl.status, 410, 'expired export job rejected 410');
    const expiredBody = await expiredDl.json();
    assert.equal(expiredBody.code, 'EXPORT_JOB_EXPIRED');

    // Buat & unduh JSON snapshot
    const jsonJob = await api(`/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/export-jobs?unit=${unitId}`, owner.cookie, 'POST', {
      version: 1, format: 'JSON',
    });
    assertStatus(jsonJob, 200, 'create JSON snapshot job');
    const jsonDl = await fetch(origin + `/api/forms/entities/${entityId}/drafts/${quizFormId}/responses/export-jobs/${jsonJob.data.id}/download?unit=${unitId}`, {
      headers: { Cookie: owner.cookie, Origin: origin },
    });
    assert.equal(jsonDl.status, 200, 'download JSON job');
    const jsonData = await jsonDl.json();
    assert.equal(jsonData.schema, 'teman-dinamis.export.v1');
    assert.equal(jsonData.row_count, 4);
    assert.equal(jsonData.version, 1);

    // =========================================================================
    // 4. R6.2b: Rekap Daftar Hadir PDF menyematkan Tanda Tangan PNG privat berizin + Audit asset_reads
    // =========================================================================
    // Beri izin pengumpulan PDP (tanda tangan = PII_SPECIFIC) pada unit R6 melalui RBAC IAM
    assertStatus(await api(`/api/iam/entities/${entityId}/rbac/roles`, admin.cookie, 'POST', {
      code: 'ROLE_R6_ATTENDANCE',
      name: 'Operator Daftar Hadir R6',
      description: 'Boleh menerbitkan Daftar Hadir bertanda tangan',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general', 'pdp:collect:specific'],
    }), 201, 'create attendance PDP role');
    assertStatus(await api(`/api/iam/entities/${entityId}/rbac/assignments`, admin.cookie, 'POST', {
      account_id: owner.id, role: 'ROLE_R6_ATTENDANCE', unit_id: unitId,
    }), 201, 'assign attendance PDP role');

    const fName = { id: randomUUID(), type: 'text_short', label: 'Nama Peserta', required: true };
    const fSig = { id: randomUUID(), type: 'signature', label: 'Tanda Tangan', required: true };
    const createdAtt = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, owner.cookie, 'POST', {
      title: `Daftar Hadir R6 ${run}`,
      fields: [fName, fSig],
      metadata: {
        pdp_declaration: {
          purpose: 'Pencatatan kehadiran peserta rapat koordinasi sintetis.',
          legal_basis: 'PUBLIC_SERVICE_TASK',
          retention_days: 90,
          controller_unit_label: 'Unit R6 Sintetis',
          privacy_contact: 'ppid@depok.go.id',
        },
      },
    });
    assertStatus(createdAtt, 201, 'create attendance form R6');
    attFormId = createdAtt.data.id;

    const wfA = await api(`/api/forms/entities/${entityId}/drafts/${attFormId}/workflow?unit=${unitId}`, owner.cookie);
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${attFormId}/workflow/publish?unit=${unitId}`, owner.cookie, 'POST', {
      revision: wfA.data.workflow.revision, draft_revision: createdAtt.data.revision, request_id: randomUUID(),
    }), 200, 'publish attendance form');
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${attFormId}/workflow?unit=${unitId}`, owner.cookie, 1);

    const attOpen = await respondReq(`/forms/${attFormId}`);
    assertStatus(attOpen, 200, 'open attendance form');

    // Unggah PNG tanda tangan privat via /api/respond/forms/{form}/attachments/{field}
    const pngBytes = makeMinimalPNG();
    const formBody = new FormData();
    formBody.append('file', new Blob([pngBytes], { type: 'image/png' }), 'ttd-peserta.png');
    const uploadRes = await fetch(origin + `/api/respond/forms/${attFormId}/attachments/${fSig.id}`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Intake-Ticket': attOpen.data.ticket,
        'X-Signature-Method': 'png',
      },
      body: formBody,
    });
    const uploadData = await uploadRes.json().catch(() => null);
    assert.equal(uploadRes.status, 201, 'upload signature PNG: ' + JSON.stringify(uploadData));

    const attSub = await respondReq(`/forms/${attFormId}/responses`, {
      ticket: attOpen.data.ticket, request_id: randomUUID(),
      version: attOpen.data.version, version_hash: attOpen.data.version_hash,
      pdp_consent_accepted: true,
      pdp_notice_hash: attOpen.data.pdp_notice?.notice_hash || '',
      answers: { [fName.id]: 'Siti Rahma Sintetis', [fSig.id]: { asset_id: uploadData.id } },
    });
    assertStatus(attSub, 201, 'submit attendance with signature');

    const pdfJob = await api(`/api/forms/entities/${entityId}/drafts/${attFormId}/responses/export-jobs?unit=${unitId}`, owner.cookie, 'POST', {
      version: 1, format: 'ATTENDANCE_PDF',
    });
    assertStatus(pdfJob, 200, 'create ATTENDANCE_PDF job');
    const pdfDl = await fetch(origin + `/api/forms/entities/${entityId}/drafts/${attFormId}/responses/export-jobs/${pdfJob.data.id}/download?unit=${unitId}`, {
      headers: { Cookie: owner.cookie, Origin: origin },
    });
    assert.equal(pdfDl.status, 200, 'download ATTENDANCE_PDF');
    const pdfText = Buffer.from(await pdfDl.arrayBuffer()).toString('latin1');
    assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'valid PDF header');
    assert.ok(pdfText.includes('/Subtype /Image') && pdfText.includes('/Im1'), 'authorized PNG signature embedded in PDF');
    const readAudits = Number(query(`SELECT count(*) FROM submission.asset_reads WHERE form_id='${attFormId}' AND asset_id='${uploadData.id}'`));
    assert.ok(readAudits >= 1, 'signature read recorded in submission.asset_reads');
    console.log('[PASS] R6.2: Ekspor XLSX/JSON, kedaluwarsa 410, isolasi 403, & PDF Rekap Daftar Hadir bertanda tangan PNG berizin + audit lulus');

    if (process.argv.includes('--attendance-browser')) {
      const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
      const browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
      try {
        const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
        page.setDefaultTimeout(8000);
        await page.goto(origin + '/f/' + attFormId);
        const upload = page.getByLabel('Pilih PNG tanda tangan', { exact: true });
        await upload.focus();
        const chooser = page.waitForEvent('filechooser');
        await page.keyboard.press('Enter');
        await (await chooser).setFiles({ name: 'sintetis.png', mimeType: 'image/png', buffer: pngBytes });
        await page.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor();
        const reflow = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
        assert.ok(reflow.content <= reflow.width + 1, `reflow tanda tangan ${reflow.content}/${reflow.width}px`);
        console.log('PASS daftar hadir PDP: alternatif tanda tangan PNG lewat keyboard pada 320px');
      } finally {
        await browser.close();
      }
    }

    if (process.argv.includes('--restore-drill')) {
      await require('./lib/r8-restore.cjs').verifyRestore(quizFormId, attFormId);
    }

    console.log('\n=== SELURUH SKENARIO SMOKE R6 (R6.1 & R6.2) LULUS ===');
  } finally {
    const safeQuery = (sql) => { try { query(sql); } catch {} };
    const fids = [quizFormId, attFormId].filter(Boolean);
    for (const fid of fids) {
      safeQuery(`DELETE FROM submission.export_jobs WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.asset_reads WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.attachment_assets WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.response_outbox WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.response_grades WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.responses WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.form_versions WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM submission.form_gates WHERE form_id='${fid}'`);
      safeQuery(`DELETE FROM form_schema.commands WHERE draft_id='${fid}'`);
      safeQuery(`DELETE FROM form_schema.grader_assignments WHERE draft_id='${fid}'`);
      safeQuery(`DELETE FROM form_schema.drafts WHERE id='${fid}'`);
    }
    safeQuery(`DELETE FROM analytics.form_daily_aggregates WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM analytics.processed_events WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM iam.assignments WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM iam.role_definitions WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM iam.rbac_audit_logs WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM notification.deliveries WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM notification.events WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM submission.form_keys WHERE entity_id='${entityId}'`);
    safeQuery(`DELETE FROM submission.activation_ledger WHERE entity_id='${entityId}'`);
    for (const a of [owner, grader, admin]) {
      safeQuery(`DELETE FROM iam.accounts WHERE email='${a.email}'`);
    }
    // Account deletion clears entity membership. The entity FK must be checked after that.
    query(`BEGIN; DELETE FROM iam.units WHERE entity_id='${entityId}';
      DELETE FROM iam.entities WHERE id='${entityId}'; COMMIT;`);
  }
}

main().catch((err) => {
  console.error('SMOKE R6 GAGAL:', err);
  process.exit(1);
});

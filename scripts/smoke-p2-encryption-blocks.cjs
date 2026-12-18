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
  for (let i = 0; i < 40; i++) {
    const res = await api(path, cookie);
    if (res.status === 200 && res.data?.workflow?.effective_status === 'PUBLISHED' &&
      res.data.workflow.effective_version >= expectedVersion && !res.data.workflow.pending) {
      return res.data.workflow;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Timeout menunggu status efektif PUBLISHED untuk ' + path);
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

async function downloadText(path, cookie) {
  const res = await fetch(origin + path, { headers: { Origin: origin, Cookie: cookie } });
  const text = await res.text();
  return { status: res.status, text };
}

async function main() {
  const run = randomBytes(4).toString('hex');
  const entityId = randomUUID();
  const unitId = randomUUID();
  const mkAcc = (tag) => ({
    email: `p2-${tag}-${run}@example.invalid`,
    password: `P2Sandi!${run}99`,
    secret: base32(randomBytes(20)),
  });
  const superAdmin = mkAcc('sa');
  const ownerPdp = mkAcc('own');
  const staffEmail = `p2-staff-${run}@example.invalid`;
  const staffPwd = `P2Staff!${run}88`;
  const syntheticNip = '199001012020011001';
  const syntheticPhone = '081234567890';
  const nik1 = '3276010101900001';
  const nik2 = '3276010101900002';
  const dlpNip = '198805152019031005';

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [superAdmin, ownerPdp].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [{ id: entityId, name: 'P2 Instansi Uji ' + run, category: 'GOVERNMENT' }],
      units: [{ id: unitId, entityId, name: 'Unit P2 Layanan ' + run }],
      assignments: [
        { email: superAdmin.email, entityId, role: 'ROLE_SUPER_ADMIN' },
        { email: ownerPdp.email, entityId, unitId, role: 'ROLE_FORM_CREATOR' },
      ],
    }));

    for (const acc of [superAdmin, ownerPdp]) {
      const login = await loginWithBase32(acc.email, acc.password, acc.secret);
      assertStatus(login, 200, 'login ' + acc.email);
      acc.cookie = login.headers.get('set-cookie').split(';')[0];
      acc.id = query(`SELECT id FROM iam.accounts WHERE email='${acc.email}'`).trim();
    }

    const rbacBase = `/api/iam/entities/${entityId}/rbac`;

    // Buat peran kustom dengan izin PDP lengkap untuk ownerPdp
    assertStatus(await api(`${rbacBase}/roles`, superAdmin.cookie, 'POST', {
      code: 'ROLE_PDP_FULL_UJI',
      name: 'Pengelola PDP Lengkap Uji',
      description: 'Mengumpulkan, membuka, dan mengekspor PDP pada unit uji',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general', 'pdp:collect:specific', 'pdp:responses:unmask', 'pdp:responses:export'],
    }), 201, 'buat peran PDP penuh');
    assertStatus(await api(`${rbacBase}/assignments`, superAdmin.cookie, 'POST', {
      account_id: ownerPdp.id, role: 'ROLE_PDP_FULL_UJI', unit_id: unitId,
    }), 201, 'tugaskan peran PDP penuh ke ownerPdp');

    // === 1. P2.1a: Enkripsi Tingkat Kolom & Blind Index pada iam.account_profiles ===
    const staffRes = await api(`${rbacBase}/users`, superAdmin.cookie, 'POST', {
      email: staffEmail,
      password: staffPwd,
      full_name: 'Pegawai Enkripsi P2',
      employee_id: syntheticNip,
      job_title: 'Analis PDP',
      phone: syntheticPhone,
      assignments: [{ role: 'ROLE_FORM_CREATOR', unit_id: unitId }],
    });
    assertStatus(staffRes, 201, 'buat akun pegawai dengan NIP/kontak terenkripsi');
    const staffId = staffRes.data.user.id;

    // Verifikasi DB: kolom plaintext kosong, kolom *_enc berformat v1:..., *_masked & *_blind terisi!
    const dbProfile = query(
      `SELECT employee_id, phone, left(employee_id_enc, 3), employee_id_masked, length(employee_id_blind), left(phone_enc, 3), phone_masked
       FROM iam.account_profiles WHERE account_id='${staffId}'`,
    );
    assert.equal(dbProfile, `||v1:|1990**********1001|64|v1:|0812****7890`, 'kolom plaintext IAM kosong dan ciphertext/mask/blind terisi');

    // Unmask mendekripsi dari ciphertext dengan verifikasi AAD
    const unmaskStaff = await api(`${rbacBase}/users/${staffId}/unmask`, superAdmin.cookie, 'POST', {
      reason: 'Verifikasi enkripsi kolom profil P2',
    });
    assertStatus(unmaskStaff, 200, 'unmask profil terenkripsi berhasil');
    assert.equal(unmaskStaff.data.employee_id, syntheticNip);
    assert.equal(unmaskStaff.data.phone, syntheticPhone);

    // === 2. P2.3: Profil Skema Aditif teman-dinamis/4 (Blok Baru + PDP Otomatis) ===
    // Awalan unique_numbering bermuatan NIK wajib ditolak 422
    const badPrefix = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, ownerPdp.cookie, 'POST', {
      title: 'Uji Prefix Terlarang ' + run,
      fields: [{ id: randomUUID(), type: 'unique_numbering', label: 'Nomor', required: false, config: { prefix: 'NIK-2026', padding: 5 } }],
    });
    assertStatus(badPrefix, 422, 'prefix unique_numbering bermuatan NIK wajib ditolak 422');

    const fNik = randomUUID();
    const fNote = randomUUID(); // Non-PDP untuk uji Runtime DLP
    const fToggle = randomUUID();
    const fCounter = randomUUID();
    const fTags = randomUUID();
    const fSlider = randomUUID();
    const fAddress = randomUUID();
    const fSeq = randomUUID();
    const fQr = randomUUID();
    const fGps = randomUUID();

    const draftV4 = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, ownerPdp.cookie, 'POST', {
      title: 'Formulir Layanan v4 PDP ' + run,
      fields: [
        { id: fNik, type: 'text_short', label: 'NIK Pemohon', required: true, config: { format: 'nik16', unique_value: true } },
        { id: fNote, type: 'text_long', label: 'Catatan Layanan', required: false, config: {} },
        { id: fToggle, type: 'toggle', label: 'Bersedia Dihubungi', required: true, config: { left_label: 'Tidak', right_label: 'Ya' } },
        { id: fCounter, type: 'counter', label: 'Jumlah Anggota', required: true, config: { min: 1, max: 20, step: 1 } },
        { id: fTags, type: 'tags', label: 'Kategori Kebutuhan', required: true, config: { max_choices: 5 } },
        { id: fSlider, type: 'slider', label: 'Tingkat Urgensi', required: true, config: { min: 0, max: 100, step: 5 } },
        { id: fAddress, type: 'address', label: 'Alamat Domisili', required: true, config: {} },
        { id: fSeq, type: 'unique_numbering', label: 'Nomor Registrasi', required: false, config: { prefix: 'UJI', padding: 4 } },
        { id: fQr, type: 'code_scanner', label: 'Kode Dokumen', required: true, config: { max_length: 200 } },
        { id: fGps, type: 'gps_location', label: 'Titik Lokasi', required: true, config: {} },
      ],
      metadata: {
        pdp_declaration: {
          purpose: 'Pendataan layanan publik dan verifikasi pemohon Kota Depok.',
          legal_basis: 'PUBLIC_SERVICE_TASK',
          retention_days: 30,
          controller_unit_label: 'Dinas Uji P2 Kota Depok',
          privacy_contact: 'ppid@depok.go.id',
        },
      },
    });
    assertStatus(draftV4, 201, 'buat draf profil teman-dinamis/4 dengan blok aditif');
    const formId = draftV4.data.id;
    assert.equal(draftV4.data.compiled_schema?.['x-schema-version'], 4, 'x-schema-version = 4');
    assert.equal(draftV4.data.compiled_schema?.['x-domain-validation'], 'teman-dinamis/4', 'x-domain-validation = teman-dinamis/4');
    const findingCodes = (draftV4.data.pdp_assessment?.findings || []).map((f) => f.pattern_code);
    assert(findingCodes.includes('PDP_NIK'), 'PDP_NIK terdeteksi');
    assert(findingCodes.includes('PDP_ADDRESS_DOB'), 'blok address otomatis memicu PDP_ADDRESS_DOB');
    assert(findingCodes.includes('PDP_GEO_EXACT'), 'blok gps_location otomatis memicu PDP_GEO_EXACT');

    // Terbitkan formulir v4
    const wf = await api(`/api/forms/entities/${entityId}/drafts/${formId}/workflow?unit=${unitId}`, ownerPdp.cookie);
    assertStatus(wf, 200, 'get workflow formulir v4');
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/workflow/publish?unit=${unitId}`, ownerPdp.cookie, 'POST', {
      revision: wf.data.workflow.revision,
      draft_revision: draftV4.data.revision,
      request_id: randomUUID(),
    }), 200, 'terbitkan formulir v4');
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${formId}/workflow?unit=${unitId}`, ownerPdp.cookie, 1);

    // === 3. P2.1b: Enkripsi Per-Field, Runtime DLP, Blind Index, Unique Numbering ===
    const snap = await respondReq(`/forms/${formId}`);
    assertStatus(snap, 200, 'muat halaman responden formulir v4');

    const makeAnswers = (nikVal, noteText) => ({
      [fNik]: nikVal,
      [fNote]: noteText,
      [fToggle]: true,
      [fCounter]: 3,
      [fTags]: ['Prioritas', 'Depok'],
      [fSlider]: 75,
      [fAddress]: { street: 'Jl. Margonda Raya No. 54', rt_rw: '001/002', kelurahan: 'Depok', kecamatan: 'Pancoran Mas', kota: 'Kota Depok', postal_code: '16431' },
      [fQr]: 'QR-DOC-2026-001',
      [fGps]: { lat: -6.402484, lng: 106.794241, accuracy: 12 },
    });

    // Submit respons #1 (mengandung NIP sintetis di teks bebas fNote -> uji Runtime DLP!)
    const sub1 = await respondReq(`/forms/${formId}/responses`, {
      ticket: snap.data.ticket,
      request_id: randomUUID(),
      version: snap.data.version,
      version_hash: snap.data.version_hash,
      answers: makeAnswers(nik1, `Mohon bantuan untuk pegawai NIP ${dlpNip} di kecamatan.`),
      pdp_consent_accepted: true,
      pdp_notice_hash: snap.data.pdp_notice.notice_hash,
    });
    assertStatus(sub1, 201, 'kirim respons #1 v4 dengan PDP + runtime DLP');
    const resp1Id = sub1.data.receipt.id;

    // Verifikasi PostgreSQL: ZERO plaintext NIK/NIP/alamat, ciphertext AES-256-GCM, dlp_flagged=true, unique_numbering=UJI-0001
    const dbAnsRaw = query(`SELECT answers::text FROM submission.responses WHERE id='${resp1Id}'`);
    assert(!dbAnsRaw.includes(nik1), 'DB tidak boleh mengandung plaintext NIK');
    assert(!dbAnsRaw.includes(dlpNip), 'DB tidak boleh mengandung plaintext NIP hasil runtime DLP');
    assert(!dbAnsRaw.includes('Margonda'), 'DB tidak boleh mengandung plaintext alamat');
    assert(dbAnsRaw.includes('"alg": "AES-256-GCM"') || dbAnsRaw.includes('"alg":"AES-256-GCM"'), 'DB menyimpan objek terenkripsi AES-256-GCM');
    assert(dbAnsRaw.includes('UJI-0001'), 'unique_numbering membangkitkan UJI-0001');
    const dbMeta = query(`SELECT dlp_flagged, pii_expires_at IS NOT NULL, pii_purged_at IS NULL FROM submission.responses WHERE id='${resp1Id}'`);
    assert.equal(dbMeta, 't|t|t', 'dlp_flagged=true, pii_expires_at terisi, belum purged');
    const keyCount = query(`SELECT count(*) FROM submission.form_keys WHERE form_id='${formId}'`);
    assert.equal(keyCount, '1', 'wrapped DEK tersimpan di submission.form_keys');

    // Uji Blind Index: submit respons #2 dengan NIK SAMA harus ditolak 409 DUPLICATE_VALUE!
    const dupRes = await respondReq(`/forms/${formId}/responses`, {
      ticket: snap.data.ticket,
      request_id: randomUUID(),
      version: snap.data.version,
      version_hash: snap.data.version_hash,
      answers: makeAnswers(nik1, 'Catatan tanpa angka sensitif'),
      pdp_consent_accepted: true,
      pdp_notice_hash: snap.data.pdp_notice.notice_hash,
    });
    assertStatus(dupRes, 409, 'Blind Index menolak duplikasi NIK sintetis dengan 409');
    assert.equal(dupRes.data?.code, 'DUPLICATE_VALUE');

    // Submit respons #2 dengan NIK berbeda -> diterima 201 dan nomor urut UJI-0002
    const sub2 = await respondReq(`/forms/${formId}/responses`, {
      ticket: snap.data.ticket,
      request_id: randomUUID(),
      version: snap.data.version,
      version_hash: snap.data.version_hash,
      answers: makeAnswers(nik2, 'Pelayanan baik dan cepat.'),
      pdp_consent_accepted: true,
      pdp_notice_hash: snap.data.pdp_notice.notice_hash,
    });
    assertStatus(sub2, 201, 'respons #2 dengan NIK berbeda diterima 201');
    const resp2Id = sub2.data.receipt.id;
    const dbAns2 = query(`SELECT answers::text FROM submission.responses WHERE id='${resp2Id}'`);
    assert(dbAns2.includes('UJI-0002'), 'unique_numbering atomik berlanjut ke UJI-0002');

    // === 4. Masking Default, Isolasi Admin Non-Pemilik, & Unmask/Ekspor Teraudit ===
    const readDefault = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/read?unit=${unitId}`, ownerPdp.cookie, 'POST', { response_id: resp1Id });
    assertStatus(readDefault, 200, 'READ default berhasil');
    assert.equal(readDefault.data.answers[fNik], '3276********0001', 'READ default hanya mengembalikan NIK tersamar');
    assert.equal(readDefault.data.answers[fAddress], '[TERENKRIPSI · PDP]', 'READ default menyamarkan alamat');
    assert(String(readDefault.data.answers[fGps]).startsWith('-6.40, 106.79'), 'READ default membulatkan GPS 2 desimal');
    assert.equal(readDefault.data.has_encrypted_pdp, true);
    assert.equal(readDefault.data.dlp_flagged, true);
    assert(!JSON.stringify(readDefault.data).includes(nik1), 'READ default bebas plaintext NIK');
    assert(!JSON.stringify(readDefault.data).includes(dlpNip), 'READ default bebas plaintext NIP DLP');

    // Admin non-pemilik ditolak READ, UNMASK, dan EXPORT
    assertStatus(await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/unmask?unit=${unitId}`, superAdmin.cookie, 'POST', {
      response_id: resp1Id, reason: 'Mencoba bypass admin non-pemilik',
    }), 403, 'admin non-pemilik ditolak unmask respons akun lain');

    // Ekspor CSV default (tersamar) bebas plaintext
    const csvMasked = await downloadText(`/api/forms/entities/${entityId}/drafts/${formId}/responses/export?unit=${unitId}&version=1`, ownerPdp.cookie);
    assert.equal(csvMasked.status, 200, 'ekspor CSV tersamar berhasil');
    assert(!csvMasked.text.includes(nik1) && csvMasked.text.includes('3276********0001'), 'CSV default tersamar tanpa plaintext NIK');

    // UNMASK oleh pemilik berizin dengan alasan valid -> mengembalikan plaintext + audit bebas plaintext
    const unmaskedResp = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/unmask?unit=${unitId}`, ownerPdp.cookie, 'POST', {
      response_id: resp1Id, reason: 'Verifikasi identitas pemohon bantuan sosial',
    });
    assertStatus(unmaskedResp, 200, 'UNMASK oleh pemilik berizin berhasil');
    assert.equal(unmaskedResp.data.answers[fNik], nik1, 'NIK berhasil didekripsi');
    assert(String(unmaskedResp.data.answers[fNote]).includes(dlpNip), 'teks DLP berhasil didekripsi');
    assert.equal(unmaskedResp.data.answers[fAddress].street, 'Jl. Margonda Raya No. 54', 'alamat berhasil didekripsi');

    // Ekspor CSV terbuka oleh pemilik berizin dengan alasan valid
    const csvOpen = await downloadText(`/api/forms/entities/${entityId}/drafts/${formId}/responses/export?unit=${unitId}&version=1&unmask=1&reason=${encodeURIComponent('Pelaporan resmi verifikasi layanan')}`, ownerPdp.cookie);
    assert.equal(csvOpen.status, 200, 'ekspor CSV terbuka teraudit berhasil');
    assert(csvOpen.text.includes(nik1) && csvOpen.text.includes(nik2), 'CSV terbuka berisi NIK hasil dekripsi');

    // Verifikasi audit log & outbox bebas plaintext NIK/NIP
    const auditLogsRaw = query(`SELECT action || '|' || reason FROM submission.pdp_access_logs WHERE form_id='${formId}' ORDER BY created_at`);
    assert(auditLogsRaw.includes('pdp:response_unmask') && auditLogsRaw.includes('pdp:response_export'), 'audit unmask & export tercatat');
    assert(!auditLogsRaw.includes(nik1) && !auditLogsRaw.includes(dlpNip), 'pdp_access_logs bebas plaintext PII');
    const outboxRaw = query(`SELECT event_type || '|' || payload::text FROM submission.response_outbox WHERE form_id='${formId}'`);
    assert(!outboxRaw.includes(nik1) && !outboxRaw.includes(dlpNip), 'response_outbox/SSE/webhook bebas plaintext PII');

    // === 5. P2.2: Retensi Otomatis (Purge Expired PDP) ===
    query(`UPDATE submission.responses SET pii_expires_at = now() - interval '1 day' WHERE id='${resp1Id}'`);
    const purged = query(`SELECT submission.purge_expired_pdp(50)`);
    assert(Number(purged) >= 1, 'purge_expired_pdp membersihkan respons kedaluwarsa');

    const afterPurge = query(`SELECT pii_purged_at IS NOT NULL, answers::text FROM submission.responses WHERE id='${resp1Id}'`);
    assert(afterPurge.startsWith('t|'), 'pii_purged_at terisi');
    assert(afterPurge.includes('"purged": true') || afterPurge.includes('"purged":true'), 'field terenkripsi diganti status purged');
    assert(!afterPurge.includes('"ct"'), 'ciphertext sudah terhapus dari respons kedaluwarsa');
    const blindLeft = query(`SELECT count(*) FROM submission.pdp_blind_indexes WHERE response_id='${resp1Id}'`);
    assert.equal(blindLeft, '0', 'blind index respons kedaluwarsa sudah terhapus');

    // Total agregat respons & ledger idempotensi tetap utuh (= 2)
    const summaryAfter = await api(`/api/forms/entities/${entityId}/drafts/${formId}/responses/summary?unit=${unitId}`, ownerPdp.cookie, 'POST', { version: 1 });
    assertStatus(summaryAfter, 200, 'SUMMARY tetap berjalan pasca-retensi');
    assert.equal(summaryAfter.data.total, 2, 'hitungkan total agregat respons tetap utuh (= 2)');

    // === 6. Kompatibilitas Mundur Profil Lama teman-dinamis/1 (Non-PDP) ===
    const fLegacy = randomUUID();
    const draftV1 = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, ownerPdp.cookie, 'POST', {
      title: 'Survei Kepuasan Non-PDP v1 ' + run,
      fields: [{ id: fLegacy, type: 'text_short', label: 'Nama Unit Layanan', required: true, config: { format: 'none' } }],
    });
    assertStatus(draftV1, 201, 'buat draf non-PDP lama v1');
    assert.equal(draftV1.data.compiled_schema?.['x-domain-validation'], 'teman-dinamis/1', 'profil tetap teman-dinamis/1 untuk draf lama');
    assert.equal(draftV1.data.pdp_assessment?.has_pdp_fields, false, 'draf non-PDP tidak memicu kewajiban PDP');

    console.log('smoke-p2-encryption-blocks: PASS (seluruh 6 skenario P2.1a, P2.1b, P2.2, P2.3 & kompatibilitas v1 terverifikasi)');
  } finally {
    const emails = [superAdmin.email, ownerPdp.email, staffEmail].map((e) => `'${e}'`).join(',');
    try {
      query(`BEGIN;
        DELETE FROM submission.pdp_access_logs WHERE entity_id = '${entityId}';
        DELETE FROM submission.pdp_blind_indexes WHERE entity_id = '${entityId}';
        DELETE FROM submission.field_sequences WHERE entity_id = '${entityId}';
        DELETE FROM submission.form_keys WHERE entity_id = '${entityId}';
        DELETE FROM submission.response_outbox WHERE entity_id = '${entityId}';
        DELETE FROM submission.intake_ledger WHERE entity_id = '${entityId}';
        DELETE FROM submission.responses WHERE entity_id = '${entityId}';
        DELETE FROM submission.form_versions WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.form_gates WHERE entity_id = '${entityId}';
        DELETE FROM submission.activation_ledger WHERE entity_id = '${entityId}';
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
    } catch (cleanupErr) {
      console.error('Cleanup warning:', cleanupErr.message);
    }
  }
}

main().catch((err) => {
  console.error('smoke-p2-encryption-blocks FAIL:', err);
  process.exit(1);
});

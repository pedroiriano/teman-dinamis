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

function totpFromBase32(secretBase32, stepOffset = 0) {
  const secret = decodeBase32(secretBase32);
  const step = Math.floor(Date.now() / 30000) + stepOffset;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(code).padStart(6, '0');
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

async function main() {
  const run = randomBytes(4).toString('hex');
  const entityId = randomUUID();
  const unitPlain = randomUUID();
  const unitPdp = randomUUID();
  const mkAcc = (tag) => ({
    email: `pdp-${tag}-${run}@example.invalid`,
    password: `PdpSandi!${run}99`,
    secret: base32(randomBytes(20)),
  });
  const superAdmin = mkAcc('sa');
  const creatorPlain = mkAcc('plain'); // Hanya ROLE_FORM_CREATOR (tanpa pdp:collect:*)
  const creatorPdp = mkAcc('pdp');     // Akan diberi peran kustom dengan pdp:collect:general
  const syntheticNip = '199001012020011001';
  const syntheticPhone = '081234567890';
  const createdEmail = `pdp-staff-${run}@example.invalid`;
  const createdPwd = `PdpStaff!${run}77`;

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [superAdmin, creatorPlain, creatorPdp].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [{ id: entityId, name: 'PDP Instansi Uji ' + run, category: 'GOVERNMENT' }],
      units: [
        { id: unitPlain, entityId, name: 'Unit Non-PDP ' + run },
        { id: unitPdp, entityId, name: 'Unit Layanan PDP ' + run },
      ],
      assignments: [
        { email: superAdmin.email, entityId, role: 'ROLE_SUPER_ADMIN' },
        { email: creatorPlain.email, entityId, unitId: unitPlain, role: 'ROLE_FORM_CREATOR' },
        { email: creatorPdp.email, entityId, unitId: unitPdp, role: 'ROLE_FORM_CREATOR' },
      ],
    }));

    for (const acc of [superAdmin, creatorPlain, creatorPdp]) {
      const login = await loginWithBase32(acc.email, acc.password, acc.secret);
      assertStatus(login, 200, 'login ' + acc.email);
      acc.cookie = login.headers.get('set-cookie').split(';')[0];
      acc.id = query(`SELECT id FROM iam.accounts WHERE email='${acc.email}'`).trim();
    }

    const rbacBase = `/api/iam/entities/${entityId}/rbac`;

    // Buat peran kustom dengan pdp:collect:general dan tugaskan ke creatorPdp pada unitPdp
    assertStatus(await api(`${rbacBase}/roles`, superAdmin.cookie, 'POST', {
      code: 'ROLE_UNIT_PDP_GEN',
      name: 'Operator PDP Umum Uji',
      description: 'Boleh menerbitkan formulir PDP Umum',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general'],
    }), 201, 'buat peran kustom PDP Umum');
    assertStatus(await api(`${rbacBase}/assignments`, superAdmin.cookie, 'POST', {
      account_id: creatorPdp.id, role: 'ROLE_UNIT_PDP_GEN', unit_id: unitPdp,
    }), 201, 'tugaskan peran PDP Umum ke creatorPdp');

    // === SKENARIO 1: P1.1 & P1.2 — Unit tanpa pdp:collect:general ditolak terbit ===
    const fNikPlain = randomUUID();
    const fKwPlain = randomUUID();
    const draftPlainRes = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitPlain}`, creatorPlain.cookie, 'POST', {
      title: 'Formulir Uji Blokir PDP ' + run,
      fields: [{ id: fNikPlain, type: 'text_short', label: 'NIK Peserta', required: true, config: { format: 'nik16' } }],
    });
    assertStatus(draftPlainRes, 201, 'simpan draf dengan field nik16');
    assert.equal(draftPlainRes.data.pdp_assessment?.has_pdp_fields, true, 'pdp_assessment mendeteksi nik16');
    assert.equal(draftPlainRes.data.pdp_assessment?.highest_class, 'PII_GENERAL');
    const draftPlainId = draftPlainRes.data.id;

    const wfPlain = await api(`/api/forms/entities/${entityId}/drafts/${draftPlainId}/workflow?unit=${unitPlain}`, creatorPlain.cookie);
    assertStatus(wfPlain, 200, 'get workflow unit tanpa PDP');
    assert.equal(wfPlain.data.pdp_capabilities.collect_general, false, 'unit biasa tidak punya collect_general');

    const blockedPublish = await api(`/api/forms/entities/${entityId}/drafts/${draftPlainId}/workflow/publish?unit=${unitPlain}`, creatorPlain.cookie, 'POST', {
      revision: wfPlain.data.workflow.revision,
      draft_revision: draftPlainRes.data.revision,
      request_id: randomUUID(),
    });
    assertStatus(blockedPublish, 403, 'publish ditolak 403 saat kurang kapabilitas PDP');
    assert.equal(blockedPublish.data?.code, 'PDP_SCOPE_FORBIDDEN', 'kode error PDP_SCOPE_FORBIDDEN');

    // === SKENARIO 2: P1.1 — Override false-positive ditolak pada nik16, diterima pada kata kunci teks ===
    const badOverride = await api(`/api/forms/entities/${entityId}/drafts/${draftPlainId}?unit=${unitPlain}`, creatorPlain.cookie, 'PUT', {
      revision: draftPlainRes.data.revision,
      title: draftPlainRes.data.title,
      fields: draftPlainRes.data.fields,
      metadata: {
        pdp_overrides: [{ field_id: fNikPlain, classification: 'NONE', reason: 'Mencoba mengecualikan format nik16 yang eksplisit' }],
      },
    });
    assertStatus(badOverride, 422, 'override pada format nik16 wajib ditolak');

    // Ganti ke field teks biasa dengan kata kunci "Email" lalu override beralasan >= 20 karakter
    const kwDraft = await api(`/api/forms/entities/${entityId}/drafts/${draftPlainId}?unit=${unitPlain}`, creatorPlain.cookie, 'PUT', {
      revision: draftPlainRes.data.revision,
      title: 'Survei Sistem Non-PDP ' + run,
      fields: [{ id: fKwPlain, type: 'text_short', label: 'Nama Sistem Email Instansi', required: true, config: { format: 'none' } }],
      metadata: {
        pdp_overrides: [{
          field_id: fKwPlain,
          classification: 'NONE',
          reason: 'Pertanyaan menanyakan nama layanan email dinas, bukan alamat email pribadi individu.',
        }],
      },
    });
    assertStatus(kwDraft, 200, 'simpan override false-positive beralasan valid');
    assert.equal(kwDraft.data.pdp_assessment?.has_pdp_fields, false, 'override menurunkan has_pdp_fields menjadi false');

    const wfPlain2 = await api(`/api/forms/entities/${entityId}/drafts/${draftPlainId}/workflow?unit=${unitPlain}`, creatorPlain.cookie);
    const pubAfterOverride = await api(`/api/forms/entities/${entityId}/drafts/${draftPlainId}/workflow/publish?unit=${unitPlain}`, creatorPlain.cookie, 'POST', {
      revision: wfPlain2.data.workflow.revision,
      draft_revision: kwDraft.data.revision,
      request_id: randomUUID(),
    });
    assertStatus(pubAfterOverride, 200, 'unit biasa boleh menerbitkan setelah false-positive dikecualikan');

    // === SKENARIO 3: P1.2 — Unit berizin PDP Umum wajib lengkapi deklarasi sebelum terbit ===
    const fNamaPdp = randomUUID();
    const fNikPdp = randomUUID();
    const draftPdpRes = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitPdp}`, creatorPdp.cookie, 'POST', {
      title: 'Pendaftaran Layanan PDP ' + run,
      fields: [
        { id: fNamaPdp, type: 'text_short', label: 'Nama Lengkap', required: true, config: { format: 'none' } },
        { id: fNikPdp, type: 'text_short', label: 'NIK Pemohon', required: true, config: { format: 'nik16' } },
      ],
    });
    assertStatus(draftPdpRes, 201, 'buat draf PDP di unit berizin');
    const draftPdpId = draftPdpRes.data.id;
    const wfPdp1 = await api(`/api/forms/entities/${entityId}/drafts/${draftPdpId}/workflow?unit=${unitPdp}`, creatorPdp.cookie);
    assert.equal(wfPdp1.data.pdp_capabilities.collect_general, true, 'creatorPdp memiliki collect_general');

    const missingDeclPub = await api(`/api/forms/entities/${entityId}/drafts/${draftPdpId}/workflow/publish?unit=${unitPdp}`, creatorPdp.cookie, 'POST', {
      revision: wfPdp1.data.workflow.revision,
      draft_revision: draftPdpRes.data.revision,
      request_id: randomUUID(),
    });
    assertStatus(missingDeclPub, 422, 'publish ditolak 422 saat deklarasi PDP belum lengkap');
    assert.equal(missingDeclPub.data?.code, 'PDP_METADATA_REQUIRED', 'kode error PDP_METADATA_REQUIRED');

    // Lengkapi deklarasi PDP, lalu terbitkan langsung (tanpa IN_REVIEW)
    const declSaved = await api(`/api/forms/entities/${entityId}/drafts/${draftPdpId}?unit=${unitPdp}`, creatorPdp.cookie, 'PUT', {
      revision: draftPdpRes.data.revision,
      title: draftPdpRes.data.title,
      fields: draftPdpRes.data.fields,
      metadata: {
        pdp_declaration: {
          purpose: 'Verifikasi identitas pemohon layanan publik Kota Depok.',
          legal_basis: 'PUBLIC_SERVICE_TASK',
          retention_days: 365,
          controller_unit_label: 'Dinas Komunikasi dan Informatika Kota Depok',
          privacy_contact: 'ppid@depok.go.id',
        },
      },
    });
    assertStatus(declSaved, 200, 'simpan deklarasi PDP lengkap');
    assert.equal(declSaved.data.pdp_assessment?.declaration_complete, true);

    const wfPdp2 = await api(`/api/forms/entities/${entityId}/drafts/${draftPdpId}/workflow?unit=${unitPdp}`, creatorPdp.cookie);
    const pubOk = await api(`/api/forms/entities/${entityId}/drafts/${draftPdpId}/workflow/publish?unit=${unitPdp}`, creatorPdp.cookie, 'POST', {
      revision: wfPdp2.data.workflow.revision,
      draft_revision: declSaved.data.revision,
      request_id: randomUUID(),
    });
    assertStatus(pubOk, 200, 'terbit langsung berhasil setelah deklarasi lengkap');
    assert.equal(pubOk.data.workflow.desired_status, 'PUBLISHED', 'langsung PUBLISHED tanpa IN_REVIEW');

    // Tunggu aktivasi ACK dari submission-engine-service
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${draftPdpId}/workflow?unit=${unitPdp}`, creatorPdp.cookie, 1);

    // === SKENARIO 4: P1.3 — Responden melihat Privacy Notice & persetujuan eksplisit ditegakkan server ===
    const formSnap = await respondReq(`/forms/${draftPdpId}`);
    assertStatus(formSnap, 200, 'muat formulir responden PDP');
    assert.equal(formSnap.data.pdp_notice?.has_pdp_fields, true, 'pdp_notice hadir pada snapshot responden');
    assert(formSnap.data.pdp_notice?.notice_hash?.length >= 32, 'notice_hash SHA-256 tersedia');
    assert.equal(formSnap.data.pdp_notice?.retention_days, 365);

    const answers = { [fNamaPdp]: 'Budi Sintetis', [fNikPdp]: '3276010101900001' };

    // Submit tanpa persetujuan -> ditolak 422 PDP_CONSENT_REQUIRED
    const noConsent = await respondReq(`/forms/${draftPdpId}/responses`, {
      ticket: formSnap.data.ticket,
      request_id: randomUUID(),
      version: formSnap.data.version,
      version_hash: formSnap.data.version_hash,
      answers,
    });
    assertStatus(noConsent, 422, 'submit tanpa persetujuan PDP ditolak 422');
    assert.equal(noConsent.data?.code, 'PDP_CONSENT_REQUIRED');

    // Submit dengan notice_hash salah -> ditolak 422 PDP_CONSENT_REQUIRED
    const wrongHash = await respondReq(`/forms/${draftPdpId}/responses`, {
      ticket: formSnap.data.ticket,
      request_id: randomUUID(),
      version: formSnap.data.version,
      version_hash: formSnap.data.version_hash,
      answers,
      pdp_consent_accepted: true,
      pdp_notice_hash: '0000000000000000000000000000000000000000000000000000000000000000',
    });
    assertStatus(wrongHash, 422, 'submit dengan notice_hash tidak cocok ditolak 422');

    // Submit dengan persetujuan valid -> diterima 201
    const okSubmit = await respondReq(`/forms/${draftPdpId}/responses`, {
      ticket: formSnap.data.ticket,
      request_id: randomUUID(),
      version: formSnap.data.version,
      version_hash: formSnap.data.version_hash,
      answers,
      pdp_consent_accepted: true,
      pdp_notice_hash: formSnap.data.pdp_notice.notice_hash,
    });
    assertStatus(okSubmit, 201, 'submit dengan persetujuan PDP valid diterima 201');
    const receiptId = okSubmit.data.receipt.id;

    // Verifikasi kolom audit persetujuan PDP di PostgreSQL
    const dbConsent = query(
      `SELECT pdp_consent_accepted, pdp_notice_hash, pdp_consented_at IS NOT NULL FROM submission.responses WHERE id = '${receiptId}'`,
    );
    assert.equal(dbConsent, `t|${formSnap.data.pdp_notice.notice_hash}|t`, 'persetujuan PDP tersimpan di submission.responses');

    // === SKENARIO 5: P1.3 — Penyamaran NIP & Kontak Profil IAM + Unmask Teraudit ===
    const createdStaff = await api(`${rbacBase}/users`, superAdmin.cookie, 'POST', {
      email: createdEmail,
      password: createdPwd,
      full_name: 'Pegawai Sintetis PDP',
      employee_id: syntheticNip,
      job_title: 'Pranata Komputer',
      phone: syntheticPhone,
      assignments: [{ role: 'ROLE_FORM_CREATOR', unit_id: unitPlain }],
    });
    assertStatus(createdStaff, 201, 'buat akun pegawai dengan NIP & kontak');
    const staffId = createdStaff.data.user.id;
    assert.equal(createdStaff.data.user.employee_id, '1990**********1001', 'NIP disamarkan pada respons create');
    assert.equal(createdStaff.data.user.phone, '0812****7890', 'kontak disamarkan pada respons create');
    assert.equal(createdStaff.data.user.has_employee_id, true);
    assert.equal(createdStaff.data.user.has_phone, true);

    // Edit jabatan dengan mengirim kembali sentinel tersamar -> NIP & phone asli tetap utuh
    assertStatus(await api(`${rbacBase}/users/${staffId}`, superAdmin.cookie, 'PUT', {
      full_name: 'Pegawai Sintetis PDP',
      employee_id: createdStaff.data.user.employee_id,
      job_title: 'Pranata Komputer Ahli Muda',
      phone: createdStaff.data.user.phone,
      notes: 'Catatan rutin tanpa data sensitif',
    }), 200, 'ubah jabatan tanpa merusak NIP/kontak tersamar');

    // Unmask tanpa alasan cukup -> ditolak 400
    assertStatus(await api(`${rbacBase}/users/${staffId}/unmask`, superAdmin.cookie, 'POST', { reason: 'cek' }), 400, 'unmask alasan terlalu pendek ditolak');

    // Unmask dengan alasan valid -> mengembalikan NIP & phone asli + mencatat audit tanpa plaintext
    const unmasked = await api(`${rbacBase}/users/${staffId}/unmask`, superAdmin.cookie, 'POST', {
      reason: 'Verifikasi NIP pegawai untuk pencocokan struktur OPD',
    });
    assertStatus(unmasked, 200, 'unmask profil teraudit oleh super admin berhasil');
    assert.equal(unmasked.data.employee_id, syntheticNip, 'NIP asli tetap utuh dan ditampilkan saat unmask');
    assert.equal(unmasked.data.phone, syntheticPhone, 'kontak asli tetap utuh dan ditampilkan saat unmask');

    // Cek audit log: ada user:unmask_profile dan ZERO plaintext NIP/phone
    const audits = await api(`${rbacBase}/audit?action=user:unmask_profile`, superAdmin.cookie);
    assertStatus(audits, 200, 'ambil audit user:unmask_profile');
    assert(audits.data.length >= 1, 'event user:unmask_profile tercatat');
    const auditBlob = JSON.stringify(audits.data);
    assert(!auditBlob.includes(syntheticNip), 'audit log tidak boleh mengandung NIP asli');
    assert(!auditBlob.includes(syntheticPhone), 'audit log tidak boleh mengandung nomor telepon asli');

    // Cek daftar pengguna RBAC default tetap menyamarkan NIP & kontak
    const usersList = await api(`${rbacBase}/users`, superAdmin.cookie);
    assertStatus(usersList, 200, 'ambil daftar pengguna RBAC');
    const usersListBlob = JSON.stringify(usersList.data);
    assert(!usersListBlob.includes(syntheticNip) && !usersListBlob.includes(syntheticPhone), 'daftar pengguna RBAC tidak membocorkan NIP/kontak asli');

    // Cek kandidat akses formulir (yang memanggil /internal/.../form-subjects) bebas NIP/kontak
    const formAccess = await api(`/api/forms/entities/${entityId}/drafts/${draftPdpId}/access?unit=${unitPdp}`, creatorPdp.cookie);
    assertStatus(formAccess, 200, 'ambil daftar kandidat akses formulir');
    const accessBlob = JSON.stringify(formAccess.data);
    assert(!accessBlob.includes(syntheticNip) && !accessBlob.includes(syntheticPhone), 'panel akses formulir tidak membocorkan NIP/kontak');

    console.log('smoke-p1-pdp: PASS (seluruh 5 skenario P1.1, P1.2, P1.3 terverifikasi)');
  } finally {
    const emails = [superAdmin.email, creatorPlain.email, creatorPdp.email, createdEmail].map((e) => `'${e}'`).join(',');
    try {
      query(`BEGIN;
        DELETE FROM submission.response_outbox WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.intake_ledger WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.responses WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.form_versions WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.form_gates WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
        DELETE FROM submission.activation_ledger WHERE form_id IN (SELECT id FROM form_schema.drafts WHERE entity_id = '${entityId}');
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
  console.error('smoke-p1-pdp FAIL:', err);
  process.exit(1);
});

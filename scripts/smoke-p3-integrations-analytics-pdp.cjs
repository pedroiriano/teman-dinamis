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

async function waitAnalyticsResponses(entityId, unitId, cookie, minResponses, minDlp) {
  for (let i = 0; i < 40; i++) {
    const res = await api(`/api/analytics/entities/${entityId}/summary?unit=${unitId}`, cookie);
    if (res.status === 200 && res.data?.total_responses >= minResponses && res.data?.dlp_flagged_count >= minDlp) {
      return res.data;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Timeout menunggu proyeksi analytics-aggregation-service');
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
    email: `p3-${tag}-${run}@example.invalid`,
    password: `P3Sandi!${run}99`,
    secret: base32(randomBytes(20)),
  });
  const superAdmin = mkAcc('sa');
  const ownerPdp = mkAcc('own');
  const nik1 = '3276010101900011';
  const nik2 = '3276010101900022';
  const dlpNip = '198805152019031099';

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [superAdmin, ownerPdp].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [{ id: entityId, name: 'P3 Instansi Uji ' + run, category: 'GOVERNMENT' }],
      units: [{ id: unitId, entityId, name: 'Bidang Layanan P3 ' + run }],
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
    const adminCookie = superAdmin.cookie;
    const ownerCookie = ownerPdp.cookie;

    // Buat & tugaskan peran PDP lengkap untuk ownerPdp
    const rbacBase = `/api/iam/entities/${entityId}/rbac`;
    assertStatus(await api(`${rbacBase}/roles`, adminCookie, 'POST', {
      code: 'ROLE_P3_PDP_OWNER',
      name: 'Pengelola PDP P3 Uji',
      description: 'Izin penuh pengumpulan & pengelolaan PDP pada unit uji P3',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general', 'pdp:collect:specific', 'pdp:responses:unmask', 'pdp:responses:export'],
    }), 201, 'create P3 PDP role');
    assertStatus(await api(`${rbacBase}/assignments`, adminCookie, 'POST', {
      account_id: ownerPdp.id,
      role: 'ROLE_P3_PDP_OWNER',
      unit_id: unitId,
    }), 201, 'assign P3 PDP role to owner');

    // 1. P3.1a: Penolakan eksplisit 4 blok di luar cakupan ADR-0006 §2.4
    for (const blockedType of ['nfc_reader', 'live_tracking', 'payment_gateway', 'database_query']) {
      const res = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, ownerCookie, 'POST', {
        title: 'Uji Blok Dilarang ' + blockedType,
        fields: [{ type: blockedType, label: 'Blok Dilarang' }],
      });
      assertStatus(res, 422, `reject out-of-scope ${blockedType}`);
      assert.match(JSON.stringify(res.data), /BLOCK_OUT_OF_SCOPE/, `expected BLOCK_OUT_OF_SCOPE for ${blockedType}`);
    }
    console.log('[PASS] P3.1a: 4 blok di luar cakupan (nfc_reader, live_tracking, payment_gateway, database_query) ditolak 422 BLOCK_OUT_OF_SCOPE');

    // 2. P3.1b: Buat & terbitkan formulir rich_text (Markdown aman) + non-PII kategori + NIK PDP
    const createSrc = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, ownerCookie, 'POST', {
      title: 'Formulir P3 RichText & Lookup ' + run,
      fields: [
        { type: 'text_short', label: 'Nama Kecamatan', required: true },
        { type: 'rich_text', label: 'Uraian Kegiatan', required: true },
        { type: 'text_short', label: 'NIK Pelapor', required: true, config: { format: 'nik16' } },
      ],
      metadata: {
        description: 'Uji integrasi P3.1–P3.3',
        pdp_declaration: {
          purpose: 'Pengujian kepatuhan UU PDP Fase P3 dengan data sintetis.',
          legal_basis: 'CONSENT',
          retention_days: 30,
          privacy_contact: 'ppid@depok.go.id',
        },
      },
    });
    assertStatus(createSrc, 201, 'create P3 rich_text draft');
    const srcFormId = createSrc.data.id;
    const fKecamatan = createSrc.data.fields.find((f) => f.label === 'Nama Kecamatan').id;
    const fRich = createSrc.data.fields.find((f) => f.type === 'rich_text').id;
    const fNik = createSrc.data.fields.find((f) => f.label === 'NIK Pelapor').id;

    const wf = await api(`/api/forms/entities/${entityId}/drafts/${srcFormId}/workflow?unit=${unitId}`, ownerCookie);
    assertStatus(wf, 200, 'get workflow P3 form');
    const pub = await api(`/api/forms/entities/${entityId}/drafts/${srcFormId}/workflow/publish?unit=${unitId}`, ownerCookie, 'POST', {
      revision: wf.data.workflow.revision, draft_revision: createSrc.data.revision, request_id: randomUUID(),
    });
    assertStatus(pub, 200, 'publish P3 form');
    await waitPublished(`/api/forms/entities/${entityId}/drafts/${srcFormId}/workflow?unit=${unitId}`, ownerCookie, 1);

    const open1 = await respondReq(`/forms/${srcFormId}`);
    assertStatus(open1, 200, 'open public P3 form');
    assert.equal(open1.data.pdp_notice?.has_pdp_fields, true);

    // Tolak payload XSS HTML pada rich_text
    const xssTry = await respondReq(`/forms/${srcFormId}/responses`, {
      ticket: open1.data.ticket,
      request_id: randomUUID(),
      version: open1.data.version,
      version_hash: open1.data.version_hash,
      pdp_consent_accepted: true,
      pdp_notice_hash: open1.data.pdp_notice.notice_hash,
      answers: {
        [fKecamatan]: 'Beji',
        [fRich]: '<script>alert("xss")</script>',
        [fNik]: nik1,
      },
    });
    assertStatus(xssTry, 422, 'reject XSS in rich_text');

    // Terima Markdown aman
    const okSub1 = await respondReq(`/forms/${srcFormId}/responses`, {
      ticket: open1.data.ticket,
      request_id: randomUUID(),
      version: open1.data.version,
      version_hash: open1.data.version_hash,
      pdp_consent_accepted: true,
      pdp_notice_hash: open1.data.pdp_notice.notice_hash,
      answers: {
        [fKecamatan]: 'Beji',
        [fRich]: '## Laporan Lapangan\n- **Kondisi**: aman\n- Lihat [Portal](https://depok.go.id)',
        [fNik]: nik1,
      },
    });
    assertStatus(okSub1, 201, 'accept safe markdown rich_text');
    const resp1Id = okSub1.data.receipt.id;

    // Respons 2: selipkan NIP sintetis ke rich_text (uji Runtime DLP pada rich_text)
    const open2 = await respondReq(`/forms/${srcFormId}`);
    assertStatus(open2, 200, 'open public P3 form 2');
    const okSub2 = await respondReq(`/forms/${srcFormId}/responses`, {
      ticket: open2.data.ticket,
      request_id: randomUUID(),
      version: open2.data.version,
      version_hash: open2.data.version_hash,
      pdp_consent_accepted: true,
      pdp_notice_hash: open2.data.pdp_notice.notice_hash,
      answers: {
        [fKecamatan]: 'Pancoran Mas',
        [fRich]: `Catatan lapangan oleh petugas NIP ${dlpNip} selesai.`,
        [fNik]: nik2,
      },
    });
    assertStatus(okSub2, 201, 'accept rich_text with DLP');
    console.log('[PASS] P3.1b: Rich Text Markdown aman diterima, XSS ditolak 422, dan Runtime DLP mengamankan rich_text');

    // 3. P3.1c: Impor CSV melalui ClamAV + penetralan formula + tolak NIK + tolak EICAR
    const targetDraft = await api(`/api/forms/entities/${entityId}/drafts?unit=${unitId}`, ownerCookie, 'POST', {
      title: 'Formulir Tujuan Impor & Lookup ' + run,
      fields: [{ type: 'select_combo', label: 'Pilih Wilayah', options: [{ label: 'Awal' }] }],
    });
    assertStatus(targetDraft, 201, 'create target draft');
    const targetId = targetDraft.data.id;

    const csvResp = await fetch(`${origin}/api/forms/entities/${entityId}/drafts/${targetId}/import-options?unit=${unitId}`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: ownerCookie, 'Content-Type': 'text/csv' },
      body: 'Opsi\n=CMD|calc\n+SUM(1,2)\nCimanggis\nSawangan\n',
    });
    const csvData = await csvResp.json();
    assert.equal(csvResp.status, 200, 'import clean CSV via ClamAV: ' + JSON.stringify(csvData));
    assert.equal(csvData.scanned, true);
    assert.equal(csvData.count, 4);
    assert.ok(csvData.options.every((o) => !o.label.startsWith('=') && !o.label.startsWith('+')), 'formula neutralized');

    const piiCsvResp = await fetch(`${origin}/api/forms/entities/${entityId}/drafts/${targetId}/import-options?unit=${unitId}`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: ownerCookie, 'Content-Type': 'text/csv' },
      body: 'Opsi\n3276010101900001\n',
    });
    const piiCsvData = await piiCsvResp.json();
    assert.equal(piiCsvResp.status, 422, 'reject NIK in CSV import');
    assert.equal(piiCsvData.code, 'IMPORT_PII_DETECTED');

    // EICAR test virus string (disusun dari potongan agar tidak memicu scanner statis repo)
    const eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
    const eicarResp = await fetch(`${origin}/api/forms/entities/${entityId}/drafts/${targetId}/import-options?unit=${unitId}`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: ownerCookie, 'Content-Type': 'application/octet-stream' },
      body: eicar,
    });
    const eicarData = await eicarResp.json();
    assert.equal(eicarResp.status, 422, 'reject EICAR via ClamAV');
    assert.equal(eicarData.code, 'MALWARE_DETECTED');
    console.log('[PASS] P3.1c: Impor Excel/CSV melewati ClamAV, menetralkan formula, menolak NIK & EICAR');

    // 4. P3.1d: Lookup Antar-Formulir (Read-Only, Bebas PII)
    const sourcesRes = await api(`/api/forms/entities/${entityId}/lookup-sources?unit=${unitId}`, ownerCookie);
    assertStatus(sourcesRes, 200, 'list lookup sources');
    const foundSrc = sourcesRes.data.items.find((it) => it.id === srcFormId);
    assert.ok(foundSrc, 'source form listed in lookup sources');
    assert.ok(foundSrc.excluded_pii_count >= 1, 'PII field excluded from lookup sources');
    assert.ok(!foundSrc.fields.some((f) => f.id === fNik), 'NIK field not listed');

    const lookupOk = await api(`/api/forms/entities/${entityId}/drafts/${targetId}/lookup-options?unit=${unitId}`, ownerCookie, 'POST', {
      source_form_id: srcFormId, source_field_id: fKecamatan,
    });
    assertStatus(lookupOk, 200, 'lookup non-PII field');
    const labels = lookupOk.data.options.map((o) => o.label);
    assert.ok(labels.includes('Beji') && labels.includes('Pancoran Mas'), 'lookup values match: ' + JSON.stringify(labels));

    const lookupPii = await api(`/api/forms/entities/${entityId}/drafts/${targetId}/lookup-options?unit=${unitId}`, ownerCookie, 'POST', {
      source_form_id: srcFormId, source_field_id: fNik,
    });
    assertStatus(lookupPii, 403, 'reject lookup on PII field');
    assert.equal(lookupPii.data.code, 'LOOKUP_PII_FORBIDDEN');
    console.log('[PASS] P3.1d: Lookup antar-formulir mengembalikan kolom non-PII & menolak kolom PDP (403 LOOKUP_PII_FORBIDDEN)');

    // 5. P3.1e: Status Integrasi, BLOCKED_PROVIDER (Google Sheets, Geo-Address, AI), & Guard AI Nol-PII
    const intStatus = await api(`/api/forms/entities/${entityId}/integrations/status?unit=${unitId}`, ownerCookie);
    assertStatus(intStatus, 200, 'integrations status');
    assert.equal(intStatus.data.rich_text.status, 'ACTIVE');
    assert.equal(intStatus.data.google_sheets.status, 'BLOCKED_PROVIDER');
    assert.equal(intStatus.data.geo_address.status, 'BLOCKED_PROVIDER');
    assert.equal(intStatus.data.ai_assist.status, 'BLOCKED_PROVIDER');
    assert.equal(intStatus.data.rejected_out_of_scope.length, 4);

    const geoNoConsent = await respondReq(`/forms/${srcFormId}/geo-address`, {
      ticket: open1.data.ticket, lat: -6.4025, lng: 106.7942, geo_consent_accepted: false,
    });
    assertStatus(geoNoConsent, 422, 'geo-address requires consent');

    const geoNoProv = await respondReq(`/forms/${srcFormId}/geo-address`, {
      ticket: open1.data.ticket, lat: -6.4025, lng: 106.7942, geo_consent_accepted: true,
    });
    assertStatus(geoNoProv, 503, 'geo-address honest BLOCKED_PROVIDER');
    assert.equal(geoNoProv.data.status, 'BLOCKED_PROVIDER');

    const aiPiiTry = await api(`/api/forms/entities/${entityId}/drafts/${targetId}/ai-assist?unit=${unitId}`, ownerCookie, 'POST', {
      prompt: `Ringkas data warga ${nik1}`, include_responses: true,
    });
    assertStatus(aiPiiTry, 422, 'AI rejects PII/responses context');
    assert.equal(aiPiiTry.data.code, 'AI_PII_CONTEXT_FORBIDDEN');

    const aiNoProv = await api(`/api/forms/entities/${entityId}/drafts/${targetId}/ai-assist?unit=${unitId}`, ownerCookie, 'POST', {
      prompt: 'Tambahkan pertanyaan kepuasan layanan loket',
    });
    assertStatus(aiNoProv, 503, 'AI honest BLOCKED_PROVIDER');
    assert.equal(aiNoProv.data.status, 'BLOCKED_PROVIDER');
    console.log('[PASS] P3.1e: Google Sheets, Geo-Address, & AI jujur BLOCKED_PROVIDER; guard persetujuan lokasi & AI nol-PII lulus');

    // 6. P3.2: Isolasi non-PII pada analytics-aggregation-service (layanan Go ke-5)
    assertStatus(await api(`/api/analytics/entities/${entityId}/summary?unit=${unitId}`, ownerCookie), 403, 'analytics organisasi memerlukan kapabilitas');
    const analyticsData = await waitAnalyticsResponses(entityId, unitId, adminCookie, 2, 1);
    assert.equal(analyticsData.pii_isolated, true);
    assert.ok(analyticsData.total_responses >= 2, 'analytics total_responses >= 2');
    assert.ok(analyticsData.dlp_flagged_count >= 1, 'analytics dlp_flagged_count >= 1');

    // Internal ingest endpoint wajib diblokir dari gateway publik (404)
    const extInternal = await fetch(origin + '/api/analytics/internal/events', { method: 'POST', body: '{}' });
    assert.equal(extInternal.status, 404, 'analytics internal endpoint blocked at gateway');

    // Periksa langsung tabel PostgreSQL analytics.* tidak memuat plaintext NIK/NIP
    const analyticsDump = query(`SELECT row_to_json(t)::text FROM analytics.form_daily_aggregates t WHERE entity_id='${entityId}'`);
    assert.ok(!analyticsDump.includes(nik1) && !analyticsDump.includes(nik2) && !analyticsDump.includes(dlpNip), 'analytics DB free of plaintext PII');
    console.log('[PASS] P3.2: analytics-aggregation-service menyajikan agregat non-PII, terblokir dari gateway internal, & DB bebas plaintext PII');

    // 7. P3.3: Uji penetrasi unmask non-pemilik (Admin ditolak 403) & verifikasi zero-plaintext pada DB submission
    const adminUnmask = await api(`/api/forms/entities/${entityId}/drafts/${srcFormId}/responses/unmask?unit=${unitId}`, adminCookie, 'POST', {
      response_id: resp1Id, reason: 'Uji penetrasi admin non-pemilik',
    });
    assertStatus(adminUnmask, 403, 'non-owner admin rejected on unmask');

    const rawSubmissionDB = query(`SELECT answers::text FROM submission.responses WHERE form_id='${srcFormId}'`);
    assert.ok(!rawSubmissionDB.includes(nik1) && !rawSubmissionDB.includes(nik2) && !rawSubmissionDB.includes(dlpNip),
      'submission.responses free of plaintext NIK/NIP (including rich_text DLP)');
    assert.ok(rawSubmissionDB.includes('"AES-256-GCM"'), 'encrypted envelope stored in DB');
    console.log('[PASS] P3.3: Admin non-pemilik ditolak 403 saat unmask & tabel submission.responses bebas plaintext PII');

    console.log('\n=== SELURUH SKENARIO SMOKE P3 (P3.1, P3.2, P3.3) LULUS ===');
  } finally {
    const emails = [superAdmin.email, ownerPdp.email].map((e) => `'${e}'`).join(',');
    try {
      query(`BEGIN;
        DELETE FROM analytics.form_daily_aggregates WHERE entity_id = '${entityId}';
        DELETE FROM analytics.processed_events WHERE entity_id = '${entityId}';
        DELETE FROM notification.deliveries WHERE entity_id = '${entityId}';
        DELETE FROM notification.events WHERE entity_id = '${entityId}';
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
    } catch (e) {
      console.error('Cleanup warning:', e.message);
    }
  }
}

main().catch((err) => {
  console.error('SMOKE P3 GAGAL:', err);
  process.exit(1);
});

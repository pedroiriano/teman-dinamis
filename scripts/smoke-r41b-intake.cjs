const assert = require('node:assert/strict');
const { randomUUID, createHash, createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { readFileSync, mkdirSync } = require('node:fs');
const { accounts, fixture, api, compose, query, base32, loginFixture, assertStatus, origin } = require('./smoke-drafts.cjs');

const [owner, admin] = accounts;
const { entity, unit1, unit2 } = fixture;
const defaultPdpDeclaration = {
  purpose: 'Pengujian penerimaan respons sintetis R4.1b termasuk NIK dan tanda tangan.',
  legal_basis: 'PUBLIC_SERVICE_TASK',
  retention_days: 90,
  controller_unit_label: 'Unit Intake Sintetis',
  privacy_contact: 'ppid@depok.go.id',
};
const root = '/api/forms/entities/' + entity + '/drafts';
const route = (id = '', suffix = '') => root + (id ? '/' + id : '') + suffix + '?unit=' + unit1;
const publicURL = (id) => '/api/respond/forms/' + id;
const post = (id, body) => api(publicURL(id) + '/responses', '', 'POST', body);
const nik = { id: randomUUID(), type: 'text_short', label: 'NIK sintetis', required: true, config: { format: 'nik16' } };
const rating = { id: randomUUID(), type: 'rating_scale', label: 'Penilaian', required: true, config: { scale_max: 5, appearance: 'numeric' } };
const date = { id: randomUUID(), type: 'datetime_picker', label: 'Tanggal', required: true,
  config: { mode: 'date', excluded_dates: ['2026-11-01'] } };
const validAnswers = { [nik.id]: '0012345678901234', [rating.id]: 4, [date.id]: '2026-11-16' };

async function poll(check, label, milliseconds = 30000) {
  const until = Date.now() + milliseconds;
  while (Date.now() < until) { if (await check()) return; await new Promise((done) => setTimeout(done, 400)); }
  throw Error(label);
}
async function action(id, name, patch = {}) {
  const draft = await api(route(id), owner.cookie);
  assertStatus(draft, 200, 'baca draf');
  const workflow = (await api(route(id, '/workflow'), owner.cookie)).data.workflow;
  const result = await api(route(id, '/workflow/' + name), owner.cookie, 'POST', {
    revision: workflow.revision, draft_revision: draft.data.revision, request_id: randomUUID(), ...patch,
  });
  assertStatus(result, 200, 'tindakan ' + name);
  if (name !== 'configure') await poll(async () => !(await api(route(id, '/workflow'), owner.cookie)).data.workflow.pending, 'ACK teknis belum efektif');
  return result;
}
async function make(fields = [nik, rating, date], settings = {}, metadata) {
  const effectiveMetadata = { ...(metadata || {}), pdp_declaration: (metadata && metadata.pdp_declaration) || defaultPdpDeclaration };
  const result = await api(route(), owner.cookie, 'POST', { title: 'R4.1b Sintetis', fields, metadata: effectiveMetadata });
  assertStatus(result, 201, 'buat fixture');
  const id = result.data.id;
  if (Object.keys(settings).length) await action(id, 'configure', { settings: {
    access_mode: 'PUBLIC', timezone: 'Asia/Jakarta', indexable: false, ...settings,
  } });
  await action(id, 'publish');
  return id;
}
async function load(id) {
  let result;
  // Restart consumer disengaja pada runner ini. Tunggu resolver gateway
  // pulih lewat GET; jangan mengulang POST dengan identitas baru.
  await poll(async () => {
    result = await api(publicURL(id));
    if (![502, 503].includes(result.status)) return true;
    return false;
  }, 'routing snapshot belum pulih', 15000);
  assertStatus(result, 200, 'snapshot publik'); return result.data;
}
function body(snapshot, answers = validAnswers) {
  return {
    request_id: randomUUID(),
    ticket: snapshot.ticket,
    version: snapshot.version,
    version_hash: snapshot.version_hash,
    ...(snapshot.pdp_notice ? { pdp_consent_accepted: true, pdp_notice_hash: snapshot.pdp_notice.notice_hash || '' } : {}),
    answers,
  };
}
// Hanya harness sintetis memegang kunci lokal. Tidak ada opsi waktu/forge di API.
function ticketChange(raw, mutate) {
  const key = createHash('sha256').update('td.intake.v1:').update(readFileSync('.local/secrets/submission_intake_key', 'utf8').trim()).digest();
  const bytes = Buffer.from(raw, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from('td.intake.v1')); decipher.setAuthTag(bytes.subarray(-16));
  const ticket = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]));
  mutate(ticket);
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from('td.intake.v1'));
  const data = Buffer.concat([cipher.update(JSON.stringify(ticket)), cipher.final()]);
  return Buffer.concat([nonce, data, cipher.getAuthTag()]).toString('base64url');
}

async function browserCheck(id) {
  const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let iamRequests = 0, submissions = [], dropReceipt = true, failValidation = true;
    page.on('request', (request) => { if (request.url().includes('/api/iam/')) iamRequests++; });
    await page.route('**/api/respond/forms/*/responses', async (route) => {
      const payload = route.request().postDataJSON(); submissions.push(payload);
      if (failValidation) {
        // Ubah hanya transmisi pertama untuk membuktikan error server dan
        // jawaban valid yang sudah diketik tidak hilang dari komponen.
        failValidation = false;
        const response = await route.fetch({ postData: JSON.stringify({ ...payload, answers: { ...payload.answers, [rating.id]: 99 } }) });
        return route.fulfill({ response });
      }
      if (dropReceipt) {
        dropReceipt = false;
        const response = await route.fetch(); assert.equal(response.status(), 201);
        return route.abort('failed'); // commit aktual sudah terjadi
      }
      return route.continue();
    });
    await page.goto(origin + '/f/' + id);
    await page.getByRole('heading', { name: 'R4.1b Sintetis' }).waitFor();
    mkdirSync('.local/evidence', { recursive: true });
    await page.screenshot({ path: '.local/evidence/r41b-form-mobile.png', fullPage: true });
    await page.keyboard.press('Tab');
    const input = page.getByLabel('NIK sintetis (wajib)', { exact: true });
    await input.focus(); await page.keyboard.type(validAnswers[nik.id]);
    await page.keyboard.press('Tab');
    assert.notEqual(await page.evaluate(() => document.activeElement === document.body), true);
    // Skala kanonis adalah radio, dioperasikan dengan keyboard.
    const radio = page.getByRole('radio', { name: '4', exact: true });
    await radio.focus(); await page.keyboard.press('Space');
    await page.getByLabel('Tanggal (wajib)', { exact: true }).fill(validAnswers[date.id]);
    await page.getByRole('button', { name: 'Kirim jawaban', exact: true }).focus(); await page.keyboard.press('Enter');
    await page.getByRole('alert', { name: 'Hasil pengiriman' }).waitFor();
    assert.equal(await input.inputValue(), validAnswers[nik.id]);
    assert.equal(await page.evaluate(() => document.activeElement.className), 'respondent-errors');
    await page.getByRole('button', { name: 'Kirim jawaban', exact: true }).click();
    const retry = page.getByRole('button', { name: 'Coba kirim ulang permintaan yang sama' });
    await retry.waitFor();
    assert.equal(await input.inputValue(), validAnswers[nik.id]);
    await retry.focus(); await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Jawaban telah diterima' }).waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh tanda terima' }).click()]);
    assert.equal(await download.failure(), null);
    const savedReceipt = JSON.parse(readFileSync(await download.path(), 'utf8'));
    assert.equal(savedReceipt.form_id, id);
    assert.equal(savedReceipt.id, query("SELECT id FROM submission.responses WHERE form_id='" + id + "'"));
    assert(!JSON.stringify(savedReceipt).includes(validAnswers[nik.id]), 'unduhan receipt tidak menyertakan jawaban');
    assert.deepEqual(submissions[1], submissions[2], 'retry UI harus mengulang ID dan payload identik');
    assert.equal(query("SELECT count(*) FROM submission.responses WHERE form_id='" + id + "'"), '1');
    assert.equal(query("SELECT answers->>'" + nik.id + "' FROM submission.responses WHERE form_id='" + id + "'"), validAnswers[nik.id]);
    assert.equal(iamRequests, 0, 'responden tidak membuka sesi IAM');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'ponsel tidak meluber horizontal');
    assert.deepEqual(errors, []);
    mkdirSync('.local/evidence', { recursive: true });
    await page.screenshot({ path: '.local/evidence/r41b-receipt-mobile.png', fullPage: true });
    console.log('PASS browser 390×844: keyboard, error server, NIK nol depan, putus sesudah commit, retry identik, receipt dan tanpa sesi IAM.');
    await context.close();
  } finally { await browser.close(); }
}

async function main() {
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, admin].map((a) => ({ email: a.email, password: a.password, totpSecret: base32(a.secret) })),
      entities: [{ id: entity, name: 'R4.1b Intake Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Intake' }, { id: unit2, entityId: entity, name: 'Unit Asing' }],
      assignments: [
        { email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
      ],
    }));
    const login = await loginFixture(owner); assertStatus(login, 200, 'login fixture'); owner.cookie = login.headers.get('set-cookie').split(';')[0];
    owner.id = query("SELECT id FROM iam.accounts WHERE email='" + owner.email + "'");
    const adminLogin = await loginFixture(admin); assertStatus(adminLogin, 200, 'login admin fixture'); admin.cookie = adminLogin.headers.get('set-cookie').split(';')[0];
    // Beri izin pengumpulan PDP (nik16 & signature = PII_SPECIFIC) pada unit1 sesuai guardrail P1.
    assertStatus(await api('/api/iam/entities/' + entity + '/rbac/roles', admin.cookie, 'POST', {
      code: 'ROLE_R41B_PDP',
      name: 'Operator Intake PDP R4.1b',
      description: 'Boleh menerbitkan formulir sintetis ber-PDP pada uji R4.1b',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general', 'pdp:collect:specific'],
    }), 201, 'buat peran PDP R4.1b');
    assertStatus(await api('/api/iam/entities/' + entity + '/rbac/assignments', admin.cookie, 'POST', {
      account_id: owner.id, role: 'ROLE_R41B_PDP', unit_id: unit1,
    }), 201, 'tetapkan peran PDP R4.1b');
    const id = await make(); const snapshot = await load(id);
    const wire = JSON.stringify(snapshot);
    assert(!wire.includes('entity_id') && !wire.includes('created_by') && !wire.includes('grading_json') && !wire.includes('source_revision'), 'proyeksi publik tidak berisi metadata internal');
    const get = await api(publicURL(id));
    assert.equal(get.headers.get('cache-control'), 'no-store'); assert.match(get.headers.get('x-robots-tag'), /noindex/);
    for (const answers of [{}, { ...validAnswers, [nik.id]: '123' }, { ...validAnswers, [rating.id]: 6 },
      { ...validAnswers, [date.id]: '2026-02-30' }, { ...validAnswers, [date.id]: '2026-11-01' }, { ...validAnswers, foreign: 'x' }]) {
      assertStatus(await post(id, body(snapshot, answers)), 422, 'validasi server');
    }
    const forbidden = body(snapshot); forbidden.ticket = forbidden.ticket.slice(0, -8) + 'AAAAAAAA';
    assertStatus(await post(id, forbidden), 403, 'tiket rusak');
    assertStatus(await post(randomUUID(), body(snapshot)), 403, 'tiket lintas objek');
    for (const scope of ['Entity', 'Unit']) {
      const request = body(snapshot); request.ticket = ticketChange(request.ticket, (ticket) => { ticket[scope.toLowerCase()] = randomUUID(); });
      assertStatus(await post(id, request), 404, 'RLS lingkup ' + scope);
    }
    assertStatus(await api(publicURL(id) + '/responses', '', 'POST', { ...body(snapshot), entity_id: randomUUID() }), 400, 'payload lingkup disisipkan');
    assertStatus(await api(publicURL(id) + '/responses', '', 'POST', body(snapshot), 'https://invalid.example'), 403, 'origin asing');
    assertStatus(await post(id, { ...body(snapshot), version: 999 }), 409, 'versi salah');
    const expired = body(snapshot); expired.ticket = ticketChange(expired.ticket, (ticket) => { ticket.expires = '2000-01-01T00:00:00Z'; });
    assertStatus(await post(id, expired), 410, 'tiket kedaluwarsa untuk kiriman baru');
    const request = body(snapshot);
    const [first, duplicate] = await Promise.all([post(id, request), post(id, request)]);
    assert.deepEqual([first.status, duplicate.status].sort(), [200, 201]); assert.deepEqual(first.data, duplicate.data);
    assertStatus(await post(id, { ...request, answers: { ...validAnswers, [rating.id]: 2 } }), 409, 'key sama payload berbeda');
    assertStatus(await post(id, { ...request, ticket: (await load(id)).ticket }), 409, 'ticket baru tidak mewarisi intent');
    await action(id, 'close');
    assertStatus(await post(id, body(snapshot)), 410, 'kiriman baru sesudah tutup');
    assert.deepEqual((await post(id, request)).data, first.data, 'replay sah mendahului kebijakan tutup');
    compose(['restart', 'submission-engine-service']);
    await poll(() => post(id, request).then((value) => value.status === 200).catch(() => false), 'retry durable setelah restart');
    assert.deepEqual((await post(id, request)).data, first.data);
    await action(id, 'reopen');
    const originalDraft = (await api(route(id), owner.cookie)).data;
    assertStatus(await api(route(id), owner.cookie, 'PUT', { title: 'Versi kedua sintetis', revision: originalDraft.revision,
      fields: originalDraft.fields, metadata: originalDraft.metadata }), 200, 'sunting versi kedua');
    await action(id, 'publish');
    assert.equal((await load(id)).version, 2);
    assertStatus(await post(id, body(snapshot)), 409, 'halaman versi lama setelah v2');
    assert.deepEqual((await post(id, request)).data, first.data, 'replay mengacu versi pertama');
    console.log('PASS validasi server, batas waktu, tiket/objek/tenant/unit/origin, replay serentak, konflik, tutup dan restart.');

    const quotaID = await make([nik], { quota: 1 }); const quota = await load(quotaID);
    const attempts = [body(quota, { [nik.id]: validAnswers[nik.id] }), body(quota, { [nik.id]: '0000000000000001' })];
    const race = await Promise.all(attempts.map((attempt) => post(quotaID, attempt)));
    assert.deepEqual(race.map((value) => value.status).sort(), [201, 409]);
    const winner = race.findIndex((value) => value.status === 201);
    assert.equal(race[1 - winner].data.code, 'QUOTA_FULL');
    assert.deepEqual((await post(quotaID, attempts[winner])).data, race[winner].data);
    for (const table of ['responses', 'intake_ledger', 'response_outbox']) assert.equal(query("SELECT count(*) FROM submission." + table + " WHERE form_id='" + quotaID + "'"), '1');
    assert.equal(query("SELECT accepted_count FROM submission.form_gates WHERE form_id='" + quotaID + "'"), '1');
    console.log('PASS satu slot kuota: satu commit, satu respons/receipt/ledger/outbox; retry tidak memakai slot baru.');

    // Pindahkan HANYA fixture milik runner ke partisi bulan sebelumnya. Ledger
    // sengaja tetap global; request asli diuji ulang lewat HTTP produksi.
    const cross = await make([nik]); const crossSnapshot = await load(cross), crossBody = body(crossSnapshot, { [nik.id]: validAnswers[nik.id] });
    crossBody.ticket = ticketChange(crossBody.ticket, (ticket) => { ticket.expires = new Date(Date.now() - 3600000).toISOString(); });
    // Seed merepresentasikan commit terdahulu dan tiketnya kini kedaluwarsa.
    const responseID = randomUUID(), past = query("SELECT (date_trunc('month',now())-interval '1 second')::text");
    const hash = createHash('sha256').update(JSON.stringify({
      Version: crossBody.version,
      Hash: crossBody.version_hash,
      Answers: crossBody.answers,
      ...(crossBody.pdp_consent_accepted ? { Consent: true } : {}),
      ...(crossBody.pdp_notice_hash ? { Notice: crossBody.pdp_notice_hash } : {}),
    })).digest('hex');
    const ticketHash = createHash('sha256').update(crossBody.ticket).digest('hex');
    const receipt = { id: responseID, form_id: cross, version: 1, received_at: new Date(past).toISOString().replace('.000Z', 'Z'), retry_until: new Date(new Date(past).getTime() + 30 * 86400000).toISOString().replace('.000Z', 'Z') };
    query("BEGIN; INSERT INTO submission.responses(received_at,id,form_id,entity_id,unit_id,version,version_hash,answers) VALUES('" + past + "','" + responseID + "','" + cross + "','" + entity + "','" + unit1 + "',1,'" + crossBody.version_hash + "','" + JSON.stringify(crossBody.answers) + "'); INSERT INTO submission.intake_ledger VALUES('" + cross + "','" + crossBody.request_id + "','" + entity + "','" + unit1 + "','" + ticketHash + "','" + hash + "','" + JSON.stringify(receipt) + "','" + receipt.retry_until + "'); UPDATE submission.form_gates SET accepted_count=1 WHERE form_id='" + cross + "'; COMMIT;");
    const replay = await post(cross, crossBody); assertStatus(replay, 200, 'retry lintas partisi dengan tiket kedaluwarsa'); assert.deepEqual(replay.data.receipt, receipt);
    assert.match(query("SELECT tableoid::regclass::text FROM submission.responses WHERE form_id='" + cross + "'"), /responses_\d{6}$/);
    query("UPDATE submission.intake_ledger SET retry_until=now()-interval '1 second' WHERE form_id='" + cross + "'");
    assertStatus(await post(cross, crossBody), 410, 'retry window berakhir');
    assert.equal(query("SELECT count(*) FROM submission.responses WHERE form_id='" + cross + "'"), '1');
    console.log('PASS retry lintas bulan, tiket expired replay sah, tombstone setelah retry window berakhir.');

    for (const mode of ['TOKEN', 'SSO']) {
      const privateID = await make([nik], { access_mode: mode, ...(mode === 'SSO' && { sso_provider: 'synthetic' }) });
      assertStatus(await api(publicURL(privateID)), 404, 'mode ' + mode + ' tidak terekspos');
    }
    const asset = { id: randomUUID(), type: 'signature', label: 'Tanda tangan', required: false, config: { signature_methods: ['draw', 'png'] } };
    const assetID = await make([nik, asset]); const assetSnapshot = await load(assetID);
    assertStatus(await post(assetID, body(assetSnapshot, { [nik.id]: validAnswers[nik.id], [asset.id]: { preview: true } })), 422, 'signature pratinjau tidak diterima');

    const choice = { id: randomUUID(), type: 'radio_group', label: 'Pilih jalur', required: true,
      options: [{ id: randomUUID(), label: 'Lewati' }, { id: randomUUID(), label: 'Lanjut' }] };
    const branch = { id: randomUUID(), type: 'text_short', label: 'Cabang wajib', required: true };
    const layout = { sections: [{ id: randomUUID(), title: 'Awal', items: [{ id: choice.id, kind: 'field' }],
      routes: [{ field_id: choice.id, option_id: choice.options[0].id, target: 'END' }] },
      { id: randomUUID(), title: 'Cabang', items: [{ id: branch.id, kind: 'field' }] }] };
    const layoutID = await make([choice, branch], {}, { description: 'Cabang sintetis', document_code: '', owner_pic: '', layout });
    const layoutSnapshot = await load(layoutID);
    assertStatus(await post(layoutID, body(layoutSnapshot, { [choice.id]: choice.options[0].id, [branch.id]: 'Tidak boleh' })), 422, 'jawaban bagian tersembunyi');
    assertStatus(await post(layoutID, body(layoutSnapshot, { [choice.id]: choice.options[1].id })), 422, 'wajib pada cabang aktif');
    assertStatus(await post(layoutID, body(layoutSnapshot, { [choice.id]: choice.options[0].id })), 201, 'melewati cabang wajib');
    console.log('PASS profil v3: branching, wajib dinamis, dan penolakan jawaban tersembunyi.');
    if (!process.argv.includes('--api-only')) { const browserID = await make(); await browserCheck(browserID); }
    assert.equal(query("SELECT has_schema_privilege('submission_runtime','form_schema','USAGE')"), 'f');
    assert.equal(query("SELECT has_table_privilege('submission_runtime','submission.form_versions','UPDATE')"), 'f');
    assert.equal(query("SELECT has_table_privilege('submission_runtime','submission.responses_default','SELECT')"), 'f');
    console.log('PASS R4.1b aktual lokal.');
  } finally {
    query("BEGIN; DELETE FROM submission.pdp_blind_indexes WHERE entity_id='" + entity + "'; DELETE FROM submission.form_keys WHERE entity_id='" + entity + "'; DELETE FROM submission.activation_ledger WHERE entity_id='" + entity + "'; DELETE FROM submission.form_gates WHERE entity_id='" + entity + "'; DELETE FROM form_schema.drafts WHERE entity_id='" + entity + "'; DELETE FROM iam.assignments WHERE entity_id='" + entity + "'; DELETE FROM iam.role_definitions WHERE entity_id='" + entity + "'; DELETE FROM iam.rbac_audit_logs WHERE entity_id='" + entity + "'; DELETE FROM iam.accounts WHERE email IN ('" + owner.email + "','" + admin.email + "'); DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id='" + entity + "'; COMMIT;");
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query, origin } = require('./smoke-drafts.cjs');
const [owner, peer] = accounts;
const { entity, unit1, unit2 } = fixture;
const root = '/api/forms/entities/' + entity + '/drafts';
const scope = '?unit=' + unit1;
const route = (id = '', suffix = '') => root + (id ? '/' + id : '') + suffix + scope;
const publicPath = (id) => '/api/respond/forms/' + id;
const manage = (form, action, body, actor = owner) => api(route(form.id, '/responses/' + action), actor.cookie, 'POST', body);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const choice = { id: randomUUID(), label: 'Pilihan kegiatan', type: 'radio_group', required: true,
  options: ['Lokakarya', 'Diskusi'].map((label) => ({ id: randomUUID(), label })) };
const text = { id: randomUUID(), label: 'Catatan sintetis', type: 'text_short' };
const file = { id: randomUUID(), label: 'Lampiran opsional', type: 'file_attachment', config: { max_bytes: 1048576, max_files: 1, mime_types: ['image/png'] } };
const answers = { [choice.id]: choice.options[0].id, [text.id]: 'Catatan awal' };
const email = 'peserta-r43@example.invalid';
const participantName = 'Peserta Sintetis Identitas';
const declaration = { purpose: 'Verifikasi identitas peserta sintetis.', legal_basis: 'PUBLIC_SERVICE_TASK',
  retention_days: 30, controller_unit_label: 'Unit sintetis', privacy_contact: 'pdp@example.invalid' };
let browser;

async function workflow(form, name, settings, actor = owner, expected = 200) {
  const { data } = await api(route(form.id, '/workflow'), actor.cookie);
  const result = await api(route(form.id, '/workflow/' + name), actor.cookie, 'POST', {
    request_id: randomUUID(), revision: data.workflow.revision, draft_revision: form.revision, ...(settings && { settings }),
  });
  assertStatus(result, expected, 'workflow ' + name);
  if (expected !== 200) return result.data;
  if (name === 'configure') return;
  for (let i = 0; i < 50; i++) {
    if (!(await api(route(form.id, '/workflow'), owner.cookie)).data.workflow.pending) return;
    await pause(300);
  }
  throw Error('ACK belum efektif');
}
async function putForm(mode, mediaID, quiz = false) {
  const created = await api(route(), owner.cookie, 'POST', { title: 'R4.3 Sintetis ' + mode, fields: [choice, text, file],
    metadata: { pdp_declaration: declaration } });
  assertStatus(created, 201, 'buat fixture ' + mode);
  let form = created.data;
  if (mediaID) {
    const result = await api(route(form.id), owner.cookie, 'PUT', {
      title: form.title, fields: form.fields, revision: form.revision, metadata: {
        ...form.metadata, theme: { palette: 'LAVENDER', font: 'SANS', header: 'BANNER', header_asset_id: await mediaID(form.id) },
      },
    });
    assertStatus(result, 200, 'simpan header media');
    form = result.data;
  }
  if (quiz) {
    const quizRoute = route(form.id, '/quiz');
    const previous = await api(quizRoute, owner.cookie);
    assertStatus(previous, 200, 'baca pengaturan kuis');
    const result = await api(quizRoute, owner.cookie, 'PUT', { ...previous.data, mode: 'QUIZ' });
    assertStatus(result, 200, 'aktifkan kuis');
    form = result.data;
  }
  await workflow(form, 'configure', { access_mode: mode, timezone: 'Asia/Jakarta', indexable: false, collect_email: true, collect_name: mode === 'PUBLIC',
    allow_response_edit: true, ...(mode === 'TOKEN' && { quota: 1 }) });
  await workflow(form, 'publish');
  return form;
}
function createLink(form, kind, defaults) {
  return manage(form, 'create-participant-link', { kind, label: 'Tautan sintetis ' + kind, version: 1, hours: 48, ...(defaults && { defaults }) });
}
function access(form, token = '', prefill = '') {
  return api(publicPath(form.id) + '/access', '', 'POST', { token, prefill });
}
function submit(form, snapshot, requestID, suppliedEmail = email, patch = {}) {
  return api(publicPath(form.id) + '/responses', '', 'POST', {
    ticket: snapshot.ticket, version: snapshot.version, version_hash: snapshot.version_hash, request_id: requestID,
    email: suppliedEmail, answers, ...(snapshot.collect_name && { name: participantName }),
    ...(snapshot.pdp_notice && { pdp_consent_accepted: true, pdp_notice_hash: snapshot.pdp_notice.notice_hash }), ...patch,
  });
}
function edit(form, operation, token, patch = {}) {
  return api(publicPath(form.id) + '/' + operation, '', 'POST', { edit_token: token, ...patch });
}
async function getAsset(path, headers = {}) {
  const response = await fetch(origin + path, { headers });
  const result = { status: response.status, headers: response.headers };
  await response.arrayBuffer();
  return result;
}

async function main() {
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, peer].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R4.3 Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit uji' }, { id: unit2, entityId: entity, name: 'Unit pembanding' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
        { email: peer.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }],
    }));
    for (const actor of [owner, peer]) {
      const login = await loginFixture(actor); assertStatus(login, 200, 'MFA fixture');
      actor.fullCookie = login.headers.get('set-cookie');
      actor.cookie = actor.fullCookie.split(';')[0];
    }
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const generator = await browser.newPage();
    const png = Buffer.from(await generator.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 32;
      const context = canvas.getContext('2d'); context.fillStyle = '#725782'; context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL().split(',')[1];
    }), 'base64');
    await generator.close();
    let asset;
    const tokenForm = await putForm('TOKEN', async (id) => {
      const response = await fetch(origin + route(id, '/media'), { method: 'POST', body: png, headers: { Origin: origin, Cookie: owner.cookie } });
      assert.equal(response.status, 201, 'unggah media sintetis');
      asset = (await response.json()).asset_id;
      return asset;
    });
    const publicForm = await putForm('PUBLIC');
    assertStatus(await api(publicPath(tokenForm.id)), 404, 'TOKEN menolak bacaan anonim');
    assertStatus(await manage(tokenForm, 'create-participant-link', { kind: 'TOKEN', label: 'Asing', version: 1, hours: 24 }, peer), 403, 'nonpemilik');
    assertStatus(await api(route(tokenForm.id, '/responses/participant-links').replace(unit1, unit2), owner.cookie, 'POST', {}), 403, 'lingkup lain');
    const tokenResult = await createLink(tokenForm, 'TOKEN'); assertStatus(tokenResult, 200, 'buat undangan');
    const revoked = tokenResult.data;
    assertStatus(await access(publicForm, revoked.token), 404, 'undangan tidak bisa dipindah formulir');
    const beforeRevoke = await access(tokenForm, revoked.token); assertStatus(beforeRevoke, 200, 'tukar token');
    assert.match(beforeRevoke.headers.get('cache-control'), /no-store/);
    const image = '/api/forms/published-media/' + tokenForm.id + '/' + asset;
    assertStatus(await getAsset(image), 404, 'aset TOKEN tanpa tiket');
    assertStatus(await getAsset(image, { 'X-Intake-Ticket': beforeRevoke.data.ticket }), 200, 'aset TOKEN berizin');
    const restricted = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const requests = [];
    restricted.on('request', (request) => requests.push(request.url()));
    await restricted.goto(origin + '/f/' + tokenForm.id + '#token=' + revoked.token);
    await restricted.waitForFunction(() => document.querySelector('.form-header-art')?.naturalWidth === 64);
    assert.equal(new URL(restricted.url()).hash, '');
    assert(!requests.some((path) => path.includes(revoked.token)), 'token tidak ikut URL jaringan');
    await restricted.close();
    assertStatus(await manage(tokenForm, 'revoke-participant-link', { id: revoked.link.id }), 200, 'cabut token');
    assertStatus(await access(tokenForm, revoked.token), 404, 'token sudah dicabut');
    assertStatus(await submit(tokenForm, beforeRevoke.data, randomUUID()), 403, 'tiket lama ikut dicabut');
    assertStatus(await getAsset(image, { 'X-Intake-Ticket': beforeRevoke.data.ticket }), 404, 'akses aset ikut dicabut');
    const attachment = new FormData(); attachment.append('file', new Blob([png], { type: 'image/png' }), 'uji.png');
    const upload = await fetch(origin + publicPath(tokenForm.id) + '/attachments/' + file.id, { method: 'POST', body: attachment,
      headers: { Origin: origin, 'X-Intake-Ticket': beforeRevoke.data.ticket } });
    assert.equal(upload.status, 403, 'unggah dari tiket dicabut ditolak');
    const expiring = await createLink(tokenForm, 'TOKEN'); assertStatus(expiring, 200, 'undangan kedaluwarsa sintetis');
    query("UPDATE submission.participant_links SET expires_at=now()-interval '1 second' WHERE form_id='" + tokenForm.id + "' AND id='" + expiring.data.link.id + "'");
    assertStatus(await access(tokenForm, expiring.data.token), 404, 'undangan kedaluwarsa ditolak');

    const good = (await createLink(tokenForm, 'TOKEN')).data;
    const a = (await access(tokenForm, good.token)).data, b = (await access(tokenForm, good.token)).data;
    assertStatus(await submit(tokenForm, a, randomUUID(), 'Nama <salah@example.invalid>'), 422, 'format email');
    const ids = [randomUUID(), randomUUID()];
    const submits = await Promise.all([submit(tokenForm, a, ids[0]), submit(tokenForm, b, ids[1])]);
    assert.deepEqual(submits.map((result) => result.status).sort(), [201, 409], 'undangan hanya satu respons');
    const winner = submits.findIndex((result) => result.status === 201), saved = submits[winner].data;
    assert.equal((await submit(tokenForm, [a,b][winner], ids[winner])).data.edit_token, saved.edit_token, 'replay mengembalikan tautan edit semula');
    assertStatus(await access(tokenForm, good.token), 409, 'undangan habis setelah commit');
    assertStatus(await edit(publicForm, 'edit-session', saved.edit_token), 403, 'tautan edit lintas formulir ditolak');
    const opened = await edit(tokenForm, 'edit-session', saved.edit_token);
    assertStatus(opened, 200, 'edit boleh pada kuota penuh');
    assert.deepEqual(opened.data.initial_answers, answers);
    assertStatus(await getAsset(image, { 'X-Edit-Media-Ticket': opened.data.media_ticket }), 200, 'media saat edit pada kuota penuh');
    const patch = { revision: 1, request_id: randomUUID(), answers: { ...answers, [text.id]: 'Sudah disunting' } };
    const updated = await edit(tokenForm, 'edit', saved.edit_token, patch);
    assertStatus(updated, 200, 'edit respons');
    assert.equal(updated.data.receipt.id, saved.receipt.id);
    assert.equal(updated.data.receipt.received_at, saved.receipt.received_at);
    assert.deepEqual((await edit(tokenForm, 'edit', saved.edit_token, patch)).data, updated.data, 'replay edit');
    assertStatus(await edit(tokenForm, 'edit', saved.edit_token, { ...patch, request_id: randomUUID() }), 409, 'revisi edit usang');
    assertStatus(await manage(tokenForm, 'revoke-participant-link', { id: good.link.id }), 200, 'cabut undangan yang sudah dipakai');
    assertStatus(await edit(tokenForm, 'edit-session', saved.edit_token), 403, 'revokasi undangan menutup edit');
    const stored = await manage(tokenForm, 'read', { response_id: saved.receipt.id });
    assertStatus(stored, 200, 'pemilik membaca email/isi baru');
    assert.match(stored.data.participant_email, /^p\*\*\*@example\.invalid$/);
    assert.equal(stored.data.answers[text.id], patch.answers[text.id]);
    assert.equal(query("SELECT accepted_count FROM submission.form_gates WHERE form_id='" + tokenForm.id + "'"), '1');
    await checkIdentity(publicForm, saved.receipt.id, tokenForm, [a, b][winner], ids[winner]);

    assertStatus(await createLink(publicForm, 'PREFILL', { [text.id]: 'PII tidak boleh dipraisi' }), 422, 'praisi teks ditolak');
    const defaults = { [choice.id]: choice.options[0].id };
    const prefill = await createLink(publicForm, 'PREFILL', defaults); assertStatus(prefill, 200, 'buat isian awal');
    const initial = await access(publicForm, '', prefill.data.link.id);
    assert.deepEqual(initial.data.initial_answers, defaults);
    assertStatus(await api(publicPath(publicForm.id)), 200, 'PUBLIC tetap berfungsi');
    const sso = await putForm('SSO');
    assertStatus(await api(publicPath(sso.id)), 404, 'SSO menunggu IdP');
    assertStatus(await access(sso, good.token), 404, 'token tidak membuka mode SSO');
    console.log('PASS token, satu respons konkuren, revokasi tiket/media/unggah/edit, media di browser tanpa token di URL jaringan, izin pemilik, email, revisi dan replay, prefill, serta SSO tertutup.');
    await checkBrowser(publicForm, prefill.data.link.id);
  } finally {
    if (browser) await browser.close();
    const emails = [owner, peer].map((actor) => "'" + actor.email + "'").join(',');
    const scope = `entity_id='${entity}'`;
    query(`BEGIN;
      DELETE FROM submission.pdp_access_logs WHERE ${scope};
      DELETE FROM submission.form_keys WHERE ${scope};
      DELETE FROM submission.form_gates WHERE ${scope};
      DELETE FROM notification.deliveries WHERE ${scope};
      DELETE FROM notification.events WHERE ${scope};
      DELETE FROM analytics.form_daily_aggregates WHERE ${scope};
      DELETE FROM analytics.processed_events WHERE ${scope};
      DELETE FROM form_schema.collection_preferences WHERE actor_id IN (SELECT id FROM iam.accounts WHERE email IN (${emails}));
      DELETE FROM form_schema.drafts WHERE ${scope};
      DELETE FROM iam.accounts WHERE email IN (${emails});
      DELETE FROM iam.units WHERE ${scope};
      DELETE FROM iam.entities WHERE id='${entity}'; COMMIT;`);
  }
}

async function checkIdentity(form, legacyID, tokenForm, tokenSnapshot, requestID) {
  const missingDeclaration = await api(route(), owner.cookie, 'POST', { title: 'Identitas tanpa deklarasi', fields: [text] });
  assertStatus(missingDeclaration, 201, 'buat draf uji deklarasi');
  const settings = { access_mode: 'PUBLIC', timezone: 'Asia/Jakarta', collect_email: true };
  await workflow(missingDeclaration.data, 'configure', settings);
  assert.equal((await workflow(missingDeclaration.data, 'publish', undefined, owner, 422)).code, 'PDP_METADATA_REQUIRED');

  const limited = await api(route(), peer.cookie, 'POST', { title: 'Identitas tanpa kapabilitas', fields: [text],
    metadata: { pdp_declaration: declaration } });
  assertStatus(limited, 201, 'buat draf uji kewenangan');
  await workflow(limited.data, 'configure', settings, peer);
  assert.equal((await workflow(limited.data, 'publish', undefined, peer, 403)).code, 'PDP_SCOPE_FORBIDDEN');

  const quiz = await putForm('PUBLIC', null, true);
  let publicRequest;
  for (const entry of [form, quiz]) {
    const opened = await access(entry);
    assertStatus(opened, 200, 'buka formulir dengan identitas');
    const snapshot = opened.data;
    assert.equal(snapshot.form.mode, entry === quiz ? 'QUIZ' : 'FORM');
    assert.equal(snapshot.collect_name, true);
    assert.equal(snapshot.collect_email, true);
    assert.deepEqual(new Set(snapshot.pdp_notice.categories), new Set(['Nama lengkap', 'Alamat Email / Surel']));
    let rejected = await submit(entry, snapshot, randomUUID(), email, { name: '   ' });
    assertStatus(rejected, 422, 'nama kosong ditolak server');
    assert.equal(rejected.data.code, 'INVALID_NAME');
    rejected = await submit(entry, snapshot, randomUUID(), '');
    assertStatus(rejected, 422, 'email kosong ditolak server');
    assert.equal(rejected.data.code, 'INVALID_EMAIL');
    rejected = await submit(entry, snapshot, randomUUID(), email, { pdp_consent_accepted: false });
    assertStatus(rejected, 422, 'persetujuan wajib');
    assert.equal(rejected.data.code, 'PDP_CONSENT_REQUIRED');
    const id = randomUUID();
    const accepted = await submit(entry, snapshot, id);
    assertStatus(accepted, 201, 'identitas valid diterima');
    const responseID = accepted.data.receipt.id;
    assert.equal(query(`SELECT (participant_email IS NULL AND
      participant_identity->'participant_name' ? 'enc_v' AND participant_identity->'participant_email' ? 'enc_v'
      AND position('${participantName}' IN participant_identity::text)=0 AND position('${email}' IN participant_identity::text)=0
      AND pii_expires_at=received_at+interval '30 days')::text FROM submission.responses WHERE id='${responseID}'`), 'true');
    if (entry === form) publicRequest = { snapshot, id, responseID };
    const masked = await manage(entry, 'read', { response_id: responseID });
    assertStatus(masked, 200, 'buka respons tersamar');
    assert.notEqual(masked.data.participant_name, participantName);
    assert.notEqual(masked.data.participant_email, email);
    const request = { response_id: responseID, reason: 'Verifikasi identitas sintetis' };
    assertStatus(await manage(entry, 'unmask', request, peer), 403, 'orang lain ditolak membuka identitas');
    const unmasked = await manage(entry, 'unmask', request);
    assertStatus(unmasked, 200, 'buka identitas dengan audit');
    assert.equal(unmasked.data.identity.participant_name, participantName);
    assert.equal(unmasked.data.identity.participant_email, email);
    assert.equal(query(`SELECT count(*) FROM submission.pdp_access_logs WHERE response_id='${responseID}'
      AND field_ids @> ARRAY['participant_name','participant_email']::text[]`), '1');
  }

  // Recreate a legacy plaintext row without touching any non-fixture response.
  query(`UPDATE submission.responses SET participant_identity='{}', participant_email='${email}', pii_expires_at=NULL WHERE id='${legacyID}';
    UPDATE submission.responses SET pii_expires_at=now()-interval '1 second' WHERE id='${publicRequest.responseID}'`);
  const transitional = await manage(tokenForm, 'read', { response_id: legacyID });
  assertStatus(transitional, 200, 'respons lama tetap dapat dibaca');
  assert.ok(transitional.data.participant_email && transitional.data.participant_email !== email);
  compose(['restart', 'submission-engine-service']);
  for (let i = 0; i < 35; i++) {
    if (query(`SELECT count(*) FROM submission.responses WHERE
      (id='${legacyID}' AND participant_email IS NULL AND participant_identity->'participant_email' ? 'enc_v'
       AND pii_expires_at > now()+interval '89 days') OR
      (id='${publicRequest.responseID}' AND pii_purged_at IS NOT NULL AND participant_identity='{}' AND participant_email IS NULL)`) === '2') break;
    if (i === 34) throw Error('Backfill atau worker retensi belum mencapai hasil yang diharapkan');
    await pause(400);
  }
  const legacy = await manage(tokenForm, 'unmask', { response_id: legacyID, reason: 'Verifikasi konversi email sintetis' });
  assertStatus(legacy, 200, 'email lama dapat dibuka setelah konversi');
  assert.equal(legacy.data.identity.participant_email, email);
  assert.equal((await submit(tokenForm, tokenSnapshot, requestID)).data.receipt.id, legacyID);
  const purged = await manage(form, 'read', { response_id: publicRequest.responseID });
  assertStatus(purged, 200, 'respons setelah retensi');
  assert.equal(purged.data.participant_email, undefined);
  assert.equal(purged.data.participant_name, undefined);
  assert.equal(purged.data.answers[text.id], answers[text.id]);
  assert.equal((await submit(form, publicRequest.snapshot, publicRequest.id)).data.receipt.id, publicRequest.responseID);
  assert.equal(query(`SELECT count(*) FROM submission.response_outbox WHERE form_id='${form.id}'
    AND event_type='pdp.retention_purge.v1' AND payload->>'response_id'='${publicRequest.responseID}'`), '1');
  console.log('PASS identitas formulir dan kuis, validasi server, PDP, ciphertext, audit, konversi email lama, retensi dan replay');
}

async function checkBrowser(form, prefill) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(12000);
  const formURL = origin + '/f/' + form.id;
  await page.goto(formURL + '#prefill=' + prefill);
  const proposed = page.getByRole('radio', { name: 'Lokakarya', exact: true });
  await proposed.waitFor();
  assert(await proposed.isChecked());
  assert.equal(new URL(page.url()).hash, '');
  await page.getByRole('radio', { name: 'Diskusi', exact: true }).check();
  await page.getByLabel('Nama lengkap (wajib)').fill(participantName);
  await page.getByLabel('Email (wajib)', { exact: false }).fill(email);
  await page.getByRole('checkbox', { name: /Saya telah membaca Pemberitahuan/ }).check();
  await page.getByRole('button', { name: 'Kirim jawaban' }).press('Enter');
  const editLink = page.getByRole('link', { name: 'Buka dan simpan tautan edit pribadi' });
  await editLink.waitFor();
  const popup = page.waitForEvent('popup');
  await editLink.press('Enter');
  const editPage = await popup;
  editPage.setDefaultTimeout(12000);
  editPage.on('pageerror', (error) => errors.push(error.message));
  const selected = editPage.getByRole('radio', { name: 'Diskusi', exact: true });
  await selected.waitFor();
  assert(await selected.isChecked());
  await editPage.getByLabel('Catatan sintetis', { exact: true }).fill('Catatan dari ponsel');
  await editPage.getByRole('button', { name: 'Simpan jawaban' }).press('Enter');
  await editPage.getByRole('heading', { name: 'Perubahan jawaban telah disimpan' }).waitFor();
  await editPage.close();

  const bootstrap = origin + '/__r43_test_session';
  await page.route(bootstrap, (route) => route.fulfill({ status: 200, headers: { 'Set-Cookie': owner.fullCookie }, body: '' }), { times: 1 });
  await page.goto(bootstrap);
  await page.goto(origin + '/?r43=editor#' + new URLSearchParams({ entity, unit: unit1, page: 'collection', draft: form.id }));
  await page.getByRole('tab', { name: 'Pengaturan', exact: true }).press('Enter');
  await page.getByRole('tab', { name: 'Identitas peserta', exact: true }).press('Enter');
  assert(await page.getByRole('checkbox', { name: 'Nama wajib', exact: true }).isChecked());
  const emailSetting = page.getByRole('checkbox', { name: 'Email wajib', exact: true });
  assert(await emailSetting.isChecked());
  await emailSetting.press('Space');
  await page.getByRole('button', { name: 'Simpan pengaturan identitas' }).press('Enter');
  await page.getByText('Pengaturan publikasi berhasil disimpan.', { exact: true }).first().waitFor();
  assert.equal((await access(form)).data.collect_email, true, 'versi efektif tetap memakai pengaturan terbit');
  await page.getByRole('button', { name: 'Bagikan', exact: true }).press('Enter');
  await page.getByText('Kode QR tautan peserta', { exact: true }).press('Enter');
  const canvas = page.getByRole('img', { name: 'Kode QR tautan peserta' });
  await canvas.waitFor();
  assert(await canvas.evaluate((node) => node.width >= 145 &&
    node.getContext('2d').getImageData(21, 21, 1, 1).data[0] === 0), 'QR dibuat dari tautan pada browser');
  assert.deepEqual(errors, []);
  console.log('PASS UI ponsel: pengaturan identitas lewat keyboard, isian awal, nama/email wajib, tautan edit, dan QR.');
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; });

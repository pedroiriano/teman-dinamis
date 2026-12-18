const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { accounts, api, base32, compose, fixture, loginFixture, origin, query } = require('./smoke-drafts.cjs');

const [owner] = accounts;
const { entity, unit1: unit } = fixture;
const root = `/api/forms/entities/${entity}/drafts`;
const workspace = (params) => `${origin}/#${new URLSearchParams({ entity, unit, ...params })}`;
const draftPath = (id, suffix = '') => `${root}/${id}${suffix}?unit=${unit}`;
const ledgerCount = (id) => Number(query(`SELECT count(*) FROM submission.intake_ledger WHERE form_id='${id}'`));
const requested = process.argv[2];
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function eventually(check, label) {
  for (let i = 0; i < 40; i++) {
    if (await check()) return;
    await pause(250);
  }
  throw Error(label);
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tab = (page, name) => page.getByRole('tab', { name, exact: true });
async function enter(item) {
  await item.waitFor();
  await eventually(() => item.isEnabled(), 'Aksi keyboard belum siap');
  await item.press('Enter');
}
async function reflow(page, label) {
  const size = await page.evaluate(() => ({ width: document.documentElement.clientWidth, content: document.documentElement.scrollWidth,
    overflow: [...document.querySelectorAll('main *')].filter((node) => node.getBoundingClientRect().right > innerWidth + 2)
      .slice(0, 6).map((node) => node.tagName + '.' + (typeof node.className === 'string' ? node.className : '')) }));
  assert.ok(size.content <= size.width + 1, `${label}: luapan ${size.content}/${size.width}px (${size.overflow.join(', ')})`);
}
async function changed(page, method, suffix, action) {
  const result = page.waitForResponse((reply) => reply.request().method() === method && new URL(reply.url()).pathname.endsWith(suffix));
  await action();
  const reply = await result;
  assert.ok(reply.ok(), `${method} ${suffix}: HTTP ${reply.status()}`);
  return reply.json();
}

async function create(page, template, title) {
  await page.goto(workspace({ page: 'templates', template: 'builtin-' + template }));
  const draft = await changed(page, 'POST', '/instantiate', () => enter(button(page, 'Gunakan template')));
  const titleInput = page.getByLabel('Judul formulir', { exact: true });
  await titleInput.press('Control+a');
  await titleInput.pressSequentially(title);
  const saved = await changed(page, 'PUT', '/' + draft.id, () => enter(button(page, 'Simpan')));
  assert.equal(saved.title, title);
  await reflow(page, 'penyusun ' + template);
  return draft.id;
}

async function publish(page, id, { pdp = false, loseReply = false } = {}) {
  await enter(button(page, 'Terbitkan'));
  const dialog = page.getByRole('dialog', { name: 'Terbitkan Formulir' });
  if (pdp) await dialog.getByRole('checkbox', { name: /Saya memastikan pengumpulan Data Pribadi/ }).press('Space');
  if (loseReply) {
    let firstID;
    await page.route(`**/drafts/${id}/workflow/publish?*`, async (route) => {
      const response = await route.fetch();
      if (response.ok()) firstID = route.request().postDataJSON().request_id;
      await route.abort('connectionreset');
    }, { times: 1 });
    await enter(button(dialog, 'Terbitkan sekarang'));
    await dialog.getByText(/Status penerbitan belum terkonfirmasi/).waitFor();
    assert.ok(firstID, 'publikasi tercatat sebelum balasan terputus');
    const retry = page.waitForRequest((request) => request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/workflow/publish'));
    await changed(page, 'POST', '/workflow/publish', () => enter(button(dialog, 'Coba terbitkan lagi')));
    assert.equal((await retry).postDataJSON().request_id, firstID);
  } else {
    await changed(page, 'POST', '/workflow/publish', () => enter(button(dialog, 'Terbitkan sekarang')));
  }
  await eventually(async () => {
    const result = await api(draftPath(id, '/workflow'), owner.cookie);
    return result.status === 200 && result.data.workflow.effective_status === 'PUBLISHED' && !result.data.workflow.pending;
  }, 'Publikasi belum efektif');
  await dialog.getByRole('link', { name: 'Halaman Responden' }).waitFor();
  assert.equal(query(`SELECT count(*) FROM form_schema.versions WHERE draft_id='${id}'`), '1');
  await enter(button(dialog, 'Tutup'));
}

async function mobileParticipant(browser) {
  const context = await browser.newContext({ viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', { offline: false, latency: 400,
    downloadThroughput: 400 * 1024 / 8, uploadThroughput: 256 * 1024 / 8 });
  return { context, page };
}

async function survey(browser, editor) {
  const id = await create(editor, 'service-survey', 'Survei layanan sintetis');
  await publish(editor, id, { loseReply: true });
  const { page, context } = await mobileParticipant(browser);
  await page.route(`${origin}/api/respond/forms/${id}`, (route) => route.abort('connectionreset'), { times: 1 });
  const scriptAsset = page.waitForResponse((reply) => /\/assets\/index-[^.]+\.js$/.test(new URL(reply.url()).pathname), { timeout: 30000 });
  await page.goto(`${origin}/f/${id}`);
  assert.equal(await (await scriptAsset).headerValue('content-encoding'), 'gzip');
  await enter(button(page, 'Coba buka kembali'));
  const service = page.getByRole('textbox', { name: /Layanan yang digunakan/ });
  await service.waitFor();
  for (let i = 0; i < 10 && !(await service.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  assert.ok(await service.evaluate((el) => el === document.activeElement), 'Tab mencapai isian survei');
  await page.keyboard.type('Layanan sintetis');
  await page.getByRole('radio', { name: '4', exact: true }).press('Space');
  await page.getByRole('textbox', { name: /Saran perbaikan/ }).fill('Saran sintetis untuk antrean');
  await reflow(page, 'peserta survei');
  await context.setOffline(true);
  await enter(button(page, 'Kirim jawaban'));
  await page.getByText(/Isian tersimpan lokal di browser/).waitFor();
  assert.equal(ledgerCount(id), 0);
  await context.setOffline(false);
  await enter(button(page, 'Kirim ulang ke server'));
  await page.getByRole('heading', { name: 'Jawaban telah diterima', exact: true }).waitFor();
  assert.equal(ledgerCount(id), 1);
  await enter(tab(editor, 'Respons'));
  await enter(button(editor, 'Individual'));
  await enter(editor.getByRole('button', { name: /Respons 1/ }));
  await editor.getByRole('textbox', { name: /Saran perbaikan/ }).waitFor();
  assert.equal(await editor.getByRole('textbox', { name: /Saran perbaikan/ }).inputValue(), 'Saran sintetis untuk antrean');
  await context.close();
  console.log('PASS survei: template, buka ulang, Tab, offline → satu receipt dan respons pemilik');
}

async function quiz(browser, editor) {
  const id = await create(editor, 'quiz', 'Kuis layanan sintetis');
  await enter(tab(editor, 'Pengaturan'));
  await enter(tab(editor, 'Kuis'));
  await editor.getByRole('checkbox', { name: 'Buat sebagai kuis' }).press('Space');
  await editor.getByLabel(/Batas waktu ujian/).fill('3');
  await editor.getByLabel(/Batas percobaan/).fill('1');
  const first = editor.getByRole('group', { name: 'Apa langkah pertama saat menerima permintaan layanan?', exact: true });
  await first.getByRole('checkbox', { name: 'Nilai pertanyaan ini' }).press('Space');
  await first.getByLabel('Metode penilaian').selectOption('AUTO');
  await first.getByLabel('Poin pertanyaan').fill('5');
  await first.getByRole('radio', { name: 'Memahami kebutuhan pemohon', exact: true }).press('Space');
  await changed(editor, 'PUT', '/quiz', () => enter(button(editor, 'Simpan pengaturan kuis')));
  await publish(editor, id);

  const { page, context } = await mobileParticipant(browser);
  let firstAttempt;
  await page.route(`${origin}/api/respond/forms/${id}/attempt`, async (route) => {
    const reply = await route.fetch();
    firstAttempt = reply.ok() ? await reply.json() : null;
    await route.abort('connectionreset');
  }, { times: 1 });
  await page.goto(`${origin}/f/${id}`);
  await page.getByText(/Sesi kuis belum dapat dimulai/).waitFor();
  assert.ok(firstAttempt?.attempt_id, 'percobaan pertama sudah dibuat server sebelum koneksi putus');
  assert.equal(await button(page, 'Kirim jawaban').isEnabled(), false);
  const resumed = await changed(page, 'POST', '/attempt', () => enter(button(page, 'Coba mulai sesi kuis lagi')));
  assert.equal(resumed.attempt_id, firstAttempt.attempt_id);
  assert.equal(Date.parse(resumed.deadline_at), Date.parse(firstAttempt.deadline_at));
  assert.equal(resumed.resumed, true);
  await page.getByRole('radio', { name: 'Memahami kebutuhan pemohon', exact: true }).press('Space');
  await page.getByRole('textbox', { name: /Sebutkan satu contoh/ }).fill('Jam pelayanan');
  await page.getByRole('textbox', { name: /Jelaskan cara/ }).fill('Beritahu melalui kanal layanan.');
  await reflow(page, 'peserta kuis');
  let committed = false;
  await page.route(`${origin}/api/respond/forms/${id}/responses`, async (route) => {
    committed = (await route.fetch()).status() === 201;
    await route.abort('connectionreset');
  }, { times: 1 });
  await enter(button(page, 'Kirim jawaban'));
  await page.getByText('Pengiriman belum selesai', { exact: true }).waitFor();
  assert.equal(committed, true);
  assert.equal(ledgerCount(id), 1);
  await enter(button(page, 'Kirim ulang ke server'));
  await page.getByText(/Nilai belum dilepas/).waitFor();
  assert.equal(ledgerCount(id), 1);
  await enter(tab(editor, 'Respons'));
  await enter(button(editor, 'Individual'));
  await enter(editor.getByRole('button', { name: /Respons 1/ }));
  await editor.getByText('Total 5 dari 5 poin.').waitFor();
  editor.once('dialog', (confirm) => confirm.accept());
  await changed(editor, 'POST', '/release', () => enter(button(editor, 'Lepaskan nilai')));
  await enter(button(page, 'Periksa hasil terbaru'));
  await page.getByText(/5 \/ 5 poin/).waitFor();
  await context.close();
  console.log('PASS kuis: template, kunci, sesi/paket dan timer pulih, satu receipt dan nilai diterima');
}

async function attendance(browser, editor) {
  const id = await create(editor, 'attendance', 'Daftar hadir sintetis');
  await enter(tab(editor, 'Pengaturan'));
  await enter(tab(editor, /Kepatuhan PDP/));
  await editor.locator('#pdp-purpose').fill('Memastikan kehadiran kegiatan uji sintetis.');
  await editor.locator('#pdp-legal-basis').selectOption('PUBLIC_SERVICE_TASK');
  await editor.locator('#pdp-retention').fill('30');
  await editor.locator('#pdp-contact').fill('pdp@example.invalid');
  await changed(editor, 'PUT', '/' + id, () => enter(button(editor, 'Simpan')));
  await publish(editor, id, { pdp: true });

  const { page, context } = await mobileParticipant(browser);
  await page.goto(`${origin}/f/${id}`);
  await page.getByRole('checkbox', { name: /Saya telah membaca Pemberitahuan/ }).press('Space');
  await page.getByRole('textbox', { name: /Nama peserta/ }).fill('Peserta Sintetis');
  await page.getByRole('textbox', { name: /Unit atau instansi/ }).fill('Unit Uji');
  await page.getByRole('textbox', { name: /Nama kegiatan/ }).fill('Pelatihan sintetis');
  await page.getByLabel(/Tanggal kehadiran/).fill('2026-11-20');
  await page.getByRole('radio', { name: 'Hadir', exact: true }).press('Space');
  await reflow(page, 'peserta daftar hadir');
  const encodedPNG = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 64;
    const ctx = canvas.getContext('2d'); ctx.strokeStyle = '#26324b'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(15, 53); ctx.lineTo(48, 12); ctx.lineTo(79, 47); ctx.lineTo(134, 23); ctx.stroke();
    return canvas.toDataURL().split(',')[1];
  });
  await page.route(`**/api/respond/forms/${id}/attachments/*`, (route) => route.abort('connectionreset'), { times: 1 });
  const chooser = page.waitForEvent('filechooser');
  await page.getByLabel('Pilih PNG tanda tangan', { exact: true }).press('Enter');
  await (await chooser).setFiles({ name: 'tanda-tangan-sintetis.png', mimeType: 'image/png', buffer: Buffer.from(encodedPNG, 'base64') });
  await page.getByText(/Unggahan tanda tangan belum terkonfirmasi/).waitFor();
  await enter(button(page, 'Coba unggah lagi'));
  await page.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor();
  await context.setOffline(true);
  await enter(button(page, 'Kirim jawaban'));
  await page.getByText(/Isian tersedia untuk dikirim ulang dari tab ini/).waitFor();
  assert.equal(ledgerCount(id), 0);
  const protectedBackup = await page.evaluate((formId) => new Promise((done, fail) => {
    const open = indexedDB.open('teman_dinamis_offline_v1', 1);
    open.onerror = fail;
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('respondent_drafts').objectStore('respondent_drafts').get(formId);
      request.onerror = fail;
      request.onsuccess = () => { const row = request.result; db.close(); done(Boolean(row?.pdpProtected && row.ct && !row.answers)); };
    };
  }), id);
  assert.equal(protectedBackup, true, 'cadangan tidak memuat jawaban PDP teks terbuka');
  await context.setOffline(false);
  await enter(button(page, 'Kirim ulang ke server'));
  await page.getByRole('heading', { name: 'Jawaban telah diterima', exact: true }).waitFor();
  assert.equal(ledgerCount(id), 1);
  await enter(tab(editor, 'Respons'));
  await editor.getByRole('heading', { name: 'Respons formulir', exact: true }).waitFor();
  await editor.getByRole('combobox', { name: /Versi jawaban/ }).selectOption('1');
  await editor.getByLabel('Format snapshot ekspor', { exact: true }).selectOption('ATTENDANCE_PDF');
  const download = editor.waitForEvent('download');
  await enter(button(editor, 'Buat & Unduh Snapshot'));
  const pdf = (await readFile(await (await download).path())).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-') && pdf.includes('/Subtype /Image'), 'rekap PDF memuat tanda tangan');
  assert.ok(Number(query(`SELECT count(*) FROM submission.asset_reads WHERE form_id='${id}'`)) >= 1);
  await context.close();
  console.log('PASS daftar hadir: template, consent, unggah ulang keyboard, offline PDP, receipt dan rekap PDF');
}

async function main() {
  if (requested) assert.ok(['survey', 'quiz', 'attendance'].includes(requested));
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'Tiga alur sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit, entityId: entity, name: 'Unit uji tiga alur' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' }],
    }));
    const session = await loginFixture(owner);
    assert.equal(session.status, 200, 'login MFA fixture');
    const cookie = session.headers.get('set-cookie');
    owner.cookie = cookie.split(';')[0];
    const { chromium } = require(process.env.TD_PLAYWRIGHT || resolve('.local/tools/r8-browser/node_modules/playwright-core'));
    browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const editor = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    editor.setDefaultTimeout(10000);
    const bootstrap = `${origin}/__three_flows_session`;
    await editor.route(bootstrap, (route) => route.fulfill({ headers: { 'Set-Cookie': cookie }, body: '' }), { times: 1 });
    await editor.goto(bootstrap);
    for (const [key, flow] of Object.entries({ survey, quiz, attendance })) if (!requested || requested === key) await flow(browser, editor);
  } finally {
    if (browser) await browser.close();
    const scope = `entity_id='${entity}'`;
    query(`BEGIN;
      DELETE FROM submission.asset_reads WHERE ${scope}; DELETE FROM submission.form_keys WHERE ${scope};
      DELETE FROM submission.form_gates WHERE ${scope}; DELETE FROM notification.deliveries WHERE ${scope};
      DELETE FROM notification.events WHERE ${scope}; DELETE FROM analytics.form_daily_aggregates WHERE ${scope};
      DELETE FROM analytics.processed_events WHERE ${scope}; DELETE FROM form_schema.drafts WHERE ${scope};
      DELETE FROM iam.accounts WHERE email='${owner.email}'; DELETE FROM iam.units WHERE ${scope};
      DELETE FROM iam.entities WHERE id='${entity}'; COMMIT;`);
  }
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; });

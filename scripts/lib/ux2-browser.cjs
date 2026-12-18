const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const http = require('node:http');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { origin } = require('../smoke-drafts.cjs');
const { loginBrowser } = require('./browser-fixture.cjs');

module.exports = async function verifyUI(fixture) {
  const { owner, entity, unit1, form, fields, responseID, privateMarker, resultToken, embedForm, act, call } = fixture;
  const browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
  const artifacts = '.local/evidence/ux2'; mkdirSync(artifacts, { recursive: true });
  let parent;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = []; page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.push(error.message)); page.on('dialog', (dialog) => dialog.accept());
    const url = (extra = {}) => origin + '/#' + new URLSearchParams({ entity, unit: unit1, ...extra });
    await page.goto(origin);
    // IAM menolak replay kode yang sudah dipakai runner API pada langkah TOTP yang sama.
    await new Promise((done) => setTimeout(done, 31000 - Date.now() % 30000));
    await loginBrowser(page, owner); await page.goto(url());
    const nav = page.getByRole('navigation', { name: 'Navigasi aplikasi', exact: true });
    await nav.getByRole('button', { name: 'Ringkas sidebar', exact: true }).click();
    assert.equal(await page.locator('.app-sidebar').getAttribute('data-collapsed'), 'true');
    await nav.getByRole('button', { name: 'Perluas sidebar', exact: true }).press('Enter');
    for (const name of ['Galeri template', 'Favorit', 'Panduan penggunaan', 'Koleksi formulir']) {
      await nav.getByRole('button', { name, exact: true }).click();
      await page.waitForFunction(() => document.querySelector('#workspace-content'));
    }
    await page.goto(url({ draft: form.id, page: 'collection' }));
    await page.locator('.question-card').first().waitFor();
    let saveStep = 0;
    async function saved(action) {
      saveStep++;
      const response = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith('/drafts/' + form.id), { timeout: 12000 }).then((reply) => ({ reply }), (failure) => ({ failure }));
      try { await action(); const {reply, failure} = await response; if (failure) throw failure; assert.equal(reply.status(), 200, 'autosave antarmuka'); }
      catch (error) { await page.screenshot({ path: artifacts + '/failure-editor.png', fullPage: true }); throw Error('Operasi simpan ' + saveStep + ': ' + error.message + ' | ' + await page.locator('.editor-save-status').innerText() + ' | tab=' + await page.getByRole('tab',{selected:true}).innerText()); }
      await page.getByRole('button', { name: 'Pratinjau tab baru', exact: true }).waitFor({ state: 'visible' });
      await page.waitForFunction(() => ![...document.querySelectorAll('button')].find((node) => node.textContent === 'Pratinjau tab baru')?.disabled);
    }
    const card = page.locator('#question-' + fields[0].id);
    await card.getByLabel('Label pertanyaan', { exact: true }).focus(); assert((await card.getAttribute('class')).includes('is-selected'));
    await saved(async () => { await card.getByLabel('Menu pertanyaan ' + fields[0].label, { exact: true }).click(); await card.getByRole('button', { name: 'Duplikat pertanyaan', exact: true }).click(); });
    let draft = (await call('/drafts/' + form.id)).data;
    assert.equal(draft.fields.length, 5); const duplicate = draft.fields[1]; assert.notEqual(duplicate.id, fields[0].id);
    assert.notEqual(duplicate.options[0].id, fields[0].options[0].id);
    await saved(async () => {
      // Kartu berjauhan membutuhkan autoscroll manusia. Kirim rangkaian HTML5
      // dengan DataTransfer nyata untuk menguji kontrak drop tanpa timing pointer.
      const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
      const grip = page.locator('#question-' + duplicate.id + ' .question-drag-handle');
      await grip.dispatchEvent('dragstart', { dataTransfer });
      const target = page.locator('#question-' + fields[3].id);
      await target.dispatchEvent('dragover', { dataTransfer }); await target.dispatchEvent('drop', { dataTransfer });
      await grip.dispatchEvent('dragend', { dataTransfer }); await dataTransfer.dispose();
    });
    draft = (await call('/drafts/' + form.id)).data;
    assert.deepEqual(draft.fields.filter((field) => field.id !== duplicate.id).map((field) => field.id), fields.map((field) => field.id));
    assert.equal(draft.fields.at(-1).id, duplicate.id);
    await page.getByRole('button', { name: 'Tema', exact: true }).click();
    await saved(() => page.getByLabel('Huruf formulir', { exact: true }).selectOption('SERIF'));
    await saved(() => page.getByRole('button', { name: 'Gelombang pastel', exact: true }).click());
    await saved(() => page.getByLabel('Warna latar khusus', { exact: true }).fill('#273948'));
    const popupWait = context.waitForEvent('page');
    await page.getByRole('button', { name: 'Pratinjau tab baru', exact: true }).click();
    const preview = await popupWait; preview.on('pageerror', (error) => errors.push(error.message));
    await preview.getByRole('heading', { name: 'Rasakan alur pengisi formulir' }).waitFor();
    await preview.getByRole('button', { name: 'Ponsel', exact: true }).click();
    await preview.locator('.private-preview-frame').waitFor();
    assert((await preview.locator('.private-preview-frame').boundingBox()).width <= 390);
    assert((await preview.locator('.form-header-art').getAttribute('src')).endsWith('header-waves.svg'));
    assert.equal(await preview.locator('.form-theme-header').evaluate((node) => getComputedStyle(node).color), 'rgb(255, 255, 255)');
    assert(!await preview.locator('body').innerText().then((text) => text.includes(privateMarker)));
    assert.equal(await preview.getByRole('button', { name: 'Kirim jawaban', exact: true }).count(), 0);
    await preview.close();
    await page.getByRole('button', { name: 'Bagikan', exact: true }).first().click();
    const share = page.getByRole('dialog', { name: 'Bagikan formulir', exact: true });
    await share.getByLabel('Tautan responden', { exact: true }).waitFor(); assert.equal(await share.getByLabel('Tautan responden', { exact: true }).inputValue(), origin + '/f/' + form.id);
    await share.getByText('Sematkan di situs web (embed)', { exact: true }).click();
    assert((await share.locator('textarea[readonly]').inputValue()).includes('?embed=1'));
    await page.keyboard.press('Escape');
    await nav.getByRole('button', { name: 'Respons', exact: true }).click();
    await page.getByRole('heading', { name: 'Respons formulir', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Per pertanyaan', exact: true }).click();
    await page.getByRole('combobox', { name: /^Pertanyaan yang diringkas/ }).selectOption(fields[0].id);
    await page.getByRole('table', { name: 'Data distribusi jawaban', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Individual', exact: true }).click();
    await page.getByLabel('Cari jawaban atau ID respons', { exact: true }).fill(responseID);
    await page.locator('.response-detail .grading-panel').waitFor();
    const correction = page.getByLabel('Koreksi nilai yang telah dilepas', { exact: true }); if (await correction.count()) await correction.check();
    await page.getByLabel('Nilai untuk ' + fields[1].label, { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Simpan nilai', exact: true }).click();
    await page.getByText('Revisi nilai tersimpan.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lepaskan nilai', exact: true }).click();
    await page.getByText('Nilai berhasil dilepas kepada peserta sesuai visibilitas versi.', { exact: true }).waitFor();
    await page.screenshot({ path: artifacts + '/responses-desktop.png', fullPage: true });
    await nav.getByRole('button', { name: 'Pertanyaan', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'editor ponsel tidak meluber');
    await page.getByRole('button', { name: 'Buka menu navigasi', exact: true }).press('Enter');
    const mobile = page.getByRole('dialog', { name: 'Navigasi aplikasi', exact: true }); await mobile.waitFor(); await page.keyboard.press('Tab');
    assert(await mobile.evaluate((node) => node.contains(document.activeElement)), 'fokus terkurung di navigasi ponsel');
    await page.keyboard.press('Escape'); await page.evaluate(() => scrollTo(0, 700));
    assert(Math.abs((await page.locator('.site-header').boundingBox()).y) < 1, 'navbar sticky');
    await page.locator('#label-' + fields[0].id).focus(); await page.keyboard.press('Tab');
    assert.notEqual(await page.evaluate(() => document.activeElement === document.body), true);
    await page.screenshot({ path: artifacts + '/editor-mobile.png', fullPage: true });
    console.log('PASS UI desktop/ponsel: sidebar, kartu aktif, duplikasi ID baru, drag, tema, pratinjau tab, bagikan, grafik nyata, nilai parsial/release dan keyboard.');

    const anonymous = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const resultPage = await anonymous.newPage(), iamRequests = [];
    resultPage.on('request', (request) => { if (request.url().includes('/api/iam/')) iamRequests.push(request.url()); });
    await resultPage.goto(origin + '/result/' + form.id + '#access=' + encodeURIComponent(resultToken));
    await resultPage.getByText('Hasil telah tersedia sesuai pengaturan pemilik.', { exact: true }).waitFor();
    assert((await resultPage.locator('.participant-score').innerText()).includes('6'));
    assert(!(await resultPage.locator('body').innerText()).includes(privateMarker));
    await resultPage.reload(); await resultPage.getByText('Hasil telah tersedia sesuai pengaturan pemilik.', { exact: true }).waitFor();
    assert.equal(iamRequests.length, 0, 'halaman hasil pribadi tidak membuka IAM');
    await resultPage.screenshot({ path: artifacts + '/result-mobile.png', fullPage: true });

    parent = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>Parent sintetis</title><iframe title="Embed sintetis" src="' + origin + '/f/' + embedForm.id + '?embed=1" width="600" height="750"></iframe>'); });
    await new Promise((done) => parent.listen(0, '127.0.0.1', done)); const allowedOrigin = 'http://127.0.0.1:' + parent.address().port;
    const settings = (await call('/drafts/' + embedForm.id + '/workflow')).data.workflow.settings;
    await page.goto(url({ draft: embedForm.id, tab: 'settings' }));
    await page.getByText('Pengaturan publikasi', { exact: true }).click();
    await page.getByLabel('Daftar domain embed', { exact: true }).fill(allowedOrigin + '\n');
    const configured = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/workflow/configure') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Simpan pengaturan publikasi', exact: true }).click(); assert.equal((await configured).status(), 200);
    await act(embedForm.id, 'publish');
    const parentPage = await anonymous.newPage(); await parentPage.goto(allowedOrigin);
    const frame = parentPage.frameLocator('iframe');
    await frame.getByRole('heading', { name: 'Formulir Embed UX2', exact: true }).waitFor();
    await frame.getByLabel('Nama sintetis', { exact: true }).fill('Jawaban embed sintetis');
    await frame.getByRole('button', { name: 'Kirim jawaban', exact: true }).click();
    await frame.getByRole('heading', { name: 'Jawaban telah diterima', exact: true }).waitFor();
    await act(embedForm.id, 'configure', { settings: { ...settings, embed_origins: [] } }); await act(embedForm.id, 'publish');
    const check = await fetch(origin + '/f/' + embedForm.id); assert(!check.headers.get('content-security-policy').includes(allowedOrigin));
    const blocked = parentPage.waitForEvent('console', { predicate: (message) => message.text().includes('frame-ancestors'), timeout: 7000 });
    await parentPage.reload(); await blocked;
    console.log('PASS hasil pribadi anonim bertahan reload dan iframe lintas origin hanya pada domain terdaftar; pencabutan mengubah CSP efektif.');
    assert.deepEqual(errors, [], 'runtime browser');
  } finally { if (parent) await new Promise((done) => parent.close(done)); await browser.close(); }
};

module.exports.checkEmptyAndNavigation = async function ({ owner, entity, unit1, form }) {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
  const artifacts = '.local/evidence/ux2'; mkdirSync(artifacts, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await new Promise((done) => setTimeout(done, 31000 - Date.now() % 30000));
    await loginBrowser(page, owner);
    const address = origin + '/#' + new URLSearchParams({ entity, unit: unit1, draft: form.id, tab: 'responses' });
    await page.goto(address);
    await page.getByRole('heading', { name: 'Belum ada jawaban diterima', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Per pertanyaan', exact: true }).press('Enter');
    const fields = page.getByRole('combobox', { name: /^Pertanyaan yang diringkas/ });
    await fields.waitFor(); assert.equal(await fields.locator('option').count(), 1);
    await page.getByRole('button', { name: 'Ringkas menu navigasi', exact: true }).press('Enter');
    assert.equal(await page.getByRole('button', { name: 'Perluas menu navigasi', exact: true }).getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Perluas menu navigasi', exact: true }).press('Enter');
    await page.screenshot({ path: artifacts + '/workspace-desktop.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    const toggle = page.locator('.nav-menu-mobile');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Navigasi aplikasi', exact: true }); await dialog.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Tab'); assert(await dialog.evaluate((node) => node.contains(document.activeElement)));
    await page.screenshot({ path: artifacts + '/navigation-mobile.png' });
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert(await toggle.evaluate((node) => node === document.activeElement));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    assert.deepEqual(errors, []);
    console.log('PASS browser akhir: respons kosong dan navigasi desktop/ponsel dengan status aksesibilitas serta pemulihan fokus.');
  } finally { await browser.close(); }
};

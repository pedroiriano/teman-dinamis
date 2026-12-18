const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, openDraftFixture } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  let browser, page;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'R3.1 Browser Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Penyusun' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    query(`INSERT INTO form_schema.collection_folders(actor_id,entity_id,unit_id,name)
      SELECT id,'${entity}','${unit1}','Folder sintetis' FROM iam.accounts WHERE email='${actor.email}';`);
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(origin);
    await loginBrowser(page, actor);
    const id = await openDraftFixture(page, entity, unit1, 'Penyusun sintetis awal', 'Pertanyaan awal');
    const draftPath = '/api/forms/entities/' + entity + '/drafts/' + id;
    const routePattern = new RegExp(draftPath + '\\?unit=');
    const status = (n, target = page) => target.getByText('Revisi ' + n + ' · Tersimpan', { exact: true }).waitFor();
    const title = page.getByLabel('Judul formulir', { exact: true });
    const description = page.getByLabel('Deskripsi pertanyaan', { exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const tab = (name) => page.getByRole('tab', { name, exact: true });
    async function openHistory() {
      await page.locator('.editor-more summary').press('Enter');
      await button('Riwayat revisi').press('Enter');
    }
    const firstField = await page.locator('.question-card').first().getAttribute('id');

    const writes = [];
    let release;
    const block = new Promise((done) => { release = done; });
    const hold = async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      const payload = route.request().postDataJSON();
      writes.push(payload);
      if (writes.length === 1) await block;
      return route.continue();
    };
    await page.route(routePattern, hold);
    await Promise.all([
      page.waitForRequest((entry) => entry.method() === 'PUT' && routePattern.test(entry.url())),
      title.fill('Autosave antrean sintetis'),
    ]);
    try {
      assert(!await description.isDisabled(), 'input tetap tersedia selama autosave');
      await description.fill('Catatan saat request pertama menunggu');
    } finally { release(); }
    await status(3);
    await page.unroute(routePattern, hold);
    assert.deepEqual(writes.map(({ revision }) => revision), [1, 2]);
    assert.equal(writes[0].fields[0].description, undefined);
    assert.equal(writes[1].fields[0].description, 'Catatan saat request pertama menunggu');

    let attempts = 0;
    const failFirst = async (route) => {
      if (route.request().method() === 'PUT' && ++attempts === 1) {
        return route.fulfill({ status: 503, json: { error: 'Gangguan sintetis sekali' } });
      }
      return route.continue();
    };
    await page.route(routePattern, failFirst);
    await description.fill('Catatan setelah retry');
    await status(4);
    await page.unroute(routePattern, failFirst);
    assert.equal(attempts, 2, 'retry dibatasi');
    await description.press('Control+z');
    assert.equal(await description.inputValue(), 'Catatan saat request pertama menunggu');
    await status(5);
    await button('Ulangi').press('Enter');
    assert.equal(await description.inputValue(), 'Catatan setelah retry');
    await status(6);

    await tab('Pertanyaan').press('ArrowRight');
    await page.getByRole('tabpanel', { name: 'Respons', exact: true }).getByText(/Penerimaan respons belum terhubung/).waitFor();
    await tab('Respons').press('ArrowRight');
    await page.getByLabel('Palet tema', { exact: true }).selectOption('MINT');
    await page.getByLabel('Huruf formulir', { exact: true }).selectOption('SERIF');
    await page.getByLabel('Gaya header', { exact: true }).selectOption('BANNER');
    await status(7);
    await page.getByLabel('Folder pribadi', { exact: true }).selectOption({ label: 'Folder sintetis' });
    await button('Folder sintetis').waitFor();
    await button('☆ Favorit').press('Enter');
    await button('★ Favorit').waitFor();
    await page.reload();
    await status(7);
    assert.equal(await tab('Pengaturan').getAttribute('aria-selected'), 'true', 'hash tab bertahan setelah reload');
    assert.equal(await page.getByLabel('Palet tema').inputValue(), 'MINT');
    await button('Pratinjau').press('Enter');
    const preview = page.getByRole('region', { name: 'Pratinjau formulir', exact: true });
    assert.equal(await preview.getAttribute('data-palette'), 'MINT');
    assert.equal(await preview.getAttribute('data-form-font'), 'SERIF');
    assert.equal(await preview.getAttribute('data-form-header'), 'BANNER');
    await preview.getByText(/Catatan setelah retry/).waitFor();
    await button('Tutup pratinjau').press('Enter');
    await tab('Pertanyaan').press('Enter');
    await page.getByLabel('Jenis pertanyaan', { exact: true }).selectOption('radio_group');
    assert.notEqual(await page.locator('.question-card').first().getAttribute('id'), firstField, 'jenis baru memperoleh ID baru');
    await page.getByText('Pilihan jawaban', { exact: true }).click();
    await page.getByLabel('Label 1', { exact: true }).fill('Pilihan baru sintetis');
    await status(8);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve('.local/r31-editor-mobile.png') });
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.screenshot({ path: resolve('.local/r31-editor-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });

    const second = await context.newPage();
    await second.goto(page.url());
    await status(8, second);
    await title.fill('Pemenang autosave sintetis');
    await status(9);
    await second.getByLabel('Judul formulir', { exact: true }).fill('Perubahan lokal konflik');
    await second.getByText('Revisi 8 · Konflik', { exact: true }).waitFor();
    await second.getByRole('button', { name: 'Unduh perubahan lokal', exact: true }).waitFor();
    assert.equal(await second.getByLabel('Judul formulir').inputValue(), 'Perubahan lokal konflik');
    await second.close();

    await openHistory();
    const history = page.getByRole('dialog', { name: 'Riwayat revisi', exact: true });
    await history.getByRole('button', { name: /^Revisi 1 · Penyusun sintetis awal/ }).press('Enter');
    const historical = history.getByRole('region', { name: 'Formulir dari riwayat', exact: true });
    await historical.getByLabel('Pertanyaan awal').waitFor();
    assert.equal(await historical.getAttribute('data-palette'), 'LAVENDER');
    assert.equal(await historical.locator('.form-theme-header').evaluate((node) => getComputedStyle(node).borderTopWidth),
      '0px', 'header snapshot lama tidak diwarisi dari tema editor');
    await history.getByRole('button', { name: 'Pulihkan revisi', exact: true }).press('Enter');
    await status(10);
    assert.equal(await title.inputValue(), 'Penyusun sintetis awal');
    assert.equal(await page.locator('.question-card').first().getAttribute('id'), firstField);
    await openHistory();
    await history.getByText(/Dipulihkan dari revisi 1/).waitFor();
    assert.equal(errors.length, 0, 'tidak ada galat browser');
    console.log('PASS browser R3.1: antrean autosave, retry, konflik dua editor, undo/redo, tema/reload, tab keyboard, folder/favorit dan pemulihan.');
  } catch (error) {
    if (page) console.error(JSON.stringify({
      status: await page.locator('.editor-save-status').allTextContents(),
      alerts: await page.getByRole('alert').allTextContents(),
    }));
    throw error;
  } finally {
    if (browser) await browser.close();
    query(`BEGIN;
      DELETE FROM form_schema.collection_folders WHERE entity_id='${entity}';
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${actor.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

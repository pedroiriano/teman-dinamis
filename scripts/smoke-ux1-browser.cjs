const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, openDraftFixture } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  let browser;
  const artifacts = '.local/evidence/ux1';
  mkdirSync(artifacts, { recursive: true });
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'Ruang Desain Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Layanan Sintetis' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(origin); await loginBrowser(page, actor);
    await page.getByRole('heading', { name: 'Beranda formulir', exact: true }).waitFor();
    if (process.argv.includes('--layout-only')) {
      await openDraftFixture(page, entity, unit1, 'Survei Kepuasan Pelayanan Pemerintah Kota Depok', 'Bagaimana pengalaman pelayanan Anda?');
      const navbar = page.locator('.editor-navbar');
      assert((await navbar.boundingBox()).height < 230, 'navbar desktop harus ringkas');
      assert((await page.locator('.editor-document').boundingBox()).width > 180, 'judul/status tidak terjepit');
      assert.equal(await page.locator('.editor-save-status').evaluate((node) => node.scrollWidth > node.clientWidth), false);
      assert((await page.locator('.question-card').first().boundingBox()).height < 520, 'opsi tambahan tidak menumpuk');
      await page.screenshot({ path: artifacts + '/editor-desktop.png', fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => scrollTo(0, 0));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert((await navbar.boundingBox()).height < 280, 'navbar ponsel tidak mendominasi viewport');
      assert(await page.locator('.layout-toolbar').evaluate((node) => [...node.querySelectorAll('button')].filter((button) => {
        const box = button.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth;
      }).length) >= 3, 'sekurangnya tiga alat ponsel langsung terlihat');
      await page.screenshot({ path: artifacts + '/editor-mobile.png', fullPage: true });
      await page.getByLabel('Label pertanyaan', { exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.notEqual(await page.evaluate(() => document.activeElement === document.body), true);
      await page.getByRole('button', { name: 'Kembali ke koleksi', exact: true }).click();
      await page.getByRole('list', { name: 'Kartu formulir', exact: true }).waitFor();
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: artifacts + '/dashboard-desktop.png', fullPage: true });
      await page.getByRole('button', { name: /Survei layanan Dengarkan/ }).click();
      const template = page.getByRole('dialog', { name: 'Galeri template' });
      await template.locator('.template-cards .collection-item').first().waitFor();
      assert.equal(await template.locator('.template-cards .collection-item').first().evaluate((node) => getComputedStyle(node).display), 'grid');
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await template.evaluate((node) => node.scrollWidth > node.clientWidth + 1), false, 'galeri ponsel tidak meluber');
      await page.screenshot({ path: artifacts + '/templates-mobile.png', fullPage: true });
      await page.keyboard.press('Escape');
      assert.deepEqual(errors, []);
      console.log('PASS UX1 layout: navbar desktop/ponsel tidak terjepit, kartu ringkas, keyboard dan tidak meluber horizontal.');
      return;
    }
    await page.getByText('Belum ada formulir di ruang kerja ini.', { exact: true }).waitFor();
    await page.getByRole('button', { name: /Survei layanan Dengarkan/ }).click();
    const gallery = page.getByRole('dialog', { name: 'Galeri template' });
    await gallery.waitFor();
    assert.equal(await gallery.getByLabel('Kategori template').inputValue(), 'SURVEY');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Panduan singkat/ }).click();
    const help = page.getByRole('dialog', { name: 'Panduan membuat formulir' });
    await help.waitFor();
    assert.equal(await help.locator('.field-type-guide > div').count(), 13);
    await page.keyboard.press('Escape');

    await page.locator('.dashboard-create').getByRole('button', { name: /Buat Formulir Baru/ }).click();
    await page.getByLabel('Judul formulir', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Langkah membuat formulir').count(), 1);
    await page.getByLabel('Judul formulir', { exact: true }).fill('Survei Kepuasan Layanan');
    await page.getByLabel('Deskripsi formulir', { exact: true }).fill('Bantu kami meningkatkan layanan. Pilih penilaian dan berikan saran Anda.');
    await page.getByLabel('Jenis pertanyaan', { exact: true }).selectOption('radio_group');
    let first = page.locator('.question-card').first();
    await first.getByLabel('Label pertanyaan', { exact: true }).fill('Bagaimana pelayanan hari ini?');
    await first.getByLabel('Label 1', { exact: true }).fill('Baik');
    await first.getByLabel('Label 2', { exact: true }).fill('Perlu perbaikan');
    await first.getByLabel('Wajib diisi saat ditampilkan', { exact: true }).check();
    const stableID = await first.getAttribute('id');
    await page.getByLabel('Tipe pertanyaan baru', { exact: true }).selectOption('text_long');
    await page.getByRole('group', { name: 'Toolbar penyusun', exact: true }).getByRole('button', { name: '＋ Pertanyaan', exact: true }).click();
    const second = page.locator('.question-card').last();
    await second.getByLabel('Label pertanyaan', { exact: true }).fill('Saran perbaikan');
    const secondID = await second.getAttribute('id');
    await second.getByRole('button', { name: 'Naikkan pertanyaan Saran perbaikan', exact: true }).focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.question-card').first().getAttribute('id'), secondID);
    const target = page.locator('#' + secondID).getByLabel('Label pertanyaan', { exact: true });
    await target.fill('Saran agar layanan lebih baik');
    await page.getByRole('button', { name: 'Urungkan', exact: true }).click();
    assert.equal(await target.inputValue(), 'Saran perbaikan');
    await page.getByRole('button', { name: 'Ulangi', exact: true }).click();
    assert.equal(await target.inputValue(), 'Saran agar layanan lebih baik');

    async function saved() {
      await page.waitForFunction(() => /· Tersimpan$/.test(document.querySelector('.editor-save-status')?.textContent));
    }
    await saved();
    await page.locator('.builder-guide').getByRole('button', { name: 'Tutup panduan singkat' }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: artifacts + '/editor-desktop.png', fullPage: true });
    await page.getByRole('button', { name: 'Pratinjau', exact: true }).click();
    await page.locator('#editor-preview').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'editor-preview');
    await page.locator('.draft-preview').getByRole('radio', { name: 'Baik', exact: true }).check();
    await page.getByRole('button', { name: 'Tutup pratinjau', exact: true }).click();
    await page.getByRole('button', { name: 'Tema', exact: true }).click();
    await page.getByLabel('Palet tema').selectOption('MINT');
    assert.equal((await page.locator('.draft-editor').evaluate((node) => getComputedStyle(node).getPropertyValue('--form-accent'))).trim(), '#2f6552');
    await saved();
    await page.getByRole('tab', { name: 'Respons', exact: true }).click();
    await page.getByText('Daftar jawaban, ringkasan, dan ekspor belum tersedia di halaman ini.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Respons', exact: true }).focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.getByRole('tab', { name: 'Pertanyaan', exact: true }).getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: 'Panduan', exact: true }).click();
    await help.waitFor(); await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('button', { name: 'Panduan', exact: true }).evaluate((node) => node === document.activeElement), true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'editor tidak meluber horizontal');
    const toolbar = page.getByRole('group', { name: 'Toolbar penyusun', exact: true });
    const box = await toolbar.boundingBox();
    assert(box && box.y >= 0 && box.y + box.height <= 844, 'toolbar ponsel berada dalam viewport');
    await page.screenshot({ path: artifacts + '/editor-mobile.png', fullPage: true });
    await saved();
    const draftID = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('draft');
    await page.reload();
    await page.getByLabel('Judul formulir', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Judul formulir', { exact: true }).inputValue(), 'Survei Kepuasan Layanan');
    assert.equal(await page.locator('.question-card').first().getAttribute('id'), secondID);
    assert.equal(await page.locator('#' + stableID).getByLabel('Wajib diisi saat ditampilkan', { exact: true }).isChecked(), true);
    const persisted = await page.evaluate(async ({ entity, unit1, draftID }) => {
      const response = await fetch('/api/forms/entities/' + entity + '/drafts/' + draftID + '?unit=' + unit1);
      return response.json();
    }, { entity, unit1, draftID });
    assert.equal(persisted.metadata.description, 'Bantu kami meningkatkan layanan. Pilih penilaian dan berikan saran Anda.');
    assert.deepEqual(persisted.fields[1].options.map((option) => option.label), ['Baik', 'Perlu perbaikan']);
    await page.getByRole('button', { name: 'Kembali ke koleksi', exact: true }).click();
    await page.getByRole('heading', { name: 'Beranda formulir', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Kartu', exact: true }).click();
    await page.getByRole('list', { name: 'Kartu formulir', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'beranda tidak meluber horizontal');
    await page.screenshot({ path: artifacts + '/dashboard-mobile.png', fullPage: true });
    for (const view of ['Daftar', 'Tabel', 'Kartu']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await page.waitForFunction((name) => [...document.querySelectorAll('.view-switch button')].some((node) => node.textContent === name && node.getAttribute('aria-pressed') === 'true'), view);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: artifacts + '/dashboard-desktop.png', fullPage: true });
    assert.deepEqual(errors, []);
    console.log('PASS UX1: desktop/ponsel, template terfilter, panduan 13 kategori, kanvas, opsi langsung, wajib isi, urutan keyboard, undo/redo, autosave/reload/ID stabil, preview/fokus, tema, tab dan tiga tampilan koleksi.');
  } catch (error) {
    if (browser) { const page = browser.contexts()[0]?.pages()[0]; if (page) await page.screenshot({ path: artifacts + '/failure.png', fullPage: true }).catch(() => {}); }
    throw error;
  } finally {
    if (browser) await browser.close();
    query("BEGIN; DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email='" + actor.email + "'); DELETE FROM form_schema.drafts WHERE entity_id='" + entity + "'; DELETE FROM iam.accounts WHERE email='" + actor.email + "'; DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id='" + entity + "'; COMMIT;");
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  let browser, page;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'R2.2 Browser Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Galeri' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_UNIT_MANAGER' }],
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    const click = (name, parent = page) => parent.getByRole('button', { name, exact: true }).press('Enter');
    const modal = (name) => page.getByRole('dialog', { name, exact: true });
    async function action(title, name) {
      await page.locator('summary[aria-label="Tindakan ' + title + '"]').press('Enter');
      await click(name, page.getByRole('group', { name: 'Tindakan formulir', exact: true }).filter({ visible: true }));
    }
    async function back() {
      await click('Kembali ke koleksi');
      await page.getByRole('heading', { name: 'Beranda formulir', exact: true }).waitFor();
    }
    async function gallery() {
      await click('Pilih Template');
      return modal('Galeri template');
    }

    await page.goto(origin);
    await loginBrowser(page, actor);
    const firstGallery = await gallery();
    await firstGallery.getByRole('button', { name: /^Daftar hadir kegiatan/ }).waitFor();
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
    await page.screenshot({ path: resolve('.local/r22-gallery-mobile.png') });
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.screenshot({ path: resolve('.local/r22-gallery-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await firstGallery.getByRole('button', { name: /^Daftar hadir kegiatan/ }).press('Enter');
    await firstGallery.getByRole('region', { name: 'Struktur template', exact: true }).getByLabel('Tanggal kehadiran').waitFor();
    await firstGallery.getByText(/Penerimaan aset tanda tangan mengikuti/).waitFor();
    await click('Gunakan template', firstGallery);
    await page.getByText('Revisi 1 · Tersimpan', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Judul formulir', { exact: true }).inputValue(), 'Daftar hadir kegiatan');
    const original = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('draft');
    await back();

    await click('Kelola folder');
    const folderDialog = modal('Kelola folder');
    await folderDialog.getByLabel('Nama folder', { exact: true }).fill('Kegiatan sintetis');
    await click('Buat folder', folderDialog);
    await folderDialog.getByText('Folder dibuat.', { exact: true }).waitFor();
    await click('Tutup', folderDialog);
    await action('Daftar hadir kegiatan', 'Pindahkan ke folder');
    const move = modal('Pindahkan ke folder');
    await move.getByLabel('Pilih folder tujuan').selectOption({ label: 'Kegiatan sintetis' });
    await click('Pindahkan', move);
    await page.getByText('Lokasi formulir diperbarui.', { exact: true }).waitFor();
    await action('Daftar hadir kegiatan', 'Tambahkan ke favorit');
    await page.getByText('Ditambahkan ke favorit.', { exact: true }).waitFor();
    await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'Kegiatan sintetis' });
    await page.getByLabel('Favorit saja', { exact: true }).check();
    await page.getByText('★ Favorit · Kegiatan sintetis', { exact: true }).waitFor();

    await action('Daftar hadir kegiatan', 'Ganti judul');
    const rename = modal('Ganti judul formulir');
    await rename.getByLabel('Judul formulir', { exact: true }).fill('Daftar hadir unit');
    await click('Simpan judul', rename);
    await page.getByText('Judul diperbarui.', { exact: true }).waitFor();
    await action('Daftar hadir unit', 'Simpan sebagai template');
    const save = modal('Simpan sebagai template');
    await save.getByLabel('Nama template').fill('Daftar hadir internal');
    await save.getByLabel('Jangkauan template').selectOption('UNIT');
    await click('Simpan template', save);
    await page.getByText('Template disimpan.', { exact: true }).waitFor();

    const secondGallery = await gallery();
    await secondGallery.getByLabel('Sumber template', { exact: true }).selectOption('UNIT');
    await secondGallery.getByRole('button', { name: /^Daftar hadir internal/ }).waitFor();
    await page.keyboard.press('Escape');
    await secondGallery.waitFor({ state: 'hidden' });
    await action('Daftar hadir unit', 'Duplikasi');
    await page.getByText('Revisi 1 · Tersimpan', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Judul formulir', { exact: true }).inputValue(), 'Daftar hadir unit (salinan)');
    assert.notEqual(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('draft'), original);
    await back();

    const quiz = await gallery();
    await quiz.getByLabel('Kategori template', { exact: true }).selectOption('QUIZ');
    await quiz.getByRole('button', { name: /^Kuis pengetahuan/ }).press('Enter');
    await quiz.getByText(/Kunci jawaban dan penilaian mengikuti/).waitFor();
    await click('Gunakan template', quiz);
    await page.getByText('Revisi 1 · Tersimpan', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Judul formulir', { exact: true }).inputValue(), 'Kuis pengetahuan');
    await back();
    await action('Kuis pengetahuan', 'Arsipkan');
    await page.getByText('Permintaan arsip tersimpan dan menunggu konfirmasi teknis.', { exact: true }).waitFor();
    await page.locator('[data-form-id]').filter({ hasText: 'Kuis pengetahuan' }).getByText(/Transisi tertunda/).waitFor();
    assert.equal(errors.length, 0, 'tidak ada galat browser');
    console.log('PASS browser R2.2: galeri, daftar hadir/kuis, folder, favorit, ganti judul, template unit, duplikasi, arsip tertunda via keyboard.');
  } catch (error) {
    if (page) console.error(JSON.stringify({
      headings: await page.getByRole('heading').allTextContents(), alerts: await page.getByRole('alert').allTextContents(),
    }));
    throw error;
  } finally {
    if (browser) await browser.close();
    query(`BEGIN;
      DELETE FROM form_schema.templates WHERE entity_id='${entity}';
      DELETE FROM form_schema.collection_folders WHERE entity_id='${entity}';
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${actor.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

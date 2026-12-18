const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, manualEditor, openDraftFixture } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  let browser, page;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'R3.2 Browser Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Isian Sintetis' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await manualEditor(page);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await loginBrowser(page, actor);
    await openDraftFixture(page, entity, unit1, 'Kategori sintetis', 'Isian awal');
    const cards = page.locator('.question-card');
    const picker = page.getByLabel('Tipe pertanyaan baru', { exact: true });
    assert.equal(await picker.locator(':scope > option').count(), 13, '13 kategori utama');
    assert.equal(await picker.locator('optgroup > option').count(), 1, 'ekstensi nominal');
    assert.equal(await picker.locator('option[value="datetime_picker:time"]').innerText(), 'Waktu atau durasi');
    async function add(type, label) {
      await picker.selectOption(type);
      await page.getByRole('button', { name: 'Tambah pertanyaan', exact: true }).press('Enter');
      const card = cards.last();
      await card.getByLabel('Label pertanyaan', { exact: true }).fill(label);
      return card;
    }
    const config = (card) => card.getByText('Konfigurasi dan aturan', { exact: true }).click();
    const linear = await add('linear_scale', 'Skala kegiatan');
    await config(linear);
    await linear.getByLabel('Awal skala', { exact: true }).selectOption('0');
    await linear.getByLabel('Akhir skala', { exact: true }).selectOption('10');
    await linear.getByLabel('Label kutub rendah', { exact: true }).fill('Rendah sintetis');

    const matrix = await add('matrix_checkbox', 'Kisi kegiatan');
    await matrix.getByText('Baris dan kolom jawaban', { exact: true }).click();
    await matrix.getByRole('button', { name: 'Tambah baris', exact: true }).press('Enter');
    const rows = matrix.getByRole('group', { name: 'Baris', exact: true });
    await rows.getByLabel('Label 2', { exact: true }).fill('Aspek opsional');
    await rows.getByLabel('Baris wajib diisi', { exact: true }).last().uncheck();
    await config(matrix);
    await matrix.getByLabel('Maksimum pilihan', { exact: true }).fill('2');
    await matrix.getByLabel('Minimum pilihan', { exact: true }).fill('2');

    const duration = await add('datetime_picker:time', 'Durasi kegiatan');
    const timeIdentity = await duration.getAttribute('id');
    await config(duration);
    await duration.getByLabel('Mode tanggal/waktu', { exact: true }).selectOption('duration');
    assert.notEqual(await duration.getAttribute('id'), timeIdentity, 'pergantian makna alokasi ID baru');
    await config(duration);
    await duration.getByLabel('Durasi maksimum (detik)', { exact: true }).fill('90000');
    assert.equal(await duration.getByLabel('Zona waktu IANA', { exact: true }).count(), 0);

    const signature = await add('signature', 'Tanda tangan kegiatan');
    await signature.getByLabel('Wajib diisi saat ditampilkan', { exact: true }).check();
    await config(signature);
    await signature.getByLabel('Petunjuk isian', { exact: true }).fill('Tanda tangan sintetis');
    assert(await signature.getByLabel('Gambar langsung', { exact: true }).isChecked());
    assert(await signature.getByLabel('Pilih PNG', { exact: true }).isChecked());
    // Simpan pembatasan metode, lalu aktifkan alternatif keyboard kembali.
    await signature.getByLabel('Gambar langsung', { exact: true }).uncheck();
    assert(await signature.getByLabel('Pilih PNG', { exact: true }).isDisabled());
    await signature.getByLabel('Gambar langsung', { exact: true }).check();

    const rating = await add('rating_scale', 'Rating kegiatan');
    await config(rating);
    await rating.getByLabel('Skala tertinggi', { exact: true }).selectOption('7');
    await rating.getByLabel('Tampilan rating', { exact: true }).selectOption('hearts');
    const ids = await cards.evaluateAll((nodes) => nodes.map((node) => node.id));
    await page.getByRole('button', { name: 'Simpan', exact: true }).press('Enter');
    await page.getByText('Revisi 2 · Tersimpan', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Revisi 2 · Tersimpan', { exact: true }).waitFor();
    assert.deepEqual(await cards.evaluateAll((nodes) => nodes.map((node) => node.id)), ids);
    let writes = 0;
    page.on('request', (entry) => { if (['PUT', 'POST'].includes(entry.method())) writes++; });
    await page.getByRole('button', { name: 'Pratinjau', exact: true }).press('Enter');
    const preview = page.getByRole('region', { name: 'Pratinjau formulir', exact: true });
    await preview.getByRole('group', { name: 'Skala kegiatan', exact: true }).getByRole('radio', { name: '0', exact: true }).press('Space');
    assert.equal(await preview.getByRole('group', { name: 'Skala kegiatan', exact: true }).getByRole('radio').count(), 11);
    const grid = preview.getByRole('region', { name: 'Kisi kegiatan', exact: true });
    await grid.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    assert.equal(await grid.locator('input:checked').count(), 1);
    await preview.getByRole('button', { name: 'Periksa isian pratinjau', exact: true }).press('Enter');
    await grid.locator('xpath=..').getByText(/Lengkapi baris wajib/).waitFor();
    await grid.getByRole('checkbox', { name: 'Aspek layanan: Perlu perbaikan', exact: true }).press('Space');
    assert.equal(await grid.locator('input:checked').count(), 2);
    await preview.getByLabel('Durasi kegiatan', { exact: true }).fill('1.5');
    await preview.getByRole('button', { name: 'Periksa isian pratinjau', exact: true }).press('Enter');
    await preview.getByText(/Durasi harus berupa detik bulat/).waitFor();
    await preview.getByLabel('Durasi kegiatan', { exact: true }).fill('90000');
    await preview.getByText('25 jam 0 menit 0 detik', { exact: true }).waitFor();
    assert.equal(await preview.getByRole('group', { name: 'Rating kegiatan', exact: true }).getByRole('radio').count(), 7);

    const signaturePreview = preview.getByRole('group', { name: 'Tanda tangan kegiatan (wajib)', exact: true });
    const canvas = signaturePreview.getByRole('img', { name: 'Bidang tanda tangan', exact: true });
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    assert(box && box.width > 100);
    await page.mouse.move(box.x + 15, box.y + 15);
    await page.mouse.down();
    await page.mouse.move(box.x + 75, box.y + 36, { steps: 5 });
    await page.mouse.up();
    await signaturePreview.getByText('Tanda tangan tampil pada pratinjau.', { exact: true }).waitFor();
    await page.setViewportSize({ width: 420, height: 844 });
    await signaturePreview.getByText('Tanda tangan tampil pada pratinjau.', { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await signaturePreview.getByRole('button', { name: 'Hapus tanda tangan pratinjau', exact: true }).press('Enter');
    await signaturePreview.getByText('Tanda tangan tampil pada pratinjau.', { exact: true }).waitFor({ state: 'hidden' });
    const png = signaturePreview.getByLabel('Pilih PNG tanda tangan', { exact: true });
    await png.focus();
    assert(await png.evaluate((node) => node === document.activeElement), 'input PNG dapat dijangkau keyboard');
    await png.setInputFiles({ name: 'palsu.png', mimeType: 'image/png', buffer: Buffer.from('Bukan gambar sintetis') });
    await signaturePreview.getByRole('alert').getByText('Gunakan PNG', { exact: false }).waitFor();
    const sample = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 40; canvas.height = 20;
      canvas.getContext('2d').fillRect(3, 5, 33, 3);
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
      return [...new Uint8Array(await blob.arrayBuffer())];
    });
    await png.setInputFiles({ name: 'tanda-tangan-sintetis.png', mimeType: 'image/png', buffer: Buffer.from(sample) });
    await signaturePreview.getByText('Tanda tangan tampil pada pratinjau.', { exact: true }).waitFor();
    await preview.getByRole('button', { name: 'Periksa isian pratinjau', exact: true }).press('Enter');
    await preview.getByText(/Isian pratinjau sesuai/).waitFor();
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
    await signaturePreview.screenshot({ path: resolve('.local/r32-signature-mobile.png') });
    await page.getByRole('button', { name: 'Tutup pratinjau', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Pratinjau', exact: true }).press('Enter');
    await signaturePreview.getByText('Tanda tangan tampil pada pratinjau.', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal(writes, 0, 'capture lokal tidak mengirim mutasi');
    assert.equal(errors.length, 0, 'tidak ada galat browser');
    console.log('PASS browser R3.2: 13 kategori dan ekstensi, simpan/reload, nol skala, kisi keyboard, durasi, rating, gambar/PNG/reset lokal.');
  } catch (error) {
    if (page) console.error(JSON.stringify({
      status: await page.locator('.editor-save-status').allTextContents(), alerts: await page.getByRole('alert').allTextContents(),
    }));
    throw error;
  } finally {
    if (browser) await browser.close();
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${actor.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

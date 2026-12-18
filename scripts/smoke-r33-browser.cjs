const assert = require('node:assert/strict');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, manualEditor, openDraftFixture } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'R3.3 Browser Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Layout' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await manualEditor(page);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://upload.wikimedia.org/**', (route) => route.fulfill({
      contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
    }));
    const entry = await page.goto(origin);
    assert.match(entry.headers()['content-security-policy'], /img-src 'self' https:\/\/upload\.wikimedia\.org/);
    await loginBrowser(page, actor);
    await openDraftFixture(page, entity, unit1, 'Sumber impor sintetis', 'Pertanyaan impor sintetis');
    await openDraftFixture(page, entity, unit1, 'Tata letak browser sintetis', 'Pertanyaan awal');
    const toolbar = page.getByRole('group', { name: 'Toolbar penyusun' });
    const button = (name) => toolbar.getByRole('button', { name, exact: true });
    await button('Impor pertanyaan').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Impor pertanyaan' });
    await dialog.getByRole('button', { name: 'Sumber impor sintetis' }).press('Enter');
    await dialog.getByRole('checkbox', { name: 'Pertanyaan impor sintetis' }).press('Space');
    await dialog.getByRole('button', { name: 'Impor pilihan' }).press('Enter');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.question-card').count(), 2);

    await button('Judul dan deskripsi').press('Enter');
    const first = page.getByRole('region', { name: 'Bagian 1', exact: true });
    await first.getByLabel('Judul blok', { exact: true }).fill('Pengantar sintetis');
    await first.getByLabel('Deskripsi blok', { exact: true }).fill('<script>teks biasa</script>');
    await first.getByRole('button', { name: 'Naikkan item Pengantar sintetis' }).press('Enter');
    assert.equal(await first.locator('.layout-entry').nth(1).getByLabel('Judul blok').inputValue(), 'Pengantar sintetis');
    await page.setViewportSize({ width: 1280, height: 1300 });
    const grip = first.locator('.layout-entry').nth(1).locator('[draggable=true]');
    const dropZone = first.locator('.layout-entry').first().locator('.layout-item-actions');
    await dropZone.scrollIntoViewIfNeeded();
    const sourceBox = await grip.boundingBox();
    const targetBox = await dropZone.boundingBox();
    assert(targetBox.y >= 0 && sourceBox.y + sourceBox.height <= 1300, 'source and drop target both visible');
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + 12, targetBox.y + targetBox.height / 2, { steps: 12 });
    await page.mouse.move(targetBox.x + 16, targetBox.y + targetBox.height / 2);
    await page.mouse.up();
    assert.equal(await first.locator('.layout-entry').first().getByLabel('Judul blok').inputValue({ timeout: 5000 }), 'Pengantar sintetis');
    await page.setViewportSize({ width: 390, height: 844 });
    const picker = page.getByLabel('Tipe pertanyaan baru', { exact: true });
    const append = page.getByRole('button', { name: 'Tambah pertanyaan', exact: true });
    async function field(container, type, title) {
      await picker.selectOption(type);
      await append.press('Enter');
      const item = container.locator('.question-card[id^=question-]').last();
      await item.getByLabel('Label pertanyaan').fill(title);
      return item;
    }
    const radio = await field(first, 'radio_group', 'Rute sintetis');
    await radio.getByText('Pilihan jawaban', { exact: true }).click();
    await radio.getByLabel('Acak opsi', { exact: true }).check();
    const option = radio.locator('.option-row').first();
    await option.getByText('Gambar', { exact: true }).click();
    await option.getByLabel('Gambar · URL Wikimedia').fill('https://upload.wikimedia.org/wikipedia/commons/a/a0/sample.png');
    await option.getByLabel('Gambar · Teks alternatif').fill('Gambar opsi sintetis');
    await field(first, 'number_currency', 'Nilai awal');
    await field(first, 'number_currency', 'Nilai akhir');
    await button('Perhitungan').press('Enter');
    await first.getByLabel('Operand pertama').selectOption({ label: 'Nilai awal' });
    await first.getByLabel('Operand kedua').selectOption({ label: 'Nilai akhir' });
    await first.getByText('Validasi antarpertanyaan', { exact: true }).click();
    await first.getByRole('button', { name: 'Tambah validasi' }).press('Enter');
    await first.getByLabel('Isian yang diperiksa').selectOption({ label: 'Nilai awal' });
    await first.getByLabel('Isian pembanding').selectOption({ label: 'Nilai akhir' });
    await first.getByLabel('Acak pertanyaan di bagian ini').check();

    await button('Bagian').press('Enter');
    const middle = page.getByRole('region', { name: 'Bagian 2', exact: true });
    const required = await field(middle, 'text_short', 'Wajib di cabang');
    await required.getByLabel('Wajib diisi saat ditampilkan').check();
    await button('Bagian').press('Enter');
    const last = page.getByRole('region', { name: 'Bagian 3', exact: true });
    await button('Gambar').press('Enter');
    await last.getByLabel('Gambar · URL Wikimedia').fill('https://upload.wikimedia.org/wikipedia/commons/a/a0/sample.png');
    await last.getByLabel('Gambar · Teks alternatif').fill('Gambar blok sintetis');
    await button('Video').press('Enter');
    await last.getByLabel('Video · URL Wikimedia').fill('https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a0/sample.webm');
    await last.getByLabel('Video · Teks alternatif').fill('Video sintetis');
    await first.getByText('Percabangan bagian', { exact: true }).click();
    await first.getByRole('button', { name: 'Tambah cabang' }).press('Enter');
    await first.getByLabel('Pertanyaan sumber').selectOption({ label: 'Rute sintetis' });
    await first.getByLabel('Bila jawabannya').selectOption({ label: 'Pilihan pertama' });
    await first.getByLabel('Tujuan cabang').selectOption({ label: 'Bagian 3' });
    await page.getByRole('button', { name: 'Simpan', exact: true }).press('Enter');
    await page.getByText('Revisi 2 · Tersimpan', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Revisi 2 · Tersimpan', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Pratinjau', exact: true }).press('Enter');
    const preview = page.getByRole('region', { name: 'Pratinjau formulir', exact: true });
    assert.equal(await preview.getByText('<script>teks biasa</script>', { exact: true }).count(), 1);
    assert.equal(await preview.locator('script,iframe').count(), 0);
    assert.equal(await preview.getByAltText('Gambar opsi sintetis').count(), 1);
    const group = preview.getByRole('group', { name: 'Rute sintetis' });
    const fast = group.getByRole('radio', { name: /^Pilihan pertama/ });
    const slow = group.getByRole('radio', { name: 'Pilihan kedua', exact: true });
    const order = await group.locator('input').evaluateAll((items) => items.map((item) => item.value));
    await fast.press('Space');
    await preview.getByLabel('Nilai awal', { exact: true }).fill('12');
    await preview.getByLabel('Nilai akhir', { exact: true }).fill('6');
    const next = preview.getByRole('button', { name: 'Bagian berikutnya', exact: true });
    await next.press('Enter');
    await preview.getByText('Nilai tidak memenuhi validasi antarpertanyaan.', { exact: true }).waitFor();
    await preview.getByLabel('Nilai awal', { exact: true }).fill('2');
    assert.equal(await preview.locator('output').innerText(), '8');
    await next.press('Enter');
    await preview.getByRole('heading', { name: 'Bagian 3' }).waitFor();
    assert.equal(await preview.getByLabel('Wajib di cabang (wajib)', { exact: true }).count(), 0);
    await preview.getByAltText('Gambar blok sintetis').waitFor();
    assert.equal(await preview.locator('video').getAttribute('aria-label'), 'Video sintetis');
    await preview.getByRole('button', { name: 'Bagian sebelumnya' }).press('Enter');
    assert.deepEqual(await group.locator('input').evaluateAll((items) => items.map((item) => item.value)), order);
    await slow.press('Space');
    await next.press('Enter');
    await preview.getByRole('heading', { name: 'Bagian 2' }).waitFor();
    await next.press('Enter');
    await preview.getByText('Isian ini wajib diisi.', { exact: true }).waitFor();
    await preview.getByLabel('Wajib di cabang (wajib)', { exact: true }).fill('Isi sintetis');
    await next.press('Enter');
    await preview.getByRole('button', { name: 'Periksa isian pratinjau' }).press('Enter');
    await preview.getByRole('heading', { name: 'Pratinjau selesai' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), true, 'viewport tanpa overflow halaman');
    assert.deepEqual(errors, []);
    console.log('PASS R3.3 browser 390×844: toolbar keyboard, impor, drag, blok/media, shuffle, validasi dan navigasi bercabang.');
  } finally {
    await browser?.close();
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${actor.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}'; COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

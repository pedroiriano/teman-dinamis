const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, manualEditor } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [owner] = accounts;
  const { entity, unit1, unit2 } = fixture;
  let browser, page;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'Pemerintah Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Koleksi' }, { id: unit2, entityId: entity, name: 'Unit Kosong' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }],
    }));
    query(`INSERT INTO form_schema.drafts(entity_id,unit_id,created_by,title,field_label)
      SELECT '${entity}','${unit1}',a.id,
        CASE n%3 WHEN 0 THEN 'Survei kualitas layanan ' WHEN 1 THEN 'Pendaftaran kegiatan kota ' ELSE 'Evaluasi kunjungan ' END || n,
        'Keterangan sintetis'
      FROM iam.accounts a CROSS JOIN generate_series(1,24) n WHERE a.email='${owner.email}';`);
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await manualEditor(page);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await loginBrowser(page, owner);
    const initialStep = Math.floor(Date.now() / 30000);
    const scope = page.getByLabel('Unit', { exact: true });
    await scope.selectOption(unit1);
    await page.getByRole('heading', { name: 'Beranda formulir', exact: true }).waitFor();
    await page.getByText('24 formulir', { exact: true }).waitFor();
    await page.getByText('Statistik respons belum tersedia.', { exact: true }).waitFor();
    const ids = () => page.locator('[data-form-id]').evaluateAll((nodes) => nodes.map((node) => node.dataset.formId));
    const first = await ids();
    assert.equal(first.length, 20);
    const mode = (name) => page.getByRole('group', { name: 'Tampilan koleksi' }).getByRole('button', { name, exact: true });
    await mode('Daftar').press('Enter');
    await page.getByRole('list', { name: 'Daftar formulir', exact: true }).waitFor();
    assert.deepEqual(await ids(), first);
    await mode('Tabel').press('Enter');
    await page.getByRole('table', { name: 'Koleksi formulir', exact: true }).waitFor();
    assert.deepEqual(await ids(), first);
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'tabel ponsel tidak meluap ke halaman');
    await page.getByRole('region', { name: 'Tabel formulir' }).press('ArrowRight');
    await page.getByRole('button', { name: 'Berikutnya', exact: true }).press('Enter');
    await page.getByText('Halaman 2', { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('.collection-result-count'));
    const next = await ids();
    assert.equal(next.length, 4);
    assert(next.every((id) => !first.includes(id)));
    await page.getByRole('button', { name: 'Sebelumnya', exact: true }).press('Enter');
    await page.getByText('Halaman 1', { exact: true }).waitFor();
    assert.deepEqual(await ids(), first);

    const search = page.getByRole('searchbox', { name: 'Cari formulir' });
    await search.fill('Survei kualitas layanan 24');
    const [searchRequest] = await Promise.all([
      page.waitForRequest((job) => new URL(job.url()).pathname.endsWith('/collection') &&
        job.method() === 'POST' && job.postDataJSON()?.q === 'Survei kualitas layanan 24'),
      search.press('Enter'),
    ]);
    assert(!new URL(searchRequest.url()).searchParams.has('q'), 'teks pencarian tidak berada di URL gateway');
    await page.getByText('1 formulir untuk “Survei kualitas layanan 24”', { exact: true }).waitFor();
    await search.fill('nihil contoh');
    await search.press('Enter');
    await page.getByText('Tidak ada formulir yang cocok dengan pencarian atau filter.').waitFor();
    await page.getByRole('button', { name: 'Hapus filter', exact: true }).press('Enter');
    await page.getByText('24 formulir', { exact: true }).waitFor();

    let blocked = false;
    const fakeFailure = async (route) => {
      if (blocked) return route.continue();
      blocked = true;
      return route.fulfill({ status: 503, json: { error: 'Simulasi kegagalan koleksi' } });
    };
    const collectionRoute = /\/collection\?unit=[^&]*$/;
    await page.route(collectionRoute, fakeFailure);
    await page.getByLabel('Urutkan', { exact: true }).selectOption('TITLE');
    await page.getByRole('alert').filter({ hasText: 'Simulasi kegagalan koleksi' }).waitFor();
    await page.getByRole('button', { name: 'Coba lagi', exact: true }).press('Enter');
    await page.getByText('24 formulir', { exact: true }).waitFor();
    await page.unroute(collectionRoute, fakeFailure);

    await scope.selectOption(unit2);
    await page.getByText('Belum ada formulir di ruang kerja ini.').waitFor();
    assert.equal((await ids()).length, 0);
    assert.equal(await mode('Tabel').getAttribute('aria-pressed'), 'true');
    await scope.selectOption(unit1);
    await page.getByText('24 formulir', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Buat Formulir Baru', exact: true }).press('Enter');
    await page.getByText('Revisi 1 · Tersimpan', { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('.draft-editor h1'));
    assert.equal(await page.getByLabel('Judul formulir', { exact: true }).inputValue(), 'Formulir tanpa judul');
    const formId = await page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get('draft'));
    assert.match(formId, /^[0-9a-f-]{36}$/);
    await page.reload();
    await page.getByText('Revisi 1 · Tersimpan', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Label pertanyaan', { exact: true }).inputValue(), 'Pertanyaan tanpa judul');
    await page.getByLabel('Judul formulir', { exact: true }).fill('Daftar hadir sintetis');
    await page.getByRole('button', { name: 'Simpan', exact: true }).press('Enter');
    await page.getByText('Revisi 2 · Tersimpan', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Kembali ke koleksi', exact: true }).press('Enter');
    await page.getByText('25 formulir', { exact: true }).waitFor();
    assert.equal((await ids())[0], formId);
    await page.getByRole('table', { name: 'Koleksi formulir', exact: true }).waitFor();

    await page.locator('summary').filter({ hasText: /^Akun$/ }).press('Enter');
    await page.getByRole('button', { name: 'Keluar', exact: true }).press('Enter');
    await page.getByRole('heading', { name: 'Masuk ke Teman Dinamis', exact: true }).waitFor();
    // Login ulang memakai langkah TOTP berikutnya sesuai aturan anti-replay.
    const remaining = ((initialStep + 1) * 30000) - Date.now();
    if (remaining > 0) await new Promise((done) => setTimeout(done, remaining + 500));
    await loginBrowser(page, owner);
    await page.getByRole('table', { name: 'Koleksi formulir', exact: true }).waitFor();
    assert.equal(await mode('Tabel').getAttribute('aria-pressed'), 'true');

    await mode('Kartu').press('Enter');
    await page.getByRole('list', { name: 'Kartu formulir', exact: true }).waitFor();
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve('.local/r21-dashboard-mobile.png') });
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.screenshot({ path: resolve('.local/r21-dashboard-desktop.png') });
    assert.equal(errors.length, 0, 'tidak ada galat browser');
    console.log('PASS browser R2.1: ponsel 390×844, pergantian tampilan, pencarian, halaman, error/retry, lingkup, draf persisten dan preferensi setelah login ulang.');
  } catch (error) {
    if (page) console.error(JSON.stringify({
      headings: await page.getByRole('heading').allTextContents(),
      alerts: await page.getByRole('alert').allTextContents(),
    }));
    throw error;
  } finally {
    if (browser) await browser.close();
    query(`BEGIN;
      DELETE FROM form_schema.collection_preferences WHERE actor_id IN (SELECT id FROM iam.accounts WHERE email='${owner.email}');
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${owner.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

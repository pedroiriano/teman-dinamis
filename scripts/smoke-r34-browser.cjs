const assert = require('node:assert/strict');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, manualEditor, openDraftFixture } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');
const { fields } = require('../services/form-schema-service/internal/schema/testdata/quiz-r34.json');

async function main() {
  const [owner] = accounts;
  const { entity, unit1 } = fixture;
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'R3.4 Browser Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Kuis' }],
      assignments: [{ email: owner.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await manualEditor(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (failure) => errors.push(failure.message));
    await page.goto(origin);
    await loginBrowser(page, owner);
    const id = await openDraftFixture(page, entity, unit1, 'Kuis browser sintetis', 'Awal sintetis');
    const saved = await page.evaluate(async ({ entity, unit1, id, fields }) => {
      const response = await fetch('/api/forms/entities/' + entity + '/drafts/' + id + '?unit=' + unit1, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Kuis browser sintetis', revision: 1, fields }),
      });
      return response.status;
    }, { entity, unit1, id, fields });
    assert.equal(saved, 200);
    await page.reload();
    await page.getByText('Revisi 2 · Tersimpan', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Kuis', exact: true }).press('Enter');
    const panel = page.getByRole('region', { name: 'Pengaturan kuis' });
    await panel.getByLabel('Buat sebagai kuis', { exact: true }).press('Space');
    const choice = panel.getByRole('group', { name: 'Pilihan', exact: true });
    await choice.getByLabel('Nilai pertanyaan ini').check();
    await choice.getByLabel('Metode penilaian').selectOption('AUTO');
    await choice.getByRole('radio', { name: 'Satu', exact: true }).press('Space');
    await choice.getByLabel('Poin pertanyaan').fill('2');
    await choice.getByText('Umpan balik', { exact: true }).click();
    await choice.getByLabel('Umpan balik jawaban benar').fill('Feedback privat sintetis R34');
    const essay = panel.getByRole('group', { name: 'Esai', exact: true });
    await essay.getByLabel('Nilai pertanyaan ini').check();
    await essay.getByLabel('Poin pertanyaan').fill('4');
    await essay.getByText('Rubrik penilaian', { exact: true }).click();
    await essay.getByRole('button', { name: 'Tambah kriteria' }).press('Enter');
    await essay.getByLabel('Nama kriteria').fill('Rubrik privat sintetis R34');
    await essay.getByLabel('Deskripsi kriteria').fill('Ketepatan uraian');
    await essay.getByLabel('Poin kriteria').fill('4');
    const text = panel.getByRole('group', { name: 'Teks', exact: true });
    await text.getByLabel('Nilai pertanyaan ini').check();
    await text.getByLabel('Metode penilaian').selectOption('AUTO');
    await text.getByLabel('Alternatif jawaban 1').fill('Kunci privat sintetis R34');
    await panel.getByLabel('Pelepasan nilai').selectOption('WHEN_GRADED');
    await panel.getByLabel('Umpan balik', { exact: true }).check();
    await panel.getByRole('button', { name: 'Simpan pengaturan kuis' }).press('Enter');
    await page.getByText('Revisi 3 · Tersimpan', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Revisi 3 · Tersimpan', { exact: true }).waitFor();
    assert.equal(await panel.getByLabel('Buat sebagai kuis').isChecked(), true);
    assert.equal(await text.getByLabel('Alternatif jawaban 1').inputValue(), 'Kunci privat sintetis R34');
    assert.equal(await choice.getByLabel('Poin pertanyaan').inputValue(), '2');

    const second = await context.newPage();
    second.on('pageerror', (failure) => errors.push(failure.message));
    await second.goto(page.url());
    await second.getByRole('region', { name: 'Pengaturan kuis' }).getByLabel('Buat sebagai kuis').waitFor();
    const otherPanel = second.getByRole('region', { name: 'Pengaturan kuis' });
    const otherChoice = otherPanel.getByRole('group', { name: 'Pilihan', exact: true });
    await otherChoice.getByLabel('Poin pertanyaan').fill('9');
    await choice.getByLabel('Poin pertanyaan').fill('3');
    await panel.getByRole('button', { name: 'Simpan pengaturan kuis' }).press('Enter');
    await page.getByText('Revisi 4 · Tersimpan', { exact: true }).waitFor();
    await otherPanel.getByRole('button', { name: 'Simpan pengaturan kuis' }).press('Enter');
    await otherPanel.getByRole('alert').filter({ hasText: 'Revisi berubah' }).waitFor();
    assert.equal(await otherChoice.getByLabel('Poin pertanyaan').inputValue(), '9', 'conflict preserves local key settings');
    second.on('dialog', (dialog) => dialog.accept());
    await otherPanel.getByRole('button', { name: 'Muat ulang pengaturan kuis' }).press('Enter');
    await second.getByText('Revisi 4 · Tersimpan', { exact: true }).waitFor();
    assert.equal(await otherChoice.getByLabel('Poin pertanyaan').inputValue(), '3');
    await second.close();

    await page.getByRole('button', { name: 'Pratinjau', exact: true }).press('Enter');
    const preview = page.getByRole('region', { name: 'Pratinjau formulir', exact: true });
    await preview.getByText('Kuis', { exact: true }).waitFor();
    const previewHTML = await preview.innerHTML();
    for (const marker of ['Feedback privat sintetis R34', 'Kunci privat sintetis R34', 'Rubrik privat sintetis R34']) {
      assert(!previewHTML.includes(marker), 'participant preview exposes a private marker');
    }
    await page.getByRole('button', { name: 'Tutup pratinjau' }).press('Enter');
    await panel.getByLabel('Buat sebagai kuis').uncheck();
    await panel.getByLabel('Mode nonkuis').selectOption('SURVEY');
    await panel.getByRole('button', { name: 'Simpan pengaturan kuis' }).press('Enter');
    await page.getByText('Revisi 5 · Tersimpan', { exact: true }).waitFor();
    await panel.getByLabel('Buat sebagai kuis').check();
    assert.equal(await choice.getByLabel('Poin pertanyaan').inputValue(), '3', 'keys retained when quiz is disabled');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), true);
    assert.deepEqual(errors, []);
    console.log('PASS R3.4 browser 390×844: toggle, kunci, poin, rubrik, feedback, release, reload, 409 dan preview privat.');
  } finally {
    await browser?.close();
    query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id='" + entity +
      "'; DELETE FROM iam.accounts WHERE email='" + owner.email +
      "'; DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id='" + entity + "'; COMMIT;");
  }
}
main().catch((failure) => { console.error(failure.message); process.exitCode = 1; });

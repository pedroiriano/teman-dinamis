const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { loginBrowser, openDraftFixture } = require('./lib/browser-fixture.cjs');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, collaborator] = accounts;
  const { entity, unit1 } = fixture;
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, collaborator].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R1.3 Browser Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Akses Sintetis' }],
      assignments: [owner, collaborator].map(({ email }) => ({ email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' })),
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await loginBrowser(page, owner);
    await openDraftFixture(page, entity, unit1, 'Draf akses sintetis', 'Catatan sintetis');
    await page.getByRole('tab', { name: 'Pengaturan', exact: true }).press('Enter');

    await page.locator('summary').filter({ hasText: /^Kelola akses$/ }).press('Enter');
    const panel = page.getByRole('region', { name: 'Kelola akses', exact: true });
    const search = panel.getByRole('searchbox', { name: 'Cari akun melalui email' });
    const pick = panel.getByRole('button', { name: 'Pilih ' + collaborator.email, exact: true });
    const edit = panel.getByRole('button', { name: new RegExp('^Kelola ' + collaborator.email) });
    const role = panel.getByRole('combobox', { name: 'Akses kolaborasi' });
    const grade = panel.getByRole('checkbox', { name: 'Penilai', exact: true });
    const save = panel.getByRole('button', { name: 'Simpan akses', exact: true });
    await panel.getByText('Belum ada akses yang diberikan.').waitFor();
    await search.fill(collaborator.email);
    const [searchRequest] = await Promise.all([
      page.waitForRequest((request) => new URL(request.url()).pathname.endsWith('/access/candidates')),
      search.press('Enter'),
    ]);
    assert.equal(searchRequest.method(), 'POST');
    assert(!new URL(searchRequest.url()).searchParams.has('q'), 'email pencarian tidak masuk URL');
    assert.equal(searchRequest.postDataJSON().q, collaborator.email);
    await pick.press('Enter');
    await role.waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('.access-panel select'));
    await role.press('ArrowDown');
    assert.equal(await role.inputValue(), 'VIEW');
    await save.press('Enter');
    await panel.getByRole('status').filter({ hasText: 'Akses disimpan.' }).waitFor();
    await edit.filter({ hasText: 'Lihat' }).press('Enter');
    await role.press('ArrowDown');
    assert.equal(await role.inputValue(), 'EDIT');
    await grade.press('Space');
    assert(await grade.isChecked());
    await save.press('Enter');
    await edit.filter({ hasText: 'Edit · Penilai' }).waitFor();
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'viewport tidak overflow');
    await panel.screenshot({ path: resolve('.local/r13-access-mobile.png') });

    await edit.press('Enter');
    await role.press('Home');
    await save.press('Enter');
    await edit.filter({ hasText: 'Tanpa kolaborasi · Penilai' }).press('Enter');
    await grade.press('Space');
    await save.press('Enter');
    await panel.getByRole('status').filter({ hasText: 'Akses dicabut.' }).waitFor();
    await panel.getByText('Belum ada akses yang diberikan.').waitFor();
    await pick.press('Enter');
    assert.equal(await role.inputValue(), 'NONE', 'akun yang dicabut dapat dipilih kembali');
    assert.equal(errors.length, 0, 'tidak ada galat JavaScript');
    console.log('PASS browser R1.3 390×844: pencarian, fokus, pemberian Lihat, perubahan Edit/Penilai, pencabutan independen dengan keyboard.');
  } finally {
    if (browser) await browser.close();
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email IN ('${owner.email}','${collaborator.email}');
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

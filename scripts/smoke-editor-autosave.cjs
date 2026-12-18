const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, origin, query } = require('./smoke-drafts.cjs');

async function run() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  const scope = '?unit=' + unit1;
  const drafts = `/api/forms/entities/${entity}/drafts`;
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'Autosave sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit uji autosave' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    const login = await loginFixture(actor);
    assertStatus(login, 200, 'login fixture');
    const fullCookie = login.headers.get('set-cookie');
    const cookie = fullCookie.split(';')[0];
    const created = await api(drafts + scope, cookie, 'POST', { title: 'Uji autosave', field: { type: 'text_short', label: 'Pertanyaan awal' } });
    assertStatus(created, 201, 'buat draf fixture');
    const draftURL = drafts + '/' + created.data.id + scope;
    const { chromium } = require(process.env.TD_PLAYWRIGHT || resolve('.local/tools/r8-browser/node_modules/playwright-core'));
    browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(12000);
    const bootstrap = origin + '/__autosave_test';
    await page.route(bootstrap, (route) => route.fulfill({ headers: { 'Set-Cookie': fullCookie }, body: '' }), { times: 1 });
    await page.goto(bootstrap);
    await page.goto(origin + '/#' + new URLSearchParams({ entity, unit: unit1, page: 'collection', draft: created.data.id }));
    const input = page.getByLabel('Label pertanyaan', { exact: true });
    const revision = (number) => page.locator('.editor-rev-chip', { hasText: new RegExp(`^Rev ${number}$`) });
    const saved = page.locator('.editor-save-status.is-saved');
    await input.waitFor();
    const navigationCount = await page.evaluate(() => performance.getEntriesByType('navigation').length);

    await input.fill('Apa itu');
    await input.press('End');
    await input.press('Space');
    await revision(2).waitFor();
    await saved.waitFor();
    assert.equal((await api(draftURL, cookie)).data.fields[0].label, 'Apa itu', 'server menormalkan spasi akhir');
    assert.deepEqual(await input.evaluate((element) => [element.value, element.selectionStart, element === document.activeElement]),
      ['Apa itu ', 8, true], 'simpan otomatis harus mempertahankan spasi, kursor, dan fokus');
    await page.keyboard.type('framework?');
    await revision(3).waitFor();
    await saved.waitFor();
    assert.equal((await api(draftURL, cookie)).data.fields[0].label, 'Apa itu framework?');

    let first = true;
    let release;
    const block = new Promise((resolve) => { release = resolve; });
    await page.route(origin + draftURL, async (route) => {
      if (route.request().method() === 'PUT' && first) {
        first = false;
        await block;
      }
      await route.continue();
    });
    const submitted = page.waitForRequest((request) => request.method() === 'PUT' && request.url() === origin + draftURL);
    await input.fill('Teks saat disimpan');
    try {
      await submitted;
      await input.evaluate((element) => element.setSelectionRange(5, 5));
      await page.keyboard.type('baru ');
    } finally { release(); }
    await revision(5).waitFor();
    await saved.waitFor();
    assert.deepEqual(await input.evaluate((element) => [element.value, element.selectionStart, element === document.activeElement]),
      ['Teks baru saat disimpan', 10, true]);
    assert.equal((await api(draftURL, cookie)).data.fields[0].label, 'Teks baru saat disimpan');
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation').length), navigationCount);
    console.log('PASS spasi, kursor, fokus, antrean revisi, dan edit ketika simpan sedang berjalan');

    await page.reload();
    await input.waitFor();
    assert.equal(await input.inputValue(), 'Teks baru saat disimpan');
    const latest = (await api(draftURL, cookie)).data;
    assertStatus(await api(draftURL, cookie, 'PUT', {
      revision: latest.revision, title: 'Perubahan editor kedua', fields: latest.fields, metadata: latest.metadata,
    }), 200, 'simpan editor kedua');
    await input.fill('Perubahan lokal yang perlu ditinjau');
    await page.locator('.editor-save-state').filter({ hasText: 'Konflik' }).waitFor();
    assert.equal(await input.inputValue(), 'Perubahan lokal yang perlu ditinjau');
    assert.equal((await api(draftURL, cookie)).data.title, 'Perubahan editor kedua');
    console.log('PASS muat ulang, konflik CAS, dan perubahan lokal tetap tersedia');
  } finally {
    if (browser) await browser.close();
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.assignments WHERE entity_id='${entity}';
      DELETE FROM iam.role_definitions WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${actor.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}'; COMMIT;`);
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });

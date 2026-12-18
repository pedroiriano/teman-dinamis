const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');
const { loginBrowser } = require('./lib/browser-fixture.cjs');

async function contained(locator, page) {
  await locator.waitFor();
  await locator.evaluate((node) => node.getBoundingClientRect());
  const rect = await locator.boundingBox();
  const { width, height } = page.viewportSize();
  assert(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width + 1 && rect.y + rect.height <= height + 1,
    `panel keluar viewport ${JSON.stringify(rect)} pada ${width}×${height}`);
  return rect;
}

async function main() {
  const [actor] = accounts;
  const { entity, unit1 } = fixture;
  const scope = new URLSearchParams({ entity, unit: unit1 });
  const artifacts = '.local/evidence/popup-toolbar'; mkdirSync(artifacts, { recursive: true });
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) }],
      entities: [{ id: entity, name: 'Uji Popup Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Uji' }],
      assignments: [{ email: actor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' }],
    }));
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await loginBrowser(page, actor);
    const fields = Array.from({ length: 6 }, (_, index) => ({ id: randomUUID(), type: 'text_short', label: `Pertanyaan sintetis ${index + 1}` }));
    fields.splice(3, 0, { id: randomUUID(), type: 'select_combo', label: 'Kategori uji', options: Array.from({ length: 8 }, (_, index) => ({id: randomUUID(), label: `Pilihan ${index + 1}`})) });
    const draft = await page.evaluate(async ({ entity, unit1, fields }) => {
      const res = await fetch('/api/forms/entities/' + entity + '/drafts?' + new URLSearchParams({unit: unit1}), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Formulir Uji Toolbar', fields }),
      });
      if (res.status !== 201) throw Error('fixture form ' + res.status);
      return res.json();
    }, { entity, unit1, fields });
    scope.set('draft', draft.id); scope.set('page', 'collection');
    await page.goto(origin + '/?qa=editor#' + scope);
    if (process.argv.includes('--rail-only')) {
      const tools = page.getByRole('group', { name: 'Toolbar penyusun', exact: true });
      await tools.waitFor();
      const sizes = [
        { width: 1280, height: 540, columns: 2, rows: 4 },
        { width: 390, height: 844, columns: 7, rows: 1 },
        { width: 320, height: 700, columns: 4, rows: 2 },
      ];
      for (const { width, height, columns, rows } of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 550));
        const navbarBottom = await page.locator('.editor-navbar').evaluate((node) => node.getBoundingClientRect().bottom);
        const buttons = await tools.getByRole('button').evaluateAll((nodes) => nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return { x: rect.left, y: rect.top, right: rect.right, bottom: rect.bottom, reachable: hit?.closest('button') === node };
        }));
        const label = `${width}×${height}`;
        assert.equal(buttons.length, 7);
        assert.equal(new Set(buttons.map(({ x }) => Math.round(x))).size, columns, label);
        assert.equal(new Set(buttons.map(({ y }) => Math.round(y))).size, rows, label);
        assert(buttons.every(({ x, y, right, bottom, reachable }) => x >= 0 && y >= navbarBottom && right <= width && bottom <= height && reachable),
          `ikon tertutup atau di luar layar pada ${label}: ${JSON.stringify({ navbarBottom, buttons })}`);
      }
      assert.deepEqual(errors, []);
      console.log('PASS 7 ikon dapat dijangkau setelah gulir pada 1280×540, 390×844, dan 320×700.');
      return;
    }
    const more = page.locator('.editor-more > summary');
    const panel = page.locator('.editor-more-actions');
    if (process.argv.includes('--baseline')) {
      await more.click(); await panel.waitFor();
      const box = await panel.boundingBox();
      assert(box.x + box.width > page.viewportSize().width, 'baseline harus mereproduksi panel ke luar sisi kanan');
      console.log('TERBUKTI baseline: Opsi lain terpotong di sisi kanan viewport.');
      return;
    }
    const toolbar = page.getByRole('group', { name: 'Tindakan penyusun', exact: true });
    await toolbar.waitFor().catch(async (error) => {
      const state = await page.evaluate(() => ({ editor: !!document.querySelector('.editor-navbar'), app: !!document.querySelector('.app-shell'), errors: [...document.querySelectorAll('.error[role=alert]')].map((node) => node.textContent) }));
      throw Error(error.message + ' | ' + JSON.stringify({ state, errors }));
    });
    const tabs = page.getByRole('tablist', { name: 'Bagian penyusun' });
    const icons = toolbar.locator('.editor-action-icons');
    const questions = tabs.getByRole('tab', { name: 'Pertanyaan' });
    const responses = tabs.getByRole('tab', { name: 'Respons' });
    const settings = tabs.getByRole('tab', { name: 'Pengaturan' });
    for (const size of [{ width: 1280, height: 720 }, { width: 400, height: 504 }, { width: 320, height: 700 }]) {
      await page.setViewportSize(size);
      const coordinates = await toolbar.locator('.editor-action-icons .toolbar-hint, .editor-primary-actions > button').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
      assert.equal(coordinates.length, 10);
      assert(Math.max(...coordinates) - Math.min(...coordinates) <= 1, 'toolbar harus satu baris');
      const labels = await icons.locator('.toolbar-hint > button, .editor-more > summary').allTextContents();
      assert(labels.every((label) => !label.trim()), 'pemicu aksi sekunder ikon saja');
      assert.equal(await icons.evaluate((node) => getComputedStyle(node).scrollbarWidth), 'none', 'garis gulir ikon tersembunyi');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'dokumen tidak meluber');
      const saved = toolbar.getByRole('button', { name: 'Simpan', exact: true });
      const publish = toolbar.getByRole('button', { name: 'Terbitkan', exact: true });
      await contained(saved, page); await contained(publish, page);
      const tabBox = await contained(tabs, page);
      const actionBox = await contained(toolbar, page);
      const tabPositions = [];
      for (const tab of [questions, responses, settings]) tabPositions.push(await contained(tab, page));
      assert(tabPositions.every((tab) => Math.abs(tab.y - tabPositions[0].y) <= 1), 'tab selalu sejajar dalam satu baris');
      if (size.width === 1280) {
        assert(tabBox.x + tabBox.width <= actionBox.x + 1 && Math.abs(tabBox.y + tabBox.height / 2 - actionBox.y - actionBox.height / 2) <= 1,
          'tab sejajar di kiri aksi pada desktop');
      } else {
        assert(actionBox.y + actionBox.height <= tabBox.y, 'tab di bawah aksi pada layar sempit');
        await publish.press('Tab');
        assert(await questions.evaluate((node) => node === document.activeElement), 'fokus berpindah dari aksi ke tab di bawahnya');
      }
      await questions.press('ArrowRight');
      assert.equal(await responses.getAttribute('aria-selected'), 'true');
      await responses.press('End');
      assert.equal(await settings.getAttribute('aria-selected'), 'true');
      assert(await settings.evaluate((node) => node === document.activeElement), 'fokus mengikuti tab pengaturan');
      await settings.press('Home');
      assert.equal(await questions.getAttribute('aria-selected'), 'true');
      const theme = toolbar.getByRole('button', { name: 'Tema', exact: true }); await theme.hover();
      const tooltip = toolbar.locator('.toolbar-tooltip').filter({ hasText: 'Tema' }); await contained(tooltip, page); assert.equal(await tooltip.innerText(), 'Tema');
      await more.press('Enter');
      if (size.width < 1280) assert(await icons.evaluate((node) => node.scrollLeft > 0), 'fokus tetap menggulir deretan ikon');
      await contained(panel, page);
      assert(await panel.evaluate((node) => node.matches(':popover-open')), 'menu memakai top layer');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Riwayat revisi');
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
      assert(await more.evaluate((node) => node === document.activeElement));
      await page.screenshot({ path: `${artifacts}/toolbar-${size.width}.png` });
    }
    console.log('PASS desktop dan ponsel: posisi tab, navigasi keyboard, ikon/tooltip, Simpan, Terbitkan, dan Opsi lain.');

    await page.setViewportSize({ width: 1280, height: 720 });
    const card = page.locator('#question-' + fields[5].id);
    const questionMenu = card.locator('.question-action-menu > summary');
    await questionMenu.scrollIntoViewIfNeeded();
    await questionMenu.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().bottom - (innerHeight - 18)));
    const trigger = await questionMenu.boundingBox();
    await questionMenu.click();
    const questionPanel = card.locator('.question-menu-items');
    const up = await contained(questionPanel, page);
    assert(up.y + up.height <= trigger.y + 1, 'menu dekat bawah harus membuka ke atas');
    await page.mouse.wheel(0, 95);
    await contained(questionPanel, page);
    await page.keyboard.press('Escape');
    const account = page.locator('.account-menu > summary'); await account.click();
    await contained(page.locator('.account-menu-content'), page);
    await page.keyboard.press('Escape');

    await toolbar.getByRole('button', { name: 'Pratinjau', exact: true }).click();
    const combo = page.getByRole('button', { name: 'Kategori uji', exact: true });
    await combo.scrollIntoViewIfNeeded(); await combo.click();
    const comboPanel = page.locator('.search-select-popover');
    await contained(comboPanel, page);
    await page.getByRole('combobox', { name: 'Cari pilihan Kategori uji' }).press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.match(await combo.innerText(), /Pilihan 1/);
    await comboPanel.waitFor({ state: 'hidden' });

    scope.delete('draft'); scope.delete('tab');
    await page.goto(origin + '/?qa=collection#' + scope);
    await page.getByRole('button', { name: 'Tabel', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    const tableMenu = page.getByLabel('Tindakan Formulir Uji Toolbar', { exact: true });
    await tableMenu.scrollIntoViewIfNeeded(); await tableMenu.click();
    const tablePanel = page.locator('.form-menu-controls'); await contained(tablePanel, page);
    assert(await tablePanel.getByRole('button', { name: 'Hapus permanen', exact: true }).isVisible());
    await page.keyboard.press('Escape');
    await tablePanel.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('PASS panel tepi: menu pertanyaan membuka ke atas, akun, pilihan isian dari keyboard, serta menu tabel ponsel.');
  } finally {
    if (browser) await browser.close();
    query("BEGIN; DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email='" + actor.email + "'); DELETE FROM form_schema.drafts WHERE entity_id='" + entity + "'; DELETE FROM iam.accounts WHERE email='" + actor.email + "'; DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id='" + entity + "'; COMMIT;");
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });

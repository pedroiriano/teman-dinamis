const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query, origin } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, otherOwner] = accounts;
  const { entity, other, unit1, unit2 } = fixture;
  const unit = (value) => '?unit=' + value;
  const base = (tenant) => '/api/forms/entities/' + tenant + '/drafts';
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const suffix = randomBytes(4).toString('hex');
  const oldName = 'survei-layanan-' + suffix, newName = 'layanan-depok-' + suffix;
  const linkPath = (form) => base(form.entity) + '/' + form.id + '/short-link';
  const link = (form, method = 'GET', body, actor = form.actor, override = form.unit) => api(linkPath(form) + unit(override), actor.cookie, method, body);
  const resolve = (name, extra = '') => fetch(origin + '/s/' + name + extra, { redirect: 'manual' });
  const field = { id: randomUUID(), type: 'text_short', label: 'Nama uji' };

  async function draft(title, tenant = entity, scope = unit1, actor = owner) {
    const result = await api(base(tenant) + unit(scope), actor.cookie, 'POST', { title, fields: [field] });
    assertStatus(result, 201, 'buat fixture');
    return { ...result.data, entity: tenant, unit: scope, actor };
  }
  async function publish(form, operation, status) {
    const workflow = base(form.entity) + '/' + form.id + '/workflow';
    const get = () => api(workflow + unit(form.unit), form.actor.cookie);
    const current = (await get()).data.workflow;
    const action = await api(workflow + '/' + operation + unit(form.unit), form.actor.cookie, 'POST', {
      revision: current.revision, draft_revision: form.revision, request_id: randomUUID(),
    });
    assertStatus(action, 200, `${operation} fixture`);
    if (!status) return;
    for (let n = 0; n < 45; n++) {
      const latest = (await get()).data.workflow;
      if (!latest.pending && latest.effective_status === status) return;
      await sleep(400);
    }
    throw Error('ACK aktivasi belum efektif');
  }
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, otherOwner].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [entity, other].map((id) => ({ id, name: 'Uji Tautan Sintetis', category: 'GOVERNMENT' })),
      units: [{ id: unit1, entityId: entity, name: 'Lingkup utama' }, { id: unit2, entityId: entity, name: 'Lingkup lain' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }, { email: otherOwner.email, entityId: other, role: 'ROLE_FORM_CREATOR' },
        { email: otherOwner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }],
    }));
    for (const actor of [owner, otherOwner]) {
      const login = await loginFixture(actor); assertStatus(login, 200, 'MFA fixture'); actor.cookie = login.headers.get('set-cookie').split(';')[0];
    }
    const main = await draft('Survei Layanan Tautan');
    const state = await link(main); assertStatus(state, 200, 'baca status draf'); assert.equal(state.data.can_edit, false);
    const unavailable = await link(main, 'PUT', { slug: oldName, revision: 0 });
    assertStatus(unavailable, 409, 'draf belum terbit'); assert.equal(unavailable.data.code, 'LINK_NOT_PUBLIC');
    await publish(main, 'publish', 'PUBLISHED');
    assertStatus(await link(main, 'GET', undefined, otherOwner), 403, 'nonpemilik ditolak');
    assertStatus(await link(main, 'GET', undefined, owner, unit2), 403, 'lingkup unit wajib cocok');
    assertStatus(await api(linkPath(main) + unit(main.unit)), 401, 'endpoint pengelola butuh sesi');
    assertStatus(await link(main, 'PUT', { slug: '//contoh.invalid', revision: 0 }), 422, 'nama tidak valid');

    const second = await draft('Formulir lingkup lain', other, '', otherOwner);
    await publish(second, 'publish', 'PUBLISHED');
    const race = await Promise.all([link(main, 'PUT', { slug: oldName, revision: 0 }), link(second, 'PUT', { slug: oldName, revision: 0 })]);
    assert.deepEqual(race.map((item) => item.status).sort(), [200, 409], 'nama unik lintas entitas');
    const winner = race[0].status === 200 ? main : second;
    const loser = winner === main ? second : main;
    assert.equal(race.find((item) => item.status === 409).data.code, 'NAME_TAKEN');
    const redirect = await resolve(oldName, '?next=https%3A%2F%2Fcontoh.invalid&embed=1');
    assert.equal(redirect.status, 302); assert.equal(redirect.headers.get('location'), '/f/' + winner.id);
    assert.equal(redirect.headers.get('cache-control'), 'no-store'); assert.match(redirect.headers.get('x-robots-tag'), /noindex/);
    assert.equal(redirect.headers.get('set-cookie'), null);
    const head = await fetch(origin + '/s/' + oldName, { method: 'HEAD', redirect: 'manual' }); assert.equal(head.status, 302);

    const changed = await link(winner, 'PUT', { slug: newName, revision: 1 }); assertStatus(changed, 200, 'ganti nama'); assert.equal(changed.data.revision, 2);
    assert.equal((await resolve(oldName)).status, 404, 'nama lama berhenti');
    assert.equal((await resolve(newName)).headers.get('location'), '/f/' + winner.id);
    assert.equal((await link(loser, 'PUT', { slug: oldName, revision: 0 })).data.code, 'NAME_TAKEN', 'nama lama tidak berpindah pemilik');
    const stale = await link(winner, 'DELETE', { revision: 1 }); assertStatus(stale, 409, 'revisi basi'); assert.equal(stale.data.code, 'REVISION_CONFLICT');
    await publish(winner, 'close', 'CLOSED');
    assert.equal((await resolve(newName)).status, 404, 'form tertutup');
    assert.equal((await link(winner)).data.status, 'CLOSED');
    await publish(winner, 'reopen', 'PUBLISHED');
    assert.equal((await resolve(newName)).status, 302, 'tautan aktif kembali saat form dibuka');
    assertStatus(await link(winner, 'DELETE', { revision: 2 }), 200, 'nonaktifkan alias');
    assert.equal((await resolve(newName)).status, 404);
    assertStatus(await api('/api/respond/forms/' + winner.id), 200, 'tautan utama tetap dapat membuka formulir');
    assert.equal((await fetch(origin + '/api/respond/s/' + newName, { redirect: 'manual' })).status, 404);
    assert.equal((await resolve('%2F%2Fcontoh.invalid')).status, 404);
    console.log('PASS tautan API: pemilik dan scope, publikasi, validasi, nama unik, revisi, ubah/tutup/buka/nonaktifkan, HTTP 302 privat-cache dan tujuan internal.');

    if (!process.argv.includes('--api-only')) {
      const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
      const { loginBrowser } = require('./lib/browser-fixture.cjs');
      const browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        page.setDefaultTimeout(15000);
        const errors = []; page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(origin);
        await sleep(31000 - Date.now() % 30000);
        await loginBrowser(page, owner);
        const route = new URLSearchParams({ entity, unit: unit1, page: 'links' });
        await page.goto(origin + '/#' + route);
        await page.getByRole('heading', { name: 'Tautan Formulir', exact: true }).waitFor();
        await page.getByRole('searchbox', { name: 'Cari formulir' }).fill('Survei Layanan');
        await page.getByRole('button', { name: 'Kelola tautan Survei Layanan Tautan' }).press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Kelola tautan singkat' });
        await dialog.getByRole('button', { name: 'Gunakan judul' }).click();
        const slug = dialog.getByRole('textbox', { name: 'Nama tautan', exact: true });
        assert.equal(await slug.inputValue(), 'survei-layanan-tautan');
        const uiSlug = 'tautan-ui-' + suffix;
        await slug.fill(uiSlug);
        await dialog.getByRole('button', { name: 'Simpan tautan' }).click();
        assert.equal(await dialog.getByRole('textbox', { name: 'Tautan singkat tersimpan' }).inputValue(), origin + '/s/' + uiSlug);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
        const target = await browser.newPage(); await target.goto(origin + '/s/' + uiSlug);
        await target.getByRole('heading', { name: 'Survei Layanan Tautan', exact: true }).waitFor();
        await target.close();
        await page.keyboard.press('Escape');
        route.set('page','collection'); route.set('draft',main.id);
        await page.goto(origin + '/#' + route);
        await page.getByRole('button', { name: 'Bagikan', exact: true }).first().click();
        const share = page.getByRole('dialog', { name: 'Bagikan formulir' });
        await share.getByText('Kelola tautan singkat', { exact: true }).click();
        assert.equal(await share.getByRole('textbox', { name: 'Tautan singkat tersimpan' }).inputValue(), origin + '/s/' + uiSlug);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
      console.log('PASS browser ponsel: modul, pencarian, saran judul, penyimpanan, pembukaan anonim dan panel Bagikan.');
    }
  } finally {
    query("BEGIN; DELETE FROM submission.form_gates WHERE entity_id IN('" + entity + "','" + other + "'); DELETE FROM submission.short_link_names WHERE entity_id IN('" + entity + "','" + other + "'); DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email IN('" + owner.email + "','" + otherOwner.email + "')); DELETE FROM form_schema.drafts WHERE entity_id IN('" + entity + "','" + other + "'); DELETE FROM iam.accounts WHERE email IN('" + owner.email + "','" + otherOwner.email + "'); DELETE FROM iam.units WHERE entity_id='" + entity + "'; DELETE FROM iam.entities WHERE id IN('" + entity + "','" + other + "'); COMMIT;");
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });

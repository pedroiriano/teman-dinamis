const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { accounts, api, assertStatus, base32, compose, content, fixture, loginFixture, origin, query } = require('./smoke-drafts.cjs');

async function run() {
  const [admin, author, manager, dinasManager, leafManager] = accounts;
  const { entity, other, unit1: branch, unit2: sibling, foreignUnit } = fixture;
  const child = randomUUID();
  const team = randomUUID();
  const dinas = randomUUID();
  const users = [admin, author, manager, dinasManager, leafManager];
  const newUsers = [];
  const filters = (unit, params = {}) => '?' + new URLSearchParams({ unit, ...params });
  const catalog = (scope, unit, params) => `/api/forms/entities/${scope}/organization-forms${filters(unit, params)}`;
  const preview = (scope, unit, id) => `/api/forms/entities/${scope}/organization-forms/${id}${filters(unit)}`;
  const root = (scope) => `/api/forms/entities/${scope}`;
  const summary = (scope, unit) => `/api/analytics/entities/${scope}/summary${filters(unit)}`;
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: users.map((actor) => ({ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) })),
      entities: [{ id: entity, name: 'Katalog uji sintetis', category: 'GOVERNMENT' }, { id: other, name: 'Entitas pembanding', category: 'GOVERNMENT' }],
      units: [
        { id: dinas, entityId: entity, name: 'Dinas uji' },
        { id: branch, entityId: entity, name: 'Bidang uji A' }, { id: child, entityId: entity, name: 'Seksi uji A1' },
        { id: team, entityId: entity, name: 'Tim uji A1a' }, { id: sibling, entityId: entity, name: 'Bidang uji B' },
        { id: foreignUnit, entityId: other, name: 'Unit pembanding' },
      ],
      assignments: [
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
        { email: author.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: author.email, entityId: other, role: 'ROLE_FORM_CREATOR' },
        { email: manager.email, entityId: entity, unitId: branch, role: 'ROLE_UNIT_MANAGER' },
        { email: dinasManager.email, entityId: entity, unitId: dinas, role: 'ROLE_UNIT_MANAGER' },
        { email: leafManager.email, entityId: entity, unitId: team, role: 'ROLE_UNIT_MANAGER' },
      ],
    }));
    query(`UPDATE iam.units SET parent_unit_id='${dinas}' WHERE id IN ('${branch}','${sibling}');
      UPDATE iam.units SET parent_unit_id='${branch}' WHERE id='${child}'; UPDATE iam.units SET parent_unit_id='${child}' WHERE id='${team}';`);
    for (const actor of users) {
      const login = await loginFixture(actor);
      assertStatus(login, 200, 'login fixture');
      actor.fullCookie = login.headers.get('set-cookie');
      actor.cookie = actor.fullCookie.split(';')[0];
    }

    async function create(scope, unit, title, fields, actor = author) {
      const body = fields ? { title, fields } : content(title);
      const reply = await api(root(scope) + '/drafts' + filters(unit), actor.cookie, 'POST', body);
      assertStatus(reply, 201, 'buat draf sintetis');
      return reply.data.id;
    }
    const foreign = await create(other, foreignUnit, 'Formulir entitas pembanding');
    const outside = await create(entity, sibling, 'Formulir cabang sejajar');
    const ownEntity = await create(entity, '', 'Formulir tingkat entitas');
    const agencyForm = await create(entity, dinas, 'Formulir langsung Dinas');
    const target = await create(entity, team, 'Formulir Tim A1a', [{
      id: randomUUID(), type: 'radio_group', label: 'Pertanyaan unit sintetis', required: true,
      description: 'Petunjuk sintetis', options: [{ id: randomUUID(), label: 'Pilihan sintetis' }],
    }]);
    const additional = [];
    for (let i = 1; i <= 20; i++) additional.push(await create(entity, child, `Formulir Seksi ${i}`));

    const page1 = await api(catalog(entity, branch), admin.cookie);
    assertStatus(page1, 200, 'Super Admin melihat formulir cabang');
    assert.equal(page1.data.items.length, 20);
    assert(page1.data.next_cursor);
    const page2 = await api(catalog(entity, branch, { after: page1.data.next_cursor }), admin.cookie);
    assertStatus(page2, 200, 'paginasi lanjutan');
    const all = [...page1.data.items, ...page2.data.items];
    assert.deepEqual(new Set(all.map((item) => item.id)), new Set([target, ...additional]));
    assert.deepEqual(Object.keys(all[0]).sort(), ['id', 'status', 'title', 'unit_id', 'updated_at']);
    assert.equal(page1.headers.get('cache-control'), 'no-store');
    assertStatus(await api(catalog(entity, sibling, { after: page1.data.next_cursor }), admin.cookie), 400, 'kursor tidak berlaku di cabang lain');
    const entityPage = await api(catalog(entity, '', { q: 'tingkat entitas' }), admin.cookie);
    assertStatus(entityPage, 200, 'lingkup entitas');
    assert.deepEqual(entityPage.data.items.map((item) => item.id), [ownEntity]);
    assert.deepEqual((await api(catalog(entity, '', { q: 'cabang sejajar' }), admin.cookie)).data.items.map((item) => item.id), [outside]);
    assert.equal((await api(catalog(entity, '', { status: 'CLOSED' }), admin.cookie)).data.items.length, 0);
    assertStatus(await api(catalog(other, foreignUnit), admin.cookie), 403, 'admin lintas entitas ditolak');
    assertStatus(await api(catalog(entity, sibling), manager.cookie), 403, 'manajer lintas cabang ditolak');
    assertStatus(await api(catalog(entity, ''), manager.cookie), 403, 'manajer tidak naik ke tingkat entitas');
    assertStatus(await api(catalog(entity, branch), author.cookie), 403, 'pembuat tanpa izin pengawasan ditolak');
    assertStatus(await api(catalog(entity, branch)), 401, 'anonim ditolak');
    const managed = await api(catalog(entity, branch, { q: 'Tim A1a' }), manager.cookie);
    assertStatus(managed, 200, 'manajer melihat formulir pada turunan bertingkat');
    assert.deepEqual(managed.data.items.map((item) => item.id), [target]);
    assert(!all.some((item) => item.id === foreign));

    const rbac = `/api/iam/entities/${entity}/rbac/users`;
    const newAccount = { email: 'member-' + randomUUID() + '@example.invalid', password: randomBytes(24).toString('hex'), full_name: 'Anggota sintetis' };
    newUsers.push(newAccount);
    const orgAccess = { ...newAccount, access: { mode: 'ORGANIZATION', unit_id: team } };
    assertStatus(await api(rbac, manager.cookie, 'POST', { ...orgAccess, access: { mode: 'ORGANIZATION', unit_id: sibling } }), 403, 'manajer tidak membuat akun lintas cabang');
    assertStatus(await api(rbac, manager.cookie, 'POST', { ...newAccount, access: { mode: 'ORGANIZATION' } }), 403, 'manajer tidak membuat akun tingkat entitas');
    assertStatus(await api(rbac, admin.cookie, 'POST', { ...newAccount, access: { mode: 'SYSTEM', role: 'ROLE_SUPER_ADMIN' } }), 403, 'Super Admin satu entitas tidak memberi hak global');
    assertStatus(await api(rbac, admin.cookie, 'POST', { ...orgAccess, access: { ...orgAccess.access, role: 'ROLE_SUPER_ADMIN' } }), 400, 'mode organisasi menolak peran buatan klien');
    const account = await api(rbac, manager.cookie, 'POST', orgAccess);
    assertStatus(account, 201, 'buat akun organisasi');
    assert.equal(account.data.user.system_access, false);
    assert.deepEqual(account.data.user.assignments.map(({ role, unit_id }) => [role, unit_id]), [['ROLE_MEMBER', team]]);

    const metrics = [[entity, dinas, agencyForm, 3], [entity, team, target, 7], [entity, child, additional[0], 11],
      [entity, sibling, outside, 17], [entity, null, ownEntity, 23], [other, foreignUnit, foreign, 41]];
    query(`INSERT INTO analytics.form_daily_aggregates(entity_id,unit_id,unit_scope_key,form_id,day,total_responses)
      VALUES ${metrics.map(([e, u, f, n]) => `('${e}',${u ? `'${u}'` : 'NULL'},'${u || ''}','${f}',current_date,${n})`).join(',')}`);
    for (const [actor, unit, expected] of [
      [dinasManager, dinas, metrics.slice(0, 4)], [manager, branch, metrics.slice(1, 3)], [leafManager, team, [metrics[1]]],
    ]) {
      const result = await api(summary(entity, unit), actor.cookie);
      assertStatus(result, 200, 'analitik cabang berizin');
      const total = expected.reduce((sum, row) => sum + row[3], 0);
      assert.equal(result.data.total_responses, total);
      assert.equal(result.data.daily_trend[0].responses, total);
      assert.deepEqual(new Set(result.data.per_form.map((row) => row.form_id)), new Set(expected.map((row) => row[2])));
      assert.deepEqual(new Map(result.data.unit_breakdown.map((row) => [row.unit_id, row.responses])), new Map(expected.map((row) => [row[1], row[3]])));
    }
    assert.equal((await api(summary(entity, ''), admin.cookie)).data.total_responses, 61);
    assertStatus(await api(summary(entity, branch), author.cookie), 403, 'pembuat tidak membaca agregat organisasi');
    assertStatus(await api(summary(other, foreignUnit), dinasManager.cookie), 403, 'Dinas tidak membaca entitas lain');
    for (const [actor, unit] of [[manager, dinas], [manager, sibling], [leafManager, branch], [leafManager, child], [leafManager, sibling], [leafManager, '']]) {
      assertStatus(await api(summary(entity, unit), actor.cookie), 403, 'analitik sejajar atau di atas ditolak');
      assertStatus(await api(catalog(entity, unit), actor.cookie), 403, 'formulir sejajar atau di atas ditolak');
    }
    console.log('PASS akun organisasi Anggota, anti-eskalasi, dan analitik Dinas 38 / Bidang 18 / Tim 7');

    const privatePath = root(entity) + '/drafts/' + target;
    const expectedPreview = { id: target, title: 'Formulir Tim A1a', questions: [{
      label: 'Pertanyaan unit sintetis', description: 'Petunjuk sintetis', type: 'radio_group',
      required: true, options: ['Pilihan sintetis'],
    }] };
    for (const [actor, unit] of [[admin, ''], [admin, branch], [dinasManager, dinas], [manager, branch], [leafManager, team]]) {
      const detail = await api(preview(entity, unit, target), actor.cookie);
      assertStatus(detail, 200, 'pratinjau berizin');
      assert.deepEqual(detail.data, expectedPreview);
      assert.match(detail.headers.get('cache-control'), /no-store/);
    }
    for (const id of [outside, ownEntity, agencyForm, foreign]) {
      assertStatus(await api(preview(entity, branch, id), manager.cookie), 404, 'objek di luar cabang tidak terbaca');
    }
    assertStatus(await api(preview(other, foreignUnit, foreign), admin.cookie), 403, 'pratinjau lintas entitas');
    assertStatus(await api(preview(entity, branch, target), author.cookie), 403, 'pembuat tanpa izin pengawasan');
    assertStatus(await api(preview(entity, branch, target)), 401, 'pratinjau anonim ditolak');
    assertStatus(await api(preview(entity, branch, target), admin.cookie, 'PUT', {}), 405, 'pratinjau hanya baca');
    query(`BEGIN;
      INSERT INTO iam.role_definitions(entity_id,code,name,scope_type,permissions)
      VALUES ('${entity}','ROLE_LIST_ONLY_FIXTURE','Pengawas daftar sintetis','UNIT',ARRAY['form:oversight:list']);
      INSERT INTO iam.assignments(account_id,entity_id,unit_id,role)
      SELECT id,'${entity}','${team}','ROLE_LIST_ONLY_FIXTURE' FROM iam.accounts WHERE email='${author.email}';
      COMMIT;`);
    assertStatus(await api(catalog(entity, team), author.cookie), 200, 'izin daftar kustom aktif');
    assertStatus(await api(preview(entity, team, target), author.cookie), 403, 'izin daftar kustom tidak mewarisi pratinjau');
    assertStatus(await api(privatePath + filters(team), admin.cookie), 404, 'daftar pengawasan tidak membuka isi draf');
    assertStatus(await api(privatePath + '/responses/read' + filters(team), admin.cookie, 'POST', { response_id: randomUUID() }), 403, 'daftar pengawasan tidak membuka respons');
    const personal = await api(root(entity) + '/collection' + filters(team), admin.cookie, 'POST', {});
    assertStatus(personal, 200, 'koleksi personal admin');
    assert.equal(personal.data.items.length, 0);
    console.log('PASS pengawasan per cabang, paginasi, pencarian, isolasi, dan batas isi draf/respons');
    const childDraftTitle = 'Formulir Super Admin di Bidang';
    const childDraft = await create(entity, branch, childDraftTitle, undefined, admin);
    const agencyCatalog = await api(catalog(entity, dinas, { q: childDraftTitle }), admin.cookie);
    assertStatus(agencyCatalog, 200, 'pengawasan Dinas membaca draf dari Bidang');
    assert.deepEqual(agencyCatalog.data.items.map(({ id }) => id), [childDraft]);
    const ownAtAgency = await api(root(entity) + '/collection' + filters(dinas), admin.cookie, 'POST', {});
    assertStatus(ownAtAgency, 200, 'koleksi pribadi Dinas tetap terpisah');
    assert.equal(ownAtAgency.data.summary.visible, 0);
    const byDinas = await api(catalog(entity, '', { filter_unit: dinas }), admin.cookie);
    assertStatus(byDinas, 200, 'filter Dinas diterapkan sebelum paginasi');
    assert(byDinas.data.next_cursor);
    const byDinasNext = await api(catalog(entity, '', { filter_unit: dinas, after: byDinas.data.next_cursor }), admin.cookie);
    assertStatus(byDinasNext, 200, 'halaman berikutnya masih memakai filter Dinas');
    assert.deepEqual(new Set([...byDinas.data.items, ...byDinasNext.data.items].map(({ id }) => id)),
      new Set([agencyForm, outside, target, childDraft, ...additional]));
    assertStatus(await api(catalog(entity, '', { filter_unit: branch, after: byDinas.data.next_cursor }), admin.cookie), 400, 'kursor tidak dapat dipakai untuk filter lain');
    assertStatus(await api(catalog(entity, '', { filter_unit: 'invalid' }), admin.cookie), 400, 'format filter tidak sah');
    assert.deepEqual((await api(catalog(entity, '', { filter_unit: '__entity__' }), admin.cookie)).data.items.map(({ id }) => id), [ownEntity]);
    assert.deepEqual((await api(catalog(entity, branch, { filter_unit: sibling }), manager.cookie)).data.items, []);
    assert.deepEqual((await api(catalog(entity, '', { filter_unit: foreignUnit }), admin.cookie)).data.items, []);
    assert.deepEqual((await api(catalog(entity, team, { filter_unit: dinas }), author.cookie)).data.items.map(({ id }) => id), [target]);
    console.log('PASS filter cabang sebelum paginasi, kursor terikat dan filter tidak memperluas izin');

    const collectionSummary = (scope, unit, actor) => api(root(scope) + '/collection/branch-summary' + filters(unit), actor?.cookie);
    for (const unit of [dinas, branch]) {
      const personal = await collectionSummary(entity, unit, admin);
      assertStatus(personal, 200, 'ringkasan koleksi cabang');
      assert.deepEqual(personal.data, { visible: 1, owned: 1, shared: 0, published: 0, includes_descendants: true });
      assert.equal(personal.headers.get('cache-control'), 'no-store');
    }
    assertStatus(await collectionSummary(entity, dinas, manager), 403, 'ringkasan menolak akses ke induk');
    assertStatus(await collectionSummary(entity, sibling, manager), 403, 'ringkasan menolak cabang sejajar');
    assertStatus(await collectionSummary(other, foreignUnit, admin), 403, 'ringkasan menolak entitas lain');
    assertStatus(await collectionSummary(entity, dinas, author), 403, 'pembuat tanpa izin pengawasan memakai koleksi lingkup tepat');
    assertStatus(await collectionSummary(entity, dinas), 401, 'ringkasan menolak akses anonim');
    const adminId = query(`SELECT id FROM iam.accounts WHERE email='${admin.email}'`).trim();
    query(`INSERT INTO form_schema.draft_acl(draft_id,actor_id,access_role) VALUES ('${outside}','${adminId}','VIEW')`);
    assert.deepEqual((await collectionSummary(entity, dinas, admin)).data,
      { visible: 2, owned: 1, shared: 1, published: 0, includes_descendants: true });
    assert.equal((await collectionSummary(entity, branch, admin)).data.shared, 0);
    query(`DELETE FROM form_schema.draft_acl WHERE draft_id='${outside}' AND actor_id='${adminId}'`);
    assert.equal((await collectionSummary(entity, dinas, admin)).data.shared, 0);
    console.log('PASS ringkasan cabang menghitung pemilik dan ACL tanpa membuka formulir lain');

    const { chromium } = require(process.env.TD_PLAYWRIGHT || resolve('.local/tools/r8-browser/node_modules/playwright-core'));
    browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const bootstrap = origin + '/__organization_fixtures';
    await page.route(bootstrap, (route) => route.fulfill({ headers: { 'Set-Cookie': admin.fullCookie }, body: '' }), { times: 1 });
    await page.goto(bootstrap);
    await page.goto(origin + '/#' + new URLSearchParams({ entity, unit: dinas, page: 'home' }));
    const organizationSummary = page.getByRole('region', { name: 'Formulir terbaru organisasi' });
    await organizationSummary.getByText(childDraftTitle, { exact: true }).waitFor();
    await organizationSummary.getByText('Bidang uji A', { exact: true }).waitFor();
    const personalSummary = page.getByRole('region', { name: 'Koleksi saya' });
    await personalSummary.getByText('Dinas uji dan unit turunannya', { exact: true }).waitFor();
    await personalSummary.getByText('Milik saya', { exact: true }).locator('..').getByText('1', { exact: true }).waitFor();
    assert.equal(await page.getByText('Formulir pertama Anda?', { exact: true }).count(), 0);
    console.log('PASS Beranda Dinas menampilkan draf milik Super Admin dari Bidang');
    await page.goto(origin + '/?scope=branch#' + new URLSearchParams({ entity, unit: branch, page: 'home' }));
    await page.getByRole('heading', { name: 'Analitik organisasi' }).waitFor();
    await page.getByText('18 respons diterima', { exact: false }).waitFor();
    await page.getByText('Rincian respons per unit').press('Enter');
    await page.getByText('Tim uji A1a · 7 respons').waitFor();
    await page.goto(origin + '/?access=1#' + new URLSearchParams({ entity, unit: branch, page: 'rbac', rbacTab: 'users' }));
    await page.getByRole('button', { name: 'Tambah pengguna', exact: true }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Tambah Pengguna Baru' });
    await dialog.getByLabel('Entitas', { exact: true }).waitFor();
    assert.equal(await dialog.getByLabel('Entitas', { exact: true }).inputValue(), 'Katalog uji sintetis');
    await dialog.getByText('Anggota', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('radio', { name: 'Akses Sistem' }).count(), 0);
    await dialog.getByRole('button', { name: 'Batal' }).press('Enter');
    await page.goto(origin + '/?access=2#' + new URLSearchParams({ entity, unit: branch, page: 'home' }));
    await page.getByRole('button', { name: 'Formulir organisasi', exact: true }).press('Enter');
    await page.getByRole('heading', { name: 'Formulir organisasi', exact: true }).waitFor();
    const scope = page.getByRole('group', { name: 'Lingkup formulir organisasi' });
    const allScope = scope.getByRole('button', { name: 'Seluruh entitas', pressed: true });
    const branchScope = scope.getByRole('button', { name: 'Cabang unit aktif' });
    await scope.getByRole('button', { name: 'Cabang unit aktif', pressed: true }).waitFor();
    await scope.getByRole('button', { name: 'Seluruh entitas', pressed: false }).press('Space');
    await allScope.waitFor();
    const unitFilter = page.getByRole('combobox', { name: 'Unit dan turunannya', exact: true });
    await unitFilter.press('Enter');
    await page.getByRole('option', { name: /Dinas uji/ }).click();
    await page.getByRole('button', { name: 'Lihat formulir ' + childDraftTitle, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Reset filter', exact: true }).press('Enter');
    await page.getByRole('searchbox', { name: 'Cari judul formulir' }).fill('cabang sejajar');
    await page.getByRole('button', { name: 'Lihat formulir Formulir cabang sejajar', exact: true }).press('Enter');
    const formPreview = page.getByRole('dialog', { name: 'Pratinjau formulir organisasi' });
    await formPreview.getByRole('heading', { name: 'Formulir cabang sejajar', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    const branchRequest = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith('/organization-forms') && url.searchParams.get('unit') === branch
        && url.searchParams.get('q') === 'cabang sejajar';
    });
    await branchScope.press('Enter');
    assert.equal(await branchScope.getAttribute('aria-pressed'), 'true');
    const branchReply = await branchRequest;
    assert.equal(branchReply.status(), 200);
    assert.deepEqual((await branchReply.json()).items, []);
    await page.getByRole('searchbox', { name: 'Cari judul formulir' }).fill('Tim A1a');
    await page.getByRole('button', { name: 'Lihat formulir Formulir Tim A1a', exact: true }).press('Enter');
    await formPreview.getByText('Pertanyaan unit sintetis', { exact: true }).waitFor();
    await formPreview.getByText('Pilihan sintetis', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByText('Formulir cabang sejajar', { exact: true }).count(), 0);
    await scope.getByRole('button', { name: 'Seluruh entitas', pressed: false }).press('Space');
    await allScope.waitFor();
    await page.getByRole('searchbox', { name: 'Cari judul formulir' }).fill('cabang sejajar');
    await page.getByRole('button', { name: 'Lihat formulir Formulir cabang sejajar', exact: true }).waitFor();
    const reflow = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const overflow = [...document.querySelectorAll('body *')]
        .map((element) => ({ element, bounds: element.getBoundingClientRect() }))
        .filter(({ bounds }) => bounds.right > width + 2 && bounds.width && bounds.height)
        .slice(0, 12)
        .map(({ element, bounds }) => `${element.tagName}.${typeof element.className === 'string' ? element.className : ''}:${Math.round(bounds.right)}`);
      return { width, content: document.documentElement.scrollWidth, overflow };
    });
    assert.ok(reflow.content <= reflow.width + 1, JSON.stringify(reflow));
    console.log('PASS akses dari Beranda, pencarian dan reflow ponsel 390px');
  } finally {
    if (browser) await browser.close();
    const scopes = `entity_id IN ('${entity}','${other}')`;
    const emails = [...users, ...newUsers].map((actor) => `'${actor.email}'`).join(',');
    query(`BEGIN; DELETE FROM form_schema.drafts WHERE ${scopes};
      DELETE FROM analytics.form_daily_aggregates WHERE ${scopes}; DELETE FROM iam.rbac_audit_logs WHERE ${scopes};
      DELETE FROM iam.assignments WHERE ${scopes}; DELETE FROM iam.role_definitions WHERE ${scopes};
      DELETE FROM iam.accounts WHERE email IN (${emails}); UPDATE iam.units SET parent_unit_id=NULL WHERE ${scopes};
      DELETE FROM iam.units WHERE ${scopes}; DELETE FROM iam.entities WHERE id IN ('${entity}','${other}'); COMMIT;`);
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });

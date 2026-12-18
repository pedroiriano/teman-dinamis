const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, content, drafts, fixture, loginFixture, origin, query } =
  require('./smoke-drafts.cjs');

const [admin, analyst, editor, manager, respondent] = accounts;
const { entity, other, unit1, unit2, foreignUnit } = fixture;

function scopedSQL(actor, sql, scopeEntity = entity, scopeUnit = unit1) {
  // Mengevaluasi policy sebagai role aplikasi. manage_all merepresentasikan
  // konteks binary terdahulu yang mungkin masih dipakai saat rollback.
  return query(`BEGIN; SET LOCAL ROLE form_runtime;
    SELECT set_config('td.actor_id','${actor}',true),
           set_config('td.entity_id','${scopeEntity}',true),
           set_config('td.unit_id','${scopeUnit}',true),
           set_config('td.manage_all','true',true);
    ${sql}
    ROLLBACK;`).split(/\r?\n/).at(-1);
}

async function verifyBrowser(formPath, account) {
  const packagePath = process.env.TD_PLAYWRIGHT;
  if (!packagePath) return;
  const { chromium } = require(packagePath);
  const browser = await chromium.launch({
    ...(process.env.TD_BROWSER_EXECUTABLE && { executablePath: process.env.TD_BROWSER_EXECUTABLE }),
    headless: true,
  });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const [name, value] = account.cookie.split('=');
    await context.addCookies([{ name, value, domain: new URL(origin).hostname, path: '/', secure: true, httpOnly: true }]);
    const page = await context.newPage();
    await page.goto(formPath);
    await page.getByRole('heading', { name: 'Lihat draf' }).waitFor();
    assert(await page.getByRole('textbox', { name: 'Judul formulir' }).isDisabled());
    assert.equal(await page.getByRole('button', { name: 'Simpan', exact: true }).count(), 0);
    assert.equal(await page.getByText('Duplikasi draf tersimpan', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Publikasi' }).count(), 0);
    await page.getByRole('button', { name: 'Pratinjau', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Tutup pratinjau' }).waitFor();
    console.log('PASS pembaca ACL pada browser ponsel dan pratinjau keyboard.');
  } finally {
    await browser.close();
  }
}

async function main() {
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: accounts.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [
        { id: entity, name: 'R1.1 Instansi', category: 'GOVERNMENT' },
        { id: other, name: 'R1.1 Entitas lain', category: 'ORGANIZATION' },
      ],
      units: [
        { id: unit1, entityId: entity, name: 'R1.1 Unit 1' },
        { id: unit2, entityId: entity, name: 'R1.1 Unit 2' },
        { id: foreignUnit, entityId: other, name: 'R1.1 Unit luar' },
      ],
      assignments: [
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
        { email: admin.email, entityId: other, role: 'ROLE_ENTITY_OWNER' },
        { email: analyst.email, entityId: entity, unitId: unit1, role: 'ROLE_DATA_ANALYST' },
        { email: editor.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' },
        { email: manager.email, entityId: entity, unitId: unit2, role: 'ROLE_UNIT_MANAGER' },
        { email: respondent.email, entityId: entity, unitId: unit1, role: 'ROLE_RESPONDENT' },
      ],
    }));
    for (const account of accounts) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'sesi MFA sintetis');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
      account.id = query(`SELECT id FROM iam.accounts WHERE email='${account.email}'`);
    }
    const membership = `/api/iam/entities/${entity}/access?unit=${unit1}`;
    const granted = await api(membership + '&action=form:create', analyst.cookie);
    assertStatus(granted, 200, 'analis internal boleh membuat');
    assert(granted.data.permissions.includes('form:create'));
    assert(!granted.data.permissions.includes('form:publish:approve'));
    assertStatus(await api(membership + '&action=form:create', respondent.cookie), 403, 'responden tidak boleh membuat');
    assertStatus(await api(drafts(), respondent.cookie, 'POST', content()), 403, 'responden ditolak Form Schema');

    const created = await api(drafts(), analyst.cookie, 'POST', content('R1.1 formulir analis'));
    assertStatus(created, 201, 'pembuatan oleh analis internal');
    const form = created.data;
    const path = drafts(entity, unit1, form.id);
    const suffix = (route) => path.replace('?', route + '?');
    const update = { ...content('R1.1 sunting'), revision: 1, field: form.field };
    const publish = { draft_revision: 1, revision: 1, request_id: randomUUID() };
    assert.equal(form.created_by, analyst.id);
    assert.equal(form.access_role, 'OWNER');
    assert.deepEqual((await api(drafts(), admin.cookie)).data.items, []);
    assert.deepEqual((await api(drafts(), editor.cookie)).data.items, []);
    for (const actor of [admin, editor]) {
      for (const route of ['', '/revisions/1', '/versions', '/versions/1', '/workflow']) {
        assertStatus(await api(suffix(route), actor.cookie), 404, 'objek privat ' + route);
      }
      assertStatus(await api(suffix('/compare') + '&from=1&to=2', actor.cookie), 404, 'privat perbandingan versi');
      assertStatus(await api(path, actor.cookie, 'PUT', update), 404, 'mutasi akun lain');
      assertStatus(await api(suffix('/duplicate'), actor.cookie, 'POST'), 404, 'duplikasi akun lain');
    }
    assertStatus(await api(suffix('/workflow/publish'), admin.cookie, 'POST', publish), 404, 'admin nonpemilik ditolak');
    assertStatus(await api(suffix('/workflow/approve'), admin.cookie, 'POST', publish), 404, 'approve lama tidak membuka objek');
    assertStatus(await api(suffix('/workflow/approve'), analyst.cookie, 'POST', publish), 410, 'alur persetujuan dihentikan');
    assertStatus(await api(path, manager.cookie), 403, 'manajer unit lain ditolak IAM');
    assertStatus(await api(drafts(entity, unit2, form.id), admin.cookie), 404, 'lingkup unit salah');
    assertStatus(await api(drafts(other, foreignUnit, form.id), admin.cookie), 404, 'lingkup entitas salah');
    assert.equal(scopedSQL(admin.id, `SELECT count(*) FROM form_schema.drafts WHERE id='${form.id}';`), '0');
    assert.equal(scopedSQL(admin.id, `WITH changed AS (UPDATE form_schema.drafts SET title='Salah' WHERE id='${form.id}' RETURNING id) SELECT count(*) FROM changed;`), '0');

    // Fixture memakai bentuk ACL R1.1 yang belum memiliki jurnal akses.
    query(`INSERT INTO form_schema.draft_acl VALUES ('${form.id}','${editor.id}','VIEW'), ('${form.id}','${manager.id}','EDIT');`);
    assert.equal((await api(path, editor.cookie)).data.access_role, 'VIEW');
    assertStatus(await api(suffix('/revisions/1'), editor.cookie), 200, 'pembaca dapat melihat revisi');
    assertStatus(await api(suffix('/versions'), editor.cookie), 200, 'pembaca dapat melihat daftar versi');
    assertStatus(await api(path, editor.cookie, 'PUT', update), 404, 'pembaca tidak menyunting');
    assert.equal(scopedSQL(editor.id, `WITH changed AS (UPDATE form_schema.drafts SET title='Salah' WHERE id='${form.id}' RETURNING id) SELECT count(*) FROM changed;`), '0');
    assertStatus(await api(path, manager.cookie), 403, 'ACL tidak melampaui membership unit');
    assert.equal(scopedSQL(editor.id, `SELECT count(*) FROM form_schema.drafts WHERE id='${form.id}';`, entity, unit2), '0');
    await verifyBrowser(origin + '/#' + new URLSearchParams({ entity, unit: unit1, draft: form.id }), editor);

    query(`UPDATE form_schema.draft_acl SET access_role='EDIT' WHERE draft_id='${form.id}' AND actor_id='${editor.id}';`);
    assertStatus(await api(suffix('/workflow'), editor.cookie), 404, 'workflow draf bersama khusus pemilik');
    assertStatus(await api(suffix('/duplicate'), editor.cookie, 'POST'), 404, 'editor tidak boleh menduplikasi');
    assertStatus(await api(suffix('/workflow/publish'), editor.cookie, 'POST', publish), 404, 'editor tidak dapat menerbitkan');
    assert.throws(() => scopedSQL(editor.id, `UPDATE form_schema.workflows SET desired_status='PUBLISHED' WHERE draft_id='${form.id}';`),
      /Compose failed/, 'database membatasi perubahan workflow oleh editor');
    const changed = await api(path, editor.cookie, 'PUT', update);
    assertStatus(changed, 200, 'editor sah dapat menyimpan');
    assert.equal(changed.data.revision, 2);
    assert.equal(changed.data.created_by, analyst.id);
    assert.equal(changed.data.access_role, 'EDIT');
    assert.equal((await api(suffix('/revisions/1'), analyst.cookie)).data.title, form.title);
    assertStatus(await api(path, analyst.cookie, 'PUT', update), 409, 'CAS menjaga revisi');
    const duplicate = await api(suffix('/duplicate'), analyst.cookie, 'POST');
    assertStatus(duplicate, 201, 'pemilik dapat menduplikasi');
    assert.notEqual(duplicate.data.field.id, form.field.id);
    assertStatus(await api(drafts(entity, unit1, duplicate.data.id), editor.cookie), 404, 'ACL tidak ikut disalin');
    query(`DELETE FROM form_schema.draft_acl WHERE draft_id='${form.id}' AND actor_id='${editor.id}';`);
    assertStatus(await api(path, editor.cookie), 404, 'pencabutan berlaku pada permintaan berikutnya');
    const grant = `INSERT INTO form_schema.draft_acl VALUES ('${form.id}','${editor.id}','VIEW') RETURNING access_role;`;
    assert.throws(() => scopedSQL(admin.id, grant), /Compose failed/, 'RLS melarang pemberian ACL oleh admin nonpemilik');
    assert.equal(scopedSQL(analyst.id, grant), 'VIEW', 'RLS mengizinkan pemilik mengelola ACL dalam lingkupnya');
    assert.equal(query("SET ROLE form_runtime; SELECT count(*) FROM form_schema.drafts;"), '0');
    console.log('PASS R1.1: kapabilitas internal, kepemilikan, ACL, isolasi unit/entitas, RLS, revisi dan duplikasi.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.accounts WHERE email IN (${accounts.map((a) => `'${a.email}'`).join(',')});
      DELETE FROM iam.units WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.entities WHERE id IN ('${entity}','${other}');
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

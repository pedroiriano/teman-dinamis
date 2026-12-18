const assert = require('node:assert/strict');
const { accounts, api, assertStatus, base32, compose, content, drafts, fixture, loginFixture, query } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, admin] = accounts;
  const { entity, other, unit1, unit2 } = fixture;
  const base = (scopeEntity = entity) => '/api/forms/entities/' + scopeEntity + '/collection';
  const collection = (input = {}, account = owner, scopeUnit = unit1, scopeEntity = entity) =>
    api(base(scopeEntity) + '?unit=' + scopeUnit, account.cookie, 'POST', input);
  const preference = (account, scopeUnit = unit1, method = 'GET', body) =>
    api(base() + '/preference?unit=' + scopeUnit, account.cookie, method, body);
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, admin].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [
        { id: entity, name: 'Koleksi Sintetis', category: 'GOVERNMENT' },
        { id: other, name: 'Entitas Koleksi Terpisah', category: 'GOVERNMENT' },
      ],
      units: [
        { id: unit1, entityId: entity, name: 'Unit Koleksi' },
        { id: unit2, entityId: entity, name: 'Unit Kosong' },
      ],
      assignments: [
        { email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
      ],
    }));
    for (const account of [owner, admin]) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'MFA fixture');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
    }
    async function create(account, title, metadata) {
      const reply = await api(drafts(entity, unit1), account.cookie, 'POST', { ...content(title), metadata });
      assertStatus(reply, 201, 'simpan draf awal');
      return reply.data;
    }
    const primary = await create(owner, 'Survei Warga', { document_code: 'DEPOK-026', owner_pic: 'PIC sintetis privat' });
    const shared = await create(admin, 'Laporan Dibagikan');
    const hidden = await create(admin, 'Dokumen Privat Admin');
    const ownerId = primary.created_by;
    const adminId = shared.created_by;
    // Satu transaksi memberi 24 item berjudul dan waktu yang sama. ID
    // harus menjadi pemutus seri untuk ketiga urutan meskipun lintas halaman.
    query(`BEGIN;
      INSERT INTO form_schema.drafts(entity_id,unit_id,created_by,title,field_label)
      SELECT '${entity}','${unit1}','${ownerId}','Baris Seri','Label sintetis' FROM generate_series(1,24);
      SET CONSTRAINTS ALL IMMEDIATE;
      INSERT INTO form_schema.draft_acl VALUES
        ('${primary.id}','${adminId}','VIEW'),('${shared.id}','${ownerId}','EDIT');
      INSERT INTO form_schema.grader_assignments VALUES ('${hidden.id}','${ownerId}','${entity}','${unit1}');
      UPDATE form_schema.workflows SET effective_status='PUBLISHED' WHERE draft_id='${shared.id}';
      UPDATE form_schema.workflows SET desired_status='PUBLISHED',sequence=1 WHERE draft_id='${primary.id}';
      UPDATE form_schema.drafts SET updated_at='2000-01-01' WHERE id=(
        SELECT id FROM form_schema.drafts WHERE entity_id='${entity}' AND title='Baris Seri' ORDER BY id LIMIT 1);
      UPDATE form_schema.workflows SET updated_at='2000-01-01' WHERE draft_id=(
        SELECT id FROM form_schema.drafts WHERE entity_id='${entity}' AND title='Baris Seri' ORDER BY id LIMIT 1);
      COMMIT;`);
    const ids = (items) => items.map(({ id }) => id);
    const first = await collection();
    assertStatus(first, 200, 'koleksi baru');
    assert.match(first.headers.get('cache-control'), /no-store/);
    assert.equal(first.headers.get('x-robots-tag'), 'noindex');
    assert.deepEqual(first.data.summary, { visible: 26, owned: 25, shared: 1, published: 1 });
    assert.equal(first.data.filtered_total, 26);
    assert.equal(first.data.responses_status, 'UNAVAILABLE');
    assert.equal(first.data.items.length, 20);
    assert.deepEqual(Object.keys(first.data.items[0]).sort(), [
      'access_role', 'code', 'id', 'kind', 'pending', 'revision', 'status', 'title', 'updated_at',
    ]);
    assert(!ids(first.data.items).includes(hidden.id));
    assertStatus(await collection({ sort: 'TITLE', after: first.data.next_cursor }), 400, 'kursor terikat urutan');
    assertStatus(await collection({ after: first.data.next_cursor }, admin), 400, 'kursor terikat akun');
    assertStatus(await collection({ after: first.data.next_cursor }, owner, unit2), 400, 'kursor terikat lingkup');
    for (const sort of ['TITLE', 'RECENT', 'OLDEST']) {
      const sortSQL = sort === 'RECENT' ? 'changed DESC, id DESC' : sort === 'OLDEST' ? 'changed, id' : 'id';
      const expected = query(`SELECT d.id,greatest(d.updated_at,w.updated_at) AS changed
        FROM form_schema.drafts d JOIN form_schema.workflows w ON w.draft_id=d.id
        WHERE d.entity_id='${entity}' AND d.title='Baris Seri' ORDER BY ${sortSQL}`)
        .split(/\r?\n/).map((line) => line.split('|')[0]);
      const initial = await collection({ q: 'baris seri', sort });
      assertStatus(initial, 200, 'halaman awal ' + sort);
      assert.equal(initial.data.filtered_total, 24);
      assert.equal(initial.data.items.length, 20);
      const next = await collection({ q: 'baris seri', sort, after: initial.data.next_cursor });
      assertStatus(next, 200, 'halaman lanjutan ' + sort);
      assert.equal(next.data.next_cursor, '');
      assert.deepEqual(ids([...initial.data.items, ...next.data.items]), expected);
    }
    const pending = await collection({ status: 'PENDING', access: 'OWNED', q: 'depok-026' });
    assertStatus(pending, 200, 'judul/kode dokumen, status dan akses');
    assert.deepEqual(ids(pending.data.items), [primary.id]);
    assert.equal(pending.data.items[0].status, 'DRAFT');
    assert.equal(pending.data.items[0].pending, true);
    const code = pending.data.items[0].code;
    assert.match(code, /^TD-/);
    assert.deepEqual(ids((await collection({ q: code.toLowerCase() })).data.items), [primary.id]);
    const grants = await collection({ access: 'SHARED', status: 'PUBLISHED' });
    assert.deepEqual(ids(grants.data.items), [shared.id]);
    assert.equal(grants.data.summary.visible, 26, 'KPI tetap berlingkup saat koleksi difilter');
    assert.equal((await collection({ q: 'Baris Seri', updated: 'WEEK' })).data.filtered_total, 23);
    assert.equal((await collection({ q: 'Dokumen Privat Admin' })).data.filtered_total, 0);
    assert.equal((await collection({ q: "%_' OR true --" })).data.filtered_total, 0);
    const adminScope = await collection({}, admin);
    assert.deepEqual(adminScope.data.summary, { visible: 3, owned: 2, shared: 1, published: 1 });
    const empty = await collection({}, owner, unit2);
    assert.deepEqual(empty.data.summary, { visible: 0, owned: 0, shared: 0, published: 0 });
    assertStatus(await collection({}, owner, '', other), 403, 'tenant asing');
    assertStatus(await api(base() + '?unit=' + unit1, owner.cookie, 'POST', {}, 'https://external.invalid'), 403, 'Origin koleksi');
    assertStatus(await collection({ after: 'bad-token' }), 400, 'kursor invalid');
    assertStatus(await collection({ sort: 'x;select' }), 400, 'urutan di luar enum');
    assertStatus(await collection({ actor_id: adminId }), 400, 'aktor dari payload ditolak');

    assert.deepEqual((await preference(owner)).data, { view: 'CARD' });
    assertStatus(await preference(owner, unit1, 'PUT', { view: 'TABLE' }), 200, 'simpan preferensi akun');
    assert.deepEqual((await preference(owner, unit2)).data, { view: 'TABLE' });
    assert.deepEqual((await preference(admin)).data, { view: 'CARD' });
    assertStatus(await preference(owner, unit1, 'PUT', { view: 'GRID' }), 422, 'preferensi invalid');
    const rows = query(`BEGIN; SET LOCAL ROLE form_runtime;
      SELECT set_config('td.actor_id','${adminId}',true);
      SELECT count(*) FROM form_schema.collection_preferences WHERE actor_id='${ownerId}'; ROLLBACK;`);
    assert(rows.endsWith('\n0'), 'RLS preferensi akun');
    const grantPath = drafts(entity, unit1, primary.id).replace('?', '/access/' + adminId + '?');
    assertStatus(await api(grantPath, owner.cookie, 'PUT', { access_role: 'NONE', grader: false, revision: 0 }),
      200, 'cabut grant VIEW');
    assert.equal((await collection({}, admin)).data.summary.visible, 2, 'KPI mengikuti pencabutan pada sesi aktif');
    assertStatus(await api(drafts(entity, unit1, primary.id), owner.cookie), 200, 'detail API lama');
    assertStatus(await api(drafts(entity, unit1), owner.cookie), 200, 'daftar API lama');
    console.log('PASS R2.1 API: KPI/ACL, status efektif, pencarian kode, filter, tiga urutan keyset, preferensi akun, kontrak draf lama.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.collection_preferences WHERE actor_id IN (
        SELECT id FROM iam.accounts WHERE email IN ('${owner.email}','${admin.email}'));
      DELETE FROM form_schema.drafts WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.accounts WHERE email IN ('${owner.email}','${admin.email}');
      DELETE FROM iam.units WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.entities WHERE id IN ('${entity}','${other}');
      COMMIT;`);
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

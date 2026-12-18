const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, drafts, fixture, loginFixture, query } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, viewer, admin, outsider] = accounts;
  const { entity, other, unit1, unit2, foreignUnit } = fixture;
  const participants = [owner, viewer, admin, outsider];
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  const url = (suffix, unit = unit1, scope = entity) => '/api/forms/entities/' + scope + suffix + '?unit=' + unit;
  const call = (suffix, actor = owner, method = 'GET', body, unit = unit1, scope = entity) =>
    api(url(suffix, unit, scope), actor.cookie, method, body);
  const search = (body = {}, actor = owner, unit = unit1) => call('/templates/search', actor, 'POST', body, unit);
  const list = (body = {}, actor = owner, unit = unit1) => call('/collection', actor, 'POST', body, unit);
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: participants.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [
        { id: entity, name: 'R2.2 Lingkup Sintetis', category: 'GOVERNMENT' },
        { id: other, name: 'R2.2 Lingkup Asing', category: 'GOVERNMENT' },
      ],
      units: [
        { id: unit1, entityId: entity, name: 'Unit Template' },
        { id: unit2, entityId: entity, name: 'Unit Terpisah' },
        { id: foreignUnit, entityId: other, name: 'Unit Tenant Asing' },
      ],
      assignments: [
        { email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: owner.email, entityId: entity, unitId: unit1, role: 'ROLE_UNIT_MANAGER' },
        { email: viewer.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
        { email: outsider.email, entityId: other, role: 'ROLE_FORM_CREATOR' },
      ],
    }));
    for (const account of participants) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'login fixture');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
    }
    const catalog = await search();
    assertStatus(catalog, 200, 'daftar template');
    assert.equal(catalog.data.builtins.length, 8);
    assert.equal(catalog.data.can_manage_unit, true);
    assert.equal((await search({}, viewer)).data.can_manage_unit, false);
    assert.equal((await search({ q: 'kuis', audience: 'BUILTIN' })).data.builtins[0].purpose, 'QUIZ');
    for (const key of ['attendance', 'quiz']) {
      const preset = await call('/templates/builtin-' + key);
      assertStatus(preset, 200, 'preview struktur ' + key);
      const created = await call('/templates/builtin-' + key + '/instantiate', owner, 'POST');
      assertStatus(created, 201, 'instansiasi ' + key);
      assert.equal(created.data.metadata.purpose, preset.data.purpose);
      assert.deepEqual(created.data.fields.map((field) => field.type), preset.data.fields.map((field) => field.type));
      assert(created.data.fields.every((field) => !preset.data.fields.some((old) => old.id === field.id)));
      assert(created.data.fields.flatMap((field) => field.options || []).every((option) => option.score === undefined));
      const item = created.data;
      const saved = await call('/drafts/' + item.id, owner, 'PUT', { title: item.title, fields: item.fields, revision: 1,
        metadata: { description: 'Diubah oleh pemanggil lama' } });
      assertStatus(saved, 200, 'pemanggil lama menjaga kategori');
      assert.equal(saved.data.metadata.purpose, preset.data.purpose);
    }

    const [choice, yes, no, detail, literal, textBranch, matrix, row, col] = Array.from({ length: 9 }, randomUUID);
    const source = await api(drafts(entity, unit1), owner.cookie, 'POST', {
      title: 'Sumber R2.2', metadata: { document_code: 'KODE-PRIVAT', owner_pic: 'PIC sintetis privat', description: 'Deskripsi sumber privat' },
      fields: [
        { id: choice, type: 'radio_group', label: 'Pilihan', options: [{ id: yes, label: 'Ya', score: 5 }, { id: no, label: 'Tidak' }] },
        { id: detail, type: 'text_short', label: 'Alasan', condition: { field_id: choice, operator: 'equals', value: yes } },
        { id: literal, type: 'text_short', label: 'Kode tertulis' },
        { id: textBranch, type: 'text_short', label: 'Keterangan', condition: { field_id: literal, operator: 'equals', value: yes } },
        { id: matrix, type: 'matrix_grid', label: 'Matriks', rows: [{ id: row, label: 'Aspek' }], columns: [{ id: col, label: 'Baik' }] },
      ],
    });
    assertStatus(source, 201, 'draf sumber');
    const id = source.data.id;
    const form = '/drafts/' + id;
    const viewerId = query(`SELECT id FROM iam.accounts WHERE email='${viewer.email}'`);
    query(`INSERT INTO form_schema.draft_acl VALUES('${id}','${viewerId}','VIEW')`);
    assertStatus(await call(form + '/title', viewer, 'PUT', { title: 'Judul asing', revision: 1 }), 404, 'VIEW tidak dapat mengganti judul');
    assertStatus(await call(form + '/duplicate', viewer, 'POST'), 404, 'VIEW tidak dapat menduplikasi');
    assertStatus(await call(form + '/title', owner, 'PUT', { title: 'Judul baru', revision: 1 }), 204, 'ganti judul owner');
    assertStatus(await call(form + '/title', owner, 'PUT', { title: 'Konflik', revision: 1 }), 409, 'revisi judul usang');
    assert.equal((await call(form + '/revisions/1')).data.title, 'Sumber R2.2');
    assert.equal((await call(form)).data.fields[0].id, choice);
    const state = (await call(form + '/workflow')).data.workflow;
    assertStatus(await call(form + '/workflow/publish', owner, 'POST', {
      revision: state.revision, draft_revision: 2, request_id: randomUUID(),
    }), 200, 'snapshot publikasi sintetis pada sumber');

    const personal = await call(form + '/templates', owner, 'POST', { title: 'Sumber pribadi', audience: 'PERSONAL', revision: 2 });
    assertStatus(personal, 201, 'simpan template pribadi');
    const shared = await call(form + '/templates', owner, 'POST', { title: 'Sumber unit', description: 'Khusus unit sintetis', audience: 'UNIT', revision: 2 });
    assertStatus(shared, 201, 'simpan template unit');
    assertStatus(await call(form + '/templates', owner, 'POST', { title: 'Revisi usang', audience: 'UNIT', revision: 1 }), 409, 'template revisi usang');
    assertStatus(await call(form + '/templates', admin, 'POST', { title: 'Akses konten via jabatan', audience: 'UNIT', revision: 2 }), 404, 'admin nonpemilik ditolak');
    assertStatus(await call(form + '/templates', viewer, 'POST', { title: 'Akses lihat', audience: 'PERSONAL', revision: 2 }), 404, 'VIEW ditolak snapshot template');
    const viewerCopy = await call('/templates/builtin-blank/instantiate', viewer, 'POST');
    assertStatus(viewerCopy, 201, 'draf milik viewer');
    assertStatus(await call('/drafts/' + viewerCopy.data.id + '/templates', viewer, 'POST', { title: 'Unit tanpa hak', audience: 'UNIT', revision: 1 }), 403, 'peran pembuat biasa');

    const personalURL = '/templates/' + personal.data.id;
    const unitURL = '/templates/' + shared.data.id;
    assertStatus(await call(personalURL, viewer), 404, 'template pribadi akun lain');
    assertStatus(await call(unitURL, viewer, 'GET', undefined, unit2), 404, 'template unit lain');
    assertStatus(await call(unitURL, viewer, 'GET', undefined, ''), 404, 'template unit dari lingkup induk');
    assertStatus(await call(unitURL, outsider, 'GET', undefined, foreignUnit, other), 404, 'template tenant lain');
    assertStatus(await call(unitURL, admin, 'PUT', { title: 'Diambil admin' }), 404, 'admin tidak dapat mengubah template pemilik lain');
    assertStatus(await call(unitURL, viewer, 'DELETE'), 404, 'pembaca unit tidak dapat menghapus');
    assertStatus(await api(url(personalURL), owner.cookie, 'DELETE', undefined, 'https://foreign.invalid'), 403, 'Origin DELETE');
    assertStatus(await call(personalURL, owner, 'PUT', { title: 'Nama pribadi baru' }), 204, 'ubah metadata template pribadi');
    assert.deepEqual((await search({ audience: 'PERSONAL', q: 'pribadi baru' })).data.items.map(({ id }) => id), [personal.data.id]);
    assert.deepEqual((await search({ audience: 'UNIT' }, viewer)).data.items.map(({ id }) => id), [shared.data.id]);
    const sharedDetail = await call(unitURL, viewer);
    assertStatus(sharedDetail, 200, 'preview unit berizin');
    assert.equal(sharedDetail.data.can_edit, undefined);
    assert(!JSON.stringify(sharedDetail.data).includes('PRIVAT'));
    assert.equal(sharedDetail.data.fields[0].options[0].score, undefined);

    const used = await call(unitURL + '/instantiate', viewer, 'POST');
    const duplicate = await call(form + '/duplicate', owner, 'POST');
    assertStatus(used, 201, 'gunakan template unit');
    assertStatus(duplicate, 201, 'duplikasi owner');
    for (const result of [used, duplicate]) {
      const { fields, id: newId } = result.data;
      assert.notEqual(newId, id);
      assert.equal(result.data.revision, 1);
      assert.equal(fields[1].condition.field_id, fields[0].id);
      assert.equal(fields[1].condition.value, fields[0].options[0].id);
      assert.equal(fields[3].condition.value, yes, 'UUID literal teks tetap');
      assert.notEqual(fields[4].rows[0].id, row);
      assert.notEqual(fields[4].columns[0].id, col);
      assert.notEqual(fields[0].options[0].id, yes);
      assert.equal(fields[0].options[0].score, undefined);
      const actor = result === used ? viewer : owner;
      assert.deepEqual((await call('/drafts/' + newId + '/access', actor)).data.items, []);
      assert.deepEqual((await call('/drafts/' + newId + '/versions', actor)).data.items, []);
      assert.equal((await call('/drafts/' + newId + '/workflow', actor)).data.workflow.desired_status, 'DRAFT');
    }
    assert.equal(used.data.created_by, viewerId);
    assert.equal(used.data.metadata.owner_pic, '');
    assert.equal(used.data.metadata.document_code, '');

    const ownerFolder = await call('/folders', owner, 'POST', { name: 'Folder pribadi owner' });
    const viewerFolder = await call('/folders', viewer, 'POST', { name: 'Folder pribadi viewer' });
    assertStatus(ownerFolder, 201, 'buat folder');
    assertStatus(viewerFolder, 201, 'folder pembaca');
    const ownerFolderId = ownerFolder.data.id;
    const viewerFolderId = viewerFolder.data.id;
    assertStatus(await call('/folders', owner, 'POST', { name: 'folder pribadi owner' }), 409, 'nama folder unik per akun');
    assert.deepEqual((await call('/folders', admin)).data.items, []);
    assertStatus(await call('/folders/' + ownerFolderId, admin, 'DELETE'), 404, 'hapus folder akun lain');
    assertStatus(await call(form + '/organization', viewer, 'PUT', { folder_id: ownerFolderId }), 404, 'folder target akun lain');
    assertStatus(await call(form + '/organization', admin, 'PUT', { favorite: true }), 404, 'admin tanpa ACL');
    const concurrent = await Promise.all([
      call(form + '/organization', viewer, 'PUT', { folder_id: viewerFolderId }),
      call(form + '/organization', viewer, 'PUT', { favorite: true }),
    ]);
    concurrent.forEach((item) => assertStatus(item, 204, 'folder dan favorit serentak'));
    const viewerItems = await list({ favorite: true, folder: viewerFolderId, q: 'pribadi viewer' }, viewer);
    assertStatus(viewerItems, 200, 'filter folder dan favorit');
    assert.deepEqual(viewerItems.data.items.map(({ id }) => id), [source.data.id]);
    assert.equal(viewerItems.data.items[0].access_role, 'VIEW');
    assert.equal((await list({ q: 'pribadi viewer' })).data.filtered_total, 0);
    assertStatus(await call('/folders/' + viewerFolderId, viewer, 'PUT', { name: 'Folder kerja viewer' }), 200, 'ubah folder');
    assertStatus(await call('/folders/' + viewerFolderId, viewer, 'DELETE'), 204, 'hapus folder dengan isi');
    const unfiled = await list({ favorite: true, folder: 'ROOT' }, viewer);
    assert.deepEqual(unfiled.data.items.map(({ id }) => id), [source.data.id]);
    assert.equal(unfiled.data.items[0].folder_id, undefined);
    assertStatus(await call(form + '/organization', viewer, 'PUT', { favorite: false }), 204, 'hapus favorit');
    assert.equal((await list({ favorite: true }, viewer)).data.filtered_total, 0);
    assertStatus(await call(unitURL, owner, 'DELETE'), 204, 'hapus template unit');
    assertStatus(await call(unitURL + '/instantiate', viewer, 'POST'), 404, 'template dihapus tidak dapat digunakan');
    assertStatus(await call('/drafts/' + used.data.id, viewer), 200, 'draf hasil template tetap ada');
    assertStatus(await call(form + '/access/' + viewerId, owner, 'PUT', { access_role: 'EDIT', grader: false, revision: 0 }),
      200, 'ubah akses menjadi EDIT');
    assertStatus(await call(form + '/title', viewer, 'PUT', { title: 'Perubahan editor', revision: 2 }), 204, 'EDIT dapat mengganti judul');
    assertStatus(await call(form + '/duplicate', viewer, 'POST'), 404, 'EDIT tetap tidak dapat menduplikasi');
    assert.equal((await call(form + '/versions/1')).data.snapshot.title, 'Judul baru');
    console.log('PASS R2.2 API: 8 template, daftar hadir/kuis, izin pribadi/unit, remap ID, data sensitif, duplikasi, judul CAS, folder/favorit/RLS.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.templates WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM form_schema.collection_folders WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM form_schema.drafts WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.accounts WHERE email IN (${participants.map(({ email }) => "'" + email + "'").join(',')});
      DELETE FROM iam.units WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.entities WHERE id IN ('${entity}','${other}');
      COMMIT;`);
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

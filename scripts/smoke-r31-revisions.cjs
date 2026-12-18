const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, content, fixture, loginFixture, query } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, editor, viewer, admin] = accounts;
  const people = [owner, editor, viewer, admin];
  const { entity, unit1, unit2, other } = fixture;
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  const call = (path, actor = owner, method = 'GET', input, unit = unit1, scope = entity) =>
    api('/api/forms/entities/' + scope + path + '?unit=' + unit, actor.cookie, method, input);
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: people.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [
        { id: entity, name: 'R3.1 Lingkup Sintetis', category: 'GOVERNMENT' },
        { id: other, name: 'R3.1 Lingkup Asing', category: 'GOVERNMENT' },
      ],
      units: [
        { id: unit1, entityId: entity, name: 'Unit Penyusun' },
        { id: unit2, entityId: entity, name: 'Unit Terpisah' },
      ],
      assignments: people.map(({ email }, index) => ({ email, entityId: entity,
        role: index === 3 ? 'ROLE_SUPER_ADMIN' : 'ROLE_FORM_CREATOR' })),
    }));
    for (const account of people) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'login fixture');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
      account.id = query(`SELECT id FROM iam.accounts WHERE email='${account.email}'`);
    }
    const created = await call('/drafts', owner, 'POST', content('R3.1 Revisi pertama'));
    assertStatus(created, 201, 'buat draf');
    const id = created.data.id;
    const form = '/drafts/' + id;
    const original = created.data;
    query(`INSERT INTO form_schema.draft_acl VALUES ('${id}','${editor.id}','EDIT'),('${id}','${viewer.id}','VIEW')`);
    const publish = (await call(form + '/workflow')).data.workflow;
    assertStatus(await call(form + '/workflow/publish', owner, 'POST', {
      revision: publish.revision, draft_revision: 1, request_id: randomUUID(),
    }), 200, 'versi terbit sintetis');
    const version = (await call(form + '/versions/1')).data;
    assert.equal(version.snapshot.source_revision, 1);
    assert.equal(version.snapshot.title, original.title);

    const theme = { palette: 'MINT', font: 'SERIF', header: 'BANNER' };
    const styled = {
      title: 'R3.1 Tema sintetis', revision: 1, fields: [{ ...original.field, description: 'Bantuan sintetis' }],
      metadata: { ...original.metadata, theme },
    };
    assertStatus(await call(form, owner, 'PUT', { ...styled, metadata: { theme: { ...theme, palette: 'url(https://invalid.example)' } } }),
      422, 'tema hanya menerima token');
    assertStatus(await call(form, owner, 'PUT', { ...styled, fields: [{ ...original.field, type: 'text_long' }] }),
      422, 'perubahan tipe memerlukan ID baru');
    const edited = await call(form, editor, 'PUT', styled);
    assertStatus(edited, 200, 'editor dapat menyunting metadata dan tema');
    assert.deepEqual(edited.data.metadata.theme, theme);
    assert.equal(edited.data.fields[0].id, original.field.id);
    assert.equal(edited.data.fields[0].description, 'Bantuan sintetis');
    const legacy = await call(form, owner, 'PUT', {
      title: 'Simpan pemanggil lama', revision: 2, metadata: { description: 'Sunting biasa' },
      field: { id: original.field.id, type: 'text_short', label: 'Label pemanggil lama', required: false },
    });
    assertStatus(legacy, 200, 'kompatibilitas pemanggil field tunggal');
    assert.deepEqual(legacy.data.metadata.theme, theme);
    assert.equal(legacy.data.fields[0].description, 'Bantuan sintetis');

    const race = await Promise.all([
      call(form, owner, 'PUT', { title: 'Konkurensi A', revision: 3, fields: legacy.data.fields }),
      call(form, editor, 'PUT', { title: 'Konkurensi B', revision: 3, fields: legacy.data.fields }),
    ]);
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
    const history = await call(form + '/revisions', viewer);
    assertStatus(history, 200, 'VIEW dapat membaca riwayat');
    assert.deepEqual(history.data.items.map(({ revision }) => revision), [4, 3, 2, 1]);
    assert.deepEqual(Object.keys(history.data.items[0]).sort(), ['revision', 'saved_at', 'title']);
    assertStatus(await call(form + '/revisions', admin), 404, 'admin nonpemilik');
    assertStatus(await call(form + '/revisions/1', owner, 'GET', undefined, unit2), 404, 'revisi unit lain');
    assertStatus(await call(form + '/revisions', owner, 'GET', undefined, '', other), 403, 'tenant asing');
    assertStatus(await call(form + '/revisions/1/restore', viewer, 'POST', { revision: 4 }), 404, 'viewer tidak dapat restore');
    assertStatus(await call(form + '/revisions/1/restore', admin, 'POST', { revision: 4 }), 404, 'admin nonpemilik tidak dapat restore');
    assertStatus(await call(form + '/revisions/1/restore', editor, 'POST', { revision: 3 }), 409, 'restore usang ditolak');
    assertStatus(await call(form + '/revisions/4/restore', editor, 'POST', { revision: 4 }), 422, 'restore revisi aktif ditolak');
    assertStatus(await call(form + '/revisions/777/restore', owner, 'POST', { revision: 4 }), 404, 'snapshot tidak ada');
    const restored = await call(form + '/revisions/1/restore', editor, 'POST', { revision: 4 });
    assertStatus(restored, 200, 'pulihkan sebagai revisi baru');
    assert.equal(restored.data.revision, 5);
    assert.equal(restored.data.title, original.title);
    assert.deepEqual(restored.data.fields, original.fields);
    assert.equal(restored.data.metadata.theme, undefined, 'tema mengikuti snapshot yang dipulihkan');
    assert.deepEqual((await call(form + '/versions/1')).data, version, 'versi terbit tidak diubah oleh restore');
    assert.equal((await call(form + '/revisions')).data.items[0].restored_from, 1);
    assert.equal(query(`SELECT count(*) FROM form_schema.draft_revisions WHERE draft_id='${id}' AND revision=5
      AND saved_by='${editor.id}' AND restored_from=1`), '1', 'audit restore internal');

    let latest = restored.data;
    for (let index = 0; index < 17; index++) {
      const updated = await call(form, owner, 'PUT', { title: 'Iterasi riwayat ' + index, fields: latest.fields, revision: latest.revision });
      assertStatus(updated, 200, 'simpan fixture pagination');
      latest = updated.data;
    }
    const firstPage = await call(form + '/revisions');
    assert.equal(firstPage.data.items.length, 20);
    const nextPage = await api('/api/forms/entities/' + entity + form + '/revisions?unit=' + unit1 + '&before=' + firstPage.data.next_cursor, owner.cookie);
    assert.deepEqual(nextPage.data.items.map(({ revision }) => revision), [2, 1]);
    assertStatus(await api('/api/forms/entities/' + entity + form + '/revisions?unit=' + unit1 + '&before=9999999999', owner.cookie), 400, 'kursor terlalu besar');
    const workflow = (await call(form + '/workflow')).data.workflow;
    assertStatus(await call(form + '/workflow/archive', owner, 'POST', {
      revision: workflow.revision, draft_revision: latest.revision, request_id: randomUUID(),
    }), 200, 'arsip diminta');
    assertStatus(await call(form + '/revisions/1/restore', owner, 'POST', { revision: latest.revision }), 409, 'arsip tidak dapat dipulihkan');
    assertStatus(await call(form + '/organization', viewer), 200, 'organisasi privat pembaca');
    assertStatus(await call(form + '/organization', admin), 404, 'organisasi memeriksa objek');
    console.log('PASS R3.1 API: tema/deskripsi kompatibel klien lama, CAS, paging riwayat, audit restore, RLS dan versi terbit immutable.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.accounts WHERE email IN (${people.map(({ email }) => "'" + email + "'").join(',')});
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id IN ('${entity}','${other}');
      COMMIT;`);
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

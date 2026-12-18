const assert = require('node:assert/strict');
const {
  accounts, api, assertStatus, base32, compose, content, drafts, fixture, loginFixture, query,
} = require('./smoke-drafts.cjs');

async function main() {
  const upgrade = process.argv.includes('--upgrade');
  const [owner, collaborator, otherUnit, admin, otherEntity] = accounts;
  const { entity, other, unit1, unit2 } = fixture;
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  const collection = drafts(entity, unit1);
  try {
    if (upgrade) {
      assert.equal(query('SELECT max(version) FROM form_schema.schema_migrations'), '6');
      assert.equal(query('SELECT max(version) FROM iam.schema_migrations'), '2');
    }
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: accounts.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [
        { id: entity, name: 'R1.3 Entitas Sintetis', category: 'GOVERNMENT' },
        { id: other, name: 'R1.3 Entitas Terpisah', category: 'GOVERNMENT' },
      ],
      units: [
        { id: unit1, entityId: entity, name: 'Unit Kolaborasi' },
        { id: unit2, entityId: entity, name: 'Unit Terpisah' },
      ],
      assignments: [
        { email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: collaborator.email, entityId: entity, unitId: unit1, role: 'ROLE_FORM_CREATOR' },
        { email: otherUnit.email, entityId: entity, unitId: unit2, role: 'ROLE_FORM_CREATOR' },
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
        { email: otherEntity.email, entityId: other, role: 'ROLE_FORM_CREATOR' },
      ],
    }));
    for (const account of [owner, collaborator, admin]) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'MFA akun sintetis');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
    }
    for (const account of accounts) {
      account.id = query(`SELECT id FROM iam.accounts WHERE email='${account.email}'`);
    }
    async function create(title) {
      const result = await api(collection, owner.cookie, 'POST', content(title));
      assertStatus(result, 201, 'buat draf sintetis');
      return result.data.id;
    }
    const legacy = await create('Draf ACL historis');
    query(`INSERT INTO form_schema.draft_acl(draft_id,actor_id,access_role) VALUES('${legacy}','${collaborator.id}','VIEW')`);
    const legacyPath = drafts(entity, unit1, legacy);
    if (upgrade) {
      assertStatus(await api(legacyPath, collaborator.cookie), 200, 'ACL VIEW sebelum migrasi');
      compose(['run', '--rm', '--no-deps', 'iam-migrate']);
      compose(['run', '--rm', '--no-deps', 'form-migrate']);
      assert.equal(query('SELECT max(version) FROM form_schema.schema_migrations'), '7');
      assert.equal(query('SELECT max(version) FROM iam.schema_migrations'), '3');
      compose(['up', '-d', '--no-build', '--wait', 'iam', 'form-schema-service', 'gateway']);
      // Gateway yang baru dapat menutup socket keep-alive host. Ulangi GET saja.
      let status;
      for (let attempt = 0; attempt < 8; attempt++) {
        status = await api(legacyPath, collaborator.cookie).then((result) => result.status).catch(() => 503);
        if (status < 500) break;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      assert.equal(status, 200, 'ACL VIEW dan sesi lama sesudah migrasi');
      console.log('PASS migrasi IAM 2→3 dan Form Schema 6→7 dengan ACL serta sesi lama.');
    }
    const id = await create('Draf kolaborasi sintetis');
    const path = (suffix = '', form = id, scopeEntity = entity, scopeUnit = unit1) =>
      drafts(scopeEntity, scopeUnit, form).replace('?', suffix + '?');
    const ownerGet = (suffix = '', form = id) => api(path(suffix, form), owner.cookie);
    const subjectPath = (subject = collaborator, form = id) => path('/access/' + subject.id, form);
    const change = (access_role, grader, revision, subject = collaborator, cookie = owner.cookie) =>
      api(subjectPath(subject), cookie, 'PUT', { access_role, grader, revision });
    const requester = (suffix = '', form = id) => api(path(suffix, form), collaborator.cookie);
    const auditCount = () => query(`SELECT count(*) FROM form_schema.access_events WHERE draft_id='${id}'`);

    assert.equal((await requester('', legacy)).data.access_role, 'VIEW');
    const old = (await ownerGet('/access', legacy)).data.items[0];
    assert.equal(old.access_role, 'VIEW');
    assert.equal(old.revision, 0);
    const search = (q, after = '', cookie = owner.cookie) => api(path('/access/candidates'), cookie, 'POST', { q, after });
    const found = await search('EXAMPLE.INVALID');
    assertStatus(found, 200, 'pencarian akun dalam lingkup');
    assert.deepEqual(found.data.items.map((item) => item.id).sort(), [collaborator.id, admin.id].sort());
    assert.deepEqual(Object.keys(found.data.items[0]).sort(), ['email', 'id']);
    assertStatus(await search('xx'), 400, 'pencarian terlalu pendek');
    assertStatus(await search('example', 'invalid'), 400, 'kursor invalid');
    assertStatus(await api('/api/iam/internal/entities/' + entity + '/form-subjects?q=example', owner.cookie),
      404, 'direktori internal diblokir Nginx');
    assertStatus(await api(path('/access', id, entity, unit2), owner.cookie), 404, 'lingkup unit objek tidak cocok');
    assertStatus(await api(path('/access', id, other, ''), owner.cookie), 403, 'owner tanpa lingkup tenant lain');
    assertStatus(await search('example', '', admin.cookie), 404, 'direktori admin nonpemilik');
    assertStatus(await api(subjectPath(otherUnit), owner.cookie), 404, 'ID target lintas unit');
    assertStatus(await change('VIEW', false, 0, otherUnit), 422, 'grant lintas unit ditolak');
    assertStatus(await change('VIEW', false, 0, otherEntity), 422, 'grant lintas tenant ditolak');
    assertStatus(await change('VIEW', false, 0, owner), 422, 'grant diri pemilik');
    assertStatus(await change('OWNER', false, 0), 422, 'role arbitrer ditolak');
    assertStatus(await api(subjectPath(), owner.cookie, 'PUT', { access_role: 'VIEW', grader: false, revision: 0, actor_id: owner.id }),
      400, 'payload actor_id ditolak');
    assertStatus(await api(subjectPath(), owner.cookie, 'PUT', { access_role: 'VIEW', grader: false, revision: 0 }, 'https://external.invalid'),
      403, 'CSRF');
    assertStatus(await requester(), 404, 'objek sebelum grant');

    const granted = await change('VIEW', false, 0);
    assertStatus(granted, 200, 'beri VIEW');
    assert.equal(granted.data.revision, 1);
    assert.equal((await requester()).data.access_role, 'VIEW');
    assertStatus(await api(path(), collaborator.cookie, 'PUT', { ...content('Ubah'), revision: 1 }), 404, 'VIEW tidak boleh menyimpan');
    assertStatus(await requester('/access'), 404, 'akses VIEW tidak memberi daftar grant');
    assertStatus(await requester('/grading-access'), 404, 'akses VIEW tidak memberi penugasan Penilai');
    assertStatus(await change('VIEW', false, 0, collaborator, admin.cookie), 404, 'admin tidak boleh mengelola grant');
    assertStatus(await change('VIEW', false, 0), 200, 'ulangi perubahan yang sudah tersimpan');
    assert.equal(auditCount(), '1', 'retry tanpa audit ganda');

    const contenders = await Promise.all([change('EDIT', false, 1), change('VIEW', true, 1)]);
    assert.deepEqual(contenders.map(({ status }) => status).sort(), [200, 409]);
    const winner = contenders.find(({ status }) => status === 200).data;
    const combined = await change('EDIT', true, winner.revision);
    assertStatus(combined, 200, 'gabungkan editor dan penugasan penilai');
    assert.equal(combined.data.revision, 3);
    const editable = (await requester()).data;
    assert.equal(editable.access_role, 'EDIT');
    assertStatus(await api(path(), collaborator.cookie, 'PUT', {
      ...content('Edit kolaborator'), field: editable.field, revision: editable.revision,
    }), 200, 'EDIT dapat menyimpan');
    assertStatus(await api(path('/workflow/publish'), collaborator.cookie, 'POST', {
      revision: 1, draft_revision: 2, request_id: fixture.hidden,
    }), 404, 'EDIT + Penilai tidak boleh menerbitkan');
    assertStatus(await change('VIEW', false, 3, collaborator, collaborator.cookie), 404, 'EDIT tidak boleh mengelola grant');
    assertStatus(await requester('/grading-access'), 200, 'penugasan pada form yang benar');
    assertStatus(await requester('/grading-access', legacy), 404, 'penugasan tidak menyeberang objek');
    assertStatus(await api(path('/grading-access', id, entity, unit2), collaborator.cookie), 403, 'penilai lintas unit');
    const duplicate = await api(path('/duplicate'), owner.cookie, 'POST');
    assertStatus(duplicate, 201, 'duplikasi oleh owner');
    assert.deepEqual((await ownerGet('/access', duplicate.data.id)).data.items, []);
    assertStatus(await requester('/grading-access', duplicate.data.id), 404, 'duplikasi tidak menyalin Penilai');

    const removedEdit = await change('NONE', true, 3);
    assertStatus(removedEdit, 200, 'cabut EDIT saja');
    assertStatus(await requester(), 404, 'akses draf dicabut pada sesi yang sama');
    assertStatus(await requester('/grading-access'), 200, 'Penilai tetap aktif secara independen');
    const removedGrade = await change('NONE', false, 4);
    assertStatus(removedGrade, 200, 'cabut Penilai');
    assertStatus(await requester('/grading-access'), 404, 'penugasan dicabut pada sesi yang sama');
    const empty = await api(subjectPath(), owner.cookie);
    assertStatus(empty, 200, 'baca revisi grant setelah dicabut');
    assert.equal(empty.data.revision, 5);
    assert.equal(empty.data.access_role, 'NONE');
    assertStatus(await change('VIEW', false, empty.data.revision), 200, 'beri kembali akses');

    query(`DELETE FROM iam.assignments WHERE account_id='${collaborator.id}' AND entity_id='${entity}' AND unit_id='${unit1}'`);
    assertStatus(await requester(), 403, 'IAM tidak aktif ditolak pada sesi yang sama');
    assertStatus(await change('EDIT', true, 6), 422, 'eskalasi akun yang sudah tidak memenuhi lingkup');
    const inactive = (await ownerGet('/access')).data.items[0];
    assert.equal(inactive.eligible, false);
    assert.equal(inactive.email, undefined);
    assertStatus(await change('NONE', false, 6), 200, 'owner masih dapat mencabut grant akun nonaktif');
    assert.equal(auditCount(), '7');
    assert.equal(query(`SELECT count(*) FROM form_schema.access_events WHERE draft_id='${id}'
      AND actor_id='${owner.id}' AND subject_id='${collaborator.id}' AND entity_id='${entity}' AND unit_id='${unit1}'`), '7');
    assert.equal(query(`SELECT count(*) FROM form_schema.access_events WHERE draft_id='${id}' AND revision=7
      AND old_role='VIEW' AND new_role='NONE' AND NOT old_grader AND NOT new_grader`), '1');

    // Pemeriksaan langsung dengan role runtime menguji pertahanan ketika
    // query melewatkan guard di HTTP. INSERT dilarang; SELECT asing kosong.
    const scopeSQL = `BEGIN; SET LOCAL ROLE form_runtime;
      SELECT set_config('td.actor_id','${admin.id}',true),set_config('td.entity_id','${entity}',true),set_config('td.unit_id','${unit1}',true);`;
    assert.throws(() => query(scopeSQL + `INSERT INTO form_schema.draft_acl VALUES('${id}','${admin.id}','EDIT'); ROLLBACK;`));
    assert.throws(() => query(scopeSQL + `INSERT INTO form_schema.grader_assignments VALUES('${id}','${admin.id}','${entity}','${unit1}'); ROLLBACK;`));
    assert(query(scopeSQL + `SELECT count(*) FROM form_schema.access_events WHERE draft_id='${id}'; ROLLBACK;`).endsWith('\n0'));
    console.log('PASS R1.3 API: pencarian scoped, ACL lama, grant/ubah/cabut, Penilai independen, CAS/audit, duplikasi, RLS, isolasi, sesi aktif.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.accounts WHERE email IN (${accounts.map(({ email }) => "'" + email + "'").join(',')});
      DELETE FROM iam.units WHERE entity_id IN ('${entity}','${other}');
      DELETE FROM iam.entities WHERE id IN ('${entity}','${other}');
      COMMIT;`);
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

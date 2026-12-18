const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query } = require('./smoke-drafts.cjs');
const { draft: legacy } = require('../services/form-schema-service/internal/schema/testdata/f22.json');
const { suites } = require('../services/form-schema-service/internal/schema/testdata/r32.json');

async function main() {
  const [owner, peer, admin] = accounts;
  const { entity, unit1, unit2 } = fixture;
  const pdpDeclaration = {
    purpose: 'Pengujian profil skema R3.2 sintetis termasuk kompatibilitas F2.2 dan tanda tangan.',
    legal_basis: 'PUBLIC_SERVICE_TASK',
    retention_days: 90,
    controller_unit_label: 'Unit Isian Sintetis',
    privacy_contact: 'ppid@depok.go.id',
  };
  const call = (suffix, actor = owner, method = 'GET', body, unit = unit1) =>
    api('/api/forms/entities/' + entity + suffix + '?unit=' + unit, actor.cookie, method, body);
  const suite = (name) => suites.find((item) => item.name === name).fields;
  const profile = (draft) => draft.compiled_schema['x-domain-validation'];
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, peer, admin].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R3.2 Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Isian' }, { id: unit2, entityId: entity, name: 'Unit Asing' }],
      assignments: [
        ...[owner, peer].map(({ email }) => ({ email, entityId: entity, role: 'ROLE_FORM_CREATOR' })),
        { email: admin.email, entityId: entity, role: 'ROLE_SUPER_ADMIN' },
      ],
    }));
    for (const account of [owner, peer, admin]) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'login fixture');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
    }
    owner.id = query(`SELECT id FROM iam.accounts WHERE email='${owner.email}'`);
    assertStatus(await api('/api/iam/entities/' + entity + '/rbac/roles', admin.cookie, 'POST', {
      code: 'ROLE_R32_PDP',
      name: 'Operator PDP R3.2',
      description: 'Izin PDP untuk pengujian publikasi fixture F2.2 dan tanda tangan R3.2',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general', 'pdp:collect:specific'],
    }), 201, 'buat peran PDP R3.2');
    assertStatus(await api('/api/iam/entities/' + entity + '/rbac/assignments', admin.cookie, 'POST', {
      account_id: owner.id, role: 'ROLE_R32_PDP', unit_id: unit1,
    }), 201, 'tetapkan peran PDP R3.2');
    const legacyWithPdp = { ...legacy, metadata: { ...(legacy.metadata || {}), pdp_declaration: pdpDeclaration } };
    const old = await call('/drafts', owner, 'POST', legacyWithPdp);
    assertStatus(old, 201, 'draf dengan kontrak F2.2');
    assert.equal(profile(old.data), 'teman-dinamis/1');
    assert.equal(old.data.compiled_schema['x-schema-version'], undefined);
    const original = '/drafts/' + old.data.id;
    const state = (await call(original + '/workflow')).data.workflow;
    assertStatus(await call(original + '/workflow/publish', owner, 'POST', {
      revision: state.revision, draft_revision: 1, request_id: randomUUID(),
    }), 200, 'snapshot lama tersimpan dan menunggu ACK');
    const oldVersion = (await call(original + '/versions/1')).data;
    const oldRevision = (await call(original + '/revisions/1')).data;
    assert.equal(profile(oldVersion.snapshot), 'teman-dinamis/1');

    const all = [...old.data.fields, ...suite('linear-zero'), ...suite('matrix-checkbox'),
      ...suite('duration'), ...suite('rating-appearance'), ...suite('signature-reference'),
      ...suite('legacy-calendar-v1')];
    const extended = await call(original, owner, 'PUT', { title: 'Draf R3.2', revision: 1, fields: all, metadata: { ...(old.data.metadata || {}), pdp_declaration: pdpDeclaration } });
    assertStatus(extended, 200, 'sunting draf lama dengan tipe baru');
    assert.equal(new Set(extended.data.fields.map((item) => item.type)).size, 13);
    assert.equal(profile(extended.data), 'teman-dinamis/2');
    assert.equal(extended.data.compiled_schema['x-schema-version'], 2);
    const reloaded = await call(original);
    assert.deepEqual(reloaded.data.fields, extended.data.fields);
    assert.deepEqual(reloaded.data.fields.slice(0, old.data.fields.length), old.data.fields);
    assert.deepEqual((await call(original + '/versions/1')).data, oldVersion);
    assert.deepEqual((await call(original + '/revisions/1')).data, oldRevision);
    assertStatus(await call(original, peer), 404, 'draf rekan tersembunyi');
    assertStatus(await call(original, owner, 'GET', undefined, unit2), 404, 'unit asing tersembunyi');

    const timeField = extended.data.fields.find((field) => field.config.mode === 'time');
    assert(timeField);
    const retype = (fieldID) => extended.data.fields.map((field) => field.id === timeField.id ?
      { ...field, id: fieldID, config: { mode: 'duration', min_duration_seconds: 0 } } : field);
    assertStatus(await call(original, owner, 'PUT', { title: 'ID lama tidak boleh berubah makna', revision: 2, fields: retype(timeField.id) }),
      422, 'durasi memakai ID baru');
    const newTimeID = randomUUID();
    const retyped = await call(original, owner, 'PUT', { title: 'Durasi dengan identitas baru', revision: 2, fields: retype(newTimeID), metadata: extended.data.metadata });
    assertStatus(retyped, 200, 'durasi dengan ID baru');
    assert(retyped.data.fields.some((field) => field.id === newTimeID && field.config.mode === 'duration'));
    for (const bad of [
      { type: 'signature', label: 'Tanda tangan', config: { signature_methods: [] } },
      { type: 'linear_scale', label: 'Linear', config: { scale_start: 2 } },
      { type: 'datetime_picker', label: 'Durasi', config: { mode: 'duration', timezone: 'Asia/Jakarta' } },
    ]) {
      assertStatus(await call('/drafts', owner, 'POST', { title: 'Konfigurasi salah', fields: [bad] }), 422, 'konfigurasi invalid ' + bad.type);
    }
    const copied = await call(original + '/duplicate', owner, 'POST');
    assertStatus(copied, 201, 'duplikasi');
    assert.equal(profile(copied.data), 'teman-dinamis/2');
    const linear = copied.data.fields.find((field) => field.type === 'linear_scale');
    assert(copied.data.fields.some((field) => field.condition?.field_id === linear.id && field.condition.value === 0));
    const matrix = copied.data.fields.find((field) => field.type === 'matrix_checkbox');
    assert.notEqual(matrix.rows[0].id, suite('matrix-checkbox')[0].rows[0].id);
    assert.notEqual(matrix.columns[0].id, suite('matrix-checkbox')[0].columns[0].id);
    const copiedPath = '/drafts/' + copied.data.id;
    const copiedState = (await call(copiedPath + '/workflow')).data.workflow;
    assertStatus(await call(copiedPath + '/workflow/publish', owner, 'POST', {
      revision: copiedState.revision, draft_revision: 1, request_id: randomUUID(),
    }), 200, 'antrekan proyeksi baru');
    const commandProfile = query(`SELECT envelope #>> '{projection,compiled_schema,x-domain-validation}'
      FROM form_schema.commands WHERE draft_id='${copied.data.id}'`);
    assert.equal(commandProfile, 'teman-dinamis/2');
    assert.equal((await call(copiedPath + '/workflow')).data.workflow.pending, true);
    const attendance = await call('/templates/builtin-attendance/instantiate', owner, 'POST');
    assertStatus(attendance, 201, 'template daftar hadir aktif');
    assert(attendance.data.fields.some((field) => field.type === 'signature' && field.required));
    const restored = await call(original + '/revisions/1/restore', owner, 'POST', { revision: 3 });
    assertStatus(restored, 200, 'pulihkan draf khusus versi lama');
    assert.equal(profile(restored.data), 'teman-dinamis/1');
    assert.deepEqual(restored.data.fields, old.data.fields);
    assert.deepEqual((await call(original + '/versions/1')).data, oldVersion);
    console.log('PASS R3.2 API: 13 tipe, profil v1/v2, ID stabil, durasi, proyeksi, duplikasi, restore, tanda tangan template, RLS dan snapshot lama.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.assignments WHERE entity_id='${entity}';
      DELETE FROM iam.role_definitions WHERE entity_id='${entity}';
      DELETE FROM iam.rbac_audit_logs WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email IN ('${owner.email}','${peer.email}','${admin.email}');
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

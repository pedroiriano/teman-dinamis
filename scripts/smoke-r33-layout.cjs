const assert = require('node:assert/strict');
const { randomUUID: id } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query } = require('./smoke-drafts.cjs');

async function main() {
  const [owner, peer] = accounts;
  const { entity, unit1, unit2 } = fixture;
  const people = [owner, peer];
  const call = (suffix, actor = owner, method = 'GET', body, unit = unit1) =>
    api('/api/forms/entities/' + entity + suffix + '?unit=' + unit, actor.cookie, method, body);
  const field = (type, label) => ({ id: id(), type, label, required: true });
  const item = (field) => ({ id: field.id, kind: 'field' });
  const radio = { ...field('radio_group', 'Pilih jalur'), options: [{ id: id(), label: 'Cepat' }, { id: id(), label: 'Lengkap' }] };
  const left = field('number_currency', 'Angka A');
  const right = field('number_currency', 'Angka B');
  const hidden = { ...field('text_short', 'Pertanyaan cabang'), condition: { field_id: radio.id, operator: 'equals', value: radio.options[1].id } };
  const begin = id(), detail = id(), end = id();
  const media = { url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/sample.png', alt: 'Gambar sintetis' };
  const layout = { sections: [
    { id: begin, title: 'Awal', items: [item(radio), item(left), item(right),
      { id: id(), kind: 'calculation', title: 'Hasil', math: { left: left.id, right: right.id, operator: 'ADD' } },
      { id: id(), kind: 'image', title: 'Ilustrasi', media }],
      checks: [{ left: left.id, right: right.id, operator: 'GTE' }],
      routes: [{ field_id: radio.id, option_id: radio.options[0].id, target: end }] },
    { id: detail, title: 'Rincian', items: [item(hidden)] },
    { id: end, title: 'Selesai', items: [{ id: id(), kind: 'text', title: 'Terima kasih' }] },
  ], images: { [radio.options[0].id]: media }, shuffle_options: [radio.id] };
  const fields = [radio, left, right, hidden];
  const draft = { title: 'Tata letak sintetis', fields, metadata: { layout } };
  const before = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: people.map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R3.3 Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit asal' }, { id: unit2, entityId: entity, name: 'Unit lain' }],
      assignments: people.map(({ email }) => ({ email, entityId: entity, role: 'ROLE_FORM_CREATOR' })),
    }));
    for (const account of people) {
      const login = await loginFixture(account);
      assertStatus(login, 200, 'login fixture');
      account.cookie = login.headers.get('set-cookie').split(';')[0];
    }
    const saved = await call('/drafts', owner, 'POST', draft);
    assertStatus(saved, 201, 'simpan layout');
    const source = '/drafts/' + saved.data.id;
    assert.equal(saved.data.compiled_schema['x-domain-validation'], 'teman-dinamis/3');
    assert.deepEqual(saved.data.compiled_schema['x-layout'], layout);

    const legacy = await call(source, owner, 'PUT', { title: 'Ubah label lama', revision: 1,
      field: { id: radio.id, label: 'Pilih jalur lagi', type: radio.type, options: radio.options, required: true } });
    assertStatus(legacy, 200, 'pemanggil field lama mempertahankan layout');
    assert.deepEqual(legacy.data.metadata.layout, layout);
    assertStatus(await call(source, owner, 'PUT', { ...draft, revision: 1 }), 409, 'CAS menolak revisi usang');
    const bad = structuredClone(draft);
    bad.metadata.layout.sections[1].next = begin;
    assertStatus(await call(source, owner, 'PUT', { ...bad, revision: 2 }), 422, 'tolak cabang mundur');
    bad.metadata.layout.sections[1].next = 'END';
    bad.metadata.layout.images[radio.options[0].id].url = 'javascript:alert(1)';
    assertStatus(await call(source, owner, 'PUT', { ...bad, revision: 2 }), 422, 'tolak media skrip');

    const peerDraft = await call('/drafts', peer, 'POST', { title: 'Tujuan rekan', field: { type: 'text_short', label: 'Satu' } });
    assertStatus(peerDraft, 201, 'tujuan rekan');
    const target = '/drafts/' + peerDraft.data.id + '/import-questions';
    const payload = { source_id: saved.data.id, source_revision: 2, field_ids: [radio.id, hidden.id] };
    assertStatus(await call(target, peer, 'POST', payload), 404, 'sumber privat tidak dapat diimpor');
    const peerID = query("SELECT id FROM iam.accounts WHERE email='" + peer.email + "'");
    assertStatus(await call(source + '/access/' + peerID, owner, 'PUT',
      { access_role: 'VIEW', grader: false, revision: 0 }), 200, 'bagikan VIEW untuk impor');
    assertStatus(await call(target, owner, 'POST', payload), 404, 'tujuan nonpemilik ditolak');
    assertStatus(await call(target, peer, 'POST', payload, unit2), 404, 'tolak manipulasi unit');
    assertStatus(await call(target, peer, 'POST', { ...payload, source_revision: 1 }), 409, 'sumber usang ditolak');
    assertStatus(await call(target, peer, 'POST', { ...payload, field_ids: [hidden.id] }), 422, 'kondisi harus ikut');
    const imported = await call(target, peer, 'POST', payload);
    assertStatus(imported, 200, 'impor sumber VIEW ke tujuan sendiri');
    const [importRadio, importHidden] = imported.data.fields;
    assert.notEqual(importRadio.id, radio.id);
    assert.deepEqual(importHidden.condition, { field_id: importRadio.id, operator: 'equals', value: importRadio.options[1].id });
    assert.deepEqual(imported.data.images[importRadio.options[0].id], media);
    assert.deepEqual(imported.data.shuffle_options, [importRadio.id]);
    assert.equal((await call('/drafts/' + peerDraft.data.id, peer)).data.revision, 1);

    const copy = await call(source + '/duplicate', owner, 'POST');
    assertStatus(copy, 201, 'duplikasi form terstruktur');
    const verifyCopy = (data) => {
      const cloned = data.metadata.layout;
      const [nextRadio, nextLeft, nextRight] = data.fields;
      assert.notEqual(cloned.sections[0].id, begin);
      assert.deepEqual(cloned.sections[0].routes[0], {
        field_id: nextRadio.id, option_id: nextRadio.options[0].id, target: cloned.sections[2].id,
      });
      assert.deepEqual(cloned.sections[0].checks[0], { left: nextLeft.id, right: nextRight.id, operator: 'GTE' });
      assert.equal(cloned.sections[0].items[3].math.right, nextRight.id);
      assert.deepEqual(cloned.images[nextRadio.options[0].id], media);
    };
    verifyCopy(copy.data);
    const template = await call(source + '/templates', owner, 'POST', { title: 'Template tata letak', revision: 2, audience: 'PERSONAL' });
    assertStatus(template, 201, 'simpan template dengan layout');
    const instance = await call('/templates/' + template.data.id + '/instantiate', owner, 'POST');
    assertStatus(instance, 201, 'instansiasi template');
    verifyCopy(instance.data);
    const workflow = (await call(source + '/workflow')).data.workflow;
    assertStatus(await call(source + '/workflow/publish', owner, 'POST',
      { revision: workflow.revision, draft_revision: 2, request_id: id() }), 200, 'proyeksi v3 menunggu ACK');
    assert.equal(query(`SELECT envelope #>> '{projection,compiled_schema,x-domain-validation}'
      FROM form_schema.commands WHERE draft_id='${saved.data.id}'`), 'teman-dinamis/3');
    const version = (await call(source + '/versions/1')).data;
    assert.deepEqual(version.snapshot.metadata.layout, layout);
    const restored = await call(source + '/revisions/1/restore', owner, 'POST', { revision: 2 });
    assertStatus(restored, 200, 'pulihkan struktur terdahulu');
    assert.deepEqual(restored.data.metadata.layout, layout);
    assert.deepEqual((await call(source + '/versions/1')).data, version);
    console.log('PASS R3.3 API: profil v3, RLS impor, CAS, media, remap referensi, template, restore dan snapshot terbit.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM form_schema.templates WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email IN ('${owner.email}','${peer.email}');
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
    assert.equal(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'"), before);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

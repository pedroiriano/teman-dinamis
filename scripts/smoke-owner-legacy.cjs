const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, content, drafts, fixture, loginFixture, query } =
  require('./smoke-drafts.cjs');

async function main() {
  const migrate = process.argv.includes('--apply-migration');
  const [admin, owner] = accounts;
  const entity = fixture.entity;
  const collection = drafts(entity, '');
  try {
    if (migrate) {
      assert.equal(query('SELECT max(version) FROM form_schema.schema_migrations'), '5', 'fixture expects R1.1 before migration');
    }
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [admin, owner].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R1.2 Historis Sintetis', category: 'GOVERNMENT' }],
      assignments: [
        { email: admin.email, entityId: entity, role: 'ROLE_ENTITY_OWNER' },
        { email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
      ],
    }));
    const login = await loginFixture(owner);
    assertStatus(login, 200, 'login sintetis');
    owner.cookie = login.headers.get('set-cookie').split(';')[0];
    const adminId = query(`SELECT id FROM iam.accounts WHERE email='${admin.email}'`);
    async function legacyArchive(byOwner) {
      const created = await api(collection, owner.cookie, 'POST', content('Riwayat sintetis'));
      assertStatus(created, 201, 'draf fixture');
      const draft = created.data;
      const command = randomUUID();
      const request = randomUUID();
      const lease = randomUUID();
      const envelope = { protocol: 'td.activation.v1', command_id: command, form_id: draft.id, entity_id: entity,
        unit_id: '', sequence: 1, version: 0, version_hash: '', status: 'ARCHIVED', correlation_id: request };
      // Fixture meniru writer lama, yang mengisi owner_id objek bahkan
      // saat aktor audit adalah pejabat lain. Tidak mengisi penanda baru.
      query(`BEGIN;
        UPDATE form_schema.workflows SET revision=2,sequence=1,desired_status='ARCHIVED',
          review_required=true, review_state='APPROVED', approved_revision=1, approved_by='${adminId}'
          WHERE draft_id='${draft.id}';
        INSERT INTO form_schema.commands(id,draft_id,entity_id,owner_id,sequence,envelope,lease,lease_until)
          VALUES('${command}','${draft.id}','${entity}','${draft.created_by}',1,'${JSON.stringify(envelope)}',
            ${migrate && !byOwner ? "'"+lease+"',now()+interval '10 minutes'" : 'NULL,NULL'});
        INSERT INTO form_schema.workflow_events(draft_id,request_id,actor_id,action,request_hash,reason,response)
          VALUES('${draft.id}','${request}','${byOwner ? draft.created_by : adminId}','archive','fixture','historis','{"workflow":{"sequence":1}}');
        COMMIT;`);
      return { draft, command, request };
    }
    const held = await legacyArchive(false);
    const verified = migrate ? await legacyArchive(true) : null;
    if (migrate) {
      compose(['run', '--rm', '--no-deps', 'form-migrate']);
      assert.equal(query(`SELECT owner_authorized FROM form_schema.commands WHERE id='${verified.command}'`), 't');
      assert.equal(query(`SELECT lease IS NULL FROM form_schema.commands WHERE id='${held.command}'`), 't');
      // Verifikasi claim dalam transaksi yang di-rollback agar fixture owner
      // tidak menyisakan lease maupun mengirim ke consumer.
      const claimed = query(`BEGIN;
        SELECT form_schema.claim_command('${entity}')->>'id';
        SELECT form_schema.claim_command('${entity}') IS NULL;
        ROLLBACK;`).split(/\r?\n/);
      assert.deepEqual(claimed, [verified.command, 't']);
      console.log('PASS migrasi 5→6: aktor pemilik terverifikasi, perintah nonpemilik dilewati, lease lama dibatalkan.');
      compose(['up', '-d', '--no-build', '--wait', '--wait-timeout', '120', 'form-schema-service', 'gateway']);
    } else {
      assert.equal(query(`SELECT form_schema.claim_command('${entity}') IS NULL;`), 't');
    }
    assert.equal(query(`SELECT owner_authorized FROM form_schema.commands WHERE id='${held.command}'`), 'f');
    const path = drafts(entity, '', held.draft.id);
    const route = (action = '') => path.replace('?', '/workflow' + (action ? '/' + action : '') + '?');
    // Koneksi HTTP host dapat terputus saat binding gateway baru menggantikan
    // gateway lama. Ulangi hanya pembacaan yang aman sesudah restart itu.
    let workflow;
    for (let attempt = 0; attempt < (migrate ? 5 : 1); attempt++) {
      try {
        workflow = await api(route(), owner.cookie);
        if (workflow.status < 500) break;
      } catch (error) {
        if (attempt === (migrate ? 4 : 0)) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    assertStatus(workflow, 200, 'baca workflow ditahan');
    const old = workflow.data.workflow;
    assert(old.owner_confirmation_required);
    assert.equal(old.desired_status, 'ARCHIVED');
    assert.equal(old.effective_status, 'DRAFT');

    const published = await api(route('publish'), owner.cookie, 'POST', {
      revision: old.revision, draft_revision: held.draft.revision, request_id: randomUUID(),
    });
    assertStatus(published, 200, 'pemilik mengganti intent lama secara eksplisit');
    const state = published.data.workflow;
    assert.equal(state.sequence, 2);
    assert.equal(state.desired_version, 1);
    assert.equal(state.effective_status, 'DRAFT');
    assert(!state.owner_confirmation_required);
    assert.equal(query(`SELECT status FROM form_schema.commands WHERE id='${held.command}'`), 'SUPERSEDED');
    assert.equal(query(`SELECT actor_id='${adminId}' FROM form_schema.workflow_events WHERE request_id='${held.request}'`), 't');
    assert.equal((await api(route(), owner.cookie)).data.workflow.approved_by, adminId);
    console.log('PASS intent historis ditahan atau dibuktikan lewat audit. Pemilik mengganti intent tertahan dengan urutan baru.');
  } finally {
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email IN ('${admin.email}','${owner.email}');
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

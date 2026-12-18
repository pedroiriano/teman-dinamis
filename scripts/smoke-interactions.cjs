const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query, origin } = require('./smoke-drafts.cjs');
const tinyPNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/c0oAAAAASUVORK5CYII=', 'base64');
const { entity, unit1, unit2 } = fixture;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function main() {
  const [owner, editor] = accounts;
  const scope = '?unit=' + unit1;
  const root = '/api/forms/entities/' + entity;
  const path = (id) => root + '/drafts/' + id;
  const call = (route, method = 'GET', body, user = owner, unit = unit1) => api(root + route + '?unit=' + unit, user.cookie, method, body);
  const config = (form) => '/api/respond/forms/' + form.id;
  const label = 'Jenis layanan';
  const options = ['Pendidikan','Kependudukan','Perizinan','Keuangan','Kesehatan','Transportasi'].map((text) => ({ id: randomUUID(), label: text }));
  const select = { id: randomUUID(), label, type: 'select_combo', required: true, options };
  const file = { id: randomUUID(), label: 'Lampiran pengujian', type: 'file_attachment', required: true, config: { max_files: 1, max_bytes: 1048576, mime_types: ['image/png', 'application/pdf'] } };
  const simple = { id: randomUUID(), label: 'Jawaban uji', type: 'text_short', required: true };
  async function create(title, fields = [simple]) {
    const result = await call('/drafts', 'POST', { title, fields }); assertStatus(result, 201, 'buat draf'); return result.data;
  }
  async function publish(form) {
    const { workflow } = (await call('/drafts/' + form.id + '/workflow')).data;
    const result = await call('/drafts/' + form.id + '/workflow/publish', 'POST', { revision: workflow.revision, draft_revision: form.revision, request_id: randomUUID() });
    assertStatus(result, 200, 'publikasi fixture');
    for (let i = 0; i < 45; i++) {
      const state = (await call('/drafts/' + form.id + '/workflow')).data.workflow;
      if (!state.pending && state.effective_status === 'PUBLISHED') return;
      await sleep(400);
    }
    throw Error('ACK fixture tidak efektif');
  }
  async function getSnapshot(form) {
    const got = await api(config(form)); assertStatus(got, 200, 'snapshot responden'); return got.data;
  }
  const erase = (form, user = owner, unit = unit1, revision = form.revision) => call('/drafts/' + form.id, 'DELETE', { revision }, user, unit);
  const submit = (form, snap, answers, id = randomUUID()) => api(config(form) + '/responses', '', 'POST', { ticket: snap.ticket, request_id: id, version: snap.version, version_hash: snap.version_hash, answers });
  async function sendFile(form, snap, bytes, name, mime = 'image/png') {
    const body = new FormData(); body.append('file', new Blob([bytes], { type: mime }), name);
    const reply = await fetch(origin + config(form) + '/attachments/' + file.id, { method: 'POST', body, headers: { Origin: origin, 'X-Intake-Ticket': snap.ticket } });
    return { status: reply.status, data: await reply.json() };
  }
  const selectedForms = [];
  const uiOnly = process.argv.includes('--ui-only');
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, editor].map(({email,password,secret}) => ({email,password,totpSecret:base32(secret)})),
      entities: [{id:entity,name:'Kontrol UI Sintetis',category:'GOVERNMENT'}],
      units: [{id:unit1,entityId:entity,name:'Unit utama'}, {id:unit2,entityId:entity,name:'Unit pembanding'}],
      assignments: [owner,editor].map((actor)=>({email:actor.email,entityId:entity,role:'ROLE_FORM_CREATOR'})),
    }));
    for (const actor of [owner,editor]) {
      const result=await loginFixture(actor); assertStatus(result,200,'login fixture'); actor.cookie=result.headers.get('set-cookie').split(';')[0];
      actor.id=query("SELECT id FROM iam.accounts WHERE email='"+actor.email+"'");
    }
    if (!uiOnly) {
    const draft = await create('Draf sementara'); selectedForms.push(draft.id);
    const acl = await call('/drafts/' + draft.id + '/access/' + editor.id);
    assertStatus(await call('/drafts/' + draft.id + '/access/' + editor.id, 'PUT', { access_role: 'EDIT', grader: false, revision: acl.data.revision }), 200, 'beri akses edit');
    assertStatus(await erase(draft,editor),404,'kolaborator tidak dapat menghapus');
    assertStatus(await erase(draft,owner,unit2),404,'scope lain tidak dapat menghapus');
    assertStatus(await erase(draft,owner,unit1,draft.revision + 1),409,'revisi lama atau salah ditolak');
    assertStatus(await erase(draft),204,'hapus draf kosong');
    assertStatus(await call('/drafts/' + draft.id),404,'draf sudah hilang');

    const empty = await create('Versi terbit kosong'); selectedForms.push(empty.id); await publish(empty);
    const stale = await getSnapshot(empty);
    assertStatus(await erase(empty),204,'hapus formulir terbit tanpa respons');
    assertStatus(await api(config(empty)),404,'gerbang publik hilang');
    assertStatus(await submit(empty,stale,{[simple.id]:'Tiket lama'}),404,'tiket lama tidak membuka gerbang');
    assert.equal(query("SELECT count(*) FROM form_schema.versions WHERE draft_id='"+empty.id+"'"),'0');

    const race = await create('Balapan penghapusan'); selectedForms.push(race.id); await publish(race);
    const raceTicket = await getSnapshot(race);
    const [acceptedRace, deletedRace] = await Promise.all([submit(race,raceTicket,{[simple.id]:'Jawaban konkuren'}),erase(race)]);
    assert([[201,409],[404,204]].some(([a,b])=>a===acceptedRace.status&&b===deletedRace.status), `balapan: ${acceptedRace.status}/${deletedRace.status}`);
    console.log('PASS penghapusan owner, revisi/scope, versi terbit kosong, tiket lama dan balapan submit.');

    }
    const sample = await create('Pelayanan Interaksi', [select,file]); selectedForms.push(sample.id); await publish(sample);
    const snap = await getSnapshot(sample);
    assert.equal(snap.capabilities.uploads,true);
    if (!uiOnly) {
    const mismatch = await sendFile(sample,snap, Buffer.from('bukan gambar'), 'keliru.png'); assertStatus(mismatch,422,'MIME dari isi');
    assert.equal(mismatch.data.code,'FILE_TYPE');
    const invalidTicket = await sendFile(sample,{ticket:'invalid'},tinyPNG,'akses.png'); assertStatus(invalidTicket,403,'tiket unggahan');
    }
    let upl;
    for (let attempt=0;attempt<12;attempt++) {
      upl=await sendFile(sample,snap,tinyPNG,'bersih.png');
      if (upl.status!==503) break;
      await sleep(1500);
    }
    assertStatus(upl,201,'berkas bersih dipindai ClamAV');
    const pendingURL=origin+path(sample.id)+'/responses/assets/'+upl.data.id+scope;
    if (!uiOnly) assert.equal((await fetch(pendingURL,{headers:{Cookie:owner.cookie}})).status,404);
    const answers = {[select.id]:options[0].id,[file.id]:[upl.data]};
    if (!uiOnly) {
    const another = await getSnapshot(sample);
    assertStatus(await submit(sample,another,answers),422,'lampiran dari tiket lain ditolak');
    assertStatus(await submit(sample,snap,{...answers,[file.id]:[{...upl.data,name:'diubah.png'}]}),422,'metadata lampiran tak dapat dimanipulasi');
    }
    const key = randomUUID();
    assertStatus(await submit(sample,snap,answers,key),201,'respons mengikat lampiran');
    if (!uiOnly) {
    assertStatus(await submit(sample,snap,answers,key),200,'replay tidak mengikat dua kali');
    assertStatus(await submit(sample,snap,answers),422,'aset tidak dapat dipakai ulang');
    assertStatus(await erase(sample),409,'form dengan respons dilindungi');
    assert.equal((await fetch(pendingURL)).status,401);
    const downloaded=await fetch(pendingURL,{headers:{Cookie:owner.cookie}}); assert.equal(downloaded.status,200);
    assert(downloaded.headers.get('content-disposition').startsWith('attachment'));
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),tinyPNG);
    const buckets = await call('/drafts/' + sample.id + '/responses/list','POST',{version:snap.version,bucket:{field_id:select.id,value:options[0].id}});
    assertStatus(buckets,200,'filter bucket grafik');assert.equal(buckets.data.items.length,1);
    const unmatched = await call('/drafts/' + sample.id + '/responses/list','POST',{version:snap.version,bucket:{field_id:select.id,value:options[5].id}});
    assertStatus(unmatched,200,'filter bucket kosong');assert.equal(unmatched.data.items.length,0);
    console.log('PASS upload dengan ClamAV, MIME/tiket, binding sekali pakai, unduh privat dan filter grafik eksak.');

    }
    for (let n=0;n<11;n++) selectedForms.push((await create('Koleksi sintetis '+String(n).padStart(2,'0'))).id);
    if (!uiOnly) {
    const listing = (values) => call('/collection','POST',{q:'Koleksi sintetis',sort:'TITLE_DESC',limit:10,...values});
    const first=await listing({}); assertStatus(first,200,'tabel tersortir'); assert.equal(first.data.filtered_total,11);
    assert.equal(first.data.items.length,10); assert.equal(first.data.items[0].title,'Koleksi sintetis 10');
    assert.equal((await listing({after:first.data.next_cursor})).data.items.length,1);
    assertStatus(await listing({after:first.data.next_cursor,limit:20}),400,'kursor terikat ukuran halaman');
    console.log('PASS Live Search server, urutan judul, ukuran halaman 10 dan kursor terikat.');
    }
    if (!process.argv.includes('--api-only')) await require('./lib/interactions-browser.cjs')({owner,entity,unit1,sample,select,file,options,tinyPNG});
  } finally {
    const ids=selectedForms.map((id)=>"'"+id+"'").join(',')||'NULL';
    query("BEGIN; DELETE FROM submission.form_deletions WHERE form_id IN("+ids+") AND entity_id='"+entity+"'; DELETE FROM submission.form_gates WHERE entity_id='"+entity+"'; DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email IN('"+owner.email+"','"+editor.email+"')); DELETE FROM form_schema.drafts WHERE entity_id='"+entity+"'; DELETE FROM iam.accounts WHERE email IN('"+owner.email+"','"+editor.email+"'); DELETE FROM iam.units WHERE entity_id='"+entity+"'; DELETE FROM iam.entities WHERE id='"+entity+"'; COMMIT;");
  }
}
main().catch((error)=>{ console.error(error.message);process.exitCode=1; });

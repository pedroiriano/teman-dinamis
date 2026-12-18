const {loginFixture}=require('./smoke-drafts.cjs');
const assert=require('node:assert/strict');
const {readFileSync,writeFileSync}=require('node:fs');
const {spawn}=require('node:child_process');
const {randomUUID,createHmac,timingSafeEqual}=require('node:crypto');
const http=require('node:http');
const {api,query,compose,composeBinary,otp,base32,accounts,fixture,drafts,assertStatus}=require('./smoke-drafts.cjs');
const schema=JSON.parse(readFileSync('services/form-schema-service/internal/schema/testdata/f22.json','utf8'));
const key=readFileSync('.local/secrets/form_activation_key','utf8').trim();
const route=(id,suffix='',unit=fixture.unit1,entity=fixture.entity)=>drafts(entity,unit,id).replace('?',suffix+'?');
async function state(id, cookie) {
 for (let attempt = 0; attempt < 30; attempt++) {
  const result = await api(route(id, '/workflow'), cookie);
  if (result.status === 200) return result.data.workflow;
  // Runner memang me-restart Form Schema. Tunggu GET kembali siap
  // tanpa mengulang tindakan publikasi atau menutupi kegagalan izin.
  if (![502, 503].includes(result.status)) {
   assertStatus(result, 200, 'workflow');
  }
  await new Promise(done => setTimeout(done, 500));
 }
 throw Error('workflow belum pulih setelah restart');
}
async function action(id,cookie,name,patch={}){
 const draft=await api(route(id),cookie);assertStatus(draft,200,'read action draft');
 const w=await state(id,cookie);
 return api(route(id,'/workflow/'+name),cookie,'POST',{draft_revision:draft.data.revision,revision:w.revision,request_id:randomUUID(),...patch});
}
function sign(ack){
 return createHmac('sha256',key).update([ack.protocol,ack.command_id,ack.form_id,ack.entity_id,ack.unit_id,
  ack.sequence,ack.version,ack.version_hash,ack.status,ack.result].join('\n')).digest('hex');
}
function dispatch(port){
 return new Promise((done,reject)=>{
  const overrides=[];
  if(process.platform==='linux'){
   // Docker Desktop sudah menyediakan DNS host ini. Runner Linux membutuhkan
   // binding host-gateway khusus harness; stack aplikasi normal tidak berubah.
   writeFileSync('.local/f23-host.yaml','services:\n  form-dispatch:\n    extra_hosts:\n      - host.docker.internal:host-gateway\n');
   overrides.push('--file','.local/f23-host.yaml');
  }
  const child=spawn(composeBinary,
   ['--file','compose.yaml',...overrides,'--project-name','teman-dinamis','run','--rm','-T','--no-deps','--env',
    'FORM_TEST_CONSUMER_URL=http://host.docker.internal:'+port+'/activation','form-dispatch',
    '-dispatch-once','-dispatch-entity',fixture.entity],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const timer=setTimeout(()=>{child.kill();reject(Error('producer harness timeout'));},45000);
  child.stdout.resume();child.stderr.resume();
  child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);code===0?done():reject(Error('producer harness failed'));});
 });
}
function due(){
 query("UPDATE form_schema.commands SET next_attempt=now(),lease_until=NULL WHERE entity_id='"+fixture.entity+"' AND status='PENDING'");
}
async function main(){
 let consumer;
 const baseline=query("SELECT md5(coalesce(string_agg(row_to_json(d)::text,'' ORDER BY id),'')) FROM form_schema.drafts d");
 const sa=query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
 let mode='normal',lastAck,gate,arrived,closeDuringDelivery;
 const cached=new Map(),received=[];
 try{
  compose(['run','--rm','-T','--no-deps','iam-admin'],JSON.stringify({
   accounts:accounts.map(({email,password,secret})=>({email,password,totpSecret:base32(secret)})),
   entities:[{id:fixture.entity,name:'R1.2 Sintetis',category:'GOVERNMENT'},{id:fixture.other,name:'R1.2 Luar',category:'ORGANIZATION'}],
   units:[{id:fixture.unit1,entityId:fixture.entity,name:'Unit A'},{id:fixture.unit2,entityId:fixture.entity,name:'Unit B'}],
   assignments:[
    {email:accounts[0].email,entityId:fixture.entity,role:'ROLE_ENTITY_OWNER'},
    {email:accounts[0].email,entityId:fixture.other,role:'ROLE_ENTITY_OWNER'},
    {email:accounts[1].email,entityId:fixture.entity,role:'ROLE_FORM_CREATOR'},
    {email:accounts[2].email,entityId:fixture.entity,role:'ROLE_FORM_CREATOR'},
    {email:accounts[3].email,entityId:fixture.entity,unitId:fixture.unit1,role:'ROLE_UNIT_MANAGER'},
    {email:accounts[4].email,entityId:fixture.entity,role:'ROLE_VERIFIER'},
   ],
  }));
  for(const a of accounts){
   const login=await loginFixture(a);
   assertStatus(login,200,'synthetic MFA');a.cookie=login.headers.get('set-cookie').split(';')[0];
  }
  const [owner,creator,peer,manager,verifier]=accounts;
  consumer=http.createServer(async(req,res)=>{
   try{
    let raw='';for await(const part of req)raw+=part;
    const expected=createHmac('sha256',key).update(raw).digest('hex');
    assert.equal(req.headers['x-td-signature'],expected,'request signature');
    const command=JSON.parse(raw);
    assert.equal(command.entity_id,fixture.entity,'scoped harness');
    assert(!raw.includes('PRIVATE_PIC_SENTINEL'),'private metadata excluded');
    assert(!raw.includes('option_source'),'internal source excluded');
    received.push(command);
    let ack={protocol:command.protocol,command_id:command.command_id,form_id:command.form_id,entity_id:command.entity_id,
     unit_id:command.unit_id,sequence:command.sequence,version:command.version,version_hash:command.version_hash,
     status:command.status,result:'APPLIED'};
    if(mode==='cached')ack={...cached.get(command.command_id)};
    if(mode==='old')ack={...lastAck};
    if(mode==='bad-entity')ack.entity_id=randomUUID();
    if(mode==='bad-version')ack.version++;
    if(mode==='reject')ack.result='REJECTED';
    ack.signature=sign(ack);
    if(mode==='bad-signature')ack.signature='0'.repeat(64);
    if(mode==='lost-reply'){cached.set(command.command_id,ack);res.destroy();return;}
    if(mode==='expire')query("UPDATE form_schema.commands SET lease_until=now()-interval '1 second' WHERE id='"+command.command_id+"'");
    if(mode==='supersede'){await closeDuringDelivery();lastAck=ack;}
    if(mode==='delay'){arrived();await gate;}
    if(mode==='timeout'){await new Promise(done=>setTimeout(done,3300));}
    if(res.destroyed)return;
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(ack));
   }catch(error){res.writeHead(500);res.end('{}');}
  });
  await new Promise(done=>consumer.listen(0,'0.0.0.0',done));
  const port=consumer.address().port;
  const input=structuredClone(schema.draft);input.metadata.owner_pic='PRIVATE_PIC_SENTINEL';
  input.metadata.pdp_declaration={
    purpose:'Pengujian publikasi mandiri R1.2 sintetis menggunakan fixture F2.2.',
    legal_basis:'PUBLIC_SERVICE_TASK',
    retention_days:90,
    controller_unit_label:'Unit A Sintetis',
    privacy_contact:'ppid@depok.go.id',
  };
  const creatorId=query("SELECT id FROM iam.accounts WHERE email='"+creator.email+"'");
  assertStatus(await api('/api/iam/entities/'+fixture.entity+'/rbac/roles',owner.cookie,'POST',{
    code:'ROLE_R12_PDP',name:'Operator PDP R1.2',description:'Izin PDP untuk publikasi fixture F2.2 pada R1.2',
    scope_type:'UNIT',permissions:['form:create','pdp:collect:general','pdp:collect:specific'],
  }),201,'create R1.2 PDP role');
  assertStatus(await api('/api/iam/entities/'+fixture.entity+'/rbac/assignments',owner.cookie,'POST',{
    account_id:creatorId,role:'ROLE_R12_PDP',unit_id:fixture.unit1,
  }),201,'assign R1.2 PDP role');
  const ordinary=(await api('/api/iam/entities/'+fixture.entity+'/access?unit='+fixture.unit1,creator.cookie)).data;
  assert(ordinary.permissions.includes('form:create'));
  assert(!ordinary.permissions.includes('form:publish:approve'));
  let r=await api(drafts(),creator.cookie,'POST',input);assertStatus(r,201,'create');
  let d=r.data;const id=d.id;
  const actorId=d.created_by;
  const editorId=query("SELECT id FROM iam.accounts WHERE email='"+peer.email+"'");
  query(`INSERT INTO form_schema.draft_acl(draft_id,actor_id,access_role) VALUES ('${id}','${editorId}','EDIT');`);
  for(const [cookie,entity,unit] of [
   [owner.cookie,fixture.entity,fixture.unit1],
   [manager.cookie,fixture.entity,fixture.unit1],
   [peer.cookie,fixture.entity,fixture.unit1],
   [owner.cookie,fixture.other,''],
   [creator.cookie,fixture.entity,fixture.unit2],
  ]){
   for(const name of ['configure','publish','close','reopen','archive']){
    assertStatus(await api(route(id,'/workflow/'+name,unit,entity),cookie,'POST',
      {draft_revision:1,revision:1,request_id:randomUUID()}),404,'mutation scope/owner '+name);
   }
  }
  assertStatus(await api(route(id,'/workflow')),401,'anonymous');
  for(const name of ['request-review','approve','return']){
   assertStatus(await action(id,creator.cookie,name),410,'retired '+name);
  }
  assertStatus(await action(id,creator.cookie,'configure',{review_required:true}),422,'cannot re-enable review');
  assert.equal(query(`SELECT count(*) FROM form_schema.commands WHERE draft_id='${id}'`),'0');
  // Histori review yang sebelumnya wajib tetap tersimpan dan tidak memblokir publish.
  query(`UPDATE form_schema.workflows SET review_required=true,review_state='IN_REVIEW',
    review_revision=1,reason='Kajian historis sintetis' WHERE draft_id='${id}';`);
  const stale=await state(id,creator.cookie);
  r=await api(route(id),peer.cookie,'PUT',{title:d.title,fields:d.fields,revision:d.revision,
    metadata:{...d.metadata,description:'Perubahan oleh editor sintetis'}});
  assertStatus(r,200,'edit by collaborator');d=r.data;
  assert.equal((await state(id,creator.cookie)).review_state,'IN_REVIEW','historical review preserved');
  assertStatus(await api(route(id,'/workflow/publish'),creator.cookie,'POST',
    {draft_revision:1,revision:stale.revision,request_id:randomUUID()}),409,'stale draft revision');
  assertStatus(await api(route(id,'/workflow/publish'),creator.cookie,'POST',
    {draft_revision:d.revision,revision:stale.revision,request_id:randomUUID()}),409,'stale workflow revision');
  for(const settings of [
   {access_mode:'TOKEN',indexable:true,timezone:'Asia/Jakarta'},
   {access_mode:'PUBLIC',indexable:false,timezone:'Bad/Zone'},
   {access_mode:'PUBLIC',indexable:false,timezone:'Asia/Jakarta',quota:0},
   {access_mode:'PUBLIC',indexable:false,timezone:'Asia/Jakarta',starts_at:'2030-01-02T00:00:00Z',ends_at:'2030-01-01T00:00:00Z'},
  ])assertStatus(await action(id,creator.cookie,'configure',{settings}),422,'invalid settings');
  let w=await state(id,creator.cookie);
  const publishBody={draft_revision:d.revision,revision:w.revision,request_id:randomUUID()};
  const secondRequestId=randomUUID();
  const concurrent=await Promise.all([
    api(route(id,'/workflow/publish'),creator.cookie,'POST',publishBody),
    api(route(id,'/workflow/publish'),creator.cookie,'POST',{...publishBody,request_id:secondRequestId}),
  ]);
  assert.deepEqual(concurrent.map(result=>result.status).sort(),[200,409]);
  r=concurrent[0];
  if(r.status!==200){
    publishBody.request_id=secondRequestId;
    r=concurrent[1];
  }
  assertStatus(r,200,'self publication');
  assert.equal(r.data.workflow.effective_status,'DRAFT');assert(r.data.workflow.pending);
  assertStatus(await api(route(id,'/workflow/publish'),creator.cookie,'POST',publishBody),200,'idempotent replay');
  assertStatus(await api(route(id,'/workflow/publish'),creator.cookie,'POST',{...publishBody,reason:'changed'}),409,'key reuse mismatch');
  const v1=(await api(route(id,'/versions/1'),creator.cookie)).data;
  const privateVersion=await api(route(id,'/versions/1'),creator.cookie);
  assertStatus(privateVersion,200,'owner can read issued snapshot');
  assertStatus(await api(route(id,'/versions/1'),manager.cookie),404,'non-owner manager cannot read issued snapshot');
  assert.deepEqual((await api(route(id,'/versions'),creator.cookie)).data.items.map(item=>item.version),[1]);
  assert.equal(privateVersion.headers.get('cache-control'),'no-store');
  assert.equal(privateVersion.headers.get('x-robots-tag'),'noindex');
  assert.equal(v1.snapshot.source_revision,d.revision);
  assert.equal(v1.snapshot.review_required,false);
  assert.equal(v1.snapshot.approved_by,'');
  assert.equal(query(`SELECT count(*) FROM form_schema.commands WHERE draft_id='${id}' AND owner_authorized`),'1');
  assert.equal(query(`SELECT actor_id FROM form_schema.workflow_events WHERE draft_id='${id}' AND action='publish'`),actorId);
  compose(['restart','form-schema-service']);
  for(let attempt=0;attempt<30;attempt++){r=await api(route(id,'/workflow'),creator.cookie);if(r.status===200)break;await new Promise(done=>setTimeout(done,500));}
  assertStatus(r,200,'restart workflow');assert(r.data.workflow.pending);
  mode='lost-reply';await dispatch(port);
  w=await state(id,creator.cookie);assert(w.pending);assert.equal(w.effective_status,'DRAFT');assert.equal(w.delivery.attempts,1);
  const commandID=w.delivery.id;
  for(const bad of ['bad-entity','bad-version','bad-signature','reject','expire','timeout']){
   due();mode=bad;await dispatch(port);
   w=await state(id,creator.cookie);assert(w.pending,bad);assert.equal(w.effective_status,'DRAFT',bad);
   assert.equal(w.delivery.id,commandID,'retry same command');
  }
  due();mode='delay';let release;gate=new Promise(done=>release=done);
  const seen=new Promise(done=>arrived=done);const delivering=dispatch(port);
  await seen;assert((await state(id,creator.cookie)).pending,'pending before ACK');release();await delivering;
  w=await state(id,creator.cookie);assert.equal(w.effective_status,'PUBLISHED');assert.equal(w.acked_sequence,1);
  const attempts=w.delivery.attempts;await dispatch(port);
  assert.equal((await state(id,creator.cookie)).delivery.attempts,attempts,'acked command not redelivered');
  // Dua versi mengandung perbedaan metadata, label, opsi, urutan dan kondisi.
  const fields=structuredClone(d.fields);fields[0].label='Identitas sintetis baru';
  fields[2].options.reverse();fields[2].options[0].label='Opsi versi kedua';
  fields[1].condition={field_id:fields[0].id,operator:'not_empty'};
  r=await api(route(id),creator.cookie,'PUT',{title:'Versi kedua sintetis',fields,revision:d.revision,metadata:{...d.metadata,description:'Deskripsi kedua'}});
  assertStatus(r,200,'draft v2');d=r.data;
  assert.deepEqual((await api(route(id,'/versions/1'),creator.cookie)).data,v1,'immutable v1');
  assertStatus(await action(id,creator.cookie,'configure',{settings:{access_mode:'TOKEN',indexable:false,timezone:'Asia/Jakarta',
   quota:23,starts_at:'2030-01-01T01:00:00Z',ends_at:'2099-01-01T01:00:00Z'}}),200,'valid schedule/quota');
  assertStatus(await action(id,creator.cookie,'publish'),200,'publish v2');
  const compare=await api(route(id,'/compare')+'&from=1&to=2',creator.cookie);assertStatus(compare,200,'compare');
  assertStatus(await api(route(id,'/compare')+'&from=1&to=2',manager.cookie),404,'non-owner cannot compare existing snapshots');
  for(const part of ['metadata.description','.label','.$order','.condition','settings.access_mode'])
   assert(compare.data.differences.some(d=>d.path.includes(part)),part);
  closeDuringDelivery=async()=>assertStatus(await action(id,creator.cookie,'close'),200,'close supersedes pending publish');
  mode='supersede';await dispatch(port);
  w=await state(id,creator.cookie);assert.equal(w.desired_status,'CLOSED');assert.equal(w.effective_version,1);assert(w.pending);
  mode='old';await dispatch(port);assert((await state(id,creator.cookie)).pending,'old ACK cannot close or reopen');
  due();mode='lost-reply';await dispatch(port);assert((await state(id,creator.cookie)).pending,'lost close ACK');
  due();mode='cached';await dispatch(port);
  w=await state(id,creator.cookie);assert.equal(w.effective_status,'CLOSED');assert.equal(w.effective_version,2);
  assertStatus(await action(id,creator.cookie,'reopen'),200,'reopen');
  mode='normal';await dispatch(port);assert.equal((await state(id,creator.cookie)).effective_status,'PUBLISHED');
  assertStatus(await action(id,creator.cookie,'archive'),200,'archive');
  assertStatus(await api(route(id),creator.cookie,'PUT',{title:d.title,fields:d.fields,metadata:d.metadata,revision:d.revision}),409,'archive prevents edits');
  await dispatch(port);assert.equal((await state(id,creator.cookie)).effective_status,'ARCHIVED');
  assertStatus(await action(id,creator.cookie,'publish'),409,'archive terminal');
  assert.deepEqual((await api(route(id,'/versions/1'),creator.cookie)).data,v1);
  assert.equal((await api(route(id,'/versions'),creator.cookie)).data.items.length,2);
  const optional=await api(drafts(),owner.cookie,'POST',{title:'Kebijakan opsional sintetis',field:{type:'text_short',label:'Isian',required:false}});
  assertStatus(optional,201,'optional policy fixture');
  const optionalID=optional.data.id;
  assertStatus(await action(optionalID,owner.cookie,'configure',{review_required:false,
   settings:{access_mode:'SSO',indexable:false,timezone:'UTC',sso_provider:'synthetic-provider'}}),200,'explicit optional policy and SSO configuration');
  assertStatus(await action(optionalID,owner.cookie,'publish'),200,'owner publishes with legacy false flag');
  const configured=await api(route(optionalID,'/workflow'),owner.cookie);
  assert.equal(configured.data.capabilities.sso_access,false,'SSO not claimed integrated');
  assert.equal(configured.data.workflow.effective_status,'DRAFT','configuration is not activation');
  assertStatus(await action(optionalID,owner.cookie,'archive'),200,'supersede optional publication');
  mode='normal';await dispatch(port);
  for(const table of ['workflows','versions','commands','workflow_events'])
   assert.equal(query("SET ROLE form_runtime; SELECT count(*) FROM form_schema."+table),'0','RLS '+table);
  assert.equal(query("SELECT has_table_privilege('form_runtime','form_schema.versions','UPDATE')"),'f');
  assert.equal(query("SELECT has_table_privilege('form_runtime','form_schema.workflow_events','DELETE')"),'f');
  console.log('PASS R1.2: pemilik/lingkup, publikasi mandiri, CAS, versi immutable/diff, jadwal/kuota, idempotensi, outbox/restart, ACK hilang/tertunda/duplikat/salah/expired/urutan, tutup/buka/arsip.');
 }finally{
  if(consumer){consumer.closeAllConnections();await new Promise(done=>consumer.close(done));}
  query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
   "DELETE FROM iam.assignments WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
   "DELETE FROM iam.role_definitions WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
   "DELETE FROM iam.rbac_audit_logs WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
   "DELETE FROM iam.accounts WHERE email IN ("+accounts.map(a=>"'"+a.email+"'").join(',')+"); "+
   "DELETE FROM iam.units WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
   "DELETE FROM iam.entities WHERE id IN ('"+fixture.entity+"','"+fixture.other+"'); COMMIT;");
  assert(query("SELECT md5(coalesce(string_agg(row_to_json(d)::text,'' ORDER BY id),'')) FROM form_schema.drafts d")===baseline,'existing drafts changed');
  assert(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'")===sa,'SA changed');
  console.log('PASS fixture R1.2 dibersihkan; draf existing dan penugasan SA tetap.');
 }
}
module.exports={dispatch,sign};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exit(1)});

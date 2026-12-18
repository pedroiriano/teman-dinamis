const {loginFixture}=require('./smoke-drafts.cjs');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {api,query,compose,otp,base32,accounts,fixture,drafts,assertStatus}=require('./smoke-drafts.cjs');
async function main(){
 const a=accounts[0];let id;
 const pending=query('SELECT count(*) FROM form_schema.schema_migrations WHERE version=4')==='0';
 try{
  compose(['run','--rm','-T','--no-deps','iam-admin'],JSON.stringify({
   accounts:[{email:a.email,password:a.password,totpSecret:base32(a.secret)}],
   entities:[{id:fixture.entity,name:'F2.3 Migrasi Sintetis',category:'GOVERNMENT'}],
   assignments:[{email:a.email,entityId:fixture.entity,role:'ROLE_ENTITY_OWNER'}],
  }));
  const login=await loginFixture(a);
  assertStatus(login,200,'MFA');const cookie=login.headers.get('set-cookie').split(';')[0];
  const endpoint=drafts(fixture.entity,'');
  let r=await api(endpoint,cookie,'POST',{title:'Draf legacy migrasi',field:{type:'text_short',label:'Label lama',required:true}});
  assertStatus(r,201,'fixture create');id=r.data.id;const fieldID=r.data.field.id;
  if(pending){
   query("BEGIN; DELETE FROM form_schema.workflows WHERE draft_id='"+id+"'; DELETE FROM form_schema.draft_revisions WHERE draft_id='"+id+
    "'; UPDATE form_schema.drafts SET fields='[]',compiled_schema='{}' WHERE id='"+id+"'; COMMIT;");
   assert.equal(query("BEGIN; SET LOCAL ROLE form_owner; SELECT count(*) FROM form_schema.drafts WHERE id='"+id+"'; ROLLBACK;"),'0','owner FORCE RLS');
   compose(['build','form-schema-service']);
   compose(['up','--detach','--wait','--wait-timeout','180']);
  }
  r=await api(drafts(fixture.entity,'',id),cookie);assertStatus(r,200,'legacy after migration');
  assert.equal(r.data.field.id,fieldID);assert.equal(r.data.revision,1);
  const w=await api(drafts(fixture.entity,'',id).replace('?','/workflow?'),cookie);
  assertStatus(w,200,'backfilled workflow');assert.equal(w.data.workflow.desired_status,'DRAFT');
  const actor=query("SELECT id FROM iam.accounts WHERE email='"+a.email+"'");
  const oldID=randomUUID();
  // SQL INSERT tanpa inisialisasi workflow merepresentasikan aplikasi F2.2.
  query("BEGIN; SET LOCAL ROLE form_runtime; SELECT set_config('td.entity_id','"+fixture.entity+
   "',true),set_config('td.unit_id','',true),set_config('td.actor_id','"+actor+"',true),set_config('td.manage_all','false',true); "+
   "INSERT INTO form_schema.drafts(id,entity_id,created_by,title,field_label,fields) SELECT '"+oldID+"','"+fixture.entity+"','"+actor+
   "','Insert lama','Label lama',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'type','text_short','label','Label lama','required',false)); COMMIT;");
  assertStatus(await api(drafts(fixture.entity,'',oldID).replace('?','/workflow?'),cookie),200,'deferred workflow trigger');
  compose(['run','--rm','-T','--no-deps','form-migrate']);
  assert.equal(query('SELECT count(*) FROM form_schema.schema_migrations WHERE version=4'),'1','migration replay');
  assert.equal(query("SELECT has_column_privilege('form_runtime','form_schema.workflows','draft_id','UPDATE')"),'f');
  console.log('PASS migrasi F2.3: '+(pending?'backfill legacy nyata, ':'')+'ID/revisi tetap, trigger untuk penulis F2.2, replay dan identitas workflow terlindungi.');
 }finally{
  query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id='"+fixture.entity+"'; DELETE FROM iam.accounts WHERE email='"+a.email+
   "'; DELETE FROM iam.entities WHERE id='"+fixture.entity+"'; COMMIT;");
  console.log('PASS fixture migrasi dibersihkan.');
 }
}
main().catch(error=>{console.error(error.message);process.exit(1)});

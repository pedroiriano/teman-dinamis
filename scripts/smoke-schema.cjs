const {loginFixture}=require('./smoke-drafts.cjs');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const {api,query,compose,otp,base32,accounts,fixture,drafts,content,assertStatus} = require('./smoke-drafts.cjs');
const schema = JSON.parse(readFileSync('services/form-schema-service/internal/schema/testdata/f22.json', 'utf8'));
const body = (draft,patch={}) => ({title:draft.title,fields:draft.fields,metadata:draft.metadata,revision:draft.revision,...patch});
const clean = () => query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
  "DELETE FROM iam.accounts WHERE email IN ("+accounts.map(a=>"'"+a.email+"'").join(',')+"); "+
  "DELETE FROM iam.units WHERE entity_id IN ('"+fixture.entity+"','"+fixture.other+"'); "+
  "DELETE FROM iam.entities WHERE id IN ('"+fixture.entity+"','"+fixture.other+"'); COMMIT;");
async function main(){
  const before = query("SELECT md5(coalesce(string_agg(row_to_json(d)::text,'' ORDER BY id),'')) FROM form_schema.drafts d");
  const sa = query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  try{
    compose(['run','--rm','-T','--no-deps','iam-admin'],JSON.stringify({
      accounts:accounts.slice(0,3).map(({email,password,secret})=>({email,password,totpSecret:base32(secret)})),
      entities:[{id:fixture.entity,name:'F2.2 Sintetis',category:'GOVERNMENT'},{id:fixture.other,name:'F2.2 Luar',category:'ORGANIZATION'}],
      units:[{id:fixture.unit1,entityId:fixture.entity,name:'Unit A'},{id:fixture.unit2,entityId:fixture.entity,name:'Unit B'}],
      assignments:accounts.slice(0,3).map((account,index)=>({email:account.email,entityId:fixture.entity,role:index===0?'ROLE_ENTITY_OWNER':'ROLE_FORM_CREATOR'})),
    }));
    for(const account of accounts.slice(0,3)){
      const login=await loginFixture(account);
      assertStatus(login,200,'login sintetis');account.cookie=login.headers.get('set-cookie').split(';')[0];
    }
    const [owner,creator,peer]=accounts;
    // Simulasikan baris sebelum migrasi: bentuk JSON kosong/legacy saja.
    let result=await api(drafts(),creator.cookie,'POST',content('Legacy F2.1'));
    assertStatus(result,201,'legacy create');
    let legacy=result.data;
    query("UPDATE form_schema.drafts SET fields=jsonb_build_array(jsonb_build_object('id',field_id,'type',field_type,"+
      "'label',field_label,'required',field_required,'config','{}'::jsonb)),compiled_schema='{}' WHERE id='"+legacy.id+"'");
    legacy=(await api(drafts(fixture.entity,fixture.unit1,legacy.id),creator.cookie)).data;
    assert.equal(legacy.fields[0].id,legacy.field.id);
    assert.equal(legacy.compiled_schema.$schema,'https://json-schema.org/draft/2020-12/schema');
    result=await api(drafts(fixture.entity,fixture.unit1,legacy.id),creator.cookie,'PUT',
      {title:'Legacy tetap berfungsi',revision:1,field:{...legacy.field,label:'Label baru'}});
    assertStatus(result,200,'legacy edit');
    assert.equal(result.data.field.id,legacy.field.id);
    result=await api(drafts(),creator.cookie,'POST',schema.draft);
    assertStatus(result,201,'ten types create');
    let draft=result.data;
    const unregistered=structuredClone(schema.draft);
    unregistered.fields[2].config.option_source='unregistered';
    assertStatus(await api(drafts(),creator.cookie,'POST',unregistered),422,'unregistered source rejected');
    const id=draft.id;
    assert.equal(new Set(draft.fields.map(f=>f.type)).size,10);
    assert.deepEqual((await api(drafts(fixture.entity,fixture.unit1,id),creator.cookie)).data.fields,draft.fields,'reload all fields');
    const original=structuredClone(draft);
    const changed=structuredClone(draft.fields).reverse();
    changed.forEach(field=>{field.label+=' revisi';if(field.options){field.options.reverse();field.options[0].label+=' baru';}});
    const update=body(draft,{fields:changed});
    const concurrent=await Promise.all([api(drafts(fixture.entity,fixture.unit1,id),creator.cookie,'PUT',update),
      api(drafts(fixture.entity,fixture.unit1,id),creator.cookie,'PUT',update)]);
    assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
    draft=(await api(drafts(fixture.entity,fixture.unit1,id),creator.cookie)).data;
    assert.deepEqual(draft.fields.map(f=>f.id),original.fields.map(f=>f.id).reverse());
    for(const field of draft.fields){
      const old=original.fields.find(f=>f.id===field.id);
      assert.deepEqual((field.options||[]).map(o=>o.id).sort(),(old.options||[]).map(o=>o.id).sort());
    }
    const historyPath=drafts(fixture.entity,fixture.unit1,id).replace('?','/revisions/1?');
    const history=await api(historyPath,creator.cookie);
    assertStatus(history,200,'read snapshot');
    assert.deepEqual(history.data.fields,original.fields,'historical snapshot immutable');
    assertStatus(await api(historyPath,peer.cookie),404,'historical owner isolation');
    for(const suffix of ['', '/duplicate', '/revisions/1']){
      const method=suffix==='/duplicate'?'POST':'GET';
      const path=drafts(fixture.entity,fixture.unit1,id).replace('?',suffix+'?');
      assertStatus(await api(path,peer.cookie,method),404,'peer isolation '+suffix);
      assertStatus(await api(path.replace(fixture.unit1,fixture.unit2),owner.cookie,method),404,'unit isolation '+suffix);
      assertStatus(await api(path.replace(fixture.entity,fixture.other),creator.cookie,method),403,'tenant isolation '+suffix);
    }
    const conditional=structuredClone(schema.suites.find(s=>s.name==='conditional').fields);
    result=await api(drafts(),creator.cookie,'POST',{title:'Kondisional sintetis',fields:conditional});
    assertStatus(result,201,'condition create');
    const source=result.data;
    const duplicate=await api(drafts(fixture.entity,fixture.unit1,source.id).replace('?','/duplicate?'),creator.cookie,'POST');
    assertStatus(duplicate,201,'duplicate');
    assert.notEqual(duplicate.data.id,source.id);assert.equal(duplicate.data.revision,1);
    assert.notEqual(duplicate.data.fields[0].id,source.fields[0].id);
    assert.equal(duplicate.data.fields[1].condition.field_id,duplicate.data.fields[0].id);
    const oldCaller=await api(drafts(fixture.entity,fixture.unit1,source.id),creator.cookie,'PUT',
      {title:source.title,revision:1,field:{id:source.fields[1].id,type:'text_short',label:'Label via klien lama',required:true}});
    assertStatus(oldCaller,200,'legacy caller preserves conditions');
    assert.deepEqual(oldCaller.data.fields[1].condition,source.fields[1].condition);
    for(const fields of [
      conditional.map((f,i)=>i===0?{...f,condition:{field_id:conditional[1].id,operator:'not_empty'}}:f),
      conditional.map((f,i)=>i===1?{...f,condition:{field_id:randomUUID(),operator:'not_empty'}}:f),
      [{...schema.draft.fields[0],required:true,config:{max_length:0}}],
    ]) assertStatus(await api(drafts(),creator.cookie,'POST',{title:'Invalid sintetis',fields}),422,'invalid schema rejected');
    const extended=body(legacy,{revision:2,fields:[legacy.fields[0],{id:randomUUID(),type:'text_long',label:'Tambahan',required:false,config:{max_length:50}}],
      metadata:{description:'Tetap utuh',document_code:'SYN',owner_pic:'Tim sintetis'}});
    result=await api(drafts(fixture.entity,fixture.unit1,legacy.id),creator.cookie,'PUT',extended);
    assertStatus(result,200,'extend legacy');
    result=await api(drafts(fixture.entity,fixture.unit1,legacy.id),creator.cookie,'PUT',
      {title:'Klien lama',revision:3,field:{id:legacy.field.id,type:'text_short',label:'Hanya label',required:true}});
    assertStatus(result,200,'old caller on extended draft');
    assert.equal(result.data.fields.length,2);assert.equal(result.data.metadata.owner_pic,'Tim sintetis');
    assert.equal(query("SELECT has_table_privilege('form_runtime','form_schema.draft_revisions','UPDATE')"),'f');
    assert.equal(query("SELECT has_table_privilege('form_runtime','form_schema.draft_revisions','DELETE')"),'f');
    assert.equal(query("SET ROLE form_runtime; SELECT count(*) FROM form_schema.draft_revisions"),'0','history RLS without context');
    compose(['restart','form-schema-service']);
    for(let attempt=0;attempt<30;attempt++){
      result=await api(drafts(fixture.entity,fixture.unit1,id),creator.cookie);
      if(result.status===200)break;
      await new Promise(done=>setTimeout(done,1000));
    }
    assertStatus(result,200,'restart persistence');assert.deepEqual(result.data.fields,draft.fields);
    console.log('PASS F2.2: legacy, 10 tipe, ID stabil, snapshot, duplikasi, kondisi invalid, 409, isolasi dan persistensi.');
  }finally{
    clean();
    assert(query("SELECT md5(coalesce(string_agg(row_to_json(d)::text,'' ORDER BY id),'')) FROM form_schema.drafts d")===before,'draf existing berubah');
    assert(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'")===sa,'akun SA berubah');
    console.log('PASS fixture F2.2 dibersihkan; draf existing dan jumlah penugasan SA tetap.');
  }
}
main().catch(error=>{console.error(error.message);process.exit(1)});

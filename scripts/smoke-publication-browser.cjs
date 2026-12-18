const {loginBrowser,openDraftFixture,manualEditor}=require('./lib/browser-fixture.cjs');
const {chromium}=require(process.env.TD_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {createHmac,randomUUID}=require('node:crypto');
const {readFileSync}=require('node:fs');
const http=require('node:http');
const {query,compose,otp,base32,accounts,fixture,origin}=require('./smoke-drafts.cjs');
const {dispatch,sign}=require('./smoke-publication.cjs');
const account=accounts[0],key=readFileSync('.local/secrets/form_activation_key','utf8').trim();
async function main(){
 const before=query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
 let browser,consumer;
 try{
  compose(['run','--rm','-T','--no-deps','iam-admin'],JSON.stringify({
   accounts:[{email:account.email,password:account.password,totpSecret:base32(account.secret)}],
   entities:[{id:fixture.entity,name:'R1.2 Browser Sintetis',category:'GOVERNMENT'}],
   units:[{id:fixture.unit1,entityId:fixture.entity,name:'Unit Peninjauan Sintetis'}],
   assignments:[{email:account.email,entityId:fixture.entity,role:'ROLE_FORM_CREATOR'}],
  }));
  consumer=http.createServer(async(req,res)=>{
   let raw='';for await(const part of req)raw+=part;
   if(req.headers['x-td-signature']!==createHmac('sha256',key).update(raw).digest('hex')){res.writeHead(403);res.end();return;}
   const c=JSON.parse(raw);
   if(c.entity_id!==fixture.entity){res.writeHead(403);res.end();return;}
   const a={protocol:c.protocol,command_id:c.command_id,form_id:c.form_id,entity_id:c.entity_id,unit_id:c.unit_id,
    sequence:c.sequence,version:c.version,version_hash:c.version_hash,status:c.status,result:'APPLIED'};
   a.signature=sign(a);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(a));
  });
  await new Promise(done=>consumer.listen(0,'0.0.0.0',done));
  const port=consumer.address().port;
  browser=await chromium.launch({headless:true,...(process.env.TD_BROWSER_EXECUTABLE?{executablePath:process.env.TD_BROWSER_EXECUTABLE}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await manualEditor(context);
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(origin);
  await loginBrowser(page,account);
  await openDraftFixture(page,fixture.entity,fixture.unit1,'Peninjauan sintetis','Catatan layanan');
  await page.getByRole('button',{name:'Terbitkan',exact:true}).press('Enter');
  let panel=page.getByRole('region',{name:'Publikasi',exact:true});
  await panel.getByText('Pengaturan publikasi',{exact:true}).click();
  await panel.getByLabel('Zona waktu IANA',{exact:true}).fill('Asia/Jakarta');
  await panel.getByLabel('Mulai penerimaan',{exact:true}).fill('2030-01-01T08:00');
  await panel.getByLabel('Akhir penerimaan',{exact:true}).fill('2099-01-01T08:00');
  await panel.getByLabel('Kuota respons (kosong berarti tanpa batas)',{exact:true}).fill('20');
  assert(await page.getByLabel('Judul formulir',{exact:true}).isDisabled(),'draft protected while publication settings edited');
  await panel.getByRole('button',{name:'Simpan pengaturan publikasi',exact:true}).press('Enter');
  await panel.getByRole('status').filter({hasText:'berhasil disimpan'}).waitFor();
  assert(!await page.getByLabel('Judul formulir',{exact:true}).isDisabled());
  const quota=panel.getByLabel('Kuota respons (kosong berarti tanpa batas)',{exact:true});
  await quota.fill('25');
  const draftID=query(`SELECT id FROM form_schema.drafts WHERE entity_id='${fixture.entity}'`);
  const workflowPath=`/api/forms/entities/${fixture.entity}/drafts/${draftID}/workflow`;
  const unitQuery=`?unit=${fixture.unit1}`;
  const competing=await page.evaluate(async ({path,query,requestID})=>{
   const latest=await fetch(path+query);
   if(!latest.ok) return latest.status;
   const saved=(await latest.json()).workflow;
   const result=await fetch(path+'/configure'+query,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({revision:saved.revision,draft_revision:1,request_id:requestID,settings:{...saved.settings,quota:40}}),
   });
   return result.status;
  },{path:workflowPath,query:unitQuery,requestID:randomUUID()});
  assert.equal(competing,200,'simpan pengaturan dari editor lain');
  await Promise.all([
   page.waitForResponse((response)=>response.url().endsWith(workflowPath+unitQuery)&&response.ok()),
   panel.getByRole('button',{name:'Perbarui status publikasi',exact:true}).press('Enter'),
  ]);
  await panel.getByRole('button',{name:'Simpan pengaturan publikasi',exact:true}).press('Enter');
  await panel.getByRole('alert').filter({hasText:'Pengaturan tersimpan telah berubah'}).waitFor();
  assert.equal(await quota.inputValue(),'25','konflik mempertahankan perubahan lokal');
  await panel.getByRole('button',{name:'Batalkan pengaturan lokal',exact:true}).press('Enter');
  assert.equal(await quota.inputValue(),'40','status terbaru tersedia setelah batal');
  assert.equal(await panel.getByRole('button',{name:/Ajukan peninjauan|Setujui revisi/}).count(),0);
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Terbitkan versi'&&!b.matches(':disabled')));
  await panel.getByRole('button',{name:'Terbitkan versi',exact:true}).press('Enter');
  await panel.getByText(/Transisi tertunda: Terbit/).waitFor();
  assert(await panel.getByText('Status efektif:',{exact:false}).filter({hasText:'Draf'}).isVisible(),'no ACK no effective publication');
  await page.reload();
  await panel.getByText(/Transisi tertunda: Terbit/).waitFor();
  await dispatch(port);
  await panel.getByRole('button',{name:'Perbarui status publikasi',exact:true}).press('Enter');
  await panel.getByText('Status efektif:',{exact:false}).filter({hasText:'Terbit'}).waitFor();
  await panel.getByRole('button',{name:'Versi 1 · Peninjauan sintetis',exact:false}).press('Enter');
  await panel.getByRole('region',{name:'Snapshot versi terbit',exact:true}).waitFor();
  await page.getByRole('tab',{name:'Pertanyaan',exact:true}).press('Enter');
  await page.getByLabel('Judul formulir',{exact:true}).fill('Peninjauan versi kedua');
  await page.getByLabel('Label pertanyaan',{exact:true}).fill('Catatan versi kedua');
  await page.getByRole('button',{name:'Simpan',exact:true}).press('Enter');
  await page.getByText('Revisi 2 · Tersimpan',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Pengaturan',exact:true}).press('Enter');
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Terbitkan versi'&&!b.matches(':disabled')));
  await panel.getByRole('button',{name:'Terbitkan versi',exact:true}).press('Enter');
  await panel.getByText(/Transisi tertunda: Terbit/).waitFor();
  await dispatch(port);
  await panel.getByRole('button',{name:'Perbarui status publikasi',exact:true}).press('Enter');
  await panel.getByText(/Status efektif: Terbit · versi 2/).waitFor();
  await panel.getByText('Bandingkan dua versi',{exact:true}).click();
  await panel.getByRole('button',{name:'Bandingkan versi',exact:true}).press('Enter');
  await panel.getByRole('region',{name:'Perbedaan versi',exact:true}).waitFor();
  assert(await panel.getByRole('cell',{name:'Catatan versi kedua',exact:false}).count()>0,'label diff shown');
  await panel.getByRole('button',{name:'Versi 1 · Peninjauan sintetis',exact:false}).press('Enter');
  await panel.getByRole('region',{name:'Snapshot versi terbit',exact:true}).getByLabel('Catatan layanan',{exact:true}).waitFor();
  assert.equal(await panel.getByRole('region',{name:'Snapshot versi terbit',exact:true}).getByLabel('Catatan layanan',{exact:true}).count(),1,'old label retained');
  await page.getByRole('button',{name:'Pratinjau',exact:true}).press('Enter');
  assert.equal(await page.evaluate(()=>{const a=[...document.querySelectorAll('[id]')].map(x=>x.id);return a.length-new Set(a).size}),0,'snapshot and draft IDs unique');
  assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),'mobile no overflow');
  await panel.screenshot({path:resolve('.local/r12-publication-mobile.png')});
  await panel.getByRole('button',{name:'Tutup formulir',exact:true}).press('Enter');
  await panel.getByText(/Transisi tertunda: Ditutup/).waitFor();await dispatch(port);
  await panel.getByRole('button',{name:'Perbarui status publikasi',exact:true}).press('Enter');
  await panel.getByRole('button',{name:'Buka kembali',exact:true}).waitFor();
  await panel.getByRole('button',{name:'Buka kembali',exact:true}).press('Enter');
  await panel.getByText(/Transisi tertunda: Terbit/).waitFor();await dispatch(port);
  await panel.getByRole('button',{name:'Perbarui status publikasi',exact:true}).press('Enter');
  await panel.getByRole('button',{name:'Tutup formulir',exact:true}).waitFor();
  await panel.getByRole('button',{name:'Arsipkan formulir',exact:true}).press('Enter');
  await panel.getByText(/Transisi tertunda: Diarsipkan/).waitFor();await dispatch(port);
  await panel.getByRole('button',{name:'Perbarui status publikasi',exact:true}).press('Enter');
  await panel.getByText(/Status efektif: Diarsipkan/).waitFor();
  assert(await page.getByLabel('Judul formulir',{exact:true}).isDisabled(),'archive read only');
  assert.equal(errors.length,0,'browser exceptions');
  console.log('PASS browser R1.2 390x844: MFA/unit, jadwal, 409 mempertahankan edit lokal, keyboard publikasi mandiri, pending/reload/ACK, dua versi/diff, snapshot, tutup/buka/arsip.');
 }catch(error){
  const page=browser?.contexts()[0]?.pages()[0];
  if(page) console.error('Browser diagnostic: '+JSON.stringify({
   alerts:await page.getByRole('alert').allTextContents(),headings:await page.getByRole('heading').allTextContents(),
  }));
  throw error;
 }finally{
  if(browser)await browser.close();
  if(consumer){consumer.closeAllConnections();await new Promise(done=>consumer.close(done));}
  query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id='"+fixture.entity+"'; DELETE FROM iam.accounts WHERE email='"+account.email+
   "'; DELETE FROM iam.units WHERE entity_id='"+fixture.entity+"'; DELETE FROM iam.entities WHERE id='"+fixture.entity+"'; COMMIT;");
  assert(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'")===before,'SA changed');
  console.log('PASS fixture browser R1.2 dibersihkan; SA tetap.');
 }
}
main().catch(error=>{console.error(error.message);process.exit(1)});

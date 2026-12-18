const {loginBrowser,openDraftFixture,manualEditor}=require('./lib/browser-fixture.cjs');
const {chromium}=require(process.env.TD_PLAYWRIGHT || 'playwright');
const {resolve}=require('node:path');
const {cpus,totalmem}=require('node:os');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const {query,compose,otp,base32,accounts,fixture,origin}=require('./smoke-drafts.cjs');
// Profil perangkat dan skema F2.2 tetap menggunakan sepuluh tipe lama.
const types=require('../services/form-schema-service/internal/schema/registry.json')
  .filter((item)=>!['linear_scale','matrix_checkbox','signature'].includes(item.type));
const account=accounts[0];

async function main(){
  const before=query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'");
  let browser;
  try{
    compose(['run','--rm','-T','--no-deps','iam-admin'],JSON.stringify({
      accounts:[{email:account.email,password:account.password,totpSecret:base32(account.secret)}],
      entities:[{id:fixture.entity,name:'F2.2 Browser Sintetis',category:'GOVERNMENT'}],
      assignments:[{email:account.email,entityId:fixture.entity,role:'ROLE_ENTITY_OWNER'}],
    }));
    browser=await chromium.launch({headless:true,...(process.env.TD_BROWSER_EXECUTABLE?{executablePath:process.env.TD_BROWSER_EXECUTABLE}:{})});
    const context=await browser.newContext({viewport:{width:390,height:844}});
    await manualEditor(context);
    const page=await context.newPage();const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin);
    await loginBrowser(page,account);
    await openDraftFixture(page,fixture.entity,'','Penyusun sintetis F2.2','Pemicu');
    const ids=()=>page.locator('.question-card').evaluateAll(nodes=>nodes.map(node=>node.id.replace('question-','')));
    const first=(await ids())[0];
    for(const type of types.slice(1)){
      await page.getByLabel('Tipe pertanyaan baru',{exact:true}).selectOption(type.type);
      await page.getByRole('button',{name:'Tambah pertanyaan',exact:true}).press('Enter');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'label-'+(await ids()).at(-1));
    }
    const original=await ids();
    const down=page.getByRole('button',{name:'Turunkan pertanyaan Pemicu',exact:true});
    await down.focus();await page.keyboard.press('Enter');
    assert.deepEqual(await ids(),[original[1],original[0],...original.slice(2)]);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'move-down-'+first);
    await page.getByRole('button',{name:'Naikkan pertanyaan Pemicu',exact:true}).press('Enter');
    assert.deepEqual(await ids(),original);
    await page.getByRole('button',{name:'Tambah pertanyaan',exact:true}).press('Enter');
    const added=page.locator('.question-card').last();
    await added.getByRole('button',{name:/Hapus pertanyaan/}).press('Enter');
    assert.deepEqual(await ids(),original,'keyboard delete restores questions');
    const long=page.locator('.question-card').nth(1);
    await long.getByText('Konfigurasi dan aturan',{exact:true}).click();
    await long.getByLabel('Maksimum karakter',{exact:true}).fill('80');
    await long.getByLabel('Pertanyaan sumber',{exact:true}).selectOption(first);
    await long.getByLabel('Operator',{exact:true}).selectOption('equals');
    await long.getByLabel('Nilai pembanding',{exact:true}).fill('ya');
    await long.getByRole('checkbox',{name:'Wajib diisi saat ditampilkan',exact:true}).check();
    const select=page.locator('.question-card').nth(2);
    await select.getByText('Konfigurasi dan aturan',{exact:true}).click();
    await select.getByRole('checkbox',{name:'Pencarian opsi',exact:true}).uncheck();
    const file=page.locator('.question-card').nth(8);
    await file.getByText('Konfigurasi dan aturan',{exact:true}).click();
    const mime=file.getByLabel('Jenis MIME (pisahkan koma)',{exact:true});
    await mime.fill('application/pdf');
    await mime.press('End');await mime.pressSequentially(', image/png');
    assert.equal(await mime.inputValue(),'application/pdf, image/png','comma list can be typed');
    await page.getByText('Metadata formulir',{exact:true}).click();
    await page.getByLabel('Kode dokumen',{exact:true}).fill('SYN-BROWSER');
    await page.getByRole('button',{name:'Simpan',exact:true}).press('Enter');
    await page.getByText('Revisi 2 · Tersimpan',{exact:true}).waitFor();
    await page.reload();await page.getByText('Revisi 2 · Tersimpan',{exact:true}).waitFor();
    assert.deepEqual(await ids(),original,'reload ID stable');
    await page.locator('.question-card').nth(2).getByText('Konfigurasi dan aturan',{exact:true}).click();
    assert(!await page.locator('.question-card').nth(2).getByRole('checkbox',{name:'Pencarian opsi',exact:true}).isChecked(),'false default remains false');
    const second=await context.newPage();await second.goto(page.url());
    await second.getByText('Revisi 2 · Tersimpan',{exact:true}).waitFor();
    await page.getByLabel('Judul formulir',{exact:true}).fill('Revisi pemenang sintetis');
    await page.getByRole('button',{name:'Simpan',exact:true}).click();
    await page.getByText('Revisi 3 · Tersimpan',{exact:true}).waitFor();
    await second.getByLabel('Judul formulir',{exact:true}).fill('Edit lokal tetap');
    await second.locator('.question-card').first().getByLabel('Label pertanyaan',{exact:true}).fill('Label lokal tetap');
    await second.getByRole('button',{name:'Simpan',exact:true}).click();
    await second.getByRole('alert').filter({hasText:'editor lain'}).waitFor();
    assert.equal(await second.getByLabel('Judul formulir',{exact:true}).inputValue(),'Edit lokal tetap');
    assert.equal(await second.locator('.question-card').first().getByLabel('Label pertanyaan',{exact:true}).inputValue(),'Label lokal tetap');
    assert(await second.getByRole('button',{name:'Unduh perubahan lokal',exact:true}).isVisible());
    await second.close();
    await page.getByRole('button',{name:'Pratinjau',exact:true}).press('Enter');
    const preview=page.getByRole('region',{name:'Pratinjau formulir',exact:true});
    assert.equal(await preview.locator('[data-field-type]').count(),9,'conditional hidden');
    await preview.getByLabel('Pemicu',{exact:true}).fill('ya');
    await preview.getByLabel('Teks panjang (wajib)',{exact:true}).waitFor();
    assert.equal(await preview.locator('[data-field-type]').count(),10);
    await preview.getByLabel('Teks panjang (wajib)',{exact:true}).fill('Jawaban sintetis');
    await preview.getByLabel('Pemicu',{exact:true}).fill('tidak');
    assert.equal(await preview.locator('[data-field-type="text_long"]').count(),0);
    await preview.getByLabel('Pemicu',{exact:true}).fill('ya');
    assert.equal(await preview.getByLabel('Teks panjang (wajib)',{exact:true}).inputValue(),'','hidden answer cleared');
    await page.locator('.question-card').nth(1).getByText('Konfigurasi dan aturan',{exact:true}).click();
    await page.locator('.question-card').nth(1).getByLabel('Operator',{exact:true}).selectOption('not_empty');
    await preview.getByLabel('Pemicu',{exact:true}).fill('\u00a0');
    assert.equal(await preview.locator('[data-field-type="text_long"]').count(),0,'Unicode blank does not activate required');
    await preview.getByLabel('Pemicu',{exact:true}).fill('ya');
    await preview.getByLabel('Teks panjang (wajib)',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Simpan',exact:true}).click();
    await page.getByText('Revisi 4 · Tersimpan',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Tutup pratinjau',exact:true}).click();
    await page.getByRole('button',{name:'Pratinjau',exact:true}).click();
    const updatedPreview=page.getByRole('region',{name:'Pratinjau formulir',exact:true});
    assert.equal(await updatedPreview.getByLabel('Pemicu',{exact:true}).inputValue(),'','jawaban preview direset saat dibuka ulang');
    await updatedPreview.getByLabel('Pemicu',{exact:true}).fill('ya');
    assert(await preview.getByLabel('Lampiran berkas',{exact:true}).isDisabled());
    await preview.getByRole('region',{name:'Matriks penilaian',exact:true}).focus();
    await page.keyboard.press('Tab');await page.keyboard.press('Space');
    assert.equal(await preview.locator('table input:checked').count(),1,'matrix keyboard');
    assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),'no mobile horizontal overflow');
    await preview.screenshot({path:resolve('.local/f22-mobile.png')});
    assert.equal(await page.evaluate(()=>{
      const ids=[...document.querySelectorAll('[id]')].map(node=>node.id);
      return ids.length-new Set(ids).size;
    }),0,'no duplicate DOM IDs');
    await page.getByRole('button',{name:'Tutup pratinjau',exact:true}).click();
    const ten=await measure(page,10);
    const base='/api/forms/entities/'+fixture.entity+'/drafts';
    const current=await page.evaluate(async(base)=>{const data=await fetch(base).then(r=>r.json());return data.items[0];},base);
    const hundred=structuredClone(current);
    hundred.fields=[];
    for(let batch=0;batch<10;batch++){
      const ids=new Map();
      const fields=structuredClone(current.fields);
      for(const field of fields){
        ids.set(field.id,randomUUID());field.id=ids.get(field.id);
        for(const key of ['options','rows','columns'])for(const option of field[key]||[]){
          ids.set(option.id,randomUUID());option.id=ids.get(option.id);
        }
      }
      for(const field of fields){
        field.label+=' '+batch;
        if(field.condition){field.condition.field_id=ids.get(field.condition.field_id);field.condition.value=ids.get(field.condition.value)||field.condition.value;}
      }
      hundred.fields.push(...fields);
    }
    const large=await page.evaluate(async({base,draft})=>{
      const response=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({title:'100 pertanyaan sintetis',fields:draft.fields,metadata:draft.metadata})});
      return {status:response.status,data:await response.json()};
    },{base,draft:hundred});
    assert.equal(large.status,201,'large fixture saved');
    await page.goto(origin+'/#'+new URLSearchParams({entity:fixture.entity,unit:'',draft:large.data.id}));
    await page.reload();await page.getByText('Revisi 1 · Tersimpan',{exact:true}).waitFor();
    const hundredResult=await measure(page,100);
    assert.equal(errors.length,0,'no browser exception');
    console.log('PASS browser F2.2: susun 10 tipe, konfigurasi, reload, keyboard tambah/hapus/urut, kondisi, matrix, 409, mobile dan ID DOM.');
    console.log(JSON.stringify({browser:await browser.version(),viewport:'390x844',cpu:cpus()[0].model,logicalCPU:cpus().length,
      memoryGiB:Math.round(totalmem()/2**30),measurements:[ten,hundredResult]},null,2));
  }finally{
    if(browser)await browser.close();
    query("BEGIN; DELETE FROM form_schema.drafts WHERE entity_id='"+fixture.entity+"'; DELETE FROM iam.accounts WHERE email='"+
      account.email+"'; DELETE FROM iam.entities WHERE id='"+fixture.entity+"'; COMMIT;");
    assert(query("SELECT count(*) FROM iam.assignments WHERE role='ROLE_SUPER_ADMIN'")===before,'SA berubah');
    console.log('PASS fixture browser dibersihkan; penugasan SA tetap.');
  }
}
async function measure(page,count){
  // Batas: klik pembukaan pratinjau hingga frame berikutnya, setelah data
  // tersimpan dimuat. Termasuk update React/layout; tidak termasuk HTTP/login.
  const timings=await page.evaluate(async()=>{
    const times=[];
    const frame=()=>new Promise(done=>requestAnimationFrame(done));
    for(let index=0;index<12;index++){
      await frame();
      const start=performance.now();
      [...document.querySelectorAll('button')].find(b=>b.textContent==='Pratinjau').click();
      await frame();
      const preview=document.querySelector('.draft-preview');
      if(!preview || preview.closest('[inert]'))throw Error('preview not committed');
      const beforeLayout=performance.now();
      if(preview.getBoundingClientRect().height===0)throw Error('preview remained hidden');
      const end=performance.now();
      if(index>=2)times.push({total:end-start,layout:end-beforeLayout});
      [...document.querySelectorAll('button')].find(b=>b.textContent==='Tutup pratinjau').click();
      await frame();
    }
    return times;
  });
  const samples=timings.map(({total})=>total);
  const sorted=[...samples].sort((a,b)=>a-b);
  const result={questions:count,visible:count-count/10,operation:'click-to-next-animation-frame',samplesMs:samples.map(v=>+v.toFixed(2)),
    medianMs:+((sorted[4]+sorted[5])/2).toFixed(2),p95Ms:+sorted[9].toFixed(2),maxMs:+Math.max(...samples).toFixed(2)};
  assert(result.maxMs<50,'render target <50 ms failed: '+JSON.stringify({
    ...result, layoutMs:timings.map(({layout})=>+layout.toFixed(2)),
  }));
  return result;
}
main().catch(error=>{console.error(error.message);process.exit(1)});

const assert=require('node:assert/strict');
const {otp}=require('../smoke-drafts.cjs');

async function loginBrowser(page,account){
  await page.getByLabel('Email',{exact:true}).fill(account.email);
  await page.getByLabel('Kata sandi',{exact:true}).fill(account.password);
  for(let attempt=0;attempt<8;attempt++){
    await page.getByLabel('Kode autentikator',{exact:true}).fill(otp(account.secret));
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/iam/login'&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Masuk',exact:true}).press('Enter');
    const result=await response;
    if(result.status()!==429){assert.equal(result.status(),200,'MFA fixture browser');return;}
    await new Promise(done=>setTimeout(done,6000));
  }
  throw Error('Anggaran tunggu rate limit fixture browser habis.');
}
async function openDraftFixture(page, entity, unit, title, label) {
  const saved = await page.evaluate(async ({ entity, unit, title, label }) => {
    const reply = await fetch('/api/forms/entities/' + entity + '/drafts?' + new URLSearchParams({ unit }), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, field: { type: 'text_short', label } }),
    });
    return { status: reply.status, id: (await reply.json()).id };
  }, { entity, unit, title, label });
  assert.equal(saved.status, 201, 'buat draf sintetis untuk uji penyunting');
  // Navigasi dokumen penuh menghindari balapan efek hash beranda
  // saat login dan pemuatan lingkup belum sepenuhnya selesai.
  const target = new URL(page.url());
  target.searchParams.set('fixture', saved.id);
  target.hash = new URLSearchParams({ entity, unit, draft: saved.id });
  await page.goto(target.href);
  await page.getByText('Revisi 1 · Tersimpan', { exact: true }).waitFor();
  return saved.id;
}

// Skenario lama menguji simpan eksplisit dan nomor revisi yang tetap.
async function manualEditor(target) {
  await target.addInitScript(() => sessionStorage.setItem('td-editor-autosave', 'off'));
}

module.exports={loginBrowser,openDraftFixture,manualEditor};

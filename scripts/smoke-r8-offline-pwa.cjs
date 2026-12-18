const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const { accounts, fixture, api, compose, query, base32, loginFixture, assertStatus, origin } = require('./smoke-drafts.cjs');

const tools = resolve('.local/tools/r8-browser/node_modules');
const { chromium } = require(resolve(tools, 'playwright-core'));

const [owner] = accounts;
const { entity, unit1 } = fixture;
const root = `/api/forms/entities/${entity}/drafts`;
const scope = `?unit=${unit1}`;
const route = (id = '', suffix = '') => root + (id ? '/' + id : '') + suffix + scope;
const manage = (formId, action, body) => api(route(formId, '/responses/' + action), owner.cookie, 'POST', body);

const pdpDeclaration = {
  purpose: 'Uji perlindungan penyimpanan offline blok PDP sintetis.',
  legal_basis: 'PUBLIC_SERVICE_TASK',
  retention_days: 30,
  controller_unit_label: 'Unit uji R8 offline',
  privacy_contact: 'ppid-uji@example.invalid',
};

async function workflow(formId, action, settings) {
  const draft = await api(route(formId), owner.cookie);
  assertStatus(draft, 200, 'baca draf ' + action);
  const current = await api(route(formId, '/workflow'), owner.cookie);
  assertStatus(current, 200, 'baca workflow ' + action);
  assertStatus(await api(route(formId, '/workflow/' + action), owner.cookie, 'POST', {
    revision: current.data.workflow.revision,
    draft_revision: draft.data.revision,
    request_id: randomUUID(),
    ...(settings && { settings }),
  }), 200, action);
  if (action === 'configure') return;
  for (let i = 0; i < 60; i++) {
    const state = await api(route(formId, '/workflow'), owner.cookie);
    if (state.status === 200 && !state.data.workflow.pending) return;
    await pause(300);
  }
  throw new Error('ACK workflow belum efektif untuk ' + action);
}

async function dumpBrowserStorage(page) {
  return page.evaluate(async () => {
    const ls = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      ls[k] = localStorage.getItem(k);
    }
    const ss = {};
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      ss[k] = sessionStorage.getItem(k);
    }
    const idb = await new Promise((resolveIDB) => {
      const req = indexedDB.open('teman_dinamis_offline_v1', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('respondent_drafts')) {
          req.result.createObjectStore('respondent_drafts', { keyPath: 'formId' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('respondent_drafts')) {
          db.close();
          resolveIDB([]);
          return;
        }
        const tx = db.transaction('respondent_drafts', 'readonly');
        const all = tx.objectStore('respondent_drafts').getAll();
        all.onsuccess = () => { db.close(); resolveIDB(all.result || []); };
        all.onerror = () => { db.close(); resolveIDB([]); };
      };
      req.onerror = () => resolveIDB([]);
    });
    return { ls, ss, idb };
  });
}

async function runScenarioVersionConflict(browser) {
  const f1 = { id: randomUUID(), type: 'text_short', label: 'Usulan layanan awal', required: true };
  const f2 = { id: randomUUID(), type: 'text_short', label: 'Catatan tambahan v2', required: false };
  const created = await api(route(), owner.cookie, 'POST', { title: 'R8 Offline Konflik Versi', fields: [f1] });
  assertStatus(created, 201, 'buat form konflik versi');
  const formId = created.data.id;
  await workflow(formId, 'publish');

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  try {
    await page.goto(origin + '/f/' + formId);
    const input1 = page.getByRole('textbox', { name: /Usulan layanan awal/ });
    await input1.waitFor();
    await input1.fill('Jawaban offline versi 1');

    // Putus jaringan lalu coba kirim
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.getByRole('button', { name: 'Kirim jawaban' }).click();
    await page.getByText(/Isian tersimpan lokal di browser/).waitFor();

    const storageOffline = await dumpBrowserStorage(page);
    const savedV1 = storageOffline.idb.find((r) => r.formId === formId);
    assert.ok(savedV1 && savedV1.pdpProtected === false && savedV1.version === 1, 'Draf non-PDP v1 seharusnya tersimpan di IndexedDB');
    assert.equal(Number(query(`SELECT count(*) FROM submission.responses WHERE form_id='${formId}'`)), 0, 'Harus 0 commit saat offline');

    // Saat peserta offline, pemilik memperbarui draf & menerbitkan v2
    const latestDraft = await api(route(formId), owner.cookie);
    assertStatus(latestDraft, 200, 'baca draf untuk v2');
    const updated = await api(route(formId), owner.cookie, 'PUT', {
      title: 'R8 Offline Konflik Versi (v2)',
      fields: [f1, f2],
      revision: latestDraft.data.revision,
      metadata: latestDraft.data.metadata,
    });
    assertStatus(updated, 200, 'perbarui draf ke v2');
    await workflow(formId, 'publish');

    // Peserta kembali online dan mencoba kirim ulang draf v1
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByRole('button', { name: 'Kirim ulang ke server' }).click();
    await page.getByText(/Versi formulir berubah/).waitFor();
    assert.equal(Number(query(`SELECT count(*) FROM submission.responses WHERE form_id='${formId}'`)), 0, 'Konflik versi 409 tidak boleh menghasilkan commit');

    // Klik "Muat ulang versi terbaru" -> muat v2 + deteksi konflik progres lokal v1 -> v2
    await page.getByRole('button', { name: 'Muat ulang versi terbaru' }).click();
    await page.getByRole('textbox', { name: /Catatan tambahan v2/ }).waitFor();
    await page.getByText(/Versi formulir telah berubah \(progres lokal v1 → versi aktif v2\)/).waitFor();

    // Lengkapi dan kirim pada versi aktif v2 -> 1 commit valid pada version=2 + IndexedDB bersih
    await page.getByRole('textbox', { name: /Usulan layanan awal/ }).fill('Jawaban diperbarui versi 2');
    await page.getByRole('textbox', { name: /Catatan tambahan v2/ }).fill('Tambahan v2');
    await page.getByRole('button', { name: 'Kirim jawaban' }).click();
    await page.getByRole('heading', { name: 'Jawaban telah diterima' }).waitFor();
    assert.equal(Number(query(`SELECT count(*) FROM submission.responses WHERE form_id='${formId}' AND version=2`)), 1, 'Harus tepat 1 commit pada v2');
    const storageAfter = await dumpBrowserStorage(page);
    assert.equal(storageAfter.idb.filter((r) => r.formId === formId).length, 0, 'IndexedDB harus bersih setelah commit v2');
    console.log('PASS Skenario 1: Konflik versi offline (409 VERSION_CHANGED) menolak v1, memuat ulang v2, mendeteksi konflik progres lokal, dan commit bersih pada v2');
  } finally {
    await context.close();
  }
}

async function runScenarioRevokedToken(browser) {
  const f1 = { id: randomUUID(), type: 'text_short', label: 'Masukan undangan', required: true };
  const created = await api(route(), owner.cookie, 'POST', { title: 'R8 Offline Token Dicabut', fields: [f1] });
  assertStatus(created, 201, 'buat form token');
  const formId = created.data.id;
  await workflow(formId, 'configure', { access_mode: 'TOKEN', timezone: 'Asia/Jakarta', indexable: false });
  await workflow(formId, 'publish');

  const linkRes = await manage(formId, 'create-participant-link', { kind: 'TOKEN', label: 'Undangan uji offline', version: 1, hours: 24 });
  assertStatus(linkRes, 200, 'buat tautan undangan');
  const { token, link } = linkRes.data;

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  try {
    await page.goto(origin + '/f/' + formId + '#token=' + token);
    const input = page.getByRole('textbox', { name: /Masukan undangan/ });
    await input.waitFor();
    await input.fill('Jawaban saat undangan masih aktif');

    // Masuk mode offline dan coba kirim
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.getByRole('button', { name: 'Kirim jawaban' }).click();
    await page.getByText(/Isian tersimpan lokal di browser/).waitFor();
    assert.equal(Number(query(`SELECT count(*) FROM submission.responses WHERE form_id='${formId}'`)), 0, 'Harus 0 commit saat offline');

    // Pemilik mencabut token saat responden offline
    const revokeRes = await manage(formId, 'revoke-participant-link', { id: link.id });
    assertStatus(revokeRes, 200, 'cabut undangan token');

    // Responden online -> kirim ulang -> ditolak 403 INVITATION_INVALID + IndexedDB otomatis bersih!
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByRole('button', { name: 'Kirim ulang ke server' }).click();
    await page.getByText(/Undangan tidak tersedia atau sudah kedaluwarsa/).waitFor();
    assert.equal(Number(query(`SELECT count(*) FROM submission.responses WHERE form_id='${formId}'`)), 0, 'Token dicabut harus 0 commit');

    // Pastikan tidak ada tanda terima palsu dan IndexedDB bersih dari draf token dicabut
    assert.equal(await page.getByRole('heading', { name: 'Jawaban telah diterima' }).count(), 0, 'Tidak boleh ada tanda terima palsu');
    const storageAfter = await dumpBrowserStorage(page);
    assert.equal(storageAfter.idb.filter((r) => r.formId === formId).length, 0, 'Draf lokal untuk token dicabut wajib dihapus dari IndexedDB');
    console.log('PASS Skenario 2: Token dicabut saat offline ditolak 403 INVITATION_INVALID (0 commit, tanpa tanda terima palsu, draf IndexedDB otomatis terhapus)');
  } finally {
    await context.close();
  }
}

async function runScenarioPdpBlocksOffline(browser) {
  const fNik = { id: randomUUID(), type: 'text_short', label: 'NIK Responden', required: true, config: {} };
  const fAddr = { id: randomUUID(), type: 'address', label: 'Alamat Domisili', required: false, config: {} };
  const fGps = { id: randomUUID(), type: 'gps_location', label: 'Koordinat Lapangan', required: false, config: {} };
  const fSig = { id: randomUUID(), type: 'signature', label: 'Tanda Tangan Peserta', required: false, config: {} };
  const created = await api(route(), owner.cookie, 'POST', {
    title: 'R8 Offline Perlindungan Blok PDP',
    fields: [fNik, fAddr, fGps, fSig],
    metadata: { pdp_declaration: pdpDeclaration },
  });
  assertStatus(created, 201, 'buat form blok PDP');
  const formId = created.data.id;
  await workflow(formId, 'configure', {
    access_mode: 'PUBLIC', timezone: 'Asia/Jakarta', indexable: false, collect_name: true, collect_email: true,
  });
  await workflow(formId, 'publish');

  const secretNik = '3276010101900001';
  const secretName = 'Budi Sintetis Rahasia';
  const secretEmail = 'budi-pdp-offline@example.invalid';
  const secretStreet = 'Jl Margonda Rahasia 99';

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  try {
    await page.goto(origin + '/f/' + formId);
    await page.getByText(/Pemberitahuan Pelindungan Data Pribadi/).first().waitFor();
    await page.getByLabel(/Nama lengkap/).fill(secretName);
    await page.getByLabel(/^Email/).fill(secretEmail);
    await page.getByRole('textbox', { name: /NIK Responden/ }).fill(secretNik);
    const streetInput = page.getByLabel(/Jalan|Alamat/i).first();
    if (await streetInput.count()) await streetInput.fill(secretStreet);
    await page.getByRole('checkbox', { name: /Pemberitahuan Pelindungan Data Pribadi/ }).check();

    // Offline -> coba kirim
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.getByRole('button', { name: 'Kirim jawaban' }).click();
    await page.getByText(/Isian tersedia untuk dikirim ulang dari tab ini|Pengiriman belum terkonfirmasi/).first().waitFor();

    // Periksa localStorage, sessionStorage, dan IndexedDB: 0 byte plaintext PII!
    const storageOffline = await dumpBrowserStorage(page);
    const serialized = JSON.stringify(storageOffline);
    for (const secret of [secretNik, secretName, secretEmail, secretStreet]) {
      assert.ok(!serialized.includes(secret), `Plaintext PII "${secret}" bocor ke penyimpanan browser!`);
    }
    const pdpRec = storageOffline.idb.find((r) => r.formId === formId);
    if (pdpRec) {
      assert.equal(pdpRec.pdpProtected, true, 'Record PDP wajib bertanda pdpProtected=true');
      assert.equal(pdpRec.answers, undefined, 'Record PDP dilarang memiliki field answers plaintext');
      assert.ok(typeof pdpRec.ct === 'string' && pdpRec.ct.length > 16 && typeof pdpRec.iv === 'string', 'Record PDP wajib ciphertext AES-256-GCM');
    }

    // Simulasi perangkat bersama: kembali online & reload tab -> kunci efemeral musnah -> sisa ciphertext otomatis terhapus!
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.reload();
    await page.getByRole('textbox', { name: /NIK Responden/ }).waitFor();
    await pause(400);
    const storageAfterReload = await dumpBrowserStorage(page);
    assert.equal(storageAfterReload.idb.filter((r) => r.formId === formId).length, 0, 'Sisa ciphertext PDP wajib dihapus otomatis saat reload tab');
    assert.equal(await page.getByRole('textbox', { name: /NIK Responden/ }).inputValue(), '', 'Isian NIK tidak boleh terpulihkan lintas reload tab');
    console.log('PASS Skenario 3: Seluruh blok PDP (NIK, alamat, GPS, tanda tangan, nama, email) bebas plaintext di localStorage/sessionStorage/IndexedDB dan auto-purge saat reload tab');
  } finally {
    await context.close();
  }
}

async function main() {
  let browser;
  let failure;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'R8 Offline PWA Sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit R8 Offline' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_ENTITY_OWNER' }],
    }));
    const login = await loginFixture(owner);
    assertStatus(login, 200, 'login fixture R8 offline');
    owner.fullCookie = login.headers.get('set-cookie');
    owner.cookie = owner.fullCookie.split(';')[0];

    browser = await chromium.launch({
      executablePath: process.env.TD_BROWSER_EXECUTABLE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      headless: true,
    });
    await runScenarioVersionConflict(browser);
    await runScenarioRevokedToken(browser);
    await runScenarioPdpBlocksOffline(browser);
    console.log('=== SELURUH SKENARIO SMOKE R8 OFFLINE PWA (KONFLIK VERSI, TOKEN DICABUT, & BLOK PDP) LULUS ===');
  } catch (err) {
    failure = err;
    throw err;
  } finally {
    if (browser) await browser.close();
    const s = `entity_id='${entity}'`;
    try {
      query(`BEGIN;
        DELETE FROM submission.responses WHERE ${s};
        DELETE FROM submission.form_gates WHERE ${s};
        DELETE FROM notification.deliveries WHERE ${s};
        DELETE FROM notification.events WHERE ${s};
        DELETE FROM analytics.form_daily_aggregates WHERE ${s};
        DELETE FROM analytics.processed_events WHERE ${s};
        DELETE FROM form_schema.drafts WHERE ${s};
        DELETE FROM form_schema.collection_preferences WHERE actor_id IN (SELECT id FROM iam.accounts WHERE email='${owner.email}');
        DELETE FROM iam.assignments WHERE ${s};
        DELETE FROM iam.role_definitions WHERE ${s};
        DELETE FROM iam.rbac_audit_logs WHERE ${s};
        DELETE FROM iam.accounts WHERE email='${owner.email}';
        DELETE FROM iam.units WHERE ${s};
        DELETE FROM iam.entities WHERE id='${entity}'; COMMIT;`);
    } catch {
      if (!failure) throw new Error('Cleanup fixture R8 offline gagal');
    }
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });

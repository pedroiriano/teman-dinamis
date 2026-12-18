const assert = require('node:assert/strict');
const { createHash, createHmac, randomBytes } = require('node:crypto');
const { resolve } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { accounts, api, assertStatus, base32, compose, origin, otp, query } = require('./smoke-drafts.cjs');

const [owner, other] = accounts;
const profilePath = '/api/iam/account/profile';
const passwordPath = '/api/iam/account/password';
const loginPath = '/api/iam/login';

function previousCode(secret) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) - 1));
  const digest = createHmac('sha1', secret).update(counter).digest();
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}

async function login(actor, password, code) {
  const result = await api(loginPath, '', 'POST', { email: actor.email, password, code });
  assertStatus(result, 200, 'Login akun sintetis');
  return result.headers.get('set-cookie');
}

async function run() {
  let browser;
  const emails = [owner, other].map(({ email }) => `'${email}'`).join(',');
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, other].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
    }));
    const oldCode = previousCode(owner.secret);
    const fullCookie = await login(owner, owner.password, oldCode);
    const cookie = fullCookie.split(';')[0];
    const otherCookie = (await login(other, other.password, otp(other.secret))).split(';')[0];
    const ownID = query(`SELECT id FROM iam.accounts WHERE email='${owner.email}'`);
    const otherID = query(`SELECT id FROM iam.accounts WHERE email='${other.email}'`);

    assertStatus(await api(profilePath), 401, 'Profil anonim ditolak');
    assertStatus(await api(profilePath, cookie, 'PATCH', { full_name: 'Tes', account_id: otherID }), 400, 'Payload akun lain ditolak');
    assertStatus(await api(profilePath, cookie, 'PATCH', { full_name: 'Tes' }, 'https://example.invalid'), 403, 'Origin asing ditolak');
    const secondToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(secondToken).digest('hex');
    query(`INSERT INTO iam.sessions (account_id, token_hash, expires_at) VALUES ('${ownID}', decode('${tokenHash}', 'hex'), now()+interval '5 minutes')`);
    const secondCookie = '__Host-td_session=' + secondToken;
    assertStatus(await api(profilePath, secondCookie), 200, 'Sesi kedua aktif sebelum perubahan');

    const password = randomBytes(24).toString('hex');
    assertStatus(await api(passwordPath, cookie, 'POST', { current_password: owner.password, new_password: password, code: oldCode }), 403, 'TOTP digunakan ulang ditolak');
    assertStatus(await api(passwordPath, cookie, 'POST', { current_password: other.password, new_password: password, code: otp(owner.secret) }), 403, 'Kata sandi yang keliru ditolak');

    const { chromium } = require(resolve('.local/tools/r8-browser/node_modules/playwright-core'));
    browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
    const bootstrap = origin + '/__self_account_fixture';
    await page.route(bootstrap, (route) => route.fulfill({ status: 200, headers: { 'Set-Cookie': fullCookie }, body: '' }), { times: 1 });
    await page.goto(bootstrap);
    await page.goto(origin);
    const menu = page.locator('summary[aria-label="Akun"]');
    await menu.press('Enter');
    await page.getByRole('button', { name: 'Pengaturan akun saya', exact: true }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Pengaturan akun saya', exact: true });
    await dialog.getByLabel('Nama lengkap', { exact: true }).fill('Profil Sintetis');
    const phone = '081200005678';
    await dialog.getByLabel('Nomor kontak baru', { exact: false }).fill(phone);
    await dialog.getByRole('button', { name: 'Simpan profil' }).press('Enter');
    await dialog.getByText('Profil disimpan.', { exact: true }).waitFor();
    const profile = await api(profilePath, cookie);
    assertStatus(profile, 200, 'Profil milik sendiri tersimpan');
    assert.equal(profile.headers.get('cache-control'), 'no-store');
    assert.equal(profile.data.full_name, 'Profil Sintetis');
    assert.equal(profile.data.phone_masked, '0812****5678');
    assert.equal((await api(profilePath, otherCookie)).data.full_name, '');
    assert.equal(query(`SELECT phone='' AND phone_enc<>'' AND phone_blind<>'' FROM iam.account_profiles WHERE account_id='${ownID}'`), 't');
    assertStatus(await api(profilePath, cookie, 'PATCH', { full_name: 'Profil Diperbarui' }), 200, 'Perubahan nama tanpa mengganti kontak');
    assert.equal((await api(profilePath, cookie)).data.phone_masked, '0812****5678');
    assert.equal(await dialog.evaluate((node) => node.getBoundingClientRect().width <= innerWidth), true);

    await dialog.getByLabel('Kata sandi saat ini', { exact: true }).fill(owner.password);
    await dialog.getByLabel('Kata sandi baru', { exact: true }).fill(password);
    await dialog.getByLabel('Ulangi kata sandi baru', { exact: true }).fill(password);
    const step = Math.floor(Date.now() / 30000);
    await dialog.getByLabel('Kode autentikator', { exact: true }).fill(otp(owner.secret));
    await dialog.getByRole('button', { name: 'Ubah kata sandi', exact: true }).press('Enter');
    await dialog.getByText(/Kata sandi diperbarui/).waitFor();
    assertStatus(await api(profilePath, secondCookie), 401, 'Sesi perangkat lain dicabut');
    assertStatus(await api(profilePath, cookie), 200, 'Sesi sekarang tetap aktif');
    assertStatus(await api(profilePath, otherCookie), 200, 'Sesi akun lain tetap aktif');
    assert.equal(query(`SELECT count(*) FROM iam.self_account_events WHERE account_id='${ownID}' AND action='PASSWORD_CHANGE'`), '1');
    assert.equal(query(`SELECT count(*) FROM iam.self_account_events WHERE account_id='${ownID}' AND action='PROFILE_UPDATE'`), '2');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(await menu.evaluate((element) => element === document.activeElement), 'Fokus kembali ke menu Akun');
    console.log('PASS dialog keyboard 320px, isolasi sesi/akun, CSRF, profil tersimpan dan kontak terenkripsi');

    const next = (step + 1) * 30000 + 500;
    if (next > Date.now()) await sleep(next - Date.now());
    const freshCode = otp(owner.secret);
    assertStatus(await api(loginPath, '', 'POST', { email: owner.email, password: owner.password, code: freshCode }), 401, 'Kata sandi lama ditolak');
    await login(owner, password, freshCode);
    console.log('PASS TOTP sekali pakai, kata sandi baru, pencabutan sesi lain dan audit');
  } finally {
    if (browser) await browser.close();
    query(`DELETE FROM iam.accounts WHERE email IN (${emails})`);
  }
}

run().catch((error) => { console.error(error.message); process.exitCode = 1; });

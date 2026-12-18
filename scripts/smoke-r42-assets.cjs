const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query, origin } = require('./smoke-drafts.cjs');
const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
const { entity, other, unit1, unit2, foreignUnit } = fixture;
const [owner, editor, peer] = accounts;
const root = '/api/forms/entities/' + entity;
const scope = '?unit=' + unit1;
const route = (id, suffix = '') => root + '/drafts/' + id + suffix + scope;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let browser;

async function raw(path, cookie = '') {
  const response = await fetch(origin + path, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()), headers: response.headers };
}
async function make(title, fields) {
  const reply = await api(root + '/drafts' + scope, owner.cookie, 'POST', { title, fields });
  assertStatus(reply, 201, title);
  return reply.data;
}
async function action(form, name) {
  const current = (await api(route(form.id), owner.cookie)).data;
  const { workflow } = (await api(route(form.id, '/workflow'), owner.cookie)).data;
  const reply = await api(route(form.id, '/workflow/' + name), owner.cookie, 'POST', {
    revision: workflow.revision, draft_revision: current.revision, request_id: randomUUID(),
  });
  assertStatus(reply, 200, name);
  for (let i = 0; i < 60; i++) {
    const { workflow: state } = (await api(route(form.id, '/workflow'), owner.cookie)).data;
    if (!state.pending) return;
    await pause(300);
  }
  throw Error('ACK teknis belum efektif');
}
async function signature(form, snapshot, field, bytes, method = 'png') {
  const body = new FormData(); body.append('file', new Blob([bytes], { type: 'image/png' }), 'sintetis.png');
  const reply = await fetch(origin + '/api/respond/forms/' + form.id + '/attachments/' + field, {
    method: 'POST', body, headers: { Origin: origin, 'X-Intake-Ticket': snapshot.ticket, 'X-Signature-Method': method },
  });
  return { status: reply.status, data: await reply.json() };
}
async function submit(form, snapshot, answers, requestID = randomUUID()) {
  return api('/api/respond/forms/' + form.id + '/responses', '', 'POST', {
    ticket: snapshot.ticket, version: snapshot.version, version_hash: snapshot.version_hash, request_id: requestID, answers,
  });
}
async function media(form, bytes, user = owner, unit = unit1) {
  const reply = await fetch(origin + root + '/drafts/' + form.id + '/media?unit=' + unit, {
    method: 'POST', body: bytes, headers: { Cookie: user.cookie, Origin: origin, 'Content-Type': 'image/png' },
  });
  return { status: reply.status, data: await reply.json().catch(() => null) };
}
async function save(form, metadata) {
  const reply = await api(route(form.id), owner.cookie, 'PUT', { title: form.title, fields: form.fields, metadata, revision: form.revision });
  return reply;
}
async function grant(form, role) {
  const current = await api(route(form.id, '/access/' + editor.id), owner.cookie);
  assertStatus(await api(route(form.id, '/access/' + editor.id), owner.cookie, 'PUT', {
    revision: current.data.revision, access_role: role, grader: false,
  }), 200, 'grant ' + role);
}

async function main() {
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, editor, peer].map(({ email, password, secret }) => ({ email, password, totpSecret: base32(secret) })),
      entities: [{ id: entity, name: 'R4.2 Sintetis', category: 'GOVERNMENT' }, { id: other, name: 'R4.2 Asing', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit uji' }, { id: unit2, entityId: entity, name: 'Unit lain' },
        { id: foreignUnit, entityId: other, name: 'Unit asing' }],
      assignments: [owner, editor, peer].flatMap((user) => [
        { email: user.email, entityId: entity, role: 'ROLE_FORM_CREATOR' },
        { email: user.email, entityId: other, role: 'ROLE_FORM_CREATOR' },
      ]),
    }));
    for (const actor of [owner, editor, peer]) {
      const login = await loginFixture(actor); assertStatus(login, 200, 'login sintetis');
      actor.setCookie = login.headers.get('set-cookie');
      actor.cookie = actor.setCookie.split(';')[0];
      actor.id = query("SELECT id FROM iam.accounts WHERE email='" + actor.email + "'");
    }
    browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const generator = await browser.newPage();
    const generated = await generator.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 60;
      const context = canvas.getContext('2d');
      const empty = canvas.toDataURL('image/png').split(',')[1];
      context.strokeStyle = '#24362f'; context.lineWidth = 3;
      context.beginPath(); context.moveTo(14, 35); context.bezierCurveTo(45, 5, 60, 55, 125, 20); context.stroke();
      return { empty, ink: canvas.toDataURL('image/png').split(',')[1] };
    });
    await generator.close();
    const ink = Buffer.from(generated.ink, 'base64'), blank = Buffer.from(generated.empty, 'base64');
    const field = { id: randomUUID(), label: 'Tanda tangan sintetis', type: 'signature', required: true,
      config: { signature_methods: ['draw', 'png'] } };
    let form = await make('R4.2 Daftar Hadir Sintetis', [field]);
    const foreign = await make('R4.2 Pembanding', [field]);
    const denied = await media(form, ink, peer); assertStatus(denied, 404, 'nonpemilik media');
    assertStatus(await media(form, ink, owner, unit2), 404, 'unit lain media');
    await grant(form, 'VIEW'); assertStatus(await media(form, ink, editor), 404, 'VIEW upload ditolak');
    await grant(form, 'EDIT');
    const uploaded = await media(form, ink, editor); assertStatus(uploaded, 201, 'EDIT unggah media');
    const asset = uploaded.data.asset_id;
    const privatePath = route(form.id, '/media/' + asset);
    assertStatus(await raw(privatePath), 401, 'media privat anonim');
    assertStatus(await raw(privatePath, peer.cookie), 404, 'media nonkolaborator');
    assertStatus(await raw(route(foreign.id, '/media/' + asset), owner.cookie), 404, 'ID aset lintas formulir');
    assertStatus(await media(form, Buffer.from('<svg onload="alert(1)"/>')), 422, 'SVG ditolak');
    assertStatus(await media(form, Buffer.alloc(2 * 1024 * 1024 + 1)), 413, 'batas unggah editor');
    const publicPath = '/api/forms/published-media/' + form.id + '/' + asset;
    assertStatus(await raw(publicPath), 404, 'draf tidak menjadi aset publik');
    const layout = { sections: [{ id: randomUUID(), title: 'Bagian', items: [
      { id: field.id, kind: 'field' },
      { id: randomUUID(), kind: 'image', title: 'Gambar sintetis', media: { asset_id: asset, alt: 'Garis sintetis' } },
    ] }] };
    const metadata = { ...form.metadata, layout };
    const failed = await save(foreign, metadata); assertStatus(failed, 422, 'binding media formulir lain');
    const saved = await save(form, metadata);
    assertStatus(saved, 200, 'simpan metadata media: ' + (saved.data?.error || ''));
    form = saved.data;
    assertStatus(await raw(privatePath, editor.cookie), 200, 'EDIT membaca media');
    assertStatus(await raw(privatePath.replace(entity, other).replace(unit1, foreignUnit), owner.cookie), 404, 'entitas lain tidak dapat membaca media');
    await grant(form, 'NONE');
    assertStatus(await raw(privatePath, editor.cookie), 404, 'pencabutan sesi media');
    const duplicate = await api(route(form.id, '/duplicate'), owner.cookie, 'POST', {});
    assertStatus(duplicate, 201, 'duplikasi membawa aset berizin');
    assertStatus(await raw(route(duplicate.data.id, '/media/' + asset), owner.cookie), 200, 'media salinan mandiri');
    const templated = await api(route(form.id, '/templates'), owner.cookie, 'POST', {
      title: 'R4.2 Template Sintetis', description: 'Fixture sintetis', audience: 'PERSONAL', revision: form.revision,
    });
    assertStatus(templated, 201, 'simpan template beraset');
    const fromTemplate = await api(root + '/templates/' + templated.data.id + '/instantiate' + scope, owner.cookie, 'POST', {});
    assertStatus(fromTemplate, 201, 'gunakan template beraset');
    assertStatus(await raw(route(fromTemplate.data.id, '/media/' + asset), owner.cookie), 200, 'media template terikat salinan');
    await action(form, 'publish');
    assertStatus(await raw(publicPath), 200, 'media versi efektif');
    const response = await api('/api/respond/forms/' + form.id); assertStatus(response, 200, 'snapshot tanda tangan');
    const snap = response.data;
    assert.equal(snap.capabilities.signature, true);
    assertStatus(await signature(form, snap, field.id, blank), 422, 'tanda tangan kosong ditolak');
    assertStatus(await signature(form, snap, field.id, Buffer.from('PNG palsu')), 422, 'MIME tanda tangan');
    assertStatus(await signature(form, snap, field.id, ink, 'svg'), 422, 'metode asing ditolak');
    assertStatus(await signature(form, snap, field.id, Buffer.alloc(1048577)), 413, 'batas tanda tangan');
    const previous = await signature(form, snap, field.id, ink);
    assertStatus(previous, 201, 'siapkan tanda tangan pertama');
    const file = await signature(form, snap, field.id, ink); assertStatus(file, 201, 'PNG dipindai');
    assertStatus(await submit(form, snap, { [field.id]: { asset_id: previous.data.id } }), 422, 'staging lama diganti');
    const otherTicket = (await api('/api/respond/forms/' + form.id)).data;
    const answer = { [field.id]: { asset_id: file.data.id } };
    assertStatus(await submit(form, otherTicket, answer), 422, 'aset tiket lain ditolak');
    await action(foreign, 'publish');
    const foreignTicket = (await api('/api/respond/forms/' + foreign.id)).data;
    assertStatus(await submit(foreign, foreignTicket, answer), 422, 'aset lintas formulir ditolak walau ID isian sama');
    const requestID = randomUUID();
    const receipt = await submit(form, snap, answer, requestID); assertStatus(receipt, 201, 'submit tanda tangan atomik');
    const receivedAt = receipt.data.receipt.received_at;
    assert.match(receivedAt, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    assert.equal(query("SELECT (abs(extract(epoch FROM received_at - '" + receivedAt + "'::timestamptz)) < 0.001 AND abs(extract(epoch FROM now()-received_at)) < 30)::int FROM submission.responses WHERE form_id='" + form.id + "'"),
      '1', 'waktu tanda terima cocok dengan waktu server dan respons');
    assertStatus(await submit(form, snap, answer, requestID), 200, 'replay tanda terima');
    assertStatus(await submit(form, snap, answer), 422, 'aset tidak dipakai ulang');
    assert.equal(query("SELECT count(*) FROM submission.responses WHERE form_id='" + form.id + "'"), '1', 'submit gagal tidak meninggalkan respons');
    const downloadPath = route(form.id, '/responses/assets/' + file.data.id);
    assertStatus(await raw(downloadPath), 401, 'unduhan tanda tangan anonim');
    assertStatus(await raw(downloadPath, peer.cookie), 403, 'unduhan nonpemilik');
    assertStatus(await raw(downloadPath, owner.cookie), 200, 'pemilik mengunduh tanda tangan');
    assert.equal(query("SELECT count(*) FROM submission.asset_reads WHERE asset_id='" + file.data.id + "'"), '1', 'audit unduhan');
    const nextRevision = await save(form, { ...metadata, description: 'Revisi tanpa media lama',
      layout: { sections: [{ ...layout.sections[0], items: [layout.sections[0].items[0]] }] },
    });
    assertStatus(nextRevision, 200, 'sunting sesudah publikasi');
    assertStatus(await raw(publicPath), 200, 'media versi aktif tetap terbaca');
    const beforeRepublish = await signature(form, otherTicket, field.id, ink);
    assertStatus(beforeRepublish, 201, 'staging pada versi lama');
    await action(form, 'publish');
    const fresh = (await api('/api/respond/forms/' + form.id)).data;
    assert.equal(fresh.version, snap.version + 1);
    assertStatus(await submit(form, fresh, { [field.id]: { asset_id: beforeRepublish.data.id } }), 422, 'aset versi sebelumnya ditolak');
    assertStatus(await raw(publicPath), 404, 'aset versi sebelumnya tidak ikut publikasi baru');
    await action(form, 'close');
    assertStatus(await raw(publicPath), 404, 'tutup formulir mencabut akses media publik');
    console.log('PASS API R4.2: pemindaian, MIME/ukuran/kosong, izin/revokasi, binding media, salinan/template, signature satu sesi/satu respons, idempotensi, audit, dan versi efektif.');
    await browserCheck(fromTemplate.data, generated.ink);
  } finally {
    if (browser) await browser.close();
    const entities = "'" + entity + "','" + other + "'";
    const emails = [owner, editor, peer].map((actor) => "'" + actor.email + "'").join(',');
    query("BEGIN; DELETE FROM submission.form_gates WHERE entity_id IN(" + entities + "); DELETE FROM form_schema.templates WHERE entity_id IN(" + entities + "); DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email IN(" + emails + ")); DELETE FROM form_schema.drafts WHERE entity_id IN(" + entities + "); DELETE FROM iam.accounts WHERE email IN(" + emails + "); DELETE FROM iam.units WHERE entity_id IN(" + entities + "); DELETE FROM iam.entities WHERE id IN(" + entities + "); COMMIT;");
  }
}

async function browserCheck(openForm, ink) {
  // Satu viewport ponsel, tiga perangkat pointer pada kanvas yang sama.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Pindahkan sesi sintetis yang sudah berhasil MFA tanpa mengulang TOTP.
  const bootstrap = origin + '/__r42_test_session';
  await page.route(bootstrap, (route) => route.fulfill({ status: 200, headers: { 'Set-Cookie': owner.setCookie }, body: '' }), { times: 1 });
  await page.goto(bootstrap);
  await page.goto(origin + '/?r42=editor#' + new URLSearchParams({ entity, unit: unit1, draft: openForm.id, page: 'collection' }));
  await page.getByRole('group', { name: 'Toolbar penyusun', exact: true }).waitFor();
  const mediaInput = page.getByRole('button', { name: 'Unggah gambar', exact: true }).filter({ visible: true }).first();
  await mediaInput.scrollIntoViewIfNeeded();
  const chooser = page.waitForEvent('filechooser');
  const uploadComplete = page.waitForResponse((reply) => reply.url().includes('/media?') && reply.request().method() === 'POST' && reply.status() === 201);
  await mediaInput.focus(); await page.keyboard.press('Enter');
  await (await chooser).setFiles({ name: 'sintetis.png', mimeType: 'image/png', buffer: Buffer.from(ink, 'base64') });
  const newMedia = await (await uploadComplete).json();
  await page.getByRole('img', { name: 'Garis sintetis' }).first().waitFor();
  await page.getByText(/Revisi 2 · Tersimpan|Revisi 3 · Tersimpan/).first().waitFor();
  const saved = await api(route(openForm.id), owner.cookie);
  assert.equal(saved.data.metadata.layout.sections[0].items[1].media.asset_id, newMedia.asset_id, 'unggah dari UI tersimpan pada revisi');
  await action(openForm, 'publish');
  const participant = await browser.newPage({ viewport: { width: 390, height: 844 } });
  participant.setDefaultTimeout(10000);
  participant.on('pageerror', (error) => errors.push(error.message));
  await participant.goto(origin + '/f/' + openForm.id);
  const canvas = participant.getByRole('img', { name: 'Bidang tanda tangan', exact: true });
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  await participant.mouse.move(box.x + 15, box.y + 20); await participant.mouse.down();
  await participant.mouse.move(box.x + 95, box.y + 40, { steps: 7 }); await participant.mouse.up();
  const captured = await canvas.evaluate((node) => node.toDataURL());
  await participant.setViewportSize({ width: 430, height: 844 });
  assert.equal(await canvas.evaluate((node) => node.toDataURL()), captured, 'resize mempertahankan kanvas');
  await participant.getByRole('button', { name: 'Gunakan tanda tangan', exact: true }).click();
  await participant.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor();
  await participant.getByRole('button', { name: 'Hapus tanda tangan', exact: true }).click();
  await participant.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor({ state: 'hidden' });
  const cdp = await participant.context().newCDPSession(participant);
  await canvas.scrollIntoViewIfNeeded();
  const area = await canvas.boundingBox();
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: area.x + 10, y: area.y + 15, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: area.x + 70, y: area.y + 30, button: 'left', buttons: 1, pointerType: 'pen' });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: area.x + 70, y: area.y + 30, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen' });
  await participant.getByRole('button', { name: 'Gunakan tanda tangan', exact: true }).click();
  await participant.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor();
  await participant.getByRole('button', { name: 'Hapus tanda tangan', exact: true }).click();
  await participant.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor({ state: 'hidden' });
  await canvas.scrollIntoViewIfNeeded();
  const touchArea = await canvas.boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchArea.x + 10, y: touchArea.y + 15 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchArea.x + 90, y: touchArea.y + 35 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await participant.getByRole('button', { name: 'Gunakan tanda tangan', exact: true }).click();
  await participant.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor();
  await participant.getByRole('button', { name: 'Hapus tanda tangan', exact: true }).click();
  const pngInput = participant.getByLabel('Pilih PNG tanda tangan', { exact: true });
  const pngChooser = participant.waitForEvent('filechooser');
  await pngInput.focus(); await participant.keyboard.press('Enter');
  await (await pngChooser).setFiles({ name: 'sintetis.png', mimeType: 'image/png', buffer: Buffer.from(ink, 'base64') });
  await participant.getByText('Tanda tangan siap dikirim bersama jawaban.', { exact: true }).waitFor();
  await participant.getByRole('button', { name: 'Kirim jawaban', exact: true }).focus();
  await participant.keyboard.press('Enter');
  await participant.getByRole('heading', { name: 'Jawaban telah diterima', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await cdp.detach();
  console.log('PASS UI R4.2: unggah media lewat keyboard, mouse/pen/touch, resize, hapus/unggah PNG alternatif, dan tanda terima peserta pada ponsel.');
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; });

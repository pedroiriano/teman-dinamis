const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { accounts, api, assertStatus, base32, compose, fixture, loginFixture, query, origin } = require('./smoke-drafts.cjs');
const [owner, peer] = accounts;
const { entity, unit1, unit2, other, foreignUnit } = fixture;
const root = '/api/forms/entities/' + entity + '/drafts';
const route = (id = '', suffix = '', unit = unit1) => root + (id ? '/' + id : '') + suffix + '?unit=' + unit;
const respondent = (id) => '/api/respond/forms/' + id;
const field = { id: randomUUID(), type: 'text_short', label: 'Jawaban sintetis', required: true };
const uiOnly = process.argv.includes('--ui-only');
let stopped = false;
let browser;

async function waitFor(check, label, timeout = 36000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  throw Error(label);
}
async function publish(form, name, settings) {
  const state = await api(route(form.id, '/workflow'), owner.cookie);
  assertStatus(state, 200, 'workflow');
  const changed = await api(route(form.id, '/workflow/' + name), owner.cookie, 'POST', {
    revision: state.data.workflow.revision, draft_revision: form.revision, request_id: randomUUID(), ...(settings && { settings }),
  });
  assertStatus(changed, 200, name);
  if (name !== 'configure') await waitFor(async () => !(await api(route(form.id, '/workflow'), owner.cookie)).data.workflow.pending, 'publikasi belum efektif');
}
async function events(path, actor = owner, cursor = '') {
  const headers = {};
  if (actor) headers.Cookie = actor.cookie;
  if (cursor) headers['Last-Event-ID'] = cursor;
  const response = await fetch(origin + path, { headers, signal: AbortSignal.timeout(18000) });
  const body = await response.text();
  const lines = body.split('\n').filter((line) => line.startsWith('data: '));
  return {
    status: response.status, cache: response.headers.get('cache-control'), mime: response.headers.get('content-type'),
    list: lines.map((line) => JSON.parse(line.slice(6))), heartbeat: body.includes(': heartbeat'),
  };
}
const resumeConsumer = () => {
  compose(['up', '-d', '--no-deps', '--wait', 'notification-audit-service']);
  stopped = false;
};

async function main() {
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [owner, peer].map((actor) => ({ email: actor.email, password: actor.password, totpSecret: base32(actor.secret) })),
      entities: [{ id: entity, name: 'R4.4 Sintetis', category: 'GOVERNMENT' },
        { id: other, name: 'R4.4 Entitas Pembanding', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Unit Uji' }, { id: unit2, entityId: entity, name: 'Unit Pembanding' },
        { id: foreignUnit, entityId: other, name: 'Unit Entitas Pembanding' }],
      assignments: [owner, peer].flatMap((actor) => [
        { email: actor.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }, { email: actor.email, entityId: other, role: 'ROLE_FORM_CREATOR' },
      ]),
    }));
    for (const actor of [owner, peer]) {
      const login = await loginFixture(actor);
      assertStatus(login, 200, 'MFA sintetis');
      actor.fullCookie = login.headers.get('set-cookie');
      actor.cookie = actor.fullCookie.split(';')[0];
      actor.id = query("SELECT id FROM iam.accounts WHERE email='" + actor.email + "'");
    }
    const created = await api(route(), owner.cookie, 'POST', { title: 'R4.4 Sintetis', fields: [field] });
    assertStatus(created, 201, 'buat draf');
    const form = created.data, id = form.id, filter = "form_id='" + id + "' AND entity_id='" + entity + "'";
    await publish(form, 'configure', { access_mode: 'PUBLIC', indexable: false, allow_response_edit: true, timezone: 'Asia/Jakarta' });
    await publish(form, 'publish');
    if (!uiOnly) {
      const grant = await api(route(id, '/access/' + peer.id), owner.cookie);
      assertStatus(await api(route(id, '/access/' + peer.id), owner.cookie, 'PUT', {
        revision: grant.data.revision, access_role: 'VIEW', grader: false,
      }), 200, 'beri VIEW pembanding');
      const stream = route(id, '/notifications/stream'), webhook = route(id, '/notifications/webhook');
      assertStatus(await events(stream, null), 401, 'SSE anonim');
      assertStatus(await events(stream, peer), 403, 'SSE VIEW');
      assertStatus(await events(route(id, '/notifications/stream', unit2)), 403, 'SSE lintas unit');
      assertStatus(await events(stream.replace(entity, other).replace(unit1, foreignUnit)), 403, 'SSE lintas entitas');
      assertStatus(await api(webhook, peer.cookie, 'PUT', { target: '', revision: 0 }), 403, 'pengaturan nonpemilik');
      assertStatus(await api(webhook, owner.cookie, 'PUT', { target: 'alamat-tidak-terdaftar', revision: 0 }), 400, 'hanya tujuan operator');
      const original = await api(webhook, owner.cookie);
      assertStatus(original, 200, 'pemilik membaca pengaturan');
      assert.deepEqual(original.data.targets, [], 'fixture mengharuskan daftar target kosong pada stack pengujian');
      // Baris sintetis tanpa tujuan terdaftar menyimulasikan operator yang
      // telah menarik tujuan. Worker harus mengantrekan lalu membatalkan.
      query("INSERT INTO notification.subscriptions(form_id,entity_id,unit_id,target,revision,changed_at) VALUES('" +
        id + "','" + entity + "','" + unit1 + "','qa-disabled-target',1,now()-interval '1 minute')");
      compose(['stop', 'notification-audit-service']);
      stopped = true;
    }
    const snapshot = (await api(respondent(id))).data;
    const input = { request_id: randomUUID(), ticket: snapshot.ticket, version: snapshot.version,
      version_hash: snapshot.version_hash, answers: { [field.id]: 'Jawaban sintetis privat' } };
    const reply = await api(respondent(id) + '/responses', '', 'POST', input);
    assertStatus(reply, 201, 'submit respons');
    if (!uiOnly) assertStatus(await api(respondent(id) + '/responses', '', 'POST', input), 200, 'replay submit');
    const edit = { edit_token: reply.data.edit_token, request_id: randomUUID(), revision: 1, answers: { [field.id]: 'Jawaban privat disunting' } };
    assertStatus(await api(respondent(id) + '/edit', '', 'POST', edit), 200, 'edit respons');
    if (!uiOnly) assertStatus(await api(respondent(id) + '/edit', '', 'POST', edit), 200, 'replay edit');
    if (!uiOnly) {
      assert.equal(query('SELECT count(*) FROM submission.response_outbox WHERE ' + filter + ' AND delivered_at IS NULL'), '2');
      resumeConsumer();
      await waitFor(() => query('SELECT count(*) FROM submission.response_outbox WHERE ' + filter + ' AND delivered_at IS NOT NULL') === '2', 'ACK outbox setelah pemulihan');
      await waitFor(() => query("SELECT count(*) FROM notification.deliveries WHERE " + filter + " AND state='CANCELLED'") === '2', 'tujuan yang ditarik harus dibatalkan');
      const first = await events(stream);
      assertStatus(first, 200, 'SSE pemilik');
      assert.match(first.mime, /text\/event-stream/);
      assert.match(first.cache, /no-store/);
      assert.equal(first.list.length, 2);
      assert(first.list.every((entry) => entry.form_id === id && entry.entity_id === entity && entry.unit_id === unit1));
      assert(!JSON.stringify(first.list).includes('Jawaban privat'));
      const firstID = first.list[0].id;
      assert.deepEqual((await events(stream, owner, firstID)).list, first.list.slice(1), 'reconnect dari Last-Event-ID');
      assertStatus(await events(stream, owner, randomUUID()), 400, 'kursor asing ditolak');
      query('UPDATE submission.response_outbox SET delivered_at=NULL,next_attempt=now() WHERE ' + filter);
      await waitFor(() => query('SELECT count(*) FROM submission.response_outbox WHERE ' + filter + ' AND delivered_at IS NOT NULL AND attempts>1') === '2', 'ACK replay transport');
      assert.equal(query('SELECT count(*) FROM notification.events WHERE ' + filter), '2');
      assert.equal(query('SELECT count(*) FROM notification.deliveries WHERE ' + filter), '2');
      assertStatus(await api(webhook, owner.cookie, 'PUT', { target: '', revision: 0 }), 409, 'revisi konfigurasi usang');
      assertStatus(await api(webhook, owner.cookie, 'PUT', { target: '', revision: 1 }), 200, 'pemilik menonaktifkan webhook');
      assert.equal(query("SELECT count(*) FROM notification.subscription_audit WHERE " + filter + " AND actor_id='" + owner.id + "'"), '1');
      console.log('PASS outbox saat consumer mati, pemulihan, replay dua event tanpa duplikasi, audit webhook, SSE, dan isolasi sesi/formulir/unit/entitas.');
    }
    if (!process.argv.includes('--api-only')) await verifyBrowser(form);
  } finally {
    if (stopped) resumeConsumer();
    if (browser) await browser.close();
    const emails = [owner, peer].map((actor) => "'" + actor.email + "'").join(',');
    const scope = "entity_id='" + entity + "'";
    query("BEGIN; DELETE FROM notification.deliveries WHERE " + scope + "; DELETE FROM notification.subscription_audit WHERE " + scope +
      "; DELETE FROM notification.subscriptions WHERE " + scope + "; DELETE FROM notification.events WHERE " + scope +
      "; DELETE FROM submission.form_gates WHERE " + scope + "; DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email IN(" +
      emails + ")); DELETE FROM form_schema.drafts WHERE " + scope + "; DELETE FROM iam.accounts WHERE email IN(" + emails +
      "); DELETE FROM iam.units WHERE entity_id IN('" + entity + "','" + other + "'); DELETE FROM iam.entities WHERE id IN('" + entity + "','" + other + "'); COMMIT;");
  }
}

async function verifyBrowser(form) {
  const { chromium } = require(process.env.TD_PLAYWRIGHT || 'playwright');
  browser = await chromium.launch({ headless: true, executablePath: process.env.TD_BROWSER_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const bootstrap = origin + '/__r44_session';
  await page.route(bootstrap, (route) => route.fulfill({ status: 200, headers: { 'Set-Cookie': owner.fullCookie }, body: '' }), { times: 1 });
  await page.goto(bootstrap);
  await page.goto(origin + '/?r44=editor#' + new URLSearchParams({ entity, unit: unit1, draft: form.id, page: 'collection', tab: 'responses' }));
  await page.getByText('Aktivitas dan webhook', { exact: true }).press('Enter');
  const list = page.getByRole('list', { name: 'Aktivitas terbaru' });
  await list.getByText('Respons diterima', { exact: true }).waitFor();
  await list.getByText('Respons disunting peserta', { exact: true }).waitFor();
  assert(!await list.getByText('Jawaban privat disunting').count());
  await page.getByLabel('Tujuan webhook', { exact: true }).waitFor();
  await page.getByText('Menunggu 0 · Terkirim 0 · Gagal 0 · Dibatalkan ' + (uiOnly ? 0 : 2), { exact: true }).waitFor();
  const snapshot = (await api(respondent(form.id))).data;
  assertStatus(await api(respondent(form.id) + '/responses', '', 'POST', { request_id: randomUUID(), ticket: snapshot.ticket,
    version: snapshot.version, version_hash: snapshot.version_hash, answers: { [field.id]: 'Respons baru' } }), 201, 'respons untuk pembaruan langsung');
  await waitFor(async () => await list.getByText('Respons diterima', { exact: true }).count() === 2, 'notifikasi langsung belum muncul', 15000);
  console.log('PASS ponsel: panel dibuka lewat keyboard dan respons baru muncul lewat SSE tanpa memuat ulang halaman.');
}

main().catch((error) => { console.error(error.stack); process.exitCode = 1; });

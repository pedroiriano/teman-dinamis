const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { accounts, fixture, api, compose, query, base32, loginFixture, assertStatus, origin } = require('./smoke-drafts.cjs');

const [owner] = accounts;
const { entity, unit1 } = fixture;
const field = { id: randomUUID(), type: 'text_short', label: 'Usulan tempat', required: true };
const draftPath = (id = '', suffix = '') => `/api/forms/entities/${entity}/drafts${id ? '/' + id : ''}${suffix}?unit=${unit1}`;
const participantPath = (id) => `/api/respond/forms/${id}`;
const mode = process.argv[2];

async function workflow(id, action, settings) {
  const draft = await api(draftPath(id), owner.cookie);
  assertStatus(draft, 200, 'baca draf R8');
  const current = await api(draftPath(id, '/workflow'), owner.cookie);
  assertStatus(current, 200, 'baca workflow R8');
  assertStatus(await api(draftPath(id, '/workflow/' + action), owner.cookie, 'POST', {
    revision: current.data.workflow.revision,
    draft_revision: draft.data.revision,
    request_id: randomUUID(),
    ...(settings && { settings }),
  }), 200, action);
  if (action === 'configure') return;
  for (let i = 0; i < 60; i++) {
    const result = await api(draftPath(id, '/workflow'), owner.cookie);
    if (result.status === 200 && !result.data.workflow.pending) return;
    await sleep(500);
  }
  throw new Error('ACK publikasi belum efektif');
}

async function document(path) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(6000) });
  return { status: response.status, headers: response.headers, html: await response.text() };
}

function assertUnindexed(page, name) {
  assert.match(page.headers.get('cache-control') || '', /no-store/, name);
  assert.match(page.headers.get('x-robots-tag') || '', /noindex/, name);
  assert.doesNotMatch(page.html, /rel="canonical"|Judul privat sintetis|Usulan tempat/, name);
}

function assertFormAction(page, name) {
  const policy = page.headers.get('content-security-policy') ?? '';
  assert.match(policy, /(?:^|;)\s*form-action 'self'(?:;|$)/, name);
  return policy;
}

async function checkSEO(id) {
  const url = '/f/' + id;
  await workflow(id, 'publish');
  const unindexed = await document(url);
  assertUnindexed(unindexed, 'PUBLIC tanpa opt-in');
  assertFormAction(unindexed, url);
  const settings = { access_mode: 'PUBLIC', timezone: 'Asia/Jakarta', indexable: true,
    embed_origins: ['https://portal.example.invalid'] };
  await workflow(id, 'configure', settings);
  assertUnindexed(await document(url), 'pengaturan belum diterbitkan');
  await workflow(id, 'publish');
  const indexable = await document(url);
  assert.equal(indexable.status, 200);
  assert.equal(indexable.headers.get('x-robots-tag'), null);
  assert.match(indexable.headers.get('cache-control'), /no-store/);
  assert.ok(indexable.html.includes(`rel="canonical" href="${origin}${url}"`));
  assert.match(indexable.html, /<h1>Formulir layanan Pemerintah Kota Depok<\/h1>/);
  assert.doesNotMatch(indexable.html, /Judul privat sintetis|Usulan tempat/);
  assertFormAction(indexable, url);
  const embedded = await document(url + '?embed=1');
  assert.equal(embedded.status, 200);
  assert.match(assertFormAction(embedded, 'sematan'), /(?:^|;)\s*frame-ancestors 'self' https:\/\/portal\.example\.invalid(?:;|$)/);
  assert.ok((await document('/sitemap.xml')).html.includes(origin + url));
  assertUnindexed(await document(url + '?token=sintetis'), 'query peserta');
  assertUnindexed(await document('/result/' + id), 'hasil');
  assertUnindexed(await document('/'), 'ruang kerja');
  for (const path of ['/', '/robots.txt', '/result/' + id, '/verify/' + 'a'.repeat(24)]) {
    assert.match(assertFormAction(await document(path), path), /(?:^|;)\s*frame-ancestors 'none'(?:;|$)/, path);
  }
  console.log('PASS CSP form-action pada ruang kerja, robots, peserta, sematan, hasil dan verifikasi');
  assert.equal((await document('/api/respond/internal/seo/' + id)).status, 404);
  await workflow(id, 'configure', { ...settings, indexable: false, access_mode: 'TOKEN' });
  await workflow(id, 'publish');
  assertUnindexed(await document(url), 'TOKEN setelah ACK');
  assert.ok(!(await document('/sitemap.xml')).html.includes(origin + url));
  assertStatus(await api(participantPath(id)), 404, 'snapshot TOKEN tanpa undangan');
  await workflow(id, 'configure', { ...settings, indexable: false });
  await workflow(id, 'publish');
  console.log('PASS HTML awal, canonical, sitemap, opt-in efektif, noindex/no-store dan privatisasi URL');
}

async function checkBrowser(id) {
  const tools = resolve('.local/tools/r8-browser/node_modules');
  const { chromium } = require(resolve(tools, 'playwright-core'));
  const { AxeBuilder } = require(resolve(tools, '@axe-core/playwright'));
  const browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE, headless: true });
  try {
    const workspace = await browser.newContext({ viewport: { width: 320, height: 800 } });
    const page = await workspace.newPage();
    page.setDefaultTimeout(10000);
    const findings = [];
    async function audit(target, label) {
      const size = await target.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
      if (size.content > size.viewport + 1) findings.push(`${label}: reflow ${size.content}/${size.viewport}px`);
      const result = await new AxeBuilder({ page: target }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      for (const issue of result.violations) {
        findings.push(`${label}: ${issue.id} ${issue.nodes.map((node) => node.target.join(' ')).join(', ')}`);
      }
    }

    await page.goto(origin);
    await page.getByRole('button', { name: 'Masuk', exact: true }).waitFor();
    await audit(page, 'login');
    const bootstrap = origin + '/__r8_session';
    await page.route(bootstrap, (route) => route.fulfill({ status: 200, headers: { 'Set-Cookie': owner.fullCookie }, body: '' }), { times: 1 });
    await page.goto(bootstrap);
    await page.goto(origin + '/#' + new URLSearchParams({ entity, unit: unit1, draft: id, page: 'collection' }));
    await page.getByRole('tab', { name: 'Pertanyaan', exact: true }).waitFor();
    await audit(page, 'penyusun');

    const respondent = await browser.newContext({ viewport: { width: 320, height: 800 } });
    const participant = await respondent.newPage();
    await participant.goto(origin + '/f/' + id);
    const answer = participant.getByRole('textbox', { name: /Usulan tempat/ });
    await answer.waitFor();
    assert.match(await participant.locator('body').ariaSnapshot(), /textbox.*Usulan tempat/);
    await audit(participant, 'peserta');
    for (let i = 0; i < 12 && !(await answer.evaluate((element) => document.activeElement === element)); i++) {
      await participant.keyboard.press('Tab');
    }
    assert.ok(await answer.evaluate((element) => document.activeElement === element), 'urutan Tab mencapai isian');
    await participant.keyboard.type('Saran lokasi sintetis');
    assert.equal(await answer.inputValue(), 'Saran lokasi sintetis');
    await participant.setViewportSize({ width: 640, height: 800 });
    const cdp = await participant.context().newCDPSession(participant);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    assert.equal(await participant.evaluate(() => visualViewport.scale), 2);
    assert.ok(await answer.isVisible());
    console.log('PASS keyboard peserta, nama aksesibel isian, dan simulasi pembesaran 2×');
    assert.deepEqual(findings, [], 'Temuan audit 320px dan axe');
    console.log('PASS axe dan reflow 320px pada login, penyusun, dan peserta');
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await respondent.setOffline(true);
    await participant.getByRole('button', { name: 'Kirim jawaban', exact: true }).press('Enter');
    await participant.getByText(/Isian tersimpan lokal di browser/).waitFor();
    assert.equal(query(`SELECT count(*) FROM submission.intake_ledger WHERE form_id='${id}'`), '0');
    await respondent.setOffline(false);
    await participant.getByRole('button', { name: 'Kirim ulang ke server', exact: true }).press('Enter');
    await participant.getByRole('heading', { name: 'Jawaban telah diterima', exact: true }).waitFor();
    assert.equal(query(`SELECT count(*) FROM submission.intake_ledger WHERE form_id='${id}'`), '1');
    console.log('PASS offline peserta membedakan simpan lokal dan receipt, satu commit setelah koneksi pulih');
  } finally {
    await browser.close();
  }
}

async function checkLoad(id) {
  await workflow(id, 'publish');
  const snapshot = await api(participantPath(id));
  assertStatus(snapshot, 200, 'tiket uji beban');
  const payloads = Array.from({ length: 60 }, () => ({
    request_id: randomUUID(), ticket: snapshot.data.ticket, version: snapshot.data.version,
    version_hash: snapshot.data.version_hash, answers: { [field.id]: 'Uji sintetis' },
  }));
  const started = performance.now();
  const attempts = await Promise.all(payloads.map(async (payload, index) => {
    await sleep(index * 167);
    const time = performance.now();
    const response = await api(participantPath(id) + '/responses', '', 'POST', payload);
    return { ms: performance.now() - time, status: response.status, id: response.data?.receipt?.id };
  }));
  const seconds = (performance.now() - started) / 1000;
  const times = attempts.map(({ ms }) => ms).sort((x, y) => x - y);
  const status = Object.fromEntries([...new Set(attempts.map((row) => row.status))].map((code) => [code, attempts.filter((row) => row.status === code).length]));
  const commits = query(`SELECT count(*) FROM submission.intake_ledger WHERE form_id='${id}'`);
  console.log(JSON.stringify({ requests: attempts.length, status, commits: Number(commits),
    throughput: Number((attempts.length / seconds).toFixed(2)), p95Ms: Math.round(times[56]), p99Ms: Math.round(times[59]),
    payloadBytes: Buffer.byteLength(JSON.stringify(payloads[0])) }));
  assert.ok(attempts.every((row) => row.status === 201));
  assert.equal(new Set(attempts.map((row) => row.id)).size, 60);
  assert.equal(commits, '60');
  const retry = await api(participantPath(id) + '/responses', '', 'POST', payloads[0]);
  assertStatus(retry, 200, 'retry idempoten setelah beban');
  assert.equal(retry.data.receipt.id, attempts[0].id);
  console.log('PASS 60 commit unik dan retry mengembalikan receipt yang sama');

  const burst = await Promise.all(Array.from({ length: 36 }, () => api(participantPath(id) + '/responses', '', 'POST', {
    ...payloads[0], request_id: randomUUID(),
  })));
  const allowed = burst.filter((response) => response.status === 201);
  const limited = burst.filter((response) => response.status === 429);
  assert.ok(allowed.length > 0 && limited.length > 0, 'burst mengaktifkan pembatas laju');
  assert.equal(allowed.length + limited.length, burst.length);
  assert.equal(query(`SELECT count(*) FROM submission.intake_ledger WHERE form_id='${id}'`), String(60 + allowed.length));
  console.log(`PASS burst: HTTP 201=${allowed.length}, 429=${limited.length}, commit sesuai jumlah HTTP 201`);
}

async function main() {
  assert.ok(['--access', '--load'].includes(mode));
  let failure;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'R8 sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'R8 sintetis' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }],
    }));
    const login = await loginFixture(owner);
    assertStatus(login, 200, 'login akun sintetis');
    owner.fullCookie = login.headers.get('set-cookie');
    owner.cookie = owner.fullCookie.split(';')[0];
    const created = await api(draftPath(), owner.cookie, 'POST', { title: 'Judul privat sintetis', fields: [field] });
    assertStatus(created, 201, 'buat formulir sintetis');
    if (mode === '--load') await checkLoad(created.data.id);
    else {
      await checkSEO(created.data.id);
      await checkBrowser(created.data.id);
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    const scope = `entity_id='${entity}'`;
    try { query(`BEGIN;
      DELETE FROM submission.responses WHERE ${scope};
      DELETE FROM submission.form_gates WHERE ${scope};
      DELETE FROM notification.deliveries WHERE ${scope};
      DELETE FROM notification.events WHERE ${scope};
      DELETE FROM analytics.form_daily_aggregates WHERE ${scope};
      DELETE FROM analytics.processed_events WHERE ${scope};
      DELETE FROM form_schema.drafts WHERE ${scope};
      DELETE FROM form_schema.collection_preferences WHERE actor_id IN(SELECT id FROM iam.accounts WHERE email='${owner.email}');
      DELETE FROM iam.assignments WHERE ${scope};
      DELETE FROM iam.role_definitions WHERE ${scope};
      DELETE FROM iam.rbac_audit_logs WHERE ${scope};
      DELETE FROM iam.accounts WHERE email='${owner.email}';
      DELETE FROM iam.units WHERE ${scope};
      DELETE FROM iam.entities WHERE id='${entity}'; COMMIT;`); }
    catch (error) {
      if (!failure) throw error;
      console.error('Pembersihan fixture R8 gagal untuk entitas ' + entity);
    }
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

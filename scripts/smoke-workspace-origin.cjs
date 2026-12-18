const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { accounts, base32, compose, fixture, origin, query } = require('./smoke-drafts.cjs');
const { loginBrowser } = require('./lib/browser-fixture.cjs');

const canonical = new URL(origin);
const alias = new URL(canonical);
alias.hostname = 'localhost';
const login = '/api/iam/login';

async function post(base, path, requestOrigin) {
  return fetch(base.origin + path, {
    method: 'POST', body: '{}', signal: AbortSignal.timeout(5_000),
    headers: { 'Content-Type': 'application/json', ...(requestOrigin && { Origin: requestOrigin }) },
  });
}

async function main() {
  const [owner] = accounts;
  const { entity, unit1 } = fixture;
  const { chromium } = require(resolve('.local/tools/r8-browser/node_modules/playwright-core'));
  let browser;
  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [{ email: owner.email, password: owner.password, totpSecret: base32(owner.secret) }],
      entities: [{ id: entity, name: 'Origin sintetis', category: 'GOVERNMENT' }],
      units: [{ id: unit1, entityId: entity, name: 'Origin sintetis' }],
      assignments: [{ email: owner.email, entityId: entity, role: 'ROLE_FORM_CREATOR' }],
    }));
    browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
    const page = await browser.newPage();
    await page.goto(alias.origin);
    await loginBrowser(page, owner);
    const result = await page.evaluate(async ({ entity, unit1 }) => {
      const session = await fetch('/api/iam/session');
      const draft = await fetch(`/api/forms/entities/${entity}/drafts?unit=${unit1}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Draf uji origin', field: { type: 'text_short', label: 'Uji sintetis' } }),
      });
      return [session.status, draft.status];
    }, { entity, unit1 });
    assert.deepEqual(result, [200, 201], 'localhost: sesi browser bertahan dan draf bisa dibuat');
    console.log('PASS localhost: login MFA, cookie sesi, dan penyimpanan draf di Edge');

    const responses = `/api/respond/forms/${randomUUID()}/responses`;
    assert.equal((await post(alias, responses, alias.origin)).status, 400, 'localhost: validasi peserta dicapai');
    assert.equal((await post(canonical, login, canonical.origin)).status, 400, 'origin kanonis tetap diterima');
    assert.equal((await post(alias, login, canonical.origin)).status, 403, 'cross-origin IP ke localhost ditolak');
    assert.equal((await post(canonical, login, alias.origin)).status, 403, 'cross-origin localhost ke IP ditolak');
    assert.equal((await post(alias, login, `http://localhost:${alias.port === '9' ? '8' : '9'}`)).status, 403, 'port lain ditolak');
    assert.equal((await post(alias, login, 'https://example.invalid')).status, 403, 'origin luar ditolak');
    assert.equal((await post(alias, login)).status, 403, 'permintaan tanpa origin ditolak');
    console.log('PASS endpoint peserta menerima origin lokal dan pengamanan lintas origin tetap berlaku');
  } finally {
    await browser?.close();
    query(`BEGIN;
      DELETE FROM form_schema.drafts WHERE entity_id='${entity}';
      DELETE FROM iam.rbac_audit_logs WHERE entity_id='${entity}';
      DELETE FROM iam.accounts WHERE email='${owner.email}';
      DELETE FROM iam.units WHERE entity_id='${entity}';
      DELETE FROM iam.entities WHERE id='${entity}';
      COMMIT;`);
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });

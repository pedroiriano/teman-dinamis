const assert = require('node:assert/strict');
const { createHmac, randomBytes, randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { api, assertStatus, base32, compose, origin, query } = require('./smoke-drafts.cjs');

function decodeBase32(str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 255);
    }
  }
  return Buffer.from(out);
}

function totpFromBase32(secretBase32, stepOffset = 0) {
  const secret = decodeBase32(secretBase32);
  const step = Math.floor(Date.now() / 30000) + stepOffset;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(code).padStart(6, '0');
}

async function loginWithBase32(email, password, secretBase32) {
  const response = await fetch(origin + '/api/iam/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email, password, code: totpFromBase32(secretBase32) }),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, headers: response.headers, data };
}

async function main() {
  const run = randomBytes(4).toString('hex');
  const entityA = randomUUID();
  const entityB = randomUUID();
  const legacyUnitA = randomUUID();
  const unitB = randomUUID();
  const mkAcc = (role) => ({
    email: `rbac-${role}-${run}@example.invalid`,
    password: `RbacSandi!${run}99`,
    secret: base32(randomBytes(20)),
  });
  const superAdminA = mkAcc('sa');
  const unitMgrA = mkAcc('um');
  const creatorA = mkAcc('cr');
  const ownerB = mkAcc('ob');
  const createdEmail = `rbac-baru-${run}@example.invalid`;
  const createdPwd = `RbacBaru!${run}88`;
  let browser;

  try {
    compose(['run', '--rm', '-T', '--no-deps', 'iam-admin'], JSON.stringify({
      accounts: [superAdminA, unitMgrA, creatorA, ownerB].map((a) => ({ email: a.email, password: a.password, totpSecret: a.secret })),
      entities: [
        { id: entityA, name: 'RBAC Instansi A ' + run, category: 'GOVERNMENT' },
        { id: entityB, name: 'RBAC Instansi B ' + run, category: 'ORGANIZATION' },
      ],
      units: [
        { id: legacyUnitA, entityId: entityA, name: 'Unit Bawaan A' },
        { id: unitB, entityId: entityB, name: 'Unit Bawaan B' },
      ],
      assignments: [
        { email: superAdminA.email, entityId: entityA, role: 'ROLE_SUPER_ADMIN' },
        { email: creatorA.email, entityId: entityA, unitId: legacyUnitA, role: 'ROLE_FORM_CREATOR' },
        { email: ownerB.email, entityId: entityB, role: 'ROLE_ENTITY_OWNER' },
        { email: unitMgrA.email, entityId: entityA, unitId: legacyUnitA, role: 'ROLE_FORM_CREATOR' },
      ],
    }));

    for (const acc of [superAdminA, unitMgrA, creatorA, ownerB]) {
      const login = await loginWithBase32(acc.email, acc.password, acc.secret);
      assertStatus(login, 200, 'login ' + acc.email);
      acc.cookie = login.headers.get('set-cookie').split(';')[0];
      acc.fullCookie = login.headers.get('set-cookie');
      acc.id = query(`SELECT id FROM iam.accounts WHERE email='${acc.email}'`).trim();
    }

    const baseA = `/api/iam/entities/${entityA}/rbac`;

    // 1. Kompatibilitas lama & isolasi izin / lintas tenant
    const creatorAccess = await api(`/api/iam/entities/${entityA}/access?unit=${legacyUnitA}&action=form:create`, creatorA.cookie);
    assertStatus(creatorAccess, 200, 'kompatibilitas form:create pembuat lama');
    assertStatus(await api(`${baseA}/overview`, creatorA.cookie), 403, 'pembuat biasa ditolak akses halaman RBAC');
    assertStatus(await api(`${baseA}/overview`, ownerB.cookie), 403, 'admin entitas B ditolak akses RBAC entitas A');
    assertStatus(await api(`${baseA}/users`, ownerB.cookie), 403, 'admin entitas B ditolak membaca pengguna entitas A');

    // 2. Pengelolaan Pola & Level Sub Organisasi (OPD, Wilayah 4-level, Riset)
    const opdPat = await api(`${baseA}/patterns`, superAdminA.cookie, 'POST', {
      code: 'opd',
      name: 'Perangkat Daerah / Dinas',
      description: 'Pola OPD Pemkot Depok',
      levels: [
        { code: 'dinas', name: 'Perangkat Daerah / Dinas', attribute_schema: [{ key: 'kode_opd', label: 'Kode OPD', type: 'text', required: true }] },
        { code: 'bidang', name: 'Bidang', attribute_schema: [{ key: 'pimpinan', label: 'Kepala Bidang', type: 'text', required: false }] },
      ],
    });
    assertStatus(opdPat, 201, 'buat pola OPD');
    assert.equal(opdPat.data.levels.length, 2);

    const wilPat = await api(`${baseA}/patterns`, superAdminA.cookie, 'POST', {
      code: 'wilayah',
      name: 'Wilayah Pemerintahan',
      description: 'Kecamatan sampai RT',
      levels: [
        { code: 'kecamatan', name: 'Kecamatan', attribute_schema: [{ key: 'kode_wilayah', label: 'Kode Wilayah', type: 'text', required: false }] },
        { code: 'kelurahan', name: 'Kelurahan', attribute_schema: [] },
        { code: 'rw', name: 'RW', attribute_schema: [] },
        { code: 'rt', name: 'RT', attribute_schema: [] },
      ],
    });
    assertStatus(wilPat, 201, 'buat pola Wilayah 4 level');
    assert.equal(wilPat.data.levels.length, 4);

    // 3. Pengelolaan Nama Struktur & Atribut + Validasi Hierarki & Anti-Siklus
    assertStatus(await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'Dinas Tanpa Kode OPD', pattern_id: opdPat.data.id, level_id: opdPat.data.levels[0].id, attributes: {},
    }), 400, 'atribut wajib level harus ditegakkan');

    const dinas = await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'Dinas Komunikasi dan Informatika', code: 'DISKOMINFO',
      pattern_id: opdPat.data.id, level_id: opdPat.data.levels[0].id,
      attributes: { kode_opd: '2.16.01', pimpinan: 'Kepala Dinas Sintetis' },
    });
    assertStatus(dinas, 201, 'buat struktur Dinas dengan atribut wajib');

    const kec = await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'Kecamatan Beji', code: 'KEC-BEJI',
      pattern_id: wilPat.data.id, level_id: wilPat.data.levels[0].id,
      attributes: { kode_wilayah: '32.76.06' },
    });
    assertStatus(kec, 201, 'buat Kecamatan Beji');

    const kel = await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'Kelurahan Kemiri Muka', code: 'KEL-KM', parent_unit_id: kec.data.id,
      pattern_id: wilPat.data.id, level_id: wilPat.data.levels[1].id, attributes: {},
    });
    assertStatus(kel, 201, 'buat Kelurahan Kemiri Muka');

    const rw = await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'RW 001', parent_unit_id: kel.data.id,
      pattern_id: wilPat.data.id, level_id: wilPat.data.levels[2].id, attributes: { ketua: 'Ketua RW Sintetis' },
    });
    assertStatus(rw, 201, 'buat RW 001');

    const rt = await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'RT 002', parent_unit_id: rw.data.id,
      pattern_id: wilPat.data.id, level_id: wilPat.data.levels[3].id, attributes: {},
    });
    assertStatus(rt, 201, 'buat RT 002');
    assert.deepEqual(rt.data.path, ['Kecamatan Beji', 'Kelurahan Kemiri Muka', 'RW 001', 'RT 002']);

    // Lompat level dan siklus hierarki harus ditolak
    assertStatus(await api(`${baseA}/structures`, superAdminA.cookie, 'POST', {
      name: 'RT Salah Induk', parent_unit_id: kec.data.id,
      pattern_id: wilPat.data.id, level_id: wilPat.data.levels[3].id, attributes: {},
    }), 400, 'lompat level ditolak');
    assertStatus(await api(`${baseA}/structures/${kec.data.id}`, superAdminA.cookie, 'PUT', {
      name: 'Kecamatan Beji', code: 'KEC-BEJI', parent_unit_id: rt.data.id, attributes: {}, active: true,
    }), 400, 'siklus hierarki ditolak');
    assertStatus(await api(`${baseA}/structures/${kec.data.id}`, superAdminA.cookie, 'DELETE'), 409, 'hapus struktur yang masih punya sub ditolak');

    // Hapus level pola yang sedang dipakai struktur harus ditolak 409
    assertStatus(await api(`${baseA}/patterns/${wilPat.data.id}`, superAdminA.cookie, 'PUT', {
      name: 'Wilayah Dipotong', description: '', active: true,
      levels: wilPat.data.levels.slice(0, 2),
    }), 409, 'hapus level yang masih dipakai ditolak');

    // 4. Pengelolaan Peran Kustom & Matriks Akses
    const rolesRes = await api(`${baseA}/roles`, superAdminA.cookie);
    assertStatus(rolesRes, 200, 'daftar peran');
    assert.equal(rolesRes.data.filter((r) => r.is_system).length, 8, 'peran bawaan lama dan Anggota tersedia');
    assertStatus(await api(`${baseA}/roles/ROLE_SUPER_ADMIN`, superAdminA.cookie, 'DELETE'), 400, 'peran sistem tidak dapat dihapus');

    const customRole = await api(`${baseA}/roles`, superAdminA.cookie, 'POST', {
      code: 'ROLE_OPERATOR_PDP',
      name: 'Operator PDP Unit',
      description: 'Mengumpulkan PDP Umum pada unit tertentu',
      scope_type: 'UNIT',
      permissions: ['form:create', 'pdp:collect:general'],
    });
    assertStatus(customRole, 201, 'buat peran kustom PDP');

    // 5. Uji Kewenangan Manajer Unit (Hierarki Sub-Pohon & Anti-Eskalasi)
    assertStatus(await api(`${baseA}/assignments`, superAdminA.cookie, 'POST', {
      account_id: unitMgrA.id, role: 'ROLE_UNIT_MANAGER', unit_id: kec.data.id,
    }), 201, 'tugaskan manajer unit pada Kecamatan Beji');

    // Manajer Kecamatan Beji boleh membuat RW baru di bawah Kelurahan Kemiri Muka (cucu!)
    const rw2 = await api(`${baseA}/structures`, unitMgrA.cookie, 'POST', {
      name: 'RW 002', parent_unit_id: kel.data.id,
      pattern_id: wilPat.data.id, level_id: wilPat.data.levels[2].id, attributes: {},
    });
    assertStatus(rw2, 201, 'manajer unit boleh menambah sub-struktur turunannya');
    // Manajer unit ditolak membuat pola dan ditolak eskalasi peran entity admin
    assertStatus(await api(`${baseA}/patterns`, unitMgrA.cookie, 'POST', {
      code: 'ilegal', name: 'Pola Ilegal', levels: [{ code: 'l1', name: 'L1' }],
    }), 403, 'manajer unit ditolak membuat pola');
    assertStatus(await api(`${baseA}/assignments`, unitMgrA.cookie, 'POST', {
      account_id: creatorA.id, role: 'ROLE_SUPER_ADMIN', unit_id: '',
    }), 403, 'manajer unit ditolak eskalasi ROLE_SUPER_ADMIN');

    // 6. Pengelolaan Pengguna, Login MFA Baru, Evaluasi Peran Kustom, Status & Anti-Self-Lockout
    const createdUser = await api(`${baseA}/users`, superAdminA.cookie, 'POST', {
      email: createdEmail,
      password: createdPwd,
      full_name: 'Operator PDP Sintetis',
      employee_id: '199001012020011001',
      job_title: 'Analis Kebijakan',
      assignments: [{ role: 'ROLE_OPERATOR_PDP', unit_id: kel.data.id }],
    });
    assertStatus(createdUser, 201, 'buat pengguna baru via RBAC UI API');
    assert(createdUser.data.mfa_secret && createdUser.data.otpauth_uri.startsWith('otpauth://totp/'));
    const newUserId = createdUser.data.user.id;

    const assignment = (role, unit_id) => ({ role: 'ROLE_TEST_' + role, unit_id });
    const head = assignment('BIDANG', kel.data.id);
    const secretary = assignment('SEKRETARIS', dinas.data.id);
    const director = assignment('DINAS', dinas.data.id);
    for (const [target, name] of [[head, 'Kepala Bidang Uji'], [secretary, 'Sekretaris Dinas Uji'], [director, 'Kepala Dinas Uji']]) {
      assertStatus(await api(`${baseA}/roles`, superAdminA.cookie, 'POST', {
        code: target.role, name, scope_type: 'UNIT', permissions: ['form:create'],
      }), 201, 'buat peran jabatan sintetis');
    }
    const replace = (cookie, from, to, account_id = newUserId) =>
      api(`${baseA}/assignments`, cookie, 'PUT', { account_id, from, to });
    assertStatus(await api(`${baseA}/assignments`, superAdminA.cookie, 'POST', {
      account_id: newUserId, ...head,
    }), 201, 'tugas Kepala Bidang');
    assertStatus(await replace(unitMgrA.cookie, head, secretary), 403, 'manajer tidak dapat memindah ke luar cabang');
    assertStatus(await replace(ownerB.cookie, head, secretary), 403, 'admin entitas lain ditolak');
    assertStatus(await replace(superAdminA.cookie, head, { ...secretary, unit_id: unitB }), 400, 'unit beda entitas ditolak');
    assertStatus(await replace(superAdminA.cookie, head, { role: 'ROLE_SUPER_ADMIN', unit_id: '' }), 403, 'peran admin inti dilindungi');
    assertStatus(await replace(superAdminA.cookie, head, { role: 'ROLE_OPERATOR_PDP', unit_id: kel.data.id }), 409, 'duplikasi tidak mencabut peran lama');

    if (process.env.TD_BROWSER_EXECUTABLE) {
      const { chromium } = require(process.env.TD_PLAYWRIGHT || resolve('.local/tools/r8-browser/node_modules/playwright-core'));
      browser = await chromium.launch({ executablePath: process.env.TD_BROWSER_EXECUTABLE });
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const bootstrap = origin + '/__rbac_fixture';
      await page.route(bootstrap, (route) => route.fulfill({ headers: { 'Set-Cookie': superAdminA.fullCookie }, body: '' }), { times: 1 });
      await page.goto(bootstrap);
      await page.goto(origin + '/#' + new URLSearchParams({ entity: entityA, page: 'rbac', rbacTab: 'users' }));
      const row = page.getByRole('row', { name: /Operator PDP Sintetis/ });
      await row.getByRole('button', { name: '+ Peran', exact: true }).click();
      await page.getByRole('dialog', { name: /Tugaskan Peran/ }).getByText('Pilih peran').waitFor();
      await page.keyboard.press('Escape');
      for (const [from, to] of [['Kepala Bidang Uji', 'Sekretaris Dinas Uji'], ['Sekretaris Dinas Uji', 'Kepala Dinas Uji']]) {
        await row.getByRole('button', { name: 'Ubah peran ' + from, exact: true }).press('Enter');
        const dialog = page.getByRole('dialog', { name: /Ubah Peran/ });
        await dialog.getByRole('combobox', { name: 'Pilih peran' }).press('Enter');
        await page.getByRole('option', { name: new RegExp(to) }).click();
        await dialog.getByRole('combobox', { name: 'Pilih struktur / unit' }).press('Enter');
        await page.getByRole('option', { name: /Dinas Komunikasi dan Informatika/ }).click();
        await dialog.getByRole('button', { name: 'Simpan perubahan peran' }).press('Enter');
        await row.getByRole('button', { name: 'Ubah peran ' + to, exact: true }).waitFor();
        assert.equal(await row.getByRole('button', { name: 'Ubah peran ' + from, exact: true }).count(), 0);
      }
      console.log('PASS dialog tambah peran serta perubahan Kepala Bidang → Sekretaris Dinas → Kepala Dinas di Edge 390 px');
    } else {
      assertStatus(await replace(superAdminA.cookie, head, secretary), 204, 'ubah ke Sekretaris');
      assertStatus(await replace(superAdminA.cookie, secretary, director), 204, 'ubah ke Kepala Dinas');
    }
    assertStatus(await replace(superAdminA.cookie, head, secretary), 409, 'penugasan asal usang ditolak');
    const assignments = (await api(`${baseA}/users`, superAdminA.cookie)).data.find((u) => u.id === newUserId).assignments;
    assert.deepEqual(new Set(assignments.map((a) => a.role)), new Set([director.role, 'ROLE_OPERATOR_PDP']));

    const newLogin = await loginWithBase32(createdEmail, createdPwd, createdUser.data.mfa_secret);
    assertStatus(newLogin, 200, 'login MFA pengguna baru berhasil');
    const newCookie = newLogin.headers.get('set-cookie').split(';')[0];

    const customEval = await api(`/api/iam/entities/${entityA}/access?unit=${kel.data.id}&action=pdp:collect:general`, newCookie);
    assertStatus(customEval, 200, 'izin peran kustom pdp:collect:general aktif');
    assert(customEval.data.permissions.includes('form:create'));

    // Anti-self-lockout
    assertStatus(await api(`${baseA}/users/${superAdminA.id}/status`, superAdminA.cookie, 'POST', { enabled: false }), 409, 'tidak boleh menonaktifkan diri sendiri');
    assertStatus(await api(`${baseA}/assignments?account_id=${superAdminA.id}&role=ROLE_SUPER_ADMIN&unit_id=`, superAdminA.cookie, 'DELETE'), 409, 'tidak boleh mencabut admin entitas terakhir');

    // Nonaktifkan pengguna -> sesi langsung tercabut
    assertStatus(await api(`${baseA}/users/${newUserId}/status`, superAdminA.cookie, 'POST', { enabled: false }), 200, 'nonaktifkan pengguna');
    assertStatus(await api('/api/iam/session', newCookie), 401, 'sesi pengguna nonaktif segera ditolak');

    // Aktifkan kembali + Reset MFA -> login lagi dengan secret baru
    assertStatus(await api(`${baseA}/users/${newUserId}/status`, superAdminA.cookie, 'POST', { enabled: true }), 200, 'aktifkan kembali pengguna');
    const mfaReset = await api(`${baseA}/users/${newUserId}/reset-mfa`, superAdminA.cookie, 'POST');
    assertStatus(mfaReset, 200, 'reset MFA pengguna');
    assert.notEqual(mfaReset.data.mfa_secret, createdUser.data.mfa_secret);
    const relogin = await loginWithBase32(createdEmail, createdPwd, mfaReset.data.mfa_secret);
    assertStatus(relogin, 200, 'login ulang dengan MFA baru berhasil');

    // 7. Audit RBAC bebas rahasia
    const audit = await api(`${baseA}/audit?limit=50`, superAdminA.cookie);
    assertStatus(audit, 200, 'baca audit RBAC');
    assert(audit.data.length >= 10, 'catatan audit terekam lengkap');
    assert.equal(audit.data.filter((event) => event.action === 'assignment:replace').length, 2);
    const auditRaw = JSON.stringify(audit.data);
    assert(!auditRaw.includes(createdPwd), 'audit tidak boleh mengandung kata sandi');
    assert(!auditRaw.includes(createdUser.data.mfa_secret), 'audit tidak boleh mengandung secret MFA');
    assert(!auditRaw.includes(mfaReset.data.mfa_secret), 'audit tidak boleh mengandung secret MFA baru');

    console.log('PASS seluruh skenario Pengelolaan Akun RBAC (pola, struktur/atribut, peran kustom, pengguna/MFA, hierarki unit, isolasi lintas tenant, dan audit).');
  } finally {
    if (browser) await browser.close();
    const emails = [superAdminA.email, unitMgrA.email, creatorA.email, ownerB.email, createdEmail]
      .map((e) => `'${e}'`).join(',');
    query(`BEGIN;
      DELETE FROM iam.rbac_audit_logs WHERE entity_id IN ('${entityA}','${entityB}');
      DELETE FROM iam.assignments WHERE entity_id IN ('${entityA}','${entityB}');
      DELETE FROM iam.entity_accounts WHERE entity_id IN ('${entityA}','${entityB}');
      DELETE FROM iam.role_definitions WHERE entity_id IN ('${entityA}','${entityB}');
      UPDATE iam.units SET parent_unit_id=NULL WHERE entity_id IN ('${entityA}','${entityB}');
      DELETE FROM iam.units WHERE entity_id IN ('${entityA}','${entityB}');
      DELETE FROM iam.org_patterns WHERE entity_id IN ('${entityA}','${entityB}');
      DELETE FROM iam.entities WHERE id IN ('${entityA}','${entityB}');
      DELETE FROM iam.accounts WHERE email IN (${emails});
      COMMIT;`);
  }
}

main().catch((err) => {
  console.error('FAIL smoke-rbac-management:', err);
  process.exit(1);
});

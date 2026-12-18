import React, { useMemo, useState } from 'react';
import { iam } from '../api/http';
import { downloadCsvFile, generateInitialPassword, parseCsvText } from '../utils/csv';
import { showToast } from './ConfirmDialog';
import { DataTable } from './DataTable';
import { Icon } from './Icon';
import { WorkspaceDialog } from './WorkspaceDialog';

const MAX_IMPORT_ROWS = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function StructureBulkImportDialog({ entity, patterns, structures, capabilities, onClose, onCompleted }) {
  const [parsed, setParsed] = useState(null); // { filename, rows }
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [report, setReport] = useState(null); // { created, failed: [{ line, name, error }] }
  const [error, setError] = useState('');

  const validatedRows = useMemo(() => {
    if (!parsed) return [];
    const existingByKey = new Map();
    for (const s of structures || []) {
      if (s.code) existingByKey.set(s.code.toLowerCase(), s);
      existingByKey.set((s.name || '').toLowerCase(), s);
    }
    const patternByKey = new Map();
    for (const p of patterns || []) {
      patternByKey.set((p.name || '').toLowerCase(), p);
      if (p.code) patternByKey.set(p.code.toLowerCase(), p);
    }
    const seenCodes = new Set((structures || []).map((s) => (s.code || '').toLowerCase()).filter(Boolean));
    const plannedNodes = new Map();

    return parsed.rows.slice(0, MAX_IMPORT_ROWS).map(({ line, data }) => {
      const name = (data.nama || data.name || '').trim();
      const code = (data.kode || data.code || '').trim();
      const patternName = (data.pola || data.pattern || '').trim();
      const depthNum = Number(data.level_kedalaman || data.level || 0);
      const parentRef = (data.kode_induk || data.induk || data.parent || '').trim();
      const issues = [];

      if (name.length < 2 || name.length > 120) issues.push('Nama harus 2–120 karakter');
      if (code && seenCodes.has(code.toLowerCase())) issues.push('Kode sudah ada');

      let pattern = null;
      let level = null;
      if (patternName) {
        pattern = patternByKey.get(patternName.toLowerCase()) || null;
        if (!pattern) issues.push(`Pola "${patternName}" tidak ditemukan`);
        else {
          const wantedDepth = depthNum > 0 ? depthNum : 1;
          level = (pattern.levels || []).find((l) => l.depth === wantedDepth) || null;
          if (!level) issues.push(`Level ${wantedDepth} tidak ada pada pola "${pattern.name}"`);
        }
      }

      let parentInfo = null;
      if (parentRef) {
        const key = parentRef.toLowerCase();
        if (existingByKey.has(key)) parentInfo = { type: 'existing', node: existingByKey.get(key) };
        else if (plannedNodes.has(key)) parentInfo = { type: 'planned', key };
        else issues.push(`Induk "${parentRef}" belum ditemukan (letakkan induk di baris atasnya)`);
      } else if (level && level.depth > 1) {
        issues.push(`Level ${level.depth} membutuhkan kode_induk`);
      } else if (!capabilities?.is_entity_admin) {
        issues.push('Admin unit wajib mencantumkan kode_induk di bawah unit kelolaan');
      }

      const valid = issues.length === 0;
      if (valid) {
        if (code) {
          seenCodes.add(code.toLowerCase());
          plannedNodes.set(code.toLowerCase(), { name, code });
        }
        plannedNodes.set(name.toLowerCase(), { name, code });
      }
      return {
        id: String(line),
        line,
        name,
        code,
        patternLabel: pattern ? `${pattern.name} · Lv ${level?.depth || 1}` : 'Unit bawaan',
        parentRef: parentRef || '—',
        patternId: pattern?.id || '',
        levelId: level?.id || '',
        levelDepth: level?.depth || 0,
        parentInfo,
        valid,
        issues,
      };
    });
  }, [parsed, patterns, structures, capabilities]);

  const validCount = validatedRows.filter((r) => r.valid).length;
  const invalidCount = validatedRows.length - validCount;

  function downloadTemplate() {
    const samplePattern = patterns?.[0]?.name || '';
    downloadCsvFile(
      'template-struktur-organisasi.csv',
      ['nama', 'kode', 'pola', 'level_kedalaman', 'kode_induk'],
      [
        ['Dinas Komunikasi dan Informatika', 'DISKOMINFO', samplePattern, samplePattern ? '1' : '', ''],
        ['Bidang Aplikasi Informatika', 'APTIKA', samplePattern, samplePattern ? '2' : '', 'DISKOMINFO'],
      ],
    );
    showToast('Template CSV struktur organisasi diunduh.', 'info');
  }

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setReport(null);
    if (file.size > 1024 * 1024) {
      setError('Ukuran berkas CSV maksimal 1 MB.');
      return;
    }
    const text = await file.text();
    const res = parseCsvText(text);
    if (res.rows.length === 0) {
      setError('Berkas CSV kosong atau tidak memiliki baris data.');
      return;
    }
    setParsed({ filename: file.name, rows: res.rows, truncated: res.rows.length > MAX_IMPORT_ROWS });
  }

  async function runImport() {
    const queue = validatedRows.filter((r) => r.valid);
    if (queue.length === 0) return;
    setBusy(true);
    setError('');
    const createdByKey = new Map();
    const failed = [];
    let created = 0;

    for (let i = 0; i < queue.length; i += 1) {
      const row = queue[i];
      setProgress(`Mengimpor ${i + 1} / ${queue.length}: ${row.name}…`);
      let parentId = '';
      if (row.parentInfo?.type === 'existing') parentId = row.parentInfo.node.id;
      else if (row.parentInfo?.type === 'planned') {
        parentId = createdByKey.get(row.parentInfo.key) || '';
        if (!parentId) {
          failed.push({ line: row.line, name: row.name, error: 'Induk dari baris sebelumnya gagal dibuat.' });
          continue;
        }
      }
      try {
        const res = await iam('/entities/' + entity + '/rbac/structures', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: row.name,
            code: row.code,
            parent_unit_id: row.levelDepth === 1 ? '' : parentId,
            pattern_id: row.patternId,
            level_id: row.levelId,
            attributes: {},
            active: true,
          }),
        });
        const newId = res?.id || res?.structure?.id || '';
        if (newId) {
          if (row.code) createdByKey.set(row.code.toLowerCase(), newId);
          createdByKey.set(row.name.toLowerCase(), newId);
        }
        created += 1;
      } catch (failure) {
        failed.push({ line: row.line, name: row.name, error: failure.message });
      }
    }

    setBusy(false);
    setProgress('');
    setReport({ created, failed });
    if (created > 0) {
      showToast(`${created} struktur organisasi berhasil diimpor.`);
    }
  }

  function handleClose() {
    const didCreate = Boolean(report?.created > 0);
    onClose();
    if (didCreate) onCompleted?.();
  }

  return (
    <WorkspaceDialog title="Impor Massal Struktur Organisasi (CSV)" className="rbac-dialog-wide" onClose={handleClose}>
      <div className="rbac-bulk-import">
        <p className="muted">
          Unggah berkas CSV berisi daftar dinas, bidang, kecamatan, atau kelurahan. Letakkan unit induk di baris atas agar sub-unit otomatis terhubung dalam satu kali impor (maks. {MAX_IMPORT_ROWS} baris).
        </p>
        <div className="draft-actions">
          <button type="button" className="secondary" onClick={downloadTemplate}>
            <Icon name="import" size={15} />Unduh Template CSV
          </button>
          <label className="secondary p3-upload-btn">
            <Icon name="upload" size={15} />{parsed ? 'Ganti berkas CSV' : 'Pilih berkas .csv'}
            <input type="file" accept=".csv,text/csv" hidden disabled={busy} onChange={handleFile} />
          </label>
        </div>

        {error && <p role="alert" className="error">{error}</p>}
        {progress && <p role="status" className="p3-feedback">{progress}</p>}

        {parsed && !report && (
          <>
            <div className="rbac-import-summary" role="status">
              <span>Berkas: <strong>{parsed.filename}</strong></span>
              <span className="grading-status-pill is-published">{validCount} siap impor</span>
              {invalidCount > 0 && <span className="grading-status-pill is-closed">{invalidCount} perlu diperbaiki</span>}
              {parsed.truncated && <small className="muted">(Dibatasi {MAX_IMPORT_ROWS} baris pertama)</small>}
            </div>
            <DataTable
              label="Pratinjau validasi impor struktur"
              rows={validatedRows}
              selectable={false}
              searchable={false}
              exportable={false}
              columnToggle={false}
              densityToggle={false}
              initialPageSize={10}
              columns={[
                { key: 'line', label: 'Baris', sortValue: (r) => r.line, render: (r) => r.line },
                { key: 'name', label: 'Nama Struktur', header: true, sortValue: (r) => r.name, render: (r) => r.name || '—' },
                { key: 'code', label: 'Kode', sortValue: (r) => r.code, render: (r) => r.code ? <span className="rbac-code">{r.code}</span> : '—' },
                { key: 'pattern', label: 'Pola & Level', sortValue: (r) => r.patternLabel, render: (r) => r.patternLabel },
                { key: 'parent', label: 'Induk', sortValue: (r) => r.parentRef, render: (r) => r.parentRef },
                {
                  key: 'status', label: 'Dry-Run Validasi',
                  sortValue: (r) => r.valid ? 1 : 0,
                  render: (r) => r.valid
                    ? <span className="grading-status-pill is-published">Valid</span>
                    : <span className="error">{r.issues.join('; ')}</span>,
                },
              ]}
            />
            <div className="draft-actions">
              <button type="button" disabled={busy || validCount === 0} onClick={runImport}>
                {busy ? 'Mengimpor…' : `Impor ${validCount} struktur valid`}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={onClose}>Batal</button>
            </div>
          </>
        )}

        {report && (
          <div className="rbac-import-report" role="status">
            <p><strong>Impor selesai:</strong> {report.created} struktur berhasil ditambahkan{report.failed.length > 0 ? `, ${report.failed.length} gagal.` : '.'}</p>
            {report.failed.length > 0 && (
              <ul className="error">
                {report.failed.map((f) => <li key={f.line}>Baris {f.line} ({f.name}): {f.error}</li>)}
              </ul>
            )}
            <button type="button" onClick={handleClose}>Selesai</button>
          </div>
        )}
      </div>
    </WorkspaceDialog>
  );
}

export function UserBulkImportDialog({ entity, users, structures, capabilities, onClose, onCompleted }) {
  const [parsed, setParsed] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [report, setReport] = useState(null); // { credentials: [...], failed: [...] }
  const [error, setError] = useState('');

  const validatedRows = useMemo(() => {
    if (!parsed) return [];
    const existingEmails = new Set((users || []).map((u) => (u.email || '').toLowerCase()));
    const seenEmails = new Set();
    const structByKey = new Map();
    for (const s of structures || []) {
      if (!s.active) continue;
      if (s.code) structByKey.set(s.code.toLowerCase(), s);
      structByKey.set((s.name || '').toLowerCase(), s);
    }
    return parsed.rows.slice(0, MAX_IMPORT_ROWS).map(({ line, data }) => {
      const fullName = (data.nama_lengkap || data.nama || data.full_name || '').trim();
      const email = (data.email || '').trim().toLowerCase();
      const jobTitle = (data.jabatan || data.job_title || '').trim();
      const unitRef = (data.kode_unit || data.unit || '').trim();
      const employeeId = (data.nip_opsional || data.nip || '').trim();
      const phone = (data.kontak_opsional || data.kontak || data.phone || '').trim();
      const issues = [];

      if (fullName.length < 2 || fullName.length > 120) issues.push('Nama lengkap harus 2–120 karakter');
      if (!EMAIL_RE.test(email)) issues.push('Format email tidak valid');
      else if (existingEmails.has(email)) issues.push('Email sudah terdaftar');
      else if (seenEmails.has(email)) issues.push('Email duplikat di berkas CSV');

      let unitNode = null;
      if (unitRef) {
        unitNode = structByKey.get(unitRef.toLowerCase()) || null;
        if (!unitNode) issues.push(`Unit "${unitRef}" tidak ditemukan`);
      } else if (!capabilities?.is_entity_admin) {
        issues.push('Admin unit wajib mengisi kode_unit');
      }

      const valid = issues.length === 0;
      if (valid) seenEmails.add(email);
      return {
        id: String(line),
        line,
        fullName,
        email,
        jobTitle,
        unitLabel: unitNode ? unitNode.name : 'Lingkup Entitas',
        unitId: unitNode?.id || '',
        employeeId,
        phone,
        valid,
        issues,
      };
    });
  }, [parsed, users, structures, capabilities]);

  const validCount = validatedRows.filter((r) => r.valid).length;
  const invalidCount = validatedRows.length - validCount;

  function downloadTemplate() {
    const sampleUnit = structures?.find((s) => s.active)?.code || '';
    downloadCsvFile(
      'template-pengguna-rbac.csv',
      ['nama_lengkap', 'email', 'jabatan', 'kode_unit', 'nip_opsional', 'kontak_opsional'],
      [
        ['Siti Rahmawati', 'siti.rahmawati@depok.go.id', 'Analis Layanan Publik', sampleUnit, '', ''],
        ['Budi Santoso', 'budi.santoso@depok.go.id', 'Pengelola Data', sampleUnit, '', ''],
      ],
    );
    showToast('Template CSV pengguna RBAC diunduh.', 'info');
  }

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setReport(null);
    if (file.size > 1024 * 1024) {
      setError('Ukuran berkas CSV maksimal 1 MB.');
      return;
    }
    const text = await file.text();
    const res = parseCsvText(text);
    if (res.rows.length === 0) {
      setError('Berkas CSV kosong atau tidak memiliki baris data.');
      return;
    }
    setParsed({ filename: file.name, rows: res.rows, truncated: res.rows.length > MAX_IMPORT_ROWS });
  }

  async function runImport() {
    const queue = validatedRows.filter((r) => r.valid);
    if (queue.length === 0) return;
    setBusy(true);
    setError('');
    const credentials = [];
    const failed = [];

    for (let i = 0; i < queue.length; i += 1) {
      const row = queue[i];
      setProgress(`Membuat akun ${i + 1} / ${queue.length}: ${row.email}…`);
      const password = generateInitialPassword();
      try {
        const res = await iam('/entities/' + entity + '/rbac/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: row.email,
            password,
            full_name: row.fullName,
            employee_id: row.employeeId,
            job_title: row.jobTitle,
            phone: row.phone,
            notes: 'Diimpor massal melalui CSV RBAC',
            access: { mode: 'ORGANIZATION', unit_id: row.unitId },
          }),
        });
        credentials.push({
          email: res.user?.email || row.email,
          fullName: row.fullName,
          unit: row.unitLabel,
          password,
          mfaSecret: res.mfa_secret || '',
        });
      } catch (failure) {
        failed.push({ line: row.line, email: row.email, error: failure.message });
      }
    }

    setBusy(false);
    setProgress('');
    setReport({ credentials, failed });
    if (credentials.length > 0) {
      showToast(`${credentials.length} akun pengguna berhasil dibuat.`);
    }
  }

  function handleClose() {
    const didCreate = Boolean(report?.credentials?.length > 0);
    onClose();
    if (didCreate) onCompleted?.();
  }

  return (
    <WorkspaceDialog title="Impor Massal Pengguna RBAC (CSV)" className="rbac-dialog-wide" onClose={handleClose}>
      <div className="rbac-bulk-import">
        <p className="pdp-inline-banner is-general" role="note">
          <Icon name="shield" size={15} />{' '}
          <strong>Prinsip Minimalisasi UU PDP:</strong> Kolom <code>nip_opsional</code> dan <code>kontak_opsional</code> boleh dikosongkan. Kredensial awal hanya ditampilkan sekali di memori tab ini setelah impor selesai.
        </p>
        <div className="draft-actions">
          <button type="button" className="secondary" onClick={downloadTemplate}>
            <Icon name="import" size={15} />Unduh Template CSV
          </button>
          <label className="secondary p3-upload-btn">
            <Icon name="upload" size={15} />{parsed ? 'Ganti berkas CSV' : 'Pilih berkas .csv'}
            <input type="file" accept=".csv,text/csv" hidden disabled={busy} onChange={handleFile} />
          </label>
        </div>

        {error && <p role="alert" className="error">{error}</p>}
        {progress && <p role="status" className="p3-feedback">{progress}</p>}

        {parsed && !report && (
          <>
            <div className="rbac-import-summary" role="status">
              <span>Berkas: <strong>{parsed.filename}</strong></span>
              <span className="grading-status-pill is-published">{validCount} siap dibuat</span>
              {invalidCount > 0 && <span className="grading-status-pill is-closed">{invalidCount} perlu diperbaiki</span>}
            </div>
            <DataTable
              label="Pratinjau validasi impor pengguna"
              rows={validatedRows}
              selectable={false}
              searchable={false}
              exportable={false}
              columnToggle={false}
              densityToggle={false}
              initialPageSize={10}
              columns={[
                { key: 'line', label: 'Baris', sortValue: (r) => r.line, render: (r) => r.line },
                { key: 'fullName', label: 'Nama Lengkap', header: true, sortValue: (r) => r.fullName, render: (r) => r.fullName || '—' },
                { key: 'email', label: 'Email', sortValue: (r) => r.email, render: (r) => r.email || '—' },
                { key: 'unit', label: 'Unit Penugasan', sortValue: (r) => r.unitLabel, render: (r) => r.unitLabel },
                {
                  key: 'status', label: 'Dry-Run Validasi',
                  sortValue: (r) => r.valid ? 1 : 0,
                  render: (r) => r.valid
                    ? <span className="grading-status-pill is-published">Valid</span>
                    : <span className="error">{r.issues.join('; ')}</span>,
                },
              ]}
            />
            <div className="draft-actions">
              <button type="button" disabled={busy || validCount === 0} onClick={runImport}>
                {busy ? 'Membuat akun…' : `Buat ${validCount} akun valid`}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={onClose}>Batal</button>
            </div>
          </>
        )}

        {report && (
          <div className="rbac-import-report" role="status">
            <p><strong>Impor selesai:</strong> {report.credentials.length} akun dibuat{report.failed.length > 0 ? `, ${report.failed.length} gagal.` : '.'}</p>
            {report.credentials.length > 0 && (
              <div className="draft-actions">
                <button type="button" onClick={() => {
                  downloadCsvFile(
                    'kredensial-awal-rbac-sekali-tampil.csv',
                    ['Nama Lengkap', 'Email', 'Unit', 'Kata Sandi Sementara', 'Kunci MFA (TOTP)'],
                    report.credentials.map((c) => [c.fullName, c.email, c.unit, c.password, c.mfaSecret]),
                  );
                  showToast('Berkas kredensial sekali tampil diunduh. Distribusikan secara aman & hapus berkas setelah selesai.', 'info');
                }}>
                  Unduh Kredensial Sekali Tampil (CSV)
                </button>
              </div>
            )}
            {report.failed.length > 0 && (
              <ul className="error">
                {report.failed.map((f) => <li key={f.line}>Baris {f.line} ({f.email}): {f.error}</li>)}
              </ul>
            )}
            <button type="button" className="secondary" onClick={handleClose}>Tutup &amp; bersihkan kredensial dari layar</button>
          </div>
        )}
      </div>
    </WorkspaceDialog>
  );
}

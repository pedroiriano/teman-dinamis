import React from 'react';
import { DataTable } from './DataTable';

export function AuditPanel({ logs, query, onQueryChange, actionFilter, onActionFilterChange, onRefresh }) {
  const actionOptions = [
    { value: '', label: 'Semua aksi' },
    { value: 'pattern:create', label: 'Buat pola' },
    { value: 'pattern:update', label: 'Ubah pola' },
    { value: 'pattern:delete', label: 'Hapus pola' },
    { value: 'structure:create', label: 'Buat struktur' },
    { value: 'structure:update', label: 'Ubah struktur' },
    { value: 'structure:delete', label: 'Hapus struktur' },
    { value: 'role:create', label: 'Buat peran' },
    { value: 'role:update', label: 'Ubah peran' },
    { value: 'role:delete', label: 'Hapus peran' },
    { value: 'user:create', label: 'Buat pengguna' },
    { value: 'user:update', label: 'Ubah profil' },
    { value: 'user:unmask_profile', label: 'Buka samaran profil (PDP)' },
    { value: 'user:status', label: 'Ubah status akun' },
    { value: 'user:reset_password', label: 'Reset sandi' },
    { value: 'user:reset_mfa', label: 'Reset MFA' },
    { value: 'user:revoke_sessions', label: 'Cabut sesi' },
    { value: 'assignment:grant', label: 'Tugaskan peran' },
    { value: 'assignment:revoke', label: 'Cabut peran' },
  ];
  return <section className="rbac-section" aria-label="Riwayat audit RBAC">
    <div className="rbac-section-head">
      <div>
        <h2>Riwayat Audit RBAC</h2>
        <p className="rbac-muted">Mencatat seluruh perubahan pola organisasi, struktur, peran kustom, status akun, reset keamanan, dan penugasan peran tanpa menyimpan rahasia.</p>
      </div>
      <button type="button" className="secondary" onClick={onRefresh}>Muat ulang</button>
    </div>
    <DataTable
      label="Tabel audit RBAC"
      caption="Riwayat perubahan audit RBAC"
      rows={logs}
      getRowLabel={(r) => r.summary || r.action}
      defaultSort={{ key: 'time', dir: 'descending' }}
      searchable
      searchPlaceholder="Cari pelaku, ringkasan, atau jenis aksi…"
      searchValue={query}
      onSearchChange={onQueryChange}
      filters={[
        {
          key: 'action',
          label: 'Filter aksi audit',
          value: actionFilter,
          onChange: onActionFilterChange,
          searchPlaceholder: 'Cari jenis aksi audit…',
          options: actionOptions,
        },
      ]}
      exportable
      exportFilename="riwayat-audit-rbac"
      columnToggle
      emptyText="Belum ada catatan audit yang cocok."
      columns={[
        { key: 'time', label: 'Waktu', sortValue: (r) => new Date(r.created_at).getTime(), exportValue: (r) => new Date(r.created_at).toLocaleString('id-ID'), render: (r) => new Date(r.created_at).toLocaleString('id-ID') },
        { key: 'actor', label: 'Pelaku', sortValue: (r) => r.actor_email || '', exportValue: (r) => r.actor_email || '', render: (r) => r.actor_email },
        { key: 'action', label: 'Aksi', sortValue: (r) => r.action || '', exportValue: (r) => r.action || '', render: (r) => <span className="rbac-code">{r.action}</span> },
        { key: 'summary', label: 'Ringkasan', header: true, sortValue: (r) => r.summary || '', exportValue: (r) => r.summary || '', render: (r) => r.summary },
      ]}
    />
  </section>;
}


import React, { useMemo, useState } from 'react';
import { iam } from '../api/http';
import { generateInitialPassword as randomPassword } from '../utils/csv';
import { SCOPE_LABELS } from '../utils/rbac';
import { Icon } from './Icon';
import { WorkspaceDialog } from './WorkspaceDialog';
import { ConfirmDialog, showToast } from './ConfirmDialog';
import { DisclosureMenu } from './DisclosureMenu';
import { QrCodeCanvas } from './QrCodeCanvas';
import { DataTable } from './DataTable';
import { Select2 } from './Select2';
import { UserBulkImportDialog } from './RbacBulkImport';

export function UsersPanel({ entity, entityName, users, roles, structures, capabilities, onChanged, onMessage }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [creating, setCreating] = useState(null);
  const [editingProfile, setEditingProfile] = useState(null);
  const [assigningUser, setAssigningUser] = useState(null);
  const [resetPwdUser, setResetPwdUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [mfaNotice, setMfaNotice] = useState(null);
  const [confirmOp, setConfirmOp] = useState(null);
  const [unmaskDialog, setUnmaskDialog] = useState(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const activeStructures = useMemo(() => structures.filter((s) => s.active && (capabilities?.is_entity_admin || capabilities?.managed_unit_ids?.includes(s.id))), [structures, capabilities]);
  const assignableRoles = useMemo(() => roles.filter((r) => {
    if (!r.active) return false;
    if (capabilities?.is_entity_admin) return true;
    return r.scope_type !== 'ENTITY' && r.code !== 'ROLE_SUPER_ADMIN' && r.code !== 'ROLE_ENTITY_OWNER';
  }), [roles, capabilities]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('id');
    return users.filter((u) => {
      if (statusFilter === 'active' && !u.enabled) return false;
      if (statusFilter === 'disabled' && u.enabled) return false;
      if (roleFilter && !u.assignments.some((a) => a.role === roleFilter)) return false;
      if (!q) return true;
      const hay = [u.email, u.full_name, u.employee_id, u.job_title, u.assignments.map((a) => a.role_name + ' ' + a.unit_name).join(' ')].join(' ').toLocaleLowerCase('id');
      return hay.includes(q);
    });
  }, [users, query, statusFilter, roleFilter]);

  function openCreate() {
    setError('');
    setCreating({
      email: '',
      password: randomPassword(),
      full_name: '',
      employee_id: '',
      job_title: '',
      phone: '',
      notes: '',
      access_mode: 'ORGANIZATION',
      system_role: '',
      unit_id: '',
    });
  }

  async function submitCreate(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const access = creating.access_mode === 'SYSTEM'
        ? { mode: 'SYSTEM', role: creating.system_role }
        : { mode: 'ORGANIZATION', unit_id: creating.unit_id };
      const res = await iam('/entities/' + entity + '/rbac/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: creating.email,
          password: creating.password,
          full_name: creating.full_name,
          employee_id: creating.employee_id,
          job_title: creating.job_title,
          phone: creating.phone,
          notes: creating.notes,
          access,
        }),
      });
      const createdPassword = creating.password;
      setCreating(null);
      setMfaNotice({
        title: 'Kredensial Awal & QR MFA Sekali Tampil',
        email: res.user?.email || creating.email,
        password: createdPassword,
        mfa_secret: res.mfa_secret,
        otpauth_uri: res.otpauth_uri,
      });
      onMessage('Pengguna "' + (res.user?.email || creating.email) + '" berhasil dibuat.');
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitProfile(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await iam('/entities/' + entity + '/rbac/users/' + editingProfile.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: editingProfile.full_name,
          employee_id: editingProfile.employee_id,
          job_title: editingProfile.job_title,
          phone: editingProfile.phone,
          notes: editingProfile.notes,
        }),
      });
      onMessage('Profil pengguna "' + editingProfile.email + '" berhasil diperbarui.');
      setEditingProfile(null);
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function runConfirmedOp() {
    if (!confirmOp) return;
    setBusy(true);
    setError('');
    try {
      if (confirmOp.kind === 'status') {
        const { user: u, next } = confirmOp;
        await iam('/entities/' + entity + '/rbac/users/' + u.id + '/status', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: next }),
        });
        onMessage('Status akun ' + u.email + ' diubah menjadi ' + (next ? 'Aktif' : 'Nonaktif') + '.');
      } else if (confirmOp.kind === 'mfa') {
        const u = confirmOp.user;
        const res = await iam('/entities/' + entity + '/rbac/users/' + u.id + '/reset-mfa', { method: 'POST' });
        setMfaNotice({
          title: 'QR & Rahasia MFA Baru (Sekali Tampil)',
          email: u.email,
          mfa_secret: res.mfa_secret,
          otpauth_uri: res.otpauth_uri,
        });
        onMessage('MFA TOTP untuk ' + u.email + ' telah diatur ulang.');
      } else if (confirmOp.kind === 'revoke') {
        const { user: u, assignment } = confirmOp;
        const qs = new URLSearchParams({ account_id: u.id, role: assignment.role, unit_id: assignment.unit_id || '' });
        await iam('/entities/' + entity + '/rbac/assignments?' + qs, { method: 'DELETE' });
        onMessage('Penugasan ' + assignment.role_name + ' dicabut dari ' + u.email + '.');
      } else if (confirmOp.kind === 'bulk-revoke-sessions') {
        let ok = 0;
        const failed = [];
        for (const u of confirmOp.users) {
          try {
            await iam('/entities/' + entity + '/rbac/users/' + u.id + '/revoke-sessions', { method: 'POST' });
            ok++;
          } catch (err) { failed.push(u.email + ': ' + err.message); }
        }
        confirmOp.clear?.();
        onMessage('Sesi dicabut untuk ' + ok + ' pengguna.' + (failed.length ? ' Sebagian gagal: ' + failed.join('; ') : ''));
      } else if (confirmOp.kind === 'bulk-status') {
        let ok = 0;
        const failed = [];
        for (const u of confirmOp.users) {
          try {
            await iam('/entities/' + entity + '/rbac/users/' + u.id + '/status', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: confirmOp.next }),
            });
            ok++;
          } catch (err) { failed.push(u.email + ': ' + err.message); }
        }
        confirmOp.clear?.();
        onMessage(ok + ' akun diubah menjadi ' + (confirmOp.next ? 'Aktif' : 'Nonaktif') + '.' + (failed.length ? ' Sebagian dilewati: ' + failed.join('; ') : ''));
      }
      setConfirmOp(null);
      await onChanged();
    } catch (failure) {
      setError(failure.message);
      setConfirmOp(null);
    } finally {
      setBusy(false);
    }
  }

  async function submitResetPassword(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await iam('/entities/' + entity + '/rbac/users/' + resetPwdUser.id + '/reset-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: newPassword }),
      });
      onMessage('Kata sandi ' + resetPwdUser.email + ' telah diatur ulang dan seluruh sesi dicabut.');
      setResetPwdUser(null);
      setNewPassword('');
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function revokeSessions(u) {
    setError('');
    try {
      const res = await iam('/entities/' + entity + '/rbac/users/' + u.id + '/revoke-sessions', { method: 'POST' });
      onMessage((res?.revoked || 0) + ' sesi aktif milik ' + u.email + ' telah dicabut.');
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function grantRole(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const roleObj = roles.find((r) => r.code === assigningUser.role);
      const { user, previous, role, unit_id } = assigningUser;
      const target = { role, unit_id: roleObj?.scope_type === 'ENTITY' ? '' : unit_id };
      await iam('/entities/' + entity + '/rbac/assignments', {
        method: previous ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_id: user.id,
          ...(previous ? { from: { role: previous.role, unit_id: previous.unit_id || '' }, to: target } : target),
        }),
      });
      onMessage(previous ? 'Penugasan peran berhasil diubah.' : 'Penugasan peran berhasil ditambahkan.');
      setAssigningUser(null);
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitUnmask(event) {
    event.preventDefault();
    if (!unmaskDialog) return;
    setUnmaskDialog((prev) => ({ ...prev, busy: true, error: '' }));
    try {
      const res = await iam('/entities/' + entity + '/rbac/users/' + unmaskDialog.user.id + '/unmask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: unmaskDialog.reason.trim() }),
      });
      setUnmaskDialog((prev) => ({
        ...prev,
        busy: false,
        result: {
          full_name: prev.user.full_name,
          email: prev.user.email,
          employee_id: res.employee_id || '',
          phone: res.phone || '',
        },
      }));
      showToast('Akses buka samaran profil tercatat pada log audit.');
    } catch (failure) {
      setUnmaskDialog((prev) => ({ ...prev, busy: false, error: failure.message }));
    }
  }

  const assignRoleMeta = assigningUser ? roles.find((r) => r.code === assigningUser.role) : null;
  const previousAssignment = assigningUser?.previous;
  const unchangedAssignment = previousAssignment?.role === assigningUser?.role &&
    (previousAssignment?.unit_id || '') === (assignRoleMeta?.scope_type === 'ENTITY' ? '' : assigningUser?.unit_id);

  return <section className="rbac-section" aria-label="Pengguna dan penugasan peran">
    <div className="rbac-section-head">
      <div>
        <h2>Pengguna &amp; Penugasan Akses</h2>
        <p className="rbac-muted">Kelola akun internal, profil pegawai, status aktif, keamanan MFA/sesi, serta penugasan peran per struktur organisasi.</p>
      </div>
      {capabilities?.can_manage_users && (
        <div className="draft-actions">
          <button type="button" className="secondary" onClick={() => setBulkImportOpen(true)}>
            <Icon name="upload" size={16} /> Impor CSV
          </button>
          <button type="button" onClick={openCreate}><Icon name="plus" size={16} /> Tambah pengguna</button>
        </div>
      )}
    </div>

    {error && !creating && !editingProfile && !assigningUser && !resetPwdUser && <p role="alert" className="error">{error}</p>}

    <DataTable
      label="Daftar pengguna RBAC"
      caption="Daftar akun pengguna dan penugasan peran RBAC"
      rows={filtered}
      getRowLabel={(u) => u.full_name || u.email}
      defaultSort={{ key: 'user', dir: 'ascending' }}
      searchable
      searchPlaceholder="Cari nama, email, NIP, jabatan, atau struktur…"
      searchValue={query}
      onSearchChange={setQuery}
      filters={[
        {
          key: 'role',
          label: 'Filter peran',
          value: roleFilter,
          onChange: setRoleFilter,
          searchPlaceholder: 'Cari peran…',
          options: [
            { value: '', label: 'Semua peran' },
            ...roles.map((r) => ({ value: r.code, label: r.name })),
          ],
        },
        {
          key: 'status',
          label: 'Filter status akun',
          value: statusFilter,
          onChange: setStatusFilter,
          searchPlaceholder: 'Cari status akun…',
          options: [
            { value: '', label: 'Semua status' },
            { value: 'active', label: 'Aktif' },
            { value: 'disabled', label: 'Nonaktif' },
          ],
        },
      ]}
      exportable
      exportFilename="daftar-pengguna-rbac"
      columnToggle
      emptyText="Tidak ada pengguna yang cocok pada lingkup ini."
      bulkActions={capabilities?.can_manage_users ? (selectedUsers, clearSelection) => (
        <>
          <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmOp({
            kind: 'bulk-revoke-sessions',
            users: selectedUsers,
            clear: clearSelection,
          })}>
            Cabut sesi ({selectedUsers.reduce((sum, u) => sum + (u.active_sessions || 0), 0)})
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmOp({
            kind: 'bulk-status',
            users: selectedUsers,
            next: true,
            clear: clearSelection,
          })}>Aktifkan</button>
          <button type="button" className="secondary danger-text" disabled={busy} onClick={() => setConfirmOp({
            kind: 'bulk-status',
            users: selectedUsers,
            next: false,
            clear: clearSelection,
          })}>Nonaktifkan</button>
        </>
      ) : undefined}
      columns={[
        {
          key: 'user', label: 'Pengguna', header: true,
          sortValue: (u) => (u.full_name || u.email || '').toLowerCase(),
          exportValue: (u) => [u.full_name, u.email, u.employee_id ? u.employee_id + ' (tersamar)' : '', u.job_title].filter(Boolean).join(' · '),
          render: (u) => <div className="rbac-user-cell">
            <strong>{u.full_name || u.email}</strong>
            <small>{u.email}</small>
            {(u.employee_id || u.job_title) && (
              <small className="rbac-muted">
                {[u.employee_id ? u.employee_id + ' (tersamar)' : '', u.job_title].filter(Boolean).join(' · ')}
              </small>
            )}
          </div>,
        },
        {
          key: 'status', label: 'Status & Sesi',
          sortValue: (u) => (u.enabled ? 1000 : 0) + (u.active_sessions || 0),
          exportValue: (u) => `${u.enabled ? 'Aktif' : 'Nonaktif'} (${u.active_sessions || 0} sesi aktif)`,
          render: (u) => <div className="rbac-stack-sm">
            <span className={'rbac-badge ' + (u.enabled ? 'ok' : 'warn')}>{u.enabled ? 'Aktif' : 'Nonaktif'}</span>
            <small>{u.active_sessions} sesi aktif</small>
          </div>,
        },
        {
          key: 'assignments', label: 'Penugasan Peran & Struktur',
          sortValue: (u) => (u.assignments || []).map((a) => a.role_name + ' ' + (a.unit_name || '')).join(', '),
          exportValue: (u) => (u.assignments || []).length === 0 ? 'Belum ditugaskan' : u.assignments.map((a) => `${a.role_name} (${u.system_access && a.role === 'ROLE_SUPER_ADMIN' && !a.unit_id ? 'Seluruh entitas' : a.unit_name || 'Lingkup Entitas'})`).join('; '),
          render: (u) => <div className="rbac-attr-chips">
            {u.assignments.length === 0 && <small className="rbac-muted">Belum ditugaskan</small>}
            {u.assignments.map((a) => (
              <span key={a.role + ':' + (a.unit_id || 'entity')} className="rbac-chip">
                <strong>{a.role_name}</strong> · {u.system_access && a.role === 'ROLE_SUPER_ADMIN' && !a.unit_id ? 'Seluruh entitas' : a.unit_name || 'Lingkup Entitas'}
                {capabilities?.can_assign_roles && u.manageable &&
                  (capabilities.is_entity_admin || (a.unit_id && capabilities.managed_unit_ids?.includes(a.unit_id))) &&
                  !(!a.unit_id && ['ROLE_SUPER_ADMIN', 'ROLE_ENTITY_OWNER'].includes(a.role)) &&
                  <button type="button" className="rbac-chip-edit" aria-label={'Ubah peran ' + a.role_name} title="Ubah peran"
                    onClick={() => {
                      setError('');
                      setAssigningUser({ user: u, previous: a, role: a.role, unit_id: a.unit_id || '' });
                    }}><Icon name="pen" size={15} /></button>}
                {capabilities?.can_assign_roles && u.manageable && !(u.system_access && a.role === 'ROLE_SUPER_ADMIN' && !a.unit_id) && (
                  <button type="button" className="rbac-chip-remove" aria-label={'Cabut ' + a.role_name}
                    onClick={() => setConfirmOp({ kind: 'revoke', user: u, assignment: a })}>×</button>
                )}
              </span>
            ))}
          </div>,
        },
          {
            key: 'actions', label: 'Tindakan',
            render: (u) => <div className="rbac-inline-actions">
              {capabilities?.can_assign_roles && u.manageable && <button type="button" className="secondary" onClick={() => {
                setError('');
                setAssigningUser({
                  user: u,
                  role: assignableRoles[0]?.code || '',
                  unit_id: capabilities.is_entity_admin ? '' : (activeStructures[0]?.id || ''),
                });
              }}>+ Peran</button>}
              {capabilities?.can_manage_users && u.manageable && (
                <DisclosureMenu className="rbac-row-menu" panelClassName="rbac-row-menu-panel" panelLabel={'Aksi untuk ' + u.email}
                  summary={<summary aria-label={'Menu tindakan ' + u.email}>⋯</summary>}>
                  <button type="button" className="secondary" onClick={() => { setError(''); setEditingProfile({ ...u }); }}>Ubah profil</button>
                  {capabilities?.can_unmask_pdp && (u.has_employee_id || u.has_phone) && (
                    <button type="button" className="secondary" onClick={() => { setError(''); setUnmaskDialog({ user: u, reason: '', result: null, busy: false, error: '' }); }}>
                      Lihat NIP/Kontak penuh
                    </button>
                  )}
                  <button type="button" className="secondary" onClick={() => { setError(''); setResetPwdUser(u); setNewPassword(randomPassword()); }}>Atur ulang sandi</button>
                  <button type="button" className="secondary" onClick={() => setConfirmOp({ kind: 'mfa', user: u })}>Atur ulang MFA</button>
                  {u.active_sessions > 0 && <button type="button" className="secondary" onClick={() => revokeSessions(u)}>Cabut sesi ({u.active_sessions})</button>}
                  <button type="button" className={'secondary' + (u.enabled ? ' danger-text' : '')}
                    onClick={() => setConfirmOp({ kind: 'status', user: u, next: !u.enabled })}>
                    {u.enabled ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                  </button>
                </DisclosureMenu>
              )}
            </div>,
          },
        ]}
      />

    {creating && (
      <WorkspaceDialog title="Tambah Pengguna Baru" className="rbac-dialog-wide" onClose={() => setCreating(null)}>
        <form onSubmit={submitCreate} className="rbac-form" aria-busy={busy}>
          <p className="pdp-inline-banner is-general" role="note">
            <Icon name="shield" size={15} />{' '}
            <strong>Prinsip Minimalisasi UU PDP:</strong> NIP dan kontak kerja bersifat opsional serta otomatis disamarkan pada daftar akun. Isi hanya bila diperlukan untuk administrasi kepegawaian.
          </p>
          <div className="rbac-two-col">
            <div>
              <label htmlFor="usr-name">Nama lengkap</label>
              <input id="usr-name" required minLength={2} maxLength={120} value={creating.full_name}
                onChange={(e) => setCreating((prev) => ({ ...prev, full_name: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="usr-email">Email akun</label>
              <input id="usr-email" type="email" required maxLength={254} value={creating.email}
                onChange={(e) => setCreating((prev) => ({ ...prev, email: e.target.value }))} />
            </div>
          </div>
          <div className="rbac-two-col">
            <div>
              <label htmlFor="usr-nip">NIP / ID Pegawai (opsional)</label>
              <input id="usr-nip" maxLength={40} value={creating.employee_id}
                onChange={(e) => setCreating((prev) => ({ ...prev, employee_id: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="usr-job">Jabatan (opsional)</label>
              <input id="usr-job" maxLength={120} value={creating.job_title}
                onChange={(e) => setCreating((prev) => ({ ...prev, job_title: e.target.value }))} />
            </div>
          </div>
          <div className="rbac-two-col">
            <div>
              <label htmlFor="usr-pwd">Kata sandi awal (min. 12 karakter)</label>
              <div className="rbac-inline-input">
                <input id="usr-pwd" required minLength={12} maxLength={256} value={creating.password}
                  onChange={(e) => setCreating((prev) => ({ ...prev, password: e.target.value }))} />
                <button type="button" className="secondary" onClick={() => {
                  navigator.clipboard?.writeText(creating.password).then(() => showToast('Kata sandi awal disalin.', 'info')).catch(() => {});
                }}>Salin</button>
                <button type="button" className="secondary" onClick={() => setCreating((prev) => ({ ...prev, password: randomPassword() }))}>Acak</button>
              </div>
            </div>
            <div>
              <label htmlFor="usr-phone">Kontak kerja (opsional)</label>
              <input id="usr-phone" maxLength={32} value={creating.phone}
                onChange={(e) => setCreating((prev) => ({ ...prev, phone: e.target.value }))} />
            </div>
          </div>

          <div className="rbac-subblock">
            <h3>Akses awal</h3>
            {capabilities?.can_manage_system_access && <fieldset className="rbac-two-col">
              <legend>Jenis akses</legend>
              {Object.entries({ ORGANIZATION: 'Akses Organisasi', SYSTEM: 'Akses Sistem' }).map(([value, label]) => (
                <label key={value} className="checkbox-label"><input type="radio" name="initial-access" value={value}
                  checked={creating.access_mode === value} onChange={() => setCreating((prev) => ({ ...prev, access_mode: value }))} />{label}</label>
              ))}
            </fieldset>}
            {creating.access_mode === 'SYSTEM' ? <>
              <label htmlFor="usr-system-role">Peran sistem</label>
              <Select2 id="usr-system-role" required value={creating.system_role}
                searchPlaceholder="Cari peran sistem…"
                onChange={(e) => setCreating((prev) => ({ ...prev, system_role: e.target.value }))}>
                <option value="">Pilih peran sistem</option><option value="ROLE_SUPER_ADMIN">Administrator Sistem</option>
              </Select2>
              {creating.system_role && <p role="status"><strong>Administrator Sistem · Seluruh entitas.</strong> Berlaku juga untuk entitas yang dibuat kemudian.</p>}
            </> : <>
            <div className="rbac-two-col">
              <div>
                <label htmlFor="usr-entity">Entitas</label>
                <input id="usr-entity" readOnly value={entityName} />
              </div>
                <div>
                  <label htmlFor="usr-unit">Unit {capabilities?.is_entity_admin ? '(opsional)' : '(wajib)'}</label>
                  <Select2
                    id="usr-unit"
                    required={!capabilities?.is_entity_admin}
                    value={creating.unit_id}
                    allowClear={Boolean(capabilities?.is_entity_admin)}
                    clearValue=""
                    groupTabs="auto"
                    dropdownMinWidth={360}
                    searchPlaceholder="Cari dinas, kecamatan, kelurahan, atau unit…"
                    options={[
                      {
                        value: '',
                        label: capabilities?.is_entity_admin ? 'Lingkup entitas' : 'Pilih unit',
                        group: 'Lingkup utama',
                        disabled: !capabilities?.is_entity_admin,
                      },
                      ...activeStructures.map((s) => ({
                        value: s.id,
                        label: s.name,
                        badge: s.level_name || '',
                        group: s.level_name || 'Unit kerja',
                        subtitle: s.path?.length > 1 ? s.path.slice(0, -1).join(' › ') : '',
                        keywords: [s.level_name, s.code, s.name, ...(s.path || [])].filter(Boolean).join(' '),
                      })),
                    ]}
                    onChange={(e) => setCreating((prev) => ({ ...prev, unit_id: e.target.value }))}
                  />
                </div>
            </div>
            <p className="rbac-muted">Peran awal <strong>Anggota</strong> memberi akses membuat dan mengelola formulir sendiri. Peran pengelola dapat ditambahkan kemudian.</p>
            </>}
          </div>

          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setCreating(null)}>Batal</button>
            <button type="submit" disabled={busy}>{busy ? 'Membuat akun…' : 'Buat pengguna'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}

    {editingProfile && (
      <WorkspaceDialog title={'Ubah Profil · ' + editingProfile.email} onClose={() => setEditingProfile(null)}>
        <form onSubmit={submitProfile} className="rbac-form" aria-busy={busy}>
          <p className="pdp-inline-banner is-general" role="note">
            <Icon name="shield" size={15} />{' '}
            <strong>Pelindungan Data Pegawai (UU PDP):</strong> NIP dan kontak kerja ditampilkan tersamar. Biarkan nilai tersamar apa adanya bila tidak berubah, atau tulis nilai baru / kosongkan untuk menghapus. Jangan catat NIK atau data sensitif pada catatan internal.
          </p>
          <label htmlFor="prof-name">Nama lengkap</label>
          <input id="prof-name" maxLength={120} value={editingProfile.full_name}
            onChange={(e) => setEditingProfile((prev) => ({ ...prev, full_name: e.target.value }))} />
          <label htmlFor="prof-nip">NIP / ID Pegawai (opsional)</label>
          <input id="prof-nip" maxLength={40} value={editingProfile.employee_id}
            onChange={(e) => setEditingProfile((prev) => ({ ...prev, employee_id: e.target.value }))} />
          <label htmlFor="prof-job">Jabatan (opsional)</label>
          <input id="prof-job" maxLength={120} value={editingProfile.job_title}
            onChange={(e) => setEditingProfile((prev) => ({ ...prev, job_title: e.target.value }))} />
          <label htmlFor="prof-phone">Kontak kerja (opsional)</label>
          <input id="prof-phone" maxLength={32} value={editingProfile.phone}
            onChange={(e) => setEditingProfile((prev) => ({ ...prev, phone: e.target.value }))} />
          <label htmlFor="prof-notes">Catatan internal (tanpa data sensitif)</label>
          <textarea id="prof-notes" rows={2} maxLength={400} value={editingProfile.notes}
            onChange={(e) => setEditingProfile((prev) => ({ ...prev, notes: e.target.value }))} />
          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setEditingProfile(null)}>Batal</button>
            <button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan profil'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}

    {unmaskDialog && (
      <WorkspaceDialog title={'Buka Samaran Profil (Teraudit) · ' + unmaskDialog.user.email} onClose={() => setUnmaskDialog(null)}>
        {!unmaskDialog.result ? (
          <form onSubmit={submitUnmask} className="rbac-form" aria-busy={unmaskDialog.busy}>
            <p className="pdp-inline-banner is-specific">
              <Icon name="shield" size={15} />{' '}
              Tindakan ini akan membuka nilai asli NIP dan kontak kerja pegawai secara sementara dan <strong>mencatat alasan Anda pada Riwayat Audit RBAC</strong> (tanpa menyimpan nilai asli di log).
            </p>
            <label htmlFor="unmask-reason">Alasan akses data profil (min. 5 karakter)</label>
            <input id="unmask-reason" required minLength={5} maxLength={240} value={unmaskDialog.reason}
              placeholder="Contoh: Verifikasi NIP pegawai untuk penugasan admin OPD"
              onChange={(e) => setUnmaskDialog((prev) => ({ ...prev, reason: e.target.value, error: '' }))} />
            {unmaskDialog.error && <p role="alert" className="error">{unmaskDialog.error}</p>}
            <div className="rbac-form-foot">
              <button type="button" className="secondary" onClick={() => setUnmaskDialog(null)}>Batal</button>
              <button type="submit" disabled={unmaskDialog.busy}>{unmaskDialog.busy ? 'Memverifikasi…' : 'Buka samaran'}</button>
            </div>
          </form>
        ) : (
          <div className="rbac-secret-box">
            <p className="rbac-muted">Nilai profil berikut hanya ditampilkan pada jendela ini dan tidak disimpan di cache browser. Tutup dialog setelah selesai.</p>
            <dl className="quick-publish-summary">
              <div><dt>Nama lengkap</dt><dd>{unmaskDialog.result.full_name || '—'}</dd></div>
              <div><dt>Email akun</dt><dd>{unmaskDialog.result.email || unmaskDialog.user.email}</dd></div>
              <div><dt>NIP / ID Pegawai</dt><dd><strong>{unmaskDialog.result.employee_id || '(Kosong)'}</strong></dd></div>
              <div><dt>Kontak kerja</dt><dd><strong>{unmaskDialog.result.phone || '(Kosong)'}</strong></dd></div>
            </dl>
            <div className="rbac-form-foot">
              <button type="button" onClick={() => setUnmaskDialog(null)}>Tutup &amp; bersihkan</button>
            </div>
          </div>
        )}
      </WorkspaceDialog>
    )}

    {assigningUser && (
      <WorkspaceDialog title={(previousAssignment ? 'Ubah Peran · ' : 'Tugaskan Peran · ') + assigningUser.user.email} onClose={() => setAssigningUser(null)}>
        <form onSubmit={grantRole} className="rbac-form" aria-busy={busy}>
          {previousAssignment && <p className="rbac-muted">Penugasan saat ini <strong>{previousAssignment.role_name}</strong> · {previousAssignment.unit_name || 'Lingkup Entitas'}</p>}
          <label htmlFor="asg-role">Pilih peran</label>
          <Select2 id="asg-role" required value={assigningUser.role} searchPlaceholder="Cari peran…"
            onChange={(e) => setAssigningUser((prev) => ({ ...prev, role: e.target.value }))}>
            {assignableRoles.filter((r) => !previousAssignment || !['ROLE_SUPER_ADMIN', 'ROLE_ENTITY_OWNER'].includes(r.code))
              .map((r) => <option key={r.code} value={r.code}>{r.name} ({SCOPE_LABELS[r.scope_type]})</option>)}
          </Select2>
          {assignRoleMeta && assignRoleMeta.scope_type !== 'ENTITY' && (
            <>
              <label htmlFor="asg-unit">Pilih struktur / unit</label>
              <Select2
                id="asg-unit"
                required={assignRoleMeta.scope_type === 'UNIT' || !capabilities?.is_entity_admin}
                value={assigningUser.unit_id}
                allowClear={Boolean(capabilities?.is_entity_admin && assignRoleMeta.scope_type === 'BOTH')}
                clearValue=""
                groupTabs="auto"
                dropdownMinWidth={360}
                searchPlaceholder="Cari dinas, kecamatan, kelurahan, atau unit…"
                options={[
                  ...(capabilities?.is_entity_admin && assignRoleMeta.scope_type === 'BOTH' ? [{
                    value: '',
                    label: 'Lingkup Entitas',
                    group: 'Lingkup utama',
                  }] : []),
                  ...activeStructures.map((s) => ({
                    value: s.id,
                    label: s.name,
                    badge: s.level_name || '',
                    group: s.level_name || 'Unit kerja',
                    subtitle: s.path?.length > 1 ? s.path.slice(0, -1).join(' › ') : '',
                    keywords: [s.level_name, s.code, s.name, ...(s.path || [])].filter(Boolean).join(' '),
                  })),
                ]}
                onChange={(e) => setAssigningUser((prev) => ({ ...prev, unit_id: e.target.value }))}
              />
            </>
          )}
          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setAssigningUser(null)}>Batal</button>
            <button type="submit" disabled={busy || !assignRoleMeta || Boolean(previousAssignment && unchangedAssignment) ||
              (assignRoleMeta.scope_type === 'UNIT' && !assigningUser.unit_id)}>
              {busy ? 'Menyimpan…' : previousAssignment ? 'Simpan perubahan peran' : 'Tambahkan penugasan'}
            </button>
          </div>
        </form>
      </WorkspaceDialog>
    )}

    {resetPwdUser && (
      <WorkspaceDialog title={'Atur Ulang Sandi · ' + resetPwdUser.email} onClose={() => setResetPwdUser(null)}>
        <form onSubmit={submitResetPassword} className="rbac-form" aria-busy={busy}>
          <p className="rbac-muted">Seluruh sesi aktif milik pengguna ini akan dicabut segera setelah sandi baru disimpan.</p>
          <label htmlFor="rst-pwd">Kata sandi baru (min. 12 karakter)</label>
          <div className="rbac-inline-input">
            <input id="rst-pwd" required minLength={12} maxLength={256} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <button type="button" className="secondary" onClick={() => setNewPassword(randomPassword())}>Acak</button>
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setResetPwdUser(null)}>Batal</button>
            <button type="submit" disabled={busy}>{busy ? 'Memperbarui…' : 'Simpan sandi baru'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}

    {confirmOp && (
      <ConfirmDialog
        title={
          confirmOp.kind === 'status' ? (confirmOp.next ? 'Aktifkan akun pengguna?' : 'Nonaktifkan akun pengguna?') :
          confirmOp.kind === 'bulk-status' ? (confirmOp.next ? 'Aktifkan akun terpilih?' : 'Nonaktifkan akun terpilih?') :
          confirmOp.kind === 'bulk-revoke-sessions' ? 'Cabut sesi pengguna terpilih?' :
          confirmOp.kind === 'mfa' ? 'Atur ulang MFA TOTP?' : 'Cabut penugasan peran?'
        }
        message={
          confirmOp.kind === 'status' ? (confirmOp.next ? 'Aktifkan kembali akun ' : 'Nonaktifkan dan cabut seluruh sesi aktif akun ') + confirmOp.user.email + '?' :
          confirmOp.kind === 'bulk-status' ? (confirmOp.next ? 'Aktifkan ' : 'Nonaktifkan ') + confirmOp.users.length + ' akun pengguna terpilih?' :
          confirmOp.kind === 'bulk-revoke-sessions' ? 'Cabut seluruh sesi aktif untuk ' + confirmOp.users.length + ' pengguna terpilih?' :
          confirmOp.kind === 'mfa' ? 'Atur ulang kode autentikator MFA untuk ' + confirmOp.user.email + '?' :
          'Cabut peran "' + confirmOp.assignment.role_name + '" dari ' + confirmOp.user.email + '?'
        }
        detail={
          confirmOp.kind === 'mfa' ? 'Sesi aktif pengguna akan segera dicabut dan kunci MFA baru hanya ditampilkan sekali.' :
          (confirmOp.kind === 'status' || confirmOp.kind === 'bulk-status') && !confirmOp.next ? 'Pengguna tidak dapat masuk sampai akun diaktifkan kembali. Akun Anda sendiri dan pengelola terakhir tetap dilindungi server.' : ''
        }
        confirmLabel={
          confirmOp.kind === 'status' || confirmOp.kind === 'bulk-status' ? (confirmOp.next ? 'Aktifkan' : 'Nonaktifkan') :
          confirmOp.kind === 'bulk-revoke-sessions' ? 'Cabut sesi' :
          confirmOp.kind === 'mfa' ? 'Atur ulang MFA' : 'Cabut peran'
        }
        danger={confirmOp.kind === 'bulk-revoke-sessions' || confirmOp.kind === 'mfa' || confirmOp.kind === 'revoke' || !confirmOp.next}
        busy={busy}
        onCancel={() => setConfirmOp(null)}
        onConfirm={runConfirmedOp}
      />
    )}

    {mfaNotice && (
      <WorkspaceDialog title={mfaNotice.title} className="rbac-dialog-wide" onClose={() => setMfaNotice(null)}>
        <div className="rbac-secret-box">
          <p className="rbac-muted">Pindai kode QR memakai aplikasi autentikator (Google Authenticator / Aegis / Microsoft Authenticator) atau salin kunci berikut secara aman. Rahasia ini <strong>hanya ditampilkan sekali</strong> dan tidak dapat dilihat ulang sesudah dialog ditutup.</p>
          <div className="rbac-mfa-grid">
            <QrCodeCanvas value={mfaNotice.otpauth_uri} label={'Kode QR MFA untuk ' + mfaNotice.email} cell={4} />
            <div className="rbac-secret-box">
              <p><strong>Email akun:</strong> {mfaNotice.email}</p>
              {mfaNotice.password && (
                <div>
                  <label htmlFor="mfa-init-pwd">Kata sandi awal</label>
                  <div className="rbac-inline-input">
                    <input id="mfa-init-pwd" readOnly value={mfaNotice.password} />
                    <button type="button" className="secondary" onClick={() => {
                      navigator.clipboard?.writeText(mfaNotice.password).then(() => showToast('Kata sandi awal disalin.', 'info')).catch(() => {});
                    }}>Salin</button>
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="mfa-seed">Kunci TOTP (Base32)</label>
                <div className="rbac-inline-input">
                  <input id="mfa-seed" readOnly value={mfaNotice.mfa_secret} />
                  <button type="button" className="secondary" onClick={() => {
                    navigator.clipboard?.writeText(mfaNotice.mfa_secret).then(() => showToast('Kunci MFA disalin.', 'info')).catch(() => {});
                  }}>Salin</button>
                </div>
              </div>
              <div>
                <label htmlFor="mfa-uri">URI Aplikasi Autentikator</label>
                <input id="mfa-uri" readOnly value={mfaNotice.otpauth_uri} />
              </div>
            </div>
          </div>
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => {
              const summary = [
                'Akun Teman Dinamis',
                'Email: ' + mfaNotice.email,
                ...(mfaNotice.password ? ['Kata sandi awal: ' + mfaNotice.password] : []),
                'Kunci MFA (Base32): ' + mfaNotice.mfa_secret,
              ].join('\n');
              navigator.clipboard?.writeText(summary).then(() => showToast('Ringkasan kredensial disalin.', 'info')).catch(() => {});
            }}>Salin ringkasan</button>
            <button type="button" onClick={() => setMfaNotice(null)}>Saya sudah menyimpannya</button>
          </div>
        </div>
      </WorkspaceDialog>
    )}
    {bulkImportOpen && (
      <UserBulkImportDialog
        entity={entity}
        users={users}
        structures={structures}
        capabilities={capabilities}
        onClose={() => setBulkImportOpen(false)}
        onCompleted={onChanged}
      />
    )}
  </section>;
}

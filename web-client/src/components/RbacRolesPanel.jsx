import React, { useMemo, useState } from 'react';
import { iam } from '../api/http';
import { Icon } from './Icon';
import { WorkspaceDialog } from './WorkspaceDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { Select2 } from './Select2';

import { SCOPE_LABELS } from '../utils/rbac';

export function RolesPanel({ entity, roles, permissionCatalog, canManage, onChanged, onMessage }) {
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const groupedCatalog = useMemo(() => {
    const groups = new Map();
    for (const item of permissionCatalog || []) {
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
    }
    return Array.from(groups.entries());
  }, [permissionCatalog]);

  const permLabels = useMemo(() => Object.fromEntries((permissionCatalog || []).map((p) => [p.code, p.label])), [permissionCatalog]);

  function openNew() {
    setError('');
    setEditing({ isNew: true, code: 'ROLE_', name: '', description: '', scope_type: 'UNIT', permissions: ['form:create'], active: true });
  }

  function openEdit(role) {
    setError('');
    setEditing({
      isNew: false,
      code: role.code,
      name: role.name,
      description: role.description || '',
      scope_type: role.scope_type,
      permissions: [...(role.permissions || [])],
      active: role.active,
    });
  }

  function togglePerm(code) {
    setEditing((prev) => {
      const exists = prev.permissions.includes(code);
      return {
        ...prev,
        permissions: exists ? prev.permissions.filter((p) => p !== code) : [...prev.permissions, code],
      };
    });
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        code: editing.code,
        name: editing.name,
        description: editing.description,
        scope_type: editing.scope_type,
        permissions: editing.permissions,
        active: editing.active,
      };
      if (editing.isNew) {
        await iam('/entities/' + entity + '/rbac/roles', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        onMessage('Peran kustom "' + editing.name + '" berhasil dibuat.');
      } else {
        await iam('/entities/' + entity + '/rbac/roles/' + encodeURIComponent(editing.code), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        onMessage('Peran kustom "' + editing.name + '" berhasil diperbarui.');
      }
      setEditing(null);
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!deleteTarget) return;
    const role = deleteTarget;
    setBusy(true);
    setError('');
    try {
      await iam('/entities/' + entity + '/rbac/roles/' + encodeURIComponent(role.code), { method: 'DELETE' });
      setDeleteTarget(null);
      onMessage('Peran kustom "' + role.name + '" telah dihapus.');
      await onChanged();
    } catch (failure) {
      setError(failure.message);
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  return <section className="rbac-section" aria-label="Peran dan matriks akses">
    <div className="rbac-section-head">
      <div>
        <h2>Peran &amp; Matriks Akses</h2>
        <p className="rbac-muted">Pengelola entitas dapat menambahkan peran kustom sesuai kebutuhan OPD atau unit.</p>
      </div>
      {canManage && <button type="button" onClick={openNew}><Icon name="plus" size={16} /> Buat peran kustom</button>}
    </div>
    {error && !editing && <p role="alert" className="error">{error}</p>}

    <div className="rbac-card-grid">
      {roles.map((role) => (
        <article key={role.code} className="rbac-card">
          <div className="rbac-card-head">
            <div>
              <h3>{role.name}</h3>
              <span className="rbac-code">{role.code}</span>
            </div>
            <div className="rbac-inline-badges">
              <span className={'rbac-badge ' + (role.is_system ? 'level' : 'ok')}>{role.is_system ? 'Sistem' : 'Kustom'}</span>
              <span className="rbac-badge muted">{SCOPE_LABELS[role.scope_type] || role.scope_type}</span>
              {!role.active && <span className="rbac-badge warn">Nonaktif</span>}
            </div>
          </div>
          {role.description && <p className="rbac-card-desc">{role.description}</p>}
          <div className="rbac-attr-chips">
            {role.permissions.length === 0 ? <small className="rbac-muted">Tanpa izin ruang kerja</small> :
              role.permissions.map((perm) => <span key={perm} className="rbac-chip" title={perm}>{permLabels[perm] || perm}</span>)}
          </div>
          <div className="rbac-card-foot">
            <small>{role.assignment_count} penugasan aktif</small>
            {canManage && !role.is_system && (
              <div className="rbac-inline-actions">
                <button type="button" className="secondary" onClick={() => openEdit(role)}>Ubah</button>
                <button type="button" className="secondary danger-text" disabled={role.assignment_count > 0} onClick={() => setDeleteTarget(role)}>Hapus</button>
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
    {deleteTarget && (
      <ConfirmDialog title="Hapus peran kustom?" message={'Hapus peran "' + deleteTarget.name + '" (' + deleteTarget.code + ')?'}
        confirmLabel="Hapus peran" danger busy={busy} onCancel={() => setDeleteTarget(null)} onConfirm={confirmRemove} />
    )}

    {editing && (
      <WorkspaceDialog title={editing.isNew ? 'Buat Peran Kustom' : 'Ubah Peran Kustom'} className="rbac-dialog-wide" onClose={() => setEditing(null)}>
        <form onSubmit={save} className="rbac-form" aria-busy={busy}>
          <div className="rbac-two-col">
            <div>
              <label htmlFor="role-name">Nama peran</label>
              <input id="role-name" required minLength={2} maxLength={100} value={editing.name}
                placeholder="Mis. Pengelola PDP Dinas"
                onChange={(e) => setEditing((prev) => ({ ...prev, name: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="role-code">Kode peran (ROLE_*)</label>
              <input id="role-code" required disabled={!editing.isNew} value={editing.code}
                pattern="ROLE_[A-Z0-9_]{2,48}" placeholder="ROLE_OPERATOR_PDP"
                onChange={(e) => setEditing((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))} />
            </div>
          </div>

          <div className="rbac-two-col">
            <div>
              <label htmlFor="role-scope">Lingkup penugasan</label>
              <Select2 id="role-scope" value={editing.scope_type} searchPlaceholder="Cari lingkup penugasan…" onChange={(e) => {
                const nextScope = e.target.value;
                setEditing((prev) => ({
                  ...prev,
                  scope_type: nextScope,
                  permissions: nextScope === 'UNIT'
                    ? prev.permissions.filter((p) => !(permissionCatalog || []).find((m) => m.code === p)?.entity_only)
                    : prev.permissions,
                }));
              }}>
                <option value="UNIT">Struktur / Unit saja</option>
                <option value="ENTITY">Lingkup Entitas saja</option>
                <option value="BOTH">Entitas atau Struktur / Unit</option>
              </Select2>
            </div>
            <div>
              <label htmlFor="role-desc">Deskripsi peran</label>
              <input id="role-desc" maxLength={400} value={editing.description}
                onChange={(e) => setEditing((prev) => ({ ...prev, description: e.target.value }))} />
            </div>
          </div>

          {!editing.isNew && (
            <label className="rbac-check-row">
              <input type="checkbox" checked={editing.active} onChange={(e) => setEditing((prev) => ({ ...prev, active: e.target.checked }))} />
              <span>Peran aktif</span>
            </label>
          )}

          <div className="rbac-subblock">
            <h3>Matriks Izin ({editing.permissions.length} dipilih)</h3>
            {groupedCatalog.map(([group, perms]) => (
              <fieldset key={group} className="rbac-perm-group">
                <legend>{group}</legend>
                <div className="rbac-perm-grid">
                  {perms.map((perm) => {
                    const blockedByUnitScope = editing.scope_type === 'UNIT' && perm.entity_only;
                    return (
                      <label key={perm.code} className={'rbac-perm-item' + (blockedByUnitScope ? ' disabled' : '')}>
                        <input type="checkbox" disabled={blockedByUnitScope}
                          checked={editing.permissions.includes(perm.code)}
                          onChange={() => togglePerm(perm.code)} />
                        <span>
                          <strong>{perm.label}</strong>
                          <small>{perm.code} — {perm.description}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>

          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setEditing(null)}>Batal</button>
            <button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan peran'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}
  </section>;
}

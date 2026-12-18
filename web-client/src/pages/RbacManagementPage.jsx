import React, { useCallback, useEffect, useState } from 'react';
import { iam } from '../api/http';
import { Icon } from '../components/Icon';
import { showToast } from '../components/ConfirmDialog';
import { writeWorkspaceHash } from '../navigation';
import { PatternsPanel, StructuresPanel } from '../components/RbacStructurePanels';
import { AuditPanel, RolesPanel, UsersPanel } from '../components/RbacAccessPanels';

const TABS = [
  ['patterns', 'Pola & Level', 'sitemap'],
  ['structures', 'Struktur & Atribut', 'folder'],
  ['roles', 'Peran & Akses', 'shield'],
  ['users', 'Pengguna & Penugasan', 'users'],
  ['audit', 'Riwayat Audit', 'list'],
];
const TAB_IDS = TABS.map(([id]) => id);

function readInitialRbacTab() {
  const requested = new URLSearchParams(location.hash.slice(1)).get('rbacTab');
  return TAB_IDS.includes(requested) ? requested : 'patterns';
}

export function RbacManagementPage({ entity, entityName, onStructuresChanged }) {
  const [tab, setTab] = useState(readInitialRbacTab);
  const [overview, setOverview] = useState(null);
  const [patterns, setPatterns] = useState([]);
  const [structures, setStructures] = useState([]);
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditQuery, setAuditQuery] = useState('');
  const [auditAction, setAuditAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async (signal) => {
    setError('');
    try {
      const opts = signal ? { signal } : undefined;
      const [ov, pat, str, rl, usr] = await Promise.all([
        iam('/entities/' + entity + '/rbac/overview', opts),
        iam('/entities/' + entity + '/rbac/patterns', opts),
        iam('/entities/' + entity + '/rbac/structures', opts),
        iam('/entities/' + entity + '/rbac/roles', opts),
        iam('/entities/' + entity + '/rbac/users', opts),
      ]);
      if (signal?.aborted) return;
      setOverview(ov);
      setPatterns(pat || []);
      setStructures(str || []);
      setRoles(rl || []);
      setUsers(usr || []);
    } catch (failure) {
      if (!signal?.aborted) setError(failure.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [entity]);

  const loadAudit = useCallback(async (signal) => {
    try {
      const qs = new URLSearchParams({ limit: '80' });
      if (auditAction) qs.set('action', auditAction);
      if (auditQuery.trim()) qs.set('q', auditQuery.trim());
      const items = await iam('/entities/' + entity + '/rbac/audit?' + qs, signal ? { signal } : undefined);
      if (!signal?.aborted) setAuditLogs(items || []);
    } catch (failure) {
      if (!signal?.aborted) setError(failure.message);
    }
  }, [entity, auditAction, auditQuery]);

  useEffect(() => {
    setLoading(true);
    const controller = new AbortController();
    loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  useEffect(() => {
    const sync = () => setTab(readInitialRbacTab());
    addEventListener('td:location', sync);
    addEventListener('hashchange', sync);
    return () => { removeEventListener('td:location', sync); removeEventListener('hashchange', sync); };
  }, []);

  useEffect(() => {
    if (tab !== 'audit') return;
    const controller = new AbortController();
    loadAudit(controller.signal);
    return () => controller.abort();
  }, [tab, loadAudit]);

  async function refreshAll(structuresTouched = false) {
    await loadAll();
    if (tab === 'audit') await loadAudit();
    if (structuresTouched && onStructuresChanged) onStructuresChanged();
  }

  function selectTab(nextTab) {
    setTab(nextTab);
    const params = new URLSearchParams(location.hash.slice(1));
    params.set('page', 'rbac');
    params.set('rbacTab', nextTab);
    writeWorkspaceHash(params);
  }

  function showNotice(message) {
    setNotice(message);
    showToast(message);
  }

  const summary = overview?.summary;
  const caps = overview?.capabilities;

  return <section className="rbac-page" aria-label="Pengelolaan Organisasi, Peran dan Akun">
    <div className="rbac-page-head">
      <div>
        <h1>Pengelolaan Organisasi, Peran &amp; Akun</h1>
        <p className="page-intro">Atur pola dan level sub organisasi, struktur unit kerja beserta atributnya, peran dan hak akses, serta akun pengguna pada entitas aktif.</p>
      </div>
      {caps && (
        <span className="rbac-badge level">
          {caps.is_entity_admin ? 'Pengelola Entitas' : 'Manajer Lingkup Unit (' + (caps.managed_unit_ids?.length || 0) + ' struktur)'}
        </span>
      )}
    </div>

    {summary && (summary.patterns === 0 || summary.structures === 0) && caps?.is_entity_admin && (
      <div className="rbac-onboarding-steps" role="region" aria-label="Panduan penyiapan organisasi">
        <strong>Langkah penyiapan awal organisasi:</strong>
        <ol className="rbac-stepper">
          <li className={summary.patterns > 0 ? 'is-done' : tab === 'patterns' ? 'is-current' : ''}>
            <button type="button" className="quiet-button" onClick={() => selectTab('patterns')}>
              {summary.patterns > 0 ? '✓' : '1.'} Buat Pola &amp; Level
            </button>
          </li>
          <li className={summary.structures > 0 ? 'is-done' : tab === 'structures' ? 'is-current' : ''}>
            <button type="button" className="quiet-button" onClick={() => selectTab('structures')}>
              {summary.structures > 0 ? '✓' : '2.'} Isi Struktur Unit
            </button>
          </li>
          <li className={tab === 'roles' ? 'is-current' : ''}>
            <button type="button" className="quiet-button" onClick={() => selectTab('roles')}>
              3. Tinjau Peran &amp; Hak Akses
            </button>
          </li>
          <li className={summary.users > 1 ? 'is-done' : tab === 'users' ? 'is-current' : ''}>
            <button type="button" className="quiet-button" onClick={() => selectTab('users')}>
              4. Tambah Pengguna &amp; Penugasan
            </button>
          </li>
        </ol>
      </div>
    )}

    {notice && (
      <div className="rbac-notice" role="status">
        <span>{notice}</span>
        <button type="button" className="quiet-button" aria-label="Tutup pemberitahuan" onClick={() => setNotice('')}>×</button>
      </div>
    )}
    {error && <p role="alert" className="error">{error}</p>}

    {summary && (
      <div className="rbac-kpi-grid" aria-label="Ringkasan RBAC">
        <div className="rbac-kpi"><span>Pola Organisasi</span><strong>{summary.patterns}</strong></div>
        <div className="rbac-kpi"><span>Struktur Aktif</span><strong>{summary.active_structures} <small>/ {summary.structures}</small></strong></div>
        <div className="rbac-kpi"><span>Peran</span><strong>{summary.system_roles + summary.custom_roles} <small>({summary.custom_roles} kustom)</small></strong></div>
        <div className="rbac-kpi"><span>Pengguna Aktif</span><strong>{summary.active_users} <small>/ {summary.users}</small></strong></div>
        <div className="rbac-kpi"><span>Penugasan Aktif</span><strong>{summary.assignments}</strong></div>
      </div>
    )}

    <div className="rbac-tabs" role="tablist" aria-label="Bagian Pengelolaan RBAC">
      {TABS.map(([id, label, icon], index) => (
        <button key={id} type="button" role="tab" id={'rbac-tab-' + id} aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          aria-controls={'rbac-panel-' + id} className={tab === id ? 'active' : 'secondary'}
          onClick={() => selectTab(id)}
          onKeyDown={(event) => {
            let target;
            if (event.key === 'ArrowRight') target = TAB_IDS[(index + 1) % TAB_IDS.length];
            if (event.key === 'ArrowLeft') target = TAB_IDS[(index + TAB_IDS.length - 1) % TAB_IDS.length];
            if (event.key === 'Home') target = TAB_IDS[0];
            if (event.key === 'End') target = TAB_IDS[TAB_IDS.length - 1];
            if (!target) return;
            event.preventDefault();
            selectTab(target);
            document.getElementById('rbac-tab-' + target)?.focus();
          }}>
          <Icon name={icon} size={17} /> <span>{label}</span>
        </button>
      ))}
    </div>

    {loading ? (
      <p role="status">Memuat data pengelolaan akun RBAC…</p>
    ) : (
      <div id={'rbac-panel-' + tab} role="tabpanel" aria-labelledby={'rbac-tab-' + tab}>
        {tab === 'patterns' && (
          <PatternsPanel entity={entity} patterns={patterns} canManage={Boolean(caps?.can_manage_patterns)}
            onChanged={() => refreshAll(true)} onMessage={showNotice} />
        )}
        {tab === 'structures' && (
          <StructuresPanel entity={entity} patterns={patterns} structures={structures} capabilities={caps}
            onChanged={() => refreshAll(true)} onMessage={showNotice} />
        )}
        {tab === 'roles' && (
          <RolesPanel entity={entity} roles={roles} permissionCatalog={overview?.permission_catalog || []}
            canManage={Boolean(caps?.can_manage_roles)} onChanged={() => refreshAll(false)} onMessage={showNotice} />
        )}
        {tab === 'users' && (
          <UsersPanel entity={entity} entityName={entityName} users={users} roles={roles} structures={structures} capabilities={caps}
            onChanged={() => refreshAll(false)} onMessage={showNotice} />
        )}
        {tab === 'audit' && (
          <AuditPanel logs={auditLogs} query={auditQuery} onQueryChange={setAuditQuery}
            actionFilter={auditAction} onActionFilterChange={setAuditAction} onRefresh={() => loadAudit()} />
        )}
      </div>
    )}
  </section>;
}

import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './styles/workspace.css';
import './styles/workspace-v2.css';
import './styles/interaction.css';
import './styles/rbac.css';
import './styles/ux-polish.css';
import './styles/aura.css';
import { DisclosureMenu } from './components/DisclosureMenu';
import { AuraTheme, initializeAuraTheme } from './components/AuraTheme';
import { ConfirmDialog, ToastHost } from './components/ConfirmDialog';
import { ErrorBoundary, RouteFallback } from './components/ErrorBoundary';
import { Icon } from './components/Icon';
import { Select2 } from './components/Select2';
import { AppSidebar } from './components/AppSidebar';
import { readWorkspaceRoute, writeWorkspaceHash } from './navigation';
import { iam, request } from './api/http';
import { jsonBody } from './forms-catalog';

// Pemecahan bundel per rute agar responden publik (/f/, /result/, /verify/) tidak mengunduh
// modul penyusun formulir, DataTable, maupun RBAC yang tidak diperlukan.
const PublicResultPage = lazy(() => import('./components/PublicResultPage').then((m) => ({ default: m.PublicResultPage })));
const VerifyCertificatePage = lazy(() => import('./components/VerifyCertificatePage').then((m) => ({ default: m.VerifyCertificatePage })));
const RespondentPage = lazy(() => import('./components/RespondentPage').then((m) => ({ default: m.RespondentPage })));
const PrivatePreviewPage = lazy(() => import('./pages/PrivatePreviewPage').then((m) => ({ default: m.PrivatePreviewPage })));
const WorkspaceSearch = lazy(() => import('./components/WorkspaceSearch').then((m) => ({ default: m.WorkspaceSearch })));
const AccountSettings = lazy(() => import('./components/AccountSettings').then((m) => ({ default: m.AccountSettings })));
const DataTable = lazy(() => import('./components/DataTable').then((m) => ({ default: m.DataTable })));
const BuilderHelp = lazy(() => import('./components/BuilderGuide').then((m) => ({ default: m.BuilderHelp })));
const ResponsesPanel = lazy(() => import('./components/ResponsesPanel').then((m) => ({ default: m.ResponsesPanel })));
const DraftWorkspace = lazy(() => import('./pages/DraftWorkspace').then((m) => ({ default: m.DraftWorkspace })));
const ShortLinksPage = lazy(() => import('./pages/ShortLinksPage').then((m) => ({ default: m.ShortLinksPage })));
const QuestionBankPage = lazy(() => import('./pages/QuestionBankPage').then((m) => ({ default: m.QuestionBankPage })));
const RbacManagementPage = lazy(() => import('./pages/RbacManagementPage').then((m) => ({ default: m.RbacManagementPage })));
const OrganizationFormsPage = lazy(() => import('./pages/OrganizationFormsPage').then((m) => ({ default: m.OrganizationFormsPage })));

const categories = {
  PERSONAL: 'Pribadi', COMPANY: 'Perusahaan', GOVERNMENT: 'Instansi pemerintah',
  WORK_UNIT: 'Unit kerja', ORGANIZATION: 'Organisasi',
};

const roleLabels = {
  ROLE_SUPER_ADMIN: 'Administrator sistem', ROLE_ENTITY_OWNER: 'Pemilik entitas',
  ROLE_UNIT_MANAGER: 'Manajer unit', ROLE_FORM_CREATOR: 'Pembuat formulir',
  ROLE_MEMBER: 'Anggota',
  ROLE_DATA_ANALYST: 'Analis data', ROLE_VERIFIER: 'Verifikator', ROLE_RESPONDENT: 'Responden',
};

function Login({ onLogin }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const attempt = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    try {
      const account = await iam('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attempt),
      });
      onLogin(account);
    } catch (failure) {
      setError(failure.message);
      form.elements.code.value = '';
      form.elements.code.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>Masuk ke Teman Dinamis</h2>
      <form onSubmit={submit} aria-busy={busy}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" required maxLength="254" autoComplete="username" />
        <label htmlFor="password">Kata sandi</label>
        <input id="password" name="password" type="password" required maxLength="256" autoComplete="current-password" />
        <label htmlFor="code">Kode autentikator</label>
        <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required
          pattern="[0-9]{6}" maxLength="6" aria-describedby="code-help" />
        <small id="code-help">Masukkan enam digit dari aplikasi autentikator.</small>
        <button disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </section>
  );
}

const FORM_SUBMENU = [
  { page: 'collection', label: 'Koleksi formulir', desc: 'Kelola seluruh draf, formulir terbit, dan arsip.', icon: 'file' },
  { page: 'templates', label: 'Galeri template', desc: 'Mulai cepat dari template layanan dan kuis.', icon: 'template' },
  { page: 'favorites', label: 'Favorit', desc: 'Akses cepat formulir yang Anda tandai bintang.', icon: 'star' },
  { page: 'links', label: 'Tautan Formulir', desc: 'Atur alamat singkat /s/{nama} untuk formulir publik.', icon: 'link' },
  { page: 'question-bank', label: 'Bank Soal', desc: 'Kelola kumpulan soal, tag, kesulitan, dan impor massal ke kuis.', icon: 'template' },
];

const RBAC_SUBMENU = [
  { page: 'rbac', rbacTab: 'patterns', label: 'Pola & Level Organisasi', desc: 'Atur jenjang OPD/Dinas, Wilayah, atau Departemen.', icon: 'sitemap' },
  { page: 'rbac', rbacTab: 'structures', label: 'Struktur & Atribut', desc: 'Kelola hierarki unit kerja beserta atributnya.', icon: 'folder' },
  { page: 'rbac', rbacTab: 'roles', label: 'Peran & Matriks Akses', desc: 'Tinjau peran sistem dan atur peran kustom/PDP.', icon: 'shield' },
  { page: 'rbac', rbacTab: 'users', label: 'Pengguna & Penugasan', desc: 'Tambah akun, kelola MFA, sesi, dan peran unit.', icon: 'users' },
  { page: 'rbac', rbacTab: 'audit', label: 'Audit RBAC', desc: 'Pantau riwayat perubahan struktur, peran, dan akun.', icon: 'list' },
];

function TopbarDropdown({ label, icon, active, items, currentPage, currentRbacTab, onSelect }) {
  const menuRef = useRef(null);
  return (
    <DisclosureMenu ref={menuRef} className={'topbar-dropdown' + (active ? ' is-active' : '')}
      panelClassName="topbar-dropdown-panel" panelLabel={'Submenu ' + label}
      summary={<summary aria-current={active ? 'true' : undefined}>
        <Icon name={icon} size={15} /><span>{label}</span><span className="topbar-caret" aria-hidden="true">▾</span>
      </summary>}>
      {items.map((item) => {
        const isItemActive = item.rbacTab
          ? currentPage === 'rbac' && currentRbacTab === item.rbacTab
          : currentPage === item.page;
        return (
          <button key={item.page + (item.rbacTab || '')} type="button" className="topbar-subitem"
            aria-current={isItemActive ? 'page' : undefined}
            onClick={() => {
              if (menuRef.current) menuRef.current.open = false;
              onSelect(item.page, item.rbacTab ? { rbacTab: item.rbacTab } : undefined);
            }}>
            <span className="topbar-subitem-icon" aria-hidden="true"><Icon name={item.icon} size={16} /></span>
            <span className="topbar-subitem-text">
              <strong>{item.label}</strong>
              <small>{item.desc}</small>
            </span>
          </button>
        );
      })}
    </DisclosureMenu>
  );
}

function AppHeader({ account, roles, onLogout, openMobileMenu, mobileMenu, openSearch, route, navigate, canManageRBAC = false, canOversee = false }) {
  const accountMenu = useRef(null);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [auraOpen, setAuraOpen] = useState(false);
  const currentRbacTab = new URLSearchParams(location.hash.slice(1)).get('rbacTab') || 'patterns';
  const formGroupActive = ['collection', 'templates', 'favorites', 'links', 'question-bank', 'organization'].includes(route?.page);
  const homeActive = route?.page === 'home' && !route?.draft;
  return <header className={'site-header' + (account && navigate ? ' has-center-nav' : '')}>
    {account && <a className="skip-link" href="#workspace-content" onClick={(event) => { event.preventDefault(); window.scrollTo({ top: 0, behavior: 'auto' }); document.getElementById('workspace-content')?.focus({ preventScroll: true }); }}>Lewati ke ruang kerja</a>}
    <div className="site-brand">
      {openMobileMenu && <button type="button" className="nav-menu-trigger quiet-button" aria-label="Buka menu navigasi" aria-expanded={mobileMenu} aria-controls={mobileMenu ? 'app-sidebar-mobile' : undefined} aria-haspopup="dialog" onClick={openMobileMenu}><Icon name="menu" size={18} /></button>}
      {account && navigate ? (
        <a href="#page=home" className="site-brand-link" title="Kembali ke Beranda"
          aria-label="Teman Dinamis — Beranda" aria-current={homeActive ? 'page' : undefined}
          onClick={(event) => { event.preventDefault(); navigate('home'); }}>
          <img src="/brand/teman-dinamis-navbar.svg" alt="Teman Dinamis" width="150" height="30" />
        </a>
      ) : (
        <img src="/brand/teman-dinamis-navbar.svg" alt="Teman Dinamis" width="150" height="30" />
      )}
    </div>
    {account && navigate && (
      <nav className="topbar-nav" aria-label="Navigasi utama">
        <TopbarDropdown label="Formulir" icon="file" active={formGroupActive} items={canOversee ? [...FORM_SUBMENU,
          { page: 'organization', label: 'Formulir organisasi', desc: 'Lihat daftar formulir dalam lingkup pengawasan.', icon: 'list' }] : FORM_SUBMENU}
          currentPage={route?.page} currentRbacTab={currentRbacTab}
          onSelect={(page, content) => navigate(page, undefined, content)} />
        <button type="button" className="topbar-link"
          aria-current={route?.page === 'grading' ? 'page' : undefined}
          onClick={() => navigate('grading')}>
          <Icon name="check" size={15} /><span>Penilaian</span>
        </button>
        {canManageRBAC && (
          <TopbarDropdown label="Tata Kelola" icon="shield" active={route?.page === 'rbac'} items={RBAC_SUBMENU}
            currentPage={route?.page} currentRbacTab={currentRbacTab}
            onSelect={(page, content) => navigate(page, undefined, content)} />
        )}
        <button type="button" className="topbar-link"
          aria-current={route?.page === 'help' ? 'page' : undefined}
          onClick={() => navigate('help')}>
          <Icon name="help" size={15} /><span>Panduan</span>
        </button>
      </nav>
    )}
    <div className="topbar-end">
      {openSearch && <button type="button" className="navbar-search quiet-button" onClick={openSearch} title="Cari halaman dan konten (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K"><Icon name="search" size={16} /><span>Cari</span><kbd>Ctrl K</kbd></button>}
      {account && <DisclosureMenu ref={accountMenu} className="account-menu" panelClassName="account-menu-content"
        summary={<summary><span className="account-avatar" aria-hidden="true">{account.email?.slice(0, 1).toUpperCase()}</span><span className="account-label">Akun</span></summary>}>
        <p>{account.email}</p>
        {roles?.length > 0 && <p>{roles.map((role) => roleLabels[role] ?? role).join(', ')}</p>}
        <button type="button" className="secondary account-settings-action" aria-haspopup="dialog" onClick={() => {
          accountMenu.current.open = false;
          accountMenu.current.querySelector('summary')?.focus();
          setAccountSettingsOpen(true);
        }}><Icon name="settings" size={17} />Pengaturan akun saya</button>
        <button type="button" className="secondary account-settings-action" aria-haspopup="dialog" onClick={() => {
          accountMenu.current.open = false;
          accountMenu.current.querySelector('summary')?.focus();
          setAuraOpen(true);
        }}><Icon name="theme" size={17} />Tema Suasana Aura</button>
        <button type="button" className="secondary" onClick={onLogout}>Keluar</button>
      </DisclosureMenu>}
      {!account && <button type="button" className="secondary aura-trigger" aria-label="Tema Suasana Aura"
        aria-haspopup="dialog" onClick={() => setAuraOpen(true)}><Icon name="theme" size={18} /><span>Aura</span></button>}
      {account && accountSettingsOpen && (
        <Suspense fallback={null}>
          <AccountSettings onClose={() => setAccountSettingsOpen(false)} />
        </Suspense>
      )}
      {auraOpen && <AuraTheme onClose={() => setAuraOpen(false)} />}
    </div>
  </header>;
}

const quizStatusLabel = {
  PUBLISHED: 'Terbit',
  CLOSED: 'Ditutup',
  ARCHIVED: 'Diarsipkan',
};

const quizStatusClass = {
  PUBLISHED: 'is-published',
  CLOSED: 'is-closed',
  ARCHIVED: 'is-archived',
};

function GradingLauncher({ entity, unit, onOpenGrading, onOpenCollection }) {
  const [items, setItems] = useState(null);
  const [draftQuizCount, setDraftQuizCount] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const base = '/api/forms/entities/' + entity;
    const scope = '?' + new URLSearchParams({ unit });
    setItems(null);
    setDraftQuizCount(0);
    setError('');
    // Hanya formulir bermode Kuis (kind === 'QUIZ') yang tampil di menu Penilaian.
    // Muat hingga 5 halaman (maks. 500 item) agar kuis tidak tertimbun formulir biasa.
    (async () => {
      const gradable = [];
      let drafts = 0;
      let cursor = '';
      for (let page = 0; page < 5; page += 1) {
        const data = await request(base, '/collection' + scope, {
          ...jsonBody({ q: '', status: 'ALL', access: 'ALL', sort: 'RECENT', limit: 100, after: cursor }),
          signal: controller.signal,
        });
        for (const item of data.items || []) {
          if (item.kind !== 'QUIZ') continue;
          if (['PUBLISHED', 'CLOSED', 'ARCHIVED'].includes(item.status)) gradable.push(item);
          else if (item.status === 'DRAFT') drafts += 1;
        }
        cursor = data.next_cursor || '';
        if (!cursor) break;
      }
      if (!controller.signal.aborted) {
        setItems(gradable);
        setDraftQuizCount(drafts);
      }
    })().catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [entity, unit]);

  if (error) {
    return <div className="collection-feedback"><p role="alert" className="error">{error}</p>
      <button type="button" className="secondary" onClick={onOpenCollection}>Buka koleksi formulir</button></div>;
  }
  if (!items) return <p role="status">Memuat daftar kuis untuk dinilai…</p>;
  if (items.length === 0) {
    return <div className="collection-feedback">
      <h2>Belum ada kuis yang siap dinilai di lingkup ini</h2>
      <p>{draftQuizCount > 0
        ? `Terdapat ${draftQuizCount} kuis berstatus draf yang belum diterbitkan. Terbitkan kuis terlebih dahulu agar dapat dinilai.`
        : 'Menu Penilaian hanya menampilkan formulir bermode Kuis yang sudah diterbitkan. Buat dan terbitkan kuis terlebih dahulu, atau buka tautan penilaian dari pemilik kuis.'}</p>
      <button type="button" onClick={onOpenCollection}>Buka koleksi formulir</button>
    </div>;
  }
  const dateFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  const columns = [
    {
      key: 'title',
      label: 'Judul kuis',
      header: true,
      sortValue: (item) => item.title || '',
      exportValue: (item) => item.title || '',
      render: (item) => <strong>{item.title}</strong>,
    },
    {
      key: 'code',
      label: 'Kode',
      sortValue: (item) => item.code || '',
      exportValue: (item) => item.code || '—',
      render: (item) => item.code ? <span className="rbac-code">{item.code}</span> : '—',
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: (item) => quizStatusLabel[item.status] || item.status || '',
      exportValue: (item) => quizStatusLabel[item.status] || item.status || '',
      render: (item) => (
        <span className={'grading-status-pill ' + (quizStatusClass[item.status] || '')}>
          {quizStatusLabel[item.status] || item.status}
        </span>
      ),
    },
    {
      key: 'updated',
      label: 'Diperbarui',
      sortValue: (item) => new Date(item.updated_at).getTime(),
      exportValue: (item) => dateFmt.format(new Date(item.updated_at)),
      render: (item) => <time dateTime={item.updated_at}>{dateFmt.format(new Date(item.updated_at))}</time>,
    },
    {
      key: 'actions',
      label: 'Tindakan',
      render: (item) => (
        <button type="button" onClick={() => onOpenGrading(item)}>
          <Icon name="check" size={16} />Mulai menilai
        </button>
      ),
    },
  ];
  return (
    <div className="grading-launcher">
      <p className="page-intro">Menampilkan {items.length} kuis siap dinilai pada lingkup ini. Pilih kuis untuk membuka lembar penilaian jawaban.</p>
      <DataTable
        label="Daftar kuis penilaian"
        caption="Daftar kuis yang siap dinilai pada lingkup aktif"
        columns={columns}
        rows={items}
        defaultSort={{ key: 'updated', dir: 'descending' }}
        selectable
        searchable
        searchPlaceholder="Cari judul atau kode kuis…"
        filters={[
          {
            key: 'status',
            label: 'Status kuis',
            searchPlaceholder: 'Cari status kuis…',
            options: [
              { value: '', label: 'Semua status' },
              ...Object.entries(quizStatusLabel).map(([value, label]) => ({ value, label })),
            ],
            match: (row, val) => row.status === val,
          },
        ]}
        exportable
        exportFilename="daftar-kuis-penilaian"
        columnToggle
        emptyText="Tidak ada kuis yang cocok dengan filter saat ini."
      />
    </div>
  );
}

function GradingActiveHeader({ entity, unit, draftId, selectedQuiz, onBack, onOpenEditor }) {
  const [resolved, setResolved] = useState(null);
  const meta = selectedQuiz?.id === draftId ? selectedQuiz : (resolved?.id === draftId ? resolved : null);
  useEffect(() => {
    if (selectedQuiz?.id === draftId || !entity || !draftId) return;
    const controller = new AbortController();
    // Ambil judul kuis secara best-effort saat halaman dimuat ulang; abaikan error 403/404 agar akun penilai tetap dapat menilai.
    request('/api/forms/entities/' + entity + '/drafts', '/' + encodeURIComponent(draftId) + '?' + new URLSearchParams({ unit }), {
      signal: controller.signal,
    }).then((data) => {
      if (!controller.signal.aborted && data?.title) {
        setResolved({ id: draftId, title: data.title, code: data.code || '', status: data.status || '' });
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [entity, unit, draftId, selectedQuiz?.id]);

  return (
    <header className="grading-workspace-head">
      <div className="grading-workspace-title">
        <button type="button" className="secondary grading-back-btn" onClick={onBack}>
          <Icon name="back" size={16} />Daftar Kuis
        </button>
        <div>
          <h1>Penilaian kuis</h1>
          {meta?.title && (
            <p className="grading-quiz-subtitle">
              <span>{meta.title}</span>
              {meta.status && quizStatusLabel[meta.status] && (
                <span className={'grading-status-pill ' + (quizStatusClass[meta.status] || '')}>{quizStatusLabel[meta.status]}</span>
              )}
            </p>
          )}
        </div>
      </div>
      <div className="grading-workspace-actions">
        <button type="button" className="secondary" onClick={onOpenEditor}>
          <Icon name="pen" size={16} />Buka editor kuis
        </button>
      </div>
    </header>
  );
}

function ScopePicker({ account, onLogout }) {
  const [route, setRoute] = useState(readWorkspaceRoute);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    // Tutup drawer navigasi otomatis saat viewport berpindah ke tampilan desktop.
    const mq = window.matchMedia('(min-width: 58.01rem)');
    const sync = () => { if (mq.matches) setMobileMenu(false); };
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  useEffect(() => {
    const open = (event) => {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault(); setSearchOpen(true);
    };
    addEventListener('keydown', open);
    return () => removeEventListener('keydown', open);
  }, []);
  useEffect(() => {
    const update = () => setRoute(readWorkspaceRoute());
    addEventListener('td:location', update); addEventListener('hashchange', update); addEventListener('popstate', update);
    return () => { removeEventListener('td:location', update); removeEventListener('hashchange', update); removeEventListener('popstate', update); };
  }, []);
  const [entities, setEntities] = useState(null);
  const [entity, setEntity] = useState('');
  const [units, setUnits] = useState(null);
  const [entityAccess, setEntityAccess] = useState(null);
  const canUseEntityScope = entityAccess !== null;
  const [unit, setUnit] = useState('');
  const [access, setAccess] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [unitsVersion, setUnitsVersion] = useState(0);
  const [pendingLeave, setPendingLeave] = useState(null);
  const [selectedQuiz, setSelectedQuiz] = useState(null);

  function guardLeave(proceed) {
    if (!dirty) { proceed(); return true; }
    setPendingLeave(() => proceed);
    return false;
  }

  useEffect(() => {
    const controller = new AbortController();
    iam('/entities', { signal: controller.signal }).then((items) => {
      if (controller.signal.aborted) return;
      setEntities(items);
      const requested = new URLSearchParams(location.hash.slice(1)).get('entity');
      setEntity(items.find((item) => item.id === requested)?.id ?? items[0]?.id ?? '');
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!entity) return;
    const controller = new AbortController();
    if (unitsVersion === 0) {
      setUnits(null);
      setAccess(null);
      setEntityAccess(null);
    }
    setLoadError('');
    const opts = { signal: controller.signal };
    Promise.all([iam('/entities/' + entity + '/units', opts),
      iam('/entities/' + entity + '/access?unit=', opts).catch((error) => {
        if (error.status === 403) return null;
        throw error;
      }),
    ]).then(([items, entityAccessResult]) => {
      if (controller.signal.aborted) return;
      setEntityAccess(entityAccessResult);
      const requested = new URLSearchParams(location.hash.slice(1)).get('unit');
      setUnit((current) => {
        const wanted = unitsVersion > 0 ? current : requested;
        if (wanted === '' && entityAccessResult) return '';
        return items.find((item) => item.id === wanted)?.id ?? items[0]?.id ?? '';
      });
      setUnits(items);
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, [entity, unitsVersion]);

  useEffect(() => {
    if (!entity || units === null) return;
    const controller = new AbortController();
    setAccess(null);
    setLoadError('');
    iam('/entities/' + entity + '/access?' + new URLSearchParams({ unit }), { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setAccess(result); }).catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message);
      });
    return () => controller.abort();
  }, [entity, units, unit]);

  async function performLogout() {
    setLogoutError('');
    try {
      await iam('/logout', { method: 'POST' });
      onLogout();
    } catch (error) {
      setLogoutError(error.message);
    }
  }

  function logout() {
    guardLeave(performLogout);
  }

  function performNavigate(page, tab, content) {
    const params = new URLSearchParams(location.hash.slice(1));
    if (entity && !params.get('entity')) params.set('entity', entity);
    if (!params.has('unit')) params.set('unit', unit);
    params.set('page', page);
    params.delete('template');
    // Hapus parameter draft saat berpindah ke daftar halaman (termasuk kembali ke Daftar Kuis pada Penilaian).
    const nextDraft = content?.draft ?? (tab && route.draft ? route.draft : '');
    if (nextDraft) {
      params.set('draft', nextDraft);
      if (tab) params.set('tab', tab);
      else params.delete('tab');
    } else {
      params.delete('draft');
      params.delete('tab');
    }
    if (content?.template) params.set('template', content.template);
    if (content?.rbacTab) params.set('rbacTab', content.rbacTab);
    else if (page !== 'rbac') params.delete('rbacTab');
    if (!tab) setDirty(false);
    // Dorong entri history baru agar tombol Back/Forward browser berfungsi normal antar halaman dan detail kuis.
    writeWorkspaceHash(params, { push: true });
    requestAnimationFrame(() => {
      // Kembali ke puncak halaman agar konten tidak tertutup sticky navbar saat fokus berpindah.
      window.scrollTo({ top: 0, behavior: 'auto' });
      document.getElementById('workspace-content')?.focus({ preventScroll: true });
    });
  }

  function navigate(page, tab, content) {
    if (!tab || page !== route.page || (content?.draft && content.draft !== route.draft)) {
      return guardLeave(() => performNavigate(page, tab, content));
    }
    performNavigate(page, tab, content);
    return true;
  }
  const canManageRBAC = Boolean(access?.permissions?.some((perm) => [
    'account:entity:manage', 'rbac:role:assign', 'iam:structure:manage', 'iam:role:manage', 'iam:user:manage', 'iam:audit:read',
  ].includes(perm)));
  const canOverseeEntity = Boolean(entityAccess?.permissions?.includes('form:oversight:list'));
  const canOverseeCurrentScope = Boolean(access?.permissions?.includes('form:oversight:list'));
  const canOversee = canOverseeEntity || canOverseeCurrentScope;
  const canViewAnalytics = Boolean(access?.permissions?.includes('analytics:account:view'));
  const entityName = entities?.find((item) => item.id === entity)?.name || '';
  const scopeName = units?.find((item) => item.id === unit)?.name || entityName;
  const inEditor = Boolean(route.draft && route.page !== 'grading');

  return <>
    {!inEditor && <AppHeader account={account} roles={access?.roles} onLogout={logout}
      mobileMenu={mobileMenu} openMobileMenu={() => setMobileMenu(true)} openSearch={() => setSearchOpen(true)}
      route={route} navigate={navigate} canManageRBAC={canManageRBAC} canOversee={canOversee} />}
    {searchOpen && (
      <Suspense fallback={null}>
        <WorkspaceSearch entity={access?.permissions.includes('form:create') ? entity : ''} unit={unit} draft={route.draft}
          canManageRBAC={canManageRBAC}
          onChoose={(item) => { if (navigate(item.page, item.tab, item)) setSearchOpen(false); }} onClose={() => setSearchOpen(false)} />
      </Suspense>
    )}
    <AppSidebar route={route} navigate={navigate} mobileOpen={mobileMenu}
      closeMobile={() => setMobileMenu(false)} canManageRBAC={canManageRBAC} canOversee={canOversee} />
    <div className={'app-shell' + (inEditor ? ' in-editor' : '')}>
    <main className="signed-in" id="workspace-content" tabIndex={-1}>
      {logoutError && <p className="error" role="alert">{logoutError}</p>}
      {!entities && !loadError && <p role="status">Memuat entitas…</p>}
      {entities?.length === 0 && <p>Hubungi pengelola untuk mendapatkan penugasan entitas.</p>}
      {entity && (
        <>
          {!inEditor && <section className="scope-bar" aria-label="Lingkup kerja">
            <div className="scope-control">
              <label htmlFor="entity">Entitas</label>
              <Select2
                id="entity"
                value={entity}
                searchPlaceholder="Cari entitas atau kategori…"
                dropdownMinWidth={340}
                options={entities.map((item) => ({
                  value: item.id,
                  label: item.name,
                  badge: item.category ? categories[item.category] : '',
                  group: item.category ? categories[item.category] : 'Entitas',
                  keywords: item.category ? `${item.name} ${categories[item.category]}` : item.name,
                }))}
                onChange={(event) => {
                  const nextEntity = event.target.value;
                  if (nextEntity === entity) return;
                  guardLeave(() => {
                    setUnits(null);
                    setAccess(null);
                    setDirty(false);
                    writeWorkspaceHash(new URLSearchParams({ entity: nextEntity }));
                    setEntity(nextEntity);
                  });
                }}
              />
            </div>
            {units?.length > 0 && route.page !== 'rbac' && (
              <div className="scope-control">
                <label htmlFor="unit">Unit</label>
                <Select2
                  id="unit"
                  value={unit}
                  allowClear={canUseEntityScope}
                  clearValue=""
                  groupTabs="auto"
                  dropdownMinWidth={360}
                  searchPlaceholder="Cari dinas, kecamatan, kelurahan, atau unit…"
                  options={[
                    ...(canUseEntityScope ? [{
                      value: '',
                      label: 'Lingkup entitas',
                      group: 'Lingkup utama',
                      keywords: 'semua lingkup entitas induk',
                    }] : []),
                    ...units.map((item) => ({
                      value: item.id,
                      label: item.name,
                      badge: item.level_name || '',
                      group: item.level_name || 'Unit kerja',
                      subtitle: Array.isArray(item.path) && item.path.length > 1 ? item.path.slice(0, -1).join(' › ') : '',
                      keywords: [item.level_name, item.name, ...(item.path || [])].filter(Boolean).join(' '),
                    })),
                  ]}
                  onChange={(event) => {
                    const nextUnit = event.target.value;
                    if (nextUnit === unit) return;
                    guardLeave(() => {
                      setAccess(null);
                      setDirty(false);
                      writeWorkspaceHash(new URLSearchParams({ entity, unit: nextUnit }));
                      setUnit(nextUnit);
                    });
                  }}
                />
              </div>
            )}
            {route.page === 'rbac' && (
              <span className="scope-context-pill"><Icon name="shield" size={16} />Lingkup Entitas · Pengelolaan Akun &amp; RBAC</span>
            )}
          </section>}
          {!loadError && !access && <p role="status">Memeriksa akses…</p>}
          <ErrorBoundary scope="halaman ruang kerja" resetKey={`${entity}:${unit}:${route.page}:${route.draft}`} onBackHome={() => navigate('home')}>
            <Suspense fallback={<RouteFallback label="Memuat ruang kerja…" />}>
              {access && route.page === 'organization' ? (
                canOversee ? <OrganizationFormsPage key={entity + '/' + unit + '/' + canOverseeEntity + '/' + canOverseeCurrentScope}
                  entity={entity} unit={unit} units={units} canOverseeEntity={canOverseeEntity} canOverseeCurrentScope={canOverseeCurrentScope}
                  canPreviewEntity={entityAccess?.permissions?.includes('form:oversight:preview')}
                  canPreviewUnit={access.permissions?.includes('form:oversight:preview')} /> :
                  <p role="alert" className="error">Anda tidak memiliki izin melihat formulir organisasi pada lingkup ini.</p>
              ) : access && route.page === 'rbac' ? (
                canManageRBAC ? <RbacManagementPage key={entity} entity={entity} entityName={entityName} onStructuresChanged={() => setUnitsVersion((v) => v + 1)} /> :
                  <p role="alert" className="error">Anda tidak memiliki izin pengelolaan akun dan RBAC pada lingkup ini.</p>
              ) : <>
              {access && !access.permissions.includes('form:create') && <p>Anda belum memiliki akses pengelolaan formulir pada lingkup ini.</p>}
              {access?.permissions.includes('form:create') && (
                route.page === 'help' ? <section className="app-help"><h1>Panduan penggunaan</h1><h2>Alur dasar pembuatan formulir</h2><BuilderHelp inline /></section> :
                route.page === 'links' ? <ShortLinksPage key={entity + '/' + unit} entity={entity} unit={unit} /> :
                route.page === 'question-bank' ? <QuestionBankPage key={entity + '/' + unit} entity={entity} unit={unit} onOpenDraft={(draftId) => navigate('collection', 'questions', { draft: draftId })} /> :
                route.page === 'grading' ? (
                  <section className="grading-workspace">
                    {route.draft ? (
                      <>
                        <GradingActiveHeader
                          entity={entity}
                          unit={unit}
                          draftId={route.draft}
                          selectedQuiz={selectedQuiz}
                          onBack={() => navigate('grading')}
                          onOpenEditor={() => navigate('collection', 'questions', { draft: route.draft })}
                        />
                        <ResponsesPanel key={entity + unit + route.draft} base={'/api/forms/entities/' + entity + '/drafts/' + route.draft} query={'?' + new URLSearchParams({ unit })} active gradingOnly onDirty={setDirty} />
                      </>
                    ) : (
                      <>
                        <h1>Penilaian kuis</h1>
                        <GradingLauncher
                          entity={entity}
                          unit={unit}
                          onOpenGrading={(item) => {
                            setSelectedQuiz(item);
                            navigate('grading', undefined, { draft: item.id });
                          }}
                          onOpenCollection={() => navigate('collection')}
                        />
                      </>
                    )}
                  </section>
                ) :
                <DraftWorkspace key={entity + '/' + unit} entity={entity} unit={unit} onDirty={setDirty} page={route.page} template={route.template}
                  canManageUnit={Boolean(unit) && access.permissions.includes('rbac:role:assign')} onOpenNav={() => setMobileMenu(true)}
                  canViewAnalytics={canViewAnalytics} scopeName={scopeName} units={units}
                  oversightUnit={canOverseeCurrentScope ? unit : ''} oversightScopeName={canOverseeCurrentScope ? scopeName : entityName}
                  onOversight={canOversee ? () => navigate('organization') : undefined} />
              )}
              </>}
            </Suspense>
          </ErrorBoundary>
        </>
      )}
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {pendingLeave && (
        <ConfirmDialog title="Tinggalkan perubahan?" message="Masih ada perubahan yang belum disimpan. Lanjutkan dan batalkan perubahan lokal?"
          confirmLabel="Lanjutkan" danger onCancel={() => setPendingLeave(null)}
          onConfirm={() => { const go = pendingLeave; setPendingLeave(null); setDirty(false); go(); }} />
      )}
    </main></div>
  </>;
}

function AppFooter({ signedIn }) {
  function scrollToTop() {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }
  return (
    <footer className="site-footer" aria-label="Informasi aplikasi">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <img src="/brand/teman-dinamis-icon.svg" alt="" width="34" height="34" />
          <div>
            <strong>Teman Dinamis</strong>
            <p>Platform Formulir, Survei, Kuis, &amp; Daftar Hadir · Pemerintah Kota Depok</p>
          </div>
        </div>
        <div className="site-footer-meta">
          <span className="footer-pill"><Icon name="leaf" size={14} />Satu ide. Banyak kemudahan.</span>
          {signedIn && <span className="footer-pill"><Icon name="shield" size={14} />Akses Terkendali &amp; Privasi</span>}
        </div>
        <div className="site-footer-top">
          <button type="button" className="back-to-top-btn" aria-label="Kembali ke atas halaman" onClick={scrollToTop}>
            <span>Kembali ke atas</span>
            <span className="back-to-top-icon" aria-hidden="true"><Icon name="arrowUp" size={16} /></span>
          </button>
        </div>
      </div>
      <div className="site-footer-bottom">
        <span>© 2026 Pemerintah Kota Depok</span>
        <span>Bright Botanical Workspace · Aksesibel Keyboard &amp; Seluler</span>
      </div>
    </footer>
  );
}

function App() {
  const [account, setAccount] = useState(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    iam('/session', { signal: controller.signal }).then(setAccount).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure.status !== 401) setError(failure.message);
      setAccount(null);
    });
    return () => controller.abort();
  }, []);

  return (
    <>
      {account ? (new URLSearchParams(location.hash.slice(1)).get('preview') === '1' ? (
        <>
          <AppHeader />
          <ErrorBoundary scope="pratinjau privat">
            <Suspense fallback={<RouteFallback label="Memuat pratinjau…" />}>
              <PrivatePreviewPage />
            </Suspense>
          </ErrorBoundary>
        </>
      ) : <ScopePicker account={account} onLogout={() => setAccount(null)} />) : <>
      <AppHeader />
      <main className="login-layout">
        <div>
          <h1>Formulir dinamis untuk layanan kota</h1>
          <img className="cover" src="/brand/teman-dinamis-cover.png" alt="" width="1200" height="630" />
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        {account === undefined && <p role="status">Memeriksa sesi…</p>}
        {account === null && <Login onLogin={(user) => { setError(''); setAccount(user); }} />}
      </main>
      </>}
      <AppFooter signedIn={Boolean(account)} />
      <ToastHost />
    </>
  );
}

const respondentPath = /^\/f\/([0-9a-f-]{36})\/?$/.exec(window.location.pathname);
const resultPath = /^\/result\/([0-9a-f-]{36})\/?$/.exec(window.location.pathname);
const verifyPath = /^\/verify\/([0-9a-f]{24,64})\/?$/.exec(window.location.pathname);
if (!verifyPath && !resultPath && !respondentPath) initializeAuraTheme();
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}
createRoot(document.getElementById('root')).render(
  <ErrorBoundary scope={verifyPath ? 'verifikasi sertifikat' : resultPath ? 'halaman hasil' : respondentPath ? 'halaman formulir responden' : 'aplikasi'}>
    <Suspense fallback={<RouteFallback label="Memuat Teman Dinamis…" />}>
      {verifyPath ? <VerifyCertificatePage code={verifyPath[1]} />
        : resultPath ? <PublicResultPage formID={resultPath[1]} />
        : respondentPath ? <RespondentPage formID={respondentPath[1]} />
        : <App />}
    </Suspense>
  </ErrorBoundary>
);

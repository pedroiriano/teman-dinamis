import { useLiveQuery } from '../useLiveQuery';
import React, { useEffect, useRef, useState } from 'react';
import { request } from '../api/http';
import { FormCollection } from '../components/FormCollection';
import { CollectionActionForm } from '../components/CollectionActionForm';
import { FolderManager } from '../components/FolderManager';
import { TemplateGallery } from '../components/TemplateGallery';
import { WorkspaceDialog } from '../components/WorkspaceDialog';
import { ConfirmDialog, showToast } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import { Select2 } from '../components/Select2';
import { BuilderHelp } from '../components/BuilderGuide';
import { jsonBody } from '../forms-catalog';

const views = { CARD: 'Kartu', LIST: 'Daftar', TABLE: 'Tabel' };
const count = new Intl.NumberFormat('id-ID');
const defaultFilters = { q: '', access: 'ALL', status: 'ALL', updated: 'ALL', sort: 'RECENT', folder: '', favorite: false };
const dialogTitles = { gallery: 'Galeri template', folders: 'Kelola folder', move: 'Pindahkan ke folder',
  delete: 'Hapus formulir permanen', rename: 'Ganti judul formulir', 'save-template': 'Simpan sebagai template' };

function Summary({ summary, branchTotals, organization, showOrganization, oversightUnit, oversightScopeName, analytics, canViewAnalytics, scopeName, units, unavailable }) {
  const unitsByID = new Map((units || []).map((item) => [item.id, item.name]));
  return <section aria-labelledby="summary-title" className="dashboard-summary">
    <div className="summary-heading"><span className="summary-icon"><Icon name="chart" /></span><div><h2 id="summary-title">Koleksi saya</h2><p>{scopeName}{branchTotals ? ' dan unit turunannya' : ''}</p></div></div>
    {summary ? <dl className="dashboard-metrics">
      {[
        ['Dapat diakses', summary.visible], ['Milik saya', summary.owned],
        ['Dibagikan', summary.shared], ['Terbit', summary.published],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{count.format(value)}</dd></div>)}
    </dl> : <p role="status">{unavailable ? 'Ringkasan belum dapat dimuat.' : 'Memuat ringkasan…'}</p>}
    {showOrganization && <section className="dashboard-organization" aria-labelledby="dashboard-organization-title">
      <h3 id="dashboard-organization-title">Formulir terbaru organisasi</h3>
      <p className="muted">{oversightUnit ? `Cabang ${oversightScopeName}` : oversightScopeName}</p>
      {organization?.items?.length > 0 ? <ul>
        {organization.items.map((item) => <li key={item.id}>
          <strong>{item.title}</strong>
          <span>{item.unit_id ? unitsByID.get(item.unit_id) || 'Unit kerja' : 'Lingkup entitas'}</span>
        </li>)}
      </ul> : <p role="status">{organization?.error ? 'Formulir organisasi belum dapat dimuat.' :
        organization?.items ? 'Belum ada formulir pada lingkup pengawasan ini.' : 'Memuat formulir organisasi…'}</p>}
    </section>}
    {analytics?.data ? (
      <div className="metrics-note analytics-p3-note r6-home-analytics">
        <h3>Analitik organisasi</h3>
        <p style={{ margin: 0 }}>
          <strong>{scopeName}</strong> · {count.format(analytics.data.total_responses)} respons diterima
          {analytics.data.quiz_graded_count > 0 ? ` · ${count.format(analytics.data.quiz_graded_count)} nilai kuis selesai` : ''}
          {analytics.data.dlp_flagged_count > 0 ? ` · ${count.format(analytics.data.dlp_flagged_count)} ditandai DLP` : ''}
          {analytics.data.pii_purged_count > 0 ? ` · ${count.format(analytics.data.pii_purged_count)} terhapus retensi` : ''}
        </p>
        {analytics.data.daily_trend.length > 0 && (
          <div className="r6-home-trend" aria-label="Tren respons harian ruang kerja">
            {analytics.data.daily_trend.slice(0, 7).reverse().map((d) => (
              <span key={d.day} className="r6-trend-pill" title={`${d.day}: ${d.responses} respons`}>
                {d.day.slice(5)}: <strong>{count.format(d.responses)}</strong>
              </span>
            ))}
          </div>
        )}
        {analytics.data.unit_breakdown.length > 0 && <details>
          <summary>Rincian respons per unit</summary>
          <ul>{analytics.data.unit_breakdown.map((entry) => <li key={entry.unit_id}>
            {(entry.unit_id ? unitsByID.get(entry.unit_id) || 'Unit kerja' : 'Lingkup entitas')} · {count.format(entry.responses)} respons
          </li>)}</ul>
        </details>}
      </div>
    ) : canViewAnalytics && <p role="status" className="metrics-note">{analytics?.error ? 'Analitik organisasi belum dapat dimuat.' : 'Memuat analitik organisasi…'}</p>}
  </section>;
}

export function AccountDashboard({ entity, unit, headingRef, creating, createError, canManageUnit, canViewAnalytics, scopeName, units, onCreate, onOpen, onCreated, onOversight, oversightUnit, oversightScopeName, mode = 'home' }) {
  const root = '/api/forms/entities/' + entity;
  const base = root + '/collection';
  const scope = '?' + new URLSearchParams({ unit });
  const [filters, setFilters] = useState(() => ({ ...defaultFilters, favorite: mode === 'favorites' }));
  const [search, setSearch] = useState('');
  const query = useLiveQuery(search);
  const [limit, setLimit] = useState(20);
  const [selected, setSelected] = useState(new Set());
  const [confirmation, setConfirmation] = useState('');
  const [position, setPosition] = useState('');
  const [history, setHistory] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const [failure, setFailure] = useState(null);
  const [reload, setReload] = useState(0);
  const [view, setView] = useState(null);
  const [viewBusy, setViewBusy] = useState(false);
  const [viewError, setViewError] = useState('');
  const [preferenceReload, setPreferenceReload] = useState(0);
  const [folders, setFolders] = useState([]);
  const [folderAfter, setFolderAfter] = useState('');
  const [nextFolder, setNextFolder] = useState('');
  const [folderError, setFolderError] = useState('');
  const [folderRetry, setFolderRetry] = useState(0);
  const [action, setAction] = useState(null);
  const [mutating, setMutating] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [analytics, setAnalytics] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [branchMetrics, setBranchMetrics] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [welcomeDismissed, setWelcomeDismissed] = useState(() => {
    try { return localStorage.getItem('td-welcome-dismissed') === '1'; } catch { return false; }
  });
  const resultsHeading = useRef(null);
  const focusResults = useRef(false);
  const pageSize = view === 'TABLE' ? limit : 20;
  const fetchAll = pageSize === 'ALL';
  const input = JSON.stringify({ ...filters, limit: fetchAll ? 100 : pageSize, after: fetchAll ? '' : position });
  const operation = input + '/' + (fetchAll ? 'ALL' : pageSize) + '/' + reload;
  const data = snapshot?.key === operation ? snapshot.data : null;
  const error = !data && failure?.key === operation ? failure.message : '';
  const narrowed = Boolean(filters.q || filters.access !== 'ALL' || filters.status !== 'ALL' || filters.updated !== 'ALL' ||
    filters.folder || filters.favorite);
  const showOrganization = mode === 'home' && Boolean(onOversight);
  const organizationKey = JSON.stringify([entity, oversightUnit, reload]);
  const organizationSummary = organization?.key === organizationKey ? organization : null;
  const branchKey = JSON.stringify([entity, unit, reload]);
  const branchResult = showOrganization && branchMetrics?.key === branchKey ? branchMetrics : null;
  const useExactTotals = !showOrganization || branchResult?.exact;
  const homeSummary = useExactTotals ? snapshot?.data.summary : branchResult?.data;

  useEffect(() => { setSearch(''); setFilters({ ...defaultFilters, favorite: mode === 'favorites' }); setPosition(''); setHistory([]); }, [mode]);
  useEffect(() => { setFilters((previous) => previous.q === query ? previous : { ...previous, q: query }); setPosition(''); setHistory([]); }, [query]);
  useEffect(() => { setSelected(new Set()); }, [operation, view]);
  useEffect(() => {
    if (!showOrganization) return;
    const controller = new AbortController();
    // IAM menentukan seluruh cakupan cabang. Beranda hanya mengambil halaman pertama.
    request(root, '/organization-forms?' + new URLSearchParams({ unit: oversightUnit }), { signal: controller.signal })
      .then(({ items }) => { if (!controller.signal.aborted) setOrganization({ key: organizationKey, items: items.slice(0, 3) }); })
      .catch(() => { if (!controller.signal.aborted) setOrganization({ key: organizationKey, error: true }); });
    return () => controller.abort();
  }, [root, oversightUnit, showOrganization, organizationKey]);
  useEffect(() => {
    if (!showOrganization) return;
    const controller = new AbortController();
    request(base, '/branch-summary' + scope, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setBranchMetrics({ key: branchKey, data: result }); })
      .catch((cause) => {
        if (!controller.signal.aborted) setBranchMetrics({ key: branchKey, exact: cause.status === 403, error: cause.status !== 403 });
      });
    return () => controller.abort();
  }, [base, scope, showOrganization, branchKey]);
  useEffect(() => {
    if (!canViewAnalytics || mode !== 'home') return;
    const controller = new AbortController();
    setAnalytics(null);
    request('/api/analytics/entities/' + entity, '/summary' + scope, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setAnalytics({ data: result }); })
      .catch(() => { if (!controller.signal.aborted) setAnalytics({ error: true }); });
    return () => controller.abort();
  }, [entity, scope, canViewAnalytics, mode, reload]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      if (!fetchAll) {
        const result = await request(base, scope, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: input, signal: controller.signal,
        });
        if (!controller.signal.aborted) setSnapshot({ key: operation, data: result });
        return;
      }
      // Mode "Semua": gabungkan halaman berukuran 100 secara aman (maks. 10 halaman / 1.000 baris).
      let cursor = '';
      let merged = null;
      const items = [];
      for (let i = 0; i < 10; i++) {
        const pageData = await request(base, scope, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...filters, limit: 100, after: cursor }),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!merged) merged = pageData;
        items.push(...(pageData.items || []));
        if (!pageData.next_cursor) {
          cursor = '';
          break;
        }
        cursor = pageData.next_cursor;
      }
      if (!controller.signal.aborted && merged) {
        setSnapshot({ key: operation, data: { ...merged, items, next_cursor: cursor } });
      }
    })().catch((cause) => {
      if (!controller.signal.aborted) setFailure({ key: operation, message: cause.message });
    });
    return () => controller.abort();
  }, [base, scope, input, operation, fetchAll]);

  useEffect(() => {
    const controller = new AbortController();
    request(base, '/preference' + scope, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) { setView(result.view); setViewError(''); }
    }).catch((cause) => {
      if (!controller.signal.aborted) setViewError(cause.message);
    });
    return () => controller.abort();
  }, [base, scope, preferenceReload]);

  useEffect(() => {
    const controller = new AbortController();
    request(root, '/folders?' + new URLSearchParams({ unit, after: folderAfter }), { signal: controller.signal })
      .then((page) => {
        if (controller.signal.aborted) return;
        setFolders((previous) => mergeFolders(previous, page.items));
        setNextFolder(page.next_cursor);
        setFolderError('');
      }).catch((cause) => { if (!controller.signal.aborted) setFolderError(cause.message); });
    return () => controller.abort();
  }, [root, unit, folderAfter, folderRetry]);

  useEffect(() => {
    if (data && focusResults.current) {
      resultsHeading.current?.focus();
      focusResults.current = false;
    }
  }, [data]);

  function refine(patch) {
    focusResults.current = false;
    setFilters((previous) => ({ ...previous, ...patch }));
    setPosition('');
    setHistory([]);
    setReload((value) => value + 1);
  }

  async function changeView(value) {
    if (viewBusy || value === view) return;
    setViewBusy(true);
    setViewError('');
    try {
      const result = await request(base, '/preference' + scope, jsonBody({ view: value }, 'PUT'));
      setPosition(''); setHistory([]);
      setView(result.view);
    } catch (cause) {
      setViewError(cause.message);
    } finally {
      setViewBusy(false);
    }
  }

  function mergeFolders(previous, incoming) {
    const merged = new Map(previous.map((item) => [item.id, item]));
    for (const item of incoming) merged.set(item.id, item);
    return [...merged.values()];
  }

  function openAction(kind, item) {
    setActionError('');
    setNotice('');
    setConfirmation('');
    setAction({ kind, item });
  }

  async function operate(operation, message, done = () => {}) {
    setMutating(true);
    setActionError('');
    setNotice('');
    try {
      const result = await operation();
      setAction(null);
      setArchiveTarget(null);
      setReload((value) => value + 1);
      setNotice(message);
      showToast(message);
      done(result);
    } catch (cause) {
      setActionError(cause.message);
    } finally {
      setMutating(false);
    }
  }

  function chooseAction(kind, item) {
    const draft = root + '/drafts/' + item.id;
    if (kind === 'favorite') {
      operate(() => request(draft, '/organization' + scope, jsonBody({ favorite: !item.favorite }, 'PUT')),
        item.favorite ? 'Favorit dihapus.' : 'Ditambahkan ke favorit.');
    } else if (kind === 'duplicate') {
      operate(() => request(draft, '/duplicate' + scope, { method: 'POST' }), 'Salinan dibuat.', onCreated);
    } else if (kind === 'archive') {
      setArchiveTarget(item);
    } else {
      openAction(kind, item);
    }
  }

  function confirmArchive() {
    if (!archiveTarget) return;
    const item = archiveTarget;
    const draft = root + '/drafts/' + item.id;
    operate(async () => {
      const { workflow } = await request(draft, '/workflow' + scope);
      return request(draft, '/workflow/archive' + scope, jsonBody({
        revision: workflow.revision, draft_revision: item.revision, request_id: crypto.randomUUID(),
      }));
    }, 'Permintaan arsip tersimpan dan menunggu konfirmasi teknis.');
  }

  function selectRows(ids, checked) {
    setSelected((previous) => {
      const next = new Set(previous);
      ids.forEach((id) => checked ? next.add(id) : next.delete(id));
      return next;
    });
  }
  async function bulkFavorite(value) {
    if (mutating || !data) return;
    setMutating(true); setActionError(''); setNotice('');
    const targets = data.items.filter((item) => selected.has(item.id));
    let saved = 0;
    // Gunakan jalur berizin yang sama dan batasi permintaan paralel.
    for (let index = 0; index < targets.length; index += 5) {
      const results = await Promise.allSettled(targets.slice(index, index + 5).map((item) =>
        request(root + '/drafts/' + item.id, '/organization' + scope, jsonBody({ favorite: value }, 'PUT'))));
      saved += results.filter((item) => item.status === 'fulfilled').length;
    }
    setNotice(`${saved} dari ${targets.length} formulir diperbarui.`);
    if (saved < targets.length) setActionError('Sebagian pilihan gagal diperbarui. Pilih lagi untuk mencoba ulang.');
    setMutating(false); setPosition(''); setHistory([]); setReload((current) => current + 1);
  }

  function saveAction(values) {
    const draft = root + '/drafts/' + action.item.id;
    if (action.kind === 'delete') {
      operate(() => request(draft, scope, jsonBody({ revision: action.item.revision }, 'DELETE')), 'Formulir dihapus permanen.', () => { setPosition(''); setHistory([]); });
    } else if (action.kind === 'move') {
      operate(() => request(draft, '/organization' + scope, jsonBody(values, 'PUT')), 'Lokasi formulir diperbarui.');
    } else if (action.kind === 'rename') {
      operate(() => request(draft, '/title' + scope, jsonBody({ ...values, revision: action.item.revision }, 'PUT')), 'Judul diperbarui.');
    } else {
      operate(() => request(draft, '/templates' + scope, jsonBody({ ...values, revision: action.item.revision })), 'Template disimpan.');
    }
  }

  const searchControl = <div className="dashboard-search" role="search">
        <label className="visually-hidden" htmlFor="collection-search">Cari formulir</label>
        <Icon name="search" /><input id="collection-search" type="search" maxLength={200} placeholder="Cari judul, kode, atau folder"
          value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>;

  const isHome = mode === 'home';

  return <div className="dashboard">
    <div className="dashboard-heading">
      <div><p className="eyebrow">RUANG KERJA ANDA</p><h1 ref={headingRef} tabIndex={-1}>{mode === 'favorites' ? 'Formulir favorit' : mode === 'collection' ? 'Koleksi formulir' : 'Beranda formulir'}</h1><p className="page-intro">{isHome ? 'Buat, bagikan, dan kelola formulir dalam satu tempat.' : mode === 'favorites' ? 'Akses cepat formulir yang Anda tandai sebagai favorit.' : 'Cari, saring, dan kelola seluruh formulir pada lingkup aktif.'}</p></div>
      <div className="collection-mode-actions">
        {onOversight && <button className="secondary" type="button" onClick={onOversight}><Icon name="list" size={17} />Formulir organisasi</button>}
        {view !== 'TABLE' && searchControl}
        {!isHome && <button type="button" disabled={creating} onClick={onCreate}><Icon name="plus" size={17} />{creating ? 'Membuat…' : 'Buat Formulir'}</button>}
      </div>
    </div>
    {isHome && !welcomeDismissed && homeSummary?.visible === 0 && (!showOrganization || organizationSummary?.items?.length === 0) && (
      <div className="dashboard-welcome"><div><Icon name="help" /><span><strong>Formulir pertama Anda?</strong> Mulai dari kosong atau pilih template, susun pertanyaan, lalu coba pratinjau sebelum dibagikan.</span></div>
        <div className="welcome-dismiss-actions">
          <button type="button" className="quiet-button" onClick={() => setHelpOpen(true)}>Panduan singkat <Icon name="arrow" size={17} /></button>
          <button type="button" className="quiet-button" aria-label="Sembunyikan banner sambutan" onClick={() => {
            setWelcomeDismissed(true);
            try { localStorage.setItem('td-welcome-dismissed', '1'); } catch {}
          }}>×</button>
        </div>
      </div>
    )}
    {isHome && <>
      <div className="dashboard-overview">
        <Summary summary={homeSummary} branchTotals={branchResult?.data?.includes_descendants} organization={organizationSummary} showOrganization={showOrganization}
          oversightUnit={oversightUnit} oversightScopeName={oversightScopeName} analytics={canViewAnalytics ? analytics : null} canViewAnalytics={canViewAnalytics}
          scopeName={scopeName} units={units} unavailable={Boolean(useExactTotals ? error : branchResult?.error)} />
        <div className="dashboard-create">
          <button type="button" disabled={creating} onClick={onCreate}>
            <span className="dashboard-plus" aria-hidden="true"><Icon name="plus" size={28} /></span>
            <span><strong>{creating ? 'Membuat formulir…' : 'Buat Formulir Baru'}</strong><small>Mulai dari halaman kosong.</small></span><Icon name="arrow" />
          </button>
          <button type="button" className="secondary template-trigger" onClick={() => openAction('gallery')}><Icon name="template" />Pilih Template</button>
          {createError && <p role="alert" className="error">{createError}</p>}
        </div>
      </div>
      <section className="template-launcher" aria-label="Mulai dari template">
        <div className="section-title"><div><h2>Tak perlu mulai dari nol</h2><p>Pilih kebutuhan Anda, lalu sesuaikan pertanyaannya.</p></div>
          <button type="button" className="quiet-button" onClick={() => openAction('gallery')}>Semua template <Icon name="arrow" size={17} /></button></div>
        <div className="template-shortcuts">{[
          ['SURVEY', 'Survei layanan', 'Dengarkan pendapat dan masukan.', 'chart', 'mint'],
          ['REGISTRATION', 'Pendaftaran', 'Kumpulkan informasi peserta.', 'users', 'peach'],
          ['ATTENDANCE', 'Daftar hadir', 'Siapkan struktur kehadiran.', 'check', 'lavender'],
          ['QUIZ', 'Kuis & evaluasi', 'Susun pertanyaan dan kunci.', 'file', 'butter'],
        ].map(([purpose, title, note, icon, color]) => <button type="button" key={purpose} className={'template-shortcut tone-' + color}
          onClick={() => openAction('gallery', { purpose })}><span className="template-shortcut-art"><Icon name={icon} size={28} /></span>
          <span><strong>{title}</strong><small>{note}</small></span><Icon name="arrow" size={17} /></button>)}</div>
      </section>
    </>}
    <section className="dashboard-library" aria-labelledby="collection-title">
      <div className="collection-heading">
        <h2 id="collection-title">Koleksi formulir</h2>
        <div className="view-switch" role="group" aria-label="Tampilan koleksi" aria-busy={viewBusy}>
          {Object.entries(views).map(([value, label]) => (
            <button key={value} type="button" className="secondary" aria-pressed={(view ?? 'CARD') === value}
              disabled={viewBusy || (view === null && !viewError)} onClick={() => changeView(value)} title={label}><Icon name={value === 'CARD' ? 'grid' : value === 'LIST' ? 'list' : 'table'} size={18} />{label}</button>
          ))}
        </div>
      </div>
      {view === 'TABLE' && <div className="table-live-search">{searchControl}</div>}
      {viewError && <p role="alert" className="error">{viewError} <button className="secondary"
        onClick={() => setPreferenceReload((value) => value + 1)}>Muat ulang preferensi</button></p>}
      <div className="collection-shortcuts" role="group" aria-label="Filter cepat koleksi">
        {[['ALL', 'Semua formulir'], ['OWNED', 'Milik saya'], ['SHARED', 'Dibagikan']].map(([access, label]) =>
          <button type="button" key={access} className="filter-chip" aria-pressed={filters.access === access && !filters.favorite}
            onClick={() => refine({ access, favorite: false })}>{label}</button>)}
        <button type="button" className="filter-chip" aria-pressed={filters.favorite} onClick={() => refine({ favorite: !filters.favorite })}>
          <Icon name="star" size={16} />Favorit</button>
      </div>
      <details className="collection-refine"><summary><Icon name="filter" size={18} />Filter dan urutkan{narrowed && <span className="filter-active">Aktif</span>}</summary>
      <div className="collection-filters">
        <div><label htmlFor="collection-access">Akses</label><Select2 id="collection-access" value={filters.access}
          searchPlaceholder="Cari filter akses…"
          onChange={(event) => refine({ access: event.target.value })}>
          <option value="ALL">Semua akses</option><option value="OWNED">Milik saya</option><option value="SHARED">Dibagikan kepada saya</option>
        </Select2></div>
        <div><label htmlFor="collection-status">Status</label><Select2 id="collection-status" value={filters.status}
          searchPlaceholder="Cari status…"
          onChange={(event) => refine({ status: event.target.value })}>
          <option value="ALL">Semua status</option><option value="DRAFT">Draf</option><option value="PUBLISHED">Terbit</option>
          <option value="CLOSED">Ditutup</option><option value="ARCHIVED">Diarsipkan</option><option value="PENDING">Transisi tertunda</option>
        </Select2></div>
        <div><label htmlFor="collection-updated">Waktu perubahan</label><Select2 id="collection-updated" value={filters.updated}
          searchPlaceholder="Cari rentang waktu…"
          onChange={(event) => refine({ updated: event.target.value })}>
          <option value="ALL">Kapan saja</option><option value="WEEK">7 hari terakhir</option><option value="MONTH">30 hari terakhir</option>
        </Select2></div>
        <div><label htmlFor="collection-sort">Urutkan</label><Select2 id="collection-sort" value={filters.sort}
          searchPlaceholder="Cari urutan…"
          onChange={(event) => refine({ sort: event.target.value })}>
          <option value="RECENT">Terbaru diubah</option><option value="TITLE">Judul A–Z</option><option value="TITLE_DESC">Judul Z–A</option><option value="OLDEST">Terlama diubah</option>
        </Select2></div>
      </div>
      <div className="collection-organization">
        <div><label htmlFor="collection-folder">Folder</label>
          <Select2 id="collection-folder" value={filters.folder} allowClear clearValue=""
            searchPlaceholder="Cari folder…" onChange={(event) => refine({ folder: event.target.value })}>
            <option value="">Semua folder</option><option value="ROOT">Tanpa folder</option>
            {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </Select2>
        </div>
        <label className="checkbox-label"><input type="checkbox" checked={filters.favorite}
          onChange={(event) => refine({ favorite: event.target.checked })} />Favorit saja</label>
        <button className="secondary" type="button" onClick={() => openAction('folders')}>Kelola folder</button>
      </div>
      </details>
      {folderError && <p role="alert" className="error">{folderError} <button className="secondary"
        onClick={() => setFolderRetry((value) => value + 1)}>Muat ulang folder</button></p>}
      {!action && actionError && <p role="alert" className="error">{actionError}</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <div className="collection-feedback"><p role="alert" className="error">{error}</p><button className="secondary"
        onClick={() => setReload((value) => value + 1)}>Coba lagi</button></div>}
      {!data && !error && <p role="status" className="collection-feedback">Memuat koleksi…</p>}
      {data && <>
        {view !== 'TABLE' && (
          <p ref={resultsHeading} tabIndex={-1} role="status" className="collection-result-count">
            {count.format(data.items.length)} tampil dari {count.format(data.filtered_total)} formulir{filters.q ? ' untuk “' + filters.q + '”' : ''}
          </p>
        )}
        {data.items.length > 0 ? <FormCollection items={data.items} view={view ?? 'CARD'} onOpen={onOpen}
          onAction={chooseAction} busy={mutating} sort={filters.sort} selected={selected} onSelect={selectRows}
          onSort={(column) => refine({ sort: column === 'title' ? (filters.sort === 'TITLE' ? 'TITLE_DESC' : 'TITLE') : (filters.sort === 'RECENT' ? 'OLDEST' : 'RECENT') })}
          pageSize={limit}
          onPageSizeChange={(nextLimit) => { setLimit(nextLimit); setPosition(''); setHistory([]); }}
          totalRows={data.filtered_total}
          currentPage={history.length + 1}
          hasPrev={!fetchAll && history.length > 0}
          hasNext={!fetchAll && Boolean(data.next_cursor)}
          onPrev={() => { focusResults.current = true; setPosition(history.at(-1)); setHistory(history.slice(0, -1)); }}
          onNext={() => { focusResults.current = true; setHistory([...history, position]); setPosition(data.next_cursor); }}
          bulkActions={() => <>
            <button type="button" className="secondary" disabled={mutating} onClick={() => bulkFavorite(true)}>Jadikan favorit</button>
            <button type="button" className="secondary" disabled={mutating} onClick={() => bulkFavorite(false)}>Lepas favorit</button>
          </>} /> : (
          <div className="collection-feedback collection-empty"><span className="empty-illustration"><Icon name="file" size={38} /></span>
            <h3>{narrowed ? 'Coba pencarian lain' : 'Formulir Anda dimulai di sini'}</h3><p>{narrowed ? 'Tidak ada formulir yang cocok dengan pencarian atau filter.' :
              position ? 'Tidak ada formulir tersisa pada halaman ini.' : 'Belum ada formulir di ruang kerja ini.'}</p>
            {!narrowed && !position && <button type="button" onClick={onCreate} disabled={creating}><Icon name="plus" />Buat Formulir Baru</button>}
            {narrowed && <button className="secondary" onClick={() => { setSearch(''); refine(defaultFilters); }}>Hapus filter</button>}
          </div>
        )}
        {view !== 'TABLE' && (history.length > 0 || data.next_cursor) && <nav className="collection-pages" aria-label="Halaman koleksi">
          <button type="button" className="secondary" disabled={!history.length} onClick={() => {
            focusResults.current = true;
            setPosition(history.at(-1)); setHistory(history.slice(0, -1));
          }}>Sebelumnya</button>
          <span>Halaman {history.length + 1}</span>
          <button type="button" className="secondary" disabled={!data.next_cursor} onClick={() => {
            focusResults.current = true;
            setHistory([...history, position]); setPosition(data.next_cursor);
          }}>Berikutnya</button>
        </nav>}
      </>}
    </section>
    {helpOpen && <BuilderHelp close={() => setHelpOpen(false)} />}
    {archiveTarget && (
      <ConfirmDialog title="Arsipkan formulir?" message={'Arsipkan “' + archiveTarget.title + '”?'}
        detail="Arsip mengakhiri penyuntingan formulir. Riwayat dan respons terdahulu tetap dapat dibaca sesuai izin."
        confirmLabel="Arsipkan formulir" danger busy={mutating}
        onCancel={() => setArchiveTarget(null)} onConfirm={confirmArchive} />
    )}
    {action && <WorkspaceDialog title={dialogTitles[action.kind]} onClose={() => { if (!mutating) setAction(null); }}>
      {action.kind === 'delete' ? <form onSubmit={(event) => { event.preventDefault(); if (confirmation === 'HAPUS' && !mutating) saveAction({}); }}>
        <p>Hapus “{action.item.title}” beserta revisi dan versi terbitnya? Formulir hanya dapat dihapus jika belum pernah menerima jawaban.</p>
        <label htmlFor="delete-form-confirmation">Ketik HAPUS untuk konfirmasi</label>
        <input id="delete-form-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" />
        {actionError && <p role="alert" className="error">{actionError}</p>}
        <button type="submit" className="danger-action" disabled={mutating || confirmation !== 'HAPUS'}>{mutating ? 'Menghapus…' : 'Hapus permanen'}</button>
      </form> : action.kind === 'gallery' ? <TemplateGallery base={root + '/templates'} scope={scope} onCreated={onCreated} initialPurpose={action.item?.purpose} /> :
        action.kind === 'folders' ? <FolderManager base={root + '/folders'} scope={scope} folders={folders} next={nextFolder}
          loadMore={() => setFolderAfter(nextFolder)} onSaved={(folder) => {
            setFolders((previous) => mergeFolders(previous, [folder]));
            setReload((value) => value + 1);
          }} onRemoved={(id) => {
            setFolders((previous) => previous.filter((folder) => folder.id !== id));
            if (filters.folder === id) refine({ folder: '' });
            else setReload((value) => value + 1);
          }} /> : <CollectionActionForm action={action} folders={folders} nextFolder={nextFolder}
          loadMore={() => setFolderAfter(nextFolder)} canManageUnit={canManageUnit} busy={mutating}
          onSubmit={saveAction} error={actionError} />}
    </WorkspaceDialog>}
  </div>;
}

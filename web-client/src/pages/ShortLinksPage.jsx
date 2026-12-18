import React, { useEffect, useMemo, useState } from 'react';
import { request } from '../api/http';
import { DataTable } from '../components/DataTable';
import { Icon } from '../components/Icon';
import { ShortLinkEditor } from '../components/ShortLinkEditor';
import { WorkspaceDialog } from '../components/WorkspaceDialog';
import { jsonBody } from '../forms-catalog';
import { useLiveQuery } from '../useLiveQuery';

const states = { PUBLISHED: 'Terbit', CLOSED: 'Ditutup', ARCHIVED: 'Diarsipkan' };
const dateFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

export function ShortLinksPage({ entity, unit }) {
  const base = '/api/forms/entities/' + entity;
  const scope = '?' + new URLSearchParams({ unit });
  const [search, setSearch] = useState('');
  const q = useLiveQuery(search);
  const [status, setStatus] = useState('PUBLISHED');
  const [pageSize, setPageSize] = useState(10);
  const [paging, setPaging] = useState(null);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [reload, setReload] = useState(0);
  const filterKey = JSON.stringify([status, q, pageSize]);
  const history = paging?.filterKey === filterKey ? paging.history : [];
  const after = paging?.filterKey === filterKey ? paging.after : '';
  const resultKey = JSON.stringify([filterKey, after, reload]);
  const page = result?.key === resultKey ? result.page : null;
  const error = result?.key === resultKey ? result.error : '';

  useEffect(() => {
    const controller = new AbortController();
    const limit = pageSize === 'ALL' ? 100 : (Number(pageSize) || 10);
    request(base, '/collection' + scope, { ...jsonBody({ q, status: status || 'PUBLISHED', access: 'OWNED', limit, after }), signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ key: resultKey, page: data }); })
      .catch((failure) => { if (!controller.signal.aborted) setResult({ key: resultKey, error: failure.message }); });
    return () => controller.abort();
  }, [base, scope, q, status, pageSize, after, resultKey]);

  const columns = useMemo(() => [
    {
      key: 'title',
      label: 'Judul formulir',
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
      sortValue: (item) => states[item.status] || item.status || '',
      exportValue: (item) => (states[item.status] || item.status || '') + (item.pending ? ' · Sedang beralih' : ''),
      render: (item) => (
        <span className={'form-status state-' + String(item.status || 'published').toLowerCase()}>
          {states[item.status] || item.status}{item.pending ? ' · Sedang beralih' : ''}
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
        <button type="button" className="secondary" aria-label={'Kelola tautan ' + item.title} onClick={() => setSelected(item)}>
          <Icon name="link" size={16} />Kelola tautan
        </button>
      ),
    },
  ], []);

  const tableFilters = useMemo(() => [
    {
      key: 'status',
      label: 'Status formulir',
      value: status,
      allowClear: false,
      onChange: (val) => setStatus(val || 'PUBLISHED'),
      searchPlaceholder: 'Cari status formulir…',
      options: Object.entries(states).map(([value, label]) => ({ value, label })),
    },
  ], [status]);

  return (
    <section className="short-links-page" aria-labelledby="short-links-heading">
      <header>
        <span className="summary-icon"><Icon name="link" /></span>
        <div>
          <h1 id="short-links-heading">Tautan Formulir</h1>
          <p>Buat alamat yang mudah diingat untuk formulir publik yang Anda miliki.</p>
        </div>
      </header>
      {error && (
        <div>
          <p role="alert" className="error">{error}</p>
          <button type="button" className="secondary" onClick={() => setReload((value) => value + 1)}>Coba lagi</button>
        </div>
      )}
      {!page && !error && <p role="status">Memuat daftar formulir…</p>}
      {page && (
        <DataTable
          label="Tautan formulir"
          caption="Daftar formulir untuk pengelolaan tautan singkat"
          columns={columns}
          rows={page.items || []}
          defaultSort={{ key: 'updated', dir: 'descending' }}
          selectable
          searchable
          searchPlaceholder="Cari judul atau kode formulir…"
          searchValue={search}
          onSearchChange={setSearch}
          filters={tableFilters}
          exportable
          exportFilename="tautan-formulir"
          columnToggle
          manualPagination
          pageSize={pageSize}
          onPageSizeChange={(nextSize) => setPageSize(nextSize)}
          totalRows={page.filtered_total}
          currentPage={history.length + 1}
          hasPrev={history.length > 0}
          hasNext={Boolean(page.next_cursor)}
          onPrev={() => setPaging({ filterKey, after: history.at(-1), history: history.slice(0, -1) })}
          onNext={() => setPaging({ filterKey, after: page.next_cursor, history: [...history, after] })}
          emptyText="Tidak ada formulir pada hasil ini."
        />
      )}
      {selected && (
        <WorkspaceDialog title="Kelola tautan singkat" onClose={() => setSelected(null)}>
          <p><strong>{selected.title}</strong></p>
          <ShortLinkEditor key={selected.id} title={selected.title} base={base + '/drafts/' + selected.id} query={scope} />
        </WorkspaceDialog>
      )}
    </section>
  );
}

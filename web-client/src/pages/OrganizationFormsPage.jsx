import React, { useEffect, useMemo, useState } from 'react';
import { request } from '../api/http';
import { DataTable } from '../components/DataTable';
import { WorkspaceDialog } from '../components/WorkspaceDialog';
import { getFieldTypeMeta } from '../components/FieldTypePicker';
import { useLiveQuery } from '../useLiveQuery';

const states = { DRAFT: 'Draf', PUBLISHED: 'Terbit', CLOSED: 'Ditutup', ARCHIVED: 'Diarsipkan' };
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

function OrganizationFormPreview({ entity, unit, form, onClose }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    request('/api/forms/entities/' + entity, '/organization-forms/' + form.id + '?' + new URLSearchParams({ unit }), {
      signal: controller.signal,
    }).then((data) => {
      if (!controller.signal.aborted) setResult({ data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ error: error.message });
    });
    return () => controller.abort();
  }, [entity, unit, form.id]);

  return <WorkspaceDialog title="Pratinjau formulir organisasi" onClose={onClose}>
    {!result && <p role="status">Memuat pertanyaan…</p>}
    {result?.error && <p role="alert" className="error">{result.error}</p>}
    {result?.data && <>
      <h3>{result.data.title}</h3>
      <p className="page-intro">Pratinjau baca-saja</p>
      {result.data.questions.length === 0 ? <p>Belum ada pertanyaan.</p> : <ol>
        {result.data.questions.map((question, index) => <li key={index}>
          <strong>{question.label}</strong>
          <p>{getFieldTypeMeta(question.type)?.label || question.type}{question.required ? ' · Wajib diisi' : ''}</p>
          {question.description && <p>{question.description}</p>}
          {question.options.length > 0 && <ul>{question.options.map((option, position) =>
            <li key={position}>{option}</li>)}</ul>}
        </li>)}
      </ol>}
    </>}
  </WorkspaceDialog>;
}

export function OrganizationFormsPage({ entity, unit, units, canOverseeEntity, canOverseeCurrentScope, canPreviewEntity, canPreviewUnit }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const canSeeBranch = Boolean(unit) && canOverseeCurrentScope;
  const [branchOnly, setBranchOnly] = useState(canSeeBranch);
  const [selected, setSelected] = useState(null);
  const viewUnit = canSeeBranch && branchOnly ? unit : '';
  const canPreview = viewUnit ? canPreviewUnit : canPreviewEntity;
  const query = useLiveQuery(search);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const criteria = new URLSearchParams({ unit: viewUnit, filter_unit: unitFilter, q: query, status }).toString();
  const requestKey = JSON.stringify([entity, criteria, reload]);
  const current = result?.key === requestKey ? result : null;

  function changeScope(nextBranchOnly) {
    if (branchOnly === nextBranchOnly) return;
    setBranchOnly(nextBranchOnly);
    setUnitFilter('');
    setSelected(null);
  }

  useEffect(() => {
    const controller = new AbortController();
    // Muat hingga 10 halaman (maks. 200 baris) agar sorting, filter unit,
    // jumlah tampil (10/20/50/100/Semua), pagination bernomor, dan ekspor
    // berjalan mulus secara langsung di DataTable kanonis.
    (async () => {
      const collected = [];
      let cursor = '';
      for (let page = 0; page < 10; page += 1) {
        const params = new URLSearchParams(criteria);
        params.set('after', cursor);
        const data = await request('/api/forms/entities/' + entity, '/organization-forms?' + params, { signal: controller.signal });
        collected.push(...(data.items || []));
        cursor = data.next_cursor || '';
        if (!cursor) break;
      }
      if (!controller.signal.aborted) {
        setResult({ key: requestKey, items: collected, nextCursor: cursor });
      }
    })().catch((error) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, error: error.message });
    });
    return () => controller.abort();
  }, [entity, criteria, requestKey]);

  async function loadMoreServer() {
    if (!current?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const collected = [];
      let cursor = current.nextCursor;
      for (let page = 0; page < 5 && cursor; page += 1) {
        const params = new URLSearchParams(criteria);
        params.set('after', cursor);
        const data = await request('/api/forms/entities/' + entity, '/organization-forms?' + params);
        collected.push(...(data.items || []));
        cursor = data.next_cursor || '';
      }
      setResult((prev) => prev && prev.key === requestKey
        ? { ...prev, items: [...(prev.items || []), ...collected], nextCursor: cursor }
        : prev);
    } catch (error) {
      setResult((prev) => prev && prev.key === requestKey ? { ...prev, error: error.message } : prev);
    } finally {
      setLoadingMore(false);
    }
  }

  const names = useMemo(() => new Map((units || []).map(({ id, name }) => [id, name])), [units]);
  const unitLabel = (row) => (row.unit_id ? names.get(row.unit_id) || 'Unit kerja' : 'Lingkup entitas');

  const columns = useMemo(() => [
    {
      key: 'title',
      label: 'Judul',
      header: true,
      sortValue: (row) => row.title || '',
      exportValue: (row) => row.title || '',
      render: (row) => canPreview ? (
        <button type="button" className="secondary" onClick={() => setSelected(row)}
          aria-label={'Lihat formulir ' + row.title}>{row.title}</button>
      ) : <strong>{row.title}</strong>,
    },
    {
      key: 'unit',
      label: 'Unit',
      sortValue: (row) => unitLabel(row),
      exportValue: (row) => unitLabel(row),
      render: (row) => unitLabel(row),
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: (row) => states[row.status] || row.status || '',
      exportValue: (row) => states[row.status] || row.status || '',
      render: (row) => (
        <span className={'form-status state-' + String(row.status || 'draft').toLowerCase()}>
          {states[row.status] || row.status}
        </span>
      ),
    },
    {
      key: 'updated',
      label: 'Diperbarui',
      sortValue: (row) => new Date(row.updated_at).getTime(),
      exportValue: (row) => date.format(new Date(row.updated_at)),
      render: (row) => <time dateTime={row.updated_at}>{date.format(new Date(row.updated_at))}</time>,
    },
  ], [names, canPreview]);

  const tableFilters = useMemo(() => {
    const list = [
      {
        key: 'status',
        label: 'Status formulir',
        value: status,
        onChange: setStatus,
        searchPlaceholder: 'Cari status formulir…',
        options: [
          { value: '', label: 'Semua status' },
          ...Object.entries(states).map(([value, label]) => ({ value, label })),
        ],
      },
    ];
    if (Array.isArray(units) && units.length > 0) {
      list.push({
        key: 'unit',
        label: 'Unit dan turunannya',
        value: unitFilter,
        onChange: setUnitFilter,
        groupTabs: 'auto',
        searchPlaceholder: 'Cari cabang organisasi…',
        options: [
          { value: '', label: 'Semua unit' },
          { value: '__entity__', label: 'Lingkup entitas', group: 'Lingkup utama' },
          ...units.map((item) => ({
            value: item.id,
            label: item.name,
            badge: item.level_name || '',
            group: item.level_name || 'Unit kerja',
            subtitle: Array.isArray(item.path) && item.path.length > 1 ? item.path.slice(0, -1).join(' › ') : '',
            keywords: [item.level_name, item.name, ...(item.path || [])].filter(Boolean).join(' '),
          })),
        ],
      });
    }
    return list;
  }, [status, unitFilter, units]);

  return (
    <section className="dashboard organization-forms" aria-labelledby="organization-forms-title">
      <div className="dashboard-heading">
        <div>
          <h1 id="organization-forms-title">Formulir organisasi</h1>
          <p className="page-intro">{viewUnit ? 'Formulir pada unit aktif dan cabang yang Anda awasi.' : 'Formulir pada seluruh unit di entitas aktif.'}</p>
        </div>
        <div className="collection-mode-actions">
          {canOverseeEntity && canSeeBranch && (
            <div className="view-switch" role="group" aria-label="Lingkup formulir organisasi">
              <button type="button" className="secondary" aria-pressed={!branchOnly}
                onClick={() => changeScope(false)}>Seluruh entitas</button>
              <button type="button" className="secondary" aria-pressed={branchOnly}
                onClick={() => changeScope(true)}>Cabang unit aktif</button>
            </div>
          )}
          <button type="button" className="secondary" onClick={() => setReload((n) => n + 1)}>
            Muat ulang
          </button>
        </div>
      </div>
      {current?.error && (
        <>
          <p className="error" role="alert">{current.error}</p>
          <button className="secondary" type="button" onClick={() => setReload((n) => n + 1)}>Muat ulang</button>
        </>
      )}
      {(!current || current.items) && (
        <DataTable
          label="Formulir organisasi"
          caption="Daftar formulir organisasi dalam lingkup pengawasan"
          columns={columns}
          loading={!current}
          rows={current?.items ?? []}
          defaultSort={{ key: 'updated', dir: 'descending' }}
          selectable
          showPageSize
          searchable
          searchPlaceholder="Cari judul formulir…"
          searchValue={search}
          onSearchChange={setSearch}
          filters={tableFilters}
          exportable
          exportFilename="formulir-organisasi"
          columnToggle
          footerExtra={current?.nextCursor ? (
            <button type="button" className="secondary" disabled={loadingMore} onClick={loadMoreServer}>
              {loadingMore ? 'Memuat data berikutnya…' : 'Muat data berikutnya dari server'}
            </button>
          ) : null}
          emptyText="Belum ada formulir yang cocok pada lingkup ini."
        />
      )}
      {canPreview && selected && <OrganizationFormPreview entity={entity} unit={viewUnit}
        form={selected} onClose={() => setSelected(null)} />}
    </section>
  );
}

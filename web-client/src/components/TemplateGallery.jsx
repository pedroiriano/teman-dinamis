import { Select2 } from './Select2';
import { useLiveQuery } from '../useLiveQuery';
import React, { useEffect, useRef, useState } from 'react';
import { request } from '../api/http';
import { jsonBody, purposes, purposeNotes } from '../forms-catalog';
import { EditorMediaContext } from './LayoutMedia';
import { FormPreview } from './FormPreview';
import { ConfirmDialog } from './ConfirmDialog';

const audiences = { ALL: 'Semua template', BUILTIN: 'Bawaan', PERSONAL: 'Pribadi', UNIT: 'Unit' };

export function TemplateGallery({ base, scope, onCreated, initialPurpose = 'ALL', selectedTemplate = '' }) {
  const [search, setSearch] = useState('');
  const query = useLiveQuery(search);
  const [filters, setFilters] = useState({ q: '', audience: 'ALL', purpose: initialPurpose, before: '' });
  const [result, setResult] = useState(null);
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detailHeading = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    request(base, '/search' + scope, { ...jsonBody(filters), signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult(data);
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [base, scope, filters, refresh]);
  useEffect(() => {
    setFilters((previous) => previous.q === query ? previous : { ...previous, q: query, before: '' });
    setError('');
  }, [query]);
  useEffect(() => {
    if (!selectedTemplate) return;
    const controller = new AbortController();
    setDetail(null); setEditing(false); setError('');
    request(base, '/' + encodeURIComponent(selectedTemplate) + scope, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDetail(data); })
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [base, scope, selectedTemplate]);
  useEffect(() => { if (detail) detailHeading.current?.focus(); }, [detail?.id]);

  function filter(patch) {
    setError('');
    setFilters((previous) => ({ ...previous, before: '', ...patch }));
  }
  async function perform(operation, done) {
    setBusy(true);
    setError('');
    setNotice('');
    try { done(await operation()); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  function choose(item) {
    perform(() => request(base, '/' + item.id + scope), (value) => { setDetail(value); setEditing(false); });
  }
  function remove() {
    setConfirmDelete(true);
  }
  function confirmRemoveTemplate() {
    if (!detail) return;
    perform(() => request(base, '/' + detail.id + scope, { method: 'DELETE' }), () => {
      setConfirmDelete(false);
      setDetail(null);
      setNotice('Template dihapus.');
      filter({});
    });
  }
  function save(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    perform(() => request(base, '/' + detail.id + scope, jsonBody(values, 'PUT')), () => {
      setDetail({ ...detail, ...values });
      setEditing(false);
      setNotice('Template diperbarui.');
      setRefresh((value) => value + 1);
    });
  }
  const items = result ? [...result.builtins, ...result.items] : [];
  return <>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {detail ? <div className="template-detail">
      <button className="secondary" type="button" disabled={busy} onClick={() => { setDetail(null); setError(''); }}>Kembali ke galeri</button>
      <h3 ref={detailHeading} tabIndex={-1}>{detail.title}</h3>
      {purposeNotes[detail.purpose] && <p className="preview-notice">{purposeNotes[detail.purpose]}</p>}
      <div className="draft-actions">
        <button type="button" disabled={busy} onClick={() =>
          perform(() => request(base, '/' + detail.id + '/instantiate' + scope, { method: 'POST' }), onCreated)}>Gunakan template</button>
        {detail.can_edit && <button type="button" className="secondary" disabled={busy}
          onClick={() => setEditing(!editing)}>Ubah template</button>}
        {detail.can_delete && <button type="button" className="secondary" disabled={busy} onClick={remove}>Hapus template</button>}
      </div>
      {editing && <form onSubmit={save}>
        <label htmlFor="edit-template-title">Nama template</label><input id="edit-template-title" name="title" required maxLength={200} defaultValue={detail.title} />
        <label htmlFor="edit-template-description">Deskripsi template</label>
        <textarea id="edit-template-description" name="description" maxLength={1000} defaultValue={detail.description} />
        <button disabled={busy}>Simpan perubahan template</button>
      </form>}
      <EditorMediaContext.Provider value={{ url: (asset) => base + '/' + detail.id + '/media/' + asset + scope }}>
        <FormPreview key={detail.id} idPrefix="template-preview" label="Struktur template"
          draft={{ title: detail.title, fields: detail.fields, metadata: { description: detail.description, layout: detail.layout } }} />
      </EditorMediaContext.Provider>
    </div> : <>
      <div className="dashboard-search" role="search">
        <label className="visually-hidden" htmlFor="search-template">Cari template</label>
        <input id="search-template" maxLength={200} type="search" placeholder="Cari template" value={search}
          onChange={(event) => setSearch(event.target.value)} />
      </div>
      <div className="template-filters">
        <div><label htmlFor="template-audience">Sumber template</label>
          <Select2 id="template-audience" value={filters.audience} onChange={(event) => filter({ audience: event.target.value })}>
            {Object.entries(audiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select2>
        </div>
        <div><label htmlFor="template-purpose">Kategori template</label>
          <Select2 id="template-purpose" value={filters.purpose} onChange={(event) => filter({ purpose: event.target.value })}>
            <option value="ALL">Semua kategori</option>
            {Object.entries(purposes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select2>
        </div>
      </div>
      {!result && !error && <p role="status">Memuat galeri…</p>}
      {!result && error && <button type="button" className="secondary" onClick={() => { setError(''); setRefresh((value) => value + 1); }}>Coba lagi</button>}
      {result && items.length === 0 && <p role="status">Tidak ada template yang cocok.</p>}
      <ul className="collection-items template-cards">
        {items.map((item) => <li key={item.id}>
          <button type="button" className="collection-item" onClick={() => choose(item)} disabled={busy}>
            <strong>{item.title}</strong>
            <span>{item.description}</span>
            <small>{purposes[item.purpose]} · {audiences[item.audience]}</small>
          </button>
        </li>)}
      </ul>
      <div className="draft-actions">
        {filters.before && <button className="secondary" type="button" onClick={() => filter({ before: '' })}>Halaman awal</button>}
        {result?.next_cursor && <button className="secondary" type="button" onClick={() => filter({ before: result.next_cursor })}>Template berikutnya</button>}
      </div>
    </>}
    {confirmDelete && detail && (
      <ConfirmDialog
        title="Hapus template?"
        message={'Hapus template “' + detail.title + '”?'}
        detail="Formulir yang sebelumnya sudah dibuat dari template ini tetap tersedia."
        confirmLabel="Hapus template"
        danger
        busy={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={confirmRemoveTemplate}
      />
    )}
  </>;
}

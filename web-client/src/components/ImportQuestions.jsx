import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';
import { WorkspaceDialog } from './WorkspaceDialog';

export function ImportQuestions({ entity, draftID, query, close, add }) {
  const [page, setPage] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ q: '', after: '' });
  const [source, setSource] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const root = '/api/forms/entities/' + entity;

  useEffect(() => {
    const abort = new AbortController();
    request(root, '/collection' + query, { ...jsonBody(filter), signal: abort.signal }).then((value) => {
      if (!abort.signal.aborted) setPage(value);
    }).catch((failure) => { if (!abort.signal.aborted) setError(failure.message); });
    return () => abort.abort();
  }, [root, query, filter]);

  async function open(id) {
    setBusy(true); setError('');
    try {
      setSource(await request(root, '/drafts/' + encodeURIComponent(id) + query));
      setChosen([]);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function importSelected() {
    setBusy(true); setError('');
    try {
      const result = await request(root, '/drafts/' + draftID + '/import-questions' + query,
        jsonBody({ source_id: source.id, source_revision: source.revision, field_ids: chosen }));
      if (add(result.fields, result)) close();
      else setError('Pertanyaan terpilih melampaui kapasitas draf.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  function load(next) {
    setError(''); setPage(null); setFilter(next);
  }
  return <WorkspaceDialog title="Impor pertanyaan" onClose={() => { if (!busy) close(); }}>
    {error && <p role="alert" className="error">{error}</p>}
    {source ? <fieldset disabled={busy}>
      <legend>{source.title}</legend>
      <p>Pilih pertanyaan beserta pertanyaan yang dipakai dalam kondisinya.</p>
      {source.fields.map((field) => <label key={field.id} className="checkbox-label">
        <input type="checkbox" checked={chosen.includes(field.id)} onChange={(event) =>
          setChosen(event.target.checked ? [...chosen, field.id] : chosen.filter((id) => id !== field.id))} />
        {field.label}</label>)}
      <div className="draft-actions">
        <button type="button" className="secondary" onClick={() => { setSource(null); setError(''); }}>Kembali ke sumber</button>
        <button type="button" disabled={!chosen.length} onClick={importSelected}>Impor pilihan</button>
      </div>
    </fieldset> : <>
      <form className="draft-actions" onSubmit={(event) => { event.preventDefault(); load({ q: search, after: '' }); }}>
        <label>Cari formulir sumber<input type="search" maxLength={200} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <button type="submit" className="secondary" disabled={busy}>Cari</button>
      </form>
      {!page && !error && <p role="status">Memuat formulir sumber…</p>}
      {page && <ul className="import-sources">{page.items.filter((item) => item.id !== draftID).map((item) =>
        <li key={item.id}><button type="button" className="secondary" disabled={busy} onClick={() => open(item.id)}>{item.title}</button></li>)}</ul>}
      {page && !page.items.some((item) => item.id !== draftID) && <p>Halaman ini tidak memuat formulir sumber.</p>}
      {filter.after && <button type="button" className="secondary" onClick={() => load({ ...filter, after: '' })}>Halaman pertama</button>}
      {page?.next_cursor && <button type="button" className="secondary" onClick={() => load({ ...filter, after: page.next_cursor })}>Halaman berikutnya</button>}
    </>}
  </WorkspaceDialog>;
}

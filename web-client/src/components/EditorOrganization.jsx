import { Select2 } from './Select2';
import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';

export function useEditorOrganization(base, query) {
  const [item, setItem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    request(base, '/organization' + query, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setItem(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [base, query]);
  async function save(patch) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request(base, '/organization' + query, jsonBody(patch, 'PUT'));
      setItem(await request(base, '/organization' + query));
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return { item, save, busy, error };
}

export function EditorLocation({ entity, unit, active, organization }) {
  const [folders, setFolders] = useState([]);
  const [after, setAfter] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    request('/api/forms/entities/' + entity + '/folders', '?' + new URLSearchParams({ unit, after }), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setFolders((previous) => [...new Map([...previous, ...result.items].map((item) => [item.id, item])).values()]);
        setNext(result.next_cursor);
      }).catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [active, entity, unit, after]);
  const item = organization.item;
  return <section className="editor-setting">
    <h3>Lokasi koleksi</h3>
    {error && <p className="error" role="alert">{error}</p>}
    <label htmlFor="editor-folder">Folder pribadi</label>
    <Select2 id="editor-folder" value={item?.folder_id ?? ''} disabled={organization.busy || !item}
      onChange={(event) => organization.save({ folder_id: event.target.value })}>
      <option value="">Tanpa folder</option>
      {item?.folder_id && !folders.some((folder) => folder.id === item.folder_id) &&
        <option value={item.folder_id}>{item.folder_name}</option>}
      {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </Select2>
    {next && <button className="secondary" type="button" onClick={() => setAfter(next)}>Muat folder berikutnya</button>}
  </section>;
}

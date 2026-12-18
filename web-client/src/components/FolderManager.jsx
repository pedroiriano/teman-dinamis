import React, { useState } from 'react';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';
import { ConfirmDialog } from './ConfirmDialog';

export function FolderManager({ base, scope, folders, next, loadMore, onSaved, onRemoved }) {
  const [edit, setEdit] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(null);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = await request(base, (edit ? '/' + edit.id : '') + scope,
        jsonBody({ name }, edit ? 'PUT' : 'POST'));
      onSaved(saved);
      setMessage(edit ? 'Nama folder diperbarui.' : 'Folder dibuat.');
      setEdit(null);
      setName('');
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  async function confirmRemoveFolder() {
    const folder = confirmRemove;
    if (!folder) return;
    setBusy(true);
    setError('');
    try {
      await request(base, '/' + folder.id + scope, { method: 'DELETE' });
      onRemoved(folder.id);
      if (edit?.id === folder.id) { setEdit(null); setName(''); }
      setConfirmRemove(null);
      setMessage('Folder dihapus. Formulir tetap tersedia.');
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return <>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <form onSubmit={save}>
      <label htmlFor="workspace-folder-name">Nama folder</label>
      <input id="workspace-folder-name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      <div className="draft-actions">
        <button disabled={busy}>{edit ? 'Simpan nama folder' : 'Buat folder'}</button>
        {edit && <button type="button" className="secondary" onClick={() => { setEdit(null); setName(''); }}>Batal ubah</button>}
      </div>
    </form>
    {folders.length === 0 && <p>Belum ada folder di ruang kerja ini.</p>}
    <ul className="folder-list">{folders.map((folder) => <li key={folder.id}>
      <span>{folder.name}</span>
      <button type="button" className="secondary" disabled={busy} aria-label={'Ubah folder ' + folder.name}
        onClick={() => { setEdit(folder); setName(folder.name); document.getElementById('workspace-folder-name')?.focus(); }}>Ubah</button>
      <button type="button" className="secondary" disabled={busy} aria-label={'Hapus folder ' + folder.name}
        onClick={() => setConfirmRemove(folder)}>Hapus</button>
    </li>)}</ul>
    {next && <button className="secondary" type="button" onClick={loadMore}>Muat folder berikutnya</button>}
    {confirmRemove && (
      <ConfirmDialog
        title="Hapus folder?"
        message={'Hapus folder “' + confirmRemove.name + '”?'}
        detail="Formulir di dalam folder ini tidak terhapus dan akan kembali ke Tanpa folder."
        confirmLabel="Hapus folder"
        danger
        busy={busy}
        onCancel={() => setConfirmRemove(null)}
        onConfirm={confirmRemoveFolder}
      />
    )}
  </>;
}

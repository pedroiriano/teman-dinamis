import { Select2 } from './Select2';
import React from 'react';

export function CollectionActionForm({ action, folders, nextFolder, loadMore, canManageUnit, busy, onSubmit, error }) {
  const { kind, item } = action;
  return <form onSubmit={(event) => {
    event.preventDefault();
    onSubmit(Object.fromEntries(new FormData(event.currentTarget)));
  }} aria-busy={busy}>
    {error && <p className="error" role="alert">{error}</p>}
    {kind === 'move' ? <>
      <p>{item.title}</p>
      <label htmlFor="target-folder">Pilih folder tujuan</label>
      <Select2 id="target-folder" name="folder_id" defaultValue={item.folder_id || ''}>
        <option value="">Tanpa folder</option>
        {item.folder_id && !folders.some((folder) => folder.id === item.folder_id) &&
          <option value={item.folder_id}>{item.folder_name}</option>}
        {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
      </Select2>
      {nextFolder && <button className="secondary" type="button" onClick={loadMore}>Muat folder berikutnya</button>}
    </> : <>
      <label htmlFor="collection-action-title">{kind === 'rename' ? 'Judul formulir' : 'Nama template'}</label>
      <input id="collection-action-title" name="title" defaultValue={item.title} maxLength={200} required />
      {kind === 'save-template' && <>
        <label htmlFor="new-template-description">Deskripsi template</label>
        <textarea id="new-template-description" name="description" maxLength={1000} />
        <label htmlFor="template-visibility">Jangkauan template</label>
        <Select2 id="template-visibility" name="audience" defaultValue="PERSONAL">
          <option value="PERSONAL">Pribadi</option>
          {canManageUnit && <option value="UNIT">Unit aktif</option>}
        </Select2>
        <small>Template unit dapat dipakai akun internal pada unit aktif. Periksa isi pertanyaan sebelum membagikannya.</small>
      </>}
    </>}
    <button disabled={busy}>{kind === 'save-template' ? 'Simpan template' : kind === 'move' ? 'Pindahkan' : 'Simpan judul'}</button>
  </form>;
}

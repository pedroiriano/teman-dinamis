import React, { useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Icon } from './Icon';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';
import { useLiveQuery } from '../useLiveQuery';

export const workspaceShortcuts = [
  ['home', 'Beranda', 'home', 'dasbor ringkasan'], ['collection', 'Koleksi formulir', 'file', 'daftar tabel kartu'],
  ['templates', 'Galeri template', 'template', 'contoh formulir'], ['favorites', 'Favorit', 'star', 'bintang'],
  ['links', 'Tautan Formulir', 'link', 'alamat singkat bagikan'],
  ['question-bank', 'Bank Soal', 'template', 'bank soal kuis ujian tag kesulitan impor'],
  ['grading', 'Penilaian kuis', 'check', 'skor nilai'], ['help', 'Panduan penggunaan', 'help', 'bantuan'],
];
export const rbacShortcut = ['rbac', 'Akun & RBAC', 'shield', 'struktur pola organisasi peran akses pengguna audit'];
const editorShortcuts = [
  ['questions', 'Pertanyaan', 'text', 'susun edit'], ['responses', 'Respons', 'chart', 'jawaban grafik ekspor'],
  ['settings', 'Pengaturan', 'settings', 'tema publikasi kolaborator'],
];

export function WorkspaceSearch({ entity, unit, draft, canManageRBAC = false, onChoose, onClose }) {
  const field = useRef(null);
  const [value, setValue] = useState('');
  const query = useLiveQuery(value);
  const [result, setResult] = useState(null);
  const [index, setIndex] = useState(-1);
  useEffect(() => {
    if (!query || !entity) return;
    const controller = new AbortController();
    const base = '/api/forms/entities/' + entity;
    const scope = '?' + new URLSearchParams({ unit });
    const options = { signal: controller.signal };
    Promise.allSettled([
      request(base, '/collection' + scope, { ...jsonBody({ q: query, limit: 10 }), ...options }),
      request(base, '/templates/search' + scope, { ...jsonBody({ q: query }), ...options }),
    ]).then(([forms, templates]) => {
      if (controller.signal.aborted) return;
      const gallery = templates.value;
      setResult({ entity, unit, query, failed: [forms, templates].some((item) => item.status === 'rejected'), rows: [
        ...(forms.value?.items || []).slice(0, 6).map((item) => ({ id: item.id, label: item.title, group: 'Formulir', icon: 'file', page: 'collection', draft: item.id })),
        ...[...(gallery?.builtins || []), ...(gallery?.items || [])].slice(0, 4).map((item) => ({ id: item.id, label: item.title, group: 'Template', icon: 'template', page: 'templates', template: item.id })),
      ] });
    });
    return () => controller.abort();
  }, [entity, unit, query]);
  const pages = useMemo(() => [...workspaceShortcuts.map(([page, label, icon, words]) => ({ id: page, label, icon, words, page, group: 'Halaman' })),
    ...(canManageRBAC ? [{ id: rbacShortcut[0], label: rbacShortcut[1], icon: rbacShortcut[2], words: rbacShortcut[3], page: rbacShortcut[0], group: 'Tata kelola' }] : []),
    ...(draft ? editorShortcuts.map(([tab, label, icon, words]) => ({ id: tab, label, icon, words, tab, page: 'collection', draft, group: 'Formulir terbuka' })) : [])]
    .filter((item) => (item.label + ' ' + item.words).toLocaleLowerCase('id').includes(value.trim().toLocaleLowerCase('id'))), [draft, canManageRBAC, value]);
  const loaded = result?.entity === entity && result?.unit === unit && query === result.query && query === value.trim();
  const rows = [...pages, ...(value.trim() && loaded ? result.rows : [])];
  const pending = Boolean(entity && value.trim() && !loaded);
  const activeIndex = index >= rows.length ? -1 : index;
  function keydown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!rows.length) return;
      event.preventDefault();
      setIndex(event.key === 'ArrowDown' ? (activeIndex + 1) % rows.length : activeIndex < 1 ? rows.length - 1 : activeIndex - 1);
    }
    if (event.key === 'Enter' && rows.length) { event.preventDefault(); onChoose(rows[Math.max(0, activeIndex)]); }
  }
  useEffect(() => {
    if (activeIndex >= 0) document.getElementById('workspace-result-' + activeIndex)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);
  return <WorkspaceDialog title="Cari halaman dan konten" initialFocus={field} onClose={onClose} className="workspace-search-dialog">
    <label className="visually-hidden" htmlFor="workspace-search">Cari halaman, formulir, atau template</label>
    <div className="workspace-search-field"><Icon name="search" /><input ref={field} id="workspace-search" type="search" role="combobox"
      maxLength={200} value={value} placeholder="Cari halaman, formulir, atau template" aria-autocomplete="list" aria-expanded="true"
      aria-controls="workspace-search-results" aria-activedescendant={activeIndex < 0 ? undefined : 'workspace-result-' + activeIndex}
      onChange={(event) => { setValue(event.target.value); setIndex(-1); }} onKeyDown={keydown} /></div>
    <div role="listbox" id="workspace-search-results" aria-label="Hasil pencarian" className="workspace-search-results">
      {rows.map((item, position) => <button type="button" role="option" tabIndex={-1} key={item.group + item.id} id={'workspace-result-' + position}
        aria-selected={activeIndex === position} onClick={() => onChoose(item)}><Icon name={item.icon} /> <span>{item.label}</span><small>{item.group}</small></button>)}
    </div>
    {pending && <p role="status">Mencari konten…</p>}
    {loaded && result.failed && <p role="status">Sebagian konten belum dapat dicari. Ubah kata kunci untuk mencoba lagi.</p>}
    {!pending && !rows.length && <p role="status">Tidak ada hasil yang cocok.</p>}
  </WorkspaceDialog>;
}

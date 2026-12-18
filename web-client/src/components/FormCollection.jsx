import { DataTable } from './DataTable';
import { DisclosureMenu } from './DisclosureMenu';
import React, { useRef } from 'react';
import { Icon } from './Icon';
import { purposes } from '../forms-catalog';

const statuses = { DRAFT: 'Draf', PUBLISHED: 'Terbit', CLOSED: 'Ditutup', ARCHIVED: 'Diarsipkan' };
const roles = { OWNER: 'Milik saya', VIEW: 'Dibagikan · Lihat', EDIT: 'Dibagikan · Edit' };
const changed = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

function FormStatus({ item }) {
  return <span className={'form-status state-' + item.status.toLowerCase()}>
    {statuses[item.status]}{item.pending && <span> · Transisi tertunda</span>}
  </span>;
}

function FormDate({ value }) {
  return <time dateTime={value}>{changed.format(new Date(value))} WIB</time>;
}

function FormActions({ item, onAction, busy }) {
  const menu = useRef(null);
  const summary = useRef(null);
  const owner = item.access_role === 'OWNER';
  const archived = item.status === 'ARCHIVED';
  const actions = [
    ['favorite', item.favorite ? 'Hapus dari favorit' : 'Tambahkan ke favorit'],
    ['move', 'Pindahkan ke folder'],
    ...(!archived && (owner || item.access_role === 'EDIT') ? [['rename', 'Ganti judul']] : []),
    ...(owner ? [['duplicate', 'Duplikasi'], ['save-template', 'Simpan sebagai template']] : []),
    ...(owner && !archived ? [['archive', 'Arsipkan']] : []),
    ...(owner ? [['delete', 'Hapus permanen']] : []),
  ];
  return <DisclosureMenu ref={menu} className="form-menu" panelClassName="form-menu-controls" panelLabel="Tindakan formulir"
    summary={<summary ref={summary} aria-label={'Tindakan ' + item.title}>⋯</summary>}>
    {actions.map(([action, label]) => <button type="button" key={action} className="secondary" disabled={busy}
      onClick={() => { menu.current.open = false; summary.current.focus(); onAction(action, item); }}>{label}</button>)}
  </DisclosureMenu>;
}

export function FormCollection({
  items, view, onOpen, onAction, busy, sort, onSort, selected, onSelect,
  pageSize, onPageSizeChange, totalRows, currentPage, hasPrev, hasNext, onPrev, onNext, bulkActions,
}) {
  if (view === 'TABLE') {
    const columns = [
      { key: 'title', label: 'Judul', header: true, sort: 'title', direction: sort === 'TITLE' ? 'ascending' : sort === 'TITLE_DESC' ? 'descending' : undefined,
        exportValue: (item) => [item.title, item.code ? `(${item.code})` : ''].filter(Boolean).join(' '),
        searchValue: (item) => [item.title, item.code, item.folder_name].filter(Boolean).join(' '),
        render: (item) => <><button type="button" className="collection-link" onClick={() => onOpen(item.id)}>{item.title}</button>
          {item.code && <small>{item.code}</small>}{(item.favorite || item.folder_name) && <small>{[item.favorite ? 'Favorit' : '', item.folder_name].filter(Boolean).join(' / ')}</small>}</> },
      { key: 'kind', label: 'Jenis', exportValue: (item) => purposes[item.kind] ?? purposes.FORM, render: (item) => purposes[item.kind] ?? purposes.FORM },
      { key: 'status', label: 'Status', exportValue: (item) => statuses[item.status] || item.status, render: (item) => <FormStatus item={item} /> },
      { key: 'access', label: 'Akses', exportValue: (item) => roles[item.access_role] || item.access_role, render: (item) => roles[item.access_role] },
      { key: 'updated', label: 'Diubah', sort: 'updated', direction: sort === 'OLDEST' ? 'ascending' : sort === 'RECENT' ? 'descending' : undefined,
        exportValue: (item) => changed.format(new Date(item.updated_at)) + ' WIB',
        render: (item) => <FormDate value={item.updated_at} /> },
      { key: 'actions', label: 'Tindakan', render: (item) => <FormActions item={item} onAction={onAction} busy={busy} /> },
    ];
    return (
      <DataTable
        label="Koleksi formulir"
        columns={columns}
        rows={items}
        onSort={onSort}
        selected={selected}
        onSelect={onSelect}
        bulkActions={bulkActions}
        searchable
        searchPlaceholder="Saring cepat di tabel…"
        exportable
        exportFilename="koleksi-formulir"
        columnToggle
        manualPagination
        pageSize={pageSize}
        onPageSizeChange={onPageSizeChange}
        totalRows={totalRows}
        currentPage={currentPage}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={onPrev}
        onNext={onNext}
      />
    );
  }

  return <ul className={view === 'LIST' ? 'collection-items collection-list' : 'collection-items collection-cards'}
    aria-label={view === 'LIST' ? 'Daftar formulir' : 'Kartu formulir'}>
    {items.map((item) => <li className="collection-item-wrap" key={item.id} data-form-id={item.id}>
      <button type="button" className={'collection-item cover-' + (item.kind || 'FORM').toLowerCase()} onClick={() => onOpen(item.id)}>
        {view !== 'LIST' && <span className="collection-cover" aria-hidden="true"><span className="cover-document"><Icon name={item.kind === 'QUIZ' ? 'check' : item.kind === 'ATTENDANCE' ? 'users' : 'file'} size={30} />
          <span className="cover-line" /><span className="cover-line short" /><span className="cover-line" /></span><span className="cover-kind">{purposes[item.kind] ?? purposes.FORM}</span></span>}
        <span className="collection-item-title"><strong>{item.title}</strong>
          {item.code && <small className="form-code" title={item.code}>{item.code}</small>}
          {(item.favorite || item.folder_name) && <small>{[item.favorite ? '★ Favorit' : '', item.folder_name].filter(Boolean).join(' · ')}</small>}
        </span>
        <span className="collection-item-state"><FormStatus item={item} />
          <small>{purposes[item.kind] ?? purposes.FORM} · {roles[item.access_role]}</small></span>
        <small><FormDate value={item.updated_at} /></small>
      </button>
      <FormActions item={item} onAction={onAction} busy={busy} />
    </li>)}
  </ul>;
}

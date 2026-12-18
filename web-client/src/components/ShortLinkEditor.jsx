import React, { useEffect, useId, useRef, useState } from 'react';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';
import { Icon } from './Icon';

const statusNotes = {
  UNPUBLISHED: 'Terbitkan formulir dengan akses Publik untuk menetapkan tautan singkat.',
  RESTRICTED: 'Versi terbit memakai akses terbatas. Tautan singkat tersedia untuk akses Publik.',
  CLOSED: 'Formulir ditutup. Tautan tersimpan akan berfungsi kembali saat formulir publik dibuka.',
  ARCHIVED: 'Formulir diarsipkan. Tautan tersimpan sedang tidak tersedia bagi pengisi.',
};

export function suggestedShortName(title) {
  return title.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48).replace(/-$/g, '');
}

export function ShortLinkEditor({ base, query, title }) {
  const id = useId();
  const preview = useRef(null);
  const action = useRef(null);
  const localEdit = useRef(false);
  const [link, setLink] = useState(null);
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [reloadNeeded, setReloadNeeded] = useState(false);
  const route = '/short-link' + query;

  useEffect(() => {
    const controller = new AbortController();
    setError(''); setBusy(true);
    request(base, route, { signal: controller.signal }).then((state) => {
      if (controller.signal.aborted) return;
      setLink(state);
      if (!localEdit.current) setSlug(state.slug);
      setReloadNeeded(false);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [base, route, refresh]);
  useEffect(() => () => action.current?.abort(), []);

  const valid = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 3 && slug.length <= 48;
  const suggestion = suggestedShortName(title || '');
  const savedURL = link?.slug ? location.origin + '/s/' + link.slug : '';
  function change(value) {
    setSlug(value.toLowerCase()); setNotice(''); localEdit.current = true;
  }
  async function save(disable = false) {
    if (!link || busy || action.current || reloadNeeded || (!disable && (!valid || !link.can_edit))) return;
    const controller = new AbortController(); action.current = controller;
    setBusy(true); setError(''); setNotice('');
    try {
      const state = await request(base, route, { ...jsonBody({ revision: link.revision, ...(!disable && { slug }) }, disable ? 'DELETE' : 'PUT'), signal: controller.signal });
      if (controller.signal.aborted) return;
      localEdit.current = false;
      setLink(state); setSlug(state.slug); setConfirmDisable(false);
      setNotice(disable ? 'Tautan singkat dinonaktifkan.' : 'Tautan singkat tersimpan.');
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure.message);
      // Benturan nama dapat diperbaiki langsung. Untuk status, revisi atau hasil
      // yang belum pasti, baca ulang tanpa menghapus isian pengguna.
      if (failure.code === 'REVISION_CONFLICT' || failure.code === 'LINK_NOT_PUBLIC' || failure.status >= 500 || !failure.status) setReloadNeeded(true);
    } finally {
      if (action.current === controller) action.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(savedURL); setNotice('Tautan singkat disalin.'); }
    catch { preview.current?.focus(); preview.current?.select(); setNotice('Tekan Ctrl+C atau gunakan menu Salin untuk menyalin alamat.'); }
  }
  return <div className="short-link-editor" aria-busy={busy}>
    {!link && busy && <p role="status">Memuat pengaturan tautan…</p>}
    {link && !link.can_edit && <p className="preview-notice">{statusNotes[link.status]}</p>}
    {savedURL && <div className="short-link-saved">
      <label htmlFor={id + '-current'}>Tautan singkat tersimpan</label>
      <input id={id + '-current'} ref={preview} readOnly value={savedURL} onFocus={(event) => event.target.select()} />
      <div className="draft-actions">
        {link.can_edit && <><button type="button" className="secondary" onClick={copy}><Icon name="copy" size={17} />Salin tautan singkat</button>
          <a className="button-link secondary" href={savedURL} target="_blank" rel="noopener noreferrer">Buka tautan</a></>}
        <button type="button" className="quiet-button" disabled={busy || reloadNeeded} onClick={() => setConfirmDisable((previous) => !previous)}>Nonaktifkan tautan</button>
      </div>
    </div>}
    {confirmDisable && <div className="preview-notice"><p>Alamat singkat berhenti berfungsi. Tautan utama formulir tetap mengikuti status publikasi.</p>
      <button type="button" className="secondary" disabled={busy || reloadNeeded} onClick={() => save(true)}>Ya, nonaktifkan</button></div>}
    {link?.can_edit && <form onSubmit={(event) => { event.preventDefault(); save(); }} noValidate>
      <label htmlFor={id + '-slug'}>Nama tautan</label>
      <div className="short-link-input"><span aria-hidden="true">/s/</span><input id={id + '-slug'} type="text" autoCapitalize="none" autoComplete="off" spellCheck="false" maxLength={48}
        value={slug} placeholder="survei-layanan" aria-describedby={id + '-hint'} aria-invalid={slug.length > 0 && !valid}
        disabled={busy} onChange={(event) => change(event.target.value)} /></div>
      <small id={id + '-hint'}>3–48 huruf kecil, angka atau tanda hubung di antara kata. Gunakan nama yang mudah dibaca.</small>
      {valid && slug !== link.slug && <p className="short-link-preview">Pratinjau: <code>{location.origin}/s/{slug}</code></p>}
      {link.slug && slug !== link.slug && <p className="muted">Setelah disimpan, alamat singkat sebelumnya berhenti berfungsi.</p>}
      <div className="draft-actions">
        <button type="submit" disabled={busy || !valid || reloadNeeded || slug === link.slug}><Icon name="save" size={17} />Simpan tautan</button>
        {suggestion.length >= 3 && <button type="button" className="secondary" disabled={busy} onClick={() => change(suggestion)}>Gunakan judul</button>}
      </div>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {(reloadNeeded || !link && error) && <button className="secondary" type="button" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Muat ulang pengaturan</button>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

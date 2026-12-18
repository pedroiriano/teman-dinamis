import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { validMedia } from '../fields/layout';
import { request } from '../api/http';
import { Icon } from './Icon';

export const EditorMediaContext = createContext(null);
const assetIDPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export function useEditorMediaURL(id) {
  const context = useContext(EditorMediaContext);
  const path = context && assetIDPattern.test(id || '') ? context.url(id) : '';
  const auth = context?.ticket;
  const header = context?.ticketHeader;
  const [resolved, setResolved] = useState(null);
  useEffect(() => {
    if (!path || !auth) return;
    const pending = new AbortController();
    let source;
    fetch(path, { credentials: 'omit', cache: 'no-store', headers: { [header]: auth }, signal: pending.signal })
      .then((response) => response.ok && /^image\/(?:png|jpeg)$/.test(response.headers.get('content-type') || '') ? response.blob() : null)
      .then((file) => {
        if (!file || pending.signal.aborted) return;
        source = URL.createObjectURL(file);
        setResolved({ path, auth, source });
      }).catch(() => {});
    return () => {
      pending.abort();
      if (source) URL.revokeObjectURL(source);
    };
  }, [path, auth, header]);
  return auth ? resolved?.path === path && resolved.auth === auth ? resolved.source : '' : path;
}

export function LayoutMedia({ media, video = false }) {
  const asset = useEditorMediaURL(media?.asset_id);
  // Draf lokal juga melewati allowlist sebelum browser menerima src.
  if (!validMedia(media, video)) return null;
  if (video) return <video className="form-media" src={media.url} controls preload="none"
    aria-label={media.alt}>{media.alt}</video>;
  const source = asset || media.url;
  return source ? <img className="form-media" src={source} alt={media.alt} referrerPolicy="no-referrer" loading="lazy" decoding="async" /> : null;
}

export function EditorImageUpload({ label, onUploaded }) {
  const context = useContext(EditorMediaContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const input = useRef(null);
  const pending = useRef(null);
  const callback = useRef(onUploaded);
  callback.current = onUploaded;
  useEffect(() => () => pending.current?.abort(), []);
  if (!context?.upload) return null;

  async function upload(files) {
    if (pending.current || files.length === 0) return;
    const [file] = files;
    if (files.length !== 1 || !file.size || file.size > 2 * 1024 * 1024 ||
        (file.type && !['image/png', 'image/jpeg'].includes(file.type))) {
      setError('Pilih satu gambar PNG atau JPEG hingga 2 MiB.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await request(context.upload, '', { method: 'POST', body: file, signal: controller.signal });
      if (!assetIDPattern.test(result?.asset_id || '')) throw new Error('Gambar belum dapat digunakan.');
      if (!controller.signal.aborted) callback.current(result.asset_id);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.status === 413 ? 'Gambar melampaui batas 2 MiB.' : failure.message);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <div className="attachment-dropzone" data-dragging={dragging}
    onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(!busy); } }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
    onDrop={(event) => { event.preventDefault(); setDragging(false); upload(Array.from(event.dataTransfer.files)); }}>
    <Icon name="image" />
    <button type="button" className="secondary" disabled={busy} onClick={() => input.current.click()}>{label}</button>
    <input ref={input} type="file" hidden tabIndex={-1} accept="image/png,image/jpeg" disabled={busy}
      onChange={(event) => { upload(Array.from(event.target.files)); event.target.value = ''; }} />
    <small>Seret satu gambar PNG atau JPEG · Maks. 2 MiB dan 2.400 × 2.400 piksel</small>
    {busy && <p role="status">Mengunggah dan memindai gambar…</p>}
    {error && <p role="alert" className="error">{error}</p>}
  </div>;
}

export function MediaInputs({ media, onChange, kind = 'Gambar' }) {
  return <div className="layout-media-inputs">
    <label>{kind} · URL Wikimedia<input type="url" maxLength={600} value={media?.url ?? ''}
      onChange={(event) => onChange({ alt: media?.alt || '', url: event.target.value })} /></label>
    <label>{kind} · Teks alternatif<input maxLength={300} value={media?.alt ?? ''}
      onChange={(event) => onChange({ ...media, alt: event.target.value })} /></label>
    {kind === 'Gambar' && <EditorImageUpload label="Unggah gambar" onUploaded={(id) => onChange({ asset_id: id, alt: media?.alt || '' })} />}
    {media?.asset_id && <LayoutMedia media={{ ...media, alt: media.alt || 'Gambar unggahan' }} />}
  </div>;
}

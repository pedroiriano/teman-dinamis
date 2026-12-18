import React, { useEffect, useRef, useState } from 'react';
import { useAttachmentContext } from './AttachmentDropzone';

const maxPreviewBytes = 1048576;
const pngMagic = [137, 80, 78, 71, 13, 10, 26, 10];

async function previewablePNG(file) {
  if (file.size < 24 || file.size > maxPreviewBytes) return false;
  const bytes = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  if (!pngMagic.every((value, index) => bytes[index] === value) ||
    String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return false;
  const info = new DataView(bytes.buffer);
  const width = info.getUint32(16);
  const height = info.getUint32(20);
  return width > 0 && height > 0 && width <= 2048 && height <= 2048;
}

/** Kanvas bersama; hanya jalur peserta dapat mengirim aset menggunakan tiket. */
export function SignaturePreview({ id, label, config, value, onChange, active, describedBy, invalid, respondent, fieldID }) {
  const context = useAttachmentContext();
  const saved = Boolean(value?.asset_id);
  const canvas = useRef(null);
  const picker = useRef(null);
  const stroke = useRef(null);
  const generation = useRef(0);
  const [error, setError] = useState('');
  const [retryPNG, setRetryPNG] = useState(null);
  const [marked, setMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  const editable = active && !saved && !busy && (!respondent || context?.signature);

  async function withTransfer(operation, onFailure) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    context.onBusy(1);
    try { await operation(controller.signal); }
    catch (failure) {
      if (!controller.signal.aborted) {
        const connectionProblem = failure instanceof TypeError || failure.name === 'TimeoutError' || failure.retryable;
        setError(connectionProblem ? 'Unggahan tanda tangan belum terkonfirmasi. Periksa koneksi dan coba lagi.' : failure.message || 'Tanda tangan belum dapat diproses.');
        onFailure?.(connectionProblem);
      }
    }
    finally {
      request.current = null;
      context.onBusy(-1);
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function uploadSignature(makeFile, method, onFailure) {
    return withTransfer(async (signal) => {
      const file = await makeFile();
      if (!file?.size || file.size > maxPreviewBytes) throw new Error('Gunakan PNG hingga 1 MiB.');
      const bitmap = await createImageBitmap(file);
      try {
        if (signal.aborted) return;
        const surface = canvas.current;
        if (surface && method === 'png') {
          const scale = Math.min(surface.width / bitmap.width, surface.height / bitmap.height);
          clearPixels();
          surface.getContext('2d').drawImage(bitmap, (surface.width - bitmap.width * scale) / 2,
            (surface.height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
        }
      } finally { bitmap.close(); }
      const body = new FormData();
      body.append('file', file, 'tanda-tangan.png');
      const response = await fetch(context.base + '/' + fieldID, {
        method: 'POST', body, signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]), credentials: 'omit',
        headers: { 'X-Intake-Ticket': context.ticket, 'X-Signature-Method': method },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.id) throw Object.assign(new Error(result?.message || 'Tanda tangan belum dapat diunggah.'),
        { retryable: response.status === 429 || response.status >= 500 });
      onChange({ asset_id: result.id });
    }, onFailure);
  }
  const methods = config.signature_methods || ['draw', 'png'];
  const allowDraw = methods.includes('draw');

  function clearPixels() {
    const surface = canvas.current;
    surface?.getContext('2d').clearRect(0, 0, surface.width, surface.height);
  }

  useEffect(() => {
    if (!active || (!respondent && !value?.preview)) {
      generation.current++;
      stroke.current = null;
      clearPixels();
      setError('');
      setRetryPNG(null);
    }
  }, [active, respondent, value?.preview]);
  useEffect(() => () => { generation.current++; request.current?.abort(); }, []);

  function coordinate(event) {
    const surface = canvas.current;
    const rect = surface.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * surface.width / rect.width,
      y: (event.clientY - rect.top) * surface.height / rect.height };
  }

  function pointerDown(event) {
    if (!editable || !allowDraw || stroke.current || event.button !== 0) return;
    generation.current++;
    setError('');
    canvas.current.setPointerCapture(event.pointerId);
    stroke.current = { id: event.pointerId, ...coordinate(event), marked: false };
  }

  function pointerMove(event) {
    const previous = stroke.current;
    if (!editable || !previous || previous.id !== event.pointerId) return;
    const next = coordinate(event);
    if (Math.hypot(next.x - previous.x, next.y - previous.y) < 1) return;
    const context = canvas.current.getContext('2d');
    context.strokeStyle = '#2d3142';
    context.lineCap = 'round';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(next.x, next.y);
    context.stroke();
    stroke.current = { id: event.pointerId, ...next, marked: true };
  }

  function pointerEnd(event) {
    if (stroke.current?.id !== event.pointerId) return;
    if (stroke.current.marked) {
      setMarked(true);
      if (!respondent) onChange({ preview: true });
    }
    stroke.current = null;
  }

  async function pickPNG(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || !editable) return;
    if (respondent) {
      await uploadPNG(file);
      return;
    }
    const task = ++generation.current;
    setError('');
    let bitmap;
    try {
      if (!await previewablePNG(file)) throw new Error('Gunakan PNG hingga 1 MiB dan 2.048 × 2.048 piksel.');
      if (task !== generation.current) return;
      bitmap = await createImageBitmap(file);
      if (task !== generation.current || !canvas.current) return;
      const surface = canvas.current;
      const scale = Math.min(surface.width / bitmap.width, surface.height / bitmap.height);
      // Cek hasil decode di canvas sementara. PNG kosong atau rusak
      // tidak mengganti tanda tangan yang sedang dipratinjau.
      const scratch = document.createElement('canvas');
      scratch.width = surface.width;
      scratch.height = surface.height;
      const drawing = scratch.getContext('2d', { willReadFrequently: true });
      drawing.drawImage(bitmap, (surface.width - bitmap.width * scale) / 2,
        (surface.height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
      const pixels = drawing.getImageData(0, 0, scratch.width, scratch.height).data;
      if (!pixels.some((alpha, index) => index % 4 === 3 && alpha > 16 &&
        Math.min(pixels[index - 1], pixels[index - 2], pixels[index - 3]) < 245)) {
        throw new Error('PNG belum berisi tanda tangan yang terlihat.');
      }
      clearPixels();
      surface.getContext('2d').drawImage(scratch, 0, 0);
      onChange({ preview: true });
    } catch (failure) {
      if (task === generation.current) setError(failure instanceof Error ? failure.message : 'PNG tidak dapat dibuka.');
    } finally {
      bitmap?.close();
    }
  }

  function uploadPNG(file) {
    setRetryPNG(null);
    return uploadSignature(async () => {
      if (!await previewablePNG(file)) throw new Error('Gunakan PNG hingga 1 MiB dan 2.048 × 2.048 piksel.');
      return file;
    }, 'png', (retryable) => {
      // Keep only the selected file in this component until retry or unmount.
      if (retryable) setRetryPNG(file);
    });
  }

  function reset() {
    generation.current++;
    stroke.current = null;
    clearPixels();
    setMarked(false);
    setError('');
    if (picker.current) picker.current.value = '';
    onChange(undefined);
  }

  function remove() {
    if (!saved) return reset();
    return withTransfer(async (signal) => {
      const response = await fetch(context.base + '/' + value.asset_id, { method: 'DELETE', signal,
        credentials: 'omit', headers: { 'X-Intake-Ticket': context.ticket } });
      if (!response.ok) throw new Error('Tanda tangan belum dapat dilepas. Coba lagi.');
      reset();
    });
  }

  return <fieldset className="signature-preview" aria-describedby={describedBy} aria-invalid={invalid}>
    <legend>{label}</legend>
    {(!respondent || context?.signature) && <canvas ref={canvas} width={640} height={200} className={allowDraw && editable ? 'signature-surface drawable' : 'signature-surface'}
      role="img" aria-label="Bidang tanda tangan" onPointerDown={pointerDown} onPointerMove={pointerMove}
      onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd} />}
    {methods.includes('png') && (!respondent || (!saved && context?.signature)) && <div>
      <label htmlFor={id}>Pilih PNG tanda tangan</label>
      <input ref={picker} id={id} type="file" disabled={!editable} accept="image/png,.png" onChange={pickPNG} />
    </div>}
    {respondent && allowDraw && !saved && context?.signature && <button type="button" className="secondary"
      disabled={!editable || !marked} onClick={() => uploadSignature(() => new Promise((resolve) => canvas.current.toBlob(resolve, 'image/png')), 'draw')}>
      Gunakan tanda tangan
    </button>}
    {(!respondent || saved || marked) && <button type="button" className="secondary" disabled={!active || busy} onClick={remove}>
      {respondent ? 'Hapus tanda tangan' : 'Hapus tanda tangan pratinjau'}
    </button>}
    {respondent && !context?.signature && <p>Tanda tangan belum tersedia. Coba kembali nanti.</p>}
    {busy && <p role="status">Memproses tanda tangan…</p>}
    {respondent && !saved && marked && <p>Pilih Gunakan tanda tangan untuk menyertakan gambar ini dalam jawaban.</p>}
    {saved && <p role="status">Tanda tangan siap dikirim bersama jawaban.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {retryPNG && editable && <button type="button" className="secondary" onClick={() => uploadPNG(retryPNG)}>
      Coba unggah lagi
    </button>}
    {value?.preview && <p role="status">Tanda tangan tampil pada pratinjau.</p>}
  </fieldset>;
}

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

export const AttachmentContext = createContext(null);
export const useAttachmentContext = () => useContext(AttachmentContext);
const units = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
function formatSize(bytes) {
  if (bytes < 1024) return units.format(bytes) + ' byte';
  if (bytes < 1048576) return units.format(bytes / 1024) + ' KB';
  return units.format(bytes / 1048576) + ' MB';
}
const formats = {
  'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPEG',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
};

function upload(url, ticket, file, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cancel = () => xhr.abort();
    const done = () => signal.removeEventListener('abort', cancel);
    xhr.open('POST', url);
    xhr.timeout = 90000;
    xhr.setRequestHeader('X-Intake-Ticket', ticket);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.min(100, Math.round(event.loaded / event.total * 100))); };
    xhr.onload = () => { done(); if (xhr.status === 201 && xhr.response?.id) resolve(xhr.response);
      else reject(new Error(xhr.response?.message || 'Berkas belum dapat diunggah.')); };
    xhr.onerror = xhr.ontimeout = () => { done(); reject(new Error('Koneksi unggah terputus. Coba lagi.')); };
    xhr.onabort = () => { done(); reject(new DOMException('Unggah dibatalkan', 'AbortError')); };
    signal.addEventListener('abort', cancel, { once: true });
    const body = new FormData(); body.append('file', file);
    xhr.send(body);
  });
}

export function AttachmentDropzone({ field, id, label, value, onChange, describedBy, invalid, respondent, active }) {
  const context = useAttachmentContext();
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState(null);
  const [problem, setProblem] = useState('');
  const input = useRef(null);
  const task = useRef(null);
  const depth = useRef(0);
  const files = Array.isArray(value) ? value : [];
  const config = field.config || {};
  const max = Math.min(config.max_bytes || 5242880, context?.maxBytes || Number.MAX_SAFE_INTEGER);
  const maxFiles = config.max_files || 1;
  const types = config.mime_types || [];
  const available = active && (!respondent || context?.enabled);
  useEffect(() => () => task.current?.abort(), []);
  async function receive(incoming) {
    if (!available || task.current || !incoming.length) return;
    if (files.length + incoming.length > maxFiles) { setProblem('Maksimum ' + maxFiles + ' berkas untuk isian ini.'); return; }
    for (const file of incoming) {
      if (file.size < 1 || file.size > max) { setProblem(file.name + ' harus berukuran di atas 0 KB dan maksimal ' + formatSize(max) + '.'); return; }
      if (file.type && file.type !== 'application/octet-stream' && !types.includes(file.type)) { setProblem('Jenis ' + file.name + ' tidak diizinkan.'); return; }
    }
    const controller = new AbortController();
    task.current = controller;
    setProblem('');
    if (respondent) context.onBusy(1);
    const updated = [...files];
    try {
      for (const file of incoming) {
        setProgress({ name: file.name, percent: 0 });
        const saved = respondent
          ? await upload(context.base + '/' + field.id, context.ticket, file, (percent) => setProgress({ name: file.name, percent }), controller.signal)
          : { id: crypto.randomUUID(), name: file.name, size: file.size, mime: file.type };
        updated.push(saved); onChange([...updated]);
      }
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error.message);
    } finally {
      task.current = null; if (respondent) context.onBusy(-1);
      if (!controller.signal.aborted) setProgress(null);
    }
  }
  async function remove(file) {
    if (task.current) return;
    setProblem('');
    if (respondent) {
      const controller = new AbortController(); task.current = controller; context.onBusy(1);
      try {
        const reply = await fetch(context.base + '/' + file.id, { method: 'DELETE', credentials: 'omit', signal: controller.signal,
          headers: { 'X-Intake-Ticket': context.ticket } });
        if (!reply.ok) throw new Error('Berkas belum dapat dilepas dari sesi ini.');
      } catch (error) { if (!controller.signal.aborted) setProblem(error.message); return; }
      finally { context.onBusy(-1); task.current = null; }
    }
    onChange(files.filter((item) => item.id !== file.id));
  }
  const disabled = !available || !!progress || files.length >= maxFiles;
  return <div className="attachment-control" aria-label={label}>
    <div className="attachment-dropzone" data-dragging={drag} aria-describedby={describedBy}
      onDragEnter={(event) => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); depth.current++; if (!disabled) setDrag(true); }}
      onDragOver={(event) => { if (!event.dataTransfer.types.includes('Files')) return; event.preventDefault(); event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'; }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false); }}
      onDrop={(event) => { event.preventDefault(); depth.current = 0; setDrag(false); if (!disabled) receive(Array.from(event.dataTransfer.files)); }}>
      <Icon name="import" size={29} /><strong>Seret dan lepas berkas di sini</strong>
      <button id={id} type="button" className="secondary" disabled={disabled} aria-invalid={invalid} onClick={() => input.current.click()}>Pilih berkas</button>
      <input ref={input} type="file" hidden tabIndex={-1} accept={types.join(',')} multiple={maxFiles > 1} disabled={disabled}
        onChange={(event) => { const picked = Array.from(event.target.files || []); event.target.value = ''; receive(picked); }} />
      <small>{types.map((type) => formats[type] || type).join(', ')} · Maksimum {maxFiles} berkas · {formatSize(max)} per berkas</small>
      {!respondent && <small>Pratinjau. Berkas hanya digunakan pada tab ini.</small>}
      {respondent && !context?.enabled && <p>Unggah belum tersedia. {field.required ? 'Formulir memerlukan lampiran.' : 'Isian opsional ini dapat dilewati.'}</p>}
    </div>
    {progress && <div role="status"><p>{progress.percent === 100 ? 'Memindai ' : 'Mengunggah '}{progress.name}</p>
      <progress aria-label={'Progres ' + progress.name} max="100" value={progress.percent === 100 ? undefined : progress.percent} /></div>}
    {problem && <p className="error" role="alert">{problem}</p>}
    {files.length > 0 && <ul className="attachment-list">{files.map((file) => <li key={file.id}><span>{file.name}<small>{formatSize(file.size)} · {respondent ? 'Lolos pemindaian' : 'Pratinjau'}</small></span>
      <button type="button" className="secondary" aria-label={'Lepas ' + file.name} disabled={!!progress} onClick={() => remove(file)}>Lepas</button></li>)}</ul>}
  </div>;
}

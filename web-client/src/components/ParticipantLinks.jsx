import { Select2 } from './Select2';
import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { FieldRenderer } from './FieldRenderer';
import { ParticipantQR } from './ParticipantQR';
import { ConfirmDialog } from './ConfirmDialog';

const choiceTypes = new Set(['radio_group', 'checkbox_group', 'select_combo']);
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function ParticipantLinks({ base, query, publicURL, version }) {
  const tokenMode = version.snapshot.settings.access_mode === 'TOKEN';
  const fields = version.snapshot.fields.filter((field) => choiceTypes.has(field.type) && !field.config?.option_source && !field.config?.mask);
  const [kind, setKind] = useState(tokenMode ? 'TOKEN' : 'PREFILL');
  const [selected, setSelected] = useState('');
  const [value, setValue] = useState(undefined);
  const [items, setItems] = useState([]);
  const [before, setBefore] = useState('');
  const [next, setNext] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [url, setURL] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState(null);
  const field = fields.find((item) => item.id === selected);
  useEffect(() => {
    const pending = new AbortController();
    request(base, '/responses/participant-links' + query, { ...json({ before }), signal: pending.signal })
      .then((data) => { if (!pending.signal.aborted) { setItems(data.items); setNext(data.next); } })
      .catch((failure) => { if (!pending.signal.aborted) setError(failure.message); });
    return () => pending.abort();
  }, [base, query, before, refresh]);

  async function create(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(''); setNotice(''); setURL('');
    try {
      const created = await request(base, '/responses/create-participant-link' + query, json({
        kind, version: version.version, label: form.get('label'), hours: Number(form.get('hours')),
        ...(kind === 'PREFILL' && { defaults: { [selected]: value } }),
      }));
      const fragment = new URLSearchParams(kind === 'TOKEN' ? { token: created.token } : { prefill: created.link.id });
      if (kind === 'TOKEN' && form.get('prefill')) fragment.set('prefill', form.get('prefill'));
      setURL(publicURL + '#' + fragment);
      setBefore(''); setRefresh((old) => old + 1);
      setNotice(kind === 'TOKEN' ? 'Undangan dibuat. Salin tautannya sekarang.' : 'Tautan isian awal dibuat.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function confirmRevokeItem() {
    const item = confirmRevoke;
    if (!item) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request(base, '/responses/revoke-participant-link' + query, json({ id: item.id }));
      setURL(''); setConfirmRevoke(null); setRefresh((old) => old + 1); setNotice('Tautan dicabut.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <section aria-label="Tautan peserta">
    {tokenMode && <p>Setiap undangan menerima satu respons pada versi ini. Bagikan tautannya kepada satu peserta.</p>}
    <form onSubmit={create}>
      {tokenMode && <label>Jenis tautan<Select2 value={kind} onChange={(event) => { setKind(event.target.value); setURL(''); }}>
        <option value="TOKEN">Undangan satu respons</option>
        <option value="PREFILL">Isian awal untuk digabung dengan undangan</option>
      </Select2></label>}
      <label>Label internal<input name="label" required maxLength={100} /></label>
      <label>Masa berlaku (jam)<input name="hours" required type="number" min="1" max="720" defaultValue="168" /></label>
      {kind === 'TOKEN' && items.some((item) => item.kind === 'PREFILL' && item.version === version.version && !item.revoked && Date.parse(item.expires_at) > Date.now()) &&
        <label>Isian awal (opsional)<Select2 name="prefill"><option value="">Kosong</option>
          {items.filter((item) => item.kind === 'PREFILL' && item.version === version.version && !item.revoked && Date.parse(item.expires_at) > Date.now())
            .map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</Select2></label>}
      {kind === 'PREFILL' && <>
        <label>Pertanyaan untuk isian awal<Select2 value={selected} onChange={(event) => { setSelected(event.target.value); setValue(undefined); }}>
          <option value="">Pilih pertanyaan</option>
          {fields.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </Select2></label>
        {field && <FieldRenderer field={{ ...field, required: false, config: { ...field.config, allow_other: false } }}
          value={value} onChange={setValue} idPrefix="participant-prefill" />}
        {fields.length === 0 && <p>Tambahkan pertanyaan pilihan untuk membuat isian awal.</p>}
      </>}
      <button type="submit" disabled={busy || kind === 'PREFILL' && (!selected || value === undefined || Array.isArray(value) && !value.length)}>
        {kind === 'TOKEN' ? 'Buat undangan' : 'Buat tautan isian awal'}</button>
    </form>
    {url && <><label>Tautan baru<input readOnly value={url} onFocus={(event) => event.target.select()} /></label>
      {(kind === 'TOKEN' || !tokenMode) && <ParticipantQR key={url} url={url} />}</>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {items.length > 0 && <ul>{items.map((item) => {
      const expired = Date.parse(item.expires_at) <= Date.now();
      const state = item.revoked ? 'Dicabut' : expired ? 'Kedaluwarsa' : item.used ? 'Sudah dipakai' : 'Aktif';
      return <li key={item.id}><strong>{item.label}</strong> · Versi {item.version} · {state}
        {item.kind === 'PREFILL' && !item.revoked && !expired && <label>Isian awal<input readOnly value={publicURL + '#prefill=' + item.id}
          onFocus={(event) => event.target.select()} /></label>}
        {!item.revoked && !expired && <button type="button" className="secondary" disabled={busy}
          onClick={() => setConfirmRevoke(item)} aria-label={'Cabut ' + item.label}>Cabut</button>}
      </li>;
    })}</ul>}
    <div className="draft-actions">
      {before && <button type="button" className="secondary" onClick={() => setBefore('')}>Tautan terbaru</button>}
      {next && <button type="button" className="secondary" onClick={() => setBefore(next)}>Tautan lebih lama</button>}
    </div>
    {confirmRevoke && (
      <ConfirmDialog
        title="Cabut tautan peserta?"
        message={'Cabut akses melalui tautan “' + confirmRevoke.label + '”?'}
        detail="Peserta yang memegang tautan ini tidak dapat lagi membuka atau mengirim jawaban baru."
        confirmLabel="Cabut tautan"
        danger
        busy={busy}
        onCancel={() => setConfirmRevoke(null)}
        onConfirm={confirmRevokeItem}
      />
    )}
  </section>;
}

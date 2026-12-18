import { Select2 } from './Select2';
import React, { useEffect, useId, useState } from 'react';
import { request } from '../api/http';

const labels = {
  'response.accepted.v1': 'Respons diterima',
  'response.edited.v1': 'Respons disunting peserta',
  'grade.updated.v1': 'Penilaian diperbarui',
  'grade.released.v1': 'Nilai dilepas',
  'asset.downloaded.v1': 'Aset privat diunduh',
};
const formatTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export function NotificationActivity({ base, query }) {
  const targetLabel = useId();
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(false);
  const [items, setItems] = useState([]);
  const [settings, setSettings] = useState(null);
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const webhook = '/notifications/webhook' + query;

  useEffect(() => {
    if (!open) return;
    const stream = new EventSource(base + '/notifications/stream' + query);
    stream.onopen = () => setOnline(true);
    stream.onerror = () => {
      setOnline(false);
      if (stream.readyState === EventSource.CLOSED) {
        setItems([]);
        setSettings(null);
      }
    };
    stream.addEventListener('activity', (message) => {
      const event = JSON.parse(message.data);
      setItems((current) => [event, ...current.filter((entry) => entry.id !== event.id)].slice(0, 30));
    });
    return () => { stream.close(); setOnline(false); };
  }, [base, query, open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    request(base, webhook, { signal: controller.signal }).then((state) => {
      if (!controller.signal.aborted) {
        setSettings(state);
        setTarget(state.target);
        setError('');
      }
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [base, webhook, open, refresh]);

  async function save(event) {
    event.preventDefault();
    if (!settings || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const state = await request(base, webhook, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, revision: settings.revision }) });
      setSettings(state);
      setNotice(state.target ? 'Webhook diaktifkan untuk aktivitas baru.' : 'Webhook dinonaktifkan.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <details className="editor-setting" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Aktivitas dan webhook</summary>
    {open && <>
      <p>{online ? 'Aktivitas terhubung' : 'Menunggu sambungan aktivitas'}</p>
      {items.length === 0 ? <p>Belum ada aktivitas untuk formulir ini.</p> :
        <ul className="activity-list" aria-label="Aktivitas terbaru">{items.map((item) => <li key={item.id}>
          <strong>{labels[item.type]}</strong><span>Versi {item.version} · {formatTime.format(new Date(item.occurred_at))} WIB</span>
        </li>)}</ul>}
      <form onSubmit={save}>
        <label htmlFor={targetLabel}>Tujuan webhook</label>
        <Select2 id={targetLabel} value={target} disabled={!settings || busy} onChange={(event) => setTarget(event.target.value)}>
          <option value="">Nonaktif</option>
          {settings?.target && !settings.targets.includes(settings.target) && <option value={settings.target} disabled>{settings.target} (sudah dihapus oleh operator)</option>}
          {settings?.targets.map((id) => <option key={id} value={id}>{id}</option>)}
        </Select2>
        {settings?.targets.length === 0 && <p>Tujuan webhook ditetapkan operator. Saat ini belum ada tujuan tersedia.</p>}
        {settings?.target && !settings.target_available && <p>Tujuan sebelumnya berubah atau ditarik. Nonaktifkan atau simpan pilihan tujuan untuk mengizinkan kembali.</p>}
        {settings && <p>Menunggu {settings.delivery.PENDING || 0} · Terkirim {settings.delivery.DELIVERED || 0} · Gagal {settings.delivery.FAILED || 0} · Dibatalkan {settings.delivery.CANCELLED || 0}</p>}
        <div className="draft-actions">
          <button type="submit" disabled={!settings || busy || target === settings.target &&
            (settings.target_available || !settings.targets.includes(target))}>Simpan webhook</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Muat status webhook</button>
        </div>
      </form>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </>}
  </details>;
}

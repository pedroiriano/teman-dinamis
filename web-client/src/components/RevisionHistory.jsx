import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { FormPreview } from './FormPreview';
import { ConfirmDialog } from './ConfirmDialog';

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export function RevisionHistory({ base, query, current, showRestore, canRestore, restoring, restoreError, onRestore }) {
  const [page, setPage] = useState(null);
  const [before, setBefore] = useState(0);
  const [selection, setSelection] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [confirmRev, setConfirmRev] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    setPage(null);
    request(base, '/revisions' + query + (before ? '&before=' + before : ''), { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setPage(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [base, query, current, before, retry]);

  async function choose(revision) {
    setBusy(true);
    setError('');
    try { setSelection(await request(base, '/revisions/' + revision + query)); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  return <>
    {(error || restoreError) && <p role="alert" className="error">{error || restoreError}</p>}
    {!page && !error && <p role="status">Memuat riwayat…</p>}
    {!page && error && <button className="secondary" type="button" onClick={() => {
      setError(''); setRetry((value) => value + 1);
    }}>Coba lagi</button>}
    {page?.items.length === 0 && <p>Belum ada snapshot revisi.</p>}
    <ul className="draft-list revision-list">{page?.items.map((item) => (
      <li key={item.revision}><button type="button" className="secondary" disabled={busy || restoring}
        onClick={() => choose(item.revision)}>
        Revisi {item.revision} · {item.title}
        <small>{date.format(new Date(item.saved_at))} WIB
          {item.restored_from ? ' · Dipulihkan dari revisi ' + item.restored_from : ''}
          {item.revision === current ? ' · Draf terkini' : ''}</small>
      </button></li>
    ))}</ul>
    <div className="draft-actions">
      {before > 0 && <button className="secondary" type="button" onClick={() => setBefore(0)}>Revisi terbaru</button>}
      {page?.next_cursor > 0 && <button className="secondary" type="button" onClick={() => setBefore(page.next_cursor)}>Revisi lebih lama</button>}
    </div>
    {selection && <section aria-label="Detail revisi">
      <h3>Pratinjau revisi {selection.revision}</h3>
      {showRestore && selection.revision !== current && <>
        {!canRestore && !restoring && <p>Selesaikan penyimpanan atau konflik draf sebelum memulihkan revisi.</p>}
        <button type="button" disabled={!canRestore || busy || restoring} onClick={() => setConfirmRev(selection.revision)}>Pulihkan revisi</button>
      </>}
      <FormPreview key={selection.revision} draft={selection} idPrefix={'history-' + selection.revision} label="Formulir dari riwayat" />
    </section>}
    {confirmRev !== null && (
      <ConfirmDialog
        title="Pulihkan revisi draf?"
        message={'Pulihkan revisi ' + confirmRev + ' sebagai revisi draf baru?'}
        detail="Riwayat revisi sebelumnya tetap tersimpan dan dapat dibuka kembali kapan saja."
        confirmLabel="Pulihkan revisi"
        busy={restoring}
        onCancel={() => setConfirmRev(null)}
        onConfirm={() => { const rev = confirmRev; setConfirmRev(null); onRestore(rev); }}
      />
    )}
  </>;
}

import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { EditorMediaContext } from '../components/LayoutMedia';
import { FormPreview } from '../components/FormPreview';
import { Icon } from '../components/Icon';
import { themeAttributes } from '../fields/theme';

// Halaman ini dipasang hanya sesudah sesi IAM tersedia. GET draf tetap
// memeriksa entitas/unit/objek di server; tidak ada kunci kuis pada renderer.
export function PrivatePreviewPage() {
  const params = new URLSearchParams(location.hash.slice(1));
  const entity = params.get('entity') || '', unit = params.get('unit') || '', id = params.get('draft') || '';
  const [draft, setDraft] = useState(null), [error, setError] = useState('');
  const [viewport, setViewport] = useState('desktop'), [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setError('');
    request('/api/forms/entities/' + entity + '/drafts/' + id, '?' + new URLSearchParams({ unit }), { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setDraft(value); })
      .catch((failure) => { if (!controller.signal.aborted) { setDraft(null); setError(failure.message); } });
    return () => controller.abort();
  }, [entity, unit, id, refresh]);
  const back = '/#' + new URLSearchParams({ entity, unit, draft: id, page: 'collection', tab: 'questions' });
  return <main className="private-preview-page">
    <header className="private-preview-tools"><div><p className="eyebrow">PRATINJAU PRIBADI</p><h1>Rasakan alur pengisi formulir</h1>
      <p>Revisi tersimpan {draft?.revision ?? '…'} · Isian percobaan tidak dikirim.</p></div>
      <div className="draft-actions"><div role="group" aria-label="Ukuran pratinjau">
        <button type="button" className="secondary" aria-pressed={viewport === 'desktop'} onClick={() => setViewport('desktop')}>Desktop</button>
        <button type="button" className="secondary" aria-pressed={viewport === 'phone'} onClick={() => setViewport('phone')}>Ponsel</button></div>
        <button type="button" className="secondary" onClick={() => setRefresh((value) => value + 1)}>Muat revisi terbaru</button>
        <a className="button-link" href={back}><Icon name="back" />Kembali ke penyusun</a>
      </div>
    </header>
    {error && <p role="alert" className="error">{error}</p>}
    {!draft && !error && <p role="status">Memuat draf berizin…</p>}
    {draft && <div className={'private-preview-frame viewport-' + viewport} {...themeAttributes(draft.metadata?.theme)}>
      <EditorMediaContext.Provider value={{ url: (asset) => '/api/forms/entities/' + entity + '/drafts/' + id + '/media/' + asset + '?' + new URLSearchParams({ unit }) }}>
        <FormPreview key={refresh} draft={draft} label="Pratinjau versi tersimpan" />
      </EditorMediaContext.Provider>
    </div>}
  </main>;
}

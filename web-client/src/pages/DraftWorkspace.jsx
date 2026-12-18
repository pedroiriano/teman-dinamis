import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { request } from '../api/http';
import { ErrorBoundary, RouteFallback } from '../components/ErrorBoundary';
import { AccountDashboard } from './AccountDashboard';
import { writeWorkspaceHash } from '../navigation';

const TemplateGallery = lazy(() => import('../components/TemplateGallery').then((m) => ({ default: m.TemplateGallery })));
const DraftEditor = lazy(() => import('./DraftEditor').then((m) => ({ default: m.DraftEditor })));

export function DraftWorkspace({ entity, unit, onDirty, canManageUnit, canViewAnalytics, scopeName, units, page = 'home', template = '', onOpenNav, onOversight, oversightUnit, oversightScopeName }) {
  const [draft, setDraft] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState(() => new URLSearchParams(location.hash.slice(1)).get('draft') || '');
  const heading = useRef(null);
  const returned = useRef(false);
  const base = '/api/forms/entities/' + entity + '/drafts';
  const scopeQuery = '?' + new URLSearchParams({ unit });

  useEffect(() => {
    const active = new URLSearchParams(location.hash.slice(1));
    const prevDraft = active.get('draft') || '';
    const hash = new URLSearchParams(location.hash.slice(1)); hash.set('entity', entity); hash.set('unit', unit);
    if (selection) {
      hash.set('draft', selection);
      if (prevDraft === selection && active.has('tab')) hash.set('tab', active.get('tab'));
    }
    if (!selection) { hash.delete('draft'); hash.delete('tab'); }
    // Dorong riwayat browser hanya saat membuka/menutup draf agar Back kembali ke daftar.
    writeWorkspaceHash(hash, { push: prevDraft !== selection });
  }, [entity, unit, selection]);

  useEffect(() => {
    const update = () => { const params = new URLSearchParams(location.hash.slice(1)); if (params.get('entity') === entity && (params.get('unit') || '') === unit) setSelection(params.get('draft') || ''); };
    addEventListener('td:location', update); addEventListener('hashchange', update); addEventListener('popstate', update);
    return () => { removeEventListener('td:location', update); removeEventListener('hashchange', update); removeEventListener('popstate', update); };
  }, [entity, unit]);

  useEffect(() => {
    if (!selection || draft?.id === selection) return;
    const controller = new AbortController();
    request(base, '/' + encodeURIComponent(selection) + scopeQuery, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDraft(data); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [base, scopeQuery, selection, draft?.id]);

  useEffect(() => {
    if ((selection && draft?.id === selection) || returned.current) {
      heading.current?.focus();
      returned.current = false;
    }
  }, [selection, draft?.id]);

  async function create() {
    setCreating(true);
    setError('');
    try {
      const saved = await request(base, scopeQuery, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Formulir tanpa judul', field: { type: 'text_short', label: 'Pertanyaan tanpa judul' } }),
      });
      setDraft(saved);
      setSelection(saved.id);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setCreating(false);
    }
  }

  function back() {
    returned.current = true;
    setDraft(null);
    setSelection('');
    setError('');
    onDirty(false);
  }

  if (!selection) {
    if (page === 'templates') return <section className="template-page"><h1>Galeri template</h1><p className="page-intro">Pilih struktur yang sesuai, coba pratinjau, lalu sesuaikan salinan milik Anda.</p>
      <ErrorBoundary scope="galeri template" resetKey={entity + ':' + unit + ':' + template}>
        <Suspense fallback={<RouteFallback label="Memuat galeri template…" />}>
          <TemplateGallery selectedTemplate={template} base={'/api/forms/entities/' + entity + '/templates'} scope={scopeQuery} onCreated={(value) => { setDraft(value); setSelection(value.id); }} />
        </Suspense>
      </ErrorBoundary></section>;
    return <AccountDashboard mode={page} entity={entity} unit={unit} headingRef={heading} creating={creating} createError={error}
      canViewAnalytics={canViewAnalytics} scopeName={scopeName} units={units} oversightUnit={oversightUnit} oversightScopeName={oversightScopeName}
      canManageUnit={canManageUnit} onCreate={create} onOversight={onOversight} onOpen={(id) => { setError(''); setSelection(id); }}
      onCreated={(value) => { setError(''); setDraft(value); setSelection(value.id); }} />;
  }
  return <section className="workspace editor-workspace" aria-label="Draf formulir">
    {draft?.id === selection ? (
      <ErrorBoundary scope="editor formulir" resetKey={draft.id} onBackHome={back}>
        <Suspense fallback={<RouteFallback label="Memuat penyusun formulir…" />}>
          <DraftEditor key={draft.id}
            draft={draft} entity={entity} unit={unit} onSaved={(value) => {
              setDraft(value);
              setSelection(value.id);
              onDirty(false);
            }}
            headingRef={heading} onDirty={onDirty} onBack={back} onOpenNav={onOpenNav} />
        </Suspense>
      </ErrorBoundary>
    ) : (
      <>
        {error ? <p role="alert" className="error">{error}</p> : <p role="status">Memuat formulir…</p>}
        <button className="secondary" onClick={back}>Kembali ke koleksi</button>
      </>
    )}
  </section>;
}

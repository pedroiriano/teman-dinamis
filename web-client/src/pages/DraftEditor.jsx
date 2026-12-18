import { DisclosureMenu } from '../components/DisclosureMenu';
import { ToolbarHint } from '../components/ToolbarHint';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { request } from '../api/http';
import { newField } from '../fields/registry';
import { defaultTheme, themeAttributes } from '../fields/theme';
import { FieldEditor } from '../components/FieldEditor';
import { FieldTypePicker, QUICK_ADD_TYPES, getFieldTypeMeta } from '../components/FieldTypePicker';
import { FormPreview } from '../components/FormPreview';
import { PublicationPanel, QuickPublishDialog } from '../components/PublicationPanel';
import { AccessPanel } from '../components/AccessPanel';
import { ConfirmDialog, showToast } from '../components/ConfirmDialog';
import { EditorLocation, useEditorOrganization } from '../components/EditorOrganization';
import { EditorPanel, EditorTabs, initialEditorTab } from '../components/EditorTabs';
import { RevisionHistory } from '../components/RevisionHistory';
import { WorkspaceDialog } from '../components/WorkspaceDialog';
import { EditorMediaContext } from '../components/LayoutMedia';
import { LayoutEditor, LayoutToolbar } from '../components/LayoutEditor';
import { ImportQuestions } from '../components/ImportQuestions';
import { purposeNotes } from '../forms-catalog';
import { useDraftSession } from './useDraftSession';
import { useLayoutEditor } from './useLayoutEditor';
import { QuizPanel } from '../components/QuizPanel';
import { Icon } from '../components/Icon';
import { Select2 } from '../components/Select2';
import { BuilderGuide, BuilderHelp } from '../components/BuilderGuide';
import { ThemeEditor } from '../components/ThemeEditor';
import { ThemeHeader } from '../components/ThemeHeader';
import { ResponsesPanel } from '../components/ResponsesPanel';
import { SharePanel } from '../components/SharePanel';
import { IntegrationsPanel } from '../components/IntegrationsPanel';
import { writeWorkspaceHash } from '../navigation';
import { modeOf } from '../fields/quiz';
import {
  evaluateFormPDP,
  PDP_CLASS_LABELS,
  PDP_CLASS_NONE,
  PDP_CLASS_SPECIFIC,
  PDP_DECLARATION_FIELD_LABELS,
  PDP_LEGAL_BASES,
} from '../fields/pdp';


export function DraftEditor({ draft, entity, unit, headingRef, onSaved, onBack, onDirty, onOpenNav }) {
  const [tab, setTab] = useState(initialEditorTab);
  const [settingsSection, setSettingsSection] = useState('theme');
  const [activeField, setActiveField] = useState(draft.fields?.[0]?.id || draft.field?.id || '');
  const [shareOpen, setShareOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [workflowSummary, setWorkflowSummary] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [responseDirty, setResponseDirty] = useState(false);
  const draggingField = useRef('');
  const editorRoot = useRef(null), editorNav = useRef(null);
  const [guideOpen, setGuideOpen] = useState(() => {
    try { return localStorage.getItem('td-builder-guide-dismissed') !== '1'; } catch { return true; }
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [duplicating, setDuplicating] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [preview, setPreview] = useState({ open: false, cachedDraft: null });
  const [type, setType] = useState('text_short');
  const [focusTarget, setFocusTarget] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [publicationDirty, setPublicationDirty] = useState(false);
  const [quizDirty, setQuizDirty] = useState(false);
  const [archived, setArchived] = useState(false);
  const [quizSummary, setQuizSummary] = useState(null);
  const more = useRef(null);
  const base = '/api/forms/entities/' + entity + '/drafts/' + draft.id;
  const query = '?' + new URLSearchParams({ unit });
  const session = useDraftSession({ draft, base, query, blocked: publicationDirty || quizDirty || archived || duplicating });
  const { document: values, saved, dirty: draftDirty, phase, conflict, edit } = session;
  const isOwner = saved.access_role === 'OWNER';
  const canEdit = isOwner || saved.access_role === 'EDIT';
  const readOnly = !canEdit || publicationDirty || quizDirty || archived || duplicating || phase === 'restore' || phase === 'load' || phase === 'quiz';
  const busy = Boolean(duplicating || phase);
  const dirty = responseDirty || draftDirty || publicationDirty || quizDirty || phase === 'save' || phase === 'restore' || phase === 'quiz';
  const organization = useEditorOrganization(base, query);
  const theme = values.metadata?.theme ?? defaultTheme;
  const previewDoc = useMemo(() => ({ title: values.title, fields: values.fields,
    metadata: { description: values.metadata?.description, theme: values.metadata?.theme, layout: values.metadata?.layout,
      mode: modeOf(values.metadata) } }), [values]);
  const structure = useLayoutEditor({ values, edit, focus: setFocusTarget, announce: setAnnouncement, error: setMessage });
  const structureRef = useRef(structure);
  useEffect(() => { structureRef.current = structure; }, [structure]);
  const { layout } = structure;
  const first = layout?.sections[0];
  const structured = first && (layout.sections.length > 1 || first.title !== 'Bagian 1' || first.next ||
    first.shuffle_questions || first.routes?.length || first.checks?.length || first.items.some((item) => item.kind !== 'field'));

  useEffect(() => {
    onDirty(dirty);
    function warn(event) { if (dirty) { event.preventDefault(); event.returnValue = ''; } }
    window.addEventListener('beforeunload', warn);
    return () => { onDirty(false); window.removeEventListener('beforeunload', warn); };
  }, [dirty, onDirty]);
  useEffect(() => {
    if (focusTarget) { document.getElementById(focusTarget)?.focus(); setFocusTarget(''); }
  }, [focusTarget, values]);

  useEffect(() => {
    if (!preview.open) return;
    const frame = requestAnimationFrame(() => document.getElementById('editor-preview')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [preview.open]);

  function selectTab(value) {
    setTab(value);
    const params = new URLSearchParams(location.hash.slice(1)); params.set('entity', entity); params.set('unit', unit); params.set('draft', saved.id); params.set('tab', value); writeWorkspaceHash(params);
  }
  useEffect(() => {
    const update = () => { const value = new URLSearchParams(location.hash.slice(1)).get('tab'); if (['questions','responses','settings'].includes(value)) setTab(value); };
    addEventListener('td:location',update); return () => removeEventListener('td:location',update);
  }, []);
  function openSeparatePreview() {
    if (dirty || busy) { setMessage('Simpan perubahan atau tunggu status Tersimpan untuk membuka pratinjau terpisah.'); return; }
    const params = new URLSearchParams({ entity, unit, draft: saved.id, preview: '1' });
    window.open('/#' + params, '_blank', 'noopener,noreferrer');
  }
  function settings(target) {
    const map = {
      'editor-theme-title': 'theme',
      'editor-save-title': 'storage',
      'editor-folder': 'storage',
      'editor-pdp-title': 'pdp',
      'editor-quiz-title': 'quiz',
      'editor-access-title': 'access',
      'editor-publication-title': 'publication',
    };
    if (map[target]) setSettingsSection(map[target]);
    selectTab('settings');
    requestAnimationFrame(() => document.getElementById(target)?.focus());
  }
  function closeGuide() {
    setGuideOpen(false);
    try { localStorage.setItem('td-builder-guide-dismissed', '1'); } catch {}
  }
  useEffect(() => {
    if (!isOwner) return;
    const controller = new AbortController();
    request(base, '/workflow' + query, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setWorkflowSummary({ ...data.workflow, pdp_assessment: data.pdp_assessment, pdp_capabilities: data.pdp_capabilities });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [base, query, isOwner]);
  function moreAction(action) {
    if (more.current) {
      more.current.open = false;
      more.current.querySelector('summary')?.focus();
    }
    action();
  }

  const replaceFields = useCallback((fields) => structureRef.current.orderFields(fields), []);
  const changeField = useCallback((next, group) => {
    if (structureRef.current.layout) {
      structureRef.current.saveField(next, group);
      return;
    }
    setMessage('');
    edit((previous) => ({ ...previous, fields: previous.fields.map((field) => field.id === next.id ? next : field) }), group);
  }, [edit]);
  const changeImage = useCallback((id, image) => structureRef.current.image(id, image), []);
  const changeShuffle = useCallback((id, enabled) => structureRef.current.shuffle(id, enabled), []);
  function changeMetadata(key, value, grouped = false) {
    edit((previous) => ({ ...previous, metadata: { ...previous.metadata, [key]: value } }), grouped ? key : undefined);
  }
  const changePdpOverride = useCallback((fieldID, reason) => {
    edit((previous) => {
      const current = Array.isArray(previous.metadata?.pdp_overrides) ? previous.metadata.pdp_overrides : [];
      const rest = current.filter((item) => item.field_id !== fieldID);
      const next = reason ? [...rest, { field_id: fieldID, classification: PDP_CLASS_NONE, reason }] : rest;
      return {
        ...previous,
        metadata: { ...previous.metadata, pdp_overrides: next.length ? next : undefined },
      };
    });
  }, [edit]);
  function changePdpDeclaration(key, value) {
    edit((previous) => {
      const prevDecl = previous.metadata?.pdp_declaration || {};
      const nextDecl = { ...prevDecl, [key]: value };
      return {
        ...previous,
        metadata: { ...previous.metadata, pdp_declaration: nextDecl },
      };
    }, 'pdp_decl_' + key);
  }
  const pdpAssessment = useMemo(() => evaluateFormPDP(values.fields, values.metadata, workflowSummary?.settings),
    [values.fields, values.metadata, workflowSummary?.settings]);
  const pdpOverrideMap = useMemo(() => {
    const list = Array.isArray(values.metadata?.pdp_overrides) ? values.metadata.pdp_overrides : [];
    return new Map(list.map((item) => [item.field_id, item]));
  }, [values.metadata?.pdp_overrides]);
  const changeType = useCallback((old, nextType) => {
    const [kind, variant] = nextType.split(':');
    if (old.type === kind && (kind !== 'datetime_picker' || old.config.mode === (variant || 'date'))) return;
    if (values.fields.some((field) => field.condition?.field_id === old.id) || structureRef.current.referenced(old.id)) {
      setMessage('Ubah aturan yang merujuk pertanyaan ini sebelum mengganti jenisnya.');
      return;
    }
    const next = { ...newField(nextType), label: old.label, description: old.description,
      required: old.required, condition: old.condition };
    structureRef.current.replaceField(old, next);
    setFocusTarget('type-' + next.id);
    setAnnouncement('Jenis pertanyaan diubah.');
  }, [values.fields]);
  const move = useCallback((index, direction) => {
    const next = [...values.fields];
    const field = next[index];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    if (replaceFields(next) === false) return;
    const moved = index + direction;
    const button = direction === -1 ? (moved > 0 ? 'up' : 'down') : (moved < next.length - 1 ? 'down' : 'up');
    setFocusTarget('move-' + button + '-' + field.id);
    setAnnouncement(field.label + ' dipindahkan ke urutan ' + (moved + 1) + '.');
  }, [values.fields, replaceFields]);
  const remove = useCallback((id) => {
    if (values.fields.some((item) => item.condition?.field_id === id) || structureRef.current.referenced(id)) {
      setMessage('Hapus aturan yang merujuk pertanyaan ini sebelum menghapusnya.'); return;
    }
    const index = values.fields.findIndex((item) => item.id === id);
    const next = values.fields.filter((item) => item.id !== id);
    structureRef.current.replaceField(values.fields[index]); setFocusTarget('label-' + next[Math.min(index, next.length - 1)].id);
    setAnnouncement('Pertanyaan dihapus.');
  }, [values.fields]);
  function undoOrRedo(redo) {
    if (readOnly) return;
    setMessage('');
    if (redo) session.redo(); else session.undo();
  }
  async function duplicate(confirmed = false) {
    if (dirty && !confirmed) { setConfirmState('duplicate'); return; }
    setConfirmState(null);
    setDuplicating(true);
    try {
      onSaved(await request(base, '/duplicate' + query, { method: 'POST' }));
      showToast('Salinan formulir berhasil dibuat.');
    }
    catch (error) { setMessage(error.message); }
    finally { setDuplicating(false); }
  }

  const status = phase ? (phase === 'save' ? 'Menyimpan…' : 'Memproses…') :
    conflict ? 'Konflik' : session.error && draftDirty ? 'Gagal menyimpan' : draftDirty ? 'Belum disimpan' : 'Tersimpan';
  const duplicateQuestion = useCallback((id) => structureRef.current.duplicateQuestion(id), []);
  const flatDrag = useMemo(() => new Map(values.fields.map((field,index) => [field.id, {
    start: (event) => { draggingField.current = field.id; event.dataTransfer.setData('application/x-td-question', field.id); event.dataTransfer.effectAllowed = 'move'; },
    over: (event) => { if (draggingField.current && draggingField.current !== field.id) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; event.currentTarget.dataset.dropTarget = 'true'; } },
    leave: (event) => { delete event.currentTarget.dataset.dropTarget; }, end: () => { draggingField.current = ''; },
    drop: (event) => {
      event.preventDefault(); delete event.currentTarget.dataset.dropTarget;
      const from = values.fields.findIndex((item) => item.id === draggingField.current); draggingField.current = '';
      if (from < 0 || from === index) return;
      const next = [...values.fields]; const [item] = next.splice(from, 1); next.splice(index, 0, item);
      if (replaceFields(next) !== false) { setActiveField(item.id); setFocusTarget('label-' + item.id); setAnnouncement('Pertanyaan dipindahkan.'); }
    },
  }])), [values.fields, replaceFields]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => editorRoot.current?.style.setProperty('--editor-nav-height', Math.ceil(entry.target.getBoundingClientRect().height) + 'px'));
    if (editorNav.current) observer.observe(editorNav.current); return () => observer.disconnect();
  }, []);
  const isQuizOwner = isOwner && modeOf(values.metadata) === 'QUIZ';
  const quizBlocked = draftDirty || busy || conflict || publicationDirty || archived;
  useEffect(() => {
    if (!isQuizOwner) { setQuizSummary(null); return; }
    const controller = new AbortController();
    request(base, '/quiz' + query, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setQuizSummary(data); })
      .catch(() => {});
    return () => controller.abort();
  }, [isQuizOwner, base, query, saved.revision]);

  const quizRuleMap = useMemo(() => new Map((quizSummary?.config?.questions || []).map((q) => [q.field_id, q])), [quizSummary]);
  const totalQuizPoints = useMemo(() => (quizSummary?.config?.questions || []).reduce((sum, q) => sum + (Number(q.points) || 0), 0), [quizSummary]);

  const saveInlineQuizRule = useCallback(async (fieldId, nextRule) => {
    if (!isQuizOwner) return false;
    const latest = quizSummary || await request(base, '/quiz' + query);
    const currentQuestions = (latest?.config?.questions || []).filter((q) => values.fields.some((f) => f.id === q.field_id));
    const filtered = currentQuestions.filter((q) => q.field_id !== fieldId);
    const nextQuestions = nextRule ? [...filtered, nextRule] : filtered;
    const nextConfig = {
      schema_version: 1,
      release_policy: latest?.config?.release_policy || 'MANUAL',
      visibility: latest?.config?.visibility || { total_score: true, item_points: false, incorrect_items: false, correct_answers: false, feedback: false },
      ...(latest?.config?.exam ? { exam: latest.config.exam } : {}),
      questions: nextQuestions,
    };
    const accepted = await session.saveQuiz({ mode: 'QUIZ', config: nextConfig });
    if (accepted) {
      showToast(nextRule ? 'Kunci jawaban & poin tersimpan.' : 'Soal dikeluarkan dari penilaian kuis.');
      const refreshed = await request(base, '/quiz' + query).catch(() => null);
      if (refreshed) setQuizSummary(refreshed);
    }
    return Boolean(accepted);
  }, [isQuizOwner, quizSummary, base, query, values.fields, session]);

  const renderField = (field, index, placed) => <FieldEditor field={field} fields={values.fields} index={index} key={field.id}
    onChange={changeField} onType={changeType} onMove={placed ? undefined : move} onDelete={remove}
    active={activeField === field.id} onActivate={setActiveField} onDuplicate={duplicateQuestion}
    drag={!placed && !readOnly ? flatDrag.get(field.id) : undefined}
    pdpOverride={pdpOverrideMap.get(field.id)} onPdpOverride={changePdpOverride} readOnly={readOnly}
    isQuizOwner={isQuizOwner} quizRule={quizRuleMap.get(field.id)} quizBlocked={quizBlocked} onSaveQuizRule={saveInlineQuizRule}
    images={layout?.images} shuffled={layout?.shuffle_options?.includes(field.id)} onImage={changeImage} onShuffle={changeShuffle} />;
  return <EditorMediaContext.Provider value={{ upload: readOnly ? '' : base + '/media' + query,
    url: (id) => base + '/media/' + id + query }}><section ref={editorRoot} className="draft-editor" {...themeAttributes(theme)} onKeyDown={(event) => {
    if (readOnly || historyOpen || importOpen || helpOpen || shareOpen || event.target.closest('.draft-preview') || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      event.preventDefault();
      undoOrRedo(key === 'y' || event.shiftKey);
    }
  }}>
    <div ref={editorNav} className="editor-navbar editor-navbar-single">
      <div className="editor-bar-left">
        {onOpenNav && <button type="button" className="quiet-button nav-menu-trigger" aria-label="Buka menu navigasi" aria-haspopup="dialog" onClick={onOpenNav}><Icon name="menu" size={17} /></button>}
        <button type="button" className="quiet-button editor-back" aria-label="Kembali ke koleksi" title="Kembali ke koleksi" disabled={busy} onClick={() => {
          if (dirty) setConfirmState('back');
          else onBack();
        }}><Icon name="back" size={16} /><span>Koleksi</span></button>
        <span className="editor-bar-divider" aria-hidden="true" />
        <div className="editor-document">
          <div className="editor-doc-title-row">
            <h1 ref={headingRef} tabIndex={-1} title={values.title || 'Formulir tanpa judul'}>{values.title || 'Formulir tanpa judul'}</h1>
            {organization.item && (
              <button type="button" className="quiet-button editor-star-compact" title={organization.item.favorite ? 'Hapus dari favorit' : 'Tandai favorit'} aria-label="Favorit"
                aria-pressed={organization.item.favorite} disabled={organization.busy}
                onClick={() => organization.save({ favorite: !organization.item.favorite })}>
                <Icon name="star" size={15} />
              </button>
            )}
          </div>
          <div className="editor-doc-meta-row">
            {workflowSummary && (
              <span className={'editor-status-pill status-' + (workflowSummary.pending && !workflowSummary.owner_confirmation_required ? 'PENDING' : workflowSummary.effective_status)}>
                {workflowSummary.pending && !workflowSummary.owner_confirmation_required ? 'Menunggu' :
                  workflowSummary.effective_status === 'PUBLISHED' ? 'Terbit v' + workflowSummary.effective_version :
                  workflowSummary.effective_status === 'CLOSED' ? 'Ditutup' :
                  workflowSummary.effective_status === 'ARCHIVED' ? 'Arsip' : 'Draf'}
              </span>
            )}
            <p role="status" className={'editor-save-status' + (conflict || session.error ? ' has-error' : draftDirty || phase ? ' is-pending' : ' is-saved')}>
              <span className="editor-rev-chip">Rev {saved.revision}</span>
              <span className="editor-meta-dot" aria-hidden="true">·</span>
              <span className="editor-save-state"><Icon name={draftDirty || phase || conflict || session.error ? 'save' : 'check'} size={12} />{status}</span>
            </p>
          </div>
        </div>
      </div>
      <div className="editor-bar-center">
        <EditorTabs active={tab} onSelect={selectTab} />
      </div>
      <div className="editor-actions" role="group" aria-label="Tindakan penyusun">
        <div className="editor-action-icons">
          {canEdit && <>
            <ToolbarHint label="Urungkan (Ctrl/⌘+Z)"><button className="secondary" type="button" aria-label="Urungkan" disabled={readOnly || !session.canUndo}
              onClick={() => undoOrRedo(false)}><Icon name="undo" size={16} /></button></ToolbarHint>
            <ToolbarHint label="Ulangi (Ctrl/⌘+Shift+Z)"><button className="secondary" type="button" aria-label="Ulangi" disabled={readOnly || !session.canRedo}
              onClick={() => undoOrRedo(true)}><Icon name="redo" size={16} /></button></ToolbarHint>
            <ToolbarHint label="Tema"><button className="secondary" type="button" aria-label="Tema" onClick={() => settings('editor-theme-title')}><Icon name="theme" size={16} /></button></ToolbarHint>
          </>}
          <ToolbarHint label={preview.open ? 'Tutup pratinjau' : 'Pratinjau'}>
            <button type="button" className="secondary" aria-label={preview.open ? 'Tutup pratinjau' : 'Pratinjau'} aria-expanded={preview.open} aria-controls="editor-preview"
              onClick={() => setPreview(preview.open ? { open: false, cachedDraft: previewDoc } : { open: true, cachedDraft: null })}><Icon name="eye" size={16} /></button>
          </ToolbarHint>
          {isOwner && <ToolbarHint label="Bagikan"><button type="button" className="secondary" aria-label="Bagikan" onClick={() => setShareOpen(true)}><Icon name="link" size={16} /></button></ToolbarHint>}
          <ToolbarHint label="Opsi lain">
            <DisclosureMenu ref={more} className="editor-more" panelClassName="editor-more-actions" panelLabel="Opsi lain penyusun"
              summary={<summary aria-label="Opsi lain"><Icon name="more" size={16} /></summary>}>
              <button type="button" className="secondary" disabled={dirty || busy} onClick={() => moreAction(openSeparatePreview)}>Pratinjau di tab baru</button>
              <button type="button" className="secondary" onClick={() => moreAction(() => setHistoryOpen(true))}>Riwayat revisi</button>
              {organization.item && <button type="button" className="secondary" onClick={() => moreAction(() => settings('editor-folder'))}>Folder: {organization.item.folder_name || 'Tanpa folder'}</button>}
              {isOwner && <>
                <button type="button" className="secondary" onClick={() => moreAction(() => settings('editor-access-title'))}>Kolaborator</button>
                <button type="button" className="secondary" disabled={busy || publicationDirty}
                  onClick={() => moreAction(duplicate)}>Duplikasi draf tersimpan</button>
                <button type="button" className="secondary" onClick={() => moreAction(() => settings('editor-quiz-title'))}>Kuis</button>
              </>}
              <button type="button" className="secondary" onClick={() => moreAction(() => setHelpOpen(true))}>Panduan penyusun</button>
              <button type="button" className="secondary" onClick={() => moreAction(() => { selectTab('questions'); setGuideOpen(true); })}>Tampilkan panduan langkah</button>
            </DisclosureMenu>
          </ToolbarHint>
        </div>
        {(canEdit || isOwner) && <div className="editor-primary-actions">
          {canEdit && <button className="secondary editor-manual-save" type="button" disabled={readOnly || busy || conflict || !draftDirty}
            onClick={session.save}><Icon name="save" size={16} />Simpan</button>}
          {isOwner && <button type="button" className="editor-publish" onClick={() => setPublishOpen(true)}><Icon name="send" size={16} />Terbitkan</button>}
        </div>}
      </div>
    </div>
    {(message || session.error || organization.error) && <p role="alert" className="error">{message || session.error || organization.error}</p>}
    {conflict && <div className="conflict">
      <p>Perubahan lokal tetap tersedia. Unduh salinannya atau tinjau sebelum memuat versi terbaru.</p>
      <button type="button" className="secondary" onClick={() => {
        const link = document.createElement('a');
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ...values, revision: saved.revision }, null, 2)], { type: 'application/json' }));
        link.href = url; link.download = 'draf-lokal.json'; link.click(); URL.revokeObjectURL(url);
      }}>Unduh perubahan lokal</button>
      <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmState('loadLatest')}>Muat versi terbaru</button>
    </div>}
    {archived && <p>Formulir diarsipkan. Draf dan versi terdahulu tetap dapat dibaca.</p>}
    <p className="visually-hidden" role="status">{announcement}</p>
    <EditorPanel name="questions" active={tab}>
      {purposeNotes[values.metadata?.purpose] && <p className="preview-notice">{purposeNotes[values.metadata.purpose]}</p>}
      {guideOpen && canEdit && !archived && <BuilderGuide onTitle={() => document.getElementById('draft-title')?.focus()}
        onQuestion={() => document.getElementById('label-' + values.fields[0]?.id)?.focus()}
        onPreview={() => { setPreview({ open: true, cachedDraft: null }); requestAnimationFrame(() => document.getElementById('editor-preview')?.scrollIntoView({ block: 'start' })); }}
        onPublish={isOwner ? () => setPublishOpen(true) : undefined} onClose={closeGuide} />}
      <div className="builder-canvas">
        <fieldset className="draft-fields builder-paper" disabled={readOnly}>
          <section className="form-title-card" aria-label="Judul dan deskripsi formulir">
            <div className="form-title-accent" /><ThemeHeader theme={theme} />
            <label htmlFor="draft-title">Judul formulir</label>
            <input id="draft-title" className="form-title-input" required maxLength={200} value={values.title}
              placeholder="Contoh: Survei Kepuasan Layanan" onChange={(event) => edit((previous) => ({ ...previous, title: event.target.value }), 'title')} />
            <label htmlFor="form-description">Deskripsi formulir</label>
            <textarea id="form-description" rows={2} maxLength={4000} value={values.metadata?.description || ''}
              placeholder="Jelaskan tujuan pengisian, petunjuk, atau informasi yang perlu diketahui peserta."
              onChange={(event) => changeMetadata('description', event.target.value, true)} />
            <div className="form-title-footnote"><span>{values.fields.length} pertanyaan · {values.fields.filter((field) => field.required).length} wajib</span>
              {pdpAssessment.has_pdp_fields && (
                <button type="button" className={'pdp-badge-btn ' + (pdpAssessment.highest_class === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')}
                  onClick={() => settings('editor-pdp-title')}>
                  <Icon name="shield" size={14} />
                  {pdpAssessment.highest_class === PDP_CLASS_SPECIFIC ? 'Memuat PDP Spesifik' : 'Memuat PDP Umum'}
                  {!pdpAssessment.declaration_complete ? ' · Deklarasi belum lengkap' : ' · Deklarasi lengkap'}
                </button>
              )}
              <span><Icon name="file" size={14} />{modeOf(values.metadata) === 'QUIZ' ? `Kuis · Total ${totalQuizPoints} poin` : 'Formulir'}</span></div>
          </section>
          {structured ? <LayoutEditor layout={layout} fields={values.fields} selected={structure.active} select={structure.select}
            readOnly={readOnly} actions={structure.actions} renderField={renderField} /> : values.fields.map((field, index) => renderField(field, index))}
          {canEdit && <div className="add-question add-question-enhanced">
            <div className="add-question-top">
              <div className="add-question-picker">
                <label htmlFor="new-field-type">Tipe pertanyaan baru</label>
                <FieldTypePicker
                  id="new-field-type"
                  value={type}
                  disabled={readOnly}
                  onChange={setType}
                />
              </div>
              <button
                type="button"
                className="add-question-cta"
                disabled={readOnly || values.fields.length >= 100}
                onClick={() => structure.append([newField(type)])}
              >
                <Icon name="plus" size={18} />Tambah pertanyaan
              </button>
            </div>
            <div className="add-question-quick" aria-label="Tambah cepat tipe populer">
              <span className="add-question-quick-label">Tambah cepat:</span>
              <div className="add-question-quick-chips">
                {QUICK_ADD_TYPES.map((quickId) => {
                  const meta = getFieldTypeMeta(quickId);
                  return (
                    <button
                      key={quickId}
                      type="button"
                      className={'quick-type-chip' + (type === quickId ? ' is-current' : '')}
                      disabled={readOnly || values.fields.length >= 100}
                      title={meta.description}
                      onClick={() => {
                        setType(quickId);
                        structure.append([newField(quickId)]);
                      }}
                    >
                      <span className={'s2-icon-chip is-sm tone-' + meta.tone} aria-hidden="true">
                        <Icon name={meta.icon} size={13} />
                      </span>
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>}
          <details className="form-metadata"><summary>Metadata formulir</summary><p className="muted">Informasi administrasi tambahan untuk pengelolaan dokumen.</p><div className="config-grid">
            {[['document_code', 'Kode dokumen', 100], ['owner_pic', 'Penanggung jawab (PIC)', 150]].map(([key, label, max]) =>
              <label key={key}>{label}<input maxLength={max} value={values.metadata?.[key] || ''}
                onChange={(event) => changeMetadata(key, event.target.value, true)} /></label>)}
          </div></details>
        </fieldset>
        {canEdit && <aside className="builder-tool-rail" aria-label="Alat tambah isi"><fieldset className="rail-fieldset" disabled={readOnly}><LayoutToolbar onQuestion={() => structure.append([newField(type)])}
          onImport={() => setImportOpen(true)} onBlock={structure.addBlock} onSection={structure.addSection} limit={values.fields.length >= 100} /></fieldset></aside>}
      </div>
    </EditorPanel>
    <EditorPanel name="responses" active={tab}>
      <ResponsesPanel base={base} query={query} active={tab === 'responses'} isOwner={isOwner} onDirty={setResponseDirty} share={isOwner ? () => setShareOpen(true) : undefined} />
    </EditorPanel>
    <EditorPanel name="settings" active={tab}>
      <div className="settings-intro"><h2>Pengaturan formulir</h2><p>Pilih bagian yang ingin disesuaikan tanpa perlu menggulir halaman panjang.</p></div>
      <div className="settings-subtabs" role="tablist" aria-label="Kategori pengaturan">
        {[
          ...(isOwner ? [['publication', 'Publikasi', 'send', workflowSummary?.effective_status === 'PUBLISHED' ? 'Terbit' : '']] : []),
          ...(isOwner ? [['identity', 'Identitas peserta', 'users', '']] : []),
          ['pdp', 'Kepatuhan PDP', 'shield', pdpAssessment.has_pdp_fields ? (pdpAssessment.declaration_complete ? 'Lengkap' : 'Perlu dilengkapi') : ''],
          ...(isOwner ? [['quiz', 'Kuis', 'check', values.metadata?.mode === 'QUIZ' ? 'Aktif' : '']] : []),
          ['theme', 'Tampilan', 'theme', ''],
          ...(isOwner ? [['access', 'Kelola akses', 'users', '']] : []),
          ['storage', 'Penyimpanan & Lokasi', 'save', ''],
          ['integrations', 'Integrasi', 'grid', ''],
        ].map(([key, label, icon, badge]) => (
          <button type="button" role="tab" aria-selected={settingsSection === key} className={settingsSection === key ? '' : 'secondary'}
            key={key} onClick={() => setSettingsSection(key)}>
            <Icon name={icon} size={17} />
            <span>{label}</span>
            {badge && <span className={'settings-tab-pill' + (badge === 'Perlu dilengkapi' ? ' is-warn' : '')}>{badge}</span>}
          </button>
        ))}
      </div>
      <div hidden={settingsSection !== 'theme'}>
        <section className="editor-setting">
          <h2 id="editor-theme-title" tabIndex={-1}>Tema formulir</h2>
          <ThemeEditor theme={theme} disabled={readOnly} onChange={(value) => changeMetadata('theme', value)} />
        </section>
      </div>
      <div hidden={settingsSection !== 'storage'}>
        {canEdit && <section className="editor-setting">
          <h2 id="editor-save-title" tabIndex={-1}>Penyimpanan</h2>
          <label className="checkbox-label"><input type="checkbox" checked={session.auto}
            onChange={(event) => session.setAuto(event.target.checked)} />Simpan otomatis</label>
        </section>}
        <EditorLocation entity={entity} unit={unit} active={tab === 'settings' && settingsSection === 'storage'} organization={organization} />
      </div>
      <div hidden={settingsSection !== 'pdp'}>
        <section className="editor-setting pdp-settings-section" aria-label="Kepatuhan Pelindungan Data Pribadi">
          <h2 id="editor-pdp-title" tabIndex={-1}><Icon name="shield" size={20} /> Kepatuhan Pelindungan Data Pribadi (UU No. 27/2022)</h2>
          <p className="muted">Setiap formulir yang mengumpulkan Data Pribadi wajib menjelaskan tujuan, dasar hukum pemrosesan, masa retensi, dan kontak privasi kepada responden sebelum diterbitkan.</p>
          <div className={'pdp-summary-card ' + (pdpAssessment.has_pdp_fields ? (pdpAssessment.highest_class === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general') : 'is-clean')}>
            <strong>Status pemindaian draf: {PDP_CLASS_LABELS[pdpAssessment.highest_class]}</strong>
            {pdpAssessment.findings.length === 0 ? (
              <p>Tidak ditemukan pertanyaan yang terindikasi mengumpulkan Data Pribadi. Formulir ini dapat diterbitkan tanpa deklarasi PDP.</p>
            ) : (
              <ul className="pdp-finding-list">
                {pdpAssessment.findings.map((f) => (
                  <li key={f.field_id}>
                    <strong>{f.field_label || '(Tanpa label)'}</strong> — {f.category_label}{' '}
                    <span className={'pdp-badge ' + (f.overridden ? 'is-overridden' : f.effective_class === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')}>
                      {f.overridden ? 'Dikecualikan' : f.effective_class === PDP_CLASS_SPECIFIC ? 'PDP Spesifik' : 'PDP Umum'}
                    </span>
                    {f.overridden && <small> · Alasan: {f.override_reason}</small>}
                  </li>
                ))}
              </ul>
            )}
            {isOwner && workflowSummary?.pdp_capabilities && pdpAssessment.has_pdp_fields && (
              <p className="pdp-cap-status">
                Kewenangan unit Anda:{' '}
                <strong title="Kode izin: pdp:collect:general">{workflowSummary.pdp_capabilities.collect_general ? '✓' : '✕'} Izin Data Pribadi Umum</strong> ·{' '}
                <strong title="Kode izin: pdp:collect:specific">{workflowSummary.pdp_capabilities.collect_specific ? '✓' : '✕'} Izin Data Pribadi Spesifik</strong>
              </p>
            )}
          </div>
          <fieldset className="pdp-declaration-form" disabled={readOnly}>
            <legend>Deklarasi Kepatuhan PDP (ditampilkan pada halaman responden)</legend>
            {pdpAssessment.has_pdp_fields && !pdpAssessment.declaration_complete && (
              <p className="pdp-inline-warn" role="status">
                Lengkapi field wajib berikut sebelum menerbitkan:{' '}
                <strong>{pdpAssessment.missing_declaration.map((k) => PDP_DECLARATION_FIELD_LABELS[k] || k).join(', ')}</strong>.
              </p>
            )}
            <label htmlFor="pdp-purpose">Tujuan pengumpulan data pribadi {pdpAssessment.has_pdp_fields ? '(wajib)' : '(opsional)'}</label>
            <textarea id="pdp-purpose" rows={3} maxLength={500}
              placeholder="Contoh: Verifikasi kepesertaan layanan publik dan penyampaian tindak lanjut oleh OPD terkait."
              value={values.metadata?.pdp_declaration?.purpose || ''}
              onChange={(e) => changePdpDeclaration('purpose', e.target.value)} />
            <div className="config-grid">
              <div>
                <label htmlFor="pdp-legal-basis">Dasar pemrosesan UU PDP {pdpAssessment.has_pdp_fields ? '(wajib)' : '(opsional)'}</label>
                <Select2 id="pdp-legal-basis" value={values.metadata?.pdp_declaration?.legal_basis || ''}
                  allowClear clearValue="" searchPlaceholder="Cari dasar hukum UU PDP…"
                  onChange={(e) => changePdpDeclaration('legal_basis', e.target.value)}>
                  <option value="">— Pilih dasar pemrosesan —</option>
                  {PDP_LEGAL_BASES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select2>
              </div>
              <div>
                <label htmlFor="pdp-retention">Masa retensi penyimpanan (hari, 1–3650) {pdpAssessment.has_pdp_fields ? '(wajib)' : '(opsional)'}</label>
                <input id="pdp-retention" type="number" min={1} max={3650} placeholder="Contoh: 365"
                  value={values.metadata?.pdp_declaration?.retention_days ?? ''}
                  onChange={(e) => changePdpDeclaration('retention_days', e.target.value === '' ? undefined : Number(e.target.value))} />
              </div>
              <div>
                <label htmlFor="pdp-controller">Nama OPD / Unit Pengendali Data (opsional)</label>
                <input id="pdp-controller" maxLength={150} placeholder="Contoh: Dinas Komunikasi dan Informatika Kota Depok"
                  value={values.metadata?.pdp_declaration?.controller_unit_label || ''}
                  onChange={(e) => changePdpDeclaration('controller_unit_label', e.target.value)} />
              </div>
              <div>
                <label htmlFor="pdp-contact">Kontak Privasi / PPID OPD {pdpAssessment.has_pdp_fields ? '(wajib)' : '(opsional)'}</label>
                <input id="pdp-contact" maxLength={200} placeholder="Contoh: ppid@depok.go.id / 021-29402299"
                  value={values.metadata?.pdp_declaration?.privacy_contact || ''}
                  onChange={(e) => changePdpDeclaration('privacy_contact', e.target.value)} />
              </div>
            </div>
            <p className="muted"><small>Deklarasi ini disimpan otomatis bersama draf dan akan ditampilkan kepada responden sebagai Pemberitahuan Privasi (Privacy Notice) beserta persetujuan eksplisit wajib.</small></p>
          </fieldset>
        </section>
      </div>
      <div hidden={settingsSection !== 'integrations'}>
        <IntegrationsPanel
          entity={entity}
          unit={unit}
          draftId={saved.id}
          fields={values.fields}
          readOnly={readOnly}
          onApplyOptions={(fieldId, nextOptions) => {
            session.mutate((current) => ({
              ...current,
              fields: current.fields.map((f) => (f.id === fieldId ? { ...f, options: nextOptions } : f)),
            }), { undo: true, focus: 'field-' + fieldId });
            showToast(`${nextOptions.length} opsi berhasil diterapkan ke pertanyaan.`);
          }}
        />
      </div>
      {isOwner && <>
        <div id="editor-quiz-title" tabIndex={-1} hidden={settingsSection !== 'quiz'}>
          <QuizPanel draft={saved} base={base} query={query} active={tab === 'settings' && settingsSection === 'quiz'}
            blocked={draftDirty || busy || conflict || publicationDirty || archived} onDirty={setQuizDirty}
            onSave={session.saveQuiz} onReload={session.loadLatest} saveError={session.error} />
        </div>
        <div id="editor-access-title" tabIndex={-1} hidden={settingsSection !== 'access'}><AccessPanel draftId={saved.id} entity={entity} unit={unit} /></div>
        <div id="editor-publication-title" tabIndex={-1} hidden={!['publication', 'identity'].includes(settingsSection)}>
          <PublicationPanel draft={saved} entity={entity} unit={unit} draftDirty={draftDirty || quizDirty || busy || conflict}
            identityOnly={settingsSection === 'identity'}
            onDirty={setPublicationDirty} onArchived={setArchived} onWorkflowChange={setWorkflowSummary}
            onOpenPdpSettings={() => settings('editor-pdp-title')} />
        </div>
      </>}
    </EditorPanel>
    {(preview.open || preview.cachedDraft) && <div className="editor-preview-cache" id="editor-preview" tabIndex={-1} aria-label="Pratinjau formulir" inert={!preview.open}
      aria-hidden={preview.open ? undefined : true}>
      <FormPreview draft={preview.cachedDraft ?? previewDoc} active={preview.open} />
    </div>}
    {publishOpen && isOwner && (
      <QuickPublishDialog draft={saved} entity={entity} unit={unit} draftDirty={draftDirty || quizDirty || busy || conflict}
        onClose={() => setPublishOpen(false)}
        onPublished={setWorkflowSummary}
        onAdvanced={() => settings('editor-publication-title')}
        onOpenPdpSettings={() => { setPublishOpen(false); settings('editor-pdp-title'); }}
        onShare={() => setShareOpen(true)} />
    )}
    {confirmState === 'back' && (
      <ConfirmDialog title="Tinggalkan editor?" message="Masih ada perubahan yang belum tersimpan. Keluar sekarang akan membatalkan perubahan lokal."
        confirmLabel="Keluar tanpa menyimpan" danger onCancel={() => setConfirmState(null)}
        onConfirm={() => { setConfirmState(null); onBack(); }} />
    )}
    {confirmState === 'duplicate' && (
      <ConfirmDialog title="Duplikasi revisi tersimpan?" message="Duplikasi akan menyalin revisi tersimpan terakhir dan meninggalkan perubahan lokal yang belum disimpan."
        confirmLabel="Lanjutkan duplikasi" busy={duplicating} onCancel={() => setConfirmState(null)}
        onConfirm={() => duplicate(true)} />
    )}
    {confirmState === 'loadLatest' && (
      <ConfirmDialog title="Muat versi terbaru?" message="Memuat versi tersimpan dari server akan menggantikan perubahan lokal pada editor ini."
        confirmLabel="Muat versi terbaru" danger onCancel={() => setConfirmState(null)}
        onConfirm={() => { setConfirmState(null); session.loadLatest(); }} />
    )}
    {shareOpen && <SharePanel base={base} query={query} formID={saved.id} close={() => setShareOpen(false)} publish={() => { setShareOpen(false); setPublishOpen(true); }} />}
    {helpOpen && <BuilderHelp close={() => setHelpOpen(false)} />}
    {importOpen && <ImportQuestions entity={entity} draftID={saved.id} query={query} close={() => setImportOpen(false)} add={structure.append} />}
    {historyOpen && <WorkspaceDialog title="Riwayat revisi" onClose={() => { if (phase !== 'restore') setHistoryOpen(false); }}>
      <RevisionHistory base={base} query={query} current={saved.revision} restoring={phase === 'restore'}
        showRestore={canEdit && !archived} canRestore={!readOnly && !draftDirty && !busy && !conflict} restoreError={session.error}
        onRestore={async (source) => {
          if (await session.restore(source)) { setHistoryOpen(false); setAnnouncement('Revisi dipulihkan sebagai draf baru.'); }
        }} />
    </WorkspaceDialog>}
  </section></EditorMediaContext.Provider>;
}

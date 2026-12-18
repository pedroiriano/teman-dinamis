import React, { useEffect, useMemo, useState } from 'react';
import { request } from '../api/http';
import { ConfirmDialog, showToast } from '../components/ConfirmDialog';
import { DataTable } from '../components/DataTable';
import { FieldRenderer } from '../components/FieldRenderer';
import { Icon } from '../components/Icon';
import { Select2 } from '../components/Select2';
import { WorkspaceDialog } from '../components/WorkspaceDialog';
import { newField } from '../fields/registry';
import { jsonBody } from '../forms-catalog';

const DIFFICULTY_LABELS = { EASY: 'Mudah', MEDIUM: 'Sedang', HARD: 'Sukar' };
const DIFFICULTY_CLASS = { EASY: 'is-published', MEDIUM: 'is-closed', HARD: 'is-archived' };
const VISIBILITY_LABELS = { PRIVATE: 'Pribadi', UNIT: 'Unit kerja' };
const FIELD_TYPE_LABELS = {
  radio_group: 'Pilihan ganda',
  checkbox_group: 'Kotak centang',
  select_combo: 'Daftar pilih',
  text_short: 'Jawaban singkat',
  text_long: 'Paragraf / Uraian',
  number_decimal: 'Angka',
  linear_scale: 'Skala linier',
};
const CREATE_TYPES = [
  { value: 'radio_group', label: 'Pilihan ganda' },
  { value: 'checkbox_group', label: 'Kotak centang' },
  { value: 'select_combo', label: 'Daftar pilih' },
  { value: 'text_short', label: 'Jawaban singkat' },
  { value: 'text_long', label: 'Paragraf / Uraian' },
];
const dateFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const noop = () => {};

function isChoiceType(type) {
  return ['radio_group', 'checkbox_group', 'select_combo'].includes(type);
}

export function QuestionBankPage({ entity, unit, onOpenDraft }) {
  const entityRoot = '/api/forms/entities/' + entity;
  const scope = '?' + new URLSearchParams({ unit });
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);

  const [previewItem, setPreviewItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // single item or array of items
  const [createOpen, setCreateOpen] = useState(false);
  const [importModal, setImportModal] = useState(null); // { items, drafts, draftId, clearSelection }

  // Form state for adding a question directly to the bank
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState('radio_group');
  const [newOptions, setNewOptions] = useState(['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D']);
  const [newCorrectIdx, setNewCorrectIdx] = useState(0);
  const [newPoints, setNewPoints] = useState(10);
  const [newDifficulty, setNewDifficulty] = useState('MEDIUM');
  const [newVisibility, setNewVisibility] = useState('UNIT');
  const [newTags, setNewTags] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    request(entityRoot, '/question-bank' + scope, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setItems(data.items || []); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [entityRoot, scope, reload]);

  const allTags = useMemo(() => {
    const set = new Set();
    for (const item of items || []) {
      for (const tag of item.tags || []) set.add(tag);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [items]);

  const kpis = useMemo(() => {
    const list = items || [];
    return {
      total: list.length,
      unitCount: list.filter((i) => i.visibility === 'UNIT').length,
      privateCount: list.filter((i) => i.visibility === 'PRIVATE').length,
      tagCount: allTags.length,
    };
  }, [items, allTags]);

  async function handleCreateSubmit(event) {
    event.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed) {
      setFormError('Teks pertanyaan wajib diisi.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const field = newField(newType);
      field.label = trimmed;
      let quizRule;
      const pts = Math.max(0, Math.min(1000, Number(newPoints) || 0));
      if (isChoiceType(newType)) {
        const cleanOpts = newOptions.map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) {
          setFormError('Minimal 2 pilihan jawaban wajib diisi.');
          setBusy(false);
          return;
        }
        field.options = cleanOpts.map((label, idx) => ({ id: field.options?.[idx]?.id || crypto.randomUUID(), label }));
        if (pts > 0 && newType !== 'checkbox_group') {
          const safeIdx = Math.min(Math.max(0, Number(newCorrectIdx) || 0), field.options.length - 1);
          quizRule = { field_id: field.id, points: pts, strategy: 'AUTO', answer: field.options[safeIdx].id };
        } else if (pts > 0) {
          quizRule = { field_id: field.id, points: pts, strategy: 'MANUAL' };
        }
      } else if (pts > 0) {
        quizRule = { field_id: field.id, points: pts, strategy: 'MANUAL' };
      }
      const tags = newTags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8);
      await request(entityRoot, '/question-bank' + scope, jsonBody({
        title: trimmed,
        field,
        ...(quizRule ? { quiz_rule: quizRule } : {}),
        tags,
        difficulty: newDifficulty,
        visibility: newVisibility,
      }));
      showToast('Soal berhasil ditambahkan ke Bank Soal.');
      setCreateOpen(false);
      setNewLabel('');
      setNewTags('');
      setReload((n) => n + 1);
    } catch (failure) {
      setFormError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const targets = Array.isArray(deleteTarget.items) ? deleteTarget.items : [deleteTarget.item];
    setBusy(true);
    setError('');
    let deleted = 0;
    try {
      for (const item of targets) {
        await request(entityRoot, '/question-bank/' + encodeURIComponent(item.id) + scope, { method: 'DELETE' });
        deleted += 1;
      }
      showToast(`${deleted} soal dihapus dari Bank Soal.`);
      deleteTarget.clearSelection?.();
      setDeleteTarget(null);
      setReload((n) => n + 1);
    } catch (failure) {
      setError(failure.message);
      setDeleteTarget(null);
      if (deleted > 0) setReload((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  async function openImportDialog(selectedItems, clearSelection) {
    if (selectedItems.length === 0) return;
    if (selectedItems.length > 25) {
      showToast('Maksimal 25 soal dapat diimpor dalam satu kali tindakan.', 'error');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await request(entityRoot, '/collection' + scope, jsonBody({
        q: '', status: 'ALL', access: 'ALL', sort: 'RECENT', limit: 100, after: '',
      }));
      const editable = (data.items || []).filter((d) => ['OWNER', 'EDIT'].includes(d.access_role) && d.status !== 'ARCHIVED');
      setImportModal({
        items: selectedItems,
        drafts: editable,
        draftId: editable[0]?.id || '',
        clearSelection,
        error: '',
      });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitBulkImport(event) {
    event.preventDefault();
    if (!importModal?.draftId) return;
    setBusy(true);
    setImportModal((prev) => prev ? { ...prev, error: '' } : prev);
    try {
      const currentDraft = await request(entityRoot + '/drafts', '/' + encodeURIComponent(importModal.draftId) + scope);
      await request(entityRoot + '/drafts/' + encodeURIComponent(importModal.draftId), '/import-bank' + scope, jsonBody({
        revision: currentDraft.revision,
        item_ids: importModal.items.map((i) => i.id),
      }));
      const targetId = importModal.draftId;
      const count = importModal.items.length;
      importModal.clearSelection?.();
      setImportModal(null);
      showToast(`${count} soal berhasil diimpor ke draf formulir dengan ID baru.`);
      onOpenDraft?.(targetId);
    } catch (failure) {
      setImportModal((prev) => prev ? { ...prev, error: failure.message } : prev);
    } finally {
      setBusy(false);
    }
  }

  const columns = useMemo(() => [
    {
      key: 'title',
      label: 'Pertanyaan',
      header: true,
      sortValue: (item) => item.title || item.field?.label || '',
      exportValue: (item) => item.title || item.field?.label || '',
      render: (item) => <strong>{item.title || item.field?.label}</strong>,
    },
    {
      key: 'type',
      label: 'Jenis',
      sortValue: (item) => FIELD_TYPE_LABELS[item.field?.type] || item.field?.type || '',
      exportValue: (item) => FIELD_TYPE_LABELS[item.field?.type] || item.field?.type || '',
      render: (item) => FIELD_TYPE_LABELS[item.field?.type] || item.field?.type || '—',
    },
    {
      key: 'difficulty',
      label: 'Kesulitan',
      sortValue: (item) => DIFFICULTY_LABELS[item.difficulty] || '',
      exportValue: (item) => DIFFICULTY_LABELS[item.difficulty] || '—',
      render: (item) => item.difficulty ? (
        <span className={'grading-status-pill ' + (DIFFICULTY_CLASS[item.difficulty] || '')}>
          {DIFFICULTY_LABELS[item.difficulty] || item.difficulty}
        </span>
      ) : '—',
    },
    {
      key: 'tags',
      label: 'Tag',
      sortValue: (item) => (item.tags || []).join(', '),
      exportValue: (item) => (item.tags || []).join(', ') || '—',
      render: (item) => (item.tags || []).length > 0 ? (
        <div className="qbank-tags">
          {item.tags.map((t) => <span key={t} className="rbac-chip">{t}</span>)}
        </div>
      ) : '—',
    },
    {
      key: 'visibility',
      label: 'Lingkup',
      sortValue: (item) => VISIBILITY_LABELS[item.visibility] || item.visibility || '',
      exportValue: (item) => VISIBILITY_LABELS[item.visibility] || item.visibility || '',
      render: (item) => VISIBILITY_LABELS[item.visibility] || item.visibility,
    },
    {
      key: 'points',
      label: 'Poin',
      sortValue: (item) => item.quiz_rule?.points ?? -1,
      exportValue: (item) => item.quiz_rule?.points != null ? `${item.quiz_rule.points} poin` : '—',
      render: (item) => item.quiz_rule?.points != null ? `${item.quiz_rule.points} poin` : '—',
    },
    {
      key: 'updated',
      label: 'Diperbarui',
      sortValue: (item) => new Date(item.updated_at).getTime(),
      exportValue: (item) => dateFmt.format(new Date(item.updated_at)),
      render: (item) => <time dateTime={item.updated_at}>{dateFmt.format(new Date(item.updated_at))}</time>,
    },
    {
      key: 'actions',
      label: 'Tindakan',
      render: (item) => (
        <div className="rbac-inline-actions">
          <button type="button" className="secondary" onClick={() => setPreviewItem(item)}>Pratinjau</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => openImportDialog([item])}>Impor</button>
          <button type="button" className="secondary danger-text" disabled={busy} onClick={() => setDeleteTarget({ item })}>Hapus</button>
        </div>
      ),
    },
  ], [busy]);

  const tableFilters = useMemo(() => {
    const list = [
      {
        key: 'difficulty',
        label: 'Tingkat kesulitan',
        searchPlaceholder: 'Cari tingkat kesulitan…',
        options: [
          { value: '', label: 'Semua kesulitan' },
          { value: 'EASY', label: 'Mudah' },
          { value: 'MEDIUM', label: 'Sedang' },
          { value: 'HARD', label: 'Sukar' },
        ],
        match: (row, val) => row.difficulty === val,
      },
      {
        key: 'visibility',
        label: 'Lingkup bank soal',
        searchPlaceholder: 'Cari lingkup…',
        options: [
          { value: '', label: 'Semua lingkup' },
          { value: 'UNIT', label: 'Unit kerja' },
          { value: 'PRIVATE', label: 'Pribadi' },
        ],
        match: (row, val) => row.visibility === val,
      },
    ];
    if (allTags.length > 0) {
      list.push({
        key: 'tag',
        label: 'Tag soal',
        searchPlaceholder: 'Cari tag…',
        options: [
          { value: '', label: 'Semua tag' },
          ...allTags.map((t) => ({ value: t, label: t })),
        ],
        match: (row, val) => Array.isArray(row.tags) && row.tags.includes(val),
      });
    }
    return list;
  }, [allTags]);

  return (
    <section className="dashboard qbank-page" aria-labelledby="qbank-heading">
      <div className="dashboard-heading">
        <div>
          <h1 id="qbank-heading">Bank Soal Berizin</h1>
          <p className="page-intro">Kelola kumpulan soal siap pakai, tag topik, dan tingkat kesulitan untuk diimpor ulang ke kuis dengan ID baru.</p>
        </div>
        <div className="draft-actions">
          <button type="button" className="secondary" onClick={() => setReload((n) => n + 1)}>Muat ulang</button>
          <button type="button" onClick={() => { setFormError(''); setCreateOpen(true); }}>
            <Icon name="plus" size={16} />Tambah soal
          </button>
        </div>
      </div>

      {items && (
        <div className="qbank-kpis" role="region" aria-label="Ringkasan Bank Soal">
          <div className="rbac-kpi"><small>Total soal</small><strong>{kpis.total}</strong></div>
          <div className="rbac-kpi"><small>Dibagikan di Unit</small><strong>{kpis.unitCount}</strong></div>
          <div className="rbac-kpi"><small>Koleksi Pribadi</small><strong>{kpis.privateCount}</strong></div>
          <div className="rbac-kpi"><small>Tag unik</small><strong>{kpis.tagCount}</strong></div>
        </div>
      )}

      {error && <p role="alert" className="error">{error}</p>}
      {!items && !error && <p role="status">Memuat daftar Bank Soal…</p>}

      {items && (
        <DataTable
          label="Bank soal berizin"
          caption="Daftar soal tersimpan dalam Bank Soal pada lingkup aktif"
          columns={columns}
          rows={items}
          getRowLabel={(item) => item.title || item.field?.label}
          defaultSort={{ key: 'updated', dir: 'descending' }}
          selectable
          searchable
          searchPlaceholder="Cari pertanyaan, tag, atau jenis soal…"
          filters={tableFilters}
          exportable
          exportFilename="bank-soal"
          columnToggle
          bulkActions={(selectedItems, clearSelection) => (
            <>
              <button type="button" className="secondary" disabled={busy} onClick={() => openImportDialog(selectedItems, clearSelection)}>
                Impor ke draf kuis ({selectedItems.length})
              </button>
              <button type="button" className="secondary danger-text" disabled={busy} onClick={() => setDeleteTarget({ items: selectedItems, clearSelection })}>
                Hapus ({selectedItems.length})
              </button>
            </>
          )}
          emptyText="Belum ada soal di Bank Soal pada lingkup ini. Klik Tambah soal atau simpan soal dari pengaturan kuis."
        />
      )}

      {previewItem && (
        <WorkspaceDialog title="Pratinjau Soal Bank" onClose={() => setPreviewItem(null)}>
          <div className="qbank-preview">
            <div className="qbank-preview-meta">
              {previewItem.difficulty && (
                <span className={'grading-status-pill ' + (DIFFICULTY_CLASS[previewItem.difficulty] || '')}>
                  {DIFFICULTY_LABELS[previewItem.difficulty] || previewItem.difficulty}
                </span>
              )}
              <span className="grading-status-pill">{VISIBILITY_LABELS[previewItem.visibility] || previewItem.visibility}</span>
              {previewItem.quiz_rule?.points != null && <span className="grading-status-pill">{previewItem.quiz_rule.points} poin</span>}
              {(previewItem.tags || []).map((t) => <span key={t} className="rbac-chip">{t}</span>)}
            </div>
            <fieldset disabled className="response-answer-fields">
              <legend>Tampilan pertanyaan</legend>
              <FieldRenderer field={previewItem.field} value={undefined} onChange={noop} idPrefix={'qbank-prev-' + previewItem.id} />
            </fieldset>
            <div className="draft-actions">
              <button type="button" onClick={() => { const it = previewItem; setPreviewItem(null); openImportDialog([it]); }}>
                Impor ke draf kuis
              </button>
              <button type="button" className="secondary" onClick={() => setPreviewItem(null)}>Tutup</button>
            </div>
          </div>
        </WorkspaceDialog>
      )}

      {createOpen && (
        <WorkspaceDialog title="Tambah Soal ke Bank Soal" className="rbac-dialog-wide" onClose={() => setCreateOpen(false)}>
          <form className="rbac-form" onSubmit={handleCreateSubmit} aria-busy={busy}>
            <label htmlFor="qbank-new-label">Teks pertanyaan
              <input id="qbank-new-label" required maxLength={300} value={newLabel}
                placeholder="Tulis pertanyaan yang ingin disimpan ke Bank Soal…"
                onChange={(e) => setNewLabel(e.target.value)} />
            </label>
            <div className="rbac-two-col">
              <label htmlFor="qbank-new-type">Jenis pertanyaan
                <Select2 id="qbank-new-type" value={newType} options={CREATE_TYPES} onValueChange={setNewType} />
              </label>
              <label htmlFor="qbank-new-diff">Tingkat kesulitan
                <Select2 id="qbank-new-diff" value={newDifficulty} onValueChange={setNewDifficulty} options={[
                  { value: 'EASY', label: 'Mudah' },
                  { value: 'MEDIUM', label: 'Sedang' },
                  { value: 'HARD', label: 'Sukar' },
                ]} />
              </label>
            </div>
            <div className="rbac-two-col">
              <label htmlFor="qbank-new-vis">Lingkup visibilitas
                <Select2 id="qbank-new-vis" value={newVisibility} onValueChange={setNewVisibility} options={[
                  { value: 'UNIT', label: 'Unit kerja (dapat dipakai tim unit)' },
                  { value: 'PRIVATE', label: 'Pribadi (hanya saya)' },
                ]} />
              </label>
              <label htmlFor="qbank-new-pts">Bobot poin (opsional, 0 = tanpa poin)
                <input id="qbank-new-pts" type="number" min={0} max={1000} value={newPoints}
                  onChange={(e) => setNewPoints(Number(e.target.value) || 0)} />
              </label>
            </div>
            <label htmlFor="qbank-new-tags">Tag topik (pisahkan dengan koma, maks. 8)
              <input id="qbank-new-tags" maxLength={240} value={newTags} placeholder="Mis. TIK, Layanan Publik, Regulasi"
                onChange={(e) => setNewTags(e.target.value)} />
            </label>
            {isChoiceType(newType) && (
              <fieldset className="qbank-options-box">
                <legend>Pilihan jawaban</legend>
                {newOptions.map((opt, idx) => (
                  <div key={idx} className="qbank-option-row">
                    {newType !== 'checkbox_group' && Number(newPoints) > 0 && (
                      <input type="radio" name="qbank-correct" aria-label={'Jadikan pilihan ' + (idx + 1) + ' sebagai kunci benar'}
                        checked={newCorrectIdx === idx} onChange={() => setNewCorrectIdx(idx)} />
                    )}
                    <input value={opt} maxLength={200} placeholder={'Pilihan ' + (idx + 1)}
                      onChange={(e) => setNewOptions((prev) => prev.map((v, i) => i === idx ? e.target.value : v))} />
                    <button type="button" className="secondary" disabled={newOptions.length <= 2}
                      onClick={() => setNewOptions((prev) => prev.filter((_, i) => i !== idx))}>Hapus</button>
                  </div>
                ))}
                <button type="button" className="secondary" disabled={newOptions.length >= 20}
                  onClick={() => setNewOptions((prev) => [...prev, 'Opsi ' + (prev.length + 1)])}>
                  + Tambah pilihan
                </button>
              </fieldset>
            )}
            {formError && <p role="alert" className="error">{formError}</p>}
            <div className="draft-actions">
              <button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan ke Bank Soal'}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setCreateOpen(false)}>Batal</button>
            </div>
          </form>
        </WorkspaceDialog>
      )}

      {importModal && (
        <WorkspaceDialog title={'Impor ' + importModal.items.length + ' Soal ke Draf'} onClose={() => setImportModal(null)}>
          <form className="rbac-form" onSubmit={submitBulkImport} aria-busy={busy}>
            <p className="muted">Soal terpilih akan disalin dengan UUID dan pemetaan kunci baru tanpa mengubah item asli di Bank Soal.</p>
            {importModal.drafts.length === 0 ? (
              <p role="alert" className="error">Belum ada draf aktif yang dapat Anda sunting pada lingkup ini. Buat kuis baru terlebih dahulu.</p>
            ) : (
              <label htmlFor="qbank-import-target">Pilih draf formulir / kuis tujuan
                <Select2
                  id="qbank-import-target"
                  value={importModal.draftId}
                  searchPlaceholder="Cari judul draf tujuan…"
                  options={importModal.drafts.map((d) => ({
                    value: d.id,
                    label: d.title,
                    badge: d.kind === 'QUIZ' ? 'Kuis' : 'Formulir',
                    subtitle: d.code || undefined,
                  }))}
                  onValueChange={(val) => setImportModal((prev) => prev ? { ...prev, draftId: val } : prev)}
                />
              </label>
            )}
            {importModal.error && <p role="alert" className="error">{importModal.error}</p>}
            <div className="draft-actions">
              <button type="submit" disabled={busy || !importModal.draftId}>{busy ? 'Mengimpor…' : 'Impor sekarang'}</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setImportModal(null)}>Batal</button>
            </div>
          </form>
        </WorkspaceDialog>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Hapus dari Bank Soal?"
          message={deleteTarget.items
            ? `Hapus ${deleteTarget.items.length} soal terpilih dari Bank Soal? Soal yang sudah diimpor ke kuis lain tetap utuh.`
            : `Hapus "${deleteTarget.item.title || deleteTarget.item.field?.label}" dari Bank Soal? Soal yang sudah diimpor ke kuis lain tetap utuh.`}
          confirmLabel="Hapus permanen"
          danger
          busy={busy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      )}
    </section>
  );
}

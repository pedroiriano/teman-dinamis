import { Select2 } from './Select2';
import React, { useEffect, useState } from 'react';
import { AutomaticKey } from './QuizPanel';
import { autoType, questionSettings } from '../fields/quiz';
import { Icon } from './Icon';

function summarizeRule(field, rule) {
  if (!rule) return { label: 'Atur kunci & poin (0 poin)', configured: false };
  const pts = `${rule.points} poin`;
  if (rule.strategy === 'MANUAL') {
    return { label: `Penilaian manual · ${pts}`, configured: true };
  }
  if (field.type === 'toggle') {
    const ans = rule.answer === true ? (field.config?.on_label || 'Ya') : rule.answer === false ? (field.config?.off_label || 'Tidak') : 'Belum dipilih';
    return { label: `Kunci: ${ans} · ${pts}`, configured: typeof rule.answer === 'boolean' };
  }
  if (field.options) {
    if (Array.isArray(rule.answer)) {
      const n = rule.answer.length;
      return { label: n ? `Kunci: ${n} pilihan · ${pts}` : `Pilih kunci · ${pts}`, configured: n > 0 };
    }
    const opt = field.options.find((o) => o.id === rule.answer);
    return { label: opt ? `Kunci: ${opt.label} · ${pts}` : `Pilih kunci · ${pts}`, configured: Boolean(opt) };
  }
  if (field.type === 'text_short') {
    const first = (rule.text_answers || []).find((s) => s.trim());
    return { label: first ? `Kunci: "${first}" · ${pts}` : `Isi kunci teks · ${pts}`, configured: Boolean(first) };
  }
  if (rule.answer !== undefined && rule.answer !== null && rule.answer !== '') {
    return { label: `Kunci: ${rule.answer} · ${pts}`, configured: true };
  }
  return { label: `Pilih kunci · ${pts}`, configured: false };
}

export function InlineQuizKey({ field, rule, blocked, onSaveRule }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) setDraft(null);
  }, [open, rule]);

  const summary = summarizeRule(field, rule);
  const canAuto = autoType(field);

  function openDrawer() {
    setErr('');
    if (!open) {
      setDraft(rule ? structuredClone(rule) : questionSettings(field));
    }
    setOpen((v) => !v);
  }

  function patchDraft(patch) {
    setErr('');
    setDraft((cur) => ({ ...(cur || questionSettings(field)), ...patch }));
  }

  async function handleSave() {
    if (!draft) return;
    if (!Number.isInteger(Number(draft.points)) || Number(draft.points) < 1 || Number(draft.points) > 1000) {
      setErr('Poin pertanyaan harus bilangan bulat 1–1.000.');
      return;
    }
    if (draft.strategy === 'AUTO') {
      if (field.options && (!draft.answer || (Array.isArray(draft.answer) && draft.answer.length === 0))) {
        setErr('Pilih minimal satu opsi sebagai kunci jawaban yang tepat.');
        return;
      }
      if (field.type === 'toggle' && typeof draft.answer !== 'boolean') {
        setErr('Pilih Ya atau Tidak sebagai kunci jawaban.');
        return;
      }
      if (field.type === 'text_short' && !(draft.text_answers || []).some((s) => s.trim())) {
        setErr('Isi minimal satu teks kunci jawaban.');
        return;
      }
      if (!field.options && field.type !== 'toggle' && field.type !== 'text_short' && (draft.answer === undefined || draft.answer === '')) {
        setErr('Isi angka kunci jawaban.');
        return;
      }
    }
    setSaving(true);
    setErr('');
    try {
      const ok = await onSaveRule(field.id, { ...draft, points: Number(draft.points) });
      if (ok) setOpen(false);
    } catch (e) {
      setErr(e?.message || 'Gagal menyimpan kunci jawaban.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setSaving(true);
    setErr('');
    try {
      const ok = await onSaveRule(field.id, null);
      if (ok) setOpen(false);
    } catch (e) {
      setErr(e?.message || 'Gagal menghapus soal dari penilaian.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="inline-quiz-key-wrap">
      <button
        type="button"
        className={'inline-quiz-trigger ' + (summary.configured ? 'is-configured' : 'is-unconfigured')}
        aria-expanded={open}
        onClick={openDrawer}
      >
        <Icon name="check" size={14} />
        <span>{summary.label}</span>
      </button>

      {open && draft && (
        <div className="inline-quiz-drawer" role="region" aria-label={'Kunci jawaban ' + field.label}>
          <div className="inline-quiz-drawer-head">
            <strong>Kunci jawaban &amp; poin (privat)</strong>
            <button type="button" className="quiet-button" aria-label="Tutup panel kunci jawaban" onClick={() => setOpen(false)}>×</button>
          </div>
          {blocked && (
            <p className="field-help inline-quiz-wait" role="status">
              Menunggu penyimpanan draf selesai… Klik <strong>Simpan</strong> di toolbar atas bila masih tertunda.
            </p>
          )}
          {err && <p className="error" role="alert">{err}</p>}
          <div className="inline-quiz-controls">
            <label>
              Metode penilaian
              <Select2
                value={draft.strategy}
                disabled={saving}
                onChange={(e) => {
                  const next = questionSettings(field, e.target.value);
                  next.points = draft.points;
                  next.feedback = { general: draft.feedback?.general || '' };
                  setDraft(next);
                  setErr('');
                }}
              >
                {canAuto && <option value="AUTO">Otomatis dengan kunci</option>}
                <option value="MANUAL">Manual dengan rubrik</option>
              </Select2>
            </label>
            <label>
              Poin soal
              <input
                type="number"
                min={1}
                max={1000}
                value={draft.points}
                disabled={saving}
                onChange={(e) => patchDraft({ points: Number(e.target.value) })}
              />
            </label>
          </div>

          {draft.strategy === 'AUTO' ? (
            <AutomaticKey field={field} question={draft} change={patchDraft} />
          ) : (
            <p className="field-help">Jawaban soal ini dinilai manual oleh Pemilik atau Penilai (Grader) pada tab Respons. Rubrik rinci dapat diatur di tab Pengaturan → Kuis.</p>
          )}

          <details className="inline-quiz-feedback">
            <summary>Umpan balik peserta (opsional)</summary>
            {draft.strategy === 'AUTO' ? (
              <div className="inline-quiz-feedback-grid">
                <label>Saat jawaban benar
                  <input maxLength={500} value={draft.feedback?.correct || ''} onChange={(e) => patchDraft({ feedback: { ...draft.feedback, correct: e.target.value } })} placeholder="Mis. Tepat! Charles Babbage dikenal sebagai Bapak Komputer." />
                </label>
                <label>Saat jawaban salah
                  <input maxLength={500} value={draft.feedback?.incorrect || ''} onChange={(e) => patchDraft({ feedback: { ...draft.feedback, incorrect: e.target.value } })} placeholder="Mis. Periksa kembali materi sejarah komputer." />
                </label>
              </div>
            ) : (
              <label>Umpan balik umum
                <input maxLength={500} value={draft.feedback?.general || ''} onChange={(e) => patchDraft({ feedback: { ...draft.feedback, general: e.target.value } })} />
              </label>
            )}
          </details>

          <div className="inline-quiz-drawer-actions">
            <button type="button" disabled={blocked || saving} onClick={handleSave}>
              {saving ? 'Menyimpan…' : 'Simpan kunci jawaban'}
            </button>
            {rule && (
              <button type="button" className="secondary" disabled={blocked || saving} onClick={handleRemove}>
                Jangan nilai soal ini
              </button>
            )}
            <button type="button" className="quiet-button" disabled={saving} onClick={() => setOpen(false)}>Batal</button>
          </div>
        </div>
      )}
    </div>
  );
}

import { Select2 } from './Select2';
import React, { useEffect, useRef, useState } from 'react';
import { request } from '../api/http';
import { autoType, multipleKey, questionSettings } from '../fields/quiz';
import { ConfirmDialog } from './ConfirmDialog';

const labels = { total_score: 'Nilai total', item_points: 'Poin tiap pertanyaan', incorrect_items: 'Pertanyaan yang salah',
  correct_answers: 'Jawaban benar', feedback: 'Umpan balik' };
const feedbackLabels = { general: 'Umpan balik umum', correct: 'Umpan balik jawaban benar', incorrect: 'Umpan balik jawaban salah' };

function Feedback({ question, change }) {
  const keys = question.strategy === 'AUTO' ? Object.keys(feedbackLabels) : ['general'];
  return <details><summary>Umpan balik</summary>
    {keys.map((key) => <label key={key}>{feedbackLabels[key]}
      <textarea maxLength={2000} value={question.feedback[key] || ''}
        onChange={(event) => change({ feedback: { ...question.feedback, [key]: event.target.value } })} />
    </label>)}
  </details>;
}

export function AutomaticKey({ field, question, change }) {
  if (field.type === 'toggle') {
    const onLabel = field.config?.on_label || 'Ya';
    const offLabel = field.config?.off_label || 'Tidak';
    return <fieldset className="quiz-key-fieldset"><legend>Kunci jawaban (Sakelar)</legend>
      <div className="quiz-key-choices">
        <label className="checkbox-label">
          <input type="radio" name={'key-' + field.id} checked={question.answer === true}
            onChange={() => change({ answer: true })} />{onLabel}
        </label>
        <label className="checkbox-label">
          <input type="radio" name={'key-' + field.id} checked={question.answer === false}
            onChange={() => change({ answer: false })} />{offLabel}
        </label>
      </div>
    </fieldset>;
  }
  if (field.type === 'text_short') return <>
    <label>Pencocokan teks<Select2 value={question.text_match || 'EXACT'} onChange={(event) => change({ text_match: event.target.value })}>
      <option value="EXACT">Sama persis setelah spasi tepi dihapus</option>
      <option value="FOLD">Abaikan huruf besar dan kecil</option>
    </Select2></label>
    {(question.text_answers || ['']).map((answer, index) => <div className="quiz-key-row" key={index}>
      <label>Alternatif jawaban {index + 1}<input maxLength={1000} value={answer}
        onChange={(event) => change({ text_answers: (question.text_answers || ['']).map((item, position) =>
          position === index ? event.target.value : item) })} /></label>
      <button type="button" className="secondary" disabled={(question.text_answers || ['']).length === 1}
        onClick={() => change({ text_answers: (question.text_answers || ['']).filter((_, position) => position !== index) })}>Hapus alternatif</button>
    </div>)}
    <button type="button" className="secondary" disabled={(question.text_answers || ['']).length >= 10}
      onClick={() => change({ text_answers: [...(question.text_answers || ['']), ''] })}>Tambah alternatif</button>
  </>;
  if (field.options) {
    const multiple = multipleKey(field);
    const selected = Array.isArray(question.answer) ? question.answer : [];
    return <fieldset className="quiz-key-fieldset"><legend>Kunci jawaban</legend>
      <div className="quiz-key-choices">
        {field.options.map((option) => <label className={'checkbox-label quiz-key-option' + ((multiple ? selected.includes(option.id) : question.answer === option.id) ? ' is-answer' : '')} key={option.id}>
          <input type={multiple ? 'checkbox' : 'radio'} name={'key-' + field.id}
            checked={multiple ? selected.includes(option.id) : question.answer === option.id}
            onChange={() => change({ answer: multiple ? (selected.includes(option.id) ?
              selected.filter((id) => id !== option.id) : [...selected, option.id]) : option.id })} />
          <span>{option.label}</span>
        </label>)}
      </div>
      {multiple && <p className="field-help">Semua pilihan harus cocok dengan himpunan kunci untuk mendapatkan poin penuh.</p>}
    </fieldset>;
  }
  return <label>Kunci jawaban angka<input type="number" step="any" value={question.answer ?? ''}
    onChange={(event) => change({ answer: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>;
}

function Rubric({ question, change }) {
  const criteria = question.rubric || [];
  const sum = criteria.reduce((total, item) => total + item.points, 0);
  function update(index, patch) {
    change({ rubric: criteria.map((item, position) => position === index ? { ...item, ...patch } : item) });
  }
  return <details><summary>Rubrik penilaian</summary>
    {criteria.length > 0 && <p role="status">Jumlah poin rubrik {sum} dari {question.points}.</p>}
    {criteria.map((item, index) => <fieldset key={index} className="quiz-rubric">
      <legend>Kriteria {index + 1}</legend>
      <label>Nama kriteria<input maxLength={120} value={item.label} onChange={(event) => update(index, { label: event.target.value })} /></label>
      <label>Deskripsi kriteria<textarea maxLength={1000} value={item.description || ''}
        onChange={(event) => update(index, { description: event.target.value })} /></label>
      <label>Poin kriteria<input type="number" min={1} max={question.points} value={item.points}
        onChange={(event) => update(index, { points: Number(event.target.value) })} /></label>
      <button type="button" className="secondary" onClick={() => change({ rubric: criteria.filter((_, position) => position !== index) })}>Hapus kriteria</button>
    </fieldset>)}
    <button type="button" className="secondary" disabled={criteria.length >= 12}
      onClick={() => change({ rubric: [...criteria, { label: '', points: 1 }] })}>Tambah kriteria</button>
  </details>;
}

export function QuizPanel({ draft, base, query, active, blocked, onDirty, onSave, onReload, saveError }) {
  const [working, setWorking] = useState(null);
  const [saved, setSaved] = useState(null);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);
  const [bankItems, setBankItems] = useState([]);
  const [bankBusy, setBankBusy] = useState(false);
  const [bankMsg, setBankMsg] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const loading = useRef(0);
  const entityRoot = base.replace(/\/drafts\/[^/]+$/, '');
  const dirty = working && JSON.stringify(working) !== JSON.stringify(saved);
  useEffect(() => { onDirty(Boolean(dirty)); return () => onDirty(false); }, [dirty, onDirty]);
  useEffect(() => {
    if (!active) return;
    request(entityRoot, '/question-bank' + query).then((d) => setBankItems(d.items || [])).catch(() => {});
  }, [active, entityRoot, query, retry]);
  useEffect(() => {
    if (!active || dirty) return;
    const controller = new AbortController();
    const generation = ++loading.current;
    request(base, '/quiz' + query, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted || generation !== loading.current) return;
      const next = { mode: data.mode, config: data.config, revision: data.revision };
      setWorking(next); setSaved(next); setProblem(data.validation_error || '');
    }).catch((failure) => { if (!controller.signal.aborted) setProblem(failure.message); });
    return () => controller.abort();
  }, [active, base, query, draft.revision, retry, Boolean(dirty)]);

  function edit(update) {
    setNotice(''); setProblem('');
    setWorking(update);
  }
  function question(id, patch) {
    edit({ ...working, config: { ...working.config, questions: working.config.questions.map((item) =>
      item.field_id === id ? { ...item, ...patch } : item) } });
  }
  function updateExam(patch) {
    const cur = working.config.exam || {};
    const next = { ...cur, ...patch };
    const hasAny = Boolean(next.timer_seconds || next.max_attempts || next.retry_policy ||
      next.pass_threshold != null || next.randomize_questions || next.randomize_options || next.draw_count);
    edit({ ...working, config: { ...working.config, exam: hasAny ? next : undefined } });
  }
  async function saveToBank(field, rule) {
    setBankBusy(true); setBankMsg('');
    try {
      await request(entityRoot, '/question-bank' + query, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: field.label,
          field,
          quiz_rule: rule || undefined,
          tags: rule?.tags || [],
          difficulty: rule?.difficulty || '',
          visibility: 'UNIT',
        }),
      });
      setBankMsg(`"${field.label}" disimpan ke Bank Soal unit.`);
      const d = await request(entityRoot, '/question-bank' + query);
      setBankItems(d.items || []);
    } catch (err) {
      setBankMsg('Gagal menyimpan ke Bank Soal: ' + err.message);
    } finally {
      setBankBusy(false);
    }
  }
  async function importBankItem(itemId) {
    setBankBusy(true); setBankMsg('');
    try {
      await request(base, '/import-bank' + query, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: draft.revision, item_ids: [itemId] }),
      });
      setBankMsg('Soal berhasil disalin dari Bank Soal dengan ID baru.');
      await onReload();
    } catch (err) {
      setBankMsg('Gagal mengimpor dari Bank Soal: ' + err.message);
    } finally {
      setBankBusy(false);
    }
  }
  async function save() {
    // Gunakan revisi saat panel dimuat. Konflik mempertahankan nilai lokal.
    if (working.revision !== draft.revision) {
      setProblem('Revisi berubah. Tinjau pengaturan lokal sebelum memuat versi terbaru.');
      return;
    }
    const accepted = await onSave({ mode: working.mode, config: working.config });
    if (accepted) {
      setWorking(null); setSaved(null); setRetry((value) => value + 1);
      setNotice('Pengaturan kuis tersimpan.');
    }
  }
  async function performDiscard() {
    setConfirmDiscard(false);
    if (!await onReload()) return;
    setWorking(null); setSaved(null); setProblem(''); setNotice('');
    setRetry((value) => value + 1);
  }
  function discard() {
    if (!dirty) { performDiscard(); return; }
    setConfirmDiscard(true);
  }
  const removed = working?.config.questions.filter((item) => !draft.fields.some((field) => field.id === item.field_id)) || [];
  return <section className="editor-setting quiz-panel" aria-label="Pengaturan kuis">
    <h2>Kuis dan penilaian</h2>
    {(problem || saveError) && <p role="alert" className="error">{problem || saveError}</p>}
    {notice && <p role="status">{notice}</p>}
    {!working && !problem && <p role="status">Memuat pengaturan kuis…</p>}
    {working && <fieldset disabled={blocked}>
      <label className="checkbox-label"><input type="checkbox" checked={working.mode === 'QUIZ'}
        onChange={(event) => edit({ ...working, mode: event.target.checked ? 'QUIZ' : 'FORM' })} />Buat sebagai kuis</label>
      {working.mode !== 'QUIZ' && <label>Mode nonkuis<Select2 value={working.mode}
        onChange={(event) => edit({ ...working, mode: event.target.value })}>
        <option value="FORM">Formulir</option><option value="SURVEY">Survei</option>
      </Select2></label>}
      {working.mode === 'QUIZ' && <>
        <label>Pelepasan nilai<Select2 value={working.config.release_policy}
          onChange={(event) => edit({ ...working, config: { ...working.config, release_policy: event.target.value } })}>
          <option value="MANUAL">Pemilik melepas nilai setelah ditinjau</option>
          <option value="WHEN_GRADED">Setelah semua pertanyaan selesai dinilai</option>
        </Select2></label>
        <fieldset className="quiz-visibility"><legend>Informasi peserta setelah nilai dilepas</legend>
          {Object.entries(labels).map(([key, label]) => <label className="checkbox-label" key={key}>
            <input type="checkbox" checked={working.config.visibility[key]} onChange={(event) =>
              edit({ ...working, config: { ...working.config, visibility: { ...working.config.visibility, [key]: event.target.checked } } })} />{label}
          </label>)}
        </fieldset>
        <fieldset className="quiz-exam-settings">
          <legend>Pengaturan Ujian &amp; Paket Acak</legend>
          <div className="config-grid">
            <label>Batas waktu ujian (menit, 0 = tanpa batas)
              <input type="number" min={0} max={480} value={working.config.exam?.timer_seconds ? Math.round(working.config.exam.timer_seconds / 60) : 0}
                onChange={(e) => { const m = Math.max(0, Number(e.target.value) || 0); updateExam({ timer_seconds: m === 0 ? 0 : m * 60 }); }} />
            </label>
            <label>Batas percobaan (0 = tak terbatas)
              <input type="number" min={0} max={20} value={working.config.exam?.max_attempts || 0}
                onChange={(e) => updateExam({ max_attempts: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
            <label>Ambang kelulusan (%, kosongkan bila tanpa ambang)
              <input type="number" min={0} max={100} step="1" placeholder="Mis. 75"
                value={working.config.exam?.pass_threshold ?? ''}
                onChange={(e) => updateExam({ pass_threshold: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
            <label>Jumlah soal ditarik acak (0 = semua)
              <input type="number" min={0} max={draft.fields.length} value={working.config.exam?.draw_count || 0}
                onChange={(e) => updateExam({ draw_count: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
            <label>Kebijakan nilai pengulangan (retry)
              <Select2 value={working.config.exam?.retry_policy || ''} onChange={(e) => updateExam({ retry_policy: e.target.value || undefined })}>
                <option value="">Default (terbaru)</option>
                <option value="HIGHEST">Ambil nilai tertinggi</option>
                <option value="LATEST">Ambil nilai terbaru</option>
                <option value="AVERAGE">Rata-rata percobaan</option>
                <option value="NONE">Tidak boleh mengulang</option>
              </Select2>
            </label>
          </div>
          <label className="checkbox-label">
            <input type="checkbox" checked={Boolean(working.config.exam?.randomize_questions)}
              onChange={(e) => updateExam({ randomize_questions: e.target.checked })} />
            Acak urutan soal per percobaan (dibekukan di server saat peserta memulai)
          </label>
          <label className="checkbox-label">
            <input type="checkbox" checked={Boolean(working.config.exam?.randomize_options)}
              onChange={(e) => updateExam({ randomize_options: e.target.checked })} />
            Acak urutan opsi pilihan ganda per percobaan
          </label>
        </fieldset>
        <p>Pengaturan ini berlaku untuk respons pada versi kuis yang diterbitkan. Kelola nilai dari tab Respons.</p>
        <p role="status">Total poin {working.config.questions.reduce((total, item) => total + item.points, 0)}.</p>
        {draft.fields.map((field) => {
          const rule = working.config.questions.find((item) => item.field_id === field.id);
          return <fieldset key={field.id} className="quiz-question"><legend>{field.label}</legend>
            <label className="checkbox-label"><input type="checkbox" checked={Boolean(rule)} onChange={(event) => edit({
              ...working, config: { ...working.config, questions: event.target.checked ?
                [...working.config.questions, questionSettings(field)] : working.config.questions.filter((item) => item.field_id !== field.id) },
            })} />Nilai pertanyaan ini</label>
            {rule && <>
              <label>Metode penilaian<Select2 value={rule.strategy} onChange={(event) => {
                const next = questionSettings(field, event.target.value);
                next.points = rule.points;
                next.feedback = { general: rule.feedback.general || '' };
                question(field.id, { ...next, answer: next.answer, rubric: undefined, text_answers: next.text_answers, text_match: next.text_match });
              }}>
                <option value="MANUAL">Manual dengan rubrik</option>
                {autoType(field) && <option value="AUTO">Otomatis dengan kunci</option>}
              </Select2></label>
              <label>Poin pertanyaan<input type="number" min={1} max={1000} value={rule.points}
                onChange={(event) => question(field.id, { points: Number(event.target.value) })} /></label>
              {rule.strategy === 'AUTO' ? <AutomaticKey field={field} question={rule} change={(patch) => question(field.id, patch)} /> :
                <Rubric question={rule} change={(patch) => question(field.id, patch)} />}
              <div className="config-grid">
                <label>Tingkat kesulitan
                  <Select2 value={rule.difficulty || ''} onChange={(e) => question(field.id, { difficulty: e.target.value || undefined })}>
                    <option value="">— Opsional —</option>
                    <option value="EASY">Mudah (EASY)</option>
                    <option value="MEDIUM">Sedang (MEDIUM)</option>
                    <option value="HARD">Sulit (HARD)</option>
                  </Select2>
                </label>
                <label>Tag soal (pisahkan koma)
                  <input type="text" placeholder="mis. pelayanan, regulasi" value={(rule.tags || []).join(', ')}
                    onChange={(e) => {
                      const tags = e.target.value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8);
                      question(field.id, { tags: tags.length ? tags : undefined });
                    }} />
                </label>
              </div>
              <Feedback question={rule} change={(patch) => question(field.id, patch)} />
              <button type="button" className="secondary" disabled={bankBusy} onClick={() => saveToBank(field, rule)}>
                Simpan soal ini ke Bank Soal
              </button>
            </>}
          </fieldset>;
        })}
        <details className="quiz-bank-box">
          <summary>Bank Soal Berizin ({bankItems.length} soal tersedia)</summary>
          {bankMsg && <p role="status">{bankMsg}</p>}
          {bankItems.length === 0 ? <p className="muted">Belum ada soal tersimpan di Bank Soal lingkup ini.</p> : (
            <ul className="quiz-bank-list">
              {bankItems.map((it) => (
                <li key={it.id} className="quiz-bank-item">
                  <div>
                    <strong>{it.title}</strong>
                    <small>{it.field?.type}{it.difficulty ? ` · ${it.difficulty}` : ''}{it.tags?.length ? ` · #${it.tags.join(' #')}` : ''}</small>
                  </div>
                  <button type="button" className="secondary" disabled={bankBusy || dirty} onClick={() => importBankItem(it.id)}>
                    Impor ke draf
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>
      </>}
      {removed.map((rule) => <div className="quiz-question" key={rule.field_id}>
        <p>Pengaturan merujuk pertanyaan yang telah dihapus.</p>
        <button type="button" className="secondary" onClick={() => edit({ ...working, config: { ...working.config,
          questions: working.config.questions.filter((item) => item.field_id !== rule.field_id) } })}>Hapus pengaturan pertanyaan lama</button>
      </div>)}
      <button type="button" disabled={!dirty} onClick={save}>Simpan pengaturan kuis</button>
    </fieldset>}
    <button type="button" className="secondary" disabled={blocked && !saveError} onClick={discard}>Muat ulang pengaturan kuis</button>
    {confirmDiscard && (
      <ConfirmDialog
        title="Muat ulang pengaturan kuis?"
        message="Perubahan pengaturan kuis lokal yang belum disimpan akan diganti dengan versi server."
        confirmLabel="Muat ulang"
        danger
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={performDiscard}
      />
    )}
  </section>;
}

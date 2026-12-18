import { Select2 } from './Select2';
import React, { useEffect, useState } from 'react';
import { answerLabel } from '../fields/answerLabel';

// Panel Penilaian Per Soal (R5.1): memungkinkan pemilik atau penilai menilai
// seluruh jawaban peserta untuk satu pertanyaan tertentu secara batch + audit.
export function QuestionGradingPanel({ api, version, fields = [], onGraded }) {
  const [selectedField, setSelectedField] = useState('');
  const [data, setData] = useState(null);
  const [draftScores, setDraftScores] = useState({});
  const [correctReleased, setCorrectReleased] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!selectedField && fields.length > 0) setSelectedField(fields[0].id);
  }, [fields]);

  useEffect(() => {
    if (!selectedField) return;
    let alive = true;
    setLoading(true); setError(''); setNotice(''); setDraftScores({});
    api('question-answers', { version: Number(version) || 0, field_id: selectedField })
      .then((res) => { if (alive) setData(res); })
      .catch((err) => { if (alive) { setData(null); setError(err.message); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [api, version, selectedField, reload]);

  const changedItems = Object.entries(draftScores).filter(([, v]) => v.points !== '' && v.points !== undefined);
  const hasReleasedChange = changedItems.some(([respId]) => data?.items?.find((it) => it.response_id === respId)?.released);

  async function saveBatch() {
    if (!changedItems.length || saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const items = changedItems.map(([response_id, v]) => {
        const row = data.items.find((it) => it.response_id === response_id);
        return {
          response_id,
          revision: row?.grade_revision ?? 0,
          points: Number(v.points),
          feedback: v.feedback ?? row?.feedback ?? '',
        };
      });
      const res = await api('grade-question', {
        field_id: selectedField,
        request_id: crypto.randomUUID(),
        correct_released: correctReleased,
        items,
      });
      setNotice(`${res.updated_count} jawaban peserta berhasil dinilai pada pertanyaan ini.`);
      setDraftScores({});
      setReload((n) => n + 1);
      onGraded?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="r5-question-grading" aria-label="Penilaian kuis per soal">
      <div className="r5-qg-header">
        <label>
          Pilih pertanyaan yang dinilai
          <Select2 value={selectedField} onChange={(e) => setSelectedField(e.target.value)}>
            <option value="">— Pilih pertanyaan —</option>
            {fields.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </Select2>
        </label>
        {data && (
          <div className="r5-qg-meta">
            <span>Versi {data.version}</span>
            <span>Maksimal {data.maximum} poin</span>
            <span>{data.strategy === 'MANUAL' ? 'Penilaian Manual' : 'Auto-grade (dapat dikoreksi)'}</span>
          </div>
        )}
      </div>

      {loading && <p role="status">Memuat jawaban peserta untuk soal terpilih…</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="p3-feedback">{notice}</p>}

      {data && !loading && (
        data.items.length === 0 ? (
          <p className="muted">Belum ada jawaban peserta untuk pertanyaan ini pada versi {data.version}.</p>
        ) : (
          <>
            <div className="r5-qg-list">
              {data.items.map((row, idx) => {
                const edit = draftScores[row.response_id];
                const curPoints = edit ? edit.points : (row.points ?? '');
                const curFeedback = edit ? edit.feedback : (row.feedback ?? '');
                return (
                  <article key={row.response_id} className="r5-qg-row">
                    <div className="r5-qg-answer">
                      <div className="r5-qg-row-head">
                        <strong>Peserta #{idx + 1} · {row.response_id.slice(0, 8)}</strong>
                        <span className={'r5-status-chip ' + (row.points === null ? 'is-pending' : 'is-graded')}>
                          {row.points === null ? 'Belum dinilai' : `${row.points} / ${row.maximum} poin`}
                          {row.released ? ' · Dilepas' : ''}
                        </span>
                      </div>
                      <p className="r5-qg-answer-text">{answerLabel(data.field, row.answer)}</p>
                    </div>
                    <div className="r5-qg-inputs">
                      <label>
                        Poin (0–{row.maximum})
                        <input
                          type="number"
                          min={0}
                          max={row.maximum}
                          step="0.5"
                          value={curPoints}
                          onChange={(e) => setDraftScores((prev) => ({
                            ...prev,
                            [row.response_id]: { points: e.target.value, feedback: curFeedback },
                          }))}
                        />
                      </label>
                      <label>
                        Umpan balik
                        <input
                          type="text"
                          maxLength={500}
                          placeholder="Catatan opsional untuk peserta"
                          value={curFeedback}
                          onChange={(e) => setDraftScores((prev) => ({
                            ...prev,
                            [row.response_id]: { points: curPoints, feedback: e.target.value },
                          }))}
                        />
                      </label>
                    </div>
                  </article>
                );
              })}
            </div>
            {hasReleasedChange && (
              <label className="checkbox-label">
                <input type="checkbox" checked={correctReleased} onChange={(e) => setCorrectReleased(e.target.checked)} />
                Konfirmasi koreksi atas nilai yang sudah dilepas (tercatat sebagai revisi baru).
              </label>
            )}
            <div className="draft-actions">
              <button type="button" disabled={saving || changedItems.length === 0} onClick={saveBatch}>
                {saving ? 'Menyimpan…' : `Simpan nilai per soal (${changedItems.length})`}
              </button>
            </div>
          </>
        )
      )}
    </section>
  );
}

import React, { useEffect, useState } from 'react';
import { QrCodeCanvas } from './QrCodeCanvas';
import { answerLabel } from '../fields/answerLabel';

const labels = { PENDING_MANUAL: 'Jawaban menunggu penilaian', HELD: 'Nilai belum dilepas', NOT_GRADED: 'Jawaban belum dinilai' };
export function ParticipantResult({ formID, access, fields = [] }) {
  const [result, setResult] = useState(null), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setError(''); setResult(null);
    fetch('/api/respond/forms/' + formID + '/result', { method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(access), signal: controller.signal })
      .then(async (response) => { const data = await response.json(); if (!response.ok) throw Error(data.message || 'Hasil belum tersedia.'); return data; })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [formID, access, refresh]);
  const cert = result?.certificate;
  return <section className="participant-result" aria-label="Hasil kuis"><h2>Hasil kuis Anda</h2>
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Memeriksa pelepasan nilai…</p>}
    {result && result.status !== 'RELEASED' && <p>{labels[result.status] || 'Hasil belum tersedia.'}. Anda dapat memeriksa kembali menggunakan tautan hasil pribadi Anda.</p>}
    {result?.status === 'RELEASED' && <><p className="result-available">Hasil telah tersedia sesuai pengaturan pemilik.</p>
      {result.score !== undefined && <p className="participant-score">
        {result.maximum ? <><strong>{result.score}</strong> / {result.maximum} poin{result.percentage !== undefined ? ` (${result.percentage}%)` : ''}</> : 'Tidak ada pertanyaan berpoin pada kuis ini.'}
        {result.passed !== undefined && (
          <span className={'r5-pass-badge ' + (result.passed ? 'is-pass' : 'is-fail')}>
            {result.passed ? 'LULUS' : 'BELUM LULUS'}{result.pass_threshold !== undefined ? ` (ambang ${result.pass_threshold}%)` : ''}
          </span>
        )}
      </p>}
      {cert && (
        <div className="r7-cert-box" role="region" aria-label="Sertifikat kelulusan">
          <div>
            <h3>Sertifikat Kelulusan ({cert.status === 'ACTIVE' ? 'Aktif' : 'Dicabut'})</h3>
            <p>Nomor: <code>{cert.certificate_number}</code> · {cert.recipient_label}</p>
            <p className="muted">{cert.score_summary}</p>
            <div className="draft-actions no-print">
              <a className="button-link secondary" href={'/verify/' + cert.verify_code} target="_blank" rel="noreferrer">Buka verifikasi publik</a>
              <button type="button" className="secondary" onClick={() => window.print()}>Cetak sertifikat</button>
            </div>
          </div>
          <QrCodeCanvas value={window.location.origin + '/verify/' + cert.verify_code} label="QR Verifikasi Sertifikat" cell={4} className="r7-cert-qr" />
        </div>
      )}
      {result.items?.map((item) => { const field = (result.fields || fields).find((entry) => entry.id === item.field_id); return <article key={item.field_id}>
        <h3>{field?.label || 'Pertanyaan'}</h3>
        {item.points !== undefined && <p>{item.points} / {item.maximum} poin</p>}
        {item.incorrect !== undefined && <p>{item.incorrect ? 'Jawaban belum mendapat poin penuh.' : 'Jawaban mendapat poin penuh.'}</p>}
        {item.feedback && <p>{item.feedback}</p>}
        {item.correct_answers && <p>Jawaban yang diterima: {item.correct_answers.join('; ')}</p>}
        {item.correct_answer !== undefined && <p>Jawaban yang tepat: {answerLabel(field, item.correct_answer)}</p>}
      </article>; })}
    </>}
    <button type="button" className="secondary" onClick={() => setRefresh((value) => value + 1)}>Periksa hasil terbaru</button>
  </section>;
}

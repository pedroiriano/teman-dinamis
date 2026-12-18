import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

// Halaman verifikasi QR Sertifikat publik minimal (R7.2 / U13).
// Tidak membuka sesi IAM dan hanya menampilkan informasi minimal non-PII.
export function VerifyCertificatePage({ code }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    fetch('/api/respond/certificates/verify/' + encodeURIComponent(code), { credentials: 'omit', cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Sertifikat tidak ditemukan.');
        return body;
      })
      .then((body) => { if (alive) setData(body); })
      .catch((err) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [code]);

  return (
    <main className="respondent-page r7-verify-page">
      <section className="draft-preview r7-verify-card" aria-label="Verifikasi sertifikat Teman Dinamis">
        <div className="r7-verify-brand">
          <Icon name="shield" size={22} />
          <h1>Verifikasi Sertifikat Digital</h1>
        </div>
        {!data && !error && <p role="status">Memeriksa keabsahan sertifikat pada ledger server…</p>}
        {error && <div className="r7-verify-status is-invalid" role="alert"><strong>Tidak Terverifikasi</strong><p>{error}</p></div>}
        {data && (
          <>
            <div className={'r7-verify-status ' + (data.valid ? 'is-valid' : 'is-revoked')} role="status">
              <strong>{data.valid ? 'SAH & AKTIF' : 'DICABUT (REVOKED)'}</strong>
              <p>{data.valid ? 'Sertifikat tercatat aktif pada ledger resmi Teman Dinamis.' : `Sertifikat ini telah dicabut${data.revoke_reason ? ': ' + data.revoke_reason : '.'}`}</p>
            </div>
            <dl className="pdp-notice-dl">
              <div><dt>Nomor Sertifikat</dt><dd><code>{data.certificate_number}</code></dd></div>
              <div><dt>Penerima</dt><dd>{data.recipient_label}</dd></div>
              <div><dt>Kegiatan / Kuis</dt><dd>{data.form_title}</dd></div>
              <div><dt>Ringkasan Capaian</dt><dd>{data.score_summary}</dd></div>
              <div><dt>Tanggal Terbit</dt><dd>{new Date(data.issued_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB</dd></div>
              {data.revoked_at && <div><dt>Tanggal Dicabut</dt><dd>{new Date(data.revoked_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB</dd></div>}
            </dl>
            <p className="muted">Halaman verifikasi ini hanya menampilkan metadata sertifikat minimal tanpa Data Pribadi (NIK/NIP/email/jawaban).</p>
          </>
        )}
      </section>
    </main>
  );
}

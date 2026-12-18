import React, { useMemo } from 'react';
import { ParticipantResult } from './ParticipantResult';
import { Icon } from './Icon';

// Kemampuan hasil berada di fragmen URL: tidak dikirim ke gateway/referrer.
// Halaman ini tidak membuka sesi IAM dan API tetap memvalidasi kemampuan privat.
export function PublicResultPage({ formID }) {
  const access = useMemo(() => ({ access_token: new URLSearchParams(location.hash.slice(1)).get('access') || '' }), []);
  return <main className="respondent-layout">
    <a className="respondent-brand" href="/" aria-label="Teman Dinamis — halaman utama">
      <img src="/brand/teman-dinamis-icon.svg" alt="" width="38" height="38" />Teman Dinamis
    </a>
    <section className="draft-preview"><h1>Hasil kuis pribadi</h1>
      <p className="respondent-intro">Nilai dan rincian ditampilkan sesuai kebijakan pemilik pada versi kuis yang Anda kerjakan. Simpan tautan ini secara pribadi.</p>
      {access.access_token ? <ParticipantResult formID={formID} access={access} /> : <p role="alert">Buka tautan hasil pribadi yang diberikan setelah mengirim jawaban.</p>}
    </section>
    <footer className="respondent-footer" aria-label="Informasi halaman hasil">
      <div className="respondent-footer-info">
        <strong><Icon name="shield" size={14} /> Pemerintah Kota Depok · Teman Dinamis</strong>
        <p>Jaga kerahasiaan tautan hasil pribadi Anda.</p>
      </div>
    </footer>
  </main>;
}

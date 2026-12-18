import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { WorkspaceDialog } from './WorkspaceDialog';
import { Icon } from './Icon';
import { ShortLinkEditor } from './ShortLinkEditor';
import { ParticipantLinks } from './ParticipantLinks';
import { ParticipantQR } from './ParticipantQR';

export function SharePanel({ base, query, formID, close, publish }) {
  const [state, setState] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [shortOpen, setShortOpen] = useState(false);
  const [participantOpen, setParticipantOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    request(base, '/workflow' + query, { signal: controller.signal }).then(async ({ workflow }) => {
      const version = workflow.effective_version ? await request(base, '/versions/' + workflow.effective_version + query, { signal: controller.signal }) : null;
      if (!controller.signal.aborted) setState({ workflow, version });
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [base, query]);
  const publicURL = location.origin + '/f/' + formID;
  const embed = '<iframe src="' + publicURL + '?embed=1" title="Formulir Teman Dinamis" width="100%" height="720" loading="lazy" referrerpolicy="no-referrer" style="border:0"></iframe>';
  const params = new URLSearchParams(location.hash.slice(1)); params.delete('preview'); params.set('page', 'grading'); params.set('draft', formID);
  const gradingURL = location.origin + '/#' + params;
  const active = state?.workflow.effective_status === 'PUBLISHED' && !state.workflow.pending;
  const publicMode = state?.version?.snapshot?.settings?.access_mode === 'PUBLIC';
  const tokenMode = state?.version?.snapshot?.settings?.access_mode === 'TOKEN';
  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); setNotice(label + ' disalin.'); }
    catch { setNotice('Belum dapat menyalin otomatis. Pilih teks di bawah dan salin secara manual.'); }
  }
  return <WorkspaceDialog title="Bagikan formulir" onClose={close}>
    <p>Bagikan tautan untuk pengisi. Akses pengelolaan dan penilaian tetap memerlukan akun serta izin yang sesuai.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {!state && !error && <p role="status">Memeriksa versi dan status efektif…</p>}
    {state && <>
      {!active && <div className="share-state"><h3>Formulir belum siap dibagikan</h3><p>Terbitkan formulir dan tunggu status efektif terbit sebelum mengundang pengisi.</p>
        <button type="button" onClick={() => { close(); publish(); }}>Atur publikasi</button></div>}
      {active && !publicMode && !tokenMode && <p role="status">Akses peserta melalui SSO menunggu penyedia identitas.</p>}
      {active && publicMode && <section className="share-public"><h3>Tautan pengisian</h3>
        <label>Tautan responden<input readOnly value={publicURL} onFocus={(event) => event.target.select()} /></label>
        <div className="draft-actions"><button type="button" onClick={() => copy(publicURL, 'Tautan')}><Icon name="copy" />Salin tautan</button>
          <a className="button-link secondary" href={publicURL} target="_blank" rel="noopener noreferrer">Buka formulir</a></div>
        <ParticipantQR url={publicURL} />
        <details name="share-panels" onToggle={(event) => setShortOpen(event.currentTarget.open)}><summary>Kelola tautan singkat</summary>
          {shortOpen && <ShortLinkEditor base={base} query={query} title={state.version?.snapshot?.title} />}</details>
        <details name="share-panels"><summary>Sematkan di situs web (embed)</summary><p>Embed hanya bekerja pada situs asal dan domain yang Anda izinkan pada pengaturan publikasi versi aktif. Halaman pengelola tetap terlindungi.</p>
          <p>Domain tambahan aktif: {(state.version?.snapshot?.settings?.embed_origins || []).join(', ') || 'Belum ditambahkan'}.</p>
          <button type="button" className="secondary" onClick={() => { close(); publish(); }}>Kelola domain embed</button>
          <label>Kode embed<textarea readOnly rows={4} value={embed} onFocus={(event) => event.target.select()} /></label>
          <button type="button" className="secondary" onClick={() => copy(embed, 'Kode embed')}>Salin kode embed</button></details>
      </section>}
      {active && (publicMode || tokenMode) && <details name="share-panels" open={tokenMode || participantOpen} onToggle={(event) => setParticipantOpen(event.currentTarget.open)}>
        <summary>{tokenMode ? 'Kelola undangan peserta' : 'Tautan dengan isian awal'}</summary>
        {(tokenMode || participantOpen) && <ParticipantLinks base={base} query={query} publicURL={publicURL} version={state.version} />}
      </details>}
      <details name="share-panels"><summary>Tautan untuk penilai yang ditugaskan</summary><p>Tautan ini tidak memberi izin baru. Tambahkan akun sebagai Penilai melalui Kelola akses terlebih dahulu.</p>
        <label>Tautan penilaian<input readOnly value={gradingURL} onFocus={(event) => event.target.select()} /></label>
        <button type="button" className="secondary" onClick={() => copy(gradingURL, 'Tautan penilaian')}>Salin tautan penilaian</button></details>
    </>}
    {notice && <p role="status">{notice}</p>}
  </WorkspaceDialog>;
}

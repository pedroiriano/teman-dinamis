import { AttachmentContext } from './AttachmentDropzone';
import React, { useEffect, useRef, useState } from 'react';
import { FlatPreview } from './FormPreview';
import { ParticipantResult } from './ParticipantResult';
import { EditorMediaContext } from './LayoutMedia';
import { ThemeHeader } from './ThemeHeader';
import { themeAttributes } from '../fields/theme';
import { SectionPreview } from './SectionPreview';
import { Icon } from './Icon';
import { PDP_CLASS_LABELS, PDP_CLASS_SPECIFIC, PDP_LEGAL_BASIS_LABELS } from '../fields/pdp';
import { clearLocalDraft, loadLocalDraft, purgeAllPdpLocalDrafts, saveLocalDraft, SYNC_STATES } from '../api/offlinePdpStore';

async function respondentRequest(path, body, signal) {
  const timeout = AbortSignal.timeout(20000);
  const response = await fetch('/api/respond' + path, { credentials: 'omit', cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.message || 'Layanan belum dapat memastikan hasil pengiriman.'),
    { status: response.status, code: data.code, fields: data.fields });
  return data;
}

function canRetry(error) {
  return !error.status || error.status === 429 || error.status >= 500;
}

function requestMessage(error) {
  if (error.name === 'TimeoutError' || !error.status) return 'Koneksi ke server belum berhasil. Periksa koneksi dan coba lagi.';
  return error.message;
}

// URL responden tidak membuka sesi IAM. Tiket dan jawaban hanya berada di
// memori tab; kegagalan ambigu mengunci intent sampai retry memperoleh hasil.
export function RespondentPage({ formID }) {
  const [link] = useState(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    return { token: params.get('token'), prefill: params.get('prefill'), edit: params.get('edit') };
  });
  const [snapshot, setSnapshot] = useState(null);
  const [openRetry, setOpenRetry] = useState(0);
  const [problem, setProblem] = useState(null);
  const [intent, setIntent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [attachmentsBusy, setAttachmentsBusy] = useState(0);
  const [receipt, setReceipt] = useState(null);
  const [receiptAccess, setReceiptAccess] = useState(null);
  const [editToken, setEditToken] = useState('');
  const [editedAt, setEditedAt] = useState(null);
  const [copiedID, setCopiedID] = useState(false);
  const [pdpConsent, setPdpConsent] = useState(false);
  const [pdpConsentError, setPdpConsentError] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [localState, setLocalState] = useState('');
  const [syncState, setSyncState] = useState('');
  const [restoredDraft, setRestoredDraft] = useState(null);
  const [examAttempt, setExamAttempt] = useState(null);
  const [examError, setExamError] = useState(null);
  const [examRetry, setExamRetry] = useState(0);
  const [remainingSec, setRemainingSec] = useState(null);
  const summary = useRef(null);
  const nameInput = useRef(null);
  const emailInput = useRef(null);
  // Legacy email-only versions and PDP field types have no privacy notice in old snapshots but need identical offline protection.
  const hasPdpFieldType = Boolean(snapshot?.form?.fields?.some((f) => ['signature', 'address', 'gps_location', 'audio'].includes(f.type)));
  const hasPdp = Boolean(snapshot?.pdp_notice?.has_pdp_fields || snapshot?.collect_name || snapshot?.collect_email || hasPdpFieldType);
  const pdpConsentRef = useRef(null);
  const sending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setProblem(null);
    // Browser menukar fragmen secara langsung. Fragmen dihapus dari riwayat
    // dan kredensial tetap dalam memori tab untuk percobaan ulang.
    if ((link.token || link.prefill || link.edit) && location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    const path = '/forms/' + formID;
    const open = link.edit ? respondentRequest(path + '/edit-session', { edit_token: link.edit }, controller.signal) :
      link.token || link.prefill ? respondentRequest(path + '/access', { token: link.token || '', prefill: link.prefill || '' }, controller.signal) :
        respondentRequest(path, undefined, controller.signal);
    open.then((data) => { if (!controller.signal.aborted) setSnapshot(data); })
      .catch((error) => { if (!controller.signal.aborted) setProblem(error); });
    return () => controller.abort();
  }, [formID, link, openRetry]);
  // R5.2: Mulai atau lanjutkan sesi ujian otoritatif di server saat mode QUIZ memiliki pengaturan ujian.
  const examNeedsAttempt = Boolean(
    !link.edit && snapshot?.form?.mode === 'QUIZ' && snapshot?.form?.exam && (
      snapshot.form.exam.timer_seconds > 0 || snapshot.form.exam.max_attempts > 0 ||
      snapshot.form.exam.draw_count > 0 || snapshot.form.exam.randomize_questions || snapshot.form.exam.randomize_options
    ),
  );
  useEffect(() => {
    if (!examNeedsAttempt || !snapshot?.ticket || receipt) return;
    const controller = new AbortController();
    setExamError(null);
    const sessKeyStorage = `td-exam-session:${formID}:v${snapshot.version}`;
    let savedSession = '';
    try { savedSession = sessionStorage.getItem(sessKeyStorage) || ''; } catch {}
    respondentRequest('/forms/' + formID + '/attempt', {
      ticket: snapshot.ticket,
      ...(savedSession && { session_key: savedSession }),
    }, controller.signal).then((att) => {
      if (controller.signal.aborted) return;
      setExamAttempt(att);
      if (att.session_key) {
        try { sessionStorage.setItem(sessKeyStorage, att.session_key); } catch {}
      }
      if (typeof att.remaining_seconds === 'number') setRemainingSec(att.remaining_seconds);
    }).catch((err) => {
      if (!controller.signal.aborted) setExamError(err);
    });
    return () => controller.abort();
  }, [examNeedsAttempt, formID, snapshot?.ticket, snapshot?.version, examRetry, receipt]);
  useEffect(() => {
    if (!examAttempt?.deadline_at || receipt) return;
    const deadlineMs = Date.parse(examAttempt.deadline_at);
    const skewMs = examAttempt.server_now ? Date.parse(examAttempt.server_now) - Date.now() : 0;
    const tick = () => {
      const rem = Math.max(0, Math.floor((deadlineMs - (Date.now() + skewMs)) / 1000));
      setRemainingSec(rem);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [examAttempt?.deadline_at, examAttempt?.server_now, receipt]);
  // R7.3: Pulihkan progres lokal lintas sesi (khusus non-PDP) dengan pemeriksaan versi & token.
  const tokenFingerprint = link.token ? 'tok:' + link.token.slice(0, 8) : link.edit ? 'edit:' + link.edit.slice(0, 8) : 'public';
  useEffect(() => {
    if (!snapshot || link.edit || receipt) return;
    let alive = true;
    loadLocalDraft(formID, {
      hasPdpFields: hasPdp,
      expectedVersion: snapshot.version,
      expectedVersionHash: snapshot.version_hash,
      tokenFingerprint,
    }).then((saved) => {
      if (!alive || !saved) return;
      setRestoredDraft(saved);
      setSyncState(saved.syncState);
      if (saved.versionConflict) {
        setLocalState(`Versi formulir telah berubah (progres lokal v${saved.version} → versi aktif v${snapshot.version}). Tinjau ulang jawaban sebelum mengirim atau hapus progres lokal.`);
      } else {
        setLocalState('Progres lokal dipulihkan dari perangkat ini (belum diterima server).');
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [snapshot?.version, snapshot?.version_hash, hasPdp, formID, link.edit, receipt, tokenFingerprint]);
  useEffect(() => { if (problem || receipt) summary.current?.focus(); }, [problem, receipt]);
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onHide = () => {
      // Kebijakan perangkat bersama P3.2/R7.3: bersihkan sisa PDP lokal saat tab ditutup/ditinggalkan.
      if (hasPdp) {
        purgeAllPdpLocalDrafts();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pagehide', onHide);
    };
  }, [hasPdp]);
  async function send(body) {
    if (sending.current) return;
    const saveMeta = {
      hasPdpFields: hasPdp,
      version: snapshot?.version || 0,
      versionHash: snapshot?.version_hash || '',
      tokenFingerprint,
      requestId: body.request_id,
    };
    async function keepForRetry() {
      // The exact request, including the idempotency key, stays in this tab only.
      const backup = await saveLocalDraft(formID, body.answers, saveMeta).catch(() => ({ saved: false }));
      setSyncState(backup.saved ? SYNC_STATES.LOCAL_SAVED : SYNC_STATES.TAB_ONLY);
      setLocalState(backup.saved && !hasPdp
        ? 'Isian tersimpan lokal di browser. Kirim ulang saat koneksi pulih.'
        : 'Isian tersedia untuk dikirim ulang dari tab ini. Biarkan tab tetap terbuka.');
    }
    sending.current = true;
    setBusy(true); setProblem(null); setIntent(body); setLocalState(''); setSyncState(SYNC_STATES.SYNCING);
    try {
      if (!navigator.onLine) {
        await keepForRetry();
        return;
      }
      const data = await respondentRequest('/forms/' + formID + (link.edit ? '/edit' : '/responses'), body);
      setReceipt(data.receipt);
      setSyncState(SYNC_STATES.SERVER_ACCEPTED);
      setRestoredDraft(null);
      setEditedAt(data.edited_at || null);
      setEditToken(data.edit_token || link.edit || '');
      if (!link.edit) setReceiptAccess(data.result_access_token ? { access_token: data.result_access_token } : { ticket: body.ticket, request_id: body.request_id });
      setIntent(null);
      await clearLocalDraft(formID);
      if (hasPdp) await purgeAllPdpLocalDrafts();
    }
    catch (error) {
      setProblem(error);
      if (canRetry(error)) {
        await keepForRetry();
      } else if (error.code === 'VERSION_CHANGED') {
        setSyncState(SYNC_STATES.VERSION_CONFLICT);
        setLocalState('Versi formulir telah diperbarui oleh pemilik. Muat ulang versi terbaru sebelum mengirim jawaban.');
        setIntent(null);
      } else {
        // Token dicabut, akses ditolak, formulir ditutup, atau sesi berakhir: bersihkan sisa draf lokal
        // agar kredensial/jawaban tertunda tidak tertinggal di perangkat.
        const terminalAccessError = [403, 404, 410].includes(error.status)
          || ['INVITATION_INVALID', 'INVITATION_USED', 'ACCESS_MODE_UNAVAILABLE', 'CLOSED', 'ENDED', 'TICKET_EXPIRED'].includes(error.code);
        if (terminalAccessError) {
          await clearLocalDraft(formID);
          if (hasPdp) await purgeAllPdpLocalDrafts();
          setLocalState('');
        }
        setSyncState('');
        setIntent(null);
      }
    } finally { sending.current = false; setBusy(false); }
  }
  function submit(answers) {
    if (busy || intent || attachmentsBusy > 0 || (examNeedsAttempt && !examAttempt)) return;
    if (link.edit) {
      send({ edit_token: link.edit, revision: snapshot.revision, request_id: crypto.randomUUID(), answers: structuredClone(answers) });
      return;
    }
    if (snapshot.collect_name) {
      const input = nameInput.current;
      input.setCustomValidity(input.value.trim() ? '' : 'Isi nama lengkap.');
      if (!input.reportValidity()) return;
    }
    if (snapshot.collect_email && !emailInput.current.reportValidity()) return;
    if (snapshot.pdp_notice?.has_pdp_fields) {
      if (!pdpConsent) {
        setPdpConsentError('Anda wajib menyetujui Pemberitahuan Pelindungan Data Pribadi sebelum mengirim jawaban.');
        pdpConsentRef.current?.focus();
        pdpConsentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      setPdpConsentError('');
    }
    send({ ticket: snapshot.ticket, request_id: crypto.randomUUID(), version: snapshot.version,
      version_hash: snapshot.version_hash, answers: structuredClone(answers),
      ...(examAttempt?.attempt_token && { attempt_token: examAttempt.attempt_token }),
      ...(snapshot.collect_name && { name: nameInput.current.value.trim() }),
      ...(snapshot.collect_email && { email: emailInput.current.value.trim() }),
      ...(snapshot.pdp_notice?.has_pdp_fields && {
        pdp_consent_accepted: true,
        pdp_notice_hash: snapshot.pdp_notice.notice_hash,
      }) });
  }
  const orderedFields = React.useMemo(() => {
    const raw = snapshot?.form?.fields || [];
    if (!examAttempt?.question_order?.length) return raw;
    const byId = new Map(raw.map((f) => [f.id, f]));
    return examAttempt.question_order.map((fid) => {
      const f = byId.get(fid);
      if (!f) return null;
      const optOrder = examAttempt.option_orders?.[fid];
      if (!optOrder?.length || !Array.isArray(f.options)) return f;
      const optMap = new Map(f.options.map((o) => [o.id, o]));
      return { ...f, options: optOrder.map((oid) => optMap.get(oid)).filter(Boolean) };
    }).filter(Boolean);
  }, [snapshot?.form?.fields, examAttempt]);
  const draft = snapshot && { ...snapshot.form, fields: orderedFields, metadata: { description: snapshot.form.description,
    layout: examAttempt?.question_order?.length ? null : snapshot.form.layout, mode: snapshot.form.mode, theme: snapshot.form.theme } };
  const embedded = new URLSearchParams(location.search).get('embed') === '1';
  const editURL = '/f/' + formID + '#edit=' + encodeURIComponent(editToken);
  const mediaTicket = snapshot?.media_ticket || (snapshot?.access_mode === 'TOKEN' ? snapshot.ticket : null);
  return <main className={'respondent-layout' + (embedded ? ' is-embedded' : '')} {...themeAttributes(snapshot?.form.theme)}>
    <a className="respondent-brand" href="/" aria-label="Teman Dinamis — halaman utama">
      <img src="/brand/teman-dinamis-icon.svg" alt="" width="40" height="40" />Teman Dinamis</a>
    {receipt ? <section className="draft-preview receipt" aria-label="Tanda terima">
      <h1 tabIndex={-1} ref={summary}>{editedAt ? 'Perubahan jawaban telah disimpan' : 'Jawaban telah diterima'}</h1>
      <p>Simpan tanda terima ini sebagai bukti pengiriman.</p>
      <dl><dt>Nomor tanda terima</dt><dd>{receipt.id}</dd><dt>Versi formulir</dt><dd>{receipt.version}</dd>
        <dt>Waktu diterima</dt><dd>{new Date(receipt.received_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB</dd>
        {editedAt && <><dt>Terakhir disunting</dt><dd>{new Date(editedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB</dd></>}</dl>
      <div className="receipt-actions">
        <button type="button" onClick={() => window.print()}>Cetak / Simpan PDF</button>
        <button type="button" className="secondary" onClick={() => {
          navigator.clipboard?.writeText(receipt.id).then(() => { setCopiedID(true); setTimeout(() => setCopiedID(false), 2500); }).catch(() => {});
        }}>{copiedID ? 'Nomor disalin' : 'Salin nomor tanda terima'}</button>
        <button type="button" className="secondary" onClick={() => {
          const url = URL.createObjectURL(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }));
          const dl = document.createElement('a'); dl.href = url; dl.download = 'tanda-terima-' + receipt.id + '.json'; dl.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}>Unduh JSON (teknis)</button>
      </div>
      <p>Nomor ini tidak memberikan akses membaca jawaban.</p>
      {editToken && <p><a href={editURL} target="_blank" rel="noopener noreferrer">Buka dan simpan tautan edit pribadi</a><br />
        <small>Simpan untuk diri sendiri. Tautan ini memberi akses membaca dan menyunting respons sesuai jadwal formulir.</small></p>}
      {receiptAccess?.access_token && <p><a target="_blank" rel="noopener noreferrer" href={'/result/' + formID + '#access=' + encodeURIComponent(receiptAccess.access_token)}>Buka dan simpan tautan hasil pribadi</a><br /><small>Jaga kerahasiaan tautan ini. Berlaku sampai {new Date(receipt.retry_until).toLocaleString('id-ID')}; siapa pun yang memilikinya dapat melihat hasil yang sudah dilepas.</small></p>}
      {snapshot?.form.mode === 'QUIZ' && receiptAccess && <ParticipantResult formID={formID} access={receiptAccess} fields={snapshot.form.fields} />}
    </section> : <>
      {problem && <section className="respondent-errors" role="alert" tabIndex={-1} ref={summary} aria-label="Hasil pengiriman">
        <h2>{snapshot ? 'Pengiriman belum selesai' : 'Formulir belum dapat dibuka'}</h2><p>{requestMessage(problem)}</p>
        {!snapshot && canRetry(problem) && <button type="button" className="secondary" disabled={!isOnline}
          onClick={() => setOpenRetry((value) => value + 1)}>Coba buka kembali</button>}
        {snapshot && !['INVITATION_INVALID', 'INVITATION_USED', 'ACCESS_MODE_UNAVAILABLE', 'CLOSED', 'ENDED'].includes(problem.code) && (
          <p>Isian tetap tersedia pada tab ini. Jangan tutup tab sebelum hasil dipastikan.</p>
        )}
        {!link.edit && ['VERSION_CHANGED', 'TICKET_EXPIRED'].includes(problem.code) && (
          <div className="draft-actions">
            <button type="button" className="secondary" disabled={!isOnline} onClick={() => {
              setProblem(null);
              setSyncState('');
              setLocalState('');
              setOpenRetry((value) => value + 1);
            }}>Muat ulang versi terbaru</button>
            {!link.token && <a href={'/f/' + formID} target="_blank" rel="noopener noreferrer">
              Buka formulir terbaru di tab baru</a>}
          </div>
        )}
        {link.edit && problem.code === 'EDIT_CONFLICT' && <p><a href={'/f/' + formID + '#edit=' + encodeURIComponent(link.edit)}
          target="_blank" rel="noopener noreferrer">Buka respons terbaru di tab baru</a></p>}
        {problem.fields && <ul>{Object.keys(problem.fields).filter((id) => snapshot?.form.fields.some((field) => field.id === id)).map((id) =>
          <li key={id}><a href={'#respond-entry-' + id} onClick={() => document.getElementById('respond-entry-' + id)?.focus()}>
            {snapshot.form.fields.find((field) => field.id === id)?.label}: {problem.fields[id]}</a></li>)}</ul>}
      </section>}
      {!snapshot && !problem && <p role="status">Memuat formulir…</p>}
      {snapshot && <EditorMediaContext.Provider value={{ url: (asset) => '/api/forms/published-media/' + formID + '/' + asset,
        ticket: mediaTicket, ticketHeader: snapshot.media_ticket ? 'X-Edit-Media-Ticket' : 'X-Intake-Ticket' }}>
      <section className="draft-preview" aria-label="Formulir responden">
        <ThemeHeader theme={draft.metadata.theme} />
        <h1 className="form-theme-header">{draft.title}</h1>
        {draft.metadata.description && <p className="respondent-desc">{draft.metadata.description}</p>}
        {draft.metadata.mode === 'QUIZ' && <p className="respondent-meta-note">Kuis · Nilai mengikuti pengaturan dan pelepasan oleh pemilik.</p>}
        {examNeedsAttempt && !examAttempt && !examError && <p role="status">Menyiapkan sesi kuis…</p>}
        {examError && <div className="respondent-errors">
          <p role="alert">Sesi kuis belum dapat dimulai. {requestMessage(examError)}</p>
          {canRetry(examError) && <button type="button" className="secondary" disabled={!isOnline}
            onClick={() => setExamRetry((value) => value + 1)}>Coba mulai sesi kuis lagi</button>}
        </div>}
        {examAttempt && (
          <div className={'r5-exam-bar' + (remainingSec === 0 ? ' is-expired' : remainingSec != null && remainingSec <= 60 ? ' is-urgent' : '')}>
            <span role="status">
              <strong>Percobaan {examAttempt.attempt_number}{examAttempt.max_attempts > 0 ? ` dari ${examAttempt.max_attempts}` : ''}</strong>
              {examAttempt.resumed ? ' · Melanjutkan paket tersimpan' : ''}
            </span>
            {remainingSec !== null && (
              <span className="r5-exam-timer">
                <Icon name="clock" size={15} />{' '}
                {remainingSec === 0 ? 'Waktu habis (jam server)' : `Sisa waktu ${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(remainingSec % 60).padStart(2, '0')}`}
              </span>
            )}
            {remainingSec === 0 && <span className="visually-hidden" role="alert">Waktu kuis habis.</span>}
          </div>
        )}
        <p className="respondent-intro">{link.edit ? 'Sunting jawaban lalu pilih Simpan jawaban. Lampiran dan tanda tangan yang sudah dikirim tetap terikat pada respons.'
          : 'Isian bertanda wajib harus diisi. Jawaban dikirim hanya setelah Anda memilih Kirim jawaban.'}</p>
        {snapshot.prefill_unavailable && <p role="status">Isian awal sudah tidak tersedia. Anda dapat mengisi formulir seperti biasa.</p>}
        {link.prefill && snapshot.initial_answers && <p role="status">Isian awal dapat Anda ubah sebelum mengirim.</p>}
        {!link.edit && snapshot.pdp_notice?.has_pdp_fields && (
          <section className={'pdp-privacy-notice ' + (snapshot.pdp_notice.highest_class === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')}
            aria-label="Pemberitahuan Pelindungan Data Pribadi">
            <div className="pdp-notice-head">
              <h2><Icon name="shield" size={18} /> Pemberitahuan Pelindungan Data Pribadi</h2>
              <span className={'pdp-badge ' + (snapshot.pdp_notice.highest_class === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')}>
                {PDP_CLASS_LABELS[snapshot.pdp_notice.highest_class] || snapshot.pdp_notice.highest_class}
              </span>
            </div>
            <p className="pdp-notice-lead">Formulir ini mengumpulkan Data Pribadi sesuai ketentuan <strong>UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi</strong>. Mohon baca informasi berikut sebelum mengisi:</p>
            <dl className="pdp-notice-dl">
              <div><dt>Pengendali Data</dt><dd>{snapshot.pdp_notice.controller_unit_label || 'Pemerintah Kota Depok'}</dd></div>
              <div><dt>Tujuan Pengumpulan</dt><dd>{snapshot.pdp_notice.purpose}</dd></div>
              <div><dt>Dasar Pemrosesan</dt><dd>{PDP_LEGAL_BASIS_LABELS[snapshot.pdp_notice.legal_basis] || snapshot.pdp_notice.legal_basis}</dd></div>
              {Array.isArray(snapshot.pdp_notice.categories) && snapshot.pdp_notice.categories.length > 0 && (
                <div><dt>Kategori Data Pribadi</dt><dd>{snapshot.pdp_notice.categories.join(', ')}</dd></div>
              )}
              <div><dt>Masa Retensi</dt><dd>{snapshot.pdp_notice.retention_days} hari sejak penerimaan jawaban</dd></div>
              <div><dt>Perlindungan Teknis</dt><dd>Data pribadi dilindungi enkripsi tingkat field (AES-256-GCM)</dd></div>
              <div><dt>Kontak Privasi / PPID</dt><dd>{snapshot.pdp_notice.privacy_contact}</dd></div>
            </dl>
            <label className={'checkbox-label pdp-consent-box' + (pdpConsentError ? ' has-error' : '')}>
              <input ref={pdpConsentRef} type="checkbox" checked={pdpConsent} required
                onChange={(e) => { setPdpConsent(e.target.checked); if (e.target.checked) setPdpConsentError(''); }} />
              <span>Saya telah membaca Pemberitahuan Pelindungan Data Pribadi di atas dan secara sadar menyetujui pemrosesan data pribadi saya untuk tujuan tersebut.</span>
            </label>
            {pdpConsentError && <p role="alert" className="error">{pdpConsentError}</p>}
          </section>
        )}
        <AttachmentContext.Provider value={{ base: '/api/respond/forms/' + formID + '/attachments', enabled: snapshot.capabilities?.uploads, signature: snapshot.capabilities?.signature,
          ticket: snapshot.ticket, maxBytes: snapshot.attachment_max_bytes, busy: attachmentsBusy > 0,
          onBusy: (change) => setAttachmentsBusy((current) => Math.max(0, current + change)) }}>
        <fieldset className="respondent-fields" disabled={busy || Boolean(intent) || (examNeedsAttempt && !examAttempt) || remainingSec === 0}>
          {(snapshot.collect_name || snapshot.collect_email) && <fieldset className="respondent-identity">
            <legend>Identitas peserta</legend>
            {snapshot.collect_name && <label>Nama lengkap (wajib)<input ref={nameInput} required maxLength={120}
              autoComplete="name" onChange={(event) => event.target.setCustomValidity('')} /></label>}
            {snapshot.collect_email && <label>Email (wajib)<input ref={emailInput} type="email" required maxLength={254} autoComplete="email" />
              <small>Email akan dicatat tanpa verifikasi.</small></label>}
          </fieldset>}
          {draft.metadata.layout ? <SectionPreview layout={draft.metadata.layout} fields={draft.fields} idPrefix="respond"
            isQuiz={draft.metadata.mode === 'QUIZ'} initialAnswers={snapshot.initial_answers || restoredDraft?.answers} editing={Boolean(link.edit)} onComplete={submit} serverErrors={problem?.fields} /> :
            <FlatPreview draft={draft} active idPrefix="respond" initialAnswers={snapshot.initial_answers || restoredDraft?.answers} editing={Boolean(link.edit)}
              onComplete={submit} serverErrors={problem?.fields} />}
        </fieldset>
        </AttachmentContext.Provider>
        {attachmentsBusy > 0 && <p role="status" className="receipt-attachment-wait">Menunggu unggahan lampiran selesai sebelum jawaban dapat dikirim…</p>}
        {(!isOnline || localState) && (
          <div className="offline-pdp-banner" role="status" aria-live="polite">
            <p>
              <strong>{!isOnline ? 'Koneksi terputus' : syncState === SYNC_STATES.LOCAL_SAVED && !hasPdp
                ? 'Tersimpan lokal (belum diterima server)' : 'Pengiriman belum terkonfirmasi'}</strong>
              {' — '}
              {localState || 'Jawaban belum dikirim ke server. Pastikan koneksi pulih sebelum menekan Kirim jawaban.'}
            </p>
            <div className="offline-pdp-actions">
              {intent && !busy && (
                <button type="button" className="respondent-submit-btn" disabled={!isOnline} onClick={() => send(intent)}>
                  {isOnline ? 'Kirim ulang ke server' : 'Menunggu koneksi…'}
                </button>
              )}
              <button type="button" className="secondary" onClick={async () => {
                await clearLocalDraft(formID);
                await purgeAllPdpLocalDrafts();
                setIntent(null);
                setLocalState('');
              }}>Bersihkan data lokal</button>
            </div>
          </div>
        )}
        {busy && <p role="status">Memastikan jawaban tersimpan di server…</p>}
        {intent && !busy && !localState && <button type="button" className="respondent-submit-btn" onClick={() => send(intent)}>Coba kirim ulang permintaan yang sama</button>}
      </section></EditorMediaContext.Provider>}
    </>}
    <footer className="respondent-footer" aria-label="Informasi formulir">
      <div className="respondent-footer-info">
        <strong><Icon name="shield" size={14} /> Pemerintah Kota Depok · Teman Dinamis</strong>
        <p>Jangan masukkan kata sandi atau kunci autentikasi dalam jawaban.</p>
      </div>
      {!embedded && (
        <button
          type="button"
          className="back-to-top-btn respondent-back-top"
          aria-label="Kembali ke atas formulir"
          onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
        >
          <span>Ke atas</span>
          <span className="back-to-top-icon" aria-hidden="true"><Icon name="arrowUp" size={15} /></span>
        </button>
      )}
    </footer>
  </main>;
}

import { Select2 } from './Select2';
import React, { useEffect, useRef, useState } from 'react';
import { request } from '../api/http';
import { EmbedOriginEditor } from './EmbedOriginEditor';
import { FormPreview } from './FormPreview';
import { ConfirmDialog, showToast } from './ConfirmDialog';
import { WorkspaceDialog } from './WorkspaceDialog';
import { instantToWall, wallToInstant } from '../fields/publication-time';
import { presentDifference } from '../fields/version-diff';
import { Icon } from './Icon';
import { DataTable } from './DataTable';
import { PDP_CLASS_LABELS, PDP_CLASS_SPECIFIC, PDP_DECLARATION_FIELD_LABELS } from '../fields/pdp';

function evaluatePublishPdpGate(workflow) {
  const assessment = workflow?.pdp_assessment;
  const caps = workflow?.pdp_capabilities || {};
  const hasPDP = Boolean(assessment?.has_pdp_fields);
  const missingCaps = [];
  if (hasPDP) {
    for (const req of assessment.required_capabilities || []) {
      if (req === 'pdp:collect:general' && !caps.collect_general) missingCaps.push(req);
      if (req === 'pdp:collect:specific' && !caps.collect_specific) missingCaps.push(req);
    }
  }
  const missingDecl = assessment?.missing_declaration || [];
  const declarationComplete = !hasPDP || Boolean(assessment?.declaration_complete);
  return {
    hasPDP,
    assessment,
    missingCaps,
    missingDecl,
    declarationComplete,
    blocked: hasPDP && (missingCaps.length > 0 || !declarationComplete),
  };
}

function PdpComplianceChecklist({ gate, confirmed, onConfirmChange, onOpenPdpSettings }) {
  if (!gate.hasPDP) return null;
  const { assessment, missingCaps, missingDecl, declarationComplete } = gate;
  const categories = Array.from(new Set(
    (assessment.findings || []).filter((f) => !f.overridden).map((f) => f.category_label),
  ));
  return (
    <section className={'pdp-publish-checklist ' + (assessment.highest_class === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')}
      aria-label="Checklist Kepatuhan PDP">
      <h4><Icon name="shield" size={16} /> Checklist Kepatuhan UU PDP</h4>
      <p>
        Formulir ini memuat <strong>{PDP_CLASS_LABELS[assessment.highest_class] || assessment.highest_class}</strong>
        {categories.length > 0 ? ': ' + categories.join(', ') + '.' : '.'}
      </p>
      <ul className="pdp-checklist-items">
        <li className={missingCaps.length === 0 ? 'is-ok' : 'is-fail'}>
          {missingCaps.length === 0
            ? '✓ Kewenangan peran/unit memenuhi syarat pengumpulan PDP.'
            : '✕ Kewenangan unit belum memenuhi: ' + missingCaps.join(', ') + '. Hapus pertanyaan PDP atau minta admin entitas menambahkan izin melalui peran kustom.'}
        </li>
        <li className={declarationComplete ? 'is-ok' : 'is-fail'}>
          {declarationComplete
            ? '✓ Deklarasi kepatuhan PDP (tujuan, dasar pemrosesan, retensi, kontak PPID) sudah lengkap.'
            : '✕ Deklarasi PDP belum lengkap: ' + missingDecl.map((k) => PDP_DECLARATION_FIELD_LABELS[k] || k).join(', ') + '.'}
        </li>
      </ul>
      {!declarationComplete && onOpenPdpSettings && (
        <button type="button" className="secondary" onClick={onOpenPdpSettings}>
          Lengkapi Deklarasi PDP
        </button>
      )}
      {missingCaps.length === 0 && declarationComplete && (
        <label className="checkbox-label pdp-ack-check">
          <input type="checkbox" checked={confirmed} onChange={(e) => onConfirmChange(e.target.checked)} />
          <span>Saya memastikan pengumpulan Data Pribadi pada formulir ini telah meminimalkan data dan sesuai kewenangan unit kerja.</span>
        </label>
      )}
    </section>
  );
}

const labels = { DRAFT: 'Draf', PUBLISHED: 'Terbit', CLOSED: 'Ditutup', ARCHIVED: 'Diarsipkan' };
const accessLabels = { PUBLIC: 'Publik (tautan terbuka)', TOKEN: 'Terbatas (token undangan)', SSO: 'SSO (menunggu IdP)' };
const actionLabels = { publish: 'Terbitkan versi', close: 'Tutup formulir',
  reopen: 'Buka kembali', archive: 'Arsipkan formulir' };
const actionDetails = {
  publish: 'Versi immutable baru akan dibuat dari revisi draf terakhir dan dikirim ke mesin penerimaan.',
  close: 'Formulir tidak lagi menerima jawaban baru sampai Anda membukanya kembali.',
  reopen: 'Formulir akan kembali menerima jawaban sesuai jadwal dan kuota yang berlaku.',
  archive: 'Arsip mengakhiri penyuntingan formulir. Riwayat dan data terdahulu tetap tersimpan.',
};

function PublicationPanelView({ draft, entity, unit, draftDirty, identityOnly, onDirty, onArchived, onWorkflowChange, onOpenPdpSettings }) {
  const base = '/api/forms/entities/' + entity + '/drafts/' + draft.id;
  const query = '?' + new URLSearchParams({ unit });
  const [w, setW] = useState(null);
  const [pdpAck, setPdpAck] = useState(false);
  const [settings, setSettings] = useState(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const settingsBaseRevision = useRef(null);
  const retry = useRef(null);
  const latestRevision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [message, setMessageValue] = useState('');
  const [messageKind, setMessageKind] = useState('error');
  function setMessage(value) { setMessageKind('error'); setMessageValue(value); }
  function announce(value) { setMessageKind('status'); setMessageValue(value); }
  const [versions, setVersions] = useState([]);
  const [cursor, setCursor] = useState(0);
  const [previous, setPrevious] = useState([]);
  const [next, setNext] = useState(0);
  const [selected, setSelected] = useState(null);
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('2');
  const [differences, setDifferences] = useState(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => { onDirty(settingsDirty); return () => onDirty(false); }, [settingsDirty, onDirty]);
  function adopt(state) {
    // Respons polling yang lebih lama tidak boleh menimpa hasil simpan.
    if (state.revision < latestRevision.current) return;
    latestRevision.current = state.revision;
    setW((prev) => ({
      ...state,
      pdp_assessment: state.pdp_assessment ?? prev?.pdp_assessment,
      pdp_capabilities: state.pdp_capabilities ?? prev?.pdp_capabilities,
    }));
    onWorkflowChange?.(state);
    onArchived((state.owner_confirmation_required ? state.effective_status : state.desired_status) === 'ARCHIVED');
    if (settingsBaseRevision.current === null) setSettings(state.settings);
  }
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      request(base, '/workflow' + query, { signal: controller.signal }),
      request(base, '/versions' + query + (cursor ? '&before=' + cursor : ''), { signal: controller.signal }),
    ]).then(([state, page]) => {
      if (controller.signal.aborted) return;
      adopt({ ...state.workflow, pdp_assessment: state.pdp_assessment, pdp_capabilities: state.pdp_capabilities });
      setVersions(page.items); setNext(page.next_cursor);
    }).catch((error) => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [base, query, draft.revision, cursor, refresh]);
  useEffect(() => {
    if (!w?.pending) return;
    const interval = setInterval(() => {
      request(base, '/workflow' + query)
        .then((data) => adopt({ ...data.workflow, pdp_assessment: data.pdp_assessment, pdp_capabilities: data.pdp_capabilities }))
        .catch((error) => setMessage(error.message));
    }, 5000);
    return () => clearInterval(interval);
  }, [w?.pending, base, query]);

  function edit(patch) {
    settingsBaseRevision.current ??= w.revision;
    setSettingsDirty(true);
    setSettings({ ...settings, ...patch });
  }
  async function act(action, confirmed = false) {
    if (draftDirty) { setMessage('Simpan perubahan draf sebelum menjalankan tindakan publikasi.'); return; }
    if (action !== 'configure' && settingsDirty) { setMessage('Simpan pengaturan publikasi terlebih dahulu.'); return; }
    if (action !== 'configure' && !confirmed) { setPendingAction(action); return; }
    setPendingAction(null);
    setBusy(true); setMessage('');
    const intent = { draft_revision: draft.revision, ...(action === 'configure' ? { settings } : {}) };
    const intentKey = JSON.stringify([action, intent]);
    if (retry.current?.key !== intentKey) {
      retry.current = { key: intentKey, body: { ...intent,
        revision: action === 'configure' ? settingsBaseRevision.current ?? w.revision : w.revision,
        request_id: crypto.randomUUID() } };
    }
    try {
      const data = await request(base, '/workflow/' + action + query, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retry.current.body) });
      retry.current = null;
      settingsBaseRevision.current = null;
      setSettingsDirty(false); adopt(data.workflow);
      setCursor(0); setPrevious([]); setRefresh((value) => value + 1);
      const okMsg = action === 'configure' ? 'Pengaturan publikasi berhasil disimpan.' : actionLabels[action] + ' berhasil dikirim.';
      announce(okMsg);
      showToast(okMsg);
    } catch (error) {
      if (error.status >= 400 && error.status < 500) retry.current = null;
      setMessage(error.status === 409 && action === 'configure'
        ? 'Pengaturan tersimpan telah berubah. Salin perubahan lokal jika diperlukan, lalu batalkan edit dan perbarui status sebelum menyunting lagi.'
        : error.message);
    }
    finally { setBusy(false); }
  }
  async function previewVersion(version) {
    try { setSelected(await request(base, '/versions/' + version + query)); }
    catch (error) { setMessage(error.message); }
  }
  async function compare() {
    try {
      const [result, left, right] = await Promise.all([
        request(base, '/compare' + query + '&from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to)),
        request(base, '/versions/' + encodeURIComponent(from) + query),
        request(base, '/versions/' + encodeURIComponent(to) + query),
      ]);
      setDifferences(result.differences.map((difference) => presentDifference(difference, left.snapshot, right.snapshot)));
    }
    catch (error) { setMessage(error.message); }
  }
  function wall(value) { try { return instantToWall(value, settings.timezone); } catch { return ''; } }
  function dateChange(key, value) {
    try { edit({ [key]: wallToInstant(value, settings.timezone) }); setMessage(''); }
    catch (error) { setMessage(error.message); }
  }
  const held = w?.owner_confirmation_required;
  const editableStatus = held ? w?.effective_status : w?.desired_status;
  const waiting = w?.pending && !held;
  const pdpGate = evaluatePublishPdpGate(w);
  useEffect(() => { setPdpAck(false); }, [draft.revision]);
  return <section className="publication-panel" aria-label={identityOnly ? 'Identitas peserta' : 'Publikasi'}>
    <h3>{identityOnly ? 'Identitas peserta' : 'Publikasi'}</h3>
    {!w && <p role="status">Memuat status publikasi…</p>}
    {w && settings && identityOnly && <>
      <p>Atur identitas yang harus diisi pada formulir biasa atau kuis. Perubahan berlaku setelah versi baru terbit.</p>
      {settingsDirty && <p role="status">Ada perubahan pengaturan yang belum disimpan.</p>}
      {draftDirty && <p>Simpan perubahan draf untuk melanjutkan.</p>}
      <fieldset disabled={busy || draftDirty || editableStatus === 'ARCHIVED'} className="publication-settings">
        <legend>Identitas yang wajib diisi</legend>
        <label className="checkbox-label"><input type="checkbox" checked={Boolean(settings.collect_name)}
          onChange={(event) => edit({ collect_name: event.target.checked })} />Nama wajib</label>
        <label className="checkbox-label"><input type="checkbox" checked={Boolean(settings.collect_email)}
          onChange={(event) => edit({ collect_email: event.target.checked })} />Email wajib</label>
        <p>Email diperiksa formatnya. Kepemilikan alamat tidak diverifikasi.</p>
        <button type="button" disabled={!settingsDirty} onClick={() => act('configure')}>Simpan pengaturan identitas</button>
      </fieldset>
      {(settings.collect_name || settings.collect_email) && <p>Nama dan email adalah data pribadi. Lengkapi{' '}
        <button type="button" className="secondary" onClick={onOpenPdpSettings}>Kepatuhan PDP</button> sebelum menerbitkan.</p>}
    </>}
    {w && settings && !identityOnly && <>
      {w.effective_status === 'PUBLISHED' && <p><a href={'/f/' + draft.id} target="_blank" rel="noopener noreferrer">Buka halaman responden</a>
        {' '}· Kelola undangan dan tautan isian awal melalui Bagikan.</p>}
      <p>Kode formulir: <strong>{w.code}</strong></p>
      <div className="publication-status" role="status">
        <p>Draf kerja · revisi {draft.revision}</p>
        <p>Status efektif: <strong>{labels[w.effective_status]}</strong>{w.effective_version ? ' · versi ' + w.effective_version : ''}</p>
        {held && <p className="pending-state">Perintah publikasi lama ditahan. Pilih tindakan publikasi yang sesuai untuk menggantinya.</p>}
        {waiting && <p className="pending-state">Transisi tertunda: {labels[w.desired_status]}{w.desired_version ? ' · versi ' + w.desired_version : ''}.
          Menunggu konfirmasi mesin penerimaan. {w.delivery?.attempts ? 'Percobaan ' + w.delivery.attempts + '.' : 'Belum dikirim.'}
          {w.delivery?.error ? ' Pengiriman belum berhasil; perintah tetap tersimpan untuk percobaan berikutnya.' : ''}</p>}
      </div>
      <details name="publication-panels"><summary>Pengaturan publikasi</summary>
        {settingsDirty && <p role="status">Pengaturan publikasi belum disimpan.</p>}
        {draftDirty && <p>Simpan perubahan draf sebelum menyunting pengaturan publikasi.</p>}
        <fieldset disabled={busy || draftDirty || editableStatus === 'ARCHIVED'} className="publication-settings">
          <legend>Akses, jadwal dan kebijakan</legend>
          <label htmlFor="publication-mode">Mode akses</label>
          <Select2 id="publication-mode" value={settings.access_mode} onChange={(event) => edit({ access_mode: event.target.value,
            indexable: event.target.value === 'PUBLIC' ? settings.indexable : false, sso_provider: undefined })}>
            <option value="PUBLIC">Publik</option><option value="TOKEN">Token</option><option value="SSO">SSO</option>
          </Select2>
          <label className="checkbox-label"><input type="checkbox" checked={settings.indexable} disabled={settings.access_mode !== 'PUBLIC'}
            onChange={(event) => edit({ indexable: event.target.checked })} />Izinkan pengindeksan mesin pencari</label>
          {settings.access_mode === 'SSO' && <label>Identitas provider SSO (konfigurasi)<input maxLength={100} value={settings.sso_provider || ''}
            onChange={(event) => edit({ sso_provider: event.target.value })} /></label>}
          {settings.access_mode === 'SSO' && <p>Integrasi SSO menunggu penyedia identitas.</p>}
          <label className="checkbox-label"><input type="checkbox" checked={Boolean(settings.allow_response_edit)}
            disabled={draft.metadata?.mode === 'QUIZ'} onChange={(event) => edit({ allow_response_edit: event.target.checked })} />Izinkan peserta menyunting respons melalui tautan pribadi</label>
          {draft.metadata?.mode === 'QUIZ' && <p>Edit respons tersedia untuk formulir dan survei.</p>}
          <label>Zona waktu IANA<input value={settings.timezone} onChange={(event) => edit({ timezone: event.target.value })} /></label>
          <label>Mulai penerimaan<input type="datetime-local" value={wall(settings.starts_at)}
            onChange={(event) => dateChange('starts_at', event.target.value)} /></label>
          <label>Akhir penerimaan<input type="datetime-local" value={wall(settings.ends_at)}
            onChange={(event) => dateChange('ends_at', event.target.value)} /></label>
          <label>Kuota respons (kosong berarti tanpa batas)<input type="number" min={1} max={1000000000} value={settings.quota ?? ''}
            onChange={(event) => edit({ quota: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>
          <EmbedOriginEditor origins={settings.embed_origins || []} onChange={(embed_origins) => edit({ embed_origins })} />
          <button type="button" disabled={busy || draftDirty} onClick={() => act('configure')}>Simpan pengaturan publikasi</button>
        </fieldset>
      </details>
      {settingsDirty && <button type="button" className="secondary" disabled={busy} onClick={() => {
        settingsBaseRevision.current = null; retry.current = null; setSettingsDirty(false); setSettings(w.settings);
      }}>Batalkan pengaturan lokal</button>}
      {editableStatus !== 'ARCHIVED' && (
        <PdpComplianceChecklist gate={pdpGate} confirmed={pdpAck} onConfirmChange={setPdpAck} onOpenPdpSettings={onOpenPdpSettings} />
      )}
      <div className="draft-actions">
        {editableStatus !== 'ARCHIVED' && <>
          <button type="button" disabled={busy || draftDirty || settingsDirty || waiting || pdpGate.blocked || (pdpGate.hasPDP && !pdpAck)} onClick={() => act('publish')}>Terbitkan versi</button>
          {editableStatus === 'PUBLISHED' && <button type="button" className="secondary" disabled={busy || draftDirty || settingsDirty} onClick={() => act('close')}>Tutup formulir</button>}
          {w.effective_status === 'CLOSED' && w.effective_version && !waiting && <button type="button" className="secondary" disabled={busy || draftDirty || settingsDirty} onClick={() => act('reopen')}>Buka kembali</button>}
          <button type="button" className="secondary" disabled={busy || draftDirty} onClick={() => act('archive')}>Arsipkan formulir</button>
        </>}
        <button type="button" className="secondary" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Perbarui status publikasi</button>
      </div>
      <h4>Versi terbit</h4>
      {versions.length === 0 && <p>Belum ada snapshot versi terbit. Riwayat revisi draf tetap terpisah.</p>}
      <ul className="draft-list">{versions.map((version) => <li key={version.id}><button type="button" className="secondary"
        onClick={() => previewVersion(version.version)}>Versi {version.version} · {version.snapshot.title}<small>Revisi sumber {version.snapshot.source_revision}</small></button></li>)}</ul>
      <div className="draft-actions">
        {!!previous.length && <button type="button" className="secondary" onClick={() => { setCursor(previous.at(-1)); setPrevious(previous.slice(0, -1)); }}>Versi lebih baru</button>}
        {!!next && <button type="button" className="secondary" onClick={() => { setPrevious([...previous, cursor]); setCursor(next); }}>Versi sebelumnya</button>}
      </div>
      {selected && <section aria-label="Snapshot versi terbit"><h4>Snapshot versi {selected.version}</h4>
        <button type="button" className="secondary" onClick={() => setSelected(null)}>Tutup snapshot versi</button>
        <FormPreview key={selected.id} draft={selected.snapshot} idPrefix={'version-' + selected.version} label={'Pratinjau versi ' + selected.version} />
      </section>}
      <details name="publication-panels"><summary>Bandingkan dua versi</summary>
        <div className="config-grid">
          <label>Versi awal<input type="number" min={1} value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>Versi pembanding<input type="number" min={1} value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div><button type="button" className="secondary" onClick={compare}>Bandingkan versi</button>
        {differences && (
          <DataTable
            label="Perbedaan versi"
            caption={differences.length + ' perubahan'}
            rows={differences}
            getKey={(d) => d.path}
            getRowLabel={(d) => d.label}
            searchable
            searchPlaceholder="Cari bagian yang berubah…"
            exportable
            exportFilename={`perbedaan-versi-${from}-vs-${to}`}
            columnToggle
            columns={[
              { key: 'label', label: 'Bagian', header: true, sortValue: (d) => d.label || '', exportValue: (d) => d.label || '', render: (d) => d.label },
              { key: 'before', label: 'Sebelum', sortValue: (d) => String(d.beforeDisplay ?? ''), exportValue: (d) => String(d.beforeDisplay ?? ''), render: (d) => d.beforeDisplay },
              { key: 'after', label: 'Sesudah', sortValue: (d) => String(d.afterDisplay ?? ''), exportValue: (d) => String(d.afterDisplay ?? ''), render: (d) => d.afterDisplay },
            ]}
          />
        )}
      </details>
    </>}
    {message && <p role={messageKind === 'error' ? 'alert' : 'status'} className={messageKind === 'error' ? 'error' : 'access'}>{message}</p>}
    {pendingAction && (
      <ConfirmDialog
        title={actionLabels[pendingAction]}
        message={actionLabels[pendingAction] + ' untuk revisi tersimpan ' + draft.revision + '?'}
        detail={actionDetails[pendingAction]}
        confirmLabel={actionLabels[pendingAction]}
        danger={pendingAction === 'archive' || pendingAction === 'close'}
        busy={busy}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => act(pendingAction, true)}
      />
    )}
  </section>;
}

export const PublicationPanel = React.memo(PublicationPanelView);

// Dialog ringkas publikasi dari navbar editor agar pemilik dapat memeriksa ringkasan
// dan langsung menerbitkan tanpa berpindah tab berulang kali.
export function QuickPublishDialog({ draft, entity, unit, draftDirty, onClose, onPublished, onAdvanced, onOpenPdpSettings, onShare }) {
  const base = '/api/forms/entities/' + entity + '/drafts/' + draft.id;
  const query = '?' + new URLSearchParams({ unit });
  const [workflow, setWorkflow] = useState(null);
  const [pdpAck, setPdpAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryPublish, setRetryPublish] = useState(false);
  const publishIntent = useRef(null);
  const pending = Boolean(workflow?.pending && !workflow?.owner_confirmation_required);

  useEffect(() => {
    const controller = new AbortController();
    request(base, '/workflow' + query, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setWorkflow({ ...data.workflow, pdp_assessment: data.pdp_assessment, pdp_capabilities: data.pdp_capabilities });
        }
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [base, query]);

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const data = await request(base, '/workflow' + query, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const state = { ...data.workflow, pdp_assessment: data.pdp_assessment, pdp_capabilities: data.pdp_capabilities };
        setWorkflow(state);
        onPublished?.(state);
        if (!state.pending || state.owner_confirmation_required) return;
      } catch {
        // Keep the last authoritative state while the delivery status is unreachable.
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 1500);
    }
    timer = setTimeout(poll, 1500);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [base, query, pending, onPublished]);

  async function publishNow() {
    if (!workflow || draftDirty) return;
    setBusy(true);
    setError('');
    // A lost HTTP response is retried with the original revision and request ID.
    publishIntent.current ??= { draft_revision: draft.revision, revision: workflow.revision, request_id: crypto.randomUUID() };
    try {
      const data = await request(base, '/workflow/publish' + query, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify(publishIntent.current),
      });
      publishIntent.current = null;
      setRetryPublish(false);
      setWorkflow((prev) => ({
        ...data.workflow,
        pdp_assessment: data.pdp_assessment ?? prev?.pdp_assessment,
        pdp_capabilities: data.pdp_capabilities ?? prev?.pdp_capabilities,
      }));
      onPublished?.(data.workflow);
      showToast('Perintah penerbitan formulir berhasil dikirim.');
    } catch (err) {
      const ambiguous = !err.status || err.status === 429 || err.status >= 500;
      if (!ambiguous) publishIntent.current = null;
      setRetryPublish(ambiguous);
      setError(ambiguous ? 'Status penerbitan belum terkonfirmasi. Coba kirim ulang perintah yang sama.' : err.message);
    } finally {
      setBusy(false);
    }
  }

  const s = workflow?.settings;
  const status = workflow?.effective_status;
  const waiting = workflow?.pending && !workflow?.owner_confirmation_required;
  const pdpGate = evaluatePublishPdpGate(workflow);
  const fieldCount = Array.isArray(draft.fields) ? draft.fields.length : 0;

  return (
    <WorkspaceDialog title="Terbitkan Formulir" className="quick-publish-dialog" onClose={() => { if (!busy) onClose(); }}>
      {!workflow && !error && <p role="status">Memuat ringkasan publikasi…</p>}
      {workflow && (
        <div className="confirm-dialog-body">
          <ul className="prepublish-checklist" aria-label="Daftar periksa kesiapan penerbitan">
            <li className={fieldCount > 0 && !draftDirty ? 'is-ok' : 'is-warn'}>
              <span>{fieldCount > 0 && !draftDirty ? '✓' : '!' }</span>
              <span>
                {draftDirty
                  ? 'Perubahan draf belum tersimpan — simpan draf terlebih dahulu.'
                  : `${fieldCount} pertanyaan siap diterbitkan (Revisi ${draft.revision}).`}
              </span>
            </li>
            <li className={!pdpGate.hasPDP || !pdpGate.blocked ? 'is-ok' : 'is-warn'}>
              <span>{!pdpGate.hasPDP || !pdpGate.blocked ? '✓' : '!'}</span>
              <span>
                {!pdpGate.hasPDP
                  ? 'Bebas Data Pribadi (PDP) — langsung siap diterbitkan.'
                  : pdpGate.blocked
                    ? <>Deklarasi atau kewenangan UU PDP belum lengkap.{onOpenPdpSettings && <> <button type="button" className="quiet-button" onClick={() => { onClose(); onOpenPdpSettings(); }}>Lengkapi Kepatuhan PDP →</button></>}</>
                    : 'Deklarasi dan kewenangan UU PDP sudah lengkap.'}
              </span>
            </li>
            <li className="is-ok">
              <span>✓</span>
              <span>Mode akses: <strong>{accessLabels[s?.access_mode] || s?.access_mode || 'Publik'}</strong>.</span>
            </li>
          </ul>
          <dl className="quick-publish-summary">
            <div><dt>Kode formulir</dt><dd>{workflow.code}</dd></div>
            <div><dt>Status efektif</dt><dd>{labels[status] || status}{workflow.effective_version ? ' · versi ' + workflow.effective_version : ''}</dd></div>
            <div><dt>Revisi draf siap terbit</dt><dd>Revisi {draft.revision}</dd></div>
            <div><dt>Mode akses</dt><dd>{accessLabels[s?.access_mode] || s?.access_mode || 'Publik'}</dd></div>
            <div><dt>Kuota respons</dt><dd>{s?.quota ? s.quota.toLocaleString('id-ID') + ' respons' : 'Tanpa batas'}</dd></div>
            <div><dt>Jadwal penerimaan</dt><dd>{s?.starts_at || s?.ends_at ? 'Terjadwal (' + (s?.timezone || 'Asia/Jakarta') + ')' : 'Langsung aktif setelah terbit'}</dd></div>
          </dl>
          {status !== 'ARCHIVED' && (
            <PdpComplianceChecklist gate={pdpGate} confirmed={pdpAck} onConfirmChange={setPdpAck} onOpenPdpSettings={onOpenPdpSettings} />
          )}
          {draftDirty && <p className="quick-publish-warn" role="status">Masih ada perubahan draf yang belum tersimpan. Tunggu status <strong>Tersimpan</strong> atau klik Simpan terlebih dahulu.</p>}
          {waiting && <p className="quick-publish-warn" role="status">Transisi penerbitan sebelumnya masih menunggu konfirmasi mesin penerimaan.</p>}
          {status === 'ARCHIVED' && <p className="quick-publish-warn">Formulir ini sudah diarsipkan sehingga tidak dapat diterbitkan lagi.</p>}
          {status === 'PUBLISHED' && (
            <p className="confirm-dialog-detail">
              Formulir sudah aktif di <a href={'/f/' + draft.id} target="_blank" rel="noopener noreferrer">Halaman Responden</a>. Menerbitkan lagi akan membuat versi baru yang immutable.
            </p>
          )}
          {error && <p role="alert" className="error">{error}</p>}
          <div className="confirm-dialog-actions">
            <button type="button" className="secondary" onClick={() => { onClose(); onAdvanced(); }}>Pengaturan lanjutan</button>
            {status === 'PUBLISHED' && onShare && <button type="button" className="secondary" onClick={() => { onClose(); onShare(); }}>Bagikan tautan</button>}
            {status !== 'ARCHIVED' && (
              <button type="button" disabled={busy || draftDirty || waiting || pdpGate.blocked || (pdpGate.hasPDP && !pdpAck)} onClick={publishNow}>
                {busy ? 'Menerbitkan…' : retryPublish ? 'Coba terbitkan lagi' : status === 'PUBLISHED' ? 'Terbitkan versi baru' : 'Terbitkan sekarang'}
              </button>
            )}
          </div>
        </div>
      )}
      {!workflow && error && <p role="alert" className="error">{error}</p>}
    </WorkspaceDialog>
  );
}

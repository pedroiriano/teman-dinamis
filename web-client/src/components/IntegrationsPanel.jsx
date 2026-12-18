import { Select2 } from './Select2';
import React, { useEffect, useState } from 'react';
import { request } from '../api/http';
import { Icon } from './Icon';

const STATUS_LABELS = {
  ACTIVE: { text: 'Aktif', tone: 'active' },
  BLOCKED_PROVIDER: { text: 'Menunggu konfigurasi penyedia', tone: 'blocked' },
  UNAVAILABLE: { text: 'Layanan belum siap', tone: 'blocked' },
};

// Panel Pengaturan -> Integrasi: menampilkan status aktual tiap integrasi,
// daftar fitur yang dibatasi demi keamanan server, serta impor Excel/CSV & lookup non-PII.
export function IntegrationsPanel({ entity, unit, draftId, fields, readOnly, onApplyOptions }) {
  const scope = '?' + new URLSearchParams({ unit });
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [lookupSources, setLookupSources] = useState([]);
  const [selectedSourceForm, setSelectedSourceForm] = useState('');
  const [selectedSourceField, setSelectedSourceField] = useState('');
  const [targetChoiceField, setTargetChoiceField] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [grants, setGrants] = useState([]);
  const [connId, setConnId] = useState('teman_belajar');
  const [connUrl, setConnUrl] = useState('');
  const [connBusy, setConnBusy] = useState(false);
  const [connMsg, setConnMsg] = useState('');

  const choiceFields = (fields || []).filter((f) => ['select_combo', 'radio_group', 'checkbox_group'].includes(f.type));

  useEffect(() => {
    if (!targetChoiceField && choiceFields.length > 0) {
      setTargetChoiceField(choiceFields[0].id);
    }
  }, [choiceFields.length]);

  useEffect(() => {
    let alive = true;
    request('/api/forms/entities/' + entity, '/integrations/status' + scope)
      .then((res) => { if (alive) setStatus(res); })
      .catch((err) => { if (alive) setStatusError(err.message); });
    request('/api/forms/entities/' + entity, '/lookup-sources' + scope)
      .then((res) => { if (alive) setLookupSources(res.items || []); })
      .catch(() => {});
    request('/api/forms/entities/' + entity, '/extensions/catalog' + scope)
      .then((res) => { if (alive) setCatalog(res.items || []); })
      .catch(() => {});
    if (draftId) {
      request(`/api/forms/entities/${entity}/drafts/${draftId}`, '/responses/connectors-list' + scope, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      }).then((res) => { if (alive) setGrants(res.items || []); }).catch(() => {});
    }
    return () => { alive = false; };
  }, [entity, unit, draftId]);

  const activeSourceForm = lookupSources.find((f) => f.id === selectedSourceForm);

  async function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !targetChoiceField) return;
    setBusy(true); setError(''); setFeedback('');
    try {
      const bytes = await file.arrayBuffer();
      const response = await fetch(`/api/forms/entities/${entity}/drafts/${draftId}/import-options${scope}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Impor berkas opsi ditolak.');
      onApplyOptions?.(targetChoiceField, data.options || []);
      setFeedback(`${data.count} opsi dari berkas ${String(data.format || '').toUpperCase()} lulus pemindaian ClamAV & penetralan formula, lalu diterapkan ke pertanyaan terpilih.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLookupPull() {
    if (!selectedSourceForm || !selectedSourceField || !targetChoiceField) return;
    setBusy(true); setError(''); setFeedback('');
    try {
      const data = await request(`/api/forms/entities/${entity}/drafts/${draftId}`, '/lookup-options' + scope, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_form_id: selectedSourceForm, source_field_id: selectedSourceField }),
      });
      if (!data.options?.length) {
        setFeedback('Formulir sumber belum memiliki nilai respons non-PII untuk kolom tersebut.');
      } else {
        onApplyOptions?.(targetChoiceField, data.options);
        setFeedback(`${data.count} nilai non-PII dari "${data.source_form_title}" (${data.source_field_label}) berhasil ditarik secara read-only.`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const rows = status ? [
    ['Rich Text Aman (Markdown)', status.rich_text],
    ['GET Data from REST APIs', status.rest_api_sources],
    ['GET Data from other Apps (Lookup non-PII)', status.cross_form_lookup],
    ['Impor Microsoft Excel (.xlsx) / CSV + ClamAV', status.excel_csv_import],
    ['Konektor Google Sheets (OAuth read-only)', status.google_sheets],
    ['Geo-Address (Reverse Geocoding)', status.geo_address],
    ['Asisten AI Indonesia', status.ai_assist],
  ] : [];

  return (
    <section className="editor-setting integrations-p3-panel" aria-labelledby="p3-int-title">
      <h2 id="p3-int-title"><Icon name="grid" size={18} /> Integrasi &amp; Ekstensi</h2>
      <p className="muted">
        Status aktual tiap integrasi berdasarkan kontrol keamanan server dan kesiapan penyedia eksternal. Fitur tanpa kredensial penyedia resmi tidak dijalankan secara simulasi.
      </p>

      {statusError && <p role="alert" className="error">{statusError}</p>}

      {rows.length > 0 && (
        <div className="p3-status-grid">
          {rows.map(([label, info]) => {
            const badge = STATUS_LABELS[info?.status] || STATUS_LABELS.UNAVAILABLE;
            return (
              <div key={label} className={'p3-status-card is-' + badge.tone}>
                <div className="p3-status-head">
                  <strong>{label}</strong>
                  <span className={'p3-status-pill is-' + badge.tone}>{badge.text}</span>
                </div>
                <p>{info?.detail || info?.reason}</p>
              </div>
            );
          })}
        </div>
      )}

      {!readOnly && choiceFields.length > 0 && (
        <div className="p3-tools-card">
          <h3>Isi Opsi Pertanyaan Pilihan (Excel/CSV &amp; Lookup Non-PII)</h3>
          <label>
            Pertanyaan pilihan tujuan
            <Select2 value={targetChoiceField} onChange={(e) => setTargetChoiceField(e.target.value)}>
              {choiceFields.map((f) => <option key={f.id} value={f.id}>{f.label} ({f.type})</option>)}
            </Select2>
          </label>

          <div className="p3-tool-row">
            <div>
              <strong>1. Impor Microsoft Excel (.xlsx) atau CSV</strong>
              <p className="muted">Kolom pertama dibaca setelah pemindaian ClamAV, penetralan formula spreadsheet, dan pemblokiran pola NIK/NIP.</p>
            </div>
            <label className="secondary p3-upload-btn">
              <Icon name="upload" size={15} /> {busy ? 'Memindai…' : 'Pilih .xlsx / .csv'}
              <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden disabled={busy} onChange={handleImportFile} />
            </label>
          </div>

          <div className="p3-tool-row is-stack">
            <div>
              <strong>2. Lookup Antar-Formulir (Read-Only, Bebas PII)</strong>
              <p className="muted">Hanya menampilkan kolom non-PII dari formulir terbit yang dapat Anda akses pada lingkup aktif.</p>
            </div>
            <div className="p3-lookup-controls">
              <Select2 aria-label="Formulir sumber lookup" value={selectedSourceForm} onChange={(e) => { setSelectedSourceForm(e.target.value); setSelectedSourceField(''); }}>
                <option value="">Pilih formulir sumber…</option>
                {lookupSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.title}{src.excluded_pii_count > 0 ? ` (${src.excluded_pii_count} kolom PII disembunyikan)` : ''}
                  </option>
                ))}
              </Select2>
              <Select2 aria-label="Kolom non-PII sumber lookup" value={selectedSourceField} disabled={!activeSourceForm} onChange={(e) => setSelectedSourceField(e.target.value)}>
                <option value="">Pilih kolom non-PII…</option>
                {(activeSourceForm?.fields || []).map((fld) => (
                  <option key={fld.id} value={fld.id}>{fld.label}</option>
                ))}
              </Select2>
              <button type="button" className="secondary" disabled={busy || !selectedSourceForm || !selectedSourceField} onClick={handleLookupPull}>
                Tarik opsi non-PII
              </button>
            </div>
          </div>

          {feedback && <p role="status" className="p3-feedback">{feedback}</p>}
          {error && <p role="alert" className="error">{error}</p>}
        </div>
      )}

      {catalog.length > 0 && (
        <div className="p3-tools-card r7-catalog-card">
          <h3>Katalog Ekstensi &amp; Konektor Terkurasi</h3>
          <p className="muted">Setiap konektor dibatasi scope minimum, bebas plaintext PII/tanda tangan, idempoten terhadap retry, dan dapat dicabut seketika.</p>
          <div className="p3-status-grid">
            {catalog.map((ext) => {
              const badge = STATUS_LABELS[ext.status] || STATUS_LABELS.UNAVAILABLE;
              return (
                <div key={ext.id} className={'p3-status-card is-' + badge.tone}>
                  <div className="p3-status-head">
                    <strong>{ext.name}</strong>
                    <span className={'p3-status-pill is-' + badge.tone}>{badge.text}</span>
                  </div>
                  <p>{ext.pii_policy}</p>
                  <small className="muted">Scope: {(ext.allowed_scopes || []).join(', ')}</small>
                  {ext.budget && <small className="muted"> · Kuota AI hari ini: {ext.budget.used_today}/{ext.budget.daily_limit}</small>}
                </div>
              );
            })}
          </div>
          {!readOnly && draftId && (
            <div className="r7-connector-grant-form">
              <strong>Tautkan Konektor pada Formulir Ini</strong>
              <div className="p3-lookup-controls">
                <Select2 aria-label="Pilih konektor terkurasi" value={connId} onChange={(e) => setConnId(e.target.value)}>
                  <option value="teman_belajar">Teman Belajar (LMS Depok)</option>
                  <option value="webhook_https">Webhook HTTPS Terotorisasi</option>
                  <option value="google_sheets">Google Sheets (memerlukan konfigurasi OAuth)</option>
                </Select2>
                <input type="url" placeholder="https://tujuan-resmi.depok.go.id/hook" value={connUrl} onChange={(e) => setConnUrl(e.target.value)} />
                <button type="button" className="secondary" disabled={connBusy} onClick={async () => {
                  setConnBusy(true); setConnMsg(''); setError('');
                  try {
                    const defaultScope = connId === 'google_sheets' ? ['sheets:append_versioned'] : ['quiz:results_summary'];
                    const created = await request(`/api/forms/entities/${entity}/drafts/${draftId}`, '/responses/connector-grant' + scope, {
                      method: 'POST', headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ connector_id: connId, scopes: defaultScope, target_url: connUrl }),
                    });
                    setGrants((prev) => [created, ...prev]);
                    setConnUrl('');
                    setConnMsg(`Grant konektor ${created.connector_id} aktif dengan scope ${created.scopes.join(', ')}.`);
                  } catch (e) { setError(e.message); }
                  finally { setConnBusy(false); }
                }}>{connBusy ? 'Menyimpan…' : 'Aktifkan grant'}</button>
              </div>
              {connMsg && <p role="status" className="p3-feedback">{connMsg}</p>}
              {grants.length > 0 && (
                <ul className="r7-grants-list">
                  {grants.map((g) => (
                    <li key={g.id}>
                      <span><strong>{g.connector_id}</strong> ({g.status}) · {g.scopes.join(', ')} {g.target_url ? '→ ' + g.target_url : ''}</span>
                      {g.status === 'ACTIVE' && (
                        <button type="button" className="secondary" disabled={connBusy} onClick={async () => {
                          setConnBusy(true); setError('');
                          try {
                            const updated = await request(`/api/forms/entities/${entity}/drafts/${draftId}`, '/responses/connector-revoke' + scope, {
                              method: 'POST', headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ grant_id: g.id, reason: 'Dicabut dari panel Pengaturan' }),
                            });
                            setGrants((prev) => prev.map((item) => item.id === g.id ? updated : item));
                          } catch (e) { setError(e.message); }
                          finally { setConnBusy(false); }
                        }}>Cabut akses</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <div className="p3-rejected-box">
        <strong>Fitur yang dibatasi demi keamanan &amp; privasi server:</strong>{' '}
        <code>NFC Reader</code>, <code>Live Tracking</code>, <code>Payment Gateway</code>, dan <code>Get Data from Database</code>.
      </div>
    </section>
  );
}

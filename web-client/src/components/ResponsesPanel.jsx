import { Select2 } from './Select2';
import { InteractiveChart } from './InteractiveChart';
import { useLiveQuery } from '../useLiveQuery';
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';
import { Icon } from './Icon';
import { FieldRenderer } from './FieldRenderer';
import { NotificationActivity } from './NotificationActivity';
import { DataTable } from './DataTable';
import { WorkspaceDialog } from './WorkspaceDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { ErrorBoundary, RouteFallback } from './ErrorBoundary';
import { answerLabel } from '../fields/answerLabel';

export { answerLabel };

const QuestionGradingPanel = lazy(() => import('./QuestionGradingPanel').then((m) => ({ default: m.QuestionGradingPanel })));
const QuizAnalyticsPanel = lazy(() => import('./QuizAnalyticsPanel').then((m) => ({ default: m.QuizAnalyticsPanel })));

const date = (value) => new Date(value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB';
const gradeLabel = (grade) => !grade ? 'Belum dinilai' : grade.status === 'PENDING_MANUAL' ? 'Menunggu penilaian' : 'Selesai dinilai';
const noop = () => {};

export function ResponsesPanel({ base, query, active = true, gradingOnly = false, isOwner = true, share, onDirty }) {
  const [mode, setMode] = useState(gradingOnly ? 'individual' : 'summary');
  const [version, setVersion] = useState(0), [versions, setVersions] = useState([]);
  const [nextVersion, setNextVersion] = useState(0), versionPageLoaded = useRef(false);
  const [fieldID, setFieldID] = useState(''), [rowID, setRowID] = useState('');
  const [summary, setSummary] = useState(null), [page, setPage] = useState(null), [record, setRecord] = useState(null);
  const [before, setBefore] = useState(''), [history, setHistory] = useState([]), [selected, setSelected] = useState('');
  const [search, setSearch] = useState(''), [refresh, setRefresh] = useState(0);
  const term = useLiveQuery(search);
  const [bucket, setBucket] = useState(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(false);
  const [edits, setEdits] = useState({}), [correctReleased, setCorrectReleased] = useState(false), [intent, setIntent] = useState(null);
  const [busy, setBusy] = useState(false), sending = useRef(false), selectedRef = useRef(selected);
  const [unmasked, setUnmasked] = useState(null);
  const visibleUnmasked = unmasked?.id === record?.id && record?.id === selected ? unmasked : null;
  const [unmaskModal, setUnmaskModal] = useState(null); // { kind: 'read' | 'export', reason: '', busy: false, error: '' }
  const [exportFormat, setExportFormat] = useState('XLSX');
  const [exportJobs, setExportJobs] = useState([]);
  const [exportBusy, setExportBusy] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [certModal, setCertModal] = useState(null);
  selectedRef.current = selected;
  useEffect(() => { setUnmasked(null); }, [selected, refresh]);
  const api = useCallback((action, body, options = {}) => request(base, '/' + (gradingOnly ? 'grading-responses' : 'responses') + '/' + action + query,
    { ...jsonBody(body), ...options }), [base, query, gradingOnly]);
  function fail(failure) {
    setError(failure.message);
    if ([401, 403].includes(failure.status)) { setSummary(null); setPage(null); setRecord(null); setEdits({}); }
  }
  useEffect(() => {
    if (!active || gradingOnly || !isOwner) return;
    const controller = new AbortController(); setLoading(true); setError('');
    api('summary', { version, field_id: mode === 'questions' ? fieldID : '', row_id: rowID }, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) { setSummary(data); setVersions((current) => [...new Map([...current, ...data.versions].map((item) => [item.version, item])).values()].sort((a,b) => b.version-a.version));
        if (!versionPageLoaded.current) { setNextVersion(data.next_version); versionPageLoaded.current = true; } } })
      .catch((failure) => { if (!controller.signal.aborted) fail(failure); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, active, gradingOnly, isOwner, version, fieldID, rowID, mode, refresh]);
  useEffect(() => {
    if (!active || !['individual', 'table'].includes(mode) || (!isOwner && !gradingOnly) || search.trim() !== term) return;
    const controller = new AbortController(); setLoading(true); setError(''); setPage(null);
    api('list', { version: gradingOnly ? 0 : version, before, q: term, ...(bucket && { bucket: bucket.filter }) }, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setPage(data); if (mode === 'individual' && !selectedRef.current && data.items.length) setSelected(data.items[0].id);
    }).catch((failure) => { if (!controller.signal.aborted) fail(failure); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, active, mode, gradingOnly, isOwner, version, before, term, search, bucket, refresh]);
  useEffect(() => {
    if (!active || !selected) return;
    const controller = new AbortController(); setRecord(null); setEdits({}); setCorrectReleased(false);
    api('read', { response_id: selected }, { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setRecord(data); })
      .catch((failure) => { if (!controller.signal.aborted) fail(failure); });
    return () => controller.abort();
  }, [api, active, selected]);

  const hasUnsavedGrade = Object.keys(edits).length > 0 || Boolean(intent);
  useEffect(() => {
    onDirty?.(hasUnsavedGrade);
    const warn = (event) => { if (hasUnsavedGrade) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload',warn);
    return () => { onDirty?.(false); window.removeEventListener('beforeunload',warn); };
  }, [hasUnsavedGrade,onDirty]);

  function resetResponsePage() { setBefore(''); setHistory([]); setSelected(''); setRecord(null); setEdits({}); }
  function filterBucket(answer) {
    resetResponsePage(); setSearch(''); setVersion(summary.question_version);
    setBucket({ label: answerLabel(field, answer), filter: { field_id: fieldID, row_id: summary.row_id || '', value: answer } });
    setMode('individual');
  }
  function chooseVersion(value) { setBucket(null); setVersion(Number(value)); setFieldID(''); setRowID(''); setBefore(''); setHistory([]); setSelected(''); setRecord(null); setSummary(null); }
  function applyMode(value) {
    if (value !== 'individual') { setBucket(null); setEdits({}); }
    setMode(value); setError('');
    if (value === 'questions' && !version && summary?.question_version) chooseVersion(summary.question_version);
  }
  function chooseMode(value) {
    if (intent) return;
    if (Object.keys(edits).length) {
      setConfirmState({
        title: 'Tinggalkan perubahan nilai?',
        message: 'Ada perubahan nilai yang belum disimpan. Pindah tampilan akan membatalkan perubahan tersebut.',
        confirmLabel: 'Tinggalkan',
        danger: true,
        onConfirm: () => { setConfirmState(null); applyMode(value); },
      });
      return;
    }
    applyMode(value);
  }
  async function changeGrade(command) {
    if (sending.current) return;
    sending.current = true; setBusy(true); setIntent(command); setError(''); setNotice('');
    try {
      const result = await api(command.action, command.body);
      setRecord((current) => ({ ...current, grade: result })); setEdits({}); setCorrectReleased(false); setIntent(null);
      setNotice(command.action === 'release' ? 'Nilai berhasil dilepas kepada peserta sesuai visibilitas versi.' : 'Revisi nilai tersimpan.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      fail(failure);
      if (failure.status && failure.status < 500 && failure.status !== 429) setIntent(null);
    } finally { sending.current = false; setBusy(false); }
  }
  function saveGrade() {
    const scores = Object.entries(edits).map(([field_id, edit]) => ({ field_id, points: Number(edit.points), feedback: edit.feedback || '' }));
    if (!scores.length || scores.some((score) => edits[score.field_id].points === '' || !Number.isFinite(score.points))) { setError('Isi nilai angka untuk pertanyaan yang diubah. Nol berarti sudah dinilai dengan 0 poin.'); return; }
    const runSave = () => changeGrade({ action: 'grade', body: { response_id: record.id, revision: record.grade.revision, request_id: crypto.randomUUID(), scores, correct_released: correctReleased } });
    if (correctReleased) {
      setConfirmState({
        title: 'Simpan koreksi nilai terlepas?',
        message: 'Simpan koreksi sebagai revisi nilai baru?',
        detail: 'Nilai yang sudah dilepas kepada peserta akan mengikuti kebijakan pelepasan pada versi ini.',
        confirmLabel: 'Simpan koreksi',
        onConfirm: () => { setConfirmState(null); runSave(); },
      });
      return;
    }
    runSave();
  }
  async function reloadGrade() {
    try { const data = await api('read', { response_id: selected }); setRecord(data); setError(''); setNotice('Dasar revisi diperbarui. Perubahan nilai lokal tetap tersedia untuk Anda tinjau.'); }
    catch (failure) { fail(failure); }
  }
  const field = summary?.fields?.find((item) => item.id === fieldID);
  const canRelease = record?.access === 'OWNER';
  const changed = Object.keys(edits).length > 0;
  const grade = record?.grade;
  if (!isOwner && !gradingOnly) return <section className="editor-setting"><h2>Respons dilindungi</h2><p>Akses Lihat/Edit tidak memberi izin membaca jawaban. Pemilik mengelola respons; akun Penilai memakai tautan penugasan khusus.</p></section>;
  return <section className="responses-workspace" aria-label={gradingOnly ? 'Ruang penilaian' : 'Pengelolaan respons'}>
    <header className="responses-heading"><div><h2>{gradingOnly ? 'Jawaban untuk dinilai' : 'Respons formulir'}</h2><p className="muted">Data berasal dari jawaban yang benar-benar diterima. Setiap jawaban terikat versi formulirnya.</p></div>
      <div className="draft-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Perbarui data</button>
        {!gradingOnly && share && <button type="button" onClick={share}><Icon name="send" />Bagikan</button>}</div></header>
    {active && isOwner && !gradingOnly && <NotificationActivity key={base + query} base={base} query={query} />}
    {gradingOnly && <div className="responses-controls"><div className="response-tabs" role="group" aria-label="Mode penilaian">
      {[['individual', 'Per peserta'], ['table', 'Tabel data'], ['grade_question', 'Per soal']].map(([key, label]) => (
        <button type="button" key={key} className="secondary" aria-pressed={mode === key} onClick={() => chooseMode(key)}>{label}</button>
      ))}</div></div>}
    {!gradingOnly && <><div className="responses-controls"><div className="response-tabs" role="group" aria-label="Tampilan respons">
      {[['summary', 'Ringkasan'], ['table', 'Tabel data'], ['questions', 'Per pertanyaan'], ['individual', 'Individual'], ['analytics', 'Analitik & Butir'], ['grade_question', 'Nilai per soal']].map(([key, label]) => <button type="button" key={key} className="secondary" aria-pressed={mode === key} onClick={() => chooseMode(key)}>{label}</button>)}</div>
      <label>Versi jawaban<Select2 value={version} onChange={(event) => chooseVersion(event.target.value)} disabled={Boolean(intent) || changed}><option value={0}>Semua versi</option>
        {versions.map((item) => <option key={item.version} value={item.version}>Versi {item.version} · {item.count} respons</option>)}</Select2></label>
      {nextVersion > 0 && <button type="button" className="secondary" onClick={async () => {
        try { const data = await api('summary', { version, version_before: nextVersion }); setVersions((current) => [...new Map([...current, ...data.versions].map((item) => [item.version, item])).values()].sort((a,b) => b.version-a.version)); setNextVersion(data.next_version); }
        catch (failure) { fail(failure); }
      }}>Versi lebih lama</button>}
      {version > 0 ? (
        <div className="draft-actions r6-export-bar">
          <a className="button-link secondary" href={base + '/responses/export' + query + '&version=' + version}>Ekspor CSV tersamar (v{version})</a>
          <Select2 aria-label="Format snapshot ekspor" value={exportFormat} onChange={(e) => setExportFormat(e.target.value)}>
            <option value="XLSX">Excel (.xlsx)</option>
            <option value="JSON">JSON (.json)</option>
            <option value="PDF">PDF Ringkasan (.pdf)</option>
            <option value="ATTENDANCE_PDF">PDF Rekap Daftar Hadir (Tanda Tangan)</option>
            <option value="CSV">CSV Snapshot (.csv)</option>
          </Select2>
          <button type="button" className="secondary" disabled={exportBusy} onClick={async () => {
            setExportBusy(true); setError(''); setNotice('');
            try {
              const job = await api('export-jobs', { version, format: exportFormat, q: term || '' });
              setExportJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)].slice(0, 6));
              setNotice(`Snapshot ${job.format} v${job.version} (${job.row_count} baris, SHA-256 ${job.sha256.slice(0, 12)}…) siap diunduh.`);
              window.location.assign(base + '/responses/export-jobs/' + job.id + '/download' + query);
            } catch (failure) { fail(failure); }
            finally { setExportBusy(false); }
          }}>{exportBusy ? 'Menyusun snapshot…' : 'Buat & Unduh Snapshot'}</button>
          <button type="button" className="secondary no-print" onClick={() => window.print()}>Cetak</button>
          {summary?.pdp_permissions?.export && (
            <button type="button" className="secondary" onClick={() => setUnmaskModal({ kind: 'export', reason: '', busy: false, error: '' })}>
              <Icon name="shield" size={15} /> Ekspor CSV PDP terbuka
            </button>
          )}
        </div>
      ) : <small className="muted">Pilih satu versi untuk ekspor CSV, Excel, JSON, atau PDF Daftar Hadir.</small>}
    </div>
    {exportJobs.length > 0 && (
      <div className="r6-export-jobs no-print" aria-label="Snapshot ekspor terbaru">
        <strong>Snapshot ekspor sesi ini:</strong>
        <ul>
          {exportJobs.map((job) => (
            <li key={job.id}>
              <span>{job.filename} ({job.row_count} baris · SHA-256 {job.sha256.slice(0, 10)})</span>
              <a className="button-link secondary" href={base + '/responses/export-jobs/' + job.id + '/download' + query}>Unduh</a>
            </li>
          ))}
        </ul>
      </div>
    )}</>}
    {error && <div className="response-error" role="alert"><p>{error}</p>{changed && <p>Perubahan nilai lokal tetap tersedia.</p>}</div>}
    {notice && <p role="status" className="response-notice">{notice}</p>}
    {loading && <p role="status">Memuat data respons…</p>}
    {mode === 'summary' && summary && <>
      <dl className="response-metrics"><div><dt>Jawaban diterima</dt><dd>{summary.total}</dd></div><div><dt>Menunggu penilaian</dt><dd>{summary.pending_manual}</dd></div>
        <div><dt>Nilai dilepas</dt><dd>{summary.released}</dd></div>{version > 0 && <div><dt>Rata-rata nilai selesai</dt><dd>{summary.average_score === null ? 'Belum ada' : Number(summary.average_score).toLocaleString('id-ID', { maximumFractionDigits: 2 })}</dd></div>}</dl>
      <p className="muted">Diperbarui {date(summary.updated_at)}. Jumlah menunggu penilaian tidak dihitung sebagai nilai nol. Saat mengimpor CSV ke spreadsheet, pilih format teks untuk NIK atau kode berawalan nol.</p>
      {!summary.total && <div className="responses-empty"><Icon name="chart" size={40} /><h3>Belum ada jawaban diterima</h3><p>Terbitkan formulir dan bagikan tautannya kepada peserta.</p></div>}
      {!!summary.versions.length && (
        <DataTable
          label="Jawaban menurut versi"
          caption="Jawaban menurut versi"
          rows={summary.versions}
          getKey={(item) => String(item.version)}
          getRowLabel={(item) => 'Versi ' + item.version + ' — ' + item.title}
          defaultSort={{ key: 'version', dir: 'descending' }}
          searchable
          searchPlaceholder="Cari versi atau judul…"
          exportable
          exportFilename="ringkasan-versi-respons"
          columnToggle
          columns={[
            { key: 'version', label: 'Versi', header: true, sortValue: (item) => Number(item.version), exportValue: (item) => 'Versi ' + item.version,
              render: (item) => <button type="button" className="quiet-button" onClick={() => chooseVersion(item.version)}>Versi {item.version}</button> },
            { key: 'title', label: 'Judul pada versi tersebut', sortValue: (item) => item.title || '', exportValue: (item) => item.title || '', render: (item) => item.title },
            { key: 'count', label: 'Respons', sortValue: (item) => Number(item.count), exportValue: (item) => Number(item.count), render: (item) => Number(item.count).toLocaleString('id-ID') },
          ]}
        />
      )}
    </>}
    {mode === 'questions' && summary && <section className="question-results"><label>Pertanyaan yang diringkas<Select2 value={fieldID} onChange={(event) => { setFieldID(event.target.value); setRowID(''); }}><option value="">Pilih pertanyaan</option>
      {(summary.fields || []).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</Select2></label>
      {field?.rows && <label>Baris kisi<Select2 value={rowID || summary.row_id || field.rows[0]?.id || ''} onChange={(event) => setRowID(event.target.value)}>{field.rows.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</Select2></label>}
      {field && summary.field_id === fieldID && (!rowID || summary.row_id === rowID) && <><h3>{field.label}</h3><p className="muted">Versi {summary.question_version}. Maksimal 100 nilai/kategori teratas. Pilihan ganda dihitung per opsi, kisi per baris.</p>
        {!!summary.buckets.length ? <>
          <InteractiveChart title={'Distribusi jawaban ' + field.label} entries={summary.buckets} format={(answer) => answerLabel(field, answer)} onSelect={filterBucket} />
          <DataTable
            label={'Data distribusi jawaban ' + field.label}
            caption="Data distribusi jawaban"
            rows={summary.buckets.map((bucket, index) => ({ ...bucket, _id: String(index), _label: answerLabel(field, bucket.answer) }))}
            getKey={(b) => b._id}
            getRowLabel={(b) => b._label}
            defaultSort={{ key: 'count', dir: 'descending' }}
            searchable
            searchPlaceholder="Cari opsi jawaban…"
            exportable
            exportFilename={'distribusi-jawaban-' + field.label}
            columnToggle
            columns={[
              { key: 'answer', label: 'Jawaban', header: true, sortValue: (b) => b._label, exportValue: (b) => b._label,
                render: (b) => <button type="button" className="quiet-button" onClick={() => filterBucket(b.answer, b._label)}>{b._label}</button> },
              { key: 'count', label: 'Jumlah', sortValue: (b) => Number(b.count), exportValue: (b) => Number(b.count), render: (b) => Number(b.count).toLocaleString('id-ID') },
            ]}
          />
        </> : <p>Belum ada jawaban untuk pertanyaan/baris ini.</p>}</>}
    </section>}
    {mode === 'analytics' && !gradingOnly && (
      <ErrorBoundary scope="analitik kuis" resetKey={base + ':' + version + ':' + refresh}>
        <Suspense fallback={<RouteFallback label="Memuat analitik & butir soal…" />}>
          <QuizAnalyticsPanel api={api} version={version || summary?.question_version || 0} refreshKey={refresh} />
        </Suspense>
      </ErrorBoundary>
    )}
    {mode === 'grade_question' && (
      <ErrorBoundary scope="penilaian per soal" resetKey={base + ':' + version}>
        <Suspense fallback={<RouteFallback label="Memuat penilaian per soal…" />}>
          <QuestionGradingPanel
            api={api}
            version={version || summary?.question_version || record?.version || 0}
            fields={summary?.fields || record?.fields || []}
            onGraded={() => setRefresh((v) => v + 1)}
          />
        </Suspense>
      </ErrorBoundary>
    )}
    {mode === 'table' && (
      <section className="responses-table-view" aria-label="Tabel data respons">
        {bucket && <div className="draft-actions"><p>Jawaban terpilih: <strong>{bucket.label}</strong></p>
          <button type="button" className="secondary" disabled={hasUnsavedGrade || busy} onClick={() => { setBucket(null); resetResponsePage(); }}>Hapus filter grafik</button></div>}
        <DataTable
          label="Daftar respons formulir"
          caption="Daftar respons yang diterima beserta status penilaian dan versi formulir (bebas PII mentah)"
          rows={page?.items || []}
          getKey={(item) => item.id}
          getRowLabel={(item) => 'Respons ' + item.id.slice(0, 8)}
          defaultSort={{ key: 'received_at', dir: 'descending' }}
          selectable
          searchable
          searchPlaceholder="Cari jawaban atau ID respons…"
          searchValue={search}
          onSearchChange={(val) => { setSearch(val); resetResponsePage(); }}
          filters={[
            {
              key: 'grade_status',
              label: 'Status penilaian',
              searchPlaceholder: 'Cari status penilaian…',
              options: [
                { value: '', label: 'Semua status nilai' },
                { value: 'PENDING_MANUAL', label: 'Menunggu penilaian' },
                { value: 'GRADED', label: 'Selesai dinilai' },
                { value: 'NONE', label: 'Belum dinilai / Formulir biasa' },
              ],
              match: (item, val) => {
                if (val === 'NONE') return !item.grade;
                return item.grade?.status === val;
              },
            },
            {
              key: 'released',
              label: 'Pelepasan nilai',
              searchPlaceholder: 'Cari status pelepasan…',
              options: [
                { value: '', label: 'Semua pelepasan' },
                { value: 'yes', label: 'Sudah dilepas' },
                { value: 'no', label: 'Belum dilepas' },
              ],
              match: (item, val) => (val === 'yes' ? item.released === true : item.released === false),
            },
          ]}
          exportable
          exportFilename="daftar-respons-terima"
          columnToggle
          manualPagination
          showPageSize={false}
          pageSize={20}
          currentPage={history.length + 1}
          hasPrev={history.length > 0 && !changed && !intent}
          hasNext={Boolean(page?.next_cursor) && !changed && !intent}
          onPrev={() => { setBefore(history.at(-1)); setHistory(history.slice(0, -1)); setSelected(''); }}
          onNext={() => { setHistory([...history, before]); setBefore(page.next_cursor); setSelected(''); }}
          emptyText="Belum ada respons yang sesuai dengan filter saat ini."
          columns={[
            {
              key: 'id',
              label: 'ID Respons',
              header: true,
              sortValue: (item) => item.id,
              exportValue: (item) => item.id,
              render: (item) => <button type="button" className="collection-link" title={item.id} onClick={() => { setSelected(item.id); setMode('individual'); setNotice(''); }}>
                <span className="rbac-code">{item.id.slice(0, 8)}</span>
              </button>,
            },
            {
              key: 'received_at',
              label: 'Waktu diterima',
              sortValue: (item) => new Date(item.received_at).getTime(),
              exportValue: (item) => date(item.received_at),
              render: (item) => <time dateTime={item.received_at}>{date(item.received_at)}</time>,
            },
            {
              key: 'version',
              label: 'Versi',
              sortValue: (item) => Number(item.version),
              exportValue: (item) => 'Versi ' + item.version,
              render: (item) => `Versi ${item.version}`,
            },
            {
              key: 'mode',
              label: 'Mode',
              sortValue: (item) => item.mode || 'FORM',
              exportValue: (item) => item.mode === 'QUIZ' ? 'Kuis' : 'Formulir',
              render: (item) => item.mode === 'QUIZ' ? 'Kuis' : 'Formulir',
            },
            {
              key: 'grade_status',
              label: 'Status penilaian',
              sortValue: (item) => item.mode === 'QUIZ' ? gradeLabel(item.grade) : '—',
              exportValue: (item) => item.mode === 'QUIZ' ? gradeLabel(item.grade) : '—',
              render: (item) => item.mode === 'QUIZ' ? (
                <span className={'grading-status-pill ' + (item.grade?.status === 'GRADED' ? 'is-published' : 'is-closed')}>
                  {gradeLabel(item.grade)}
                </span>
              ) : '—',
            },
            {
              key: 'score',
              label: 'Skor',
              sortValue: (item) => item.grade?.score ?? -1,
              exportValue: (item) => item.mode !== 'QUIZ' || !item.grade ? '—'
                : item.grade.score === null ? 'Menunggu manual'
                : `${item.grade.score} / ${item.grade.maximum}`,
              render: (item) => item.mode !== 'QUIZ' || !item.grade ? '—'
                : item.grade.score === null ? 'Menunggu manual'
                : `${item.grade.score} / ${item.grade.maximum}`,
            },
            {
              key: 'released',
              label: 'Pelepasan',
              sortValue: (item) => item.released === true ? 2 : item.released === false ? 1 : 0,
              exportValue: (item) => item.mode !== 'QUIZ' ? '—' : (item.released ? 'Sudah dilepas' : 'Belum dilepas'),
              render: (item) => item.mode !== 'QUIZ' ? '—' : (item.released ? 'Sudah dilepas' : 'Belum dilepas'),
            },
            {
              key: 'actions',
              label: 'Tindakan',
              render: (item) => (
                <button type="button" className="secondary" onClick={() => { setSelected(item.id); setMode('individual'); setNotice(''); }}>
                  Buka detail
                </button>
              ),
            },
          ]}
        />
      </section>
    )}
    {mode === 'individual' && <>
      {bucket && <div className="draft-actions"><p>Jawaban terpilih: <strong>{bucket.label}</strong></p>
        <button type="button" className="secondary" disabled={hasUnsavedGrade || busy} onClick={() => { setBucket(null); resetResponsePage(); }}>Hapus filter grafik</button></div>}
      <div className="response-search" role="search">
        <label htmlFor="response-search">Cari jawaban atau ID respons</label>
        <input id="response-search" type="search" maxLength={200} value={search} disabled={hasUnsavedGrade || busy}
          onChange={(event) => { setSearch(event.target.value); resetResponsePage(); }} />
      </div>
      <div className="response-browser"><aside aria-label="Daftar respons"><ul>{page?.items.map((item, index) => <li key={item.id}><button type="button" aria-pressed={selected === item.id} disabled={Boolean(intent) || busy}
        onClick={() => {
          if (!changed) { setSelected(item.id); setNotice(''); return; }
          setConfirmState({
            title: 'Tinggalkan perubahan nilai?',
            message: 'Perubahan nilai lokal pada respons saat ini belum disimpan.',
            confirmLabel: 'Pindah respons',
            danger: true,
            onConfirm: () => { setConfirmState(null); setSelected(item.id); setNotice(''); },
          });
        }}>
        <strong>Respons {history.length * 20 + index + 1}</strong><span>{date(item.received_at)}</span><small>Versi {item.version} · {item.mode === 'QUIZ' ? gradeLabel(item.grade) : 'Formulir'}</small><small>{item.id.slice(0, 8)}</small></button></li>)}</ul>
        {page?.items.length === 0 && <p>Tidak ada respons yang sesuai.</p>}
        <nav className="response-pagination" aria-label="Halaman respons"><button type="button" className="secondary" disabled={!history.length || changed || Boolean(intent)} onClick={() => { setBefore(history.at(-1)); setHistory(history.slice(0, -1)); setSelected(''); }}>Sebelumnya</button>
          <span>{history.length + 1}</span><button type="button" className="secondary" disabled={!page?.next_cursor || changed || Boolean(intent)} onClick={() => { setHistory([...history, before]); setBefore(page.next_cursor); setSelected(''); }}>Berikutnya</button></nav>
      </aside><div className="response-detail">
        {selected && !record && !error && <p role="status">Memuat jawaban terpilih…</p>}
        {record && <><header><h3>{record.title}</h3><p>Versi {record.version} · {date(record.received_at)}</p>
          {record.participant_name && <p>Nama peserta · {visibleUnmasked?.identity?.participant_name ?? record.participant_name}</p>}
          {record.participant_email && <p>Email peserta (tanpa verifikasi) · {visibleUnmasked?.identity?.participant_email ?? record.participant_email}</p>}
          {record.edited_at && <p>Terakhir disunting · {date(record.edited_at)}</p>}
          <small>ID {record.id}</small></header>
          {(record.has_encrypted_pdp || record.has_purged_pdp || record.dlp_flagged) && (
            <div className={'pdp-inline-banner ' + (record.has_purged_pdp ? 'is-overridden' : 'is-general')} role="status">
              <div className="pdp-inline-head">
                <span>
                  <Icon name="shield" size={15} />{' '}
                  {record.has_purged_pdp ? (
                    <><strong>Data PDP telah dibersihkan (Retensi)</strong>{record.pii_purged_at ? ' pada ' + date(record.pii_purged_at) : ''}.</>
                  ) : visibleUnmasked ? (
                    <><strong>Mode Nilai PDP Terbuka (Teraudit)</strong> — hanya tampil sementara pada memori tab ini.</>
                  ) : (
                    <><strong>Data pribadi ditampilkan tersamar.</strong>{record.pii_expires_at ? ' Retensi hingga ' + date(record.pii_expires_at) + '.' : ''}</>
                  )}
                  {record.dlp_flagged && <> <strong>[Runtime DLP: terdeteksi nomor identitas di teks bebas]</strong></>}
                </span>
                {record.has_encrypted_pdp && !record.has_purged_pdp && record.pdp_permissions?.unmask && !visibleUnmasked && (
                  <button type="button" className="secondary pdp-override-toggle"
                    onClick={() => setUnmaskModal({ kind: 'read', reason: '', busy: false, error: '' })}>
                    Buka nilai PDP (Teraudit)
                  </button>
                )}
                {visibleUnmasked && (
                  <button type="button" className="secondary pdp-override-toggle" onClick={() => setUnmasked(null)}>
                    Sembunyikan kembali
                  </button>
                )}
              </div>
            </div>
          )}
          <fieldset className="response-answer-fields" disabled><legend>Jawaban peserta</legend>{record.fields.map((item) => <FieldRenderer key={item.id} field={item} value={(visibleUnmasked?.answers ?? record.answers)[item.id]} onChange={noop} idPrefix={'response-' + record.id} respondent active={false} downloadBase={canRelease ? base : ''} downloadBaseQuery={query} />)}</fieldset>
          {record.mode === 'QUIZ' && grade && <section className="grading-panel" aria-label="Penilaian jawaban"><h3>Nilai dan umpan balik</h3>
            <p>{gradeLabel(grade.result)} · Revisi nilai {grade.revision} · {grade.released ? 'Sudah dilepas' : 'Belum dilepas'}</p>
            <p>{grade.result.score === null ? 'Nilai akhir menunggu penilaian manual.' : 'Total ' + grade.result.score + ' dari ' + grade.result.maximum + ' poin.'}</p>
            {grade.released && canRelease && <label className="checkbox-label"><input type="checkbox" checked={correctReleased} onChange={(event) => setCorrectReleased(event.target.checked)} />Koreksi nilai yang telah dilepas</label>}
            <fieldset disabled={busy || Boolean(intent) || grade.released && !correctReleased}>{grade.result.marks.map((mark) => {
              const question = record.fields.find((item) => item.id === mark.field_id);
              const current = edits[mark.field_id] || { points: mark.points ?? '', feedback: mark.feedback || '' };
              return <div className="grading-question" key={mark.field_id}><h4>{question?.label || 'Pertanyaan versi tersimpan'}</h4>
                {mark.skipped ? <p>Tidak ditanyakan pada jalur peserta; tidak masuk maksimum nilai.</p> : <>
                  {record.rubrics?.[mark.field_id]?.length > 0 && <ul aria-label="Rubrik penilaian">{record.rubrics[mark.field_id].map((criterion, index) => <li key={index}>{criterion.label} · {criterion.points} poin</li>)}</ul>}
                  <p className="muted">{mark.strategy === 'AUTO' ? 'Penilaian otomatis' : 'Penilaian manual'} · Maksimum {mark.maximum} poin</p>
                  <label htmlFor={'grade-' + mark.field_id}>Nilai untuk {question?.label}<input id={'grade-' + mark.field_id} type="number" min={0} max={mark.maximum} step="0.01" value={current.points}
                    onChange={(event) => setEdits((values) => ({ ...values, [mark.field_id]: { ...current, points: event.target.value } }))} /></label>
                  <label>Umpan balik untuk peserta<textarea rows={2} maxLength={2000} value={current.feedback} onChange={(event) => setEdits((values) => ({ ...values, [mark.field_id]: { ...current, feedback: event.target.value } }))} /></label>
                </>}</div>;
            })}</fieldset>
            <div className="draft-actions"><button type="button" disabled={busy || !changed || Boolean(intent) || grade.released && !correctReleased} onClick={saveGrade}>Simpan nilai</button>
              <button type="button" className="secondary" disabled={busy || Boolean(intent)} onClick={reloadGrade}>Muat dasar revisi terbaru</button>
              {canRelease && !grade.released && <button type="button" disabled={busy || changed || Boolean(intent) || grade.result.status !== 'GRADED'} onClick={() => {
                setConfirmState({
                  title: 'Lepaskan nilai kepada peserta?',
                  message: 'Peserta akan dapat melihat nilai sesuai pengaturan visibilitas versi ini.',
                  detail: 'Setelah dilepas, perubahan nilai berikutnya tercatat sebagai koreksi revisi baru.',
                  confirmLabel: 'Lepaskan nilai',
                  onConfirm: () => {
                    setConfirmState(null);
                    changeGrade({ action: 'release', body: { response_id: record.id, revision: grade.revision, request_id: crypto.randomUUID() } });
                  },
                });
              }}>Lepaskan nilai</button>}</div>
            {intent && !busy && <button type="button" onClick={() => changeGrade(intent)}>Ulangi perubahan yang sama</button>}
            {!canRelease && <p className="muted">Pelepasan nilai manual dilakukan pemilik. Penugasan ini tidak memberi izin ekspor atau mengubah kunci.</p>}
          </section>}
          {canRelease && (
            <section className="r7-cert-owner-box" aria-label="Sertifikat kelulusan">
              <h3>Sertifikat &amp; QR Verifikasi</h3>
              <p className="muted">Sertifikat kuis hanya diterbitkan untuk respons yang selesai dinilai, dilepas, dan memenuhi ambang kelulusan.</p>
              <div className="draft-actions">
                <button type="button" className="secondary" disabled={busy} onClick={() => setCertModal({
                  recipient: record.participant_name || ('Peserta #' + record.id.slice(0, 8)),
                  busy: false,
                  error: '',
                })}>Terbitkan sertifikat digital</button>
              </div>
            </section>
          )}
        </>}
      </div></div>
    </>}
    {unmaskModal && (
      <WorkspaceDialog
        title={unmaskModal.kind === 'export' ? 'Ekspor CSV Data PDP Terbuka (Teraudit)' : 'Buka Nilai Data Pribadi (Teraudit)'}
        onClose={() => { if (!unmaskModal.busy) setUnmaskModal(null); }}
      >
        <form className="rbac-form" onSubmit={async (event) => {
          event.preventDefault();
          const reason = unmaskModal.reason.trim();
          if (reason.length < 5) {
            setUnmaskModal((prev) => ({ ...prev, error: 'Alasan wajib minimal 5 karakter.' }));
            return;
          }
          if (unmaskModal.kind === 'export') {
            const url = base + '/responses/export' + query + '&version=' + version + '&unmask=1&reason=' + encodeURIComponent(reason);
            window.open(url, '_blank', 'noopener,noreferrer');
            setNotice('Permintaan ekspor CSV PDP terbuka tercatat pada audit.');
            setUnmaskModal(null);
            return;
          }
          setUnmaskModal((prev) => ({ ...prev, busy: true, error: '' }));
          try {
            const data = await api('unmask', { response_id: record.id, reason });
            setUnmasked({ id: data.id, answers: data.answers, identity: data.identity });
            setNotice('Nilai PDP dibuka sementara. Akses telah dicatat pada log audit (ID ' + (data.audit_id || '').slice(0, 8) + ').');
            setUnmaskModal(null);
          } catch (failure) {
            setUnmaskModal((prev) => ({ ...prev, busy: false, error: failure.message }));
          }
        }}>
          <p className="pdp-inline-banner is-specific">
            <Icon name="shield" size={15} />{' '}
            Tindakan ini memerlukan kapabilitas PDP dan <strong>mencatat pelaku, waktu, dan alasan ke log audit</strong> (tanpa menyimpan nilai PII di log). Jangan bagikan data terbuka melalui grup publik.
          </p>
          <label htmlFor="pdp-resp-reason">Alasan bisnis / verifikasi layanan (5–300 karakter)</label>
          <input id="pdp-resp-reason" required minLength={5} maxLength={300} value={unmaskModal.reason}
            placeholder="Contoh: Verifikasi data pemohon layanan publik sesuai permohonan resmi"
            onChange={(e) => setUnmaskModal((prev) => ({ ...prev, reason: e.target.value, error: '' }))} />
          {unmaskModal.error && <p role="alert" className="error">{unmaskModal.error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" disabled={unmaskModal.busy} onClick={() => setUnmaskModal(null)}>Batal</button>
            <button type="submit" disabled={unmaskModal.busy}>{unmaskModal.busy ? 'Memverifikasi…' : unmaskModal.kind === 'export' ? 'Unduh CSV terbuka' : 'Buka nilai PDP'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}
    {certModal && record && (
      <WorkspaceDialog title="Terbitkan Sertifikat Digital" onClose={() => { if (!certModal.busy) setCertModal(null); }}>
        <form className="rbac-form" onSubmit={async (event) => {
          event.preventDefault();
          const recipient = certModal.recipient.trim();
          if (!recipient) {
            setCertModal((prev) => ({ ...prev, error: 'Nama penerima wajib diisi.' }));
            return;
          }
          setCertModal((prev) => ({ ...prev, busy: true, error: '' }));
          try {
            const cert = await api('certificate-issue', { response_id: record.id, recipient_label: recipient });
            setNotice(`Sertifikat ${cert.certificate_number} (${cert.status}) diterbitkan · Verifikasi: /verify/${cert.verify_code}`);
            setCertModal(null);
          } catch (failure) {
            setCertModal((prev) => ({ ...prev, busy: false, error: failure.message }));
          }
        }}>
          <p className="muted">Masukkan label nama penerima yang akan dicantumkan pada sertifikat. Hindari mencantumkan NIK atau NIP.</p>
          <label htmlFor="cert-recipient-label">Nama penerima sertifikat</label>
          <input id="cert-recipient-label" required maxLength={120} value={certModal.recipient}
            onChange={(e) => setCertModal((prev) => ({ ...prev, recipient: e.target.value, error: '' }))} />
          {certModal.error && <p role="alert" className="error">{certModal.error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" disabled={certModal.busy} onClick={() => setCertModal(null)}>Batal</button>
            <button type="submit" disabled={certModal.busy}>{certModal.busy ? 'Menerbitkan…' : 'Terbitkan sertifikat'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}
    {confirmState && (
      <ConfirmDialog
        title={confirmState.title}
        message={confirmState.message}
        detail={confirmState.detail || ''}
        confirmLabel={confirmState.confirmLabel || 'Lanjutkan'}
        danger={Boolean(confirmState.danger)}
        busy={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={confirmState.onConfirm}
      />
    )}
  </section>;
}

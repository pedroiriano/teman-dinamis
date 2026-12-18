import { Select2 } from './Select2';
import { DisclosureMenu } from './DisclosureMenu';
import React, { useEffect, useRef, useState } from 'react';
import { categoryOf, definition, newOption } from '../fields/registry';
import { FieldRenderer } from './FieldRenderer';
import { FieldTypePicker } from './FieldTypePicker';
import { InlineQuizKey } from './InlineQuizKey';
import { controlLabels as labels } from '../fields/control-labels';
import { isChoiceField } from '../fields/layout';
import { Icon } from './Icon';
import { fieldTypeDescriptions } from './BuilderGuide';
import { MediaInputs } from './LayoutMedia';
import { detectFieldPDP, PDP_CLASS_NONE, PDP_CLASS_SPECIFIC } from '../fields/pdp';

const choices = {
  format: { none: 'Teks biasa', email: 'Email', nik16: 'NIK 16 digit', nip18: 'NIP 18 digit',
    phone_id: 'Telepon Indonesia', url: 'URL HTTP(S)', alphanumeric: 'Huruf dan angka', numeric: 'Digit', custom: 'Regex khusus' },
  layout: { vertical: 'Vertikal', horizontal: 'Horizontal', grid: 'Grid' },
  currency: { IDR: 'Rupiah (IDR)' },
  mode: { date: 'Tanggal', time: 'Waktu', datetime: 'Tanggal dan waktu', duration: 'Durasi' },
  scale_max: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [index + 3, '1–' + (index + 3)])),
  scale_start: { 0: '0', 1: '1' },
  scale_end: Object.fromEntries(Array.from({ length: 9 }, (_, index) => [index + 2, String(index + 2)])),
  appearance: { numeric: 'Angka', stars: 'Bintang', hearts: 'Hati', thumbs: 'Jempol' },
};
const bools = new Set(['mask', 'multiple', 'searchable', 'allow_other', 'select_all', 'unique_column', 'unique_value']);
const arrays = new Set(['mime_types', 'excluded_dates', 'excluded_weekdays']);
const numbers = new Set(['min_length', 'max_length', 'min_words', 'max_words', 'min_choices', 'max_choices',
  'min', 'max', 'step', 'precision', 'max_files', 'max_bytes', 'scale_max', 'scale_start', 'scale_end',
  'min_duration_seconds', 'max_duration_seconds', 'padding']);
const durationControls = new Set(['min_duration_seconds', 'max_duration_seconds']);

const WEEKDAYS = [[0, 'Min'], [1, 'Sen'], [2, 'Sel'], [3, 'Rab'], [4, 'Kam'], [5, 'Jum'], [6, 'Sab']];
const MIME_PRESETS = [
  ['application/pdf', 'PDF'],
  ['image/png', 'PNG'],
  ['image/jpeg', 'JPEG'],
  ['image/webp', 'WebP'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word (.docx)'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel (.xlsx)'],
  ['text/csv', 'CSV'],
];

function WeekdayPicker({ value, onChange }) {
  const chosen = Array.isArray(value) ? value : [];
  function toggle(day) {
    const next = chosen.includes(day) ? chosen.filter((d) => d !== day) : [...chosen, day].sort((a, b) => a - b);
    onChange(next);
  }
  return <fieldset className="config-chip-fieldset"><legend>Hari tidak dapat dipilih (opsional)</legend>
    <div className="config-chip-row">
      {WEEKDAYS.map(([num, lbl]) => <label key={num}><input type="checkbox" checked={chosen.includes(num)} onChange={() => toggle(num)} />{lbl}</label>)}
    </div>
  </fieldset>;
}

const AUDIO_MIME_PRESETS = [
  ['audio/webm', 'WebM Audio'],
  ['audio/ogg', 'OGG'],
  ['audio/mpeg', 'MP3'],
  ['audio/mp4', 'M4A / MP4'],
  ['audio/wav', 'WAV'],
];

function MimeTypePicker({ id, value, onChange, audio = false }) {
  const chosen = Array.isArray(value) ? value : [];
  const presets = audio ? AUDIO_MIME_PRESETS : MIME_PRESETS;
  function toggle(mime) {
    const next = chosen.includes(mime) ? chosen.filter((m) => m !== mime) : [...chosen, mime];
    onChange(next);
  }
  return <fieldset className="config-chip-fieldset"><legend>{audio ? 'Format audio yang diizinkan' : 'Jenis berkas yang diizinkan'}</legend>
    <div className="config-chip-row">
      {presets.map(([mime, lbl]) => <label key={mime}><input type="checkbox" checked={chosen.includes(mime)} onChange={() => toggle(mime)} />{lbl}</label>)}
    </div>
    <label htmlFor={id}><small>Daftar MIME lengkap (opsional, dipisah koma)</small></label>
    <ConfigListInput id={id} name="mime_types" value={chosen} onChange={onChange} />
  </fieldset>;
}

function ConfigListInput({ id, name, value, onChange }) {
  const formatted = (value || []).join(', ');
  const [text, setText] = useState(formatted);
  const parsed = useRef(formatted);
  useEffect(() => {
    if (parsed.current !== formatted) { parsed.current = formatted; setText(formatted); }
  }, [formatted]);
  return <input id={id} value={text} onChange={(event) => {
    const raw = event.target.value;
    setText(raw); // Pertahankan koma yang sedang diketik, jangan normalisasi tampilan.
    const items = raw.split(',').map((part) => part.trim()).filter(Boolean)
      .map((part) => name === 'excluded_weekdays' ? Number(part) : part);
    parsed.current = items.join(', ');
    onChange(items);
  }} />;
}

function ImageSettings({ id, images, onImage }) {
  return <details><summary>Gambar</summary>
    <MediaInputs media={images?.[id]} onChange={(image) => onImage(id, image)} />
    {images?.[id] && <button type="button" className="secondary" onClick={() => onImage(id)}>Hapus gambar</button>}
  </details>;
}

function OptionEditor({ field, property, title, onChange, images, onImage }) {
  const options = field[property] || [];
  function change(index, patch) {
    onChange({ ...field, [property]: options.map((item, position) => position === index ? { ...item, ...patch } : item) });
  }
  return <fieldset className="option-editor"><legend>{title}</legend>
    {options.map((option, index) => <div className="option-row" key={option.id}>
      <label className="option-label">Label {index + 1}<input required maxLength={200} value={option.label} placeholder={'Pilihan ' + (index + 1)}
        onChange={(event) => change(index, { label: event.target.value })} /></label>
      {property === 'rows' && <label className="checkbox-label"><input type="checkbox" checked={option.required !== false}
        onChange={(event) => change(index, { required: event.target.checked })} />Baris wajib diisi</label>}
      {property === 'options' && <>
        <ImageSettings id={option.id} images={images} onImage={onImage} />
        {field.type === 'select_combo' && <label>Kelompok<input maxLength={100} value={option.group || ''}
          onChange={(event) => change(index, { group: event.target.value })} /></label>}
        {field.type === 'radio_group' && <details className="option-score"><summary>Skor opsi</summary><label>Skor (opsional)<input type="number" step="any" value={option.score ?? ''}
          onChange={(event) => change(index, { score: event.target.value === '' ? undefined : Number(event.target.value) })} /></label></details>}
      </>}
      <button type="button" className="secondary" disabled={index === 0} aria-label={'Naikkan opsi ' + option.label}
        onClick={() => {
          const moved = [...options]; [moved[index - 1], moved[index]] = [moved[index], moved[index - 1]];
          onChange({ ...field, [property]: moved });
        }}>↑</button>
      <button type="button" className="secondary" aria-label={'Hapus opsi ' + option.label} disabled={options.length <= 1}
        onClick={() => onChange({ ...field, [property]: options.filter((_, position) => position !== index) })}><Icon name="trash" size={17} />Hapus</button>
    </div>)}
    <button type="button" className="secondary" disabled={options.length >= 100}
      onClick={() => onChange({ ...field, [property]: [...options, newOption('Pilihan ' + (options.length + 1))] })}>Tambah {title.toLowerCase()}</button>
  </fieldset>;
}

function FieldEditorView({ field, fields, index, onChange, onType, onMove, onDelete, images, shuffled, onShuffle, onImage, active, onActivate, onDuplicate, drag, pdpOverride, onPdpOverride, readOnly, isQuizOwner, quizRule, quizBlocked, onSaveQuizRule }) {
  const cardMenu = useRef(null);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [choicesOpen, setChoicesOpen] = useState(() => Boolean(index === 0 && definition(field.type).options));
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState(pdpOverride?.reason || '');
  const [overrideErr, setOverrideErr] = useState('');
  const def = definition(field.type);
  const pdpFinding = detectFieldPDP(field);
  const pdpOverridden = Boolean(pdpFinding?.overridable && pdpOverride?.classification === PDP_CLASS_NONE && (pdpOverride?.reason || '').trim().length >= 20);
  const c = field.config || {};
  useEffect(() => {
    setOverrideReason(pdpOverride?.reason || '');
  }, [pdpOverride?.reason]);
  const condition = field.condition;
  const source = fields.find((item) => item.id === condition?.field_id);
  const sourceMultiple = source?.type === 'checkbox_group' || (source?.type === 'select_combo' && source.config.multiple);
  const sourceComplex = ['matrix_grid', 'matrix_checkbox', 'file_attachment', 'signature'].includes(source?.type) ||
    (source?.type === 'datetime_picker' && source.config.mode === 'datetime');
  const numericSource = ['number_currency', 'rating_scale', 'linear_scale'].includes(source?.type) ||
    (source?.type === 'datetime_picker' && source.config.mode === 'duration');
  function config(key, value) {
    if (key === 'mode' && c.mode !== value) {
      onType(field, 'datetime_picker:' + value);
      return;
    }
    const next = { ...c, [key]: value };
    if (key === 'multiple' && !value) { delete next.min_choices; delete next.max_choices; }
    if (key === 'format' && value !== 'custom') delete next.pattern;
    onChange({ ...field, config: next });
  }
  return <article className={'question-card' + (active ? ' is-selected' : '')} onClick={() => onActivate?.(field.id)} onDragOver={drag?.over} onDragLeave={drag?.leave} onDrop={drag?.drop} data-field-type={field.type} id={'question-' + field.id} onFocusCapture={(event) => {
    onActivate?.(field.id);
    // Tampilkan opsi saat pengguna mulai menyunting kartu, tanpa merender
    // seluruh opsi dari semua pertanyaan pada pemuatan pertama.
    if (def.options && !event.target.closest('summary') && !event.currentTarget.contains(event.relatedTarget)) setChoicesOpen(true);
  }}>
    <div className="question-card-heading">
      {drag && <span className="question-drag-handle" draggable onDragStart={drag.start} onDragEnd={drag.end} title="Seret untuk mengurutkan; gunakan tombol Naik/Turun untuk keyboard" aria-hidden="true">⠿</span>}<h3><span className="question-number">{String(index + 1).padStart(2, '0')}</span>Pertanyaan {index + 1}</h3>
      <span className="question-kind">{def.label}</span>
      {pdpFinding && (
        <span className={'pdp-badge ' + (pdpOverridden ? 'is-overridden' : pdpFinding.classification === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')}
          title={pdpOverridden ? 'Dikecualikan dari PDP: ' + pdpOverride.reason : pdpFinding.category_label + ' · ' + pdpFinding.trigger}>
          <Icon name="shield" size={13} />
          {pdpOverridden ? 'PDP Dikecualikan' : pdpFinding.classification === PDP_CLASS_SPECIFIC ? 'PDP Spesifik' : 'PDP Umum'}
        </span>
      )}
      <DisclosureMenu className="question-action-menu" ref={cardMenu} panelClassName="question-menu-items"
        summary={<summary aria-label={'Menu pertanyaan ' + field.label}>⋯</summary>}>
          {onDuplicate && <button type="button" className="secondary" disabled={fields.length >= 100} onClick={() => { cardMenu.current.open = false; onDuplicate(field.id); }}>Duplikat pertanyaan</button>}
          <button type="button" className="secondary" onClick={() => { cardMenu.current.open = false; setConfigOpen(true); const target = document.getElementById('config-' + field.id); if (target) { target.open = true; requestAnimationFrame(() => target.querySelector('input, select, textarea')?.focus()); } }}>Atur validasi</button>
          <button type="button" className="secondary" disabled={fields.length <= 1} onClick={() => { cardMenu.current.open = false; onDelete(field.id); }}>Hapus pertanyaan</button>
      </DisclosureMenu></div>
    <div className="question-main-row">
      <div className="question-label-editor"><label htmlFor={'label-' + field.id}>Label pertanyaan</label>
        <input id={'label-' + field.id} required maxLength={300} value={field.label} placeholder="Tulis pertanyaan Anda"
          onChange={(event) => onChange({ ...field, label: event.target.value }, 'label-' + field.id)} /></div>
      <div className="question-type-editor"><label htmlFor={'type-' + field.id}>Jenis pertanyaan</label>
        <FieldTypePicker
          id={'type-' + field.id}
          ariaDescribedBy={'type-hint-' + field.id}
          value={categoryOf(field)}
          disabled={readOnly}
          onChange={(nextType) => onType(field, nextType)}
        /></div>
    </div>
    <p className="question-type-hint" id={'type-hint-' + field.id}>{fieldTypeDescriptions[categoryOf(field)] || 'Nilai angka dengan batas dan format yang dapat Anda atur.'}</p>
    <div className="question-description"><label htmlFor={'description-' + field.id}>Deskripsi pertanyaan</label>
      <input id={'description-' + field.id} maxLength={1000} value={field.description ?? ''} placeholder="Petunjuk tambahan untuk pengisi (opsional)"
        onChange={(event) => onChange({ ...field, description: event.target.value || undefined }, 'description-' + field.id)} /></div>
    {pdpFinding && (
      <div className={'pdp-inline-banner ' + (pdpOverridden ? 'is-overridden' : pdpFinding.classification === PDP_CLASS_SPECIFIC ? 'is-specific' : 'is-general')} role="status">
        <div className="pdp-inline-head">
          <span>
            <Icon name="shield" size={15} />{' '}
            {pdpOverridden ? (
              <><strong>Dikecualikan dari PDP</strong> ({pdpFinding.category_label}) · Alasan: {pdpOverride.reason}</>
            ) : (
              <>
                <strong>Terdeteksi {pdpFinding.classification === PDP_CLASS_SPECIFIC ? 'Data Pribadi Spesifik' : 'Data Pribadi Umum'}</strong>
                {' — '}{pdpFinding.category_label}. Kumpulkan hanya jika benar-benar diperlukan; penerbitan memerlukan{' '}
                <strong title={pdpFinding.classification === PDP_CLASS_SPECIFIC ? 'Kode izin: pdp:collect:specific' : 'Kode izin: pdp:collect:general'}>
                  {pdpFinding.classification === PDP_CLASS_SPECIFIC ? 'Izin Data Pribadi Spesifik' : 'Izin Data Pribadi Umum'}
                </strong> dan deklarasi UU PDP.
              </>
            )}
          </span>
          {!readOnly && onPdpOverride && pdpFinding.overridable && !pdpOverridden && (
            <button type="button" className="quiet-button pdp-override-toggle" onClick={() => { setOverrideErr(''); setOverrideOpen((v) => !v); }}>
              {overrideOpen ? 'Tutup' : 'Bukan PDP?'}
            </button>
          )}
          {!readOnly && onPdpOverride && pdpOverridden && (
            <button type="button" className="quiet-button pdp-override-toggle" onClick={() => { setOverrideOpen(false); setOverrideReason(''); onPdpOverride(field.id, null); }}>
              Batalkan pengecualian
            </button>
          )}
        </div>
        {!pdpFinding.overridable && (
          <small className="pdp-inline-note">Pemicu struktural ({pdpFinding.trigger}) selalu berklasifikasi Data Pribadi dan tidak dapat dikecualikan.</small>
        )}
        {!readOnly && onPdpOverride && pdpFinding.overridable && !pdpOverridden && overrideOpen && (
          <div className="pdp-override-box">
            <label htmlFor={'pdp-ov-' + field.id}>Alasan pengecualian false-positive (minimal 20 karakter, tercatat pada riwayat terbit)</label>
            <input id={'pdp-ov-' + field.id} maxLength={300} value={overrideReason}
              placeholder="Mis. Pertanyaan ini menanyakan kode kegiatan kantor, bukan nomor identitas pribadi."
              onChange={(e) => { setOverrideReason(e.target.value); setOverrideErr(''); }} />
            {overrideErr && <small role="alert" className="error">{overrideErr}</small>}
            <div className="pdp-override-actions">
              <button type="button" className="secondary" onClick={() => { setOverrideOpen(false); setOverrideErr(''); }}>Batal</button>
              <button type="button" onClick={() => {
                const trimmed = overrideReason.trim();
                if (trimmed.length < 20) {
                  setOverrideErr('Alasan pengecualian minimal 20 karakter agar dapat dipertanggungjawabkan.');
                  return;
                }
                onPdpOverride(field.id, trimmed);
                setOverrideOpen(false);
              }}>Simpan pengecualian</button>
            </div>
          </div>
        )}
      </div>
    )}
    {(def.options || def.matrix) && <details name={'question-accordion-' + field.id} className="question-choices" open={choicesOpen} onToggle={(event) => setChoicesOpen(event.currentTarget.open)}>
      <summary>{def.matrix ? 'Baris dan kolom jawaban' : 'Pilihan jawaban'}</summary>
      {choicesOpen && (def.options ? <>
        {isChoiceField(field) && <label className="checkbox-label"><input type="checkbox" checked={Boolean(shuffled)}
          onChange={(event) => onShuffle(field.id, event.target.checked)} />Acak opsi</label>}
        <OptionEditor field={field} property="options" title="Opsi" onChange={onChange} images={images} onImage={onImage} />
      </> : <>
        <OptionEditor field={field} property="rows" title="Baris" onChange={onChange} />
        <OptionEditor field={field} property="columns" title="Kolom" onChange={onChange} />
      </>)}
    </details>}
    <div className="question-secondary-actions"><ImageSettings id={field.id} images={images} onImage={onImage} />
    <details name={'question-accordion-' + field.id} id={'config-' + field.id} onToggle={(event) => setConfigOpen(event.currentTarget.open)}><summary>Konfigurasi dan aturan</summary>
      {configOpen && <>
      <div className="config-grid">{def.controls.filter((key) =>
        !(key === 'pattern' && c.format !== 'custom') &&
        !(field.type === 'datetime_picker' && key !== 'mode' &&
          (durationControls.has(key) !== (c.mode === 'duration') ||
           (c.mode === 'time' && ['excluded_dates', 'excluded_weekdays'].includes(key)))) &&
        !(['min_choices', 'max_choices'].includes(key) && field.type === 'select_combo' && !c.multiple)
      ).map((key) => {
        const id = field.id + '-' + key;
        if (key === 'signature_methods') {
          const allowed = c.signature_methods || ['draw', 'png'];
          return <fieldset key={key}><legend>Metode tanda tangan</legend>
            {Object.entries({ draw: 'Gambar langsung', png: 'Pilih PNG' }).map(([method, label]) => (
              <label key={method} className="checkbox-label"><input type="checkbox" checked={allowed.includes(method)}
                disabled={allowed.length === 1 && allowed.includes(method)}
                onChange={(event) => config(key, event.target.checked ? [...allowed, method] : allowed.filter((item) => item !== method))} />
                {label}</label>
            ))}
          </fieldset>;
        }
        if (key === 'excluded_weekdays') return <WeekdayPicker key={key} value={c[key]} onChange={(value) => config(key, value)} />;
        if (key === 'mime_types') return <MimeTypePicker key={key} id={id} value={c[key]} audio={field.type === 'audio'} onChange={(value) => config(key, value)} />;
        if (bools.has(key)) return <label className="checkbox-label" key={key}>
          <input id={id} type="checkbox" checked={!!c[key]} onChange={(event) => config(key, event.target.checked)} />{labels[key]}</label>;
        return <div key={key}><label htmlFor={id}>{labels[key]}</label>
          {choices[key] ? <Select2 id={id} value={c[key] ?? ''} onChange={(event) =>
            config(key, numbers.has(key) ? Number(event.target.value) : event.target.value)}>
            {Object.entries(choices[key]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select2> : arrays.has(key) ? <ConfigListInput id={id} name={key} value={c[key]}
            onChange={(value) => config(key, value)} /> : <input id={id} type={numbers.has(key) ? 'number' : 'text'} step="any"
            value={c[key] ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              config(key, numbers.has(key) ? (value === '' ? undefined : Number(value)) : value);
            }} />}
        </div>;
      })}</div>
      <fieldset><legend>Tampilkan jika</legend>
        <label htmlFor={'condition-' + field.id}>Pertanyaan sumber</label>
        <Select2 id={'condition-' + field.id} value={condition?.field_id || ''} onChange={(event) =>
          onChange({ ...field, condition: event.target.value ? { field_id: event.target.value, operator: 'not_empty' } : undefined })}>
          <option value="">Selalu ditampilkan</option>
          {fields.filter((item) => item.id !== field.id).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </Select2>
        {condition && <>
          <label htmlFor={'operator-' + field.id}>Operator</label>
          <Select2 id={'operator-' + field.id} value={condition.operator} onChange={(event) =>
            onChange({ ...field, condition: { field_id: condition.field_id, operator: event.target.value } })}>
            <option value="not_empty">Terisi</option>
            {sourceMultiple ? <option value="contains">Memuat opsi</option> : !sourceComplex && <>
              <option value="equals">Sama dengan</option><option value="not_equals">Tidak sama dengan</option>
            </>}
          </Select2>
          {condition.operator !== 'not_empty' && <>
            <label htmlFor={'condition-value-' + field.id}>Nilai pembanding</label>
            {source?.options ? <Select2 id={'condition-value-' + field.id} value={condition.value ?? ''} onChange={(event) =>
              onChange({ ...field, condition: { ...condition, value: event.target.value } })}>
              <option value="">Pilih opsi</option>
              {source.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </Select2> : <input id={'condition-value-' + field.id} value={condition.value ?? ''} type={numericSource ? 'number' : 'text'}
              onChange={(event) => onChange({ ...field, condition: { ...condition, value:
                numericSource ? Number(event.target.value) : event.target.value } })} />}
          </>}
        </>}
      </fieldset>
      </>}
    </details>
    <details name={'question-accordion-' + field.id} onToggle={(event) => setSampleOpen(event.currentTarget.open)}><summary>Pratinjau isian ini</summary>
      {sampleOpen && <FieldRenderer field={field} idPrefix="sample" images={images} />}</details></div>
    {isQuizOwner && <InlineQuizKey field={field} rule={quizRule} blocked={quizBlocked} onSaveRule={onSaveQuizRule} />}
    <footer className="question-card-footer"><label className="checkbox-label required-toggle"><input type="checkbox" checked={field.required}
      onChange={(event) => onChange({ ...field, required: event.target.checked })} />Wajib diisi saat ditampilkan</label>
      <div className="draft-actions">
        {onDuplicate && <button type="button" className="secondary" disabled={fields.length >= 100} onClick={() => onDuplicate(field.id)}
          aria-label={'Duplikat pertanyaan ' + field.label}><Icon name="copy" size={16} />Duplikat</button>}
        {onMove && <><button type="button" id={'move-up-' + field.id} className="secondary" disabled={index === 0}
          aria-label={'Naikkan pertanyaan ' + field.label} onClick={() => onMove(index, -1)}>Naikkan</button>
        <button type="button" id={'move-down-' + field.id} className="secondary" disabled={index === fields.length - 1}
          aria-label={'Turunkan pertanyaan ' + field.label} onClick={() => onMove(index, 1)}>Turunkan</button></>}
        <button type="button" className="secondary" disabled={fields.length <= 1} onClick={() => onDelete(field.id)}
          aria-label={'Hapus pertanyaan ' + field.label}><Icon name="trash" size={17} />Hapus</button>
      </div></footer>
  </article>;
}

// Callback dari penyusun stabil. Memo membatasi render kartu yang tidak berubah
// saat hanya panel pratinjau dibuka; perubahan field/kondisi tetap dirender.
export const FieldEditor = React.memo(FieldEditorView);

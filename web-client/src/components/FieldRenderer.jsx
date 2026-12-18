import { AttachmentDropzone } from './AttachmentDropzone';
import { Select2 } from './Select2';
import React, { useState } from 'react';
import { SignaturePreview } from './SignaturePreview';
import { LayoutMedia } from './LayoutMedia';
import { RichTextField } from './RichTextField';

const ratingIcon = { stars: '★', hearts: '♥', thumbs: '👍' };
const maxDurationSeconds = 3599999;

function durationHint(value) {
  if (!Number.isInteger(value) || value < 0 || value > maxDurationSeconds) return 'Masukkan total durasi dalam detik.';
  const parts = [Math.floor(value / 3600), Math.floor(value / 60) % 60, value % 60];
  return parts.map((part, index) => part + ' ' + ['jam', 'menit', 'detik'][index]).join(' ');
}

// Penyusun dan pratinjau menggunakan renderer ini. Nilai mengacu pada ID stabil.
export function FieldRenderer({ field, value: controlled, onChange, error, idPrefix = 'preview', active = true, images, respondent = false, downloadBase = '', downloadBaseQuery = '', questionNumber }) {
  const [local, setLocal] = useState(undefined);
  const [tagInput, setTagInput] = useState('');
  const [gpsStatus, setGpsStatus] = useState('');
  const value = onChange ? controlled : local;
  const change = onChange || setLocal;
  const c = field.config || {};
  const id = idPrefix + '-' + field.id;
  const help = id + '-help';
  const common = { id, required: field.required, 'aria-invalid': !!error,
    'aria-describedby': help + (error ? ' ' + id + '-error' : '') };
  const baseLabel = field.label + (field.required ? ' (wajib)' : '');
  const label = questionNumber ? `${questionNumber}. ${baseLabel}` : baseLabel;
  const labelNode = questionNumber ? (
    <span className="quiz-q-heading">
      <span className="quiz-q-badge">{questionNumber}</span>
      <span>{baseLabel}</span>
    </span>
  ) : baseLabel;
  const options = field.options || [];
  const multiple = field.type === 'checkbox_group' || (field.type === 'select_combo' && c.multiple);
  const selected = Array.isArray(value) ? value : [];
  const toggle = (option) => change(selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option]);
  let input;
  let hint = c.placeholder || '';
  if ((field.type === 'file_attachment' || field.type === 'audio') && respondent && !active) return <div className="preview-field">
    <strong>{label}</strong>
    {typeof value === 'string' && value.startsWith('[DATA PDP') ? <p className="pdp-masked-value">{value}</p> :
      Array.isArray(value) && value.length > 0 ? <ul className="attachment-list">{value.map((file) => <li key={file.id}>
      {downloadBase ? <a href={downloadBase + '/responses/assets/' + encodeURIComponent(file.id) + downloadBaseQuery}>{file.name}</a> : <span>{file.name}</span>}
    </li>)}</ul> : <p>{field.type === 'audio' ? 'Tidak ada rekaman audio.' : 'Tidak ada lampiran.'}</p>}
  </div>;
  if (respondent && !active && field.type === 'signature') return <div className="preview-field">
    <strong>{label}</strong>
    {typeof value === 'string' && value.startsWith('[DATA PDP') ? <p className="pdp-masked-value">{value}</p> :
      value?.asset_id && downloadBase ? <a href={downloadBase + '/responses/assets/' + encodeURIComponent(value.asset_id) + downloadBaseQuery}>Unduh tanda tangan</a>
      : <p>{value?.asset_id ? 'Tanda tangan privat' : 'Tidak ada tanda tangan.'}</p>}
  </div>;
  if (respondent && !active && typeof value === 'string' && (value.startsWith('[TERENKRIPSI') || value.startsWith('[DATA PDP') || value.startsWith('[KOORDINAT') || value.includes('(disamarkan'))) {
    return <div className="preview-field"><strong>{label}</strong><p className="pdp-masked-value">{value}</p></div>;
  }
  switch (field.type) {
    case 'text_short':
      input = <input {...common} type={c.mask ? 'password' : c.format === 'email' ? 'email' : c.format === 'url' ? 'url' : 'text'}
        inputMode={['nik16', 'nip18', 'numeric', 'phone_id'].includes(c.format) ? 'numeric' : undefined}
        placeholder={c.placeholder} minLength={c.min_length} maxLength={c.max_length} value={value ?? ''}
        autoComplete="off" onChange={(event) => change(event.target.value)} />;
      break;
    case 'text_long':
      input = <textarea {...common} rows={4} placeholder={c.placeholder} minLength={c.min_length} maxLength={c.max_length}
        value={value ?? ''} onChange={(event) => {
          change(event.target.value); event.target.style.height = 'auto';
          event.target.style.height = event.target.scrollHeight + 'px';
        }} />;
      hint = [hint, c.max_words ? 'Maksimum ' + c.max_words + ' kata.' : '', 'Konten diperlakukan sebagai teks biasa.'].filter(Boolean).join(' ');
      break;
    case 'rich_text':
      input = <RichTextField id={id} value={value ?? ''} onChange={change} config={c} common={common} />;
      hint = [hint, c.max_words ? 'Maksimum ' + c.max_words + ' kata.' : '', 'Subset Markdown aman (HTML/JS mentah ditolak server).'].filter(Boolean).join(' ');
      break;
    case 'select_combo': {
      input = <>
        <Select2
          id={id}
          ariaLabel={label}
          multiple={multiple}
          allowClear={!multiple}
          clearValue=""
          placeholder={multiple ? 'Pilih satu atau lebih…' : 'Pilih satu…'}
          searchPlaceholder={'Cari ' + (label || 'pilihan') + '…'}
          value={multiple ? (Array.isArray(value) ? value : []) : (value ?? '')}
          options={options.map((opt) => ({ value: opt.id, label: opt.label, group: opt.group || '' }))}
          onValueChange={change}
          aria-invalid={!!error}
          aria-describedby={common['aria-describedby']}
        />
        {images && <div className="option-images">{options.filter((option) => images[option.id]).map((option) =>
          <figure key={option.id}><LayoutMedia media={images[option.id]} /><figcaption>{option.label}</figcaption></figure>)}</div>}
      </>;
      break;
    }
    case 'radio_group':
    case 'checkbox_group':
      input = <fieldset className={'choice-group layout-' + (c.layout || 'vertical')} aria-describedby={help}
        aria-invalid={!!error}><legend>{labelNode}</legend>
        {c.select_all && <button type="button" className="secondary" onClick={() =>
          change(selected.length === options.length ? [] : options.map((option) => option.id))}>Pilih/batalkan semua</button>}
        {options.map((option) => <label className="checkbox-label" key={option.id}>
          <input type={multiple ? 'checkbox' : 'radio'} name={id} value={option.id}
            checked={multiple ? selected.includes(option.id) : value === option.id}
            onChange={() => multiple ? toggle(option.id) : change(option.id)} />{option.label}
          {images?.[option.id] && <LayoutMedia media={images[option.id]} />}</label>)}
        {c.allow_other && <>
          <label className="checkbox-label"><input type="radio" name={id} checked={typeof value === 'object' && !Array.isArray(value) && value !== null}
            onChange={() => change({ other: '' })} />Lainnya</label>
          {typeof value === 'object' && value !== null && <label>Teks lainnya<input maxLength={2000} required
            value={value.other || ''} onChange={(event) => change({ other: event.target.value })} /></label>}
        </>}
      </fieldset>;
      break;
    case 'number_currency':
      input = <input {...common} type="number" min={c.min} max={c.max} step={c.step ?? 'any'}
        value={value ?? ''} onChange={(event) => change(event.target.value === '' ? undefined : Number(event.target.value))} />;
      hint = 'Presisi ' + c.precision + ' angka desimal' + (c.currency === 'IDR' ? ' · Rupiah (IDR)' : '') + '.';
      break;
    case 'datetime_picker':
      if (c.mode === 'duration') {
        input = <input {...common} type="number" inputMode="numeric" step={1} min={c.min_duration_seconds ?? 0}
          max={c.max_duration_seconds ?? maxDurationSeconds} value={value ?? ''} onChange={(event) =>
            change(event.target.value === '' ? undefined : Number(event.target.value))} />;
        hint = durationHint(value);
        break;
      }
      if (c.mode === 'datetime') {
        const date = value?.date || '';
        const time = value?.time || '';
        input = <div className="config-grid">
          <label htmlFor={id}>Tanggal<input {...common} type="date" value={date}
            onChange={(event) => change({ date: event.target.value, time, timezone: c.timezone })} /></label>
          <label htmlFor={id + '-time'}>Waktu<input id={id + '-time'} required={field.required} type="time" value={time}
            onChange={(event) => change({ date, time: event.target.value, timezone: c.timezone })} /></label>
        </div>;
      } else input = <input {...common} type={c.mode || 'date'} min={c.min_date} max={c.max_date}
        value={value ?? ''} onChange={(event) => change(event.target.value)} />;
      hint = 'Zona waktu: ' + c.timezone + (c.excluded_dates?.length || c.excluded_weekdays?.length ? ' · Pembatasan kalender berlaku.' : '');
      break;
    case 'rating_scale':
    case 'linear_scale': {
      const linear = field.type === 'linear_scale';
      const start = linear ? (c.scale_start ?? 1) : 1;
      const end = linear ? (c.scale_end ?? 5) : (c.scale_max || 5);
      const icon = linear ? undefined : ratingIcon[c.appearance];
      input = <fieldset className="choice-group rating" aria-describedby={help}><legend>{labelNode}</legend>
        <p>{c.left_label || 'Rendah'} — {c.right_label || 'Tinggi'}</p>
        {Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => index + start).map((rating) =>
          <label className="checkbox-label" key={rating}><input name={id} type="radio" checked={value === rating}
            onChange={() => change(rating)} />{icon && <span aria-hidden="true">{icon}</span>}{rating}</label>)}
      </fieldset>;
      break;
    }
    case 'file_attachment':
    case 'audio':
      input = <AttachmentDropzone field={field} id={id} label={label} value={value} onChange={change}
        active={active} invalid={!!error} describedBy={common['aria-describedby']} respondent={respondent} />;
      if (field.type === 'audio') {
        hint = [hint, 'Unggah berkas audio (WebM/OGG/MP3/M4A/WAV). Dipindai ClamAV & dilindungi PDP Spesifik.'].filter(Boolean).join(' ');
      }
      break;
    case 'toggle': {
      const checked = Boolean(value);
      input = <div className="ext-toggle-row">
        <button type="button" id={id} role="switch" aria-checked={checked} aria-describedby={common['aria-describedby']}
          className={'ext-toggle-btn' + (checked ? ' is-on' : '')}
          onClick={() => change(!checked)}>
          <span className="ext-toggle-knob" aria-hidden="true" />
          <span>{checked ? (c.right_label || 'Ya') : (c.left_label || 'Tidak')}</span>
        </button>
      </div>;
      break;
    }
    case 'counter': {
      const minVal = c.min ?? 0;
      const maxVal = c.max ?? 1000;
      const stepVal = Math.max(1, Math.round(c.step ?? 1));
      const cur = typeof value === 'number' ? value : minVal;
      input = <div className="ext-counter">
        <button type="button" className="secondary" disabled={cur <= minVal} aria-label={'Kurangi ' + field.label}
          onClick={() => change(Math.max(minVal, cur - stepVal))}>−</button>
        <input {...common} type="number" min={minVal} max={maxVal} step={stepVal} value={value ?? ''}
          onChange={(e) => change(e.target.value === '' ? undefined : Math.round(Number(e.target.value)))} />
        <button type="button" className="secondary" disabled={cur >= maxVal} aria-label={'Tambah ' + field.label}
          onClick={() => change(Math.min(maxVal, cur + stepVal))}>+</button>
      </div>;
      hint = `Rentang ${minVal}–${maxVal} (kelipatan ${stepVal}).`;
      break;
    }
    case 'tags': {
      const tags = Array.isArray(value) ? value : [];
      const maxTags = c.max_choices ?? 10;
      const addTag = () => {
        const cleaned = tagInput.trim().slice(0, 60);
        if (!cleaned || tags.includes(cleaned) || tags.length >= maxTags) return;
        change([...tags, cleaned]);
        setTagInput('');
      };
      input = <div className="ext-tags">
        <div className="ext-tags-input-row">
          <input id={id} type="text" maxLength={60} placeholder={c.placeholder || 'Ketik tag lalu tekan Tambah'}
            aria-describedby={common['aria-describedby']} value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} />
          <button type="button" className="secondary" disabled={tags.length >= maxTags || !tagInput.trim()} onClick={addTag}>Tambah</button>
        </div>
        {tags.length > 0 && <div className="ext-tags-list">
          {tags.map((tag) => <span key={tag} className="rbac-chip">
            {tag}<button type="button" className="rbac-chip-remove" aria-label={'Hapus tag ' + tag}
              onClick={() => change(tags.filter((t) => t !== tag))}>×</button>
          </span>)}
        </div>}
      </div>;
      hint = `Maksimal ${maxTags} tag unik.`;
      break;
    }
    case 'slider': {
      const minVal = c.min ?? 0;
      const maxVal = c.max ?? 100;
      const stepVal = c.step ?? 1;
      const cur = typeof value === 'number' ? value : minVal;
      input = <div className="ext-slider">
        <div className="ext-slider-labels"><span>{c.left_label || minVal}</span><strong>{value ?? '—'}</strong><span>{c.right_label || maxVal}</span></div>
        <input {...common} type="range" min={minVal} max={maxVal} step={stepVal} value={cur}
          onChange={(e) => change(Number(e.target.value))} />
      </div>;
      break;
    }
    case 'address': {
      const addr = (typeof value === 'object' && value !== null) ? value : {};
      const patchAddr = (k, v) => change({ ...addr, [k]: v });
      input = <fieldset className="ext-address" aria-describedby={help}><legend>{labelNode}</legend>
        <label htmlFor={id}>Jalan / Alamat lengkap{field.required ? ' (wajib)' : ''}
          <input id={id} required={field.required} maxLength={300} placeholder={c.placeholder || 'Jl. Margonda Raya No. 54'}
            value={addr.street || ''} onChange={(e) => patchAddr('street', e.target.value)} /></label>
        <div className="config-grid">
          <label>RT / RW<input maxLength={20} placeholder="001/002" value={addr.rt_rw || ''} onChange={(e) => patchAddr('rt_rw', e.target.value)} /></label>
          <label>Kelurahan / Desa<input maxLength={100} value={addr.kelurahan || ''} onChange={(e) => patchAddr('kelurahan', e.target.value)} /></label>
          <label>Kecamatan<input maxLength={100} value={addr.kecamatan || ''} onChange={(e) => patchAddr('kecamatan', e.target.value)} /></label>
          <label>Kota / Kabupaten{field.required ? ' (wajib)' : ''}
            <input required={field.required} maxLength={100} placeholder="Kota Depok" value={addr.kota || ''} onChange={(e) => patchAddr('kota', e.target.value)} /></label>
          <label>Kode Pos (5 digit)<input maxLength={5} pattern="[0-9]{5}" inputMode="numeric" placeholder="16431"
            value={addr.postal_code || ''} onChange={(e) => patchAddr('postal_code', e.target.value)} /></label>
        </div>
      </fieldset>;
      break;
    }
    case 'unique_numbering': {
      const sample = (c.prefix || 'REG') + '-' + '1'.padStart(c.padding || 5, '0');
      input = <input id={id} type="text" readOnly value={typeof value === 'string' && value ? value : `Otomatis oleh server saat kirim (contoh: ${sample})`} />;
      hint = 'Nomor registrasi unik non-PII dibangkitkan atomik oleh server.';
      break;
    }
    case 'code_scanner':
      input = <input {...common} type="text" maxLength={c.max_length || 500}
        placeholder={c.placeholder || 'Pindai dengan alat barcode atau ketik kode QR/Barcode'}
        value={value ?? ''} autoComplete="off" onChange={(e) => change(e.target.value)} />;
      hint = [hint, 'Mendukung pemindai barcode USB/Bluetooth atau input manual.'].filter(Boolean).join(' ');
      break;
    case 'gps_location': {
      const loc = (typeof value === 'object' && value !== null) ? value : {};
      const patchLoc = (k, rawVal) => {
        const next = { ...loc, [k]: rawVal === '' ? undefined : Number(rawVal) };
        if (next.lat === undefined && next.lng === undefined) change(undefined);
        else change(next);
      };
      const fetchGPS = () => {
        if (!navigator.geolocation) { setGpsStatus('Browser tidak mendukung Geolocation; isi koordinat secara manual.'); return; }
        setGpsStatus('Mengambil koordinat GPS…');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            change({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), accuracy: Math.round(pos.coords.accuracy) });
            setGpsStatus('Koordinat GPS berhasil diambil.');
          },
          () => setGpsStatus('Izin lokasi ditolak atau tidak tersedia; isi koordinat secara manual.'),
          { enableHighAccuracy: true, timeout: 10000 },
        );
      };
      input = <fieldset className="ext-gps" aria-describedby={help}><legend>{labelNode}</legend>
        <div className="config-grid">
          <label htmlFor={id}>Latitude (-90 s.d. 90)<input id={id} type="number" step="any" min={-90} max={90} required={field.required}
            value={loc.lat ?? ''} onChange={(e) => patchLoc('lat', e.target.value)} /></label>
          <label>Longitude (-180 s.d. 180)<input type="number" step="any" min={-180} max={180} required={field.required}
            value={loc.lng ?? ''} onChange={(e) => patchLoc('lng', e.target.value)} /></label>
        </div>
        {active && <button type="button" className="secondary" onClick={fetchGPS}>Ambil lokasi GPS saat ini</button>}
        {gpsStatus && <small role="status">{gpsStatus}</small>}
      </fieldset>;
      break;
    }
    case 'signature':
      input = <SignaturePreview id={id} label={label} config={c} value={value} onChange={change}
        respondent={respondent} fieldID={field.id} active={active} describedBy={common['aria-describedby']} invalid={!!error} />;
      hint = [hint, respondent
        ? 'Tanda tangan disimpan sebagai lampiran privat yang terikat pada jawaban Anda.'
        : 'Pratinjau gambar saja. Tanda tangan tidak dikirim saat pratinjau.'].filter(Boolean).join(' ');
      break;
    case 'matrix_grid':
    case 'matrix_checkbox': {
      const checkbox = field.type === 'matrix_checkbox';
      const columns = field.columns || [];
      const clearRow = (row) => {
        const next = { ...value };
        delete next[row];
        change(Object.keys(next).length ? next : undefined);
      };
      function choose(row, column) {
        if (!checkbox) {
          change({ ...value, [row]: column });
          return;
        }
        const selectedColumns = Array.isArray(value?.[row]) ? value[row] : [];
        const next = selectedColumns.includes(column) ? selectedColumns.filter((item) => item !== column) : [...selectedColumns, column];
        if (next.length) change({ ...value, [row]: next });
        else clearRow(row);
      }
      input = <div className="matrix-scroll" role="region" aria-label={label} tabIndex={0}><table>
        <caption>{labelNode}</caption><thead><tr><th scope="col">Aspek</th>
          {columns.map((column) => <th scope="col" key={column.id}>{column.label}</th>)}</tr></thead>
        <tbody>{(field.rows || []).map((row) => <tr key={row.id}><th scope="row">{row.label}{row.required !== false ? ' (wajib)' : ''}
          {!checkbox && c.unique_column && value?.[row.id] && <button className="secondary" type="button"
            aria-label={'Kosongkan baris ' + row.label} onClick={() => clearRow(row.id)}>Kosongkan</button>}
        </th>
          {columns.map((column) => {
            const rowValue = value?.[row.id];
            const checked = checkbox ? Array.isArray(rowValue) && rowValue.includes(column.id) : rowValue === column.id;
            const unavailable = checkbox ? (rowValue?.length ?? 0) >= (c.max_choices ?? columns.length) :
              c.unique_column && Object.entries(value || {}).some(([other, choice]) => other !== row.id && choice === column.id);
            return <td key={column.id}><input type={checkbox ? 'checkbox' : 'radio'} name={id + row.id}
              aria-label={row.label + ': ' + column.label} checked={checked} disabled={!checked && !!unavailable}
              onChange={() => choose(row.id, column.id)} /></td>;
          })}</tr>)}</tbody>
      </table></div>;
      hint = checkbox ? 'Pilih ' + (c.min_choices ?? 1) + '–' + (c.max_choices ?? columns.length) + ' kolom per baris yang dijawab.' :
        c.unique_column ? 'Setiap kolom dapat dipilih sekali. Kosongkan pilihan jika ingin memindahkannya.' :
        'Isi satu pilihan untuk setiap baris yang wajib saat matriks digunakan.';
      break;
    }
    default: input = <p role="alert">Tipe isian tidak dikenal.</p>;
  }
  const ownLegend = ['radio_group', 'checkbox_group', 'rating_scale', 'linear_scale', 'matrix_grid',
    'matrix_checkbox', 'signature', 'address', 'gps_location'].includes(field.type);
  return <div className="field-preview" data-field-type={field.type}>
    {!ownLegend && <label htmlFor={id}>{labelNode}</label>}
    {images?.[field.id] && <LayoutMedia media={images[field.id]} />}
    {input}<small id={help}>{[field.description, hint].filter(Boolean).join(' ')}</small>
    {error && <p id={id + '-error'} className="error" role="alert">{error}</p>}
  </div>;
}

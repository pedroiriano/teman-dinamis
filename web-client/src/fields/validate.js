// Bantuan interaksi pratinjau. Penerimaan F3 wajib memakai JSON Schema
// beserta aturan domain server, tidak mengandalkan hasil dari peramban.
import { hasText, wordCount } from './text';
const patterns = {
  nik16: /^[0-9]{16}$/, nip18: /^[0-9]{18}$/, numeric: /^[0-9]+$/, alphanumeric: /^[A-Za-z0-9]+$/,
  phone_id: /^(\+62|62|0)8[1-9][0-9]{6,11}$/,
};
export function validatePreview(field, value) {
  const c = field.config || {};
  if (field.type === 'file_attachment') return field.required && (!Array.isArray(value) || value.length === 0) ? 'Unggah setidaknya satu berkas.' : '';
  const empty = value === undefined || value === '' || value === null ||
    (typeof value === 'string' && !hasText(value)) || (Array.isArray(value) && value.length === 0);
  if (empty) return field.required ? 'Isian ini wajib diisi.' : '';
  const length = typeof value === 'string' ? [...value].length : 0;
  if (typeof value === 'string' && ((c.min_length != null && length < c.min_length) ||
    (c.max_length != null && length > c.max_length))) return 'Jumlah karakter di luar batas.';
  if (field.type === 'text_short') {
    if (patterns[c.format] && !patterns[c.format].test(value)) return 'Format teks tidak sesuai.';
    if (c.format === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Alamat email tidak valid.';
    if (c.format === 'url') {
      try { const url = new URL(value); if (!['https:', 'http:'].includes(url.protocol)) throw Error(); }
      catch { return 'URL HTTP(S) tidak valid.'; }
    }
    if (c.format === 'custom') {
      try { if (!new RegExp(c.pattern).test(value)) return 'Pola teks tidak sesuai.'; }
      catch { return 'Pola belum valid; periksa konfigurasi.'; }
    }
  }
  if (field.type === 'text_long' || field.type === 'rich_text') {
    const words = wordCount(value);
    if ((c.min_words != null && words < c.min_words) || (c.max_words != null && words > c.max_words)) return 'Jumlah kata di luar batas.';
    if (field.type === 'rich_text' && (/<\s*\/?\s*[a-zA-Z!][a-zA-Z0-9:-]*[^>]*>|<!--/.test(value) || /\b(javascript|vbscript|data)\s*:|\bon[a-z]{2,20}\s*=/i.test(value))) {
      return 'HTML mentah atau skrip tidak diizinkan; gunakan Markdown aman.';
    }
  }
  if (Array.isArray(value) && ((c.min_choices != null && value.length < c.min_choices) ||
    (c.max_choices != null && value.length > c.max_choices))) return 'Jumlah pilihan di luar batas.';
  if (field.options) {
    const selected = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    if (selected.some((id) => !field.options.some((option) => option.id === id))) return 'Opsi tidak tersedia.';
    if (value?.other !== undefined && !value.other.trim()) return 'Isi teks lainnya.';
  }
  if (field.type === 'number_currency') {
    const multiple = (step) => Math.abs(value / step - Math.round(value / step)) < 0.000001;
    if (!Number.isFinite(value) || (c.min != null && value < c.min) || (c.max != null && value > c.max) ||
      !multiple(c.step || 1) || !multiple(10 ** -(c.precision ?? 2))) return 'Angka, kelipatan, atau presisi di luar batas.';
  }
  if (field.type === 'rating_scale' && (!Number.isInteger(value) || value < 1 || value > c.scale_max)) return 'Rating di luar skala.';
  if (field.type === 'linear_scale' && (!Number.isInteger(value) ||
    value < (c.scale_start ?? 1) || value > (c.scale_end ?? 5))) return 'Nilai di luar skala linear.';
  if (field.type === 'datetime_picker') {
    if (c.mode === 'duration') {
      return Number.isInteger(value) && value >= (c.min_duration_seconds ?? 0) &&
        value <= (c.max_duration_seconds ?? 3599999) ? '' : 'Durasi harus berupa detik bulat dalam rentang.';
    }
    const date = c.mode === 'datetime' ? value.date : c.mode === 'date' ? value : '';
    const canonical = c.mode === 'datetime' ? value.date + 'T' + value.time : value;
    if ((c.mode === 'datetime' && (!value.date || !value.time || value.timezone !== c.timezone)) ||
      (c.min_date && canonical < c.min_date) || (c.max_date && canonical > c.max_date)) return 'Tanggal/waktu di luar rentang.';
    if (date && ((c.excluded_dates || []).includes(date) ||
      (c.excluded_weekdays || []).includes(new Date(date + 'T12:00:00Z').getUTCDay()))) return 'Tanggal/hari tersebut diblokir.';
  }
  if (field.type === 'matrix_grid' || field.type === 'matrix_checkbox') {
    const columns = new Set(field.columns.map((column) => column.id));
    const rows = new Set(field.rows.map((row) => row.id));
    if (typeof value !== 'object' || Array.isArray(value) || (field.required && Object.keys(value).length === 0) ||
      Object.keys(value).some((id) => !rows.has(id)) || field.rows.some((row) => {
        const answer = value[row.id];
        if (answer === undefined) return row.required !== false;
        if (field.type === 'matrix_grid') return !columns.has(answer);
        return !Array.isArray(answer) || answer.length < (c.min_choices ?? 1) ||
          answer.length > (c.max_choices ?? columns.size) || new Set(answer).size !== answer.length ||
          answer.some((id) => !columns.has(id));
      })) return 'Lengkapi baris wajib dan gunakan pilihan dalam batas yang tersedia.';
    if (c.unique_column && new Set(Object.values(value)).size !== Object.keys(value).length) {
      return 'Setiap kolom hanya dapat dipilih satu kali.';
    }
  }
  if (field.type === 'signature' && value?.preview !== true && !value?.asset_id) return 'Tambahkan tanda tangan.';
  return '';
}

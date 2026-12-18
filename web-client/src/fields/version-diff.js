import { controlLabels } from './control-labels.js';

const names = {
  title: 'Judul formulir', description: 'Deskripsi', document_code: 'Kode dokumen', owner_pic: 'Penanggung jawab',
  access_mode: 'Mode akses', indexable: 'Izin pengindeksan', starts_at: 'Mulai penerimaan', ends_at: 'Akhir penerimaan',
  quota: 'Kuota respons', review_required: 'Kewajiban peninjauan', sso_provider: 'Provider SSO',
  label: 'Label', required: 'Wajib isi', type: 'Tipe isian', score: 'Skor', group: 'Kelompok', id: 'Identitas',
};
const values = { PUBLIC: 'Publik', TOKEN: 'Token', SSO: 'SSO', equals: 'Sama dengan',
  not_equals: 'Tidak sama dengan', contains: 'Memuat opsi', not_empty: 'Terisi' };
function identifiers(snapshot) {
  const result = new Map();
  for (const field of snapshot.fields) {
    result.set(field.id, field.label);
    for (const item of [...(field.options || []), ...(field.rows || []), ...(field.columns || [])]) result.set(item.id, item.label);
  }
  return result;
}
function display(value, path, snapshot) {
  const ids = identifiers(snapshot);
  if (value === null || value === undefined) return 'Tidak ada';
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (typeof value === 'string') {
    if (path.endsWith('.$order')) return value ? value.split(',').map((id) => ids.get(id) || 'Item').join(' → ') : 'Kosong';
    return ids.get(value) || values[value] || value || 'Kosong';
  }
  return JSON.stringify(value);
}

// ID tetap menjadi kunci kontrak; tampilan pengelola memakai label historis
// dari masing-masing snapshot, bukan UUID atau posisi pertanyaan saat ini.
export function presentDifference(difference, before, after) {
  const path = difference.path;
  const key = path.split('.').at(-1);
  const match = path.match(/^fields\[([^\]]+)\]/);
  const field = match && (before.fields.find((f) => f.id === match[1]) || after.fields.find((f) => f.id === match[1]));
  let label = names[key] || controlLabels[key] || 'Pengaturan';
  if (path === 'fields.$order') label = 'Urutan pertanyaan';
  else if (field) {
    const item = path.match(/\.(options|rows|columns)\[([^\]]+)\]/);
    const group = item ? ({ options: 'opsi', rows: 'baris', columns: 'kolom' })[item[1]] : '';
    if (key === '$order') label = 'Urutan ' + (path.includes('.options') ? 'opsi' : path.includes('.rows') ? 'baris' : 'kolom');
    if (path.includes('.condition.')) label = 'Kondisi tampil';
    label += (group ? ' ' + group : '') + ': ' + field.label;
  }
  return { ...difference, label, beforeDisplay: display(difference.before, path, before),
    afterDisplay: display(difference.after, path, after) };
}

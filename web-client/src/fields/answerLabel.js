// Helper murni untuk memformat jawaban responden menjadi teks ringkas yang aman dibaca,
// dipisah dari ResponsesPanel agar halaman responden publik (/f/, /result/) tidak menarik bundel panel admin.
export function answerLabel(field, value) {
  if (value === undefined || value === null) return 'Tidak diisi';
  const options = [...(field?.options || []), ...(field?.columns || [])];
  const label = (id) => options.find((option) => option.id === id)?.label || id;
  if (['file_attachment', 'signature'].includes(field?.type)) return 'Aset privat';
  if (Array.isArray(value)) return value.map((item) => typeof item === 'string' ? label(item) : JSON.stringify(item)).join(', ');
  if (typeof value === 'object') return value.other ?? Object.entries(value).map(([key, item]) =>
    ((field?.rows || []).find((row) => row.id === key)?.label || key) + ': ' + (Array.isArray(item) ? item.map(label).join(', ') : label(item))).join('; ');
  return String(typeof value === 'string' ? label(value) : value);
}

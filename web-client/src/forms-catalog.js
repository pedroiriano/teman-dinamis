export const purposes = {
  FORM: 'Formulir', SURVEY: 'Survei', REGISTRATION: 'Pendaftaran', ATTENDANCE: 'Daftar hadir',
  EVALUATION: 'Evaluasi', QUIZ: 'Kuis', DATA_COLLECTION: 'Pendataan', COMPLAINT: 'Pengaduan',
};

export const purposeNotes = {
  ATTENDANCE: 'Struktur daftar hadir tersedia. Penerimaan aset tanda tangan mengikuti R4.2.',
  QUIZ: 'Pemilik mengatur kunci dan poin melalui Kuis. Buka tab Respons untuk menilai jawaban, memberi umpan balik dan melepas nilai.',
};

export const jsonBody = (value, method = 'POST') =>
  ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

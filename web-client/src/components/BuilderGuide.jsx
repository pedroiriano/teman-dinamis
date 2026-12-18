import React from 'react';
import { Icon } from './Icon';
import { WorkspaceDialog } from './WorkspaceDialog';
import { fieldCategories } from '../fields/registry';

export const fieldTypeDescriptions = {
  text_short: 'Nama, email, NIK atau jawaban satu baris.', text_long: 'Saran, alasan atau jawaban beberapa paragraf.',
  radio_group: 'Memilih satu jawaban dari beberapa pilihan.', checkbox_group: 'Memilih lebih dari satu jawaban.',
  select_combo: 'Daftar pilihan ringkas, cocok untuk banyak opsi.', linear_scale: 'Penilaian pada rentang angka, misalnya 1–10.',
  rating_scale: 'Penilaian dengan angka, bintang atau ikon.', matrix_grid: 'Satu pilihan pada setiap baris tabel.',
  matrix_checkbox: 'Beberapa pilihan pada setiap baris tabel.', datetime_picker: 'Tanggal kegiatan atau tanggal layanan.',
  'datetime_picker:time': 'Jam kegiatan atau lama waktu (durasi).',
  file_attachment: 'Berkas pendukung. Dipindai ClamAV sebelum disimpan privat.',
  signature: 'Tanda tangan daftar hadir. Disimpan sebagai aset visual privat.',
  toggle: 'Pilihan cepat Ya/Tidak berupa sakelar.',
  counter: 'Penghitung angka dengan tombol tambah dan kurang.',
  tags: 'Daftar tag atau kata kunci singkat (maks. 20 tag).',
  slider: 'Penggeser angka dalam rentang minimum hingga maksimum.',
  address: 'Alamat domisili terstruktur (otomatis terenkripsi PDP Umum).',
  unique_numbering: 'Nomor registrasi urut otomatis non-PII yang dibuat server saat kirim.',
  code_scanner: 'Pemindai kode QR/Barcode dengan alternatif input manual.',
  gps_location: 'Titik koordinat lokasi GPS (otomatis terenkripsi PDP Umum).',
  audio: 'Rekaman atau unggahan audio (dipindai ClamAV & terenkripsi PDP Spesifik).',
  rich_text: 'Teks terformat subset Markdown aman (tebal, miring, daftar, tautan HTTPS; HTML/JS ditolak).',
};

export function BuilderGuide({ onTitle, onQuestion, onPreview, onPublish, onClose }) {
  return <aside className="builder-guide" aria-label="Langkah membuat formulir">
    <div className="builder-guide-heading"><span><Icon name="help" /><strong>Baru mulai? Ikuti langkah ini.</strong></span>
      <button type="button" className="quiet-button" aria-label="Tutup panduan singkat" onClick={onClose}><Icon name="close" size={18} /></button></div>
    <ol>{[[onTitle, 'Beri judul', 'Jelaskan tujuan formulir.'], [onQuestion, 'Susun pertanyaan', 'Pilih jenis jawaban yang sesuai.'],
      [onPreview, 'Coba pratinjau', 'Lihat seperti pengisi formulir.'], ...(onPublish ? [[onPublish, 'Terbitkan', 'Atur akses, lalu bagikan.']] : [])].map(([action, title, note], index) =>
      <li key={title}><button type="button" onClick={action}><span className="guide-number">{index + 1}</span>
        <span><strong>{title}</strong><small>{note}</small></span></button></li>)}</ol>
  </aside>;
}

export function BuilderHelp({ close, inline = false }) {
  const content = <>
    <p>Mulai dari judul dan deskripsi yang jelas. Tambahkan satu pertanyaan untuk setiap informasi yang dibutuhkan,
      lalu tandai <strong>Wajib diisi</strong> hanya jika jawaban tersebut harus diberikan.</p>
    <h3>Pilih jenis pertanyaan yang tepat</h3>
    <dl className="field-type-guide">{fieldCategories.filter((type) => type.order).map((type) => <div key={type.id}>
      <dt>{type.label}</dt><dd>{fieldTypeDescriptions[type.id]}</dd></div>)}</dl>
    <h3>Sebelum membagikan</h3>
    <p>Gunakan <strong>Pratinjau</strong> untuk mencoba isian dan alur bagian. Pratinjau tidak menyimpan jawaban.
      Pemilik dapat memilih <strong>Terbitkan</strong> untuk mengatur akses dan membuka halaman responden setelah status efektif terbit.</p>
    <p>Perubahan draf disimpan otomatis saat fitur tersebut aktif. Periksa status <strong>Tersimpan</strong> sebelum menutup halaman.
      Menyimpan draf belum mengubah versi yang telah diterbitkan.</p>
    <section className="pdp-guide-box" aria-label="Panduan Pelindungan Data Pribadi">
      <h3><Icon name="shield" size={18} /> Panduan Pelindungan Data Pribadi (UU No. 27/2022)</h3>
      <p>Terapkan prinsip <strong>minimalisasi data</strong>: kumpulkan hanya informasi yang benar-benar diperlukan untuk tujuan layanan atau kegiatan.</p>
      <ul>
        <li><strong>Data Pribadi Umum</strong>: NIK/KTP, No. KK, NIP, NPWP, No. HP/WhatsApp, email, alamat rumah/tanggal lahir, lokasi presisi, dokumen identitas, dan tanda tangan visual. Membutuhkan izin peran <code>pdp:collect:general</code>.</li>
        <li><strong>Data Pribadi Spesifik</strong>: data kesehatan/medis/BPJS, biometrik, genetika, catatan hukum/SKCK, data anak (KIA/NISN), serta rekening/gaji/keuangan pribadi. Membutuhkan izin peran <code>pdp:collect:specific</code>.</li>
      </ul>
      <div className="matrix-scroll" tabIndex={0}>
        <table>
          <caption>Contoh alternatif non-PDP agar formulir lebih aman</caption>
          <thead><tr><th>Kebutuhan kegiatan</th><th>Hindari jika tidak wajib</th><th>Gunakan alternatif aman</th></tr></thead>
          <tbody>
            <tr><td>Survei kepuasan layanan</td><td>NIK, No. HP, alamat rumah</td><td>Kecamatan/Kelurahan + rentang usia</td></tr>
            <tr><td>Daftar hadir rapat internal</td><td>NIK &amp; foto KTP</td><td>Nama, jabatan, dan nama OPD/unit</td></tr>
            <tr><td>Pendaftaran lomba/kegiatan</td><td>Scan KK/KTP penuh</td><td>Nama, unit/instansi, dan email kerja</td></tr>
          </tbody>
        </table>
      </div>
      <p><small>Jika formulir sah mengumpulkan Data Pribadi, lengkapi tab <strong>Pengaturan → Kepatuhan PDP</strong> (tujuan, dasar pemrosesan, retensi, dan kontak PPID). Jangan membagikan file ekspor berisi data pribadi mentah melalui grup publik.</small></p>
    </section>
    <p><kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>Z</kbd> untuk urungkan. Gunakan tombol naik/turun untuk mengurutkan pertanyaan dengan keyboard.</p>
  </>;
  return inline ? content : <WorkspaceDialog title="Panduan membuat formulir" onClose={close}>{content}</WorkspaceDialog>;
}

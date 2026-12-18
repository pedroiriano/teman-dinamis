# Paket UAT 5 Peran & Audit Pembaca Layar (WCAG 2.2 AA) — Teman Dinamis

Dokumen ini disiapkan untuk **Penerbitan VPS Fase 3 / Gerbang R8.3** menggunakan kandidat terkunci **`TD-VPS-STG-20261218-01`** (atau kandidat promosi Dev yang setara). Seluruh pengujian wajib memakai **data sintetis** sampai keputusan *GO Produksi* dan kebijakan UU PDP (`BLOCKED_POLICY`) ditetapkan.

---

## 1. Peran & Cakupan Skenario UAT (5 Peran)

### Peran 1 — Pemilik Formulir (Operator OPD / Unit Kerja)
| Kode | Skenario Uji | Hasil yang Diharapkan | Status |
| --- | --- | --- | --- |
| UAT-OWN-01 | Masuk dengan email, kata sandi, dan kode MFA (TOTP 6 digit). | Berhasil masuk ke Beranda sesuai entitas & unit kerja. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-OWN-02 | Buat **Survei Layanan** dari template, tambah pertanyaan (termasuk pilihan ganda & skala), simpan, dan terbitkan mandiri. | Status berubah `Terbit` tanpa proses approval berjenjang; tautan `/f/{id}` & tautan singkat `/s/{nama}` dapat dibuka. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-OWN-03 | Buat **Kuis** dengan kunci jawaban, poin, batas waktu, batas percobaan, dan impor soal dari **Bank Soal**, lalu terbitkan. | Kunci jawaban tidak pernah bocor di halaman peserta; kode sumber/jaringan peserta bersih dari kunci & rubrik. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-OWN-04 | Buat **Daftar Hadir** bertanda tangan (pada unit berizin `pdp:collect:specific`), lengkapi Deklarasi PDP, lalu terbitkan. | Jika deklarasi PDP kosong atau unit tanpa izin PDP, sistem menolak secara jelas; jika lengkap & berizin, berhasil terbit. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-OWN-05 | Kelola kolaborator (beri akses Lihat/Edit, tugaskan Penilai, lalu cabut akses). | Perubahan izin langsung berlaku pada permintaan berikutnya. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-OWN-06 | Ekspor hasil survei/kuis (`CSV`/`XLSX`/`JSON`) dan unduh **Rekap Daftar Hadir PDF** bertanda tangan. | File terunduh utuh, karakter formula Excel dinetralkan, tanda tangan PNG tampil rapi di PDF, dan tercatat di audit. | `[ ] LULUS` / `[ ] GAGAL` |

### Peran 2 — Peserta / Responden (Masyarakat / Pegawai)
| Kode | Skenario Uji | Hasil yang Diharapkan | Status |
| --- | --- | --- | --- |
| UAT-RES-01 | Buka survei publik dari ponsel (layar sempit `320px–390px`) dan isi hingga kirim. | Tidak ada gulir horizontal liar; tanda terima (*receipt*) tampil jelas; pengiriman ulang tidak menggandakan data. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-RES-02 | Kerjakan kuis ber-timer, muat ulang (*refresh*) halaman di tengah jalan, lalu selesaikan. | Urutan soal & sisa waktu tetap konsisten setelah refresh; jika waktu habis, pengiriman ditolak server. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-RES-03 | Isi Daftar Hadir: baca Pemberitahuan Privasi (UU PDP), centang persetujuan eksplisit, bubuhkan tanda tangan (gambar langsung & alternatif unggah PNG), lalu kirim. | Tanpa centang persetujuan atau tanda tangan kosong, pengiriman ditolak; jika lengkap, diterima dengan receipt. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-RES-04 | Uji koneksi putus sementara saat mengisi formulir, lalu sambungkan kembali. | Status simpan lokal/sinkronisasi jelas; tidak kehilangan isian dan data sensitif dibersihkan setelah terkirim. | `[ ] LULUS` / `[ ] GAGAL` |

### Peran 3 — Penilai Kuis (Grader)
| Kode | Skenario Uji | Hasil yang Diharapkan | Status |
| --- | --- | --- | --- |
| UAT-GRD-01 | Buka menu **Penilaian**. | Hanya formulir berjenis **Kuis** yang ditugaskan kepada Penilai yang tampil. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-GRD-02 | Nilai jawaban uraian **Per peserta** dan **Per soal**, beri umpan balik, lalu gunakan tombol **← Daftar Kuis** dan tombol **Back** browser. | Nilai tersimpan tanpa mengubah soal lain; navigasi kembali bekerja mulus (tidak buntu). | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-GRD-03 | Coba akses pengaturan formulir, ekspor jawaban penuh, atau kuis milik unit lain yang tidak ditugaskan. | Ditolak server (`403`/`404`). | `[ ] LULUS` / `[ ] GAGAL` |

### Peran 4 — Admin Organisasi (Pengelola Struktur & Pengawas Non-PII)
| Kode | Skenario Uji | Hasil yang Diharapkan | Status |
| --- | --- | --- | --- |
| UAT-ADM-01 | Tambah/ubah unit kerja, tambah pengguna (termasuk **Impor Massal CSV**), dan tetapkan peran sesuai cabang unit. | Hierarki unit & penugasan tersimpan benar; NIP/kontak pengguna tersamar secara default. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-ADM-02 | Pantau halaman **Formulir Organisasi** dan analitik agregat cabang unit (termasuk pencarian, filter Select2, sort, & ekspor DataTable). | Hanya menampilkan formulir & agregat non-PII dalam lingkup cabang unit berizin. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-ADM-03 | Coba ubah draf, terbitkan formulir milik orang lain, atau buka detail jawaban/tanda tangan tanpa izin pemilik. | Ditolak server (`403`). Jabatan admin tidak otomatis memberi hak tulis konten pihak lain. | `[ ] LULUS` / `[ ] GAGAL` |

### Peran 5 — PPID / Pengelola Privasi & Operasi
| Kode | Skenario Uji | Hasil yang Diharapkan | Status |
| --- | --- | --- | --- |
| UAT-PPD-01 | Uji deteksi field PDP otomatis (NIK/NIP/tanda tangan) dan penolakan publikasi pada unit tanpa izin `pdp:collect:*`. | Ditolak dengan pesan jelas (`PDP_SCOPE_FORBIDDEN` / `PDP_METADATA_REQUIRED`). | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-PPD-02 | Periksa tampilan jawaban ber-PDP secara default, lalu uji **buka samaran (*unmask*)** oleh akun berizin `pdp:responses:unmask`. | Default tersamar; setiap *unmask* dan unduhan aset tercatat di log audit tanpa menyimpan plaintext PII di log. | `[ ] LULUS` / `[ ] GAGAL` |
| UAT-PPD-03 | Verifikasi operasi layanan: healthcheck `9/9` kontainer sehat, `/metrics` tidak terbuka ke publik (`404`), dan hasil gladi *restore* database. | Seluruh layanan sehat, metrik privat terlindungi, dan pemulihan cadangan cocok eksak. | `[ ] LULUS` / `[ ] GAGAL` |

---

## 2. Daftar Periksa Audit Pembaca Layar Manusia (WCAG 2.2 AA)

Uji dengan minimal satu kombinasi desktop (**NVDA + Chrome/Firefox** di Windows atau **VoiceOver + Safari** di macOS) dan satu perangkat seluler (**TalkBack + Chrome** di Android atau **VoiceOver + Safari** di iOS):

| No | Aspek Aksesibilitas | Alur Uji | Status |
| --- | --- | --- | --- |
| SR-01 | **Navigasi Keyboard Penuh** | Tab, Shift+Tab, Enter, Space, Escape, panah pada navbar, Select2, DataTable, penyusun kartu, dan dialog modal tanpa jebakan fokus (*focus trap*). | `[ ] LULUS` / `[ ] GAGAL` |
| SR-02 | **Urutan & Nama Elemen** | Setiap input, tombol ikon, tab, filter Select2, dan kolom tabel dibacakan jelas dengan label Bahasa Indonesia yang bermakna. | `[ ] LULUS` / `[ ] GAGAL` |
| SR-03 | **Pengumuman Status Dinamis** | Pesan error validasi, status simpan otomatis, hasil pencarian live, dan notifikasi sukses dibacakan melalui `aria-live` / `role="alert"`. | `[ ] LULUS` / `[ ] GAGAL` |
| SR-04 | **Alternatif Tanda Tangan Non-Pointer** | Pengguna keyboard / pembaca layar dapat mengunggah file PNG tanda tangan melalui kontrol **Pilih PNG tanda tangan** dan menyelesaikan Daftar Hadir. | `[ ] LULUS` / `[ ] GAGAL` |
| SR-05 | **Reflow & Zoom 200%–400%** | Halaman Beranda, Penyusun, Penilaian, dan Responden tetap terbaca utuh tanpa teks terpotong atau tumpang tindih pada lebar efektif `320px`. | `[ ] LULUS` / `[ ] GAGAL` |

---

## 3. Lembar Berita Acara Hasil UAT & Keputusan Rilis

- **Nama Aplikasi:** Teman Dinamis — Pemerintah Kota Depok
- **ID Kandidat Rilis:** `TD-VPS-STG-20261218-01`
- **Tanggal & Lokasi Pelaksanaan:** `____ / ____ / 2026` · `________________________`
- **Keputusan Rekomendasi:** `[ ] LAYAK LANJUT KE PRODUKSI` / `[ ] PERLU PERBAIKAN`

| Peran Penguji | Nama Lengkap & Jabatan / OPD | Catatan Temuan | Tanda Tangan |
| --- | --- | --- | --- |
| 1. Pemilik Formulir | | | |
| 2. Peserta / Responden | | | |
| 3. Penilai Kuis | | | |
| 4. Admin Organisasi | | | |
| 5. PPID / Operasi | | | |
| 6. Penguji Aksesibilitas (Screen Reader) | | | |

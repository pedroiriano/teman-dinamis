# Bukti penyempurnaan antarmuka, respons dan kuis Teman Dinamis

**16 November 2026. Terverifikasi pada stack lokal `teman-dinamis`.** Cakupan mengikuti enam alur yang dipilih Owner dan pengelolaan domain embed per formulir. [Kartu kerja](KARTU-UX2.md) · [Kontrak](../../contracts/form-responses-ux2.md)

| Alur | Hasil lokal |
| --- | --- |
| Navigasi | Navbar sticky, sidebar ikon yang dapat diringkas, pintasan ruang kerja dan formulir, serta menu ponsel yang mendukung keyboard, Escape dan pemulihan fokus. |
| Kartu pertanyaan | Kartu aktif, menu tindakan, duplikasi dengan ID pertanyaan/opsi baru, dan seret atau tombol untuk mengurutkan. Pertanyaan lain tetap memakai ID lama. |
| Tema dan pratinjau | Palet, warna aksen/latar, empat pilihan huruf, gambar header bawaan atau Wikimedia yang diizinkan, kontras judul pita, serta pratinjau pribadi Desktop/Ponsel di tab terpisah. |
| Berbagi | Dialog menampilkan tautan, kode embed, versi efektif dan tautan Penilai. Pemilik menyimpan maksimal 10 origin eksplisit per formulir. Origin tambahan berlaku setelah versi terbit efektif. |
| Respons | Ringkasan nyata, jumlah menurut versi, grafik dan tabel distribusi per pertanyaan, detail individual dengan pagination server, serta CSV per versi dengan perlindungan formula. Tampilan belum terbit menangani respons kosong. |
| Kuis | Penilaian otomatis per versi, manual dan parsial dengan rubrik, koreksi berversi, pelepasan oleh pemilik atau setelah semua soal dinilai, serta hasil peserta lewat tautan pribadi. |

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Build | PASS. Gateway memproses React/Vite dan `nginx -t`. Build Form Schema dan Submission menjalankan uji modul Go. `go test ./form ./quiz` dan uji ulang `./quiz` lulus pada kontrak terkait. |
| `node scripts/smoke-ux2.cjs --api-only` | PASS. Izin pemilik/penilai, admin/edit dan lintas entitas/unit/objek, pencabutan akses, dua penyunting satu revisi menghasilkan 200/409, idempotensi, nilai parsial, koreksi dan visibilitas peserta, kuis v1/v2, grafik, CSV, pagination 20+2, token hasil privat, serta validasi embed dan CSP. |
| `node scripts/smoke-ux2.cjs --ui-only` | PASS. Edge desktop 1440×1000 dan ponsel 390×844. Kartu aktif, duplikasi, urutan melalui event HTML5, tema, pratinjau, dialog berbagi, distribusi nyata, nilai parsial/pelepasan, keyboard dan navbar sticky. Peserta membuka hasil tanpa IAM dan memuat ulang. Iframe pada origin sintetis menerima jawaban, lalu diblokir browser setelah origin dicabut dan versi berikutnya efektif. |
| `node scripts/smoke-ux2.cjs --regression-only --verify-ui` | PASS pada build akhir. Respons draf belum terbit, navigasi dan fokus desktop/ponsel, penolakan respons nonkuis untuk Penilai, serta tutup/buka kembali versi dengan bentuk proyeksi lama. |
| Pemeriksaan CSP akhir | PASS pada build akhir. Formulir tertutup menolak framing, buka kembali memulihkan kebijakan versi, dan endpoint kebijakan internal mengembalikan 404 dari jalur publik. |
| Data dan runtime | PASS. Migrasi Submission mencapai 3. Gateway, IAM, Form Schema, Submission dan PostgreSQL sehat, publisher berjalan. Tidak tersisa entitas fixture UX2. Pembanding sebelum/sesudah untuk draf, ACL, versi, workflow, perintah, Super Admin, preferensi, revisi, event dan secret cocok. |

Build menggunakan wrapper proyek. Runner browser membutuhkan `TD_PLAYWRIGHT` dan `TD_BROWSER_EXECUTABLE` saat runtime Playwright atau browser tidak tersedia lewat pemasangan standar. Screenshot dari fixture sintetis tersimpan di `.local/evidence/ux2`. Revisi Git dan protected CI tidak tersedia pada checkout ini. Temuan konfigurasi regex Nginx diperbaiki dan sintaks diperiksa sebelum menjalankan image. Setelah IP container Submission berubah, pemeriksaan respons pertama mendapat 503. Restart Form Schema dan publisher memulihkan koneksi dan regresi terarah lulus. Penggantian layanan tanpa jeda belum diuji. Kompatibilitas proyeksi diuji dengan fixture bentuk lama dan revisi terbit tetap utuh.

## Cara mencoba

1. Masuk ke `http://127.0.0.1:18080` dan buka formulir yang Anda miliki. Coba menu **⋯** pada kartu, **Tema** dan **Pratinjau tab baru**.
2. Untuk penyematan, buka **Pengaturan → Publikasi → Pengaturan publikasi → Daftar domain embed**. Tambahkan satu origin per baris, simpan, lalu terbitkan versi. Setelah efektif, salin kode dari **Bagikan → Sematkan di situs web**. Daftar awal dapat dibiarkan kosong. Formulir publik pada situs asal tetap dapat disematkan.
3. Untuk data nyata, buka **Respons**. Pilih **Ringkasan**, **Per pertanyaan**, atau **Individual**. Pilih satu versi untuk **Ekspor CSV**. Pada kuis, simpan nilai manual dari **Individual** dan pilih **Lepaskan nilai** sesuai kebijakan versi. Peserta menyimpan tautan hasil pribadi yang disediakan setelah mengirim jawaban.

R4.2 tetap siap untuk unggahan aset privat dan tanda tangan. SSO/identitas peserta, rekap organisasi, penilaian lintas peserta per soal, serta ekspor selain CSV mengikuti fase masing-masing. Evaluasi kenyamanan pengguna dan UAT produksi masih menunggu pelaksanaan.

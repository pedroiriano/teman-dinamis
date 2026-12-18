# Teman Dinamis

**Teman Dinamis** adalah aplikasi formulir digital milik **Pemerintah Kota Depok** untuk membuat **survei layanan**, **kuis/ujian daring**, dan **daftar hadir bertanda tangan** secara cepat, aman, dan rapi — seperti Google Forms, tetapi dikelola penuh di server instansi dengan perlindungan data pribadi sesuai **UU PDP**.

---

## Untuk Siapa & Bisa Dipakai untuk Apa?

Siapa pun (pegawai, pengelola unit kerja, hingga masyarakat sebagai peserta) dapat menggunakan Teman Dinamis tanpa perlu keahlian teknis:

- **Survei & Layanan Publik:** Kumpulkan masukan masyarakat, pendaftaran kegiatan, atau pelaporan unit kerja dengan 13+ jenis isian (teks, pilihan ganda, skala penilaian, kisi, tanggal/waktu, unggah berkas, hingga lokasi & pemindai kode).
- **Kuis & Ujian Daring:** Dilengkapi kunci jawaban privat, penilaian otomatis & penilaian manual per soal/peserta, **Bank Soal**, pengacakan soal, batas waktu (*timer*), batas percobaan, hingga ambang kelulusan.
- **Daftar Hadir Digital:** Peserta cukup membubuhkan tanda tangan langsung di layar ponsel (atau mengunggah gambar PNG) dan panitia bisa langsung mengunduh **Rekap Daftar Hadir PDF** lengkap dengan tanda tangan.
- **Tautan Singkat & Kode QR:** Setiap formulir yang terbit bisa diberi alamat singkat (`/s/nama-kegiatan`) dan kode QR siap cetak.

---

## Cara Kerja Singkat (3 Langkah)

1. **Buat Formulir** — Mulai dari kosong atau pilih **Template** siap pakai, susun pertanyaan dengan kartu interaktif, dan pratinjau tampilannya.
2. **Terbitkan Mandiri & Bagikan** — Pemilik formulir dapat langsung menerbitkan formulirnya sendiri (tanpa antre persetujuan manual) lalu membagikan tautan atau kode QR ke peserta.
3. **Pantau Grafik & Unduh Laporan** — Lihat ringkasan respons, statistik kuis, dan unduh data dalam format **CSV, Excel (XLSX), JSON, atau PDF**.

---

## Mengapa Aman & Nyaman Dipakai?

- **Privasi Data Terjaga (UU PDP):** Sistem mendeteksi otomatis pertanyaan sensitif (seperti NIK, NIP, dan tanda tangan), menampilkan pemberitahuan privasi + persetujuan peserta, mengenkripsi data sensitif, dan menyamarkannya secara default.
- **Hak Akses Jelas:** Setiap formulir dikelola oleh pemilik dan kolaborator yang ditunjuk. Jabatan admin organisasi dapat memantau rekap agregat unit tanpa otomatis bisa mengubah formulir atau mengintip jawaban pribadi milik orang lain.
- **Unggahan Dipindai Antivirus:** Setiap berkas dan tanda tangan yang diunggah peserta dipindai oleh **ClamAV** sebelum disimpan.
- **Ramah Ponsel & Aksesibel:** Tampilan terang (*Bright Botanical Pastel*), mendukung navigasi keyboard penuh, dan dilengkapi dukungan **PWA** agar tetap stabil pada koneksi lemah.
- **100% Open-Source Tanpa Risiko Lisensi:** Dibangun dan dijalankan penuh menggunakan **Podman** (lisensi Apache 2.0), bebas ketergantungan Docker Desktop berbayar.

---

## Arsitektur & Versi Teknologi

Teman Dinamis terdiri dari **5 layanan backend Go** yang terpisah per tanggung jawab (IAM/RBAC, Penyusun Formulir, Mesin Penerimaan Respons, Analitik, dan Notifikasi/Audit) serta **1 aplikasi web React** di belakang gateway Nginx.

| Komponen | Versi Terkunci | Peran |
| --- | --- | --- |
| **Podman & Compose** | Podman `5.7.0` (VPS) / `6.2.1` (lokal) · Compose `5.8.1` | Runtime kontainer open-source (`name: teman-dinamis`) |
| **Go** | `1.27.5` | 5 layanan backend microservices + kontrak gRPC/HTTP |
| **PostgreSQL** | `18.7` (Alpine 3.24, ICU `en-US`) | Basis data relasional dengan isolasi *Row-Level Security* (RLS) |
| **React & Vite** | React `19.3` · Vite `8.3` · Node.js `26.15.0 LTS` | Antarmuka web tanpa framework UI eksternal |
| **Nginx** | `1.31.10` (Alpine Slim) | Gateway HTTP/HTTPS, header keamanan CSP, dan aset statis PWA |
| **ClamAV** | `1.5.5` | Pemindaian antivirus untuk setiap unggahan dan tanda tangan |

---

## Menjalankan Secara Lokal (Untuk Pengembang)

Prasyarat: **Podman** (direkomendasikan) atau Docker Engine Linux, PowerShell 7+ (Windows) atau shell POSIX (Linux/macOS), serta Node.js untuk menjalankan skrip uji.

```powershell
# 1. Siapkan biner Compose terpin dan berkas rahasia lokal (.local/)
./scripts/setup-local.ps1

# 2. Validasi konfigurasi dan jalankan seluruh layanan dengan Podman
./scripts/compose-podman.ps1 config --quiet
./scripts/compose-podman.ps1 up --build --detach --wait --wait-timeout 180

# 3. Cek seluruh kontainer berjalan sehat
./scripts/compose-podman.ps1 ps --all
```

Buka **`http://127.0.0.1:18080`** di browser Anda. Untuk menghentikan layanan, jalankan `./scripts/compose-podman.ps1 stop`.

> **Catatan keamanan:** Jangan pernah menyimpan kata sandi, kunci privat, berkas `.env`, `.local/`, atau direktori `docs/kredensial/` ke dalam repositori Git.

---

## Peta Dokumentasi & Status Proyek

- **[Panduan Implementasi (BLUEPRINT.md)](BLUEPRINT.md)** — Arsitektur lengkap, kontrak layanan, kebijakan PDP, dan versi teknologi.
- **[Master Blueprint v3.0 (Word)](Blueprint_Teman_Dinamis_v3_0.docx)** — Dokumen rancangan induk resmi produk v3.0.
- **[Status Fase Pengembangan](docs/pengembangan/FASE.md)** — R0–R8, Ekstensi PDP P1–P3, serta Penerbitan VPS Fase 1 & Fase 2 (**Lulus teknis Staging `TD-VPS-STG-20261218-01` dengan 8/8 image `0 Critical / 0 High`**).
- **[Matriks Fitur v3](docs/pengembangan/MATRIKS-FITUR-V3.md)** — Daftar rinci status seluruh fitur aplikasi.
- **[Paket UAT 5 Peran & Audit Screen Reader](docs/pengembangan/PAKET-UAT-DAN-SCREEN-READER.md)** — Panduan uji penerimaan siap cetak untuk Pemilik, Peserta, Penilai, Admin Organisasi, PPID/Operasi, dan penguji aksesibilitas.
- **[Peta Struktur Kode](docs/pengembangan/STRUKTUR.md)** & **[Aturan Kerja Kontributor](AGENTS.md)** — Panduan teknis bagi pengembang dan kontributor.

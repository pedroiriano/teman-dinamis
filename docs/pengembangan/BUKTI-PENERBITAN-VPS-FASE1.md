# Penerbitan VPS Fase 1 — Validasi Dev dan penguncian kandidat

**14 Desember 2026 · Lulus teknis Fase 1.** Kandidat `TD-VPS-DEV-20261214-01` siap dipakai untuk gladi Staging. Keputusan produksi masih **NO-GO**. [Manifest kandidat](KANDIDAT-RILIS-VPS-20261214.json)

| Pemeriksaan | Hasil |
| --- | --- |
| VPS Dev dan tunnel | **PASS.** Podman rootless 5.7.0 dan Compose 5.8.1. Delapan layanan sehat, publisher berjalan, lima job migrasi keluar dengan kode 0. Halaman utama dan readiness IAM serta Form Schema HTTP 200. Gateway terikat ke `127.0.0.1:18081`. |
| Data dan skema | **PASS.** Sidik 69 tabel aplikasi serta 269 entri metadata role, indeks, dan RLS cocok antara lokal, VPS Dev, dan snapshot 14 Desember sekitar 08.53 WIB. Keduanya PostgreSQL 18.7 ICU `en-US`. Versi skema IAM 7, Form Schema 20, Submission 21, Notification 1, dan Analytics 2. PostgreSQL lokal dijalankan sementara untuk kueri baca-saja dan dikembalikan ke kondisi berhenti. |
| Cakupan data organisasi | **PASS.** Cabang Dinas Komunikasi dan Informatika memuat 2 formulir dan 1 respons pada kedua database. Kedua formulir berada di unit turunan. |
| Akses lintas peran | **PASS.** `python3` menjalankan `.local/smoke-vps-dev-fase1.py` di VPS Dev. Lima akun sintetis lulus MFA. Admin dapat menyaring cabang, Manajer Dinas melihat Dinas dan Bidang, dan Manajer Bidang terbatas pada cabangnya. Anggota melihat draf miliknya melalui Koleksi. Percobaan ke induk, cabang sejajar, dan entitas lain ditolak sesuai peran. Pratinjau dan analitik memakai batas lingkup yang sama. Fixture dibersihkan. Setelah uji, 394 baris pembanding VPS cocok kembali dengan snapshot. |
| Kandidat rilis | **PASS.** Sembilan image berjalan cocok dengan identitas sumber, termasuk publisher. SHA-256 arsip image dan paket konfigurasi cocok antara lokal dan VPS. Salinan overlay cocok dengan overlay yang sedang dipakai dan `td-compose config --quiet` lulus. Manifest mencatat seluruh identitas untuk dipakai pada Fase 2. |

**Keputusan data.** VPS Dev menjadi database acuan kerja untuk perencanaan migrasi berikutnya karena hasil perbandingan menunjukkan data yang sama dan layanannya sudah aktif. Staging memakai data sintetis serta secret terpisah untuk gladi. Saat menentukan backup final produksi, ulangi perbandingan dan rekonsiliasi transaksi baru bila terdapat perubahan di kedua sisi.

**Pekerjaan Fase 2.** Gunakan kandidat terkunci untuk uji keamanan final, gladi pemulihan, uji kapasitas, dan UAT resmi dengan perwakilan pemilik formulir, peserta, penilai, admin organisasi, serta PPID atau operasi. Uji Fase 1 menggunakan akun sintetis melalui API aplikasi. [Gerbang R8](FASE.md#r8-pengerasan-uat-dan-keputusan-rilis)

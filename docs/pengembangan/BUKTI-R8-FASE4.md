# Penutupan evaluasi R8 — TD-R8-20261120-01

**Keputusan: NO-GO produksi.** Kandidat telah dievaluasi pada stack lokal `teman-dinamis`. Hasil pemindaian High, sasaran kapasitas, pemulihan layanan produksi, protected CI, dan penerimaan resmi menentukan pembukaan kembali keputusan.

Pemindaian tindak lanjut memakai image yang berbeda untuk Nginx dan PostgreSQL. Hasil uji kandidat di bawah ini tetap terkait dengan ID image awal. [Bukti remediasi High](BUKTI-REMEDIASI-HIGH.md)

## Identitas kandidat

- Manifest mengikat sembilan layanan, ID image, ID kontainer, platform, dan hash konfigurasi Compose. `form-publisher` memakai image yang sama dengan Form Schema. Pemindaian dicocokkan dengan `Metadata.ImageID`. Pemulihan memakai image PostgreSQL yang sama. [Manifest kandidat](../../.local/evidence/r8-fase4/kandidat.json)
- Manifest SHA-256 berisi 389 berkas sumber dan pengujian saat kandidat ditetapkan. Sidiknya `cb9511490d76a7e22cd73be5ab1be45c96f9e7eae65b52bdca22d1da3bce3844`. Workspace ini tidak memiliki commit Git yang dapat ditautkan ke protected CI. [Sidik sumber](../../.local/evidence/r8-fase4/source.sha256)
- Lingkungan lokal memakai Docker Engine 29.9.3, Compose 5.7.1, Linux amd64, 8 vCPU, dan sekitar 8,21 GB RAM.
- Pemeriksaan akhir mencocokkan seluruh ID image, ID kontainer dan hash konfigurasi sebelum dan sesudah pengujian. Hanya dua skrip fixture berubah pada manifest sumber. HTTP lokal 200, fixture putaran ini nol, dan 10 entitas fixture historis R6 teridentifikasi. [Pemeriksaan akhir](../../.local/evidence/r8-fase4/postflight.json)

## Hasil dan gerbang rilis

| Gerbang | Bukti kandidat dan status |
| --- | --- |
| Keamanan image | **GAGAL.** Gateway 115 High, 0 Critical. PostgreSQL 123 High, 1 Critical pada laporan mentah dan 0 Critical setelah OpenVEX untuk image yang sama. Enam image unik lainnya 0 High dan 0 Critical. Setiap image yang memiliki temuan High mencatat satu baris dengan `FixedVersion` di laporan ini. Trivy 0.76.2 memakai satu basis advisori, diperbarui 19 November 2026 19.04 UTC. Versi paket dan hash library backport PostgreSQL cocok dengan bukti remediasi. [Ringkasan scan](../../.local/evidence/r8-fase4/scan-summary.json) · [Bukti backport](BUKTI-REMEDIASI-IMAGE.md) |
| Dependensi frontend | **LULUS lokal.** `npm audit --audit-level=high` mengembalikan 0 High dan 0 Critical pada lockfile. [Laporan npm](../../.local/evidence/r8-fase4/npm-audit.json) |
| R8.1 aksesibilitas, SEO dan privasi | **LULUS pada sampel lokal.** `smoke-r8-release.cjs --access` mencakup axe, keyboard, reflow 320 px, pembesaran, canonical/sitemap, privatisasi URL dan pengiriman ulang offline. Audit WCAG menyeluruh dan pembaca layar manusia masih terbuka. [Log](../../.local/evidence/r8-fase4/r8-access.log) |
| Beban dasar | **LULUS integritas, GAGAL ambang latensi pada profil ini.** 60 POST 681 byte menghasilkan 60 tanda terima dan commit unik, 6,07 submit/detik, p95 25 ms dan p99 39 ms. Burst menghasilkan 24 HTTP 201 dan 12 HTTP 429, dengan jumlah commit sesuai HTTP 201. Sasaran p99 blueprint kurang dari 35 ms. [Log](../../.local/evidence/r8-fase4/r8-load.log) |
| Beban 60 detik | **LULUS integritas, GAGAL ambang latensi.** 360 POST 681 byte menghasilkan 360 HTTP 201, baris respons, commit, dan tanda terima unik. Dalam 59,85 detik, throughput 6,01 submit/detik, p95 25 ms dan p99 180 ms. Pembatas laju gateway 8 permintaan/detik per IP tetap aktif. Target 10.000 submit/detik belum terukur. [Skrip profil](../../.local/evidence/r8-fase4/r8-sustained.cjs) · [Log](../../.local/evidence/r8-fase4/r8-sustained.log) |
| Pemulihan | **LULUS drill database terisolasi.** Waktu drill 4,44 detik dan usia snapshot saat selesai 1,94 detik. Sidik respons, ledger, nilai, byte tanda tangan privat, dan event outbox cocok. Target RPO/RTO produksi memerlukan drill layanan penuh dengan cadangan, kunci, dan prosedur lingkungan tujuan. [Log](../../.local/evidence/r8-fase4/r8-restore.log) |
| CI | **LULUS pemeriksaan lokal, protected CI belum terbukti.** `compose config --quiet` dan `go -C contracts test ./...` lulus dengan Go 1.27.4. Workflow lokal tersedia. Pencarian konektor GitHub untuk repositori bernama `teman-dinamis` dan `formulir-dinamis` tidak menghasilkan repositori terpasang yang dapat dipetakan ke kandidat ini. [Workflow](../../.github/workflows/f12-local.yml) · [Hasil lokal](../../.local/evidence/r8-fase4/ci-local.json) |
| Penerimaan pengguna | **LULUS simulasi teknis, penerimaan resmi menunggu.** Survei layanan, kuis, daftar hadir, penilaian, pembatasan akses antarperan, dan rekap PDF diuji pada kandidat ini dengan fixture sintetis. Hasil Playwright dan API belum menjadi berita acara UAT. [Tiga alur](../../.local/evidence/r8-fase4/r8-three-flows.log) · [Regresi kuis dan penilai](../../.local/evidence/r8-fase4/r8-quiz-rbac-retest.log) |

Regresi R5 awal memakai kembali tiket yang jatah percobaannya sudah habis untuk mewakili peserta baru. Fixture diperbaiki agar peserta baru membuka formulir dan mendapat tiket baru, lalu ditambahkan pemeriksaan bahwa tiket lama tetap ditolak walau `session_key` dihilangkan. Uji ulang memakai image kandidat yang sama. [Log awal](../../.local/evidence/r8-fase4/r8-quiz-rbac.log) · [Skrip regresi](../../scripts/smoke-r5-quiz-exam.cjs)

Pembersihan R6 sebelumnya mencoba menghapus entitas sebelum menghapus keanggotaan dari akun fixture. Satu entitas dari putaran ini diidentifikasi dari log SQL, diperiksa bebas akun dan respons aktif, lalu dibersihkan. Skrip pengujian sekarang memeriksa penghapusan entitas setelah akun dan unit dibersihkan. [Skrip R6](../../scripts/smoke-r6-analytics-portability.cjs) · [Regresi pembersihan](../../.local/evidence/r8-fase4/r8-restore-cleanup-retest.log)

## Lembar penerimaan resmi

Cantumkan kandidat dan digest yang diuji pada setiap berita acara. Gunakan akun peran dan data sintetis pada lingkungan penerimaan. Rekam nama peran pemeriksa, tanggal, hasil, temuan, tautan bukti, dan keputusan penerimaan.

| Pemeriksa | Skenario yang harus diterima | Status |
| --- | --- | --- |
| Pemilik OPD | Buat survei dari template, terbitkan versi, dan baca respons pertama. Ulangi dari kuis dan daftar hadir. | Menunggu |
| Peserta | Isi tiga jenis formulir pada ponsel. Periksa keadaan setelah sambungan putus, tanda terima, akses hasil pribadi, dan tanda tangan alternatif. | Menunggu |
| Penilai | Nilai soal yang ditugaskan dan periksa pembatasan ketika mencoba melepas hasil atau membuka formulir di luar penugasan. | Menunggu |
| Admin Dinas/Bidang | Periksa rekap cabang dan penolakan akses sejajar atau induk. Cocokkan total dengan formulir fixture. | Menunggu |
| PPID/operasi | Periksa pemberitahuan dan retensi pada daftar hadir, akses serta ekspor berizin, dan pemulihan dengan konfigurasi kunci lingkungan tujuan. | Menunggu |

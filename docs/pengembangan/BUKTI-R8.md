# Bukti R8 — Pengerasan dan keputusan rilis

Evaluasi kandidat terbaru tercatat pada [Bukti kandidat R8 TD-R8-20261123-01](BUKTI-R8-KANDIDAT-20261123.md) (seluruh 8 image unik **0 Critical / 0 High mentah**; riwayat evaluasi sebelumnya pada [TD-R8-20261120-01](BUKTI-R8-FASE4.md)).

## Kartu kerja

| Elemen | Lingkup |
| --- | --- |
| Tujuan | Uji kesiapan rilis R8.1–R8.3 pada stack lokal dan dokumentasikan keputusan berdasarkan bukti. |
| Perubahan | Gateway mengelola HTML awal, canonical, cache dan log akses. Submission membaca izin indeks dari versi efektif dan menyediakan sitemap. Penyusun menyamakan label aksi urut yang terlihat dengan nama aksesibelnya. |
| Invariant | Penutupan, jadwal, kuota, mode akses dan opt-in berasal dari versi efektif. Sitemap hanya mengembalikan ID publik yang layak. HTML awal tidak menyertakan judul buatan pengguna, pertanyaan, jawaban, kunci, token atau metadata PDP. |
| Verifikasi | Fixture sintetis untuk SEO, aksesibilitas, koneksi buruk, beban, izin per peran, kuis dan daftar hadir. Restore memakai kontainer PostgreSQL tanpa jaringan dengan direktori `tmpfs`. |
| Risiko dan keputusan | Temuan keamanan image dasar, kapasitas dan penerimaan resmi masuk keputusan rilis. |

## R8.1 — Aksesibilitas, SEO dan privasi

- **PASS** migrasi Submission 020, uji Go Submission, build Vite dan `nginx -t` pada stack `teman-dinamis`. Gateway meneruskan status versi efektif dan melayani `/sitemap.xml` dengan `no-store`. Canonical berasal dari origin konfigurasi layanan. Opt-in mulai berlaku setelah versi diterbitkan dan aktivasi mendapat ACK.
- **PASS** `node scripts/smoke-r8-release.cjs --access` pada Edge. HTML awal muncul tanpa JavaScript, canonical memakai URL bersih, sitemap menghapus URL ketika mode berubah ke TOKEN, dan token tanpa undangan ditolak. URL pribadi, halaman hasil, query peserta dan ruang kerja menerima `noindex` dan `no-store`. Endpoint internal SEO diblokir dari gateway publik.
- **PASS** Playwright 1.65.1 dan axe 4.14.0 pada login, penyusun dan peserta di lebar 320 px. Audit awal menemukan label aksi urut dan nama aksesibel berbeda. Label diperbaiki dan diaudit ulang. Urutan Tab peserta, nama isian pada pohon aksesibilitas dan simulasi pembesaran 2× lulus. Pembaca layar aktual dan audit WCAG 2.2 AA menyeluruh masih terbuka.
- **PASS** `node scripts/smoke-r6-analytics-portability.cjs --attendance-browser`. Uji awal menemukan luapan horizontal pada daftar hadir PDP. Grid kartu privasi dan lebar isian tanda tangan disesuaikan. Uji ulang membuktikan alternatif unggah PNG dengan keyboard pada lebar 320 px.
- **PASS** peserta non-PDP dapat menyimpan isian lokal saat offline. Basis data tetap tanpa commit hingga pengguna mengirim ulang setelah koneksi pulih. Tanda terima sesuai satu commit. Simulasi browser PWA untuk konflik versi/token dan seluruh blok PDP belum dijalankan di fase ini.

## R8.2 — Beban, keamanan dan pemulihan

- **PASS** `node scripts/smoke-r8-release.cjs --load` pada Docker Engine 29.9.3 Linux x86-64, 8 vCPU dan 8.210.575.360 byte RAM. 60 POST berukuran 681 byte dalam sekitar 10 detik menghasilkan 60 receipt dan commit unik, **6,08 submit/detik**, p95 **15 ms**, p99 **16 ms**, tanpa kesalahan. Retry mengembalikan receipt yang sama. Burst 36 permintaan menghasilkan 24 HTTP 201 dan 12 HTTP 429, dengan tepat 24 commit tambahan. Per-IP gateway dibatasi 8 permintaan/detik. Target 10.000 submit/detik memerlukan profil beban terdistribusi.
- **PASS** `node scripts/smoke-r6-analytics-portability.cjs --restore-drill`. `pg_dump -Fc` dipindah langsung ke kontainer PostgreSQL dengan `--network none`. `pg_restore --single-transaction` selesai dan sidik data respons, nilai, ledger, byte tanda tangan privat serta isi outbox cocok. Sumber dan tujuan memakai image PostgreSQL 18.7 yang sama. Kontainer dan arsip sementara dibersihkan. Waktu pemulihan lokal **2,78 detik**. Usia snapshot saat selesai **0,86 detik**. Angka berasal dari drill database lokal, sementara jadwal backup, penyimpanan di lokasi terpisah, kunci KMS dan waktu pemulihan layanan penuh memerlukan bukti operasional.
- **PASS** `npm --prefix web-client audit --json --audit-level=high` melaporkan nol advisori pada lockfile. **FAIL gerbang kerentanan image**. Trivy 0.76.2 melaporkan 122 HIGH dan 1 CRITICAL pada gateway serta 149 HIGH dan 2 CRITICAL pada PostgreSQL. Keduanya membawa `libxml2` dengan CVE-2026-6653. PostgreSQL juga membawa CVE-2025-68121 pada Go stdlib di `gosu`. Hasil scan `libxml2` belum mencantumkan versi perbaikan. IAM, Form Schema termasuk publisher, Submission, Notification Audit, Analytics dan ClamAV melaporkan nol HIGH/CRITICAL. Ringkasan JSON lokal tersedia di `.local/evidence/r8`. [Rilis Trivy](https://github.com/aquasecurity/trivy/releases/tag/v0.76.2)
- **Pembaruan remediasi.** Kedua CVE ditangani pada image lokal. Scan mentah gateway menghasilkan 0 Critical. Scan PostgreSQL menghasilkan 0 Critical setelah menerapkan bukti OpenVEX `fixed` khusus image dan paket yang dibangun dengan patch vendor. Laporan mentah PostgreSQL tetap disimpan. Temuan High dan gerbang rilis lain masih terbuka. [Bukti remediasi](BUKTI-REMEDIASI-IMAGE.md)

## R8.3 — Verifikasi peran dan keputusan

- **PASS** `node scripts/smoke-r5-quiz-exam.cjs`. Peserta menerima paket beku, batas waktu dan percobaan. Penilai sintetis dapat memberi nilai pada soal yang ditugaskan. Pemilik melepas nilai dan penilaian ulang tercatat.
- **PASS** `node scripts/smoke-r6-analytics-portability.cjs --restore-drill`. Peserta mengirim tanda tangan, pemilik mengunduh rekap bertanda tangan dan tindakan tercatat. Admin menerima agregat berizin, akses detail privat ditolak. Uji memakai akun sintetis dengan MFA.
- Matriks v3 memetakan 77 fitur (50 baseline, 4 integrasi, 23 unggulan). Pemeriksaan status pada matriks merujuk bukti tiap fase, dengan pengujian ulang terarah pada kuis, daftar hadir, privasi publik/TOKEN, dan lintas peran. SSO masih `BLOCKED_IDP`. Google Sheets, Geo-Address dan AI eksternal masih `BLOCKED_PROVIDER`. KMS dan retensi data nyata masih `BLOCKED_POLICY`. [Matriks fitur](MATRIKS-FITUR-V3.md)
- **NO-GO produksi.** Kerentanan kritis image dasar, validasi kapasitas target, audit aksesibilitas lengkap, dan UAT resmi tetap menjadi gerbang terbuka. Hasil R8.3 adalah verifikasi teknis lokal. Penerimaan Owner dan PPID/OPD mengikuti penugasan resmi. Protected CI belum dibuktikan pada workspace ini.
- Pemeriksaan akhir mencatat sembilan layanan berjalan, HTTP 200, dan nol fixture `R8 sintetis` tersisa. Identitas image utama adalah Gateway `sha256:5e4d0d183005`, Submission `sha256:2e213480c052`, Form Schema/Publisher `sha256:914041a61a9a` dan PostgreSQL `sha256:c7fedce47eff`. Aktivasi versi pada smoke test membuktikan fungsi publisher yang tidak memiliki probe Docker tersendiri.

## Runbook lokal

1. Nyalakan layanan dengan `./scripts/compose.ps1 up -d --wait`. Catat image aktif lewat `./scripts/compose.ps1 ps --format json`. Gunakan health check dan log akses gateway untuk status HTTP dan waktu layanan. Format akses memuat waktu, metode, status dan durasi. Jangan salin log mentah yang mengandung data pribadi ke bukti.
2. Untuk pembuktian beban, jalankan `node scripts/smoke-r8-release.cjs --load` pada stack uji. Amati status 429 dan 5xx, p95/p99 dari klien, jumlah receipt dan ledger. Laporkan profil trafik dan kapasitas host sebelum membandingkan dengan target blueprint.
3. Jalankan `node scripts/smoke-r6-analytics-portability.cjs --restore-drill` untuk restore sintetis dengan pemeriksaan nilai, ledger, outbox dan byte tanda tangan. Untuk operasi nyata, backup terenkripsi, kunci pemulihan dan material konfigurasi harus tersedia melalui jalur terpisah. Pulihkan ke instance terisolasi, uji dekripsi, pembacaan aset dan replay, lalu ukur dari waktu snapshot terakhir hingga layanan siap.
4. Bila kandidat perlu dibatalkan, gunakan image yang disetujui sebelumnya setelah memverifikasi kompatibilitas schema. Migrasi 020 bersifat aditif. Pertahankan snapshot, volume, ledger, dan audit. Uji kesehatan gateway dan layanan serta uji baca privat sebelum membuka lalu lintas kembali.

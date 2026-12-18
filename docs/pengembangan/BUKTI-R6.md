# Bukti verifikasi lokal Fase R6 (R6.1–R6.2)

**Tanggal verifikasi:** 19 November 2026  
**Cakupan:** Analitik & Portabilitas — R6.1 (tren respons harian, statistik kuis rata-rata/median/min/maks/simpangan baku/tingkat kelulusan/distribusi skor, analisis butir indeks kesukaran `p` & daya pembeda `D` dengan guard sampel kosong, serta analitik unit/organisasi non-PII dengan filter tanggal & `unit_breakdown`) dan R6.2 (ekspor multi-format CSV, Excel `.xlsx`, JSON, PDF ringkasan, dan PDF Rekap Daftar Hadir menyematkan PNG tanda tangan privat berizin + audit `asset_reads`, siklus hidup snapshot job kedaluwarsa `410 EXPORT_JOB_EXPIRED`, isolasi kepemilikan `403`, serta mode cetak `@media print`).  
**Batasan UI (*UI Shell Freeze*):** Perubahan UI bersifat aditif di dalam panel analitik Beranda, tab `Analitik & Butir` serta kontrol snapshot ekspor pada Tab Respons; shell Navbar, Footer, Beranda, Koleksi, Scope Bar, Data Tables, dan formulir non-kuis tetap utuh.

## 1. Ringkasan perubahan utama

### Layanan `submission-engine-service`
- [017_export_jobs.sql](../../services/submission-engine-service/migrations/017_export_jobs.sql) & [migrate.sh](../../services/submission-engine-service/migrations/migrate.sh): Migrasi aditif tabel `submission.export_jobs` dengan `FORCE ROW LEVEL SECURITY` (isolasi `entity_id`/`unit_id`, checksum SHA-256, `snapshot_at`, `expires_at`), diterapkan ke Postgres lokal (`schema_version = 17`).
- [r6_analytics.go](../../services/submission-engine-service/internal/application/r6_analytics.go): Aksi `QUIZ_ANALYTICS` khusus Owner (`RepeatableRead`) menghitung tren harian 30 hari, statistik kuis (`mean`, `median`, `min`, `max`, `std_dev`, `pass_rate`, distribusi 5 bucket skor), dan analisis butir (`difficulty_index`, `difficulty_band`, `discrimination_index` kelompok 27% atas/bawah dengan syarat sampel ≥ 4, serta guard sampel kosong agar tidak menampilkan angka 0 palsu).
- [r6_export_formats.go](../../services/submission-engine-service/internal/application/r6_export_formats.go): Generator murni Go tanpa dependensi pihak ketiga untuk CSV, OpenXML `.xlsx` (dengan netralisasi formula spreadsheet + escaping XML), JSON (`teman-dinamis.export.v1`), PDF 1.4 ringkasan, dan `ATTENDANCE_PDF` yang menyematkan tanda tangan PNG privat berizin (dikompositkan ke latar putih + RGB `FlateDecode` XObject).
- [r6_export_jobs.go](../../services/submission-engine-service/internal/application/r6_export_jobs.go), [responses.go](../../services/submission-engine-service/internal/application/responses.go), [attachment_download.go](../../services/submission-engine-service/internal/application/attachment_download.go), [main.go](../../services/submission-engine-service/cmd/server/main.go): Siklus hidup job snapshot (`EXPORT_JOB_CREATE`, `EXPORT_JOB_LIST`, `DOWNLOAD_EXPORT_JOB`), pencatatan audit `submission.asset_reads` untuk tanda tangan yang disematkan dan `submission.pdp_access_logs` untuk ekspor PDP terbuka, penegakan kedaluwarsa (`EXPORT_JOB_EXPIRED`), dan kesiapan migrasi v17.
- [r6_analytics_export_test.go](../../services/submission-engine-service/internal/application/r6_analytics_export_test.go): Uji unit `TestR61QuizAnalyticsEmptyAndComputed` dan `TestR62ExportFormatsXLSXJSONAndAttendancePDF`.

### Layanan `form-schema-service`, `analytics-aggregation-service`, & `gateway`
- [response_http.go](../../services/form-schema-service/internal/forms/response_http.go) & [http.go](../../services/form-schema-service/internal/forms/http.go): Rute `POST /responses/quiz-analytics`, `POST /responses/export-jobs`, `POST /responses/export-jobs-list`, dan `GET /responses/export-jobs/{job}/download` (memverifikasi ulang kepemilikan & lingkup tiap unduhan, memetakan kedaluwarsa ke HTTP `410 Gone`, menolak Grader & non-pemilik `403`, dan menegakkan `pdp:responses:export` bila `unmask=true`).
- [analytics-aggregation-service/cmd/server/main.go](../../services/analytics-aggregation-service/cmd/server/main.go): Menambahkan filter tanggal (`?from=&to=&days=`) dan agregat `unit_breakdown` serta `quiz_graded`/`quiz_released` per formulir/unit tanpa pernah mengekspos detail respons, kunci kuis, atau tanda tangan.
- [infra/nginx/default.conf](../../infra/nginx/default.conf): Mengalirkan `responses/export-jobs/{uuid}/download` dengan `proxy_buffering off`.

### Antarmuka (`web-client`)
- [QuizAnalyticsPanel.jsx](../../web-client/src/components/QuizAnalyticsPanel.jsx): Tab `Analitik & Butir` berisi grafik tren harian, kartu statistik kuis, grafik distribusi skor, dan `DataTable` analisis butir beserta definisi indikator dan tombol cetak.
- [ResponsesPanel.jsx](../../web-client/src/components/ResponsesPanel.jsx): Tab `Analitik & Butir`, pemilih format snapshot ekspor (`XLSX`, `JSON`, `PDF`, `ATTENDANCE_PDF`, `CSV`), riwayat snapshot sesi dengan checksum SHA-256, dan tombol cetak.
- [AccountDashboard.jsx](../../web-client/src/pages/AccountDashboard.jsx): Ringkasan tren 7 hari & jumlah nilai kuis non-PII pada kartu Beranda.
- [ux-polish.css](../../web-client/src/styles/ux-polish.css): Gaya aditif `.r6-*` serta aturan `@media print` untuk cetak bersih formulir/respons/analitik.

## 2. Pemeriksaan dan bukti PASS/FAIL

| Pemeriksaan | Perintah | Hasil |
| --- | --- | --- |
| Uji unit R6 (`submission-engine-service`) | `cd services/submission-engine-service; go test -v ./internal/application -run TestR6` | **PASS** (2/2 tes lulus) |
| Uji unit `analytics-aggregation-service` & `form-schema-service` | `cd services/analytics-aggregation-service; go test -v ./...; cd ../form-schema-service; go test ./...` | **PASS** |
| Build Docker & `go test`/`vite build`/`nginx -t` (4 layanan + `form-publisher`) | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis up -d --build --no-deps submission-engine-service form-schema-service form-publisher analytics-aggregation-service gateway` | **PASS** |
| Smoke E2E live R6.1 & R6.2 | `node scripts/smoke-r6-analytics-portability.cjs` | **PASS** (R6.1a, R6.1b, R6.2 lulus + cleanup) |
| Verifikasi bundel UI live di gateway | `Invoke-WebRequest http://127.0.0.1:18080/` (`/assets/index-NqGRUt0h.js`, `/assets/index-BmMdqhL9.css`) | **PASS** (8/8 penanda JS/CSS R6 & `@media print`) |
| Regresi Fase R5 (`smoke-r5-quiz-exam.cjs`) | `node scripts/smoke-r5-quiz-exam.cjs` | **PASS** (4/4 kelompok skenario) |
| Kesehatan seluruh stack Docker (`teman-dinamis`) | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis ps` | **PASS** (9/9 layanan berjalan/healthy) |
| Otomasi browser E2E (Playwright) & UAT antarmuka Owner | — | **BELUM DIJALANKAN** (Playwright belum terpasang di host; UAT direncanakan pada R8) |

## 3. Batasan jujur & risiko residual
- **PDF multi-bahasa / karakter non-Latin:** Generator PDF 1.4 bawaan menggunakan `Helvetica`/`WinAnsiEncoding` tanpa embedding font TTF besar; karakter non-Latin akan disubstitusi aman (`?`) agar stream PDF tetap valid.
- **Integrasi Google Sheets (`E04`), Sertifikat/QR (`U13`), & Asisten AI (`U15`):** Tetap berada pada cakupan Fase **R7** (tidak diklaim selesai pada R6).

# Bukti verifikasi lokal Fase R7 (R7.1–R7.3)

**Tanggal verifikasi:** 19 November 2026  
**Cakupan:** Keunggulan & Integrasi — R7.1 (Asisten AI Indonesia berstatus jujur `BLOCKED_PROVIDER` tanpa provider, kontrol budget harian, provenance, isolasi nol-PII/nol-respons/nol-tanda-tangan, serta validasi server atas usulan sebelum diterapkan ke draf), R7.2 (kalkulasi lanjut tersandbox multi-isian/biner di klien & server, ledger Sertifikat Kelulusan & verifikasi QR publik minimal `/verify/{code}` + pencabutan segera, serta katalog ekstensi & konektor terkurasi Teman Belajar/Webhook HTTPS/Google Sheets dengan scope minimum, deduplikasi retry, dan pencabutan efektif), dan R7.3 (progres lintas sesi & ketahanan offline/koneksi buruk dengan pembedaan eksplisit `LOCAL_SAVED`/`SYNCING`/`SERVER_ACCEPTED`/`VERSION_CONFLICT`, deteksi perubahan versi/token, serta pembersihan data PDP pada perangkat bersama).  
**Batasan UI (*UI Shell Freeze*):** Seluruh elemen UI R7 bersifat aditif di dalam panel Pengaturan → Integrasi, detail respons Owner, hasil peserta, halaman publik baru `/verify/{code}`, dan banner status offline responden; shell utama tidak diubah.

## 1. Ringkasan perubahan utama

### Kontrak & kalkulasi tersandbox (`contracts/form`)
- [layout.go](../../contracts/form/layout.go) & [r7_layout_test.go](../../contracts/form/r7_layout_test.go): Memperluas `Math` dengan operator tersandbox `MIN`, `MAX`, `AVG`, `PERCENT`, `DIFF_ABS` dan dukungan multi-isian `operands` (`SUM`, `AVG`, `MIN`, `MAX` untuk 2–20 field numerik), serta penolakan ekspresi/operator arbitrer (`EVAL`).
- [layout_copy.go](../../services/form-schema-service/internal/forms/layout_copy.go): Pemetaan ulang ID `operands` saat duplikasi/impor draf.

### Layanan `form-schema-service`
- [r7_ai_extensions.go](../../services/form-schema-service/internal/forms/r7_ai_extensions.go), [integrations_p3.go](../../services/form-schema-service/internal/forms/integrations_p3.go), [http.go](../../services/form-schema-service/internal/forms/http.go), [response_http.go](../../services/form-schema-service/internal/forms/response_http.go):
  - `POST /entities/{entity}/drafts/{draft}/ai-validate-proposal`: Memvalidasi usulan AI terhadap allowlist tipe field, blok di luar cakupan, kompilasi skema, dan penilaian UU PDP sebelum diterapkan ke draf; mengembalikan `provenance` (`provider`, `model`, `prompt_hash`, `validated_at`, `reviewed_by`) dengan `auto_publish_blocked: true` dan `requires_owner_review: true`.
  - `GET /entities/{entity}/extensions/catalog`: Katalog konektor terkurasi (`teman_belajar`, `webhook_https`, `google_sheets`, `ai_assist_id`) beserta scope minimum, kebijakan nol-PII, budget harian AI, dan status jujur `ACTIVE`/`BLOCKED_PROVIDER`.
  - Rute manajemen Owner untuk sertifikat (`certificates-list`, `certificate-issue`, `certificate-revoke`) dan konektor (`connectors-list`, `connector-grant`, `connector-revoke`, `connector-dispatch`), menolak Grader `403`.

### Layanan `submission-engine-service` & `gateway`
- [018_certificates_and_connectors.sql](../../services/submission-engine-service/migrations/018_certificates_and_connectors.sql) & [019_certificate_verify_policy.sql](../../services/submission-engine-service/migrations/019_certificate_verify_policy.sql) (+ [migrate.sh](../../services/submission-engine-service/migrations/migrate.sh)): Migrasi aditif `submission.certificates`, `submission.connector_grants`, `submission.connector_deliveries` dengan `FORCE ROW LEVEL SECURITY`, ditambah fungsi `SECURITY DEFINER` `submission.verify_certificate(text)` ber-policy `verify_by_code` ketat yang hanya mengembalikan 8 kolom non-PII untuk tepat satu `verify_code` (`schema_version = 19`).
- [r7_certificates.go](../../services/submission-engine-service/internal/application/r7_certificates.go): Ledger sertifikat kelulusan (mewajibkan `GRADED`, `released`, dan `Passed == true` untuk mode `QUIZ`, menolak gagal/belum lepas dengan `409 CERTIFICATE_NOT_ELIGIBLE`), pencabutan beralasan (`REVOKED`), lampiran metadata sertifikat pada `/result`, dan verifikasi publik `GET /certificates/verify/{code}` bebas PII.
- [r7_connectors.go](../../services/submission-engine-service/internal/application/r7_connectors.go) & [r7_certificates_connectors_test.go](../../services/submission-engine-service/internal/application/r7_certificates_connectors_test.go): Grant konektor terkurasi anti-SSRF, penolakan jujur `BLOCKED_PROVIDER` untuk Google Sheets tanpa OAuth, pengiriman non-PII terdeduplikasi (`UNIQUE(grant_id, delivery_key)`), dan penolakan segera `403 CONNECTOR_REVOKED` pasca pencabutan.
- [infra/nginx/default.conf](../../infra/nginx/default.conf): Rute publik `/verify/{code}` (`noindex, nofollow`, `Cache-Control: no-store`, `frame-ancestors 'none'`).

### Antarmuka (`web-client`)
- [layout.js](../../web-client/src/fields/layout.js): Penyelarasan kalkulasi tersandbox R7.2 dengan server.
- [offlinePdpStore.js](../../web-client/src/api/offlinePdpStore.js) & [RespondentPage.jsx](../../web-client/src/components/RespondentPage.jsx): Status eksplisit `SYNC_STATES` (`LOCAL_SAVED`, `SYNCING`, `SERVER_ACCEPTED`, `VERSION_CONFLICT`), pemulihan progres lokal lintas sesi non-PDP dengan deteksi konflik versi & perubahan token, serta pembersihan otomatis data PDP pada perangkat bersama.
- [VerifyCertificatePage.jsx](../../web-client/src/components/VerifyCertificatePage.jsx), [ParticipantResult.jsx](../../web-client/src/components/ParticipantResult.jsx), [main.jsx](../../web-client/src/main.jsx): Halaman publik `/verify/{code}` dan kartu sertifikat + QR lokal (`QrCodeCanvas`) pada hasil peserta.
- [IntegrationsPanel.jsx](../../web-client/src/components/IntegrationsPanel.jsx), [ResponsesPanel.jsx](../../web-client/src/components/ResponsesPanel.jsx), [ux-polish.css](../../web-client/src/styles/ux-polish.css): Katalog konektor terkurasi + grant/pencabutan dan tombol penerbitan sertifikat Owner.

## 2. Pemeriksaan dan bukti PASS/FAIL

| Pemeriksaan | Perintah | Hasil |
| --- | --- | --- |
| Uji unit kalkulasi tersandbox `contracts/form` | `cd contracts/form; go test -v ./... -run TestR72` | **PASS** |
| Uji unit anti-SSRF konektor `submission-engine-service` | `cd services/submission-engine-service; go test -v ./internal/application -run TestR72` | **PASS** |
| Build Docker & `go test`/`vite build`/`nginx -t` (`submission-engine-service`, `form-schema-service`, `form-publisher`, `gateway`) | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis up -d --build --no-deps ...` | **PASS** |
| Smoke E2E live R7.1, R7.2, R7.3 | `node scripts/smoke-r7-excellence-integrations.cjs` | **PASS** (R7.2a, R7.1, R7.2b, R7.2c lulus + cleanup) |
| Verifikasi bundel UI live di gateway | `Invoke-WebRequest http://127.0.0.1:18080/` (`/assets/index-BFvKPDJv.js`, `/assets/index-Bp-2_4nE.css`) | **PASS** (7/7 penanda R7.1–R7.3 termasuk `VERSION_CONFLICT`, `LOCAL_SAVED`, `Verifikasi Sertifikat Digital`) |
| Regresi Fase R6 (`smoke-r6-analytics-portability.cjs`) | `node scripts/smoke-r6-analytics-portability.cjs` | **PASS** (3/3 kelompok skenario) |
| Simulasi offline browser otomatis (Playwright) & kredensial provider eksternal | — | **BELUM DIJALANKAN / `BLOCKED_PROVIDER`** (Playwright belum terpasang di host; Google Sheets OAuth & Provider AI Indonesia menunggu kredensial/keputusan Owner) |

## 3. Batasan jujur (`BLOCKED_PROVIDER`)
- **Asisten AI Indonesia (`E02`, `U15`):** Seluruh kontrol keamanan, budget, provenance, dan validasi proposal server aktif; pemanggilan model eksternal berstatus **`BLOCKED_PROVIDER`** hingga Owner menetapkan `AI_PROVIDER_URL` dan kebijakan biaya.
- **Google Sheets (`E04`):** Berstatus **`BLOCKED_PROVIDER`** hingga kredensial OAuth (`GOOGLE_SHEETS_OAUTH_CLIENT_ID`) ditetapkan.
- **Uji browser offline/WCAG/beban/UAT:** Menjadi cakupan Fase **R8**.

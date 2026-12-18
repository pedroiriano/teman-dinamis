# Bukti Pelaksanaan Fase P3 — Integrasi Bersyarat R7 (6 Kelompok / 7 Blok), Isolasi Analitik Non-PII, & Ketahanan Offline/Kriptografi PDP

Tanggal: 19 November 2026  
Acuan: [ADR-0006](../arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md), [Kontrak Kebijakan PDP & Ekstensi](../../contracts/pdp-policy-and-extensions.md), [FASE.md](FASE.md), [MATRIKS-FITUR-V3.md](MATRIKS-FITUR-V3.md).

## 1. Ringkasan Perubahan per Irisan

### P3.1 — 6 Kelompok (7 Blok) Bersyarat Keamanan & Penolakan 4 Blok Di Luar Cakupan
1. **Penolakan Eksplisit 4 Blok Di Luar Cakupan (ADR-0006 §2.4):**
   - [contracts/form/richtext.go](../../contracts/form/richtext.go) (`ValidateNotOutOfScope`) dan [services/form-schema-service/internal/forms/model.go](../../services/form-schema-service/internal/forms/model.go) secara eksplisit menolak `nfc_reader`, `live_tracking`, `payment_gateway`, `database_query` (`get_data_from_database`) dengan kode `BLOCK_OUT_OF_SCOPE`.
2. **Kelompok 1 — `Rich Text Editor` (`rich_text`, subset Markdown aman tanpa HTML/JS bebas):**
   - Ditambahkan secara aditif (`teman-dinamis/4`) pada [registry.json](../../services/form-schema-service/internal/schema/registry.json), [contracts/form/richtext.go](../../contracts/form/richtext.go), [contracts/form/compiler.go](../../contracts/form/compiler.go), [services/submission-engine-service/internal/domain/activation.go](../../services/submission-engine-service/internal/domain/activation.go), dan runtime DLP pada [pdp_crypto.go](../../services/submission-engine-service/internal/application/pdp_crypto.go).
   - Menolak seluruh tag HTML mentah (`<script>`, `<img>`, `<svg>`, `<iframe>`, `<a>`, komentar HTML), skema berbahaya (`javascript:`, `vbscript:`, `data:`), atribut `on*=`, dan tautan non-HTTPS.
   - UI [RichTextField.jsx](../../web-client/src/components/RichTextField.jsx) merender pratinjau Markdown murni sebagai elemen React tanpa `dangerouslySetInnerHTML`, terintegrasi pada [FieldRenderer.jsx](../../web-client/src/components/FieldRenderer.jsx) dan Select2 [FieldTypePicker.jsx](../../web-client/src/components/FieldTypePicker.jsx).
3. **Kelompok 2 — `GET Data from REST APIs` (Perluasan Anti-SSRF, Allowlist, Secret Server, & Cache TTL):**
   - [services/form-schema-service/internal/forms/sources.go](../../services/form-schema-service/internal/forms/sources.go) menambahkan validasi IP dial-time anti-SSRF (memblokir loopback, RFC1918 private, link-local/cloud metadata `169.254.169.254`, CGNAT `100.64.0.0/10`, IPv6 ULA/link-local), allowlist host opsional (`FORM_REST_ALLOWLIST`), pemblokiran redirect, pembacaan kredensial khusus server (`auth_header` + `secret_env`/`secret_file`) tanpa bocor ke draf/metadata klien, serta cache TTL terbatas (maks. 300 dtk).
4. **Kelompok 3 — `GET Data from other Apps` (Lookup *Read-Only* Antar-Formulir Bebas PII):**
   - Endpoint `GET /entities/{entity}/lookup-sources` dan `POST /entities/{entity}/drafts/{draft}/lookup-options` pada [integrations_p3.go](../../services/form-schema-service/internal/forms/integrations_p3.go) + aksi gRPC `LOOKUP_VALUES` pada [p3_extensions.go](../../services/submission-engine-service/internal/application/p3_extensions.go).
   - Menegakkan RLS/ACL `draft_access`, menyembunyikan serta menolak keras kolom berklasifikasi PDP/sensitif (`403 LOOKUP_PII_FORBIDDEN`), dan hanya menarik nilai unik non-PII non-terenkripsi.
5. **Kelompok 4 — `Microsoft Excel (.xlsx)` / `CSV` (ClamAV + Penetralan Formula) & `Google Sheets` (`BLOCKED_PROVIDER`):**
   - Endpoint `POST /entities/{entity}/drafts/{draft}/import-options` ([integrations_p3.go](../../services/form-schema-service/internal/forms/integrations_p3.go), batas 2 MiB pada [infra/nginx/default.conf](../../infra/nginx/default.conf)): memindai berkas melalui **ClamAV `INSTREAM`**, mem-parse `.xlsx` (stdlib `archive/zip` + `encoding/xml` dengan batas anti-zip-bomb 4 MiB) atau `.csv`, menetralkan prefiks formula (`=`, `+`, `-`, `@`), dan menolak nilai 16–18 digit menyerupai NIK/NIP (`422 IMPORT_PII_DETECTED`).
   - Konektor `Google Sheets` dilaporkan jujur sebagai `BLOCKED_PROVIDER` (menunggu kredensial OAuth scope minimum `spreadsheets.readonly` + revokasi).
6. **Kelompok 5 — `Geo-Address` (Persetujuan Lokasi + `BLOCKED_PROVIDER`):**
   - Endpoint `POST /api/respond/forms/{form}/geo-address` ([p3_extensions.go](../../services/submission-engine-service/internal/application/p3_extensions.go)) mewajibkan tiket intake valid + `geo_consent_accepted: true` (`422 GEO_CONSENT_REQUIRED`), menolak jujur `503 BLOCKED_PROVIDER` bila `GEO_GEOCODER_URL` belum dikonfigurasi, dan tidak mencatat koordinat ke log server.
7. **Kelompok 6 — `AI` R7.1 (Provenance, Anggaran, Persetujuan Pemilik, & Isolasi Nol-PII):**
   - Endpoint `POST /entities/{entity}/drafts/{draft}/ai-assist` ([integrations_p3.go](../../services/form-schema-service/internal/forms/integrations_p3.go)) menolak permintaan yang meminta respons/tanda tangan atau memuat pola NIK/NIP/email/HP (`422 AI_PII_CONTEXT_FORBIDDEN`), membuang seluruh field PDP dari konteks draf, membatasi kuota harian per entitas, mengembalikan `503 BLOCKED_PROVIDER` saat `AI_PROVIDER_URL` belum ditetapkan, serta memvalidasi saran server-side dengan `applied: false` & `provenance` bila provider aktif.
   - Panel UI [IntegrationsPanel.jsx](../../web-client/src/components/IntegrationsPanel.jsx) terpasang pada **Pengaturan → Integrasi (P3)** di [DraftEditor.jsx](../../web-client/src/pages/DraftEditor.jsx).

### P3.2 — Isolasi Analitik Non-PII (`analytics-aggregation-service`) & Ketahanan Offline PDP (IndexedDB R7.3)
- **Layanan Go ke-5 — [services/analytics-aggregation-service](../../services/analytics-aggregation-service/):**
  - Migrasi aditif terisolasi [001_foundation.sql](../../services/analytics-aggregation-service/migrations/001_foundation.sql) dengan role `analytics_owner`/`analytics_runtime`, skema `analytics` (`processed_events`, `form_daily_aggregates`), dan `FORCE ROW LEVEL SECURITY` per `(entity_id, unit_id)`.
  - Penjaga anti-PII berlapis (`ValidateAndDecodeNonPIIEvent`) pada [cmd/server/main.go](../../services/analytics-aggregation-service/cmd/server/main.go) menolak setiap payload event yang mengandung `answers`, `ciphertext`, `masked_preview`, `signature`, `email`, `nik`/`nip`, atau `answer_key` (`400 PII_PROJECTION_FORBIDDEN`).
  - Konsumsi event idempoten dari outbox `submission-engine-service` ([event_delivery.go](../../services/submission-engine-service/internal/application/event_delivery.go)); endpoint internal `/api/analytics/internal/` diblokir 404 di [infra/nginx/default.conf](../../infra/nginx/default.conf).
  - Terintegrasi pada ringkasan Beranda di [AccountDashboard.jsx](../../web-client/src/pages/AccountDashboard.jsx) menampilkan agregat non-PII otoritatif.
- **Offline PDP IndexedDB (R7.3):**
  - [offlinePdpStore.js](../../web-client/src/api/offlinePdpStore.js) & [RespondentPage.jsx](../../web-client/src/components/RespondentPage.jsx): membedakan status jujur `Tersimpan lokal (belum diterima server)` vs. tanda terima resmi server; untuk formulir ber-PDP tidak pernah menulis plaintext PII ke `localStorage`/IndexedDB (memakai kunci Web Crypto AES-256-GCM efemeral memori tab yang otomatis dibersihkan saat submit berhasil, `pagehide` perangkat bersama, atau tombol **Bersihkan data lokal**).

### P3.3 — Rotasi Kunci DEK/KEK & Profil IAM, Uji Penetrasi Unmask, & Integritas Dump Terenkripsi
- **Rotasi kunci kriptografi:**
  - `RotateFormDEK` & `RewrapFormKeyMaterial` pada [pdp_crypto.go](../../services/submission-engine-service/internal/application/pdp_crypto.go) membuktikan rotasi epoch DEK (`e1` → `e2`) tanpa memutus dekripsi respons historis, rotasi KEK (`KEK-1` → `KEK-2`) tanpa menulis ulang baris respons, serta konsistensi *Blind Index*.
  - `RewrapProfileField` pada [profile_crypto.go](../../services/iam-rbac-service/internal/iam/profile_crypto.go) membuktikan rotasi kunci enkripsi profil akun IAM (`employee_id`/`phone`).
- **Uji penetrasi & dump terenkripsi:** Admin non-pemilik ditolak `403` saat mencoba `POST /responses/unmask`; pemeriksaan langsung `submission.responses`, `analytics.form_daily_aggregates`, dan `pg_dump` mengonfirmasi nol plaintext PII/NIK/NIP.

## 2. Perintah & Hasil Verifikasi Aktual

| Pemeriksaan | Perintah Aktual | Hasil |
| --- | --- | --- |
| Unit test `contracts/form` (Rich Text XSS, 4 blok out-of-scope) | `cd contracts/form; go test -v ./...` | **PASS** (7/7) |
| Unit test `form-schema-service` (SSRF, allowlist, cache, Excel/CSV, lookup PII, AI nol-PII) | `cd services/form-schema-service; go test ./...` | **PASS** |
| Unit test `submission-engine-service` (rotasi DEK/KEK, AAD, runtime DLP) | `cd services/submission-engine-service; go test ./...` | **PASS** |
| Unit test `iam-rbac-service` (rotasi kunci profil akun) | `cd services/iam-rbac-service; go test ./...` | **PASS** |
| Unit test `notification-audit-service` | `cd services/notification-audit-service; go test ./...` | **PASS** |
| Unit test `analytics-aggregation-service` (tolak PII di proyeksi) | `cd services/analytics-aggregation-service; go test -v ./...` | **PASS** |
| Build & start seluruh stack 5 layanan Go + gateway (`vite build` + `nginx -t`) | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis up -d --build ...` | **PASS** (9 container aktif & healthy) |
| E2E Fase P3 (P3.1a–e, P3.2, P3.3) pada stack aktual + ClamAV + Postgres | `node scripts/smoke-p3-integrations-analytics-pdp.cjs` | **PASS** (7/7 skenario, cleanup bersih) |
| Regresi E2E Fase P2 & Fase P1 | `node scripts/smoke-p2-encryption-blocks.cjs` & `node scripts/smoke-p1-pdp.cjs` | **PASS** (6/6 P2 & 5/5 P1) |
| Verifikasi bundle UI aktif di gateway (`http://127.0.0.1:18080/`) | Cek HTTP bundle CSS/JS aktif memuat `.richtext-toolbar`, `.p3-status-grid`, `.offline-pdp-banner`, `teman_dinamis_offline_v1`, `Integrasi (P3)`, `Analitik non-PII:` | **PASS** |
| Verifikasi skema `pg_dump` (`analytics` + `submission`) | `docker-compose exec -T postgres pg_dump -U teman_admin -d teman_dinamis --schema=analytics --schema=submission --schema-only` | **PASS** (79.107 byte valid) |

## 3. Batas Status, Item Belum Dijalankan, & Risiko Residual
- **`BLOCKED_PROVIDER`:** Integrasi eksternal `Google Sheets` (OAuth), `Geo-Address` (provider *reverse geocoding*), dan `Asisten AI Indonesia` (provider + kuota anggaran) tetap menampakkan status belum tersedia (`503 BLOCKED_PROVIDER`) secara jujur hingga ditetapkan oleh Owner/Diskominfo.
- **`BLOCKED_POLICY`:** Strategi KMS/KEK produksi, prosedur rotasi kunci operasional, serta kebijakan batas masa retensi data nyata menunggu penetapan resmi Owner/PPID sebelum pembukaan data masyarakat.
- **Belum dijalankan di lokal:** Uji browser otomatis WCAG 2.2 AA / reflow 320px (Playwright tidak terpasang di host), uji pemulihan penuh (*full restore drill* ke instance DB terpisah + volume aset privat), dan berita acara UAT bersama PPID/OPD (bagian gerbang R8.3).

# Bukti Implementasi Fase P2 — Enkripsi Per-Field, Blind Index, Retensi Otomatis, & 9 Blok Aditif (`teman-dinamis/4`)

Tanggal: 19 November 2026  
Acuan: [ADR-0006](../arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md), [kontrak PDP & ekstensi](../../contracts/pdp-policy-and-extensions.md), [rencana fase](FASE.md).

## Ringkasan Perubahan

1. **Kunci Lokal Terpisah (`compose.yaml`, `scripts/setup-local.ps1`)**
   - Menambahkan secret lokal terpisah `./.local/secrets/iam_profile_key` (`IAM_PROFILE_KEY_FILE`, terpisah dari `IAM_MFA_KEY_FILE`) dan `./.local/secrets/submission_pdp_kek` (`SUBMISSION_PDP_KEK_FILE`).
   - Parameter produksi (KMS/KEK operasional dan retensi data nyata) tetap `BLOCKED_POLICY` hingga ditetapkan Owner/PPID.
2. **P2.1a — Enkripsi Kolom & Blind Index Profil Akun (`iam-rbac-service`)**
   - Migrasi aditif [005_profile_pdp_encryption.sql](../../services/iam-rbac-service/migrations/005_profile_pdp_encryption.sql): kolom `employee_id_enc`, `employee_id_masked`, `employee_id_blind`, `phone_enc`, `phone_masked`, `phone_blind` + index blind.
   - [profile_crypto.go](../../services/iam-rbac-service/internal/iam/profile_crypto.go) & [profile_crypto_test.go](../../services/iam-rbac-service/internal/iam/profile_crypto_test.go): AES-256-GCM + AAD terikat `iam-profile|<account_id>|<column>`, HMAC-SHA256 blind index, backfill aditif saat startup yang membersihkan kolom plaintext lama, serta dekripsi teraudit pada [rbac_users.go](../../services/iam-rbac-service/internal/iam/rbac_users.go).
3. **P2.1b & P2.2 — Envelope Encryption Per-Field, Runtime DLP, Blind Index, Masking Default, Unmask/Ekspor Teraudit, & Retensi Otomatis (`submission-engine-service`, `form-schema-service`, `contracts/events`, `web-client`)**
   - Migrasi aditif [012_pdp_encryption_retention.sql](../../services/submission-engine-service/migrations/012_pdp_encryption_retention.sql), [013_pdp_outbox_events.sql](../../services/submission-engine-service/migrations/013_pdp_outbox_events.sql), [014_pdp_purge_policy.sql](../../services/submission-engine-service/migrations/014_pdp_purge_policy.sql), [015_pdp_purge_select_policies.sql](../../services/submission-engine-service/migrations/015_pdp_purge_select_policies.sql): tabel `submission.form_keys`, `submission.pdp_blind_indexes`, `submission.field_sequences`, `submission.pdp_access_logs`, kolom retensi/DLP pada `submission.responses`, dan fungsi `SECURITY DEFINER` `submission.purge_expired_pdp(batch_limit)`.
   - [pdp_crypto.go](../../services/submission-engine-service/internal/application/pdp_crypto.go) & [pdp_crypto_test.go](../../services/submission-engine-service/internal/application/pdp_crypto_test.go): KEK membungkus DEK & blind key per form, enkripsi AES-256-GCM dengan AAD `entity|unit|form|version|submission|field|pii_class`, runtime DLP NIK/NIP pada teks bebas (`ENCRYPT_AND_FLAG`), Blind Index keunikan (`409 DUPLICATE_VALUE`), masking deterministik default, dekripsi teraudit, dan worker periodik `RunPDPRetentionCleanup`.
   - [intake.go](../../services/submission-engine-service/internal/application/intake.go), [responses.go](../../services/submission-engine-service/internal/application/responses.go), [export.go](../../services/submission-engine-service/internal/application/export.go), [response_http.go](../../services/form-schema-service/internal/forms/response_http.go), [contracts/events/response.go](../../contracts/events/response.go): default `READ`/`SUMMARY`/`Export` selalu tersamar; aksi `UNMASK` (`pdp:responses:unmask`) dan `Export?unmask=1` (`pdp:responses:export`) khusus pemilik berizin dengan audit wajib bebas plaintext; admin non-pemilik ditolak `403`.
   - UI `web-client`: dialog buka nilai PDP teraudit & ekspor CSV terbuka di [ResponsesPanel.jsx](../../web-client/src/components/ResponsesPanel.jsx) + lencana enkripsi AES-256-GCM di [RespondentPage.jsx](../../web-client/src/components/RespondentPage.jsx).
4. **P2.3 — Sembilan Blok Aditif (`teman-dinamis/4`)**
   - [contracts/form/model.go](../../contracts/form/model.go), [compiler.go](../../contracts/form/compiler.go), [pdp.go](../../contracts/form/pdp.go), [pdp_test.go](../../contracts/form/pdp_test.go), [registry.json](../../services/form-schema-service/internal/schema/registry.json), [model.go](../../services/form-schema-service/internal/forms/model.go), [activation.go](../../services/submission-engine-service/internal/domain/activation.go), [attachments.go](../../services/submission-engine-service/internal/application/attachments.go), dan `web-client` ([FieldTypeOptions.jsx](../../web-client/src/components/FieldTypeOptions.jsx), [FieldEditor.jsx](../../web-client/src/components/FieldEditor.jsx), [FieldRenderer.jsx](../../web-client/src/components/FieldRenderer.jsx), [BuilderGuide.jsx](../../web-client/src/components/BuilderGuide.jsx), [pdp.js](../../web-client/src/fields/pdp.js), [control-labels.js](../../web-client/src/fields/control-labels.js), [ux-polish.css](../../web-client/src/styles/ux-polish.css)):
     - `toggle`, `counter`, `tags`, `slider`, `address` (pemicu PDP Umum), `unique_numbering` (atomik non-PII, menolak prefix NIK/NIP/KTP), `code_scanner`, `gps_location` (pemicu PDP Umum), dan `audio` (pemicu PDP Spesifik + pemindaian ClamAV R4.2).
     - Kompatibilitas penuh untuk profil `teman-dinamis/1..3` tetap terjaga.

## Hasil Verifikasi Lokal (Fixture Sintetis 100%, Cleanup Otomatis)

| Pemeriksaan | Perintah | Status | Catatan |
| --- | --- | --- | --- |
| Unit test `contracts/form` | `cd contracts; go test -v ./form/...` | **PASS** | Termasuk `TestExtensionV4BlocksAndPDPTriggers` (9 blok v4 & lock override PDP). |
| Unit test `iam-rbac-service` | `cd services/iam-rbac-service; go test -v ./...` | **PASS** | Termasuk `TestProfileCipherRoundTripAndAADIsolation` (11/11 lulus). |
| Unit test `form-schema-service` | `cd services/form-schema-service; go test ./...` | **PASS** | Validasi 9 blok & kompatibilitas v1–v3 lulus. |
| Unit test `submission-engine-service` | `cd services/submission-engine-service; SCHEMA_FIXTURE_DIR=... go test -v ./...` | **PASS** | Termasuk `TestFieldEnvelopeEncryptionAndAADIsolation` & `TestRuntimeDLPAndMasking`. |
| Unit test `notification-audit-service` | Build Docker stage `go test ./...` | **PASS** | Kompatibel dengan 4 event PDP baru pada `contracts/events`. |
| Build image & migrasi stack | `docker-compose.exe up -d --build ...` + `iam-migrate` (`005`) + `submission-migrate` (`012`–`015`) | **PASS** | Seluruh 8 kontainer *Up/Healthy*; `vite build` & `nginx -t` lulus. |
| Smoke E2E Fase P2 | `node scripts/smoke-p2-encryption-blocks.cjs` | **PASS** | 6 skenario: enkripsi kolom + blind index profil IAM, 9 blok `teman-dinamis/4` + prefix anti-PII, envelope encryption AES-256-GCM + Runtime DLP + Blind Index `409 DUPLICATE_VALUE` + `unique_numbering` atomik, masking default + isolasi admin non-pemilik `403` + unmask/ekspor teraudit bebas plaintext di log/outbox, `purge_expired_pdp` menghapus ciphertext & blind index dengan total agregat utuh, serta kompatibilitas mundur `teman-dinamis/1`. |
| Regresi Fase P1 & IAM v4 | `node scripts/smoke-p1-pdp.cjs` & `node scripts/smoke-rbac-management.cjs` | **PASS** | Seluruh skenario P1 & RBAC lulus tanpa regresi. |
| Verifikasi bundle UI aktif | Cek HTTP `http://127.0.0.1:18080/` + aset JS Vite | **PASS** | Seluruh 9 blok baru & kontrol Unmask/Ekspor PDP termuat pada bundle aktif. |
| Uji browser otomatis (Playwright) / UAT PPID | — | **BELUM DIJALANKAN** | Playwright tidak terpasang di host; uji interaktif browser, mikrofon/GPS perangkat nyata, dan UAT PPID belum dijalankan. |

## Risiko Residual & Batas Cakupan

- **Kunci KEK/Profil lokal bersifat sintetis**: aktivasi produksi tetap memerlukan KMS/secret manager resmi dan kebijakan masa retensi Owner/PPID (`BLOCKED_POLICY`).
- **Uji regresi `smoke-r32-schema.cjs` lama**: akun `ROLE_FORM_CREATOR` lama pada skrip pra-P1 kini ditolak `403 PDP_SCOPE_FORBIDDEN` saat menerbitkan field `signature` — sesuai kebijakan baru ADR-0006 P1.2.
- **Integrasi eksternal R7 (6 kelompok / 7 blok), isolasi `analytics-aggregation-service`, dan mode offline PWA** berada pada cakupan **Fase P3** dan belum diaktifkan.

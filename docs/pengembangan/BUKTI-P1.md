# Bukti Implementasi Fase P1 — Guardrail Deteksi PDP, Pembatasan OPD/Unit, Panduan UI, & Masking Profil IAM

Tanggal: 19 November 2026  
Acuan: [ADR-0006](../arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md), [kontrak PDP & ekstensi](../../contracts/pdp-policy-and-extensions.md), [rencana fase](FASE.md).

## Ringkasan Perubahan

1. **P1.1 — Pemindai Deterministik 15 Pola UU PDP & Deklarasi (`contracts/form`, `form-schema-service`)**
   - [contracts/form/pdp.go](../../contracts/form/pdp.go) & [contracts/form/pdp_test.go](../../contracts/form/pdp_test.go): 15 pola RE2-safe (`PII_GENERAL`/`PII_SPECIFIC`) termasuk pemicu struktural (`signature`, `nik16`, `nip18`), validasi `pdp_declaration` (`purpose`, `legal_basis`, `retention_days`, `controller_unit_label`, `privacy_contact`), dan pengecualian *false-positive* beralasan ≥ 20 karakter (ditolak pada `nik16`/`nip18`/`signature`).
   - [services/form-schema-service/internal/forms/model.go](../../services/form-schema-service/internal/forms/model.go) & [storage.go](../../services/form-schema-service/internal/forms/storage.go): menyimpan `pdp_declaration` & `pdp_overrides` dalam metadata draf serta menghitung `pdp_assessment` saat hidrasi draf.
2. **P1.2 — Penegakan Kapabilitas Unit/Peran & Propagasi *Privacy Notice* (`form-schema-service`)**
   - [services/form-schema-service/internal/forms/publication_store.go](../../services/form-schema-service/internal/forms/publication_store.go), [publication_model.go](../../services/form-schema-service/internal/forms/publication_model.go), [quiz_http.go](../../services/form-schema-service/internal/forms/quiz_http.go), [http.go](../../services/form-schema-service/internal/forms/http.go):
     - `GET /workflow` menyertakan `pdp_assessment` dan `pdp_capabilities` (`collect_general`, `collect_specific`).
     - `POST /workflow/publish` menolak dengan `403 PDP_SCOPE_FORBIDDEN` bila peran/unit kurang kapabilitas, menolak `422 PDP_METADATA_REQUIRED` bila deklarasi belum lengkap, mencatat ringkasan override pada `workflow_events.reason`, tetap menerbitkan langsung oleh pemilik tanpa `IN_REVIEW`, serta meneruskan `pdp_notice` non-rahasia melalui proyeksi aktivasi gRPC.
3. **P1.3 — Persetujuan Responden Server, Masking Profil IAM, & Panduan UI (`submission-engine-service`, `iam-rbac-service`, `web-client`)**
   - Migrasi aditif [services/submission-engine-service/migrations/011_pdp_consent.sql](../../services/submission-engine-service/migrations/011_pdp_consent.sql) + penegakan `422 PDP_CONSENT_REQUIRED` pada [intake.go](../../services/submission-engine-service/internal/application/intake.go) & validasi `pdp_notice` pada [activation.go](../../services/submission-engine-service/internal/domain/activation.go).
   - [services/iam-rbac-service/internal/iam/rbac_users.go](../../services/iam-rbac-service/internal/iam/rbac_users.go) & [rbac_manage.go](../../services/iam-rbac-service/internal/iam/rbac_manage.go): penyamaran bawaan `employee_id` (NIP) dan `phone` pada daftar/ubah pengguna, pelestarian nilai asli saat sentinel tersamar dikirim balik, dan endpoint teraudit `POST /entities/{entity}/rbac/users/{user}/unmask` (`user:unmask_profile`, bebas plaintext PII di audit log).
   - `web-client`: [src/fields/pdp.js](../../web-client/src/fields/pdp.js), [BuilderGuide.jsx](../../web-client/src/components/BuilderGuide.jsx), [FieldEditor.jsx](../../web-client/src/components/FieldEditor.jsx), [DraftEditor.jsx](../../web-client/src/pages/DraftEditor.jsx), [PublicationPanel.jsx](../../web-client/src/components/PublicationPanel.jsx), [RbacAccessPanels.jsx](../../web-client/src/components/RbacAccessPanels.jsx), [RespondentPage.jsx](../../web-client/src/components/RespondentPage.jsx), dan [ux-polish.css](../../web-client/src/styles/ux-polish.css).

## Hasil Verifikasi Lokal (Fixture Sintetis 100%, Cleanup Otomatis)

| Pemeriksaan | Perintah | Status | Catatan |
| --- | --- | --- | --- |
| Unit test `contracts/form` | `cd contracts; go test -v ./form/...` | **PASS** | 15 pola PDP, override lock `nik16`/`nip18`/`signature`, validasi deklarasi & `notice_hash`. |
| Unit test `iam-rbac-service` | `cd services/iam-rbac-service; go test ./...` | **PASS** | Termasuk `TestMaskEmployeeIDAndPhone`. |
| Unit test `form-schema-service` | `cd services/form-schema-service; go test ./...` | **PASS** | Kompatibilitas kuis/proyeksi & draf lama lulus. |
| Unit test `submission-engine-service` | `cd services/submission-engine-service; SCHEMA_FIXTURE_DIR=... go test ./...` | **PASS** | Domain aktivasi + intake lulus. |
| Build image & migrasi stack | `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis up -d --build --force-recreate submission-migrate iam form-schema-service form-publisher submission-engine-service gateway` | **PASS** | Migrasi `011_pdp_consent.sql`, `vite build` (`node:26.13.1-alpine`), `nginx -t` lulus; seluruh 8 kontainer sehat. |
| Smoke E2E Fase P1 | `node scripts/smoke-p1-pdp.cjs` | **PASS** | 5 skenario: blokir `403 PDP_SCOPE_FORBIDDEN`, penolakan override `nik16` & izin override beralasan, `422 PDP_METADATA_REQUIRED` lalu terbit mandiri tanpa `IN_REVIEW`, `pdp_notice` + `422 PDP_CONSENT_REQUIRED` lalu simpan kolom konsen di PostgreSQL, masking NIP/kontak + edit aman + unmask teraudit bebas plaintext. |
| Regresi RBAC IAM v4 | `node scripts/smoke-rbac-management.cjs` | **PASS** | Pola, struktur, peran kustom, MFA, lintas tenant, dan audit lulus. |
| Regresi R1.1 Owner/ACL | `node scripts/smoke-r11-access.cjs` | **PASS** | Isolasi kepemilikan, kolaborator, RLS, dan lintas unit/entitas lulus. |
| Verifikasi bundle UI aktif | Cek HTTP `http://127.0.0.1:18080/` + aset JS Vite | **PASS** | Seluruh komponen PDP (Panduan, Kepatuhan PDP, Checklist, Privacy Notice, Unmask Profil) termuat di bundle aktif. |
| Uji browser otomatis (Playwright) / UAT PPID | — | **BELUM DIJALANKAN** | Playwright tidak terpasang di host; pemeriksaan visual interaktif & UAT PPID dilakukan manual/di lingkungan CI. |

## Risiko Residual & Batas Cakupan

- **Enkripsi per-field di PostgreSQL (AES-256-GCM + Blind Index + retensi otomatis)** belum aktif pada Fase P1 — dijadwalkan pada **Fase P2 (P2.1–P2.2)** sesuai ADR-0006.
- **Belum ada pengajuan produksi / data nyata**: seluruh uji memakai fixture sintetis dan dibersihkan otomatis di blok `finally`.

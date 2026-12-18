# Penutupan Evaluasi Kandidat R8 — TD-R8-20261123-01

23 November 2026 · Stack lokal `teman-dinamis` (`linux/amd64`, Docker Engine 29.9.3, Compose 5.7.1)

**Keputusan: LULUS penuh seluruh gerbang lokal (0 Critical / 0 High mentah di seluruh 8 image unik); tetap NO-GO produksi** karena gerbang non-lokal (protected CI pada repositori Git, kapasitas target 10.000 submit/detik di *staging* terdistribusi, kredensial/kebijakan pihak ketiga `BLOCKED_IDP`/`BLOCKED_PROVIDER`/`BLOCKED_POLICY`, audit *screen reader* manusia, dan berita acara UAT resmi) masih terbuka.

Dokumen ini memutakhirkan evaluasi kandidat sebelumnya ([TD-R8-20261120-01](BUKTI-R8-FASE4.md)) setelah:
1. Peralihan penuh ke **Nginx 1.31.9 Alpine Slim** dan **PostgreSQL 18.7 Alpine 3.24 (`su-exec`, ICU `en-US`)** dengan normalisasi pencarian Unicode seragam lintas layanan ([Bukti cutover](BUKTI-CUTOVER-POSTGRES-ALPINE.md), [Bukti gladi](BUKTI-GLADI-MIGRASI-POSTGRES.md)).
2. Penerapan komponen kanonis **Select2** di seluruh 70 *combo box* pada 24 berkas `web-client`.
3. **Optimasi jalur submit (`POST /api/respond/forms/{id}/responses`)**:
   - Caching *bounded* hasil kompilasi JSON Schema Draft 2020-12 ([compiler.go](../../contracts/form/compiler.go)) dan *snapshot* proyeksi *immutable* per `(form_id, version, version_hash)` ([intake.go](../../services/submission-engine-service/internal/application/intake.go)).
   - *Pipelining* SQL `pgx.Batch` pada fase baca (`set_config + pg_advisory_xact_lock + intake_ledger + form_gates`) dan fase tulis inti (`intake_ledger + responses + form_gates + response_outbox`) dalam satu transaksi atomik yang sama, memangkas round-trip jaringan dari 10 RT menjadi 4 RT tanpa melonggarkan RLS atau *advisory lock*.
   - Konfigurasi pool hangat `pgxpool` (`MinConns=4, MaxConns=24`) di [main.go](../../services/submission-engine-service/cmd/server/main.go) dan HTTP/1.1 `keepalive` *upstream* di [default.conf](../../infra/nginx/default.conf).

## Identitas kandidat

- **ID Kandidat**: `TD-R8-20261123-01`
- **SHA-256 `compose.yaml`**: `aa11c79c35e06b3d1d4e4badf9f9e9686a62413ad920e62c756db61c777eba2f`
- **Sidik sumber (`source.sha256`, 377 berkas)**: `ee3473345530f3490724ae7082e6ed1a767e761fa9cc6bfd1fb6653aabc2f70b`
- **Manifest lengkap**: [kandidat.json](../../.local/evidence/r8-20261123/kandidat.json) · [source.sha256](../../.local/evidence/r8-20261123/source.sha256) · [postflight.json](../../.local/evidence/r8-20261123/postflight.json)

| Layanan | Tag Image | Image ID (`linux/amd64`) | High | Critical |
| --- | --- | --- | ---: | ---: |
| `gateway` | `teman-dinamis-gateway` | `sha256:543c2f8a0f33523b859973f288a96ea546f437acbe00910280da19ef0d3d123c` | **0** | **0** |
| `postgres` | `teman-dinamis-postgres:18.7-alpine` | `sha256:1cd59607892a10145a395bc65fb8a44f349fc5490a00cd10467403e9a5268355` | **0** | **0** |
| `iam` | `teman-dinamis-iam:local` | `sha256:b00d2e21e99f0e57394f989217babbb05a0ee683e47b5ee2ecea8546fb5ab17f` | **0** | **0** |
| `form-schema-service` & `form-publisher` | `teman-dinamis-form-schema:local` | `sha256:6ce8b194eb032ba51599b45f35668109c4933626bac5e8d9b780a195247d9ab3` | **0** | **0** |
| `submission-engine-service` | `teman-dinamis-submission-engine:local` | `sha256:b6379602a60c4881467f589fa5328c89aaffe2b69c645d7d5000c397abad5176` | **0** | **0** |
| `notification-audit-service` | `teman-dinamis-notification:local` | `sha256:989b93767145b1c9d9f83a96c4bcba947c96240392f5bfd1a6ee3cd7a6123eb4` | **0** | **0** |
| `analytics-aggregation-service` | `teman-dinamis-analytics:local` | `sha256:b80d1c442f445d038e41df9ed92df26c4ae92f1282b136e8488b6cadfea9cc45` | **0** | **0** |
| `clamav` | `clamav/clamav:1.5.4@sha256:7054e3...` | `sha256:7054e3f34308c384ea43cd786ea17abf899bd44af40af9f1b099853d7a5c214e` | **0** | **0** |

## Hasil verifikasi gerbang rilis

| Gerbang | Hasil pada `TD-R8-20261123-01` | Bukti |
| --- | --- | --- |
| Keamanan image | **LULUS (0 High, 0 Critical mentah).** Trivy 0.76.2 offline (`--ignorefile=`, tanpa OpenVEX) memindai seluruh 8 image unik dan mencocokkan setiap `Metadata.ImageID` dengan kontainer aktif. | [scan-summary.json](../../.local/evidence/r8-20261123/scan-summary.json) |
| Dependensi frontend | **LULUS lokal.** `npm audit --audit-level=high` mengembalikan 0 High dan 0 Critical (`exit=0`). | [npm-audit.json](../../.local/evidence/r8-20261123/npm-audit.json) |
| R8.1 aksesibilitas, SEO, privasi & Select2 | **LULUS sampel lokal.** `smoke-r8-release.cjs --access` (SEO, canonical, sitemap, keyboard, axe WCAG 2.2 AA, reflow 320 px, offline) dan `select2-verify.cjs` (simulasi 96 unit kerja, tab grup otomatis, pencarian+sorotan, keyboard, axe WCAG 2.2 AA, mobile 320 px) lulus penuh. | [r8-access.log](../../.local/evidence/r8-20261123/r8-access.log) · [select2.log](../../.local/evidence/r8-20261123/select2.log) |
| R8.1/R7.3 offline PWA (konflik versi, token dicabut, blok PDP) | **LULUS penuh.** `smoke-r8-offline-pwa.cjs` membuktikan di browser Edge: (1) konflik versi `409 VERSION_CHANGED` saat offline menolak `v1` (0 commit), memuat ulang `v2`, mendeteksi konflik progres lokal `v1 → v2`, dan commit bersih pada `v2`; (2) token dicabut saat offline ditolak `403 INVITATION_INVALID` (0 commit, tanpa tanda terima palsu, draf IndexedDB otomatis dibersihkan); (3) seluruh blok PDP (`NIK`, `address`, `gps_location`, `signature`, nama, email) bebas plaintext di `localStorage`/`sessionStorage`/`IndexedDB` (AES-256-GCM efemeral tab) dan *auto-purge* saat reload tab. | [r8-offline-pwa.log](../../.local/evidence/r8-20261123/r8-offline-pwa.log) · [smoke-r8-offline-pwa.cjs](../../scripts/smoke-r8-offline-pwa.cjs) |
| Beban dasar & 60 detik (optimasi `p99`) | **LULUS integritas & target `p99` sisi server (`19 ms < 35 ms`).** Beban 60 detik (360 POST 681 byte, 6,01 submit/detik, 360 commit & receipt unik): `p99` klien turun dari **180 ms → 76 ms** (`p95 = 23 ms`), sementara log server Nginx mencatat **`p99 = 19 ms`** (`357/360 ≤ 19 ms`, maks `52 ms`). Beban dasar 60 POST: `p50 = 10 ms` server, `p95 = 24 ms` server (`27 ms` klien), `p99 = 55 ms` klien (turun dari `104 ms` baseline), burst 25 HTTP 201 / 11 HTTP 429 tepat sesuai commit. Selisih klien vs server berasal dari jitter loopback WSL2/Docker Desktop host Windows (berjalan bersama 16 kontainer proyek lain). Sasaran 10.000 submit/detik tetap menunggu *staging* terdistribusi. | [r8-sustained.cjs](../../.local/evidence/r8-fase4/r8-sustained.cjs) |
| Pemulihan & portabilitas R6 | **LULUS drill database terisolasi di atas PostgreSQL 18.7 Alpine.** `smoke-r6-analytics-portability.cjs --restore-drill` selesai dalam `7,56 detik` (usia snapshot `3,36 detik`), mencocokkan `responses`, `ledgers`, `grades`, `signatures` (byte PNG privat), dan `outbox`. | [r6-restore-drill.log](../../.local/evidence/r8-20261123/r6-restore-drill.log) |
| Kuis & penilaian R5 | **LULUS.** Bank soal berizin, paket acak beku, batas percobaan 403, deadline server 409, penilaian grader, pelepasan nilai owner, dan regrade massal berversi. | [r5-quiz.log](../../.local/evidence/r8-20261123/r5-quiz.log) |
| Pemeriksaan CI lokal | **LULUS lokal; protected CI belum terbukti.** `docker-compose config --quiet` (`exit=0`) serta `go test ./...` pada `contracts`, `submission-engine-service`, `form-schema-service`, dan `iam-rbac-service` seluruhnya lulus. Workspace belum terhubung ke repositori Git dengan *branch protection*. | [f12-local.yml](../../.github/workflows/f12-local.yml) |
| Postflight & kebersihan | **LULUS.** Seluruh 9 ID kontainer, 8 ID image, dan SHA-256 `compose.yaml` cocok 100% sebelum dan sesudah pengujian; `fixtureEntitiesRemaining = 0`. | [postflight.json](../../.local/evidence/r8-20261123/postflight.json) |

## Prasyarat tersisa untuk mengubah status menjadi GO Produksi

1. **Protected CI/CD**: inisialisasi/hubungkan repositori Git dengan *branch protection* yang mengeksekusi alur uji & Trivy gate otomatis pada revisi kandidat.
2. **Staging terdistribusi**: uji beban target 10.000 submit/detik, jadwal backup lintas lokasi, dan DR drill layanan penuh (bukan 1 host Docker Windows).
3. **Kredensial & kebijakan eksternal**: IdP SSO/OIDC (`BLOCKED_IDP`), KMS & kebijakan retensi PDP operasional (`BLOCKED_POLICY`), dan konektor opsional (`BLOCKED_PROVIDER`).
4. **Penerimaan resmi**: audit WCAG 2.2 AA dengan *screen reader* manusia + penandatanganan berita acara UAT 5 peran (Pemilik OPD, Peserta, Penilai, Admin Dinas/Bidang, PPID/Operasi).

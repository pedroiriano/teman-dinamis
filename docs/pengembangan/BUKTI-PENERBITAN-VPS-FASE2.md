# Penerbitan VPS Fase 2 — Pembaruan teknologi dan gladi Staging

**18 Desember 2026 · Lulus teknis Fase 2 (Staging).** Hambatan `BLOCKED_VPS_SSH` dari 14 Desember 2026 telah terbuka, seluruh pembaruan pin teknologi, perbaikan gateway TLS & izin aset statis, penambalan CVE Trivy terbaru (8/8 image unik `0 Critical / 0 High`), uji alur inti (survei, kuis, daftar hadir bertanda tangan PNG via ClamAV `1.5.5`, guard PDP), beban dasar HTTPS, dan gladi restore terisolasi (`4.025 ms`) **LULUS**. Kandidat **`TD-VPS-STG-20261218-01`** terkunci pada [Manifest kandidat Staging](KANDIDAT-RILIS-STAGING-20261218.json). Status produksi tetap **NO-GO** sampai gerbang R8 non-lokal dipenuhi.

## Pin kandidat

Dockerfile memin manifest resmi berdasarkan digest indeks OCI. Docker Hub Registry diperiksa melalui koneksi TLS VPS. Digest respons registry dihitung ulang dan digest manifest serta konfigurasi `linux/amd64` dicocokkan.

| Image dasar | Digest indeks OCI |
| --- | --- |
| `golang:1.27.5-alpine` | `sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1` |
| `node:26.15.0-alpine` | `sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e` |
| `nginx:1.31.10-alpine-slim` | `sha256:c293b28729906d97fa5302fce3bd79bd27a3ea9a5d9604e21c6ff0ebf14549fc` |
| `clamav/clamav:1.5.5` | `sha256:46eb6eaa5c37f92e472b9347090a5bb09f6d2ed57a0fce36af0843ddea98eddd` |
| `postgres:18.7-alpine3.24` | `sha256:ac1095d3d8f13389d89c7e136adc59e9052b550bb5be1cd5f32348e81502a35a` |

[Rilis Go](https://go.dev/doc/devel/release#go1.27.5) · [Rilis Node.js](https://nodejs.org/download/release/v26.15.0/) · [Rilis Nginx](https://nginx.org/download/) · [Rilis ClamAV](https://www.clamav.net/download)

Pembaruan mencakup lima layanan Go dan modul kontrak (`golang.org/x/net@v0.64.0`), Node `26.15.0` pada builder, ClamAV `1.5.5`, Nginx `1.31.10-alpine-slim`, dan PostgreSQL `18.7-alpine3.24`. Podman (`5.7.0` VPS / `6.2.1` lokal) dan Compose `5.8.1` tercatat sebagai runtime resmi pada [BLUEPRINT.md](../../BLUEPRINT.md) dan master Word.

## Bukti eksekusi final (18 Desember 2026)

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Gateway TLS & aset statis | **PASS.** [prepare-staging-gateway.sh](../../scripts/prepare-staging-gateway.sh) menormalkan CRLF dan memasang tepat satu listener `8443 ssl`. Uji awal menemukan aset `web-client/public` (`/manifest.webmanifest`, `/sw.js`, `/favicon.svg`, `/brand/*`) berizin `0600` akibat `umask 077` saat ekstraksi arsip (`HTTP 403`). Akar masalah diperbaiki di [infra/nginx/Dockerfile](../../infra/nginx/Dockerfile) (`chmod -R a+rX /usr/share/nginx/html && chmod a+r /etc/nginx/conf.d/default.conf`) dan di-rebuild. |
| Uji HTTPS & `X-Request-ID` | **PASS.** Uji `curl --cacert .local/https/ca.crt` terhadap `https://127.0.0.1:18443` menghasilkan `200` pada `/`, `/api/iam/health/ready`, `/api/forms/health/ready`, `/manifest.webmanifest`, `/sw.js`, `/favicon.svg`; `401` pada `/api/iam/session`; serta `404` pada `/metrics`, `/api/iam/metrics`, `/api/forms/metrics` — seluruhnya dengan **persis 1 header `X-Request-ID`**. Versi runtime aktual: PostgreSQL `18.7`, ClamAV `1.5.5/28215`, Nginx `1.31.10`, Podman `5.7.0`, Compose `v5.8.1`. |
| Pemindaian Trivy `0.76.2` | **PASS (8/8 image unik `0 Critical / 0 High`).** Penyegaran basis advisori per `2026-12-18T07:22:50Z` mendeteksi CVE High baru pada BusyBox (`1.37.0-r32` & `1.38.0-r9`), `krb5-libs` (`1.22.3-r0`), dan `golang.org/x/net` (`v0.62.0`). Patch diterapkan di [infra/nginx/Dockerfile](../../infra/nginx/Dockerfile), [infra/postgres/Dockerfile](../../infra/postgres/Dockerfile), [infra/clamav/Dockerfile](../../infra/clamav/Dockerfile), dan `go.mod`/`go.sum` (`contracts`, `form-schema`, `submission`, `notification` → `v0.64.0`), 6 image di-rebuild (termasuk `go test ./...` & `nginx -t`), lalu seluruh 8 image aktif dipindai ulang menghasilkan **`0 Critical / 0 High`** dengan ID & digest dicocokkan pada manifest. |
| Uji R6, Daftar Hadir & PDP | **PASS.** `smoke-r6-staging.cjs --restore-drill` pada HTTPS Staging lulus penuh: statistik kuis (`mean`/`median`/`pass_rate`/analisis butir), isolasi Grader/Admin (`403` detail/analitik & agregat unit non-PII), ekspor snapshot XLSX/JSON + kedaluwarsa `410`, guard PDP (`pdp:collect:specific` & `pdp_consent_accepted`), unggah tanda tangan PNG lewat ClamAV `1.5.5`, dan unduh `ATTENDANCE_PDF` bertanda tangan + audit `submission.asset_reads`. |
| Gladi restore terisolasi | **PASS (`4.025 ms`).** `.local/fase2-tests/restore.sh` memulihkan `pg_dumpall --roles-only` + `pg_dump -Fc` dari Staging ke kontainer PostgreSQL `18.7` Alpine terisolasi (`--network=none`, `--tmpfs`), lalu mencocokkan jumlah dan hash MD5 `drafts`, `responses`, `attachment_assets`, dan `pg_policies` RLS secara eksak. |
| Uji R5 (Kuis & Ujian) | **PASS.** `smoke-r5-quiz-exam.cjs` pada HTTPS Staging lulus penuh: Bank Soal berizin & impor UUID baru, paket acak beku & refresh-safe resume, retry idempoten, batas percobaan `403`, deadline server `409`, penilaian per soal Grader & pelepasan Owner, serta regrade massal berversi tercatat di `submission.grade_history`. |
| Uji R8 (Survei, SEO, Beban) | **PASS.** `smoke-r8-release.cjs --access` lulus (CSP `form-action`, HTML awal, canonical, sitemap, `noindex`/`no-store`, privatisasi URL). `smoke-r8-release.cjs --load` lulus: `60/60` HTTP `201` (`60` commit unik, `p95 = 18 ms`, `p99 = 180 ms`, retry idempoten sama) dan burst `HTTP 201 = 24`, `429 = 12` dengan jumlah commit sesuai. |
| Isolasi Dev & Kebersihan | **PASS.** Seluruh 9 layanan Staging berjalan sehat dengan 5 job migrasi exit `0`; fixture Staging bersih kembali (`entities=0`, `drafts=0`, `responses=0`, `assets=0`). Stack Dev (`teman-dinamis-*` di `127.0.0.1:18081`) tetap `Up (healthy)` tanpa gangguan. |

## Batas produksi (Gerbang Fase 3 / R8)

Kandidat `TD-VPS-STG-20261218-01` lulus seluruh pengujian teknis Staging, namun keputusan produksi tetap **NO-GO** sebelum gerbang non-lokal berikut diselesaikan:
1. Inisialisasi repositori Git + Protected CI untuk menjalankan pipeline verifikasi otomatis pada revisi kandidat yang sama.
2. Reverse proxy TLS/HTTPS domain publik instansi + uji kapasitas terdistribusi target `10.000 submit/detik` dan gladi pemulihan operasional penuh (DR lintas-host).
3. Keputusan dan kredensial pihak ketiga (`BLOCKED_IDP` untuk SSO, `BLOCKED_POLICY` untuk KMS/KEK & retensi data nyata UU PDP, `BLOCKED_PROVIDER` bila konektor eksternal Google Sheets/Geo-Address/AI diaktifkan).
4. Audit pembaca layar oleh penguji manusia (WCAG 2.2 AA) dan Berita Acara UAT resmi 5 peran (Pemilik, Peserta, Penilai, Admin Organisasi, PPID/Operasi). [Gerbang R8](FASE.md#r8-pengerasan-uat-dan-keputusan-rilis)

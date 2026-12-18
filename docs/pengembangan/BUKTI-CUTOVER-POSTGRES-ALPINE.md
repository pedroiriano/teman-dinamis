# Bukti Cutover Lokal PostgreSQL 18.7 Alpine

23 November 2026 · R8.2 · Docker lokal `linux/amd64` · Otorisasi eksplisit Owner

## Ringkasan keputusan

Peralihan (*cutover*) basis data lokal aktif `teman-dinamis` dari **PostgreSQL 18.7 Debian (`libc en_US.utf8`, 115 High / 1 Critical mentah)** ke **PostgreSQL 18.7 Alpine 3.24 (`ICU en-US`, 0 High / 0 Critical mentah)** telah **LULUS 100%** tanpa kehilangan data. Volume Debian lama (`teman-dinamis_postgres_data`) dan image Debian lama (`teman-dinamis-postgres:18.7-hardened`) dipertahankan utuh sebagai cadangan *rollback*.

## Perubahan konfigurasi

- [infra/postgres/Dockerfile](../../infra/postgres/Dockerfile): beralih ke `postgres:18.7-alpine3.24@sha256:ff64c9e3bdf8e2120107d3559de8db314e8305f7e38c5105903c6295876738ff`, mengganti `gosu` dengan `su-exec` bawaan Alpine, dan menghapus `/usr/local/bin/gosu`.
- [compose.yaml](../../compose.yaml):
  - `x-postgres-runtime.image`: `teman-dinamis-postgres:18.7-alpine` (`sha256:1cd59607892a10145a395bc65fb8a44f349fc5490a00cd10467403e9a5268355`).
  - `POSTGRES_INITDB_ARGS`: `--locale-provider=icu --icu-locale=en-US --locale=C.UTF-8`.
  - Volume aktif baru: `postgres_data_alpine` (`teman-dinamis_postgres_data_alpine`).
- [scripts/smoke-system-access.cjs](../../scripts/smoke-system-access.cjs): diselaraskan ke `teman-dinamis-postgres:18.7-alpine`, `--tmpfs /var/lib/postgresql:mode=0711`, dan `POSTGRES_INITDB_ARGS` ICU `en-US`.
- [BLUEPRINT.md](../../BLUEPRINT.md): tabel **Versi teknologi** baris PostgreSQL disinkronkan ke 18.7 Alpine 3.24 (`su-exec`, ICU `en-US`).

## Prosedur dan hasil cutover logis

Dieksekusi melalui [cutover.cjs](../../.local/evidence/r8-cutover-postgres/cutover.cjs) (arsip dump dan role SQL hanya diproses di buffer memori dan di-*zero-fill* pada blok `finally`). [Hasil tersaring](../../.local/evidence/r8-cutover-postgres/result.json)

| Tahap | Durasi | Hasil |
| --- | ---: | --- |
| Preflight (sumber Debian sehat, volume Alpine baru belum ada) | — | **PASS** |
| Quiesce 7 layanan penulis (`gateway`, `form-publisher`, `iam`, `form-schema-service`, `submission-engine-service`, `notification-audit-service`, `analytics-aggregation-service`) | 2,907 dtk | **PASS** |
| Dump logis konsisten (`pg_dump -Fc`, 378.614 byte) + `pg_dumpall --roles-only` + baseline SHA-256 | 6,353 dtk | **PASS** |
| Recreate & inisialisasi PostgreSQL 18.7 Alpine (`ICU en-US`) pada `teman-dinamis_postgres_data_alpine` | 10,435 dtk | **PASS** |
| Restore role global + buat DB `teman_dinamis` (ICU `en-US`, `153.136`) + `pg_restore --single-transaction` | 4,198 dtk | **PASS** |
| Verifikasi pasca-restore (68 tabel fisik, 135 indeks valid, 12 role, 118 kebijakan RLS, 2 sequence, `RLS_runtime`, 12 kueri urutan & pencarian Unicode, volume rollback Debian utuh) | 3,120 dtk | **PASS** |
| Startup penuh 9 layanan + 5 migrator idempoten (`docker-compose up -d --wait`) | 25,365 dtk | **PASS** (total **53,286 dtk**) |

## Verifikasi keamanan dan fungsional pasca-cutover

### 1. Pemindaian Trivy 0.76.2 offline (tanpa OpenVEX, `--ignorefile=`)

| Image aktif | ID Image | High mentah | Critical mentah |
| --- | --- | ---: | ---: |
| `teman-dinamis-postgres:18.7-alpine` | `sha256:1cd59607892a10145a395bc65fb8a44f349fc5490a00cd10467403e9a5268355` | **0** | **0** |
| `teman-dinamis-gateway` | `sha256:926298ec7aa1cf9ffe71629b3d53c17772f0af3d9341a955f59a60fc1f576d22` | **0** | **0** |
| `teman-dinamis-form-schema:local` | `sha256:f52078cfa993fedc324fa73564f6178320755e90fc53cf45fa41dd9e76763a92` | **0** | **0** |
| `teman-dinamis-iam:local` | `sha256:b00d2e21e99f0e57394f989217babbb05a0ee683e47b5ee2ecea8546fb5ab17f` | **0** | **0** |
| `teman-dinamis-submission-engine:local` | `sha256:acae798f85a6bc93548d9db34784bccab278b2586c20d74f531a115cd0c1228c` | **0** | **0** |

### 2. Verifikasi runtime & smoke test
- `SHOW server_version`: `18.7`; `datlocprovider = 'i'`, `datlocale = 'en-US'`, `datcollversion = actual = '153.136'`.
- `form_schema.collection_search_key`: `I`, `i`, `İ` (`U+0130`), `i`+`U+0307` → seluruhnya `69` (`i`); `é`/`é` → `c3a9`; `ß` → `c39f`.
- `node scripts/smoke-system-access.cjs`: **PASS** (`PASS API Akses Sistem, bootstrap, MFA, proteksi akun dan proyeksi entitas baru`).
- `node scripts/smoke-r5-quiz-exam.cjs`: **PASS** (R5.1 & R5.2 lulus penuh di atas stack Alpine aktif).

## Rencana rollback

Jika perlu kembali ke klaster Debian lama sebelum penulisan baru signifikan terjadi:
1. Hentikan stack dengan `.\.local\tools\5.7.1\docker-compose.exe --file compose.yaml --project-name teman-dinamis stop`.
2. Arahkan sementara `x-postgres-runtime.image` ke `teman-dinamis-postgres:18.7-hardened` dan volume ke `postgres_data` (`teman-dinamis_postgres_data`, tanpa `POSTGRES_INITDB_ARGS`).
3. Jalankan ulang `docker-compose up -d --wait`.

## Batas keputusan

Kerentanan `HIGH` dan `CRITICAL` pada seluruh image stack lokal kini tercatat **0**. Gerbang rilis produksi R8 tetap **NO-GO** hingga prasyarat non-lokal (protected CI, uji kapasitas target, audit WCAG 2.2 AA penuh, kredensial/kebijakan eksternal, dan UAT formal) diselesaikan.

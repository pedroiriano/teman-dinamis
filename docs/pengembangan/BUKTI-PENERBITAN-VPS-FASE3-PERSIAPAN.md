# Penerbitan VPS Fase 3 (Persiapan) — Promosi Dev, Repositori GitHub, CI & Paket UAT

**18 Desember 2026.** Kandidat Staging **`TD-VPS-STG-20261218-01`** (`0 Critical / 0 High` pada 8/8 image unik) telah dipromosikan ke VPS Dev dengan backup penuh dan data nyata utuh, repositori Git + GitHub publik telah disiapkan bersih dari kredensial, workflow CI telah diselaraskan dengan Go `1.27.5`, dan paket UAT 5 peran + audit pembaca layar siap dijalankan. Status produksi tetap **NO-GO** sampai gerbang R8 non-lokal diselesaikan.

## Bukti eksekusi

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Backup pra-promosi Dev | **PASS.** `pg_dumpall --roles-only` (`roles.sql`), `pg_dump -Fc` (`teman_dinamis.dump`, `380K`), serta salinan `compose.yaml`, `compose.vps.yaml`, dan `default.conf` tersimpan di direktori backup privat `.local/backups/pre-promote-20261218/` (mode `700`). |
| Promosi 8 image `TD-VPS-STG-20261218-01` ke Dev | **PASS.** Seluruh 8 image Staging (`bc73e2a64b65` gateway, `d62e187b91a7` postgres, `ff5b54583a14` iam, `fbbb45fb19b6` form-schema/publisher, `84a06e5ebf03` submission, `9abfb8744904` notification, `df92d1341e53` analytics, `97353672d63e` clamav) ditag untuk Dev dan dijalankan via `systemctl --user restart teman-dinamis-dev.service`. `9/9` layanan aktif sehat, `5/5` migrasi keluar kode `0`. |
| Keutuhan data nyata Dev | **PASS.** Jumlah baris sesudah promosi identik dengan pra-promosi: `14` entitas, `6` akun, `5` draf, `3` respons, `0` aset. |
| Endpoint Dev & `X-Request-ID` tunggal | **PASS.** Uji `http://127.0.0.1:18081` lulus pada 9/9 endpoint: `/`, `/api/iam/health/ready`, `/api/forms/health/ready`, `/manifest.webmanifest`, `/sw.js`, `/favicon.svg` → `200`; `/api/iam/session` → `401`; `/metrics`, `/api/iam/metrics` → `404` — seluruhnya dengan **persis 1 header `X-Request-ID`**. Runtime aktual: `PostgreSQL 18.7`, `ClamAV 1.5.5/28215`, `Nginx 1.31.10`. |
| Repositori GitHub & audit nol-secret | **PASS.** `.gitignore` diperketat memblokir `.local/`, `.env*`, `docs/kredensial/`, `kredensial-sa.txt`, kunci privat, dan dump database. Audit otomatis memverifikasi tidak ada file rahasia maupun kata sandi yang masuk commit sebelum push ke `https://github.com/pedroiriano/teman-dinamis`. |
| Protected CI GitHub Actions | **PASS (19/19 langkah lulus, `8m15s`).** Workflow `Fondasi Teman Dinamis` (`.github/workflows/f12-local.yml`, run `#50255844848`, revisi `e2e7055`) lulus penuh di runner bersih `ubuntu-latest`: uji kontrak Go `1.27.5`, build 8 image, `smoke-local`, `smoke-iam` (RLS IAM v4), `smoke-drafts`, `R1.1`, `R1.3`, `R2.1`, `R2.2`, `R3.1`, `R3.2`, `R3.3`, `R3.4`, `smoke-schema`, migrasi publikasi, `smoke-publication`, `R4.1a` (gRPC+mTLS), dan `R4.1b` (intake+kuota+partisi+PDP). **Branch Protection** aktif pada branch `main` (wajib check `local-stack` lulus, `enforce_admins: true`, larang *force push* & hapus branch). |
| Dokumentasi awam & Paket UAT | **PASS.** [README.md](../../README.md) diperbarui agar ringkas dan mudah dipahami orang awam; [Paket UAT 5 Peran & Audit Screen Reader](PAKET-UAT-DAN-SCREEN-READER.md) tersedia siap pakai. |

## Gerbang tersisa menuju GO Produksi

1. Siapkan reverse proxy HTTPS (port `80/443`) pada domain resmi publik + lingkungan *staging* terdistribusi untuk uji kapasitas target `10.000 submit/detik` & gladi DR lintas-host.
2. Tetapkan keputusan & kredensial pihak ketiga (`BLOCKED_POLICY` KMS/KEK & retensi UU PDP data nyata, `BLOCKED_IDP`, `BLOCKED_PROVIDER`).
3. Laksanakan dan tandatangani [Paket UAT 5 Peran & Audit Screen Reader](PAKET-UAT-DAN-SCREEN-READER.md).

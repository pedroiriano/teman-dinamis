# Peralihan lokal Teman Dinamis ke Podman Desktop

**9 Desember 2026.** Teman Dinamis melayani `http://127.0.0.1:18080` dari Podman Machine WSL `podman-machine-ipi`. Podman client 6.2.0, engine 6.2.1, dan Compose 5.7.1. Docker Desktop sumber memakai Engine 29.10.1 pada `linux/amd64`.

## Pelaksanaan dan hasil

| Pemeriksaan | Bukti |
| --- | --- |
| Identitas aplikasi | **PASS.** Empat belas nama kontainer sama persis, terdiri dari sembilan layanan berjalan dan lima job migrasi yang selesai. Proyek tetap `teman-dinamis`. |
| Kesetaraan image | **PASS.** Delapan image disalin dari Docker. Digest konfigurasi image platform `linux/amd64` cocok dengan arsip ekspor Docker. Layer, entrypoint, dan command bawaan cocok. Tampilan ID Docker dan Podman berbeda karena ID Docker yang dilaporkan pada sumber mengacu ke tingkat indeks, sedangkan pembanding Podman adalah konfigurasi image platform. Nginx 1.31.9, PostgreSQL 18.7, dan ClamAV 1.5.4 diperiksa langsung. |
| Gladi port `18081` | **PASS.** Cadangan logis dipulihkan ke volume gladi Podman dengan ICU `en-US`. Uji R8 dan P3 membuktikan login MFA, publikasi, pengiriman respons, analitik non-PII, dan pembatasan data pribadi. |
| Peralihan final | **PASS.** Gateway dan penulis pada Docker dijeda. Cadangan final beserta role disimpan dengan Windows DPAPI, lalu dipulihkan dalam transaksi pada volume final Podman. Hasil mencakup 69 relasi dan 390 baris pembanding untuk sidik data, role, indeks, kebijakan RLS, serta sequence. Lima job migrasi keluar dengan kode 0. Delapan layanan lulus pemeriksaan kesehatan dan publisher berjalan tanpa restart, dengan fungsi publikasi terverifikasi. |
| Uji setelah peralihan | **PASS.** `node scripts/smoke-r8-release.cjs --access` pada port `18080` memeriksa CSP, publikasi, pengisian, serta satu respons dan tanda terima setelah koneksi pulih. ZAP 2.17.0 dalam mode Safe dan pasif menemukan **0 alert `10055-13`** pada `/` dan `/robots.txt`. |
| Sumber dan pemulihan | **PASS.** Semua layanan Teman Dinamis pada Docker Desktop berhenti. Volume Alpine sumber, volume Debian historis, dan cadangan terverifikasi dipertahankan. Volume gladi juga dipertahankan terpisah dari volume final. |

## Menjalankan ulang stack lokal

Dari root proyek, dengan Podman Machine aktif:

```powershell
./scripts/compose-podman.ps1 up -d --no-build --pull never --wait
./scripts/compose-podman.ps1 ps --all
```

Wrapper mengarahkan Compose ke named pipe Podman Machine yang dipilih. `TD_PODMAN_MACHINE` dapat menentukan nama mesin lain. Overlay Podman mengganti resolver Nginx berdasarkan konfigurasi DNS kontainer, sambil mempertahankan kebijakan CSP dan resolusi dinamis upstream. URL tetap terikat pada `127.0.0.1`.

Cadangan gladi dan final tersedia pada `.local/` di bawah akun Windows pelaksana. Cadangan final tercatat pada `.local/backup-podman-source-20261209T022357427Z/manifest.json`. Bila rollback diperlukan setelah Podman menerima transaksi baru, hentikan penerimaan, ambil cadangan Podman, dan rekonsiliasi perubahan sebelum membuka kembali Docker. Dokumen ini mencatat pengalihan runtime lokal.

## Pembaruan alat Compose

Setelah peralihan, biner proyek diperbarui ke Compose **5.8.1** melalui [pin versi](../../scripts/compose.version). Aset Windows x64 cocok dengan SHA-256 rilis resmi. `setup-local.ps1 -ComposeOnly`, kedua wrapper, `config --quiet`, pembandingan 14 hash layanan dengan 5.7.1, `ps --all`, eksekusi SQL `SELECT 1`, dan readiness HTTP 200 lulus. Pergantian biner dilakukan tanpa me-restart stack. Biner 5.7.1 disimpan untuk pemulihan alat. [Rilis resmi Docker Compose 5.8.1](https://github.com/docker/compose/releases/tag/v5.8.1)

## Login dari alias localhost pada Podman

Permintaan login dengan `Host` dan `Origin` `localhost:18080` sebelumnya menghasilkan HTTP 403 karena IAM mengharapkan origin kanonis `http://127.0.0.1:18080`. Overlay Podman memetakan hanya pasangan `Host` dan `Origin` yang sama dengan `localhost` pada port loopback proyek. Pemeriksaan origin di layanan tetap berlaku. Gateway saja diganti, dengan `nginx -t` dan healthcheck lulus.

`node scripts/smoke-workspace-origin.cjs` lulus menggunakan Edge dan akun sintetis. Login MFA, cookie sesi, penyimpanan draf, serta validasi endpoint respons bekerja dari `localhost`. Alamat kanonis masih diterima dan permintaan silang kedua alamat, origin asing, port berbeda, serta origin hilang tetap ditolak.

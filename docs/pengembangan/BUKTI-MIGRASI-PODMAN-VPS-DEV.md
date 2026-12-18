# Migrasi Teman Dinamis ke Podman VPS Dev

**14 Desember 2026 · Lulus verifikasi teknis Dev.** PostgreSQL lokal disalin dari snapshot sekitar 08.53 WIB dan dipulihkan ke volume `teman-dinamis_postgres_dev_vps`. Stack lokal dan VPS sekarang berjalan dengan database masing-masing.

| Pemeriksaan | Hasil |
| --- | --- |
| Tujuan | Ubuntu 26.04.1 LTS x86-64, 8 vCPU dan sekitar 15 GiB RAM. Podman rootless 5.7.0 dari repositori Ubuntu dan Compose 5.8.1 terverifikasi dengan checksum rilis. Podman lokal memakai 6.2.1. |
| Identitas image | SHA-256 arsip konfigurasi dan image cocok pada kedua sisi. ID image dari sembilan kontainer tujuan identik dengan sembilan image yang berjalan pada sumber, termasuk image publisher. Nginx 1.31.9, PostgreSQL 18.7, dan ClamAV 1.5.4 diperiksa langsung. |
| Cadangan dan pemulihan | `pg_dump` dan sidik data memakai snapshot PostgreSQL yang sama. Cadangan lokal dienkripsi dengan Windows DPAPI. Role global dipulihkan terpisah, lalu database dipulihkan dalam satu transaksi melalui SSH tanpa berkas dump plaintext di VPS. Locale ICU `en-US` dan 394 baris pembanding yang mencakup sidik tabel, role, indeks dan kebijakan RLS cocok sebelum aplikasi dinyalakan. |
| Secret dan jaringan | Setelah izin eksplisit pemilik, 20 secret runtime ditransfer melalui SSH ke direktori privat VPS. Daftar tujuan webhook Dev diatur kosong. Gateway Dev terikat ke `127.0.0.1:18081` di VPS dan diakses melalui tunnel SSH. Kunci ED25519 VPS dipin saat koneksi pertama sesuai arahan pemilik. |
| Layanan | Delapan kontainer lulus healthcheck, publisher berjalan dan menghasilkan ACK, dan lima job migrasi selesai dengan kode 0. `/`, readiness IAM, dan readiness Form Schema menjawab HTTP 200. `teman-dinamis-dev.service` aktif dan diaktifkan untuk sesi systemd pengguna. |
| Uji fungsional | `python3` dengan fixture sintetis membuktikan login MFA, publikasi dan ACK mTLS, penayangan formulir, pengiriman respons, tanda terima idempoten, dan satu respons pada analitik. Fixture dibersihkan setelah uji. Readiness lokal tetap HTTP 200 dan readiness melalui tunnel VPS HTTP 200. |

## Akses dan operasi

- Buka [Teman Dinamis Dev melalui tunnel](http://127.0.0.1:18081/). Dari Windows pelaksana, gunakan `./.local/start-vps-dev-tunnel.ps1` untuk menyambungkan ulang. Skrip mengandalkan file kredensial pemilik dan pin host lokal di `.local`.
- Di VPS, periksa layanan dengan `systemctl --user status teman-dinamis-dev.service` atau `~/teman-dinamis-dev/bin/td-compose ps --all`.
- Untuk menjeda Dev, gunakan `systemctl --user stop teman-dinamis-dev.service`. Volume VPS, volume sumber, dan cadangan lokal dipertahankan.
- Hasil ini berlaku untuk lingkungan Dev. Perubahan data yang terjadi setelah snapshot ditulis ke instance tempat pengguna mengakses aplikasi. Sinkronisasi ulang atau promosi ke produksi memerlukan rencana peralihan tersendiri.

# Remediasi temuan High pada Nginx dan PostgreSQL

20 November 2026 · `teman-dinamis` lokal · `linux/amd64`

| Image | High sebelum → sesudah | Critical sesudah | Perbaikan |
| --- | ---: | --- | --- |
| Nginx gateway | **115 → 0** | **0 mentah** | Nginx 1.31.9 mainline pada image resmi Alpine Slim 3.24.4. Penggantian basis mengeluarkan paket Debian yang sebelumnya menyumbang 115 temuan. Health check memakai BusyBox wget. [Rilis Nginx](https://nginx.org/en/download.html) · [Image resmi](https://hub.docker.com/_/nginx/) |
| PostgreSQL | **123 → 115** | **1 mentah, 0 setelah OpenVEX** | Patch zlib dari Debian Security menutup CVE-2026-85091. Penghapusan tujuh paket GnuPG yang dipakai saat perakitan basis menutup tujuh baris temuan. [Advisori zlib](https://security-tracker.debian.org/tracker/CVE-2026-85091) |

PostgreSQL 18.7 masih merupakan minor terbaru pada seri 18 saat verifikasi. Basis Debian 13.7, glibc, dan ICU dipertahankan untuk volume aktif. PostgreSQL 19.0 sudah tersedia dan membutuhkan migrasi mayor. [Versi didukung](https://www.postgresql.org/support/versioning/) · [Panduan migrasi versi 19](https://www.postgresql.org/docs/19/release-19.html)

## Temuan High menurut paket

Angka menghitung pasangan paket biner dan CVE di laporan Trivy. PostgreSQL memiliki **32 CVE unik** pada 28 paket sesudah perubahan. Satu CVE dapat tampil pada beberapa paket dari sumber yang sama. [Daftar per paket dan CVE](../../.local/evidence/r8-high-images/high-by-package.csv)

| Paket sumber atau kelompok | Nginx sebelum → sesudah | PostgreSQL sebelum → sesudah | Dampak dan status |
| --- | ---: | ---: | --- |
| Kerberos · `libgssapi-krb5-2`, `libk5crypto3`, `libkrb5-3`, `libkrb5support0` | 56 → 0 | **56 → 56** | Empat library dimuat oleh server PostgreSQL. Advisory mencakup jalur Kerberos/GSSAPI. Konfigurasi `pg_hba` lokal memakai SCRAM dan trust pada jalur yang sudah ada, dengan layanan database tanpa port host. Paparan tetap terbuka untuk penilaian jika GSS digunakan atau bila kebijakan jaringan berubah. [Debian krb5](https://security-tracker.debian.org/tracker/source-package/krb5) |
| util-linux · `bsdutils`, `libblkid1`, `liblastlog2-2`, `libmount1`, `libsmartcols1`, `libuuid1`, `login`, `mount`, `util-linux` | 36 → 0 | **36 → 36** | Advisory terutama mencakup utilitas OS, termasuk operasi mount. Paket juga menyediakan `setpriv` yang dipakai entrypoint untuk menurunkan privilege sebelum server berjalan. Debian menandai beberapa temuan `no DSA` untuk trixie. [Debian util-linux](https://security-tracker.debian.org/tracker/source-package/util-linux) |
| libxml2 | 0 → 0 | **7 → 7** | Server memuat library untuk operasi SQL/XML. Pemakaian fitur yang memproses XML memerlukan perhatian saat membuat atau mengubah endpoint. Backport yang terbukti berlaku hanya untuk CVE-2026-6653 pada baris Critical. [Debian libxml2](https://security-tracker.debian.org/tracker/source-package/libxml2) |
| systemd · `libsystemd-shared`, `libsystemd0`, `libudev1`, `systemd` | 2 → 0 | **4 → 4** | Stack menjalankan PostgreSQL sebagai PID 1 dengan UID postgres. Paket tetap ada sebagai dependensi Debian. Simulasi purge `systemd` ikut menghapus paket PostgreSQL. [Debian systemd](https://security-tracker.debian.org/tracker/source-package/systemd) |
| Perl · `libperl5.40`, `perl`, `perl-base`, `perl-modules-5.40` | 1 → 0 | **4 → 4** | Dampak berkaitan dengan alat dan jalur yang memakai Perl. Perbaikan CVE-2026-9538 ditunda di basis pemindai untuk paket ini. [Debian Perl](https://security-tracker.debian.org/tracker/source-package/perl) |
| ncurses · `libncursesw6`, `libtinfo6`, `ncurses-base`, `ncurses-bin` | 3 → 0 | **4 → 4** | Jalur yang relevan adalah pemrosesan terminal dan utilitas interaktif pada kontainer. [Debian ncurses](https://security-tracker.debian.org/tracker/source-package/ncurses) |
| SQLite · `libsqlite3-0` | 3 → 0 | **3 → 3** | Risiko berada pada komponen yang memakai library SQLite di OS. Penyimpanan jawaban aplikasi memakai PostgreSQL. [Debian SQLite](https://security-tracker.debian.org/tracker/source-package/sqlite3) |
| ACL · `libacl1` | 1 → 0 | **1 → 1** | Library untuk operasi ACL berkas tetap terpasang. Dampak bergantung pada proses yang memakai jalur terkait. [Debian ACL](https://security-tracker.debian.org/tracker/source-package/acl) |
| GnuPG · `dirmngr`, `gnupg`, `gnupg-l10n`, `gpg`, `gpg-agent`, `gpgconf`, `gpgsm` | 0 → 0 | **7 → 0** | Dikeluarkan dari image final PostgreSQL setelah instalasi paket keamanan. |
| zlib · `zlib1g` | 1 → 0 | **1 → 0** | PostgreSQL memasang versi Debian `1:1.3.dfsg+really1.3.1-1+deb13u1`. |
| curl dan libcurl (4), Expat (4), TIFF (2), X11 (2) | 12 → 0 | 0 → 0 | Paket Debian yang memunculkan temuan tersebut keluar bersama penggantian basis gateway. |
| **Total** | **115 → 0** | **123 → 115** | Seluruh High yang tersisa berada di image database. |

Ke-28 paket PostgreSQL tersebut tidak memiliki `FixedVersion` pada pemindaian dan kandidat instalasi dari repositori Debian/PGDG yang dikonfigurasi tidak lebih baru dari versi terpasang. Untuk libxml2, `apt-cache policy` mempertahankan build `+td1`; versi resmi trixie saat diperiksa masih `2.12.7+dfsg+really2.9.14-2.1+deb13u3`. Beberapa perbaikan tersedia di seri Debian lain, sehingga penggunaannya memerlukan backport yang diuji atau evaluasi basis baru. [Kandidat paket APT](../../.local/evidence/r8-high-images/apt-policy.tsv) · [Status libxml2 trixie](https://security-tracker.debian.org/tracker/source-package/libxml2)

## Identitas dan cakupan pemindaian

- Nginx basis resmi `nginx:1.31.9-alpine-slim@sha256:5bfced78d24d644270bedb0a9968697042e38d5c03fb6354603df025279c1cbe`. ID image lokal `sha256:926298ec7aa1cf9ffe71629b3d53c17772f0af3d9341a955f59a60fc1f576d22`. [Scan mentah Nginx](../../.local/evidence/r8-high-images/gateway.trivy.json)
- PostgreSQL basis resmi `postgres:18.7@sha256:c7fedce47eff6a78cb35dad6b627f0d684107f75ab15c0870e40c093766ba452`. ID image lokal `sha256:b9111306e5573aee3c901a0d40ff8d0c4c1349bff6e895fe588b06877b30e652`. [Scan mentah PostgreSQL](../../.local/evidence/r8-high-images/postgres.trivy.json)
- Trivy 0.76.2 memakai basis advisori yang sama dengan baseline R8, diperbarui 19 November 2026 pukul 19.04 UTC. Scan mentah menggunakan `--image-src docker --skip-db-update --skip-java-db-update --offline-scan --ignorefile '' --scanners vuln --severity HIGH,CRITICAL`. ID image di JSON dicocokkan dengan ID yang berjalan. [Baseline R8](BUKTI-R8-FASE4.md) · [ID image dan kesehatan kontainer](../../.local/evidence/r8-high-images/runtime.txt)
- OpenVEX baru hanya menandai CVE-2026-6653 sebagai diperbaiki pada paket libxml2 `+td1` untuk ID image baru. Versi paket dan hash library diuji terhadap backport terverifikasi. Selisih laporan mentah dan tinjauan persis satu baris Critical tersebut, dengan 115 High tetap tercatat. [Bukti paket](../../.local/evidence/r8-high-images/postgres-package-attestation.txt) · [OpenVEX](../../.local/evidence/r8-high-images/postgres.openvex.json) · [Scan setelah tinjauan](../../.local/evidence/r8-high-images/postgres.reviewed.trivy.json)

## Hasil verifikasi lokal

- Build gateway dan PostgreSQL melalui `./scripts/compose.ps1 build gateway postgres`, lalu `config --quiet` lulus.
- PostgreSQL lulus startup dengan volume sementara terisolasi, kueri XML, dan pemeriksaan PID 1 berjalan sebagai pengguna `postgres`.
- Penggantian dua kontainer lokal melalui `./scripts/compose.ps1 up -d --no-deps --wait --wait-timeout 85 postgres gateway` lulus. Kedua kontainer sehat, `nginx -t` lulus, dan versi yang berjalan sesuai blueprint. Nama volume, identitas klaster, versi kolasi tersimpan/aktual serta jumlah akun, draf, dan respons sama sebelum dan sesudah. [Log Compose](../../.local/evidence/r8-high-images/stack-up.log)
- `node scripts/smoke-r8-release.cjs --access` lulus untuk SEO, header privasi, keyboard, axe, reflow 320 px, dan pengiriman ulang setelah koneksi pulih. [Log R8](../../.local/evidence/r8-high-images/r8-access.log)
- `node scripts/smoke-r6-analytics-portability.cjs --restore-drill` lulus untuk analitik, isolasi peran, ekspor dan pemulihan database terisolasi dalam 3,07 detik. Sidik respons, ledger, nilai, tanda tangan privat dan outbox cocok. [Log uji R6 dan pemulihan](../../.local/evidence/r8-high-images/r6-restore.log)
- Pemeriksaan akhir mencatat sembilan layanan aktif. Jumlah akun, draf, dan respons sama setelah pembersihan fixture, dan kontainer uji sementara sudah dihapus. [Pemeriksaan akhir](../../.local/evidence/r8-high-images/postflight.txt)
- Tabel versi pada master Word dan blueprint Markdown sudah diselaraskan. Render Microsoft Word menghasilkan sembilan halaman sebelum dan sesudah, dengan perubahan visual hanya pada sel versi Nginx di halaman 2.

**NO-GO produksi.** Gerbang keamanan PostgreSQL masih terbuka. Prioritas berikutnya memantau paket Kerberos dan util-linux, yang menyumbang 92 dari 115 temuan, serta menilai backport teruji untuk library yang dipakai server. Setelah kandidat berubah, pemindaian dan bukti rilis harus mengacu pada image yang sama. Gerbang kapasitas, protected CI, pemulihan produksi, dan UAT resmi tetap merujuk pada evaluasi R8. [Gerbang R8](BUKTI-R8-FASE4.md)

# Remediasi image Nginx dan PostgreSQL

## Perubahan dan batas

| Target | Perubahan |
| --- | --- |
| Nginx 1.31.8, CVE-2026-6653 | Hapus paket modul XSLT dan njs yang tidak dimuat gateway, bersama `libxslt1.1` dan `libxml2`. Source image tetap dipin dengan digest. |
| PostgreSQL 18.7, CVE-2026-6653 | Bangun ulang paket sumber Debian yang sama dengan backport resmi Ubuntu Noble untuk seri libxml2 2.9. Paket lokal memakai suffix `+td1` dan mempertahankan `libxml2.so.2`. Build memeriksa SHA-256 patch dan menolak penerapan dengan fuzz. |
| PostgreSQL 18.7, CVE-2025-68121 | Hapus `gosu` yang dibangun dengan Go 1.24.6. Entrypoint tetap menurunkan hak akses sebelum menjalankan PostgreSQL, memakai `setpriv` dari Debian untuk mengatur pengguna, grup dan grup tambahan. |

Server dan pekerjaan migrasi memakai satu image lokal `teman-dinamis-postgres:18.7-hardened`. Image menggunakan Debian, glibc, ICU, versi PostgreSQL dan direktori data yang sama dengan basis yang dipin. Tidak ada migrasi skema untuk perubahan ini. [Sumber paket Debian](https://packages.debian.org/trixie/libxml2) · [Backport Ubuntu](https://ubuntu.com/security/notices/USN-8456-1) · [Advisori Go](https://pkg.go.dev/vuln/GO-2026-4337)

## Bukti aktual pada Docker Linux amd64

| Pemeriksaan | Hasil |
| --- | --- |
| Nginx 1.31.8 · `sha256:d3b5b9231eb8074ced1ea5317f556a446179fcd14ade503175f3b5ae40b31728` | `nginx -t` dan HTTP 200 lulus. Trivy mentah **0 Critical**, 115 High. CVE-2026-6653 hilang dari pemindaian. |
| PostgreSQL 18.7 · `sha256:a49f70baa71812ee17435a8be7cc6474b67ee31ee6b600b05d94d01eee767b2c` | Paket `libxml2` versi `2.12.7+dfsg+really2.9.14-2.1+deb13u3+td1` dibangun dan dimuat melalui `libxml2.so.2`. SHA-256 patch vendor `6c2b8a7b6fa470efcb1854e5c73bd7e1ae1663d8b111e27ce9232bbc1fe44f54`. SHA-256 library runtime `2672651fa7b1ceb06d58df6cd6f39e091452a57984187909a8fb1f939e545e6b`. Inisialisasi terisolasi, UID proses 999 dan SQL/XML dengan dokumen sintetis lulus. |
| Trivy PostgreSQL | Laporan mentah **1 Critical**, 123 High. CVE-2025-68121 hilang. Detektor Debian masih menandai CVE-2026-6653 pada paket backport lokal. OpenVEX menyatakan `fixed` hanya untuk digest dan versi paket yang diuji. Scan dengan VEX menghasilkan **0 Critical**, sementara pemindaian image lama dengan dokumen yang sama masih menghitung **2 Critical**. |
| Pergantian image | `up -d --wait` lulus. Volume dan identitas cluster cocok sebelum dan sesudah. Kolasi tersimpan dan aktual sama-sama 2.41, serta jumlah akun, draf dan respons pada baseline cocok. |
| Regresi dan restore | `node scripts/smoke-r6-analytics-portability.cjs --restore-drill` lulus untuk kuis, analitik non-PII, isolasi akun, rekap PDF bertanda tangan, dan pemulihan database terisolasi dalam 4,66 detik dengan sidik data identik. |

Laporan mentah, SBOM PostgreSQL, OpenVEX dan kontrol image lama tersimpan di `.local/evidence/r8-remediasi/`. Rekam ulang identitas paket, digest dan bukti patch untuk kandidat berikutnya sebelum membuat OpenVEX baru. R8 tetap **NO-GO produksi** karena temuan High dan gerbang rilis lain masih terbuka. [Status R8](BUKTI-R8.md) · [Cara Trivy membaca OpenVEX](https://trivy.dev/docs/latest/guide/supply-chain/vex/file/)

## Operasi lokal

1. Bangun dengan `./scripts/compose.ps1 build postgres gateway`, lalu jalankan `./scripts/compose.ps1 up -d --wait`. Pada instalasi baru, `up --build --detach --wait` membangun image lokal yang juga dipakai semua migrator.
2. Pindai image aktual dengan Trivy dan simpan laporan mentah. Periksa paket `libxml2` pada image PostgreSQL dan bukti penerapan backport. Debian 13 masih menandai versi resminya sebagai rentan. Jangan mengecualikan CVE secara global. [Debian Security Tracker](https://security-tracker.debian.org/tracker/CVE-2026-6653)
3. Jalankan smoke test lokal serta `node scripts/smoke-r6-analytics-portability.cjs --restore-drill` untuk menguji kontrak layanan dan data pada instance terpisah. Pertahankan volume proyek dan bandingkan identitas cluster serta versi kolasi sebelum dan setelah penggantian image.

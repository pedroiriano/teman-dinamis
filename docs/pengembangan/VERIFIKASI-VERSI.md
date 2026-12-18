# Verifikasi versi teknologi F1.1

Pemeriksaan awal Teman Dinamis dilakukan pada **15 November 2026 (WIB)**. Matriks ini merekam versi sebelum keputusan F1.2. Docker Engine Server lokal sesuai target. Docker Compose dan Go lokal menggunakan versi berbeda. Pemilik proyek kemudian menetapkan **Docker Compose 5.7.1** dan **PostgreSQL 18.7** untuk F1.2. [Versi yang berlaku](../../BLUEPRINT.md#versi-teknologi)

## Platform yang diperiksa

Tidak ditemukan penetapan platform produksi dalam panduan proyek. Matriks ini mengasumsikan **Windows x64** sebagai host pengembangan dan **`linux/amd64`** untuk kontainer dan build Linux. Sistem melaporkan Windows build `10.0.26300`, arsitektur `X64`. Docker Desktop **4.99.0** (build **245822**) menggunakan konteks `desktop-linux`, dengan Engine Server Linux AMD64 dan kernel WSL2. Distribusi `docker-desktop` teramati berjalan pada WSL versi 2. Node.js **24.11.1** dan npm **11.6.2** tersedia pada host sebagai alat pendukung pemeriksaan web. [Catatan rilis Docker Desktop 4.99.0](https://docs.docker.com/desktop/release-notes/#4990)

## Matriks versi

| Komponen dan target | Rilis dan artefak resmi | Hasil lokal | Status dan tindak lanjut |
| --- | --- | --- | --- |
| **Docker Engine 29.9.3** | Rilis 3 November 2026. Docker Desktop 4.99.0 menyediakan installer Windows dan menyertakan Engine 29.9.3. [Rilis Engine](https://docs.docker.com/engine/release-notes/29/#2993) · [Distribusi Desktop](https://docs.docker.com/desktop/release-notes/#4990) | `docker version --format '{{json .}}'` melaporkan Client **29.9.3** `windows/amd64` dan Server **29.9.3** `linux/amd64`. Versi produk Desktop diperiksa dari metadata `Docker Desktop.exe`. | **Cocok.** Server yang menjawab pada konteks lokal sesuai target. |
| **Docker Compose 2.35** | Patch **2.35.0** dan **2.35.1** sama-sama merilis `docker-compose-windows-x86_64.exe` dan `docker-compose-linux-x86_64`. [Rilis 2.35.0](https://github.com/docker/compose/releases/tag/v2.35.0) · [Rilis 2.35.1](https://github.com/docker/compose/releases/tag/v2.35.1) | `docker compose version --short` melaporkan plugin aktif **5.7.0**. Catatan rilis mengonfirmasi versi ini dibundel dengan Docker Desktop 4.99.0. [Compose 5.7.0](https://github.com/docker/compose/releases/tag/v5.7.0) | **Berbeda.** Blueprint mencantumkan seri 2.35. Pilih patch persis atau setujui perubahan target sebelum menetapkan plugin F1.2. Kompatibilitas plugin 2.35.x dengan Engine lokal belum diuji. |
| **Nginx 1.31.8** | Rilis mainline 21 Oktober 2026. Docker Hub mengembalikan manifest resmi `nginx:1.31.8` untuk `linux/amd64`. [Catatan rilis](https://nginx.org/en/CHANGES) · [Metadata tag](https://hub.docker.com/v2/repositories/library/nginx/tags/1.31.8) | Inventaris hanya menemukan `nginx:stable-alpine` untuk repositori `nginx`. Biner host tidak ditemukan di PATH. Tidak ada kontainer proyek yang dapat diperiksa. | **Artefak tersedia.** Tag target tidak terlihat dalam inventaris lokal. Versi proses Nginx proyek belum dapat dibuktikan. |
| **PostgreSQL 18.4** | Rilis 14 Mei 2026. Docker Hub mengembalikan manifest resmi `postgres:18.4` untuk `linux/amd64`. [Catatan rilis](https://www.postgresql.org/docs/release/18.4/) · [Metadata tag](https://hub.docker.com/v2/repositories/library/postgres/tags/18.4) | Inventaris repositori `postgres` menampilkan `17-alpine`, `16.14-alpine`, `15-alpine`, dan `15.15-alpine`. Biner `postgres` dan `psql` tidak ditemukan di PATH. Tidak ada kontainer DB proyek untuk menjalankan `SHOW server_version`. | **Artefak tersedia.** Tag target belum tercatat lokal dan versi server proyek belum terukur. Ada opsi patch 18.x dengan perbaikan keamanan pada bagian keputusan. |
| **Go 1.27.4** | Rilis 10 November 2026. Katalog Go mencantumkan `go1.27.4.windows-amd64.msi` dan `go1.27.4.linux-amd64.tar.gz` beserta SHA-256. Docker Hub juga menyediakan `golang:1.27.4` untuk `linux/amd64`. [Riwayat rilis](https://go.dev/doc/devel/release#go1.27.minor) · [Katalog](https://go.dev/dl/#go1.27.4) · [Metadata tag](https://hub.docker.com/v2/repositories/library/golang/tags/1.27.4) | `go version` melaporkan **1.26.5** `windows/amd64`. Image builder terdekat yang ditemukan adalah `golang:1.27.3-alpine`. | **Berbeda.** Gunakan toolchain 1.27.4 untuk build F1.2 dan catat versi build aktual. |
| **React 19.3** | Rilis stabil **19.3.0**. Registry npm mengembalikan metadata tarball dan integritas untuk `react@19.3.0` serta `react-dom@19.3.0`. Paket JavaScript didistribusikan tanpa binari menurut arsitektur. [Rilis React](https://github.com/react/react/releases/tag/v19.3.0) · [React di registry](https://registry.npmjs.org/react/19.3.0) · [React DOM di registry](https://registry.npmjs.org/react-dom/19.3.0) | Proyek belum memiliki `package.json`, lockfile, atau paket React pada `web-client/node_modules/react/package.json`. | **Artefak tersedia.** Versi proyek baru dapat dipastikan dari manifest dan lockfile di F1.2. |

Digest berikut berasal dari **manifest jarak jauh untuk `linux/amd64`**. Bukti digest yang benar-benar digunakan dicatat sesudah lingkungan F1.2 tersedia.

| Image resmi | Digest manifest `linux/amd64` |
| --- | --- |
| `docker.io/library/nginx:1.31.8` | `sha256:5cb45c65713151f856f6b64f6a9b6a96b74d6a10709a7aa18919a444fd00bffa` |
| `docker.io/library/postgres:18.4` | `sha256:4cc13dede823cab4e05290c7fb3350fb4e599ecabd9b07e6706b5d5e8f5bc929` |
| `docker.io/library/golang:1.27.4` | `sha256:2cd7e1ebf475c6208122d2b9cefc638d98fcc8dfd8554c8872c9dd0c21f4ac61` |
| `docker.io/library/postgres:18.7` (opsi) | `sha256:c7fedce47eff6a78cb35dad6b627f0d684107f75ab15c0870e40c093766ba452` |

## Opsi yang diperiksa pada F1.1

1. **Docker Compose.** Untuk mengikuti seri yang ditetapkan, pilih **2.35.1** dan validasi konfigurasi serta kompatibilitasnya dengan Engine 29.9.3 pada F1.2. Opsi kedua adalah menyetujui **5.7.0**, plugin bawaan Desktop 4.99.0 yang sudah aktif pada host. Pilihan kedua mengubah target blueprint. [Rilis 2.35.1](https://github.com/docker/compose/releases/tag/v2.35.1) · [Paket Desktop 4.99.0](https://docs.docker.com/desktop/release-notes/#4990)
2. **PostgreSQL.** Target **18.4** dapat diperoleh. Pilihan yang direkomendasikan untuk baseline adalah **18.7** dalam mayor yang sama, karena rilis 12 November 2026 memuat perbaikan keamanan dan PostgreSQL merekomendasikan patch terbaru pada mayor yang dipakai. Jika target 18.4 dipertahankan, catat keputusan dan lingkup penggunaannya sebelum memakai data sungguhan. [Kebijakan versi PostgreSQL](https://www.postgresql.org/support/versioning/) · [Rilis 18.7](https://www.postgresql.org/docs/release/18.7/) · [Metadata image 18.7](https://hub.docker.com/v2/repositories/library/postgres/tags/18.7)

Setelah F1.1, pemilik proyek memilih PostgreSQL **18.7**. Pilihan awal Compose **2.35.1** digantikan dengan keputusan terbaru **5.7.1**. Gunakan nama proyek Docker Compose **`teman-dinamis`**. [Rilis Compose 5.7.1](https://github.com/docker/compose/releases/tag/v5.7.1) · [Rencana F1.2](FASE.md#f1--lingkungan-yang-dapat-diulang-dan-batas-akses)

## Bukti pemeriksaan

- Host dan runtime diperiksa menggunakan `[System.Runtime.InteropServices.RuntimeInformation]::OSDescription`, `OSArchitecture`, `docker context show`, `docker version --format '{{json .}}'`, `docker info` dengan proyeksi OS dan arsitektur, `docker compose version --short`, `docker desktop version`, metadata `Docker Desktop.exe`, dan `wsl --list --verbose`.
- Inventaris menggunakan `docker image ls --format '{{.Repository}} {{.Tag}}'` dan `docker ps -a --filter label=com.docker.compose.project=teman-dinamis`. Label lama `formulir-dinamis` juga diperiksa. Keduanya menghasilkan nol kontainer, termasuk yang berhenti.
- Toolchain dan proyek diperiksa dengan `go version`, `node --version`, `npm --version`, `Get-Command` untuk biner terkait, `rg --files` untuk manifest dan lockfile, serta `Test-Path web-client/node_modules/react/package.json`.
- Metadata artefak diperiksa melalui HTTPS dengan `Invoke-RestMethod` pada tautan API registry dan katalog di matriks. Pemeriksaan ini hanya membaca metadata publik dan kondisi host. Uji konfigurasi Compose, pengunduhan image, build dan pemeriksaan versi proses merupakan pekerjaan F1.2.

## Pembaruan Node.js dan ClamAV pada 17 November 2026

| Komponen | Image resmi yang dipakai | Hasil pada stack lokal |
| --- | --- | --- |
| Node.js **26.13.1 LTS** | `node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | `node --version` menunjukkan `v26.13.1` dan npm `11.20.0` pada image builder. `npm ci`, Vite, dan `nginx -t` lulus. Gateway aktif memakai image hasil build. [Rilis Node.js](https://nodejs.org/en/blog/release/v26.13.1) |
| ClamAV **1.5.4** | `clamav/clamav:1.5.4@sha256:7054e3f34308c384ea43cd786ea17abf899bd44af40af9f1b099853d7a5c214e` | Kontainer sehat. `clamd --version` menunjukkan 1.5.4 dengan basis signature 28185. EICAR terdeteksi. [Rilis ClamAV](https://github.com/Cisco-Talos/clamav/releases/tag/clamav-1.5.4) |

Image ditarik dan dijalankan pada `linux/amd64`. npm 11.20.0 menambahkan dua entri dependensi transitif pada lockfile agar `npm ci` dapat dijalankan. Versi dependensi langsung tetap sesuai manifest. Node.js pada host pengujian tetap 24.11.1.

PASS `node scripts/smoke-r42-assets.cjs` pada stack dengan kedua pembaruan aktif. Skenario mencakup pemindaian unggahan bersih, penolakan berkas tidak sesuai, media editor, tanda tangan, dan tanda terima. Uji menggunakan fixture sintetis. Master Blueprint diperiksa melalui render Word dan Poppler.

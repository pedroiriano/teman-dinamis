# Bukti fondasi lokal F1.2

**Hasil 15 November 2026.** Docker Compose `teman-dinamis` berhasil dibangun dan dijalankan pada Docker Desktop Windows x64 dengan kontainer `linux/amd64`. Gateway aktif pada `127.0.0.1:18080`. PostgreSQL, IAM, dan gateway berstatus sehat setelah restart. Job `iam-migrate` selesai dengan kode `0`. [Panduan menjalankan stack](../../README.md#menjalankan-lingkungan-f12)

| Komponen | Versi dan bukti aktual |
| --- | --- |
| Docker Engine | Server **29.9.3** `linux/amd64`, diperiksa melalui `docker version`. |
| Docker Compose | **5.7.1** melalui `./scripts/compose.ps1 version --short`. SHA-256 biner Windows x64 `e4316597452650ae92fe9719a2a7c2fce8f56c5ceafed88d2aed6e39b2b2b2d0` cocok dengan checksum rilis. [Rilis resmi](https://github.com/docker/compose/releases/tag/v5.7.1) |
| Nginx | `nginx -v` melaporkan **1.31.8**. Manifest dasar `sha256:5cb45c65713151f856f6b64f6a9b6a96b74d6a10709a7aa18919a444fd00bffa`. Image gateway hasil build lokal `sha256:d9e80f3d991c5aea3e3b5c62692ffe7e81bc4a40b16d1bc8d679da5682030510`. |
| PostgreSQL | `SHOW server_version` melaporkan **18.7** (Debian 18.7-1.pgdg13+2). Manifest `linux/amd64` yang digunakan `sha256:c7fedce47eff6a78cb35dad6b627f0d684107f75ab15c0870e40c093766ba452`. |
| Go | `go version -m` pada biner yang disalin dari kontainer IAM melaporkan **1.27.4**. Manifest builder `sha256:2cd7e1ebf475c6208122d2b9cefc638d98fcc8dfd8554c8872c9dd0c21f4ac61`. Image IAM lokal `sha256:ff7aa225b77b66116d30908427cbcda4611de5bb70a80f3c678e85c4de9ce7d5`. |
| React | `npm ci` membangun klien dengan `react` dan `react-dom` **19.3.0** dari lockfile. Manifest builder Node 24.11.1 `sha256:b3c2a6ebd4b9b3d1a3f8a58252c07b680e442e61ce1306ebdbc408ddf27cec14`. |

| Pemeriksaan | Hasil |
| --- | --- |
| `compose config --quiet` dan `up --build --detach --wait` melalui wrapper | **PASS.** Nama proyek efektif `teman-dinamis`. Hanya gateway menerbitkan port host dan terikat pada loopback. |
| `./scripts/smoke-local.ps1` | **PASS.** `nginx -t` lulus. Gateway menyajikan bundle dan aset identitas. Readiness IAM memeriksa migrasi melalui role runtime. Role tersebut tidak memiliki izin INSERT ke tabel entitas. Fixture sintetis bertahan setelah restart dan dihapus setelah pengujian. Menjalankan ulang migrasi tidak mengubah timestamp penerapan awal. |
| Pemeriksaan browser Edge headless | **PASS.** Halaman React dan ilustrasi tampil pada lebar 390 px serta 1365 px tanpa overflow horizontal atau error JavaScript. |
| `go test ./...`, `go mod verify`, `go vet ./...` | **PASS.** Paket IAM dapat dikompilasi dan modul lolos verifikasi checksum. Verifikasi perilaku fondasi menggunakan uji integrasi stack. |
| `npm audit --audit-level=high` | **PASS.** Registry melaporkan 0 kerentanan untuk lockfile pada saat pemeriksaan. |
| CI | Workflow [GitHub Actions](../../.github/workflows/f12-local.yml) tersedia. Prosedur yang sama lulus secara lokal. Workspace ini belum merupakan checkout Git sehingga eksekusi CI jarak jauh belum tersedia. |

F1.3 melanjutkan login, MFA, penugasan peran dan isolasi tenant. Stack ini baru diverifikasi pada lingkungan lokal.

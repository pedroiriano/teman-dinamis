# Bukti IAM lokal F1.3

Validasi dilakukan pada **15 November 2026 WIB** di stack lokal `teman-dinamis`, menggunakan Compose 5.7.1, Go 1.27.4, dan PostgreSQL 18.7. Gateway, IAM, dan PostgreSQL sehat. Migrasi 002 diterapkan ke volume F1.2 dan job migrasi berakhir dengan kode 0. [Panduan membuat akun](../../README.md#membuat-akun-lokal-f13)

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Migrasi dan regresi F1.2 | **PASS** `./scripts/compose.ps1 config --quiet`, build dan `./scripts/smoke-local.ps1`. Migrasi dapat diulang. Fixture regresi bertahan saat restart. Argumen `+` yang sebelumnya diperingatkan oleh `psql` dihapus dari migrator. |
| Akun, MFA dan cookie | **PASS** `./scripts/smoke-iam.ps1`. Kredensial atau OTP salah dan OTP yang dipakai ulang ditolak. Sesi valid, sesi kedaluwarsa, pencabutan saat logout, atribut cookie, dan penolakan origin berbeda diperiksa. |
| Lingkup peran dan tenant | **PASS** Owner dapat menyetujui pada entitas A. Verifier dapat memverifikasi pada B tetapi tidak memakai hak persetujuan A. Entitas tanpa penugasan, unit entitas lain, dan unit saudara di luar penugasan ditolak. Hak yang dicabut hilang pada permintaan berikutnya dalam sesi yang sama. |
| RLS dan hak basis data | **PASS** jumlah entitas terlihat pada koneksi yang sama adalah 0 sebelum transaksi, 2 dalam konteks aktor, dan 0 sesudah commit. Role runtime tidak dapat menulis penugasan atau entitas. |
| Klien React | **PASS** Edge headless pada viewport 390 px dan 1365 px. Masuk lewat keyboard dengan MFA, cookie disimpan browser, entitas dapat diganti, sesi bertahan setelah reload, dan logout berhasil. |
| Go | **PASS** `go test ./...`, `go mod verify`, dan `go vet ./...`. Tes unit mencakup vektor RFC 6238 serta irisan matriks aksi Owner, Verifier, Form Creator, dan Respondent. |
| Pemindaian keamanan IAM | **PASS** `go run golang.org/x/vuln/cmd/govulncheck@latest ./...` melaporkan `No vulnerabilities found.` pada saat pemeriksaan. |
| CI | Workflow GitHub Actions menjalankan smoke F1.2 dan F1.3 saat checkout memiliki remote. Perintah yang sama lulus pada host lokal. |

Pengujian memakai akun dan entitas sintetis sementara. Fixture dibersihkan setelah uji. Pendaftaran akun lokal dilakukan oleh operator. IdP produksi, TLS pada lingkungan produksi, dan kebijakan pemulihan akun ditetapkan sebelum pemakaian produksi. Operasi atas formulir sebenarnya menunggu F2. [Kontrak IAM](../../contracts/iam-http.md) · [ADR identitas lokal](../arsitektur/ADR-0001-identitas-lokal.md)

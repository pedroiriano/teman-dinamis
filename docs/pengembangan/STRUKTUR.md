# Struktur proyek Teman Dinamis

Mulai dari [master Word aktif v3](../../Blueprint_Teman_Dinamis_v3_0.docx), lalu pilih [fase](FASE.md) dan [layanan pemilik](../../services/README.md). Root menyimpan master, edisi sumber, prototipe, README, BLUEPRINT.md, AGENTS.md dan Compose lokal. IAM serta Form Schema telah diimplementasikan bersama klien React. Struktur berikut menjadi peta bagi direktori implementasi yang tersedia dan yang dibuat pada fase berikutnya.

UX1 menyempurnakan komponen beranda/penyusun yang tersedia. `components/Icon.jsx` menjadi ikon bersama, `components/BuilderGuide.jsx` memuat panduan langkah/kategori, dan `styles/workspace.css` memperluas gaya kanonis setelah stylesheet dasar. `scripts/smoke-ux1-browser.cjs` memiliki mode alur utama dan `--layout-only` untuk koreksi visual terarah. [Bukti UX1](BUKTI-UX1.md).

```text
web-client/
  README.md
  src/
    pages/                 # Dasbor akun, builder, pengisian, hasil
    components/            # Renderer, combo, tabel, grafik SVG, toast, dialog
    styles/                # Token Bright Botanical Pastel dan CSS komponen
    api/                   # Klien kontrak HTTP; tanpa kredensial layanan
services/
  README.md
  iam-rbac-service/
  form-schema-service/
  submission-engine-service/
  analytics-aggregation-service/
  notification-audit-service/
contracts/
  README.md
  openapi/                 # API eksternal dan skema error
  proto/                   # Pesan dan layanan gRPC internal
  events/                  # Envelope, versi, urutan dan replay
  schema/                  # Kontrak sepuluh tipe dan fixture portabel
infra/
  compose/                 # Profil lokal/staging, healthcheck, jaringan
  nginx/                   # TLS, routing, SSR/prarender publik, SSE, cache
tests/
  acceptance/SKENARIO.md
  integration/             # Kontrak lintas layanan dan isolasi data
  fixtures/                # Data sintetis lintas alur
docs/
  arsitektur/TEMPLATE-ADR.md
  pengembangan/            # Struktur, fase, kartu tugas
  operasi/                 # Prosedur deploy, restore dan insiden saat tersedia
```

Di setiap layanan Go, gunakan `cmd/server/main.go` untuk perakitan, `internal/domain/` untuk aturan, `internal/application/` untuk operasi dan port, `internal/adapters/` untuk HTTP, gRPC, PostgreSQL dan event. Letakkan `migrations/`, `Dockerfile` serta `*_test.go` pada layanan pemilik. Pengujian unit berada dekat implementasinya. Folder layanan menggunakan nama katalog lengkap, termasuk saat menerjemahkan contoh yang dahulu memakai nama pendek.

Contoh penelusuran perubahan rating: ubah batas skala di kontrak field, uji kompilasi oleh Form Schema dan penolakan nilai di Submission, lalu periksa label pada React dan agregasi versi lama di Analytics. Migrasi dan adapter tetap dimiliki layanan masing-masing.

Implementasi F2.2 menggunakan `form-schema-service/internal/forms/` yang sudah ada: `model.go` memvalidasi domain, `compiler.go` mengompilasi, `http.go` menjaga batas HTTP/IAM, `storage.go` mengelola transaksi/snapshot, dan `sources.go` membatasi API opsi. `internal/schema/registry.json` adalah registry tunggal; `internal/schema/testdata/f22.json` adalah fixture portabel termasuk hasil kompilasi. [Kontrak](../../contracts/schema/README.md) menautkan keduanya.

Pada React, `DraftWorkspace` merutekan beranda dan penyusun dalam entitas/unit aktif. `AccountDashboard` mengelola pencarian, filter, pagination dan preferensi lewat kontrak koleksi yang dimiliki `collection.go` pada Form Schema. `FormCollection` merender hasil yang sama sebagai Kartu, Daftar atau Tabel. `DraftEditor` mengelola edit/revisi, `FieldEditor` mengatur konfigurasi, `FormPreview` mengelola kondisi dan nilai sementara, serta `FieldRenderer` merender sepuluh tipe. Detail konfigurasi dan sampel field dibuat saat dibuka. Skrip `smoke-schema.cjs` dan `smoke-schema-browser.cjs` menggunakan fixture sementara yang dibersihkan.

R2.2 menempatkan definisi produk di `template_catalog.go`, API template di `templates.go`, dan operasi folder/favorit/judul di `organization.go`. Di web, `TemplateGallery`, `FolderManager`, dan `CollectionActionForm` menangani alur dialog beranda. [Kontrak R2.2](../../contracts/form-templates-r22.md)

R3.1 menempatkan antrean simpan dan undo/redo di `useDraftSession.js`, navigasi di `EditorTabs.jsx`, dan pratinjau snapshot di `RevisionHistory.jsx`. Form Schema mengelola daftar dan pemulihan snapshot di `revisions.go`. Token tema dipakai bersama penyusun dan pratinjau. [Kontrak R3.1](../../contracts/form-editor-r31.md)

F2.3 menambah `publication_model.go` (aturan), `publication_store.go` (HTTP/transaksi), `version_diff.go` (perbandingan), dan `dispatch.go` (claim/ACK/harness). Migrasi 003/004 dimiliki Form Schema. `PublicationPanel.jsx` memisahkan workflow dari penyunting; `publication-time.js` mengonversi jadwal IANA/UTC. Callback penyunting stabil dan kartu/panel memakai memo agar membuka preview tidak merender ulang kartu yang sama.

R4.1a memakai binding dari `contracts/proto/form_activation.proto` pada modul Go `contracts/gen/activation/v1`. Transport TLS dan identitas berada di `contracts/transport`. Form Schema memiliki `activation.go` untuk material privat dan publisher. Submission memakai `internal/domain` untuk kontrak pesan/profil dan `internal/application` untuk transaksi gerbang, versi dan ledger. Kedua layanan memiliki kredensial serta migrasinya sendiri. [Kontrak runtime](../../contracts/form-activation-r41a.md)

Skrip `smoke-publication*.cjs` dan profil ops `form-dispatch` tetap mencatat bukti harness F2.3. Runner `smoke-r41a-activation.cjs` membuktikan layanan gRPC aktual dan memulihkan publisher setelah uji.

R4.1b memakai modul kanonis `contracts/form` untuk tipe field/layout, compiler dan validasi jawaban; alias Form Schema menjaga pemanggil dan fixture lama. Submission memiliki `internal/application/intake.go` (HTTP/transaksi), `intake_ticket.go` (tiket terenkripsi) dan migrasi `002_intake.sql`. `RespondentPage.jsx` menyusun shell `/f/{id}` dengan renderer `FlatPreview`/`SectionPreview`/`FieldRenderer` yang juga dipakai editor. `smoke-r41b-intake.cjs` menguji layanan aktual dan browser; `report-submission-retention.ps1` hanya melaporkan metadata. [Kontrak intake](../../contracts/submission-intake-r41b.md).

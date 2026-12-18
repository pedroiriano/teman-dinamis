# Fase pengembangan terarah Teman Dinamis

**Rencana aktif edisi 3.0 · 16 November 2026.** Ikuti [blueprint](../../BLUEPRINT.md) dan [matriks fitur](MATRIKS-FITUR-V3.md). R0 pada paket ini adalah pekerjaan dokumentasi; tidak menyatakan R1–R8 sudah diimplementasikan. [Fase edisi 2.1](arsip/FASE-v2.1.md) disimpan sebagai riwayat.

## Status awal dan titik mulai

| Paket terdahulu | Posisi saat penataan ulang |
| --- | --- |
| F1.1–F1.3 | Bukti lokal versi, stack dan IAM tersedia; fondasi dipertahankan. |
| F2.1–F2.2 | Bukti draf/sepuluh tipe lokal tersedia. Belum memenuhi katalog 13 kategori atau UI v3. |
| F2.3 lama | Kode, migrasi, versi/outbox dan log lokal tersedia. Kebijakan peninjauan lama diganti; jangan menandainya selesai untuk v3. |
| F3–F5 lama | Pekerjaan yang belum selesai dipetakan ke R4–R8; integrasi submit aktual belum tersedia. |
| R0 | Selesai. [Bukti konsolidasi v3](BUKTI-RENCANA-V3.md). |
| R1.1 | Terverifikasi lokal. [Bukti kepemilikan dan izin](BUKTI-R1.1.md). |
| R1.2 | Terverifikasi lokal dengan consumer sintetis. [Bukti publikasi mandiri](BUKTI-R1.2.md). |
| R1.3 | Terverifikasi lokal. [Bukti pengelolaan akses](BUKTI-R1.3.md). |
| R2.1 | Beranda dan koleksi terverifikasi lokal. [Bukti R2.1](BUKTI-R2.1.md). |
| R2.2 | Galeri template dan organisasi koleksi terverifikasi lokal. [Bukti R2.2](BUKTI-R2.2.md). |
| R3.1 | Penyusun, tema, autosave, dan pemulihan revisi terverifikasi lokal. [Bukti R3.1](BUKTI-R3.1.md). |
| R3.2 | Katalog 13 kategori, fixture, profil v1/v2 dan pratinjau terverifikasi lokal. [Bukti R3.2](BUKTI-R3.2.md). |
| R3.3 | Toolbar, impor, tata letak, percabangan, dan profil v3 terverifikasi lokal. [Bukti R3.3](BUKTI-R3.3.md). |
| R3.4 | Pengaturan kuis privat dan versi terverifikasi lokal. [Bukti R3.4](BUKTI-R3.4.md). |
| R4.1a | Aktivasi gRPC, mTLS, material privat dan ledger consumer terverifikasi lokal. [Bukti R4.1a](BUKTI-R4.1a.md). |
| R4.1b | Halaman responden publik, penerimaan atomik, kuota dan receipt terverifikasi lokal. [Bukti R4.1b](BUKTI-R4.1b.md). |
| UX1 | Prioritas Owner 16 November 2026: penyempurnaan UI/UX beranda dan penyusun dengan pola Google Forms serta panduan pengguna. Diterapkan dan diuji lokal; evaluasi Owner/UAT belum diklaim. [Bukti UX1](BUKTI-UX1.md). |
| UX2 | Enam alur UI, navigasi, embed, respons dan kuis inti diterapkan lokal. [Bukti UX2](BUKTI-UX2.md). |
| Kontrol ruang kerja | Live Search, Data Tables, grafik interaktif, Dropzone lampiran dan hapus formulir kosong. [Bukti](BUKTI-KONTROL-RUANG-KERJA.md). |
| Tautan singkat formulir | Pemilik dapat menentukan alamat `/s/{nama}` untuk versi publik efektif. Bagian awal R4.3. [Bukti tautan singkat](BUKTI-TAUTAN-SINGKAT.md). |
| Pengelolaan Akun & RBAC (IAM v4) | Terverifikasi lokal. Pola & level organisasi (1–10 tingkat), struktur & atribut hierarkis, 7 peran sistem + peran kustom (termasuk kapabilitas PDP), pengguna + MFA TOTP, penugasan hierarkis & audit RBAC. [Kontrak IAM](../../contracts/iam-http.md). |
| Ekstensi ADR-0006 (P1–P3) | Disetujui Owner 19 November 2026; P1–P3 terverifikasi lokal. [ADR-0006](../arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md) · [Bukti P1](BUKTI-P1.md) · [Bukti P2](BUKTI-P2.md) · [Bukti P3](BUKTI-P3.md). |
| R5 (R5.1–R5.2) | Penilaian kuis per soal, regrade massal berversi, Bank Soal berizin, paket acak beku, timer & batas percobaan server, serta ambang lulus terverifikasi lokal. [Bukti R5](BUKTI-R5.md). |
| R6 (R6.1–R6.2) | Analitik tren, statistik kuis, analisis butir, agregat unit non-PII, ekspor snapshot CSV/XLSX/JSON/PDF & Rekap Daftar Hadir bertanda tangan PNG berizin terverifikasi lokal. [Bukti R6](BUKTI-R6.md). |
| R7 (R7.1–R7.3) | Kalkulasi lanjut tersandbox, ledger sertifikat & QR verifikasi minimal + pencabutan, katalog konektor terkurasi (Teman Belajar/Webhook HTTPS/Sheets `BLOCKED_PROVIDER`), validasi proposal & provenance AI (`BLOCKED_PROVIDER`), serta progres lintas sesi & offline konflik versi/token terverifikasi lokal. [Bukti R7](BUKTI-R7.md). |
| R8 | Uji lokal R8.1–R8.3 dijalankan. SEO, reflow representatif, respons offline, beban dasar, pemulihan terisolasi, dan alur lintas peran lulus. CVE kritis Nginx dan PostgreSQL sudah ditangani pada image lokal. **NO-GO produksi** karena temuan High dan gerbang rilis lain masih terbuka. [Bukti R8](BUKTI-R8.md) · [Bukti remediasi](BUKTI-REMEDIASI-IMAGE.md). |
| Fase 3 penyempurnaan | Survei layanan, kuis, dan daftar hadir lulus lokal dari template hingga hasil, dengan keyboard, emulasi ponsel, latensi, dan putus koneksi. [Bukti tiga alur utama](BUKTI-TIGA-ALUR-UTAMA.md). |
| Fase 4 penutupan evaluasi R8 | Kandidat `TD-R8-20261120-01` dievaluasi pada image yang sama. Keputusan **NO-GO produksi** karena temuan High, ambang latensi/kapasitas, serta gerbang protected CI, pemulihan produksi, dan UAT resmi. [Bukti penutupan R8](BUKTI-R8-FASE4.md). |
| Tindak lanjut keamanan & kandidat R8 | Kandidat **`TD-R8-20261123-01`** terkunci pada **0 Critical / 0 High mentah di seluruh 8 image unik** (Nginx 1.31.9 Alpine Slim + PostgreSQL 18.7 Alpine `su-exec` ICU `en-US` + optimasi `p99` submit `19 ms` server / `76 ms` klien 60 detik + komponen kanonis Select2). Seluruh gerbang lokal lulus; gerbang produksi tetap **NO-GO** (menunggu protected CI, *staging* terdistribusi 10.000 submit/detik, kredensial/kebijakan eksternal, audit *screen reader*, dan UAT resmi). [Bukti kandidat R8](BUKTI-R8-KANDIDAT-20261123.md) · [Cutover Alpine](BUKTI-CUTOVER-POSTGRES-ALPINE.md) |
| Penerbitan VPS Fase 1 | **Lulus teknis Dev.** Data lokal, snapshot, dan VPS Dev cocok. Batas akses organisasi teruji dengan akun sintetis. Kandidat `TD-VPS-DEV-20261214-01` terkunci untuk gladi Staging. **NO-GO produksi.** [Bukti Fase 1](BUKTI-PENERBITAN-VPS-FASE1.md). |
| Penerbitan VPS Fase 2 | **Lulus teknis Staging (18 Desember 2026).** `BLOCKED_VPS_SSH` teratasi; perbaikan gateway TLS (`8443`) & izin aset statis (`0644`), `X-Request-ID` tunggal, patch CVE Trivy `0.76.2` (**8/8 image unik `0 Critical / 0 High`**), uji R5/R6/R8 (`--access` & `--load`), Daftar Hadir + ClamAV `1.5.5` + guard PDP, dan gladi restore terisolasi (`4.025 ms`) lulus. Kandidat **`TD-VPS-STG-20261218-01`** terkunci. **NO-GO produksi** menunggu gerbang R8 non-lokal. [Bukti Fase 2](BUKTI-PENERBITAN-VPS-FASE2.md) · [Manifest Staging](KANDIDAT-RILIS-STAGING-20261218.json). |
| Penerbitan VPS Fase 3 (Persiapan) | **Berjalan (18 Desember 2026).** Kandidat `TD-VPS-STG-20261218-01` telah dipromosikan ke VPS Dev dengan backup penuh dan data utuh (`14` entitas, `6` akun, `5` draf, `3` respons), repositori GitHub publik nol-secret aktif, **Protected CI lulus penuh** (`Fondasi Teman Dinamis` run `#50255844848`, 19/19 langkah hijau + Branch Protection `main`), serta [Paket UAT 5 Peran & Audit Screen Reader](PAKET-UAT-DAN-SCREEN-READER.md) siap digunakan. **NO-GO produksi** menunggu reverse proxy domain publik, uji kapasitas terdistribusi, kebijakan/kredensial eksternal, dan Berita Acara UAT. [Bukti Persiapan Fase 3](BUKTI-PENERBITAN-VPS-FASE3-PERSIAPAN.md). |

**Prioritas Owner saat ini adalah penyempurnaan UI/UX.** UX1 mencakup beranda dan panduan penyusun. UX2 melengkapi kartu, tema, pratinjau, berbagi, respons dan kuis inti serta navigasi sticky dan sidebar. R4.2 menambahkan alur peserta bertanda tangan dan unggah gambar pada penyusun. Evaluasi antarmuka oleh Owner dan UAT dicatat terpisah.

Alur pembuktian lintas fase: akun A membuat survei/kuis/daftar hadir pada unit X; akun B pada unit sama ditolak menulis/menerbitkan tanpa ACL; admin lain hanya melihat analitik yang diizinkan. A menerbitkan langsung, peserta mengirim, grader ditunjuk menilai kuis, A mengekspor rekap. Sertakan unit dan tenant lain, dua versi form, lease/ACK tertunda, serta retry jaringan. Gunakan seluruhnya data sintetis.

Durasi dan tanggal rilis ditetapkan per irisan setelah dependensi serta kapasitas tim diketahui. Tidak memakai estimasi fase lama untuk menjanjikan cakupan baru.

## R0 Konsolidasi rancangan dan status

Pemilik: produk/arsitektur. Hasil: blueprint/master, fase, matriks fitur, kontrak v3, aturan AI dan peta perubahan yang konsisten. Keputusan utama adalah publikasi oleh pemilik, 13 kategori, kuis inti, pola Google Forms, fitur unggulan dan pelestarian data lama. Tidak ada perubahan runtime pada R0.

Lulus bila rujukan aktif menetapkan publikasi oleh pemilik, 13 kategori terhitung jelas, setiap fitur memiliki fase dan kriteria penerimaan, serta master Word lolos pemeriksaan visual. [Hasil pemeriksaan R0](BUKTI-RENCANA-V3.md).

## R1 Kepemilikan akun dan publikasi mandiri

Prasyarat: R0 dan inventaris data/kontrak F2 yang sudah berjalan. Ini jalur kritis sebelum dashboard/editor baru diperlakukan sebagai produk v3.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R1.1 | Pisahkan kapabilitas akun pembuat dari peran administratif. Definisikan owner/editor/grader dan izin detail/ekspor. Audit manage_all, daftar, KPI, duplikasi, versi dan RLS. | **Lulus lokal.** Akun internal dapat membuat draf. Pemilik dan kolaborator mendapat akses sesuai matriks. Admin nonpemilik serta pengguna lintas unit/entitas ditolak. Jalur publikasi mandiri diterapkan pada R1.2. |
| R1.2 | Terapkan owner publish, pengaturan sendiri, DRAFT/PUBLISHED/CLOSED/ARCHIVED; pensiunkan mutasi review/approve dari jalur baru. Rekonsiliasi perintah tertunda berdasarkan aktor asli serta pertahankan revisi, versi, audit dan ACK teknis. | **Lulus lokal.** Pemilik menerbitkan langsung. Konflik revisi mempertahankan edit lokal. Perintah historis yang belum terbukti berasal dari pemilik ditahan. ACK lama setelah close tidak membuka formulir. [Bukti R1.2](BUKTI-R1.2.md). |
| R1.3 | Terapkan pengelolaan ACL kolaborator/penilai, pencabutan dan migrasi kompatibel. Uji ulang batas publikasi ketika grant berubah. | **Lulus lokal.** Pemilik mengelola grant pada panel. Pencabutan berlaku pada permintaan berikutnya dari sesi aktif. Regresi publikasi, migrasi data lama dan uji keyboard lulus. [Bukti R1.3](BUKTI-R1.3.md). |

Guard transisi: jangan mengubah form:publish:approve menjadi izin publish semua orang, jangan sekadar mematikan RLS, dan jangan menghapus tabel approval lama. Simpan kontrak lama sebagai riwayat; perubahan yang memutus pemanggil mendapat strategi kompatibilitas/migrasi eksplisit.

Keluaran: kontrak IAM/Form Schema v3 aktual, migrasi aditif, bukti R1.1–R1.3 dan matriks izin teruji. R2 boleh membuat layout paralel di branch terisolasi, tetapi tidak mengklaim otorisasi v3 sebelum gerbang R1 lulus.

**Gerbang R1 lulus lokal.** R2.1 dapat memakai kontrak kepemilikan dan grant untuk membatasi sumber daftar serta KPI formulir.

## R2 Beranda akun dan koleksi formulir

Prasyarat: R1 untuk daftar/KPI berizin. Pemilik: UI dan Form Schema; Analytics untuk data respons yang sudah tersedia.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R2.1 | Shell/navbar akun, analitik berdampingan Buat Formulir Baru, koleksi Kartu/Daftar/Tabel, pencarian, filter, pengurutan dan pagination server. Simpan preferensi tampilan. | **Lulus lokal.** Tiga tampilan memakai hasil yang sama dengan maksimal 20 item per halaman. KPI mengikuti RLS. Preferensi bertahan setelah login ulang. Keadaan kosong, gagal dan statistik respons belum tersedia telah diuji. [Bukti R2.1](BUKTI-R2.1.md). |
| R2.2 | Galeri template, template pribadi/unit, favorit, folder, duplikasi dan menu konteks. Template daftar hadir/kuis sudah mempunyai struktur. | **Lulus lokal.** Buat dari template dan duplikasi memberi ID baru serta memetakan referensi. Izin pribadi/unit, revisi judul, folder, favorit dan aksi arsip teruji. [Bukti R2.2](BUKTI-R2.2.md). |

Statistik respons tidak dipalsukan selama R4/R6 belum tersedia. Statistik nol memerlukan sumber otoritatif. Template yang dibagikan mempunyai kebijakan akses sendiri; publishing form tidak otomatis membagikan template/kunci.

## R3 Penyusun dengan 13 kategori dan pengalaman lengkap

Prasyarat: kontrak owner v3, draf/revisi dan koleksi R2. Pemilik: Form Schema/UI.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R3.1 | Penyusun kartu edit langsung, tab Pertanyaan/Respons/Pengaturan, navbar, tema, autosave, undo/redo, riwayat dan restore. | **Lulus lokal.** Autosave berantrean bertahan setelah reload. Dua editor mendapat 200/409 dengan edit konflik utuh. Pemulihan membuat revisi baru dan versi terbit tetap dapat dibaca. [Bukti R3.1](BUKTI-R3.1.md). |
| R3.2 | Lengkapi 13 kategori beserta fixture/JSON Schema/profil domain. Tambah linear_scale, matrix_checkbox, signature dan varian durasi tanpa mengubah data lama. | **Lulus lokal.** Kategori tersedia di penyusun, konfigurasi bertahan setelah reload, profil v1/v2 lulus fixture, serta ID dan data historis terjaga. Penerimaan aset tanda tangan mengikuti R4.2. [Bukti R3.2](BUKTI-R3.2.md). |
| R3.3 | Floating toolbar, impor, judul/deskripsi/media/bagian, gambar opsi, shuffle, branching antarbagian, validasi dan perhitungan dasar yang aman. | **Lulus lokal.** Referensi dipetakan saat impor/duplikasi. Cabang mundur ditolak dan wajib isi mengikuti jalur aktif. Blok media memakai allowlist. Pengurutan keyboard ponsel dan drag/drop pointer desktop diuji. [Bukti R3.3](BUKTI-R3.3.md). |
| R3.4 | Kuis di penyusun: toggle, kunci, poin, rubrik, feedback, pengaturan visibilitas/release nilai. | **Lulus lokal.** Konfigurasi privat memakai RLS pemilik dan revisi CAS. Pengujian membuktikan proyeksi serta pratinjau peserta bebas kunci, dan konfigurasi versi lama tetap sama setelah pergantian mode. Pelaksanaan penilaian mengikuti R5. [Bukti R3.4](BUKTI-R3.4.md). |

Kontrol render: ukur operasi sama dengan bukti F2.2, 10/100 pertanyaan, opsi/matriks yang dicatat, satu ponsel dan keyboard. Target <50 ms pada profil tersebut; catat sampel/median/p95 dan keterbatasan perangkat. Kartu/panel tak berubah tidak dirender ulang tanpa kebutuhan.

Gerbang R3: matriks editor dan 13 kategori lulus; menu belum terintegrasi diberi status belum tersedia, tanpa tombol sukses palsu. Rendering preview tidak membuktikan penerimaan respons/file.

**Gerbang penyusun R3 lulus lokal.** R4.1a dapat dimulai dengan membawa profil isian v1/v2/v3 serta kontrak mode dan konfigurasi kuis privat. Kanal layanan untuk konfigurasi versi, dukungan mode consumer dan identitas layanan menjadi bagian integrasi berikutnya.

## R4 Mesin penerimaan aktual dan daftar hadir

Prasyarat: versi, proyeksi privat/publik, kontrak 13 kategori dan izin R1. Pemilik: Submission/Form Schema/Notification-Audit.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R4.1a | Binding/client/server gRPC, identitas layanan, consumer ledger/snapshot dan publisher produksi dari outbox. | **Lulus lokal.** ACK aktual setelah commit menyelesaikan status efektif. mTLS, timeout, duplikat, isolasi lingkup, urutan lama dan restart diuji pada layanan sebenarnya. [Bukti R4.1a](BUKTI-R4.1a.md). |
| R4.1b | Halaman responden, validasi server, quota, ledger idempotensi, tanda terima dan partisi/retensi retry. | **Lulus lokal untuk jalur PUBLIC.** Race kuota menghasilkan satu commit; retry identik/lintas bulan, setelah tutup/versi baru/restart memberi receipt sama. Payload/versi/lingkup salah ditolak; keyboard ponsel dan isian saat error teruji. [Bukti R4.1b](BUKTI-R4.1b.md). |
| R4.2 | Upload privat, karantina/pemindaian, gambar/video editor yang aman, signature drawing/unggah alternatif, binding aset dan template Daftar Hadir. | **Lulus lokal.** Tanda tangan terikat sesi dan versi dengan waktu penerimaan server. Media editor tunduk pada IAM/RLS serta versi publik efektif. Mouse, simulasi touch/stylus dan alternatif PNG via keyboard diuji pada ponsel. [Bukti R4.2](BUKTI-R4.2.md). |
| R4.3 | Akses publik, token dan SSO, email/identitas peserta, satu respons, edit respons, isian awal, receipt dan batas akses. | **Lulus lokal sebagian.** Undangan menerima satu respons, revokasi berlaku pada tiket dan aset, edit memakai tautan pribadi dan revisi, serta isian awal dan QR bekerja. Nama dan email wajib, enkripsi, penyamaran, konversi email lama, dan retensi telah diverifikasi lokal untuk formulir biasa dan kuis. `BLOCKED_IDP` untuk integrasi SSO. [Bukti R4.3](BUKTI-R4.3.md) · [Bukti identitas peserta](BUKTI-IDENTITAS-PESERTA.md). |
| R4.4 | Outbox event, audit, SSE dan webhook/notifikasi yang berizin. | **Lulus lokal.** Pengiriman pulih setelah consumer berhenti. Replay mempertahankan satu audit dan antrean per event. SSE khusus pemilik, berlanjut dari kursor, dan menolak akses lintas scope. Webhook HTTPS diuji dengan penerima sintetis. [Bukti R4.4](BUKTI-R4.4.md). |

Keputusan sebelum data nyata: tujuan pengumpulan, identitas peserta, klasifikasi/retensi, batas file/signature, retry window, kuota dan provider. BLOCKED_IDP hanya menghambat irisan SSO, bukan pengembangan publik dengan fixture sintetis. QR daftar hadir mengikuti kebijakan akses.

**Gerbang lokal R4 untuk PUBLIC/TOKEN lulus.** Intake memakai snapshot efektif dan advisory lock yang sama dengan aktivasi. Respons, kuota, ledger, receipt, pengikatan lampiran/tanda tangan dan outbox commit atomik. Notification mengonsumsi event dan menyajikan aktivitas khusus pemilik. R5 dapat dilanjutkan untuk alur yang sudah tersedia. SSO memerlukan IdP. Retry 30 hari dan tiket 24 jam adalah parameter pengembangan sintetis. Retensi data nyata memerlukan keputusan pemilik.

Gerbang R4: pengguna benar-benar mengirim dan mendapat receipt pada layanan aktual; signature tersimpan aman. PDF rekap bertanda tangan masih memerlukan R6.2.

## R5 Penilaian kuis dan ujian unggulan

Prasyarat: R3.4, respons/attempt persisten R4 dan grading config internal yang terlindungi. Pemilik: Submission, Form Schema dan UI.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R5.1 | Auto-grade tipe yang mendukung, penilaian manual/parsial per peserta/soal, feedback, release nilai segera/tertunda dan pengaturan jawaban benar. | **Lulus lokal.** Auto-grade cocok fixture; `PENDING_MANUAL` bukan nol; Grader hanya melihat penugasan dan ditolak pada `regrade-version`; penilaian lintas peserta per soal (`QUESTION_ANSWERS`/`GRADE_QUESTION`), pelepasan terkontrol, serta regrade massal berversi (`REGRADE_VERSION`) beralasan & tercatat di `submission.grade_history` tanpa mengubah nilai manual atau versi lama diam-diam. [Bukti R5](BUKTI-R5.md). |
| R5.2 | Bank soal/tag/kesulitan, paket acak, timer, batas percobaan, ambang lulus dan kebijakan retry. | **Lulus lokal.** Bank Soal berizin (`PRIVATE`/`UNIT`, tag/kesulitan) mengimpor soal dengan UUID baru dan pemetaan ulang kunci. Paket/urutan soal & opsi dibekukan per attempt (`submission.quiz_attempts`); refresh/reconnect memulihkan attempt identik tanpa menambah waktu/percobaan; jam server menegakkan `409 ATTEMPT_EXPIRED`, `403 ATTEMPT_LIMIT_REACHED`, ambang lulus (`percentage`/`passed`) dan retry idempoten. [Bukti R5](BUKTI-R5.md). |

Penilaian manual tidak menjadi persetujuan publikasi. Anti-kecurangan tidak diklaim terjamin dari perubahan tab atau IP. Sertifikat kelulusan menunggu R7.2.

**Gerbang lokal R5 lulus.** Nilai aktual, ambang lulus, dan riwayat nilai tersedia sebagai sumber otoritatif untuk statistik kuis dan analisis butir pada R6.1.

## R6 Analitik dan portabilitas

Prasyarat: event R4, nilai R5 untuk statistik kuis. Pemilik: Analytics, Submission dan UI.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R6.1 | Respons ringkasan/per-soal/individual, pencarian/pagination, dashboard akun/form/unit, grafik+tabel, tren, statistik nilai dan analisis butir. | **Lulus lokal.** Tren harian, statistik nilai kuis dan analisis butir direkonsiliasi per versi. Pengawasan organisasi mengikuti unit aktif dan turunannya untuk pengelola yang berizin. Berlaku pada total, tren, rincian unit, dan rincian formulir. [Bukti R6](BUKTI-R6.md) · [Bukti Fase 2](BUKTI-AKSES-ANALITIK-ORGANISASI.md). |
| R6.2 | Ekspor CSV/Excel/JSON/PDF, cetak, rekap Daftar Hadir dengan signature, template resmi dan job snapshot. | **Lulus lokal.** Job snapshot CSV/XLSX/JSON/PDF/`ATTENDANCE_PDF` mempertahankan label historis & urutan stabil, menetralkan formula spreadsheet, menyematkan PNG tanda tangan privat berizin + audit `asset_reads`, menolak non-pemilik `403`, dan menolak job kedaluwarsa `410 EXPORT_JOB_EXPIRED`. Mode cetak `@media print` aktif. [Bukti R6](BUKTI-R6.md). |

**Gerbang minimum kesetaraan native (R6) lulus lokal** (Playwright otomatis & UAT Owner menunggu R8). Integrasi E dan unggulan R7 tetap dicatat terpisah sesuai roadmap.

## R7 Keunggulan dan integrasi

Prasyarat: kontrak data matang serta baseline native. Bagian yang independen dapat dipersiapkan tanpa membuka data nyata.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R7.1 | Asisten AI Indonesia untuk form/kuis, revisi bahasa dan pembahasan; kontrol budget, provider dan provenance. | **Lulus lokal (`BLOCKED_PROVIDER` untuk provider eksternal).** Tanpa provider mengembalikan `503 BLOCKED_PROVIDER` jujur; menolak akses respons/tanda tangan/PII (`422 AI_PII_CONTEXT_FORBIDDEN`); budget harian & validasi proposal server (`ai-validate-proposal`) dengan provenance dan `auto_publish_blocked` lulus lokal. [Bukti R7](BUKTI-R7.md). |
| R7.2 | Perhitungan lanjut, sertifikat/QR, konektor Sheets/Teman Belajar/API/webhook dan katalog ekstensi terkurasi. | **Lulus lokal (`BLOCKED_PROVIDER` untuk OAuth Google Sheets).** Kalkulasi tersandbox (`SUM/AVG/MIN/MAX/PERCENT/DIFF_ABS`) cocok server & menolak `EVAL`; sertifikat hanya terbit untuk peserta lulus & dilepas, QR `/verify/{code}` bebas PII dan pencabutan langsung `REVOKED`; katalog ekstensi & grant Teman Belajar terdeduplikasi serta pencabutan `403` lulus lokal. [Bukti R7](BUKTI-R7.md). |
| R7.3 | Progres lintas sesi serta dukungan offline/koneksi rendah yang terukur. | **Lulus lokal (kode & bundel UI; simulasi browser Playwright menunggu R8).** `SYNC_STATES` membedakan `LOCAL_SAVED`/`SYNCING`/`SERVER_ACCEPTED`/`VERSION_CONFLICT`; perubahan versi/token ditangani; data PDP lokal terenkripsi efemeral dan dibersihkan otomatis pada perangkat bersama. [Bukti R7](BUKTI-R7.md). |

Provider, biaya dan kredensial diputuskan sebelum konektor diaktifkan. Ketiadaan dependensi dicatat per fitur sebagai BLOCKED_PROVIDER/BLOCKED_POLICY, tidak ditutupi dengan mock pada jalur pengguna. Pengujian pengiriman pesan eksternal memakai tujuan sintetis dan otorisasi yang sesuai.

## R8 Pengerasan, UAT dan keputusan rilis

Prasyarat: semua fitur target rilis terpetakan dan integrasi selesai; item terbuka mempunyai keputusan produk yang jelas.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| R8.1 | Keyboard, pembaca layar, reflow/zoom, kontras, signature alternatif, SEO/HTML awal, canonical/sitemap, noindex dan invalidasi cache. | WCAG 2.2 AA pada alur inti terbukti; privatisasi URL tidak membocorkan metadata/aset/kunci/nilai. |
| R8.2 | Beban, observabilitas, dependensi/security gate final, restore DB+berkas+nilai+ledger dan runbook. | Profil kapasitas, p95/p99, commit unik, error, RPO/RTO aktual dilaporkan. Target 10.000 submit/detik tidak diklaim tanpa uji. |
| R8.3 | UAT pemilik/peserta/grader/admin, pemeriksaan matriks fitur lengkap dan keputusan go/no-go. | Build/revisi, CI, UAT, risiko, rollback dan pemilik keputusan dapat ditelusuri. Kuis dan Daftar Hadir dibuktikan end-to-end. Produksi memerlukan otorisasi eksplisit. |

**Hasil R8.** R8.1 lulus lokal pada SEO/cache dan sampel aksesibilitas, dengan audit WCAG penuh dan pembaca layar aktual masih terbuka. R8.2 lulus pada profil beban dasar dan restore terisolasi, dengan target kapasitas penuh belum diuji dan gerbang keamanan image gagal. R8.3 lulus pada alur teknis sintetis Owner/peserta/penilai/admin. Keputusan **NO-GO produksi** berlaku sebelum temuan keamanan ditutup dan penerimaan resmi serta prasyarat operasi terbukti. [Bukti R8](BUKTI-R8.md)

## Ekstensi ADR-0006: Kebijakan PDP dan Komponen Bergaya Clappia (3 Fase)

**Keputusan Owner 19 November 2026.** Mengacu pada [ADR-0006](../arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md) dan [kontrak kebijakan PDP dan ekstensi komponen](../../contracts/pdp-policy-and-extensions.md). Fondasi RBAC & kapabilitas IAM v4 (`pdp:collect:general`, `pdp:collect:specific`, `pdp:responses:unmask`, `pdp:responses:export`, `pdp:policy:manage`) telah lulus uji lokal. Pelaksanaan dibagi ke **3 fase terarah (P1, P2, P3)** dengan migrasi aditif, tanpa mengembalikan `IN_REVIEW` pada publikasi formulir ([ADR-0005](../arsitektur/ADR-0005-produk-v3-publikasi-pemilik.md)).

### Fase P1 — Guardrail Deteksi PDP, Pembatasan per OPD/Unit, dan Panduan PDP di UI

Prasyarat: IAM v4 lulus lokal, `form-schema-service` R3–R4.1a, dan `web-client` aktif. Pemilik: Form Schema, IAM, Notification-Audit, dan UI.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| P1.1 | Mesin deteksi pola PDP deterministik (15 pola `PII_GENERAL`/`PII_SPECIFIC` RE2-safe) pada `contracts/form` dan `form-schema-service`, klasifikasi per field, mekanisme override *false positive* beralasan + audit (ditolak bila format eksplisit `nik16`/`nip18`), serta skema metadata `pdp_declaration` (tujuan, dasar pemrosesan, masa retensi, kontak privasi). | **Lulus lokal.** Fixture 15 pola, validasi deklarasi, penolakan override `nik16`/`nip18`/`signature`, dan override beralasan ≥20 karakter terverifikasi di unit test & E2E. [Bukti P1](BUKTI-P1.md). |
| P1.2 | Penegakan kapabilitas per Perangkat Daerah/Dinas, Bidang, dan Unit Kerja saat `publish` (`pdp:collect:general`/`pdp:collect:specific` dari IAM v4): penolakan `403 PDP_SCOPE_FORBIDDEN` bagi unit tanpa izin, `422 PDP_METADATA_REQUIRED` bila deklarasi belum lengkap, dan propagasi metadata publik non-rahasia (`has_pdp_fields`, ringkasan *Privacy Notice*) melalui aktivasi gRPC R4.1a. | **Lulus lokal.** Unit tanpa izin mendapat `403 PDP_SCOPE_FORBIDDEN`, deklarasi tak lengkap mendapat `422 PDP_METADATA_REQUIRED`, unit berizin menerbitkan mandiri tanpa `IN_REVIEW`, dan `pdp_notice` sampai ke mesin penerimaan via gRPC. [Bukti P1](BUKTI-P1.md). |
| P1.3 | Panduan PDP dua arah di `web-client` (*Bright Botanical Pastel*, CSS native) dan pengamanan awal profil akun IAM: halaman/tab panduan UU PDP & minimalisasi data di Beranda dan `BuilderGuide.jsx`, lencana/peringatan kontekstual & aksi alternatif non-PDP di `FieldEditor.jsx`, checklist pra-publikasi di `PublicationPanel.jsx`, *Privacy Notice* + persetujuan eksplisit responden (`pdp_consent_accepted`) pada `RespondentPage.jsx` + verifikasi server di `submission-engine-service`, serta **masking default `employee_id` (NIP) & `phone` pada `GET /rbac/users` + catatan minimalisasi di dialog Tambah/Ubah Pengguna + audit *unmask* profil IAM**. | **Lulus lokal (API/DB/build UI).** Persetujuan responden diverifikasi server (`422 PDP_CONSENT_REQUIRED`) dan tersimpan via `011_pdp_consent.sql`; NIP/kontak tersamar default dan *unmask* teraudit bebas plaintext; bundle UI aktif terverifikasi. Uji Playwright/UAT PPID belum dijalankan. [Bukti P1](BUKTI-P1.md). |

**Gerbang P1 lulus lokal** (Playwright otomatis & UAT PPID belum dijalankan). Formulir ber-PDP tidak dapat diterbitkan oleh OPD/Bidang/Unit tanpa kewenangan IAM, responden menerima *Privacy Notice* + persetujuan eksplisit yang diverifikasi server, profil akun IAM menyamarkan NIP/kontak secara default, dan formulir non-PDP lama tetap lulus regresi.

### Fase P2 — Enkripsi Per-Field, Masking, Blind Index, Retensi, dan 9 Blok Aditif (`teman-dinamis/4`)

Prasyarat: Gerbang P1 lulus. Untuk jalur data nyata, Owner/PPID menetapkan strategi KMS/KEK, batas masa retensi, dan mode default *runtime DLP* (`ENCRYPT_AND_FLAG` vs. `REJECT_WITH_WARNING`); pengembangan lokal memakai kunci sintetis terisolasi (`BLOCKED_POLICY` untuk aktivasi produksi). Pemilik: Submission Engine, IAM, Form Schema, Notification-Audit, dan UI.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| P2.1 | *Field-Level Envelope Encryption* (AES-256-GCM, DEK per entitas/form terbungkus KEK, AAD terikat `entity\|unit\|form\|version\|submission\|field\|pii_class`), *runtime DLP* pemindai NIK/NIP pada teks bebas, *Blind Index* `HMAC-SHA256` untuk keunikan tanpa plaintext, *masking* deterministik default pada `GET /responses`, endpoint `POST /responses/{id}/unmask` dan ekspor berizin (`pdp:responses:unmask`/`pdp:responses:export`) dengan audit wajib, serta **enkripsi tingkat kolom AES-256-GCM (+ AAD `account_id\|column` & *Blind Index* opsional) untuk `employee_id`/NIP dan `phone` pada `iam.account_profiles`** menggunakan kunci terpisah dari kunci MFA melalui migrasi aditif. | **Lulus lokal.** Nilai PII di PostgreSQL (`submission.responses` & `iam.account_profiles`) terbukti ciphertext AES-256-GCM bebas plaintext; tamper AAD ditolak di unit test; *Blind Index* menolak duplikasi `409 DUPLICATE_VALUE`; `READ`/`Export` default tersamar; admin non-pemilik ditolak `403`; audit unmask/ekspor/outbox bebas plaintext PII. [Bukti P2](BUKTI-P2.md). |
| P2.2 | Siklus retensi otomatis (`pii_expires_at = received_at + retention_days`) dan worker pembersihan di `submission-engine-service` yang menghapus ciphertext, `masked_preview`, `blind_hash`, serta menandai aset privat terkait kedaluwarsa tanpa merusak ledger idempotensi atau hitungan agregat non-PII. | **Lulus lokal.** `submission.purge_expired_pdp` menghapus ciphertext, `pdp_blind_indexes`, dan aset privat terikat sambil mengubah field ke status `purged`, mempertahankan total agregat respons & ledger, serta mengirim event `pdp.retention_purge.v1` bebas PII. [Bukti P2](BUKTI-P2.md). |
| P2.3 | Profil skema aditif `teman-dinamis/4` (`x-schema-version: 4`, `x-domain-validation: "teman-dinamis/4"`) untuk **9 blok aditif bergaya Clappia** (`Toggle`, `Counter`, `Tags`, `Slider`, `Address`, `Unique Numbering`, `Code Scanner`, `GPS Location`, `Audio`) pada `contracts/form`, `form-schema-service`, `submission-engine-service`, dan `web-client` (React + CSS native). | **Lulus lokal.** Seluruh 9 blok lulus kompilasi, validasi, penerimaan aktual, dan bundle UI. `Address`/`GPS Location`/`Audio` memicu klasifikasi & enkripsi PDP otomatis; `Unique Numbering` atomik non-PII (menolak prefix NIK/NIP); `Audio` melewati pemindaian ClamAV; profil lama `teman-dinamis/1..3` lulus regresi. [Bukti P2](BUKTI-P2.md). |

**Gerbang P2 lulus lokal** (kunci sintetis lokal; KMS/kebijakan retensi produksi tetap `BLOCKED_POLICY`; Playwright & UAT PPID belum dijalankan). Data Pribadi terenkripsi per-field dengan masking default, retensi otomatis bekerja, dan 9 blok lapangan aditif tersedia tanpa mematahkan kompatibilitas v1–v3.

### Fase P3 — Integrasi Bertahap R7 (6 Kelompok / 7 Blok), Isolasi Analitik, dan Ketahanan Offline PDP

Prasyarat: Gerbang P2 lulus, `analytics-aggregation-service` (R6.1) tersedia untuk uji isolasi proyeksi, dan keputusan provider/kebijakan (`BLOCKED_PROVIDER`/`BLOCKED_IDP`/`BLOCKED_POLICY`) untuk integrasi eksternal ditetapkan sebelum diaktifkan pada jalur pengguna. Pemilik: Form Schema, Submission Engine, Analytics, Notification-Audit, dan UI.

| Irisan | Pekerjaan | Bukti penerimaan minimum |
| --- | --- | --- |
| P3.1 | Implementasi bertahap **6 kelompok (7 blok) bersyarat keamanan**: (1) `Rich Text Editor` subset aman/Markdown + sanitasi server tanpa HTML/JS bebas; (2) `GET Data from REST APIs` dengan allowlist host, anti-SSRF, secret server, dan cache; (3) `GET Data from other Apps` sebagai lookup *read-only* tunduk RLS/ACL dan terlarang menarik field PII; (4) konektor `Google Sheets` (OAuth scope minimum + revocation) & impor `Microsoft Excel` (validasi + ClamAV); (5) `Geo-Address` via provider *reverse geocoding* berizin + persetujuan lokasi; (6) `AI` R7.1 dengan provenance, kontrol anggaran, persetujuan pemilik, dan bebas akses respons/PII/tanda tangan. | **Lulus lokal (dengan `BLOCKED_PROVIDER` eksternal).** XSS/HTML ditolak pada `rich_text`; SSRF/host asing ditolak pada REST API + cache TTL & secret server; lookup antar-formulir menolak kolom PII (`403 LOOKUP_PII_FORBIDDEN`); impor Excel/CSV lolos ClamAV + netralisasi formula + tolak NIK/EICAR; `Google Sheets`/`Geo-Address`/`AI` tampil jujur `BLOCKED_PROVIDER` dengan guard persetujuan lokasi & AI nol-PII; 4 blok di luar cakupan ditolak `422 BLOCK_OUT_OF_SCOPE`. [Bukti P3](BUKTI-P3.md). |
| P3.2 | Verifikasi isolasi non-PII pada `analytics-aggregation-service` (R6.1) serta pengamanan cache/penyimpanan lokal (IndexedDB) untuk field ber-PDP pada dukungan offline/koneksi buruk PWA (R7.3), termasuk pembersihan otomatis data privat setelah terkirim atau sesi berakhir. | **Lulus lokal (API/DB/UI bundle).** Layanan ke-5 `analytics-aggregation-service` aktif dengan RLS, menolak payload PII (`400 PII_PROJECTION_FORBIDDEN`), idempoten per event, dan DB terbukti bebas plaintext PII/tanda tangan. Modul `offlinePdpStore.js` membedakan status lokal vs. diterima server dan mengenkripsi sementara data PDP memakai kunci Web Crypto efemeral memori tab yang dibersihkan otomatis saat submit/`pagehide`. [Bukti P3](BUKTI-P3.md). |
| P3.3 | Pengerasan kepatuhan UU PDP, aksesibilitas WCAG 2.2 AA untuk seluruh 9+7 blok baru & Panduan PDP, uji ketahanan kriptografi/rotasi DEK-KEK/restore cadangan terenkripsi, dan UAT bersama PPID/OPD (bagian gerbang R8). | **Lulus lokal sebagian.** Rotasi epoch DEK, KEK re-wrap, rotasi kunci profil IAM, penolakan penetrasi unmask admin non-pemilik (`403`), dan pemeriksaan `pg_dump` skema terenkripsi lulus. Uji browser Playwright WCAG/320px, *full restore drill* lintas-instance, KMS/retensi produksi (`BLOCKED_POLICY`), dan berita acara UAT PPID/OPD belum dijalankan (menunggu gerbang R8.3 & otorisasi Owner). [Bukti P3](BUKTI-P3.md). |

**Gerbang P3 lulus lokal** (`BLOCKED_PROVIDER` untuk provider eksternal Google Sheets/Geo-Address/AI; `BLOCKED_POLICY` untuk KMS & retensi nyata; Playwright WCAG & UAT PPID/OPD menunggu gerbang R8). Seluruh kontrol keamanan P3.1, isolasi analitik non-PII (5 layanan Go lengkap), pengamanan offline PDP, dan rotasi kunci DEK/KEK terverifikasi di stack lokal sebelum keputusan go/no-go produksi (R8.3).

## Pemetaan fase lama dan bukti

F1 digunakan sebagai fondasi R1; F2.1/F2.2 menjadi dasar R3; F2.3 diganti kebijakan R1.2 tetapi versi/outbox digunakan pada R4.1a. F3 lama berpindah R4; F4 ke R5/R6; F5 ke R8. Tidak menghapus atau menamai ulang bukti historis agar tampak sebagai hasil v3.

Setiap irisan menghasilkan BUKTI-Rx.y.md: perubahan, kontrak/migrasi, perintah aktual, PASS/FAIL/belum diuji, fixture/cleanup, image/revisi bila tersedia, CI/UAT dan risiko. Gunakan TEMPLATE-TUGAS.md untuk lintas modul. Uji terdekat selama development; perluas sesuai perubahan izin, SQL, upload, kunci kuis dan kegagalan. Jangan mengulang full suite setelah PASS bila area tidak berubah.

## Prompt pelaksanaan R1.1

Jalankan R1.1 Teman Dinamis berdasarkan BLUEPRINT.md edisi 3.0, AGENTS.md, matriks fitur dan kontrak rancangan-v3. Audit IAM/Form Schema/RLS yang berjalan terlebih dahulu. Susun dan implementasikan pemisahan kapabilitas akun pembuat, relasi kepemilikan dan ACL dasar tanpa menjadikan peran admin sebagai bypass konten. Pertahankan akun/MFA, unit/tenant, draft lama, ID/revisi dan snapshot. Gunakan migrasi aditif serta uji akun A/B dalam unit sama, lintas unit/tenant dan admin nonpemilik. Catat bukti R1.1 aktual. Batasi pekerjaan pada izin dan kepemilikan; perubahan alur/endpoint publikasi dilakukan di R1.2 setelah gerbang R1.1 lulus.

## Prompt pelaksanaan R1.2

Jalankan R1.2 Teman Dinamis sesuai AGENTS.md, blueprint v3 dan kontrak kepemilikan R1.1. Terapkan pengaturan dan publikasi mandiri oleh pemilik akun. Uji pembuatan versi immutable, CAS, idempotensi, penolakan admin nonpemilik serta editor, dan keadaan transisi sebelum ACK teknis. Pensiunkan jalur mutasi review lama dengan strategi kompatibilitas yang menjaga histori. Periksa intent lama yang tertunda tanpa melepaskan perintah atas nama nonpemilik. Jalankan verifikasi lokal dengan fixture sintetis dan catat bukti aktual pada BUKTI-R1.2.md.

## Prompt pelaksanaan R1.3

Jalankan R1.3 Teman Dinamis berdasarkan AGENTS.md, blueprint v3, matriks izin R1.1 dan kontrak publikasi R1.2. Sediakan pengelolaan grant serta pencabutan kolaborator/pengguna berpenugasan penilai oleh pemilik pada objek yang tepat. Terapkan perubahan izin segera dan batasi penilai pada penugasan yang eksplisit. Uji grant, pencabutan saat sesi aktif, manipulasi objek/unit/entitas, dan penolakan penerbitan oleh kolaborator atau penilai. Pertahankan data lama dengan migrasi aditif dan catat hasil verifikasi lokal di BUKTI-R1.3.md.

## Prompt pelaksanaan R2.1

Jalankan R2.1 Teman Dinamis sesuai AGENTS.md, blueprint v3 dan kontrak akses R1.1–R1.3. Bangun beranda akun dengan analitik formulir di samping kartu Buat Formulir Baru. Sediakan koleksi Card, List dan Tabel dengan pencarian, filter, pengurutan, pagination server, serta preferensi tampilan yang tersimpan. Hitung KPI dari formulir yang dapat diakses dan tampilkan keadaan dependensi saat statistik respons belum tersedia. Verifikasi pada stack lokal dan catat bukti di BUKTI-R2.1.md.

## Prompt pelaksanaan R2.2

Jalankan R2.2 Teman Dinamis sesuai AGENTS.md, blueprint v3, matriks fitur dan kontrak koleksi R2.1. Tambahkan galeri dan pembuatan formulir dari template, template pribadi/unit, favorit, folder, serta menu konteks yang menampilkan tindakan sesuai izin. Pertahankan RLS, pagination, preferensi tampilan dan publikasi oleh pemilik. Buktikan bahwa pembuatan dari template/duplikasi memberi identitas baru, memetakan referensi dengan benar, dan melindungi data dari sumber. Catat verifikasi di BUKTI-R2.2.md.

## Prompt pelaksanaan R3.1

Jalankan R3.1 Teman Dinamis sesuai AGENTS.md, blueprint v3, matriks fitur dan kontrak R1–R2. Bangun penyusun kartu edit langsung dengan navbar dan tab Pertanyaan, Respons, serta Pengaturan. Tambahkan tema, autosave, undo/redo, riwayat dan pemulihan revisi. Buktikan bahwa dua editor tetap menerima 200/409 sesuai revisi dan bahwa edit lokal, versi terbit, ID pertanyaan serta data lama terjaga. Tampilkan kesiapan tab Respons sesuai integrasi yang berjalan. Uji keyboard, layar ponsel dan waktu render pada profil yang dicatat, lalu simpan bukti di BUKTI-R3.1.md.

## Prompt mulai berikutnya

Jalankan R3.2 Teman Dinamis sesuai AGENTS.md, blueprint v3, matriks fitur dan kontrak R3.1. Lengkapi 13 kategori sesuai registry kanonis, termasuk skala linear, kisi kotak centang, tanda tangan, serta varian durasi. Bangun konfigurasi, validasi server, JSON Schema dan pratinjau. Buktikan kompatibilitas tipe dan pemanggil lama, ID serta referensi stabil, penyuntingan dan reload, serta interaksi keyboard/ponsel. Pengolahan dan penerimaan aset tanda tangan mengikuti R4.2. Simpan bukti aktual pada BUKTI-R3.2.md.

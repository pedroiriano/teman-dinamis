# ADR 0006 Kebijakan Pelindungan Data Pribadi (PDP) dan Ekstensi Komponen Bergaya Clappia

| Elemen | Isian |
| --- | --- |
| **Status** | Diterima oleh Owner (19 November 2026); implementasi dipetakan ke 3 fase pengembangan (**P1–P3**) pada [FASE.md](../pengembangan/FASE.md). Fondasi RBAC & kapabilitas IAM v4 sudah terverifikasi lokal; penegakan PDP runtime & profil `teman-dinamis/4` menunggu pelaksanaan P1–P3. |
| **Tanggal dan pemilik keputusan** | 19 November 2026 · Owner Produk Teman Dinamis (disetujui) / Arsitektur & Tata Kelola Data Pemkot Depok |
| **Masalah** | 1. Perangkat Daerah/Dinas, Bidang, dan Unit Kerja berisiko membuat formulir yang mengumpulkan Data Pribadi (seperti NIK, NIP, data kependudukan, keuangan, kesehatan, atau lokasi) tanpa dasar pemrosesan, pembatasan kewenangan, enkripsi tingkat field, maupun retensi yang terukur sesuai UU No. 27 Tahun 2022 (UU PDP).<br>2. Diperlukan peta keputusan yang jelas mengenai modul, fitur, dan komponen dari platform no-code seperti Clappia mana yang sudah terpetakan, mana yang layak ditambahkan secara aditif, mana yang bersyarat keamanan/roadmap R7, dan mana yang ditolak agar tidak melanggar arsitektur 5 layanan Go, React/CSS native, serta [ADR-0005](ADR-0005-produk-v3-publikasi-pemilik.md). |
| **Pilihan** | **Opsi A — Hanya imbauan teks/SOP manual tanpa kendali teknis.** Biaya awal rendah, tetapi rawan kebocoran Data Pribadi pada kolom bebas maupun ekspor CSV tanpa audit.<br>**Opsi B — Mengembalikan alur approval atasan (`IN_REVIEW`) untuk semua formulir.** Melanggar keputusan produk v3 pada [ADR-0005](ADR-0005-produk-v3-publikasi-pemilik.md) dan menghambat publikasi mandiri.<br>**Opsi C (Dipilih) — Kendali PDP berlapis berbasis deteksi pola + kapabilitas OPD/Unit + enkripsi per-field + panduan UI, disertai ekstensi komponen Clappia secara aditif dan bertahap.** Menjaga publikasi mandiri pemilik sambil menegakkan pagar pengaman otomatis dan kriptografi untuk Data Pribadi. |
| **Keputusan dan alasan** | Mengadopsi **Opsi C** dengan batas kontrak rinci pada [Kontrak Kebijakan PDP dan Ekstensi Komponen](../../contracts/pdp-policy-and-extensions.md) dan pelaksanaan bertahap dalam 3 fase (**P1–P3**):<br>• **Fase P1**: Guardrail deteksi pola PDP, pembatasan izin per OPD/Bidang/Unit Kerja, masking default & panduan minimalisasi NIP/kontak pada profil akun IAM (`iam.account_profiles`), serta Panduan PDP + *Privacy Notice* di UI.<br>• **Fase P2**: *Field-level envelope encryption* (untuk jawaban formulir maupun kolom sensitif `employee_id`/NIP & `phone` pada `iam.account_profiles`), *runtime DLP*, *Blind Index*, *masking* + audit *unmask*/ekspor, siklus retensi, dan 9 blok aditif bergaya Clappia (`teman-dinamis/4`).<br>• **Fase P3**: Integrasi bertahap 6 kelompok (7 blok) bersyarat R7, isolasi non-PII `analytics-aggregation-service` (R6.1), pengamanan data PDP offline PWA (R7.3), dan kesiapan UAT kepatuhan UU PDP (R8). |
| **Konsekuensi** | Fondasi kapabilitas IAM v4 (`pdp:*`, `iam:*`, pola & hierarki struktur, peran kustom, audit RBAC) sudah diterapkan lokal. P1–P3 melanjutkan ke `form-schema-service`, `submission-engine-service`, `notification-audit-service`, `analytics-aggregation-service`, dan `web-client` dengan migrasi aditif yang menjaga kompatibilitas v1–v3. |
| **Tindak lanjut** | Jalankan **Fase P1** lebih dulu menggunakan kapabilitas IAM v4 yang telah lulus lokal. Sebelum membuka **Fase P2** ke data nyata, Owner/PPID/Diskominfo menetapkan strategi KMS/KEK, kebijakan retensi maksimum, dan mode default *runtime DLP*. Lihat rincian pada [FASE.md](../pengembangan/FASE.md#ekstensi-adr-0006-kebijakan-pdp-dan-komponen-bergaya-clappia-3-fase). |

---

## 1. Konteks Kondisi Proyek dan Celah/Risiko Saat Ini

Fondasi Teman Dinamis v3 terdiri atas empat layanan Go yang sudah terverifikasi lokal (`iam-rbac-service`, `form-schema-service`, `submission-engine-service`, `notification-audit-service`) bersama `web-client` React 19.3 + CSS native (*Bright Botanical Pastel*). Dasar kriptografi tiket AES-GCM (`intake_ticket.go`), preset validasi `nik16`/`nip18`/`phone_id`/`email` (`contracts/form/compiler.go`), flag `Mask` (`contracts/form/model.go`), dan pencegahan penyalinan jawaban ke outbox (`intake.go`) telah tersedia sebagai titik awal.

**Celah/Risiko yang harus diperhitungkan sebelum perluasan fitur dan data nyata:**
- **Belum ada layanan analitik terpisah (`analytics-aggregation-service`)**, sehingga agregasi lintas akun/unit/organisasi masih menunggu R6.1 dan belum memiliki isolasi proyeksi non-PII yang teruji secara terpisah.
- **Belum ada ketahanan offline/sinkronisasi jaringan buruk (R7.3)**, yang sangat relevan bila ekstensi blok lapangan (seperti GPS, pemindai kode, atau unggah foto/audio) dipakai di lapangan.
- **Ketergantungan eksternal (IdP untuk SSO, provider AI/notifikasi, serta kebijakan retensi data nyata dan manajemen kunci KMS) belum ditetapkan**, sehingga implementasi fitur yang bergantung padanya tetap wajib berstatus `BLOCKED_IDP`, `BLOCKED_PROVIDER`, atau `BLOCKED_POLICY` sampai keputusan pemilik tersedia.

---

## 2. Konteks Ekstensi Modul, Fitur, dan Komponen dari Clappia

Untuk menjaga fokus produk dan keamanan v3, komponen yang terinspirasi Clappia dikelompokkan dalam empat jalur keputusan:

### 2.1 Fitur Clappia yang Sudah Ada atau Sudah Masuk Roadmap v3 (15 blok + fitur platform)
Tidak dibuat ulang sebagai modul terpisah, melainkan dipertahankan pada registry kanonis dan dilanjutkan sesuai [FASE.md](../pengembangan/FASE.md):
- **Sudah tersedia dan terverifikasi lokal**:
  - `Single Line Text` (`text_short`), `Multi-line Text` (`text_long`), `Number Input` (`number_currency` / `text_short` format `numeric`), `URL Input` (format `url`), `Email Input` (format `email`), `Phone Number` (format `phone_id`).
  - `Drop down` (`select_combo`), `Single Selector` (`radio_group`), `Multiple Selectors` (`checkbox_group`), `Date Selector` (`datetime_picker` mode `date`), `Time Selector` (`datetime_picker` mode `time`/`duration`), `Ratings` (`rating_scale`).
  - `Camera, Image & Files` (`file_attachment` R4.2 + pemindaian ClamAV; perluasan minor berupa atribut kamera `capture` untuk perangkat seluler), `Signature` (`signature` kategori ke-13, R4.2).
  - `Calculations & Logic` dasar (percabangan bagian dan blok kalkulasi operator tetap pada R3.3).
  - Fondasi notifikasi event/outbox, SSE pemilik, dan webhook HTTPS (R4.4).
- **Sudah masuk roadmap v3**:
  - **Kalkulasi lanjutan di server** (R7.2), **PDF / Rekap Daftar Hadir bertanda tangan** (R6.2) & **Sertifikat/QR verifikasi** (R7.2), **konektor notifikasi/Sheets** (R7.2), serta **dukungan offline dan sinkronisasi terukur** via PWA/Service Worker + IndexedDB pada **R7.3** (membedakan status tersimpan lokal, tersinkron, dan diterima server secara jujur).

### 2.2 Modul & Komponen Clappia yang Sangat Cocok Ditambahkan Secara Aditif — Bisa Ditambahkan Langsung secara Aditif (9 blok)
Ditambahkan sebagai ekstensi di luar 13 kategori inti melalui profil skema berversi berikutnya (`teman-dinamis/4`), ditulis dengan React + CSS native (*Bright Botanical Pastel*), dan tunduk pada kebijakan PDP serta kompatibilitas mundur v1–v3:
1. **`Toggle`**: Input boolean Ya/Tidak.
2. **`Counter`**: Stepper bilangan bulat (`- / +`) dengan batas minimum, maksimum, dan step.
3. **`Tags`**: Masukan label/chip jamak (array string unik dengan batas jumlah dan panjang).
4. **`Slider`**: Rentang numerik kontinu dengan step (melengkapi `linear_scale` 0/1–10).
5. **`Address`**: Blok alamat terstruktur (Jalan, RT/RW, Kelurahan, Kecamatan, Kota, Kode Pos) yang dapat dipadukan dengan dropdown bertingkat wilayah Pemkot Depok.
6. **`Unique Numbering` (`#A103`)**: Nomor registrasi/tiket urut otomatis per formulir/unit/periode yang dihasilkan secara atomik pada transaksi intake `submission-engine-service`.
7. **`Code Scanner`**: Pemindai QR/Barcode via kamera browser (WebRTC) untuk mengisi nilai teks tervalidasi tanpa backend pemindai khusus.
8. **`GPS Location`**: Pengambilan titik koordinat (`lat`, `lng`, akurasi) melalui Browser Geolocation API dengan opsi validasi radius (*geofencing*) di server. **Wajib masuk pemindaian klasifikasi PDP** karena lokasi presisi dapat mengidentifikasi subjek data.
9. **`Audio`**: Rekam/unggah suara melalui jalur aset privat R4.2 dengan allowlist MIME audio, batas ukuran/durasi, pemindaian ClamAV, dan klasifikasi privasi (rekaman suara berpotensi memuat data biometrik/pribadi).

### 2.3 Bisa Ditambahkan Bertahap dengan Syarat Keamanan / Roadmap R7 (6 kelompok / 7 blok)
Hanya boleh diaktifkan setelah kontrol keamanan, dependensi, atau integrasi R7 terpenuhi:
1. **`Rich Text Editor`**: Wajib dibatasi pada subset aman (Markdown/struktur terbatas + sanitasi server); **dilarang** menerima HTML/JavaScript bebas dari pengguna.
2. **`GET Data from REST APIs`**: Memperluas pola `sources.go` di `form-schema-service` dengan allowlist host, proteksi anti-SSRF, penyimpanan kredensial di server, batas timeout/cache, dan tanpa membocorkan secret ke proyeksi klien.
3. **`GET Data from other Apps`**: Hanya sebagai *read-only master data / lookup* antar-formulir yang tunduk pada RLS/ACL dan dilarang menarik kolom berklasifikasi PII dari formulir lain.
4. **`GET Data from Google Sheets` & `Get Data from Microsoft Excel`**: Mengikuti R7.2 (OAuth scope minimum + revocation untuk Sheets; validasi struktur & pemindaian ClamAV untuk berkas Excel).
5. **`Geo-Address`**: Memerlukan penyedia *reverse geocoding* resmi/internal (misal Nominatim terkelola atau API peta berizin) beserta kontrol kuota/biaya dan kepatuhan PDP agar koordinat warga tidak dikirim ke pihak ketiga tanpa persetujuan.
6. **`AI`**: Mengikuti R7.1 (Asisten AI Indonesia dengan provenance, persetujuan pemilik sebelum diterapkan, kontrol anggaran, dan **larangan mengirim respons/PII/tanda tangan secara default**).

### 2.4 Komponen yang Tidak Disarankan Ditambahkan Langsung (4 blok) dan Batas Workflow
- **Tidak disarankan**: `NFC Reader` (dukungan browser terbatas/tidak merata di iOS), `Live Tracking` (keterbatasan background browser & risiko hukum/privasi UU PDP), `Payment Gateway` (butuh integrasi pembayaran resmi daerah & kepatuhan finansial tersendiri), serta `Get Data from Database` (koneksi DB langsung dari builder melanggar isolasi jaringan/layanan dan rawan kebocoran kredensial/SQL injection).
- **Batas Approval Workflow**: Selaras dengan [ADR-0005](ADR-0005-produk-v3-publikasi-pemilik.md), publikasi formulir **tetap tidak memakai persetujuan atasan**. Jika kelak dibutuhkan persetujuan berjenjang atas *pengajuan/respons* (*Submission Approval*), modul tersebut harus dirancang sebagai ADR terpisah pada `submission-engine-service` dan `notification-audit-service` (sejajar dengan pola peran `grader` pada kuis).

---

## 3. Konteks Deteksi Pola Data Pribadi (PDP), Pembatasan per OPD/Unit, dan Enkripsi

Sistem menegakkan pelindungan Data Pribadi melalui **tiga lapis pertahanan (*defense-in-depth*)** yang rinci pada [contracts/pdp-policy-and-extensions.md](../../contracts/pdp-policy-and-extensions.md):
1. **Lapis Penyusunan & Publikasi (`iam-rbac-service` + `form-schema-service`)**:
   - Memindai judul/label, deskripsi, placeholder, opsi, format preset (`nik16`, `nip18`, `phone_id`, `email`), regex custom, dan jenis blok sensitif (`signature`, `gps_location`, `audio`, lampiran identitas) untuk mengklasifikasikan field menjadi `NONE`, `PII_GENERAL`, atau `PII_SPECIFIC`.
   - Memeriksa kapabilitas unit/OPD (`pdp:collect:general`, `pdp:collect:specific`). Perangkat Daerah/Dinas, Bidang, atau Unit Kerja tanpa otorisasi diblokir untuk menerbitkan field tersebut; unit berwenang wajib mengisi metadata tujuan pengumpulan, dasar pemrosesan, dan masa retensi sebelum terbit.
   - Mengakui batas teknis deteksi pola (*false positive* dan *false negative*), sehingga dilengkapi mekanisme override teraudit (untuk *false positive*) serta *runtime DLP* (untuk *false negative* pada teks bebas).
2. **Lapis Penerimaan, Enkripsi, & Masking (`submission-engine-service`)**:
   - Menerapkan *Field-Level Envelope Encryption* (AES-256-GCM dengan DEK terbungkus KEK + *Associated Authenticated Data* terikat scope/form/submission/field) untuk setiap nilai field berklasifikasi PDP.
   - Menyediakan *Blind Index* (`HMAC-SHA256` berkunci terpisah) bila diperlukan pemeriksaan keunikan (misal 1 NIK = 1 respons) tanpa membuka plaintext.
   - Menyajikan nilai secara **tersamar (*masked*) secara default** di UI/tabel; pembukaan masker (*unmask*) dan ekspor memerlukan kapabilitas khusus (`pdp:responses:unmask`, `pdp:responses:export`) serta dicatat di `notification-audit-service`.
   - Menjamin **nol plaintext PII** di log aplikasi, SSE, webhook, cache publik, thumbnail, prompt AI, dan proyeksi `analytics-aggregation-service`.
3. **Lapis Retensi & Penghapusan**:
   - Menjalankan penghapusan/anonimisasi nilai terenkripsi secara terjadwal sesuai masa retensi yang dideklarasikan tanpa merusak ledger idempotensi maupun statistik agregat non-PII.

---

## 4. Konteks Kebutuhan Panduan PDP untuk Pengguna

Kendali teknis wajib dilengkapi **Panduan PDP dua arah yang terintegrasi langsung di antarmuka `web-client`**:
1. **Sisi Pembuat Formulir (OPD / Bidang / Unit Kerja)**: Panduan ringkas UU PDP (Umum vs. Spesifik), prinsip minimalisasi data, arti peringatan deteksi otomatis, status kewenangan unit, dan daftar periksa kepatuhan sebelum klik **Terbitkan** (di Beranda, `BuilderGuide.jsx`, `FieldEditor.jsx`, dan `PublicationPanel.jsx`).
2. **Sisi Responden/Masyarakat**: *Privacy Notice* otomatis pada halaman pengisian (`/f/{id}` dan `/s/{nama}`) yang menampilkan OPD pengendali data, tujuan pengumpulan, jenis data pribadi yang diminta, masa retensi, indikator enkripsi, serta persetujuan eksplisit responden sebelum formulir dapat dikirim.

---

## 5. Rujukan Terkait

- [Blueprint Teman Dinamis v3.0](../../BLUEPRINT.md)
- [ADR-0005 Produk v3 dan Publikasi oleh Pemilik](ADR-0005-produk-v3-publikasi-pemilik.md)
- [Kontrak Kebijakan PDP dan Ekstensi Komponen](../../contracts/pdp-policy-and-extensions.md)
- [Fase Pengembangan Terarah](../pengembangan/FASE.md)
- [Kontrak Kategori dan Profil R3.2](../../contracts/schema/r32.md)

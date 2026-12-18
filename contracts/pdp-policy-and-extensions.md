# Kontrak Kebijakan Pelindungan Data Pribadi (PDP) dan Ekstensi Komponen

**Status: Kontrak rancangan disetujui oleh Owner (19 November 2026) — dipetakan ke 3 Fase Pengembangan (P1–P3) pada [FASE.md](../docs/pengembangan/FASE.md).** Mengacu pada [ADR-0006](../docs/arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md), [BLUEPRINT.md](../BLUEPRINT.md), [ADR-0005](../docs/arsitektur/ADR-0005-produk-v3-publikasi-pemilik.md), dan [Kontrak R3.2](schema/r32.md). Fondasi kapabilitas PDP pada IAM v4 sudah terverifikasi lokal; implementasi runtime deteksi PDP, enkripsi per-field, retensi, dan profil `teman-dinamis/4` dijalankan bertahap melalui Fase P1–P3. Parameter produksi (KMS/KEK, retensi nyata, provider) tetap menunggu keputusan operasional Owner/PPID.

---

## 1. Tujuan, Batas Layanan, dan Celah/Risiko Prasyarat

Kontrak ini menetapkan:
1. Pola deteksi dan klasifikasi Data Pribadi sesuai UU No. 27 Tahun 2022 (UU PDP).
2. Model otorisasi per Perangkat Daerah/Dinas, Bidang, dan Unit Kerja tanpa mengembalikan alur persetujuan atasan (`IN_REVIEW`) untuk publikasi formulir.
3. Desain enkripsi tingkat field (*field-level encryption*), *blind index*, *masking*, isolasi hilir, dan siklus retensi.
4. Kerangka Panduan PDP di UI untuk Pembuat Formulir dan Responden.
5. Peta ekstensi komponen bergaya Clappia secara aditif (`teman-dinamis/4`) dan bertahap (R7) yang terhubung dengan klasifikasi PDP.

### Batas Kepemilikan Layanan
- `iam-rbac-service`: Pemilik definisi kapabilitas PDP, matriks izin per Entitas/OPD/Bidang/Unit Kerja, evaluasi akses, serta pelindungan Data Pribadi pada profil akun pengguna internal (`iam.account_profiles`: `employee_id`/NIP dan `phone`/kontak kerja) melalui masking default, audit *unmask*, dan enkripsi tingkat kolom (Fase P1–P2).
- `form-schema-service`: Pemilik mesin deteksi pola skema, metadata klasifikasi PDP per field, metadata kepatuhan formulir (tujuan, dasar pemrosesan, retensi), serta profil skema `teman-dinamis/4`.
- `submission-engine-service`: Pemilik *runtime DLP*, enkripsi/dekripsi tingkat field, manajemen DEK terbungkus, *blind index*, *masking* respons, penegakan persetujuan responden, dan job penghapusan/anonimisasi retensi.
- `notification-audit-service`: Pemilik jejak audit tak terbantahkan untuk override klasifikasi, aksi *unmask*, dekripsi/ekspor PII, dan eksekusi penghapusan retensi; dilarang menyimpan plaintext PII pada payload event/notifikasi.
- `analytics-aggregation-service` *(belum diimplementasikan — target R6.1)*: Hanya menerima agregat non-PII; dilarang menerima nilai field berklasifikasi PDP atau aset tanda tangan/biometrik.
- `web-client`: Pemilik Panduan PDP terintegrasi, indikator klasifikasi di penyusun, checklist pra-publikasi, tampilan *masked* default, serta *Privacy Notice* & persetujuan responden (React + CSS native *Bright Botanical Pastel*).

### Celah/Risiko Prasyarat (Wajib Diperhitungkan)
- **Belum ada layanan analitik terpisah (`analytics-aggregation-service`)**, sehingga kontrak isolasi proyeksi non-PII harus diuji ulang saat R6.1 dibangun.
- **Belum ada ketahanan offline/sinkronisasi jaringan buruk (R7.3)**; ketika R7.3 diaktifkan kelak, penyimpanan lokal perangkat (IndexedDB/cache) untuk field berklasifikasi PDP wajib dibatasi, dienkripsi lokal bila perlu, dan dibersihkan otomatis setelah terkirim atau sesi berakhir.
- **Ketergantungan eksternal (IdP untuk SSO, provider AI/notifikasi, KMS/manajemen kunci, dan kebijakan masa retensi data nyata) belum ditetapkan**; fitur yang bergantung pada parameter tersebut ditandai `BLOCKED_IDP`, `BLOCKED_PROVIDER`, atau `BLOCKED_POLICY` hingga ditetapkan secara resmi.

---

## 2. Daftar Pola Deteksi dan Klasifikasi Data Pribadi (UU PDP)

Setiap field pada draf formulir dievaluasi menjadi salah satu dari tiga kelas:
- `NONE`: Bukan data pribadi.
- `PII_GENERAL`: Data Pribadi yang bersifat umum (UU PDP Pasal 4 ayat (3)).
- `PII_SPECIFIC`: Data Pribadi yang bersifat spesifik (UU PDP Pasal 4 ayat (2)) — risiko tinggi, memerlukan proteksi dan kewenangan lebih ketat.

### 2.1 Tabel Pola Deteksi pada Definisi Field (`form-schema-service`)
Deteksi dijalankan deterministik di server (dan dicerminkan secara ringan di `web-client` untuk umpan balik instan) terhadap gabungan `label`, `description`, `placeholder`, `options`, `type`, `config.format`, dan `config.pattern`. Semua regex wajib kompatibel RE2 (tanpa *backtracking* berbahaya / bebas ReDoS).

| Kode Pola | Klasifikasi | Pemicu Tipe / Format | Kata Kunci Judul/Label/Deskripsi (case-insensitive, batas kata) | Pola Nilai / Regex Referensi |
| --- | --- | --- | --- | --- |
| `PDP_NIK` | `PII_GENERAL` | `format: "nik16"` atau regex 16 digit | `nik`, `no ktp`, `nomor ktp`, `nomor induk kependudukan`, `e-ktp`, `ktp` | `^[0-9]{16}$` |
| `PDP_KK` | `PII_GENERAL` | regex 16 digit + konteks KK | `no kk`, `nomor kk`, `kartu keluarga`, `nkk` | `^[0-9]{16}$` |
| `PDP_NIP` | `PII_GENERAL` | `format: "nip18"` atau regex 18 digit | `nip`, `nomor induk pegawai`, `nip asn`, `nip pppk`, `nrk` | `^[0-9]{18}$` |
| `PDP_NPWP` | `PII_GENERAL` | regex 15–16 digit | `npwp`, `nomor pokok wajib pajak` | `^[0-9]{15,16}$` atau format titik/strip |
| `PDP_PHONE` | `PII_GENERAL` | `format: "phone_id"` | `no hp`, `nomor hp`, `telepon`, `whatsapp`, `no wa`, `ponsel`, `handphone` | `^(\+62\|62\|0)8[1-9][0-9]{6,11}$` |
| `PDP_EMAIL` | `PII_GENERAL` | `format: "email"` | `email`, `surel`, `pos-el`, `alamat email` | RFC-safe email format |
| `PDP_ADDRESS_DOB` | `PII_GENERAL` | `address`, `datetime_picker` (`date`) | `alamat rumah`, `alamat domisili`, `alamat ktp`, `tanggal lahir`, `tempat lahir`, `ttl`, `agama`, `status perkawinan` | — |
| `PDP_GEO_EXACT` | `PII_GENERAL` | `gps_location` *(ekstensi)* | `koordinat rumah`, `lokasi tempat tinggal`, `gps`, `titik lokasi` | Pasangan `lat`/`lng` presisi tinggi |
| `PDP_ID_DOC` | `PII_GENERAL` | `file_attachment` | `foto ktp`, `scan ktp`, `unggah kk`, `scan kk`, `paspor`, `sim`, `akta kelahiran` | Aset berkas privat R4.2 |
| `PDP_HEALTH` | `PII_SPECIFIC` | `text_*`, `file_attachment`, pilihan | `rekam medis`, `diagnosis`, `riwayat penyakit`, `golongan darah`, `bpjs kesehatan`, `disabilitas`, `kesehatan mental`, `hasil lab`, `vaksin` | — |
| `PDP_BIOMETRIC` | `PII_SPECIFIC` | `signature`, `audio` *(ekstensi)*, `file_attachment` | `biometrik`, `sidik jari`, `pengenalan wajah`, `selfie ktp`, `foto wajah`, `rekaman suara`, `iris` | Aset privat R4.2 *(catatan: `signature` daftar hadir visual diberi kebijakan khusus pada §2.2)* |
| `PDP_GENETIC` | `PII_SPECIFIC` | semua tipe | `genetika`, `dna`, `profil genetik` | — |
| `PDP_CRIMINAL` | `PII_SPECIFIC` | semua tipe | `skck`, `catatan kejahatan`, `pidana`, `riwayat hukum`, `kriminal` | — |
| `PDP_CHILD` | `PII_SPECIFIC` | semua tipe | `data anak`, `kia`, `kartu identitas anak`, `nisn`, `siswa sd`, `balita`, `anak di bawah umur` | — |
| `PDP_FINANCE` | `PII_SPECIFIC` | `text_*`, `number_currency`, `file_attachment` | `no rekening`, `nomor rekening`, `rekening bank`, `gaji`, `penghasilan`, `slip gaji`, `kartu kredit`, `utang`, `aset pribadi`, `pajak pribadi` | `^[0-9]{10,20}$` (bila berpasangan konteks bank/rekening) |

### 2.2 Aturan Khusus Tanda Tangan Visual (`signature`) & Penanganan *False Positive / False Negative*
- **Tanda tangan visual (`signature`)**: Tetap berupa gambar visual privat (bukan klaim TTE tersertifikasi maupun pemrosesan biometrik otomatis), namun diklasifikasikan minimal `PII_GENERAL` dan selalu disimpan sebagai aset privat terikat scope R4.2.
- **Penanganan *False Positive*** (misal judul *"Nomor Induk Kegiatan"* terpicu kata `induk`/`nik`):
  - Pembuat formulir dapat mengajukan penandaan `override_classification: "NONE"` dengan **wajib mengisi alasan tertulis** (minimal 20 karakter) yang tersimpan pada revisi formulir dan dikirim ke `notification-audit-service`.
  - Override **tidak diizinkan** jika `config.format` secara eksplisit memakai `nik16` atau `nip18`.
- **Penanganan *False Negative* (*Runtime DLP* pada `submission-engine-service`)**:
  - Untuk field `text_short` atau `text_long` yang berstatus `NONE`, server menjalankan pemindaian pola cepat pada nilai jawaban saat submit (misal urutan 16 digit berpola kode wilayah NIK atau 18 digit berpola NIP dengan konteks batas kata).
  - Kebijakan default per formulir dapat dikonfigurasi (default awal yang disarankan: **`ENCRYPT_AND_FLAG`** untuk mencegah kehilangan layanan warga sambil langsung mengamankan nilai dengan enkripsi + bendera audit `UNDECLARED_PII_DETECTED`, atau **`REJECT_WITH_WARNING`** untuk formulir publik non-PII ketat).

---

## 3. Izin per Perangkat Daerah/Dinas, Bidang, dan Unit Kerja

Kewenangan mengumpulkan dan mengakses Data Pribadi dipisahkan secara tegas dari kapabilitas membuat/menerbitkan formulir umum (`form:create`, `form:publish:own`) dan dari peran administratif sistem.

### 3.1 Kapabilitas Baru (`iam-rbac-service`)
| Kapabilitas | Lingkup | Fungsi |
| --- | --- | --- |
| `pdp:collect:general` | Entitas / OPD / Bidang / Unit | Mengizinkan unit/akun menerbitkan formulir yang memuat field `PII_GENERAL`. |
| `pdp:collect:specific` | Entitas / OPD / Bidang / Unit | Mengizinkan unit/akun menerbitkan formulir yang memuat field `PII_SPECIFIC`. |
| `pdp:responses:unmask` | Objek formulir + scope unit | Mengizinkan pemilik atau kolaborator berizin melihat nilai plaintext (membuka masker) dengan audit wajib. |
| `pdp:responses:export` | Objek formulir + scope unit | Mengizinkan ekspor CSV/Excel/PDF yang memuat nilai PII terbuka dengan audit wajib dan tiket unduh singkat. |
| `pdp:policy:manage` | Entitas (Diskominfo / PPID / DPO) | Mengatur kebijakan pembatasan per OPD/Bidang/Unit, katalog pola deteksi, dan batas retensi maksimum. |

### 3.2 Matriks Penegakan per OPD/Bidang/Unit Kerja
1. **Unit Kerja tanpa `pdp:collect:general` / `pdp:collect:specific`**:
   - Di editor: saat field terdeteksi sebagai `PII_GENERAL` atau `PII_SPECIFIC`, sistem menampilkan lencana peringatan kuning/merah dan tombol bantuan minimalisasi data.
   - Saat **Simpan Draf**: diizinkan menyimpan sebagai draf kerja dengan status peringatan `pdp_compliance_status = "BLOCKED_BY_UNIT_POLICY"` agar edit tidak hilang, **atau** diblokir penuh bila kebijakan OPD disetel `STRICT_DRAFT_BLOCK`.
   - Saat **Terbitkan (`publish`)**: **ditolak keras oleh server** dengan HTTP `403 Forbidden` dan kode error `PDP_SCOPE_FORBIDDEN` (menyertakan daftar `field_id` dan kode pola yang memicu).
2. **Unit Kerja yang memiliki otorisasi PDP**:
   - Pemilik akun tetap **menerbitkan formulir secara mandiri** (tidak ada `IN_REVIEW` atau persetujuan atasan — konsisten dengan [ADR-0005](../docs/arsitektur/ADR-0005-produk-v3-publikasi-pemilik.md)).
   - Sebelum `publish` berhasil, server memverifikasi keberadaan **Metadata Kepatuhan PDP** pada revisi formulir (`pdp_declaration`):
     - `purpose`: Tujuan spesifik pengumpulan data (wajib, non-kosong).
     - `legal_basis`: Dasar pemrosesan UU PDP (`CONSENT`, `PUBLIC_SERVICE_TASK`, `LEGAL_OBLIGATION`, `VITAL_INTEREST`).
     - `retention_days`: Masa simpan dalam hari (wajib > 0 dan ≤ batas maksimum kebijakan entitas, default rancangan 30–365 hari; angka final ditetapkan Owner/PPID).
     - `controller_unit_label`: Nama Perangkat Daerah/Bidang pengendali data (diturunkan otomatis dari konteks unit terverifikasi).
     - `privacy_contact`: Kontak resmi PPID/layanan aduan privasi OPD.
   - Jika belum lengkap, server menolak `publish` dengan HTTP `422 Unprocessable Entity` (`PDP_METADATA_REQUIRED`).
3. **Isolasi Akses Admin**:
   - Admin entitas/unit **tidak otomatis** memperoleh `pdp:responses:unmask` atau `pdp:responses:export` untuk formulir milik akun lain. Admin hanya melihat status kepatuhan, agregat jumlah, dan log audit.

---

## 4. Desain Enkripsi Per-Field, Masking, Blind Index, dan Retensi

### 4.1 Field-Level Envelope Encryption (`submission-engine-service`)
Nilai jawaban untuk seluruh field dengan `pii_classification` (`PII_GENERAL` atau `PII_SPECIFIC`) maupun field yang terpicu *runtime DLP* dienkripsi sebelum ditulis ke PostgreSQL:

- **Hierarki Kunci**:
  - **KEK (*Key Encryption Key*)**: Disimpan di KMS / secret manager di luar database (`BLOCKED_POLICY` / konfigurasi operasional sebelum produksi; untuk uji lokal sintetis menggunakan kunci pengembangan terpisah dengan `key_id` berversi).
  - **DEK (*Data Encryption Key*, 256-bit)**: Dibuat acak per `(entity_id, form_id, key_epoch)` dan disimpan terbungkus (*wrapped DEK*) pada tabel kunci milik `submission-engine-service`. Mendukung rotasi kunci aditif tanpa menulis ulang seluruh data sekaligus.
- **Algoritma & Pengikatan Konteks (AAD)**:
  - Algoritma: **AES-256-GCM** dengan nonce acak 96-bit unik per operasi enkripsi.
  - **AAD (*Additional Authenticated Data*)**: Wajib mengikat `entity_id|unit_id|form_id|form_version_id|submission_id|field_id|pii_class`. Dengan demikian, ciphertext tidak dapat disalin atau ditukar antar-respons, antar-field, maupun antar-tenant tanpa gagal verifikasi tag GCM.
- **Struktur Penyimpanan Field Terenkripsi** (di dalam payload respons terstruktur):
  ```json
  {
    "enc_v": 1,
    "alg": "AES-256-GCM",
    "key_id": "dek-2026-11-uuid",
    "pii_class": "PII_GENERAL",
    "pattern": "PDP_NIK",
    "nonce": "<base64url-12-bytes>",
    "ct": "<base64url-ciphertext-plus-tag>",
    "masked_preview": "3276********0001"
  }
  ```

### 4.2 Blind Index untuk Keunikan Tanpa Plaintext
Jika formulir mengaktifkan aturan keunikan pada field PII (contoh: *"1 NIK hanya boleh mengirim 1 respons"* pada formulir bantuan/pendaftaran):
- Server menormalisasi nilai (misal trim spasi, huruf kecil untuk email) lalu menghitung `HMAC-SHA256(blind_index_key, form_id + "|" + field_id + "|" + normalized_value)`.
- Kunci `blind_index_key` dipisahkan dari DEK enkripsi dan disimpan terbungkus oleh KEK.
- Nilai hash disimpan pada indeks unik `(form_id, field_id, blind_hash)` dalam transaksi penerimaan atomik yang sama dengan kuota dan ledger idempotensi. Plaintext tetap tidak pernah diindeks.

### 4.3 Aturan Masking Deterministik & Audit Akses Sensitif
Secara default, endpoint daftar respons (`GET /responses`) dan tampilan UI hanya mengembalikan `masked_preview` tanpa mendekripsi ciphertext:
- **NIK (16 digit)**: 4 digit awal + `********` + 4 digit akhir (contoh sintetis: `3276********0001`).
- **NIP (18 digit)**: 4 digit awal + `**********` + 4 digit akhir (contoh sintetis: `1990**********0001`).
- **Nomor Telepon**: 4 karakter awal + `****` + 4 digit akhir (contoh sintetis: `0812****7890`).
- **Email**: 1 karakter awal local-part + `***@` + domain (contoh sintetis: `s***@example.invalid`).
- **Alamat / Teks PII / Keuangan / Kesehatan**: `[TERENKRIPSI · PDP]` (tidak menampilkan potongan isi agar tidak membocorkan informasi sensitif).
- **GPS Location**: Dibulatkan ke 2 desimal (~1,1 km) pada tampilan masker atau `[KOORDINAT TERENKRIPSI]`.
- **Aksi Unmask & Ekspor**:
  - Endpoint `POST /responses/{submission_id}/unmask` dan job ekspor PII memeriksa sesi + kepemilikan/ACL + kapabilitas `pdp:responses:unmask` atau `pdp:responses:export`.
  - Setiap permintaan wajib mencatat audit di `notification-audit-service` (`actor_id`, `scope`, `form_id`, `submission_id`, `field_ids`, `reason`, `timestamp`, `request_id`) sebelum plaintext dikembalikan.
  - Tidak ada plaintext PII di log HTTP/aplikasi, payload SSE, webhook eksternal, cache browser (`Cache-Control: no-store`), thumbnail, prompt AI (R7.1), maupun proyeksi `analytics-aggregation-service` (R6.1).

### 4.4 Siklus Retensi dan Penghapusan Otomatis
- Setiap respons yang memuat field PII mencatat `pii_expires_at = received_at + retention_days`.
- Worker terjadwal di `submission-engine-service` memproses respons yang telah melewati `pii_expires_at`:
  1. Menghapus ciphertext, `masked_preview`, `blind_hash`, serta menandai aset privat terkait (`file_attachment`/`signature`/`audio`) untuk penghapusan permanen.
  2. Mengganti status nilai field menjadi `{"purged": true, "purged_at": "<RFC3339>"}` tanpa menghapus baris ledger idempotensi atau merusak hitungan agregat non-PII.
  3. Mencatat ringkasan eksekusi penghapusan (jumlah rekaman, `form_id`, tanpa nilai PII) pada `notification-audit-service`.

### 4.5 Perlindungan Data Pribadi pada Profil Akun Pengguna (`iam-rbac-service`)
Standar UU PDP berlaku setara bagi data pegawai internal yang disimpan di direktori akun (`iam.account_profiles`), khususnya kolom `employee_id` (**NIP / ID Pegawai**) dan `phone` (**Kontak kerja**):
- **Fase P1 — Minimalisasi, Masking Default, & Batas Layanan**:
  - `GET /entities/{entity}/rbac/users` mengembalikan `employee_id` dan `phone` dalam bentuk **tersamar (*masked*) secara default** (mengikuti pola §4.3, contoh sintetis: `1990**********0001` dan `0812****7890`) tanpa menampilkan nilai terbuka pada tabel daftar pengguna.
  - Pembukaan nilai penuh profil sensitif hanya dilakukan melalui aksi/endpoint terpisah yang memeriksa kapabilitas berizin (`pdp:responses:unmask` pada lingkup entitas/unit atau izin manajemen pengguna khusus yang disetujui) dan wajib mencatat entri audit pada `iam.rbac_audit_logs` tanpa menyalin nilai NIP/kontak ke log.
  - Dialog **Tambah/Ubah Pengguna** di `web-client` menampilkan catatan minimalisasi data: NIP dan kontak kerja bersifat opsional (cukup gunakan email dinas bila NIP tidak diperlukan) serta larangan menuliskan NIK/NIP/data pribadi sensitif pada kolom `notes`.
  - Endpoint internal lintas layanan (`GET /internal/entities/{entity}/form-subjects`) tetap hanya mengembalikan `id` dan `email` (dilarang menyertakan `employee_id`, `phone`, atau `notes`).
- **Fase P2 — Enkripsi Tingkat Kolom & *Blind Index* Profil Akun**:
  - `employee_id` dan `phone` pada `iam.account_profiles` dienkripsi dengan **AES-256-GCM** menggunakan kunci enkripsi profil yang **terpisah dari kunci MFA (`IAM_MFA_KEY_FILE`)**, dengan AAD terikat `account_id|column_name`.
  - Menyimpan `employee_id_masked` dan `phone_masked` untuk tampilan daftar cepat tanpa dekripsi, serta opsional *Blind Index* `HMAC-SHA256` (kunci terpisah) bila diperlukan pencarian NIP tepat tanpa menyimpan plaintext.
  - Diterapkan melalui migrasi aditif (menambah kolom terenkripsi, *backfill* aman, lalu membersihkan nilai plaintext lama sesudah transisi diverifikasi) sehingga tetap kompatibel saat rollback.

---

## 5. Kerangka Panduan PDP di UI (`web-client`)

Seluruh komponen panduan menggunakan React + CSS native (*Bright Botanical Pastel*), mendukung navigasi keyboard, kontras WCAG 2.2 AA, dan *reflow* 320 CSS px tanpa modal jebakan fokus.

### 5.1 Panduan untuk Pembuat Formulir (OPD / Bidang / Unit Kerja)
1. **Kartu & Halaman Panduan PDP** (terintegrasi pada Beranda dan tab tambahan di [BuilderGuide.jsx](../web-client/src/components/BuilderGuide.jsx)):
   - Ringkasan praktis **UU No. 27 Tahun 2022**: beda **Data Pribadi Umum** vs. **Data Pribadi Spesifik** dengan contoh layanan Pemkot Depok.
   - **Panduan Minimalisasi Data**: matriks alternatif aman (misal: gunakan *Token Undangan* atau *Nama + Unit Kerja* alih-alih meminta NIK/foto KTP bila tidak disyaratkan peraturan).
   - **Status Kewenangan Unit Aktif**: menampilkan secara jujur apakah Unit Kerja aktif diizinkan mengumpulkan `PII_GENERAL`, `PII_SPECIFIC`, atau hanya formulir non-PII.
   - **Aturan Penanganan Ekspor**: peringatan larangan menyimpan/membagikan file CSV/Excel berisi data pribadi melalui aplikasi pesan pribadi atau penyimpanan publik.
2. **Peringatan Kontekstual di Penyusun (`FieldEditor.jsx`)**:
   - Muncul otomatis saat label/deskripsi/format memicu pola PDP: menampilkan lencana klasifikasi (`PDP Umum` / `PDP Spesifik`), indikator `Akan Dienkripsi Otomatis`, serta aksi **"Ganti ke isian non-PDP"** atau **"Ajukan pengecualian (*false positive*) dengan alasan"**.
   - Jika unit tidak memiliki kapabilitas PDP, muncul banner informasi jelas bahwa formulir tidak dapat diterbitkan sebelum field tersebut dihapus atau unit memperoleh izin resmi.
3. **Daftar Periksa Pra-Publikasi (`PublicationPanel.jsx`)**:
   - Hanya muncul bila formulir memuat minimal satu field PDP.
   - Mewajibkan pengisian Tujuan Pengumpulan, Dasar Pemrosesan, Masa Retensi, dan Kontak Privasi OPD, serta kotak konfirmasi tanggung jawab pembuat formulir sebelum tombol **Terbitkan** aktif.

### 5.2 Pemberitahuan Privasi (*Privacy Notice*) untuk Responden (`/f/{id}` & `/s/{nama}`)
Ditampilkan otomatis di `RespondentPage.jsx` ketika proyeksi publik versi terbit menandakan `has_pdp_fields: true` (hanya mengirim metadata deklarasi, tanpa membocorkan aturan internal):
- **Panel Ringkas di Bagian Atas Formulir**:
  - Nama Perangkat Daerah/Bidang pengendali data.
  - Tujuan pengumpulan dan dasar pemrosesan.
  - Ringkasan kategori data pribadi yang diminta (Umum/Spesifik) + lencana **"Data pribadi dilindungi dengan enkripsi tingkat field"**.
  - Masa simpan/retensi dan kontak PPID/layanan hak subjek data (akses, perbaikan, penghapusan).
- **Persetujuan Eksplisit Responden**:
  - Kotak centang wajib (*unchecked* secara default) sebelum tombol **Kirim**: *"Saya telah membaca Pemberitahuan Privasi di atas dan menyetujui pengumpulan data pribadi saya untuk tujuan tersebut."*
  - Server `submission-engine-service` memverifikasi flag `pdp_consent_accepted: true` beserta `pdp_notice_version_hash` dan menyimpan stempel waktu persetujuan bersama respons.

---

## 6. Pemetaan Ekstensi Komponen Clappia dan Dampak Kontrak Skema

Ringkasan pemetaan 35 blok Clappia terhadap Teman Dinamis dan interaksinya dengan Kebijakan PDP:

| Jalur | Cakupan Blok | Kontrak & Profil | Dampak PDP |
| --- | --- | --- | --- |
| **Sudah Ada / Roadmap v3 (15 blok + fitur)** | `Single Line Text`, `Multi-line Text`, `Number Input`, `URL Input`, `Email Input`, `Phone Number`, `Drop down`, `Single Selector`, `Multiple Selectors`, `Date Selector`, `Time Selector`, `Ratings`, `Camera/Image/Files`, `Signature`, `Calculations & Logic` + PDF (R6.2), Notifikasi (R4.4/R7.2), Offline PWA (R7.3) | Profil `teman-dinamis/1..3` (sudah lulus lokal untuk R3–R4; sisanya R6–R7) | Format `nik16`, `nip18`, `phone_id`, `email`, `signature`, dan lampiran dokumen identitas otomatis masuk pemindaian PDP. |
| **Aditif Langsung (9 blok)** | `Toggle`, `Counter`, `Tags`, `Slider`, `Address`, `Unique Numbering`, `Code Scanner`, `GPS Location`, `Audio` | Profil baru `teman-dinamis/4` (`x-schema-version: 4`), migrasi aditif, kompatibel mundur v1–v3 | `Address`, `GPS Location`, dan `Audio` memiliki pemicu PDP bawaan; `Unique Numbering` memakai format non-PII (tidak boleh menyematkan NIK/NIP dalam nomor urut). |
| **Bertahap Bersyarat R7 (6 kelompok / 7 blok)** | `Rich Text Editor` (aman/terbatas), `GET Data from REST APIs`, `GET Data from other Apps` (lookup read-only), `GET Data from Google Sheets` & `Get Data from Microsoft Excel`, `Geo-Address`, `AI` (R7.1) | Kontrak terpisah per integrasi R7 dengan kontrol anti-SSRF, allowlist, OAuth minimum, dan provenance | Lookup antar-formulir dan `AI` **dilarang** mengakses kolom berklasifikasi PII secara default; `Geo-Address` wajib kebijakan transfer lokasi. |
| **Ditolak / Tidak Disarankan (4 blok)** | `NFC Reader`, `Live Tracking`, `Payment Gateway`, `Get Data from Database` | Di luar cakupan Teman Dinamis v3 | Menghindari pelacakan invasif (UU PDP), risiko kredensial DB langsung, dan kepatuhan finansial di luar layanan formulir. |

---

## 7. Kriteria Penerimaan dan Matriks Verifikasi Minimum (Saat Implementasi)

Saat kontrak ini mulai diimplementasikan pada fase terpilih, pengujian minimum yang wajib lulus mencakup:
1. **Uji Otorisasi & Lintas OPD/Unit**:
   - Akun di Unit A (tanpa `pdp:collect:general`) ditolak menerbitkan field `nik16` atau judul `"NIK Peserta"` (`403 PDP_SCOPE_FORBIDDEN`).
   - Akun di Unit B (dengan `pdp:collect:general`, tanpa `pdp:collect:specific`) dapat menerbitkan `PII_GENERAL` setelah mengisi `pdp_declaration`, namun ditolak untuk `PII_SPECIFIC`.
   - Admin non-pemilik ditolak memanggil `/unmask` atau ekspor plaintext PII milik akun lain.
2. **Uji Kriptografi & Integritas AAD**:
   - Nilai PII di PostgreSQL tersimpan sebagai ciphertext AES-256-GCM (terverifikasi tidak mengandung plaintext NIK/NIP sintetis).
   - Memindahkan ciphertext antar-field atau antar-submission gagal didekripsi karena ketidakcocokan AAD.
   - Uji *Blind Index* membuktikan penolakan duplikasi NIK sintetis pada formulir 1-respons tanpa menyimpan plaintext terindeks.
3. **Uji Masking, Isolasi Hilir, & Audit**:
   - `GET /responses` default hanya mengembalikan `masked_preview`.
   - Payload log, SSE, webhook, dan proyeksi analitik diverifikasi bebas plaintext PII.
   - Setiap aksi *unmask*, override *false positive*, dan ekspor menghasilkan entri audit di `notification-audit-service`.
4. **Uji Retensi & Kompatibilitas Lama**:
   - Worker retensi menghapus ciphertext & aset kedaluwarsa sambil mempertahankan ledger idempotensi dan hitungan agregat.
   - Draf, versi terbit, dan respons historis profil `teman-dinamis/1..3` tetap terbaca dan valid tanpa migrasi destruktif.
5. **Uji UI & Aksesibilitas**:
   - Panduan PDP, peringatan field, checklist pra-publikasi, catatan minimalisasi pada dialog Tambah/Ubah Pengguna, dan *Privacy Notice* + checkbox persetujuan diuji dengan keyboard dan viewport ponsel (320 CSS px).
6. **Uji PDP Profil Akun Pengguna (`iam-rbac-service`)**:
   - `GET /entities/{entity}/rbac/users` terbukti hanya mengembalikan `employee_id` (NIP) dan `phone` tersamar secara default; `form-subjects` tidak mengandung NIP/kontak.
   - Aksi *unmask* profil mencatat entri audit bebas plaintext NIP/kontak pada `iam.rbac_audit_logs`.
   - Pada Fase P2, `iam.account_profiles` terbukti menyimpan ciphertext AES-256-GCM (terpisah dari kunci MFA), verifikasi AAD menolak pemindahan ciphertext antar-akun, dan nilai plaintext lama telah dibersihkan secara aditif.

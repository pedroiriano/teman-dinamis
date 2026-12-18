# Matriks fitur Teman Dinamis v3

**Inventaris target · 15 November 2026.** Semua baris berikut adalah target v3 yang belum otomatis lulus. Fungsi draf/tipe/versi yang tersedia merupakan dasar lama; lihat PETA-PERUBAHAN-V3.md untuk bukti dan selisih. B = baseline fungsi/pola bawaan acuan, E = integrasi berdependensi, U = unggulan Teman Dinamis. Ini katalog lingkup produk, bukan klaim bahwa fitur U tidak pernah tersedia melalui produk/add-on lain.

Setiap ID menjadi penunjuk spesifikasi dan acceptance. Perubahan inventaris mencatat sumber, dampak skema/izin, fase dan keputusan. Tidak ada fitur yang dianggap selesai dari ikon atau mock. Tidak menyatakan paritas penuh selama ada baris target belum lulus.

## Beranda dan koleksi

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| B01 | Merek, akun dan ruang kerja | Setelah login membuka beranda. Pergantian ruang memuat data entitas/unit dengan izin yang sesuai. | R1.1, R2.1 lulus lokal |
| B02 | Buat form kosong | Kartu membuat draf privat milik aktor dengan kode/ID unik. Draf dibuka lagi ketika halaman dimuat ulang. | R2.1 lulus lokal |
| B03 | Galeri template | Filter, pratinjau, serta template kosong dan layanan. Pemakaian membuat objek baru dengan ID sendiri. | R2.2 lulus lokal |
| B04 | Form terkini dan dibagikan | Filter pemilik/ACL berlaku sebelum total/pagination. | R2.1 lulus lokal |
| B05 | Kartu, Daftar, Tabel | Satu filter menghasilkan himpunan sama. Preferensi bertahan setelah login ulang. Mode Tabel menyediakan sort, jumlah baris dan pilihan per halaman. | Kontrol ruang kerja terverifikasi lokal. |
| B06 | Pencarian dan pengurutan | Server memproses judul, kode, dan folder. Urutan stabil pada data yang sama, termasuk untuk hasil seri lintas halaman. Ctrl+K mencari halaman, formulir dan template sesuai izin. | Kontrol ruang kerja terverifikasi lokal. |
| B07 | Favorit dan folder | Privat per akun. Pemindahan lokasi hanya memengaruhi koleksi akun tersebut. | R2.2 lulus lokal |
| B08 | Ganti judul, duplikasi, arsip | Duplikasi membuat draf baru tanpa riwayat sumber dan memetakan ulang referensi. Arsip mempertahankan riwayat. | R1.2 dan R2.2 lulus lokal |
| U01 | Analitik berdampingan kartu buat | KPI formulir berizin ada di beranda. Grafik statistik respons memakai sumber nyata saat tersedia. | R2.1 dan R6.1 lulus lokal ([Bukti R6](BUKTI-R6.md)). |

## Navbar penyusun dan menu lanjutan

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| B09 | Nama, favorit, lokasi form | Update metadata tidak mengganti ID; folder/favorit ber-scope. | R2.2, R3.1 |
| B10 | Autosave dan status simpan | Debounce, antrean, retry terbatas, CAS dan 409 dengan edit lokal dipertahankan. | R3.1 lulus lokal |
| B11 | Undo dan redo | Riwayat lokal dapat dibalik. Penyimpanan memakai revisi dan aturan konflik yang sama. | R3.1 lulus lokal |
| B12 | Tema, font, header | Tema memakai token terbatas dan pratinjau konsisten. Kontras dan media mengikuti ketentuan keamanan dan aksesibilitas. | UX2 menyediakan tema dan ilustrasi header. R4.2 menambah unggah PNG/JPEG. |
| B13 | Preview peserta | Renderer sama; tidak mengungkap kunci, metadata privat atau jawaban akun lain. | R3.1, R3.4 |
| B14 | Berbagi/kolaborator | Owner memberi/mencabut ACL; editor tidak otomatis publish atau membaca respons. | R1.3 |
| B15 | Publish dan kelola penerimaan | Pemilik langsung publish; versi, jadwal, kuota dan target/efektif jelas. | R1.2, R4.1a |
| B16 | Tautan, QR, embed | URL dan bingkai mewarisi akses. Alamat singkat milik pemilik dan berhenti saat formulir ditutup. Publikasi tetap memakai noindex default. | Tautan singkat dan embed terverifikasi lokal. QR dari tautan peserta tersedia pada R4.3. |
| B17 | Duplikasi, cetak, riwayat/restore | Restore menciptakan revisi baru. Cetak dan ekspor memuat label dari versi yang dipilih. | Riwayat/restore R3.1 dan cetak/ekspor R6.2 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| B18 | Pengaturan/bantuan/keyboard | Menu lengkap terdokumentasi, fokus kembali benar, tidak ada aksi hias yang mengaku berhasil. | R3.1 dan sampel axe/keyboard R8.1 lulus lokal. [Bukti R8](BUKTI-R8.md). |
| E01 | Menu ekstensi/add-ons | Katalog konektor terkurasi dengan scope/revocation; tidak mengklaim menjalankan semua Google add-on. | R7.2 lulus lokal ([Bukti R7](BUKTI-R7.md)). |
| E02 | Aksi bantuan AI pada navbar/toolbar | Status provider/budget jelas; hasil usulan dapat ditolak dan tidak langsung terbit. | R7.1 lulus lokal (`BLOCKED_PROVIDER` tanpa provider eksternal; [Bukti R7](BUKTI-R7.md)). |

## Kanvas dan toolbar mengambang

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| B19 | Tab Pertanyaan/Respons/Pengaturan | URL/konteks konsisten. Tab menunjukkan kesiapan sumber data. | UX2 memakai navigasi dan respons aktual per formulir. |
| B20 | Kartu edit langsung | Label, deskripsi, opsi dan wajib dapat diubah dengan ID stabil. Perubahan jenis membuat ID baru. | R3.1 dan UX2 terverifikasi lokal. Kartu aktif, duplikasi dan pengurutan lewat seret/keyboard. |
| B21 | Tambah dan impor pertanyaan | Impor berizin memetakan UUID dan kondisi serta menyaring struktur yang disalin. Kunci kuis mengikuti kontrak privat R3.4. | R3.3 lulus lokal. |
| B22 | Judul dan deskripsi | Blok tanpa jawaban tidak dihitung sebagai kategori isian; teks aman. | R3.3 |
| B23 | Gambar dan video mandiri | Asset/URL provider yang diizinkan, alt text, tanpa script/iframe bebas. | Lulus lokal R4.2 untuk gambar unggahan dan versi efektif. Video memakai allowlist URL R3.3. |
| B24 | Gambar pertanyaan/opsi | Binding ke item stabil dan izin sumber; tidak menjadi kebocoran aset privat. | R4.2 menggunakan binding dan renderer media bersama. Uji browser mewakili blok gambar. |
| B25 | Bagian dan percabangan | Pindah bagian, duplikasi dan skip berdasarkan jawaban; siklus tidak sah ditolak. | R3.3 |
| B26 | Urutkan/duplikasi/hapus item | Drag dan keyboard setara; fokus/announcement benar, referensi tidak tertinggal. | R3.3 |
| B27 | Validasi dan wajib isi | Kondisi field dan validasi bagian lulus lokal dengan profil v1/v2/v3. Penerimaan publik dan profil server v1/v2/v3 lulus lokal pada R4.1b. | R3.2, R3.3, R4.1b |
| B28 | Shuffle pertanyaan/opsi | Urutan peserta dibekukan pada sesi/attempt; label/ID tidak ditafsirkan ulang. | R3.3 dan R5.2 lulus lokal ([Bukti R5](BUKTI-R5.md)). |
| B29 | Tiga belas kategori | Konfigurasi, fixture serta pratinjau 13 kategori tersedia pada R3.2. Intake publik non-aset lulus lokal R4.1b; aset privat mengikuti R4.2. | R3.2, R4.1b, R4.2 |
| U02 | Signature dan daftar hadir | Tanda tangan visual privat, alternatif PNG via keyboard, penolakan aset kosong/asing dan waktu penerimaan server. | R4.2 dan PDF rekap Daftar Hadir R6.2 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| U03 | Nominal uang enterprise | Presisi desimal, batas/step server dan format lokal; data lama tetap terbaca. | R3.2, R4.1b |
| U04 | Logika dan kalkulasi lanjutan | Ekspresi tersandbox/referensi valid, hasil dihitung ulang server; bukan eval JavaScript bebas. | R3.3 dan R7.2 lulus lokal ([Bukti R7](BUKTI-R7.md)). |

## Pengaturan dan pengalaman peserta

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| B30 | Mode formulir/survei/kuis | Mode dan konfigurasi terikat revisi. Snapshot versi lama lulus pemeriksaan persistensi. Attempt/nilai aktual mengikuti R4/R5. | R3.4 lulus lokal. |
| B31 | Identitas/email dan satu respons | Nama dan email dapat diwajibkan secara independen pada formulir dan kuis. Email yang diketik ditandai tanpa verifikasi. Undangan TOKEN membatasi satu respons per undangan. | Lulus lokal R4.3 untuk token, validasi identitas, enkripsi, konversi email lama, dan retensi. Identitas SSO mengikuti IdP. [Bukti identitas peserta](BUKTI-IDENTITAS-PESERTA.md). |
| B32 | Izin edit respons/receipt | Receipt/replay terikat tiket/form/versi. Tautan edit privat memakai revisi respons. | Lulus lokal R4.3 untuk formulir dan survei. Notifikasi mengikuti R4.4. |
| B33 | Progress/pesan konfirmasi | Navigasi bagian, fokus error, isian saat error dan receipt server lulus lokal R4.1b. | R3.3, R4.1b |
| B34 | Publik/terbatas dan pencabutan akses | Langsung ke URL/API/aset tetap memeriksa kebijakan; cache tidak mempertahankan bocoran. | PUBLIC/TOKEN lulus lokal R4.3. Canonical, sitemap dan invalidasi saat perubahan efektif lulus lokal R8.1. [Bukti R8](BUKTI-R8.md). |
| B35 | Preview/cetak responden | Layout ponsel/desktop dan versi sama; data rahasia tidak tercetak oleh peserta. | R3.1 dan mode cetak `@media print` R6.2 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| B36 | Progres isian dan lanjutkan | Isian selama tab terbuka dan receipt commit dibedakan pada R4.1b. Progres lintas sesi non-PDP & deteksi konflik versi/token diterapkan pada R7.3. | R4.1b dan R7.3 lulus lokal. Simpan offline dan retry non-PDP dibuktikan di browser, sedangkan skenario konflik versi/token di browser masih terbuka. [Bukti R8](BUKTI-R8.md). |
| U05 | Jadwal/kuota tingkat layanan | Lulus lokal R4.1b: waktu server, race kuota atomik, replay tidak memakai slot baru; tutup/versi lama diperiksa di server. | R4.1a, R4.1b |
| U06 | Tahan koneksi buruk/offline | Konflik versi/deadline/kuota saat sinkronisasi jelas; retry tidak menggandakan respons. | R7.3 lulus lokal. Browser R8.1 membuktikan satu commit setelah koneksi kembali pada isian non-PDP. [Bukti R8](BUKTI-R8.md). |
| E03 | Token dan SSO | Provider/tiket nyata, expiry/revocation dan uji bypass. | Token lulus lokal R4.3. SSO menunggu IdP. |

## Kuis dan penilaian

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| B37 | Buat sebagai kuis | Toggle dan konfigurasi privat terikat revisi dengan RLS pemilik. | R3.4 lulus lokal. |
| B38 | Kunci dan poin | Konfigurasi tipe otomatis/manual lulus fixture dan penyaringan proyeksi. Pelaksanaan penilaian lulus R5.1. | R3.4 dan R5.1 lulus lokal ([Bukti R5](BUKTI-R5.md)). |
| B39 | Feedback/pembahasan | Umpan balik teks dan visibilitas tersimpan privat. Media umpan balik memerlukan binding pada hasil peserta berizin. | R3.4 lulus lokal untuk teks. Integrasi media feedback mengikuti irisan hasil kuis. |
| B40 | Penilaian otomatis | Tipe eligible dan aturan kecocokan eksplisit; fixture bernilai rujukan cocok server. | R5.1 lulus lokal ([Bukti R5](BUKTI-R5.md)). |
| B41 | Penilaian manual dan parsial | Grader ditunjuk per objek, skor dalam batas dan perubahan diaudit. | R5.1 lulus lokal per peserta & per soal ([Bukti R5](BUKTI-R5.md)). |
| B42 | Nilai segera/tertunda | Nilai/jawaban benar tidak terungkap sebelum waktu/status yang dipilih pemilik. | R5.1 lulus lokal ([Bukti R5](BUKTI-R5.md)). |
| B43 | Penilaian per peserta/per soal | Filter dan kelompok jawaban konsisten; respons belum dinilai dibedakan dari nol. | R5.1 lulus lokal untuk penilaian per peserta dan lintas peserta per soal ([Bukti R5](BUKTI-R5.md)). |
| B44 | Statistik kuis | Rata-rata/median/distribusi/butir salah berasal dari skor aktual versi yang tepat. | R6.1 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| U07 | Bank soal dan paket acak | Reuse berizin, tag/kesulitan, assignment soal/opsi immutable per attempt. | R5.2 lulus lokal ([Bukti R5](BUKTI-R5.md)). |
| U08 | Timer/percobaan/kelulusan | Deadline server, refresh tidak mereset, batas percobaan/ambang lulus teruji. | R5.2 lulus lokal ([Bukti R5](BUKTI-R5.md)). |
| U09 | Regrade berversi | Nilai asli tetap terlacak; revisi baru beralasan dan kebijakan pelepasan diperiksa lagi. | R5.1 lulus lokal termasuk regrade massal berversi & `submission.grade_history` ([Bukti R5](BUKTI-R5.md)). |
| U10 | Analisis butir | Definisi indikator, ukuran sampel dan versi soal tercatat; tidak menampilkan statistik menyesatkan pada sampel kosong. | R6.1 lulus lokal ([Bukti R6](BUKTI-R6.md)). |

## Respons, ekspor dan unggulan organisasi

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| B45 | Summary/question/individual | Pengguna hanya melihat data berizin, filter/versi dan waktu pembaruan jelas. | UX2 dan analitik akun/unit R6.1 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| B46 | Tabel dan chart respons | Ringkasan teks/tabel setara, server pagination dan jumlah konsisten. | Grafik, tabel, tren harian, statistik kuis & analisis butir R6.1 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| B47 | Ekspor dan cetak | CSV/Excel/PDF/JSON sesuai scope/filter/waktu snapshot, formula dinetralkan. | R6.2 lulus lokal: CSV, XLSX, JSON, PDF, & Rekap Daftar Hadir berizin + job snapshot ([Bukti R6](BUKTI-R6.md)). |
| B48 | Pengaturan penerimaan dan notifikasi | Stop/start konsisten dengan gate. Aktivitas per formulir melalui SSE khusus pemilik. | R4.1a dan R4.4 lulus lokal. |
| B49 | Tautan dengan isian awal | Isian pilihan bersifat opsional, dapat diperbaiki, divalidasi ulang dan dirujuk lewat ID tautan. | Lulus lokal R4.3. |
| B50 | Default form dan pengaturan presentasi | Preferensi akun diterapkan saat membuat draf baru. Progress, pesan penutup dan pilihan simpan progres diuji pada formulir representatif. | R2.2, R3.1, R4.1b |
| E04 | Tujuan spreadsheet/Sheets | OAuth/scope minimum, cabut/unlink, sinkronisasi/retry dan pemetaan kolom versi diuji. | R7.2 (`BLOCKED_PROVIDER` menunggu OAuth Google Sheets; [Bukti R7](BUKTI-R7.md)). |
| U11 | Analitik unit/organisasi | Agregat lintas akun mencakup cabang aktif yang diawasi. Permintaan langsung ke cabang sejajar atau tingkat di atas penugasan ditolak. Akses detail memakai izin objek. | R6.1 dan Fase 2 lulus lokal. [Bukti Fase 2](BUKTI-AKSES-ANALITIK-ORGANISASI.md). |
| U12 | Template layanan Depok | Kuis, survei, daftar hadir, pendataan, pengaduan dan kegiatan dapat digunakan ulang dengan identitas baru. | Struktur R2.2 dan PDF rekap Daftar Hadir R6.2 lulus lokal ([Bukti R6](BUKTI-R6.md)). |
| U13 | Sertifikat dan QR verifikasi | Ledger kelulusan/penyelesaian, nomor unik, data publik minimal serta pencabutan. | R7.2 lulus lokal ([Bukti R7](BUKTI-R7.md)). |
| U14 | API/webhook dan Teman Belajar | Kontrak/otorisasi consumer, retry, dedup dan pencabutan. | R4.4 dan konektor Teman Belajar R7.2 lulus lokal ([Bukti R7](BUKTI-R7.md)). |
| U15 | Asisten AI Indonesia | Penyusunan/usulan soal/pembahasan, provenance, kontrol biaya dan persetujuan pemilik atas saran. | R7.1 lulus lokal (`BLOCKED_PROVIDER` tanpa provider eksternal; [Bukti R7](BUKTI-R7.md)). |
| U16 | Privasi dan audit terintegrasi | Masking, retensi, akses sensitif/ekspor/signature tercatat; jalur data nyata tidak memakai fixture. | R1, R4, R6, R8, P1–P3 |

## Tata kelola RBAC, kebijakan PDP, dan ekstensi komponen (ADR-0006)

| ID | Fitur | Penerimaan terukur | Fase |
| --- | --- | --- | --- |
| U17 | Pengelolaan Akun RBAC & Hierarki Struktur | Pola organisasi, peran kustom, MFA, dan audit. Akses Organisasi memberi peran Anggota pada entitas atau unit terpilih. Akses Sistem diberikan secara eksplisit oleh administrator berwenang. | IAM 007 lulus lokal. [Bukti Fase 2](BUKTI-AKSES-ANALITIK-ORGANISASI.md). |
| U18 | Deteksi pola PDP & pembatasan per OPD/Unit | 15 pola `PII_GENERAL`/`PII_SPECIFIC`, override *false positive* beralasan+audit, penolakan `403 PDP_SCOPE_FORBIDDEN` tanpa izin unit, dan kewajiban `pdp_declaration` sebelum terbit mandiri. | P1 (P1.1–P1.2) lulus lokal ([Bukti P1](BUKTI-P1.md)). |
| U19 | Panduan PDP, *Privacy Notice*, & Masking Profil IAM | Panduan UU PDP & minimalisasi data di Beranda/editor/dialog pengguna, peringatan inline, checklist pra-publikasi, *Privacy Notice* + persetujuan eksplisit responden diverifikasi server, serta masking default NIP & kontak pada direktori pengguna IAM. | P1 (P1.3) lulus lokal ([Bukti P1](BUKTI-P1.md)). |
| U20 | Enkripsi per-field (Respons & Profil IAM), *Blind Index*, *Masking*, & Retensi | AES-256-GCM (KEK/DEK + AAD) untuk respons formulir dan `employee_id`/NIP + `phone` pada `iam.account_profiles` (kunci terpisah dari MFA), *runtime DLP* teks bebas, *Blind Index* HMAC, masking default, audit *unmask*/ekspor, isolasi log/SSE/webhook/analitik, dan penghapusan otomatis pasca-retensi. | P2 (P2.1–P2.2) lulus lokal ([Bukti P2](BUKTI-P2.md)); KMS/retensi nyata `BLOCKED_POLICY`. |
| U21 | Sembilan blok aditif bergaya Clappia (`teman-dinamis/4`) | `Toggle`, `Counter`, `Tags`, `Slider`, `Address`, `Unique Numbering`, `Code Scanner`, `GPS Location`, dan `Audio` dengan React + CSS native, pemindaian PDP otomatis, dan kompatibilitas v1–v3. | P2 (P2.3) lulus lokal ([Bukti P2](BUKTI-P2.md)). |
| U22 | Enam kelompok (7 blok) integrasi bersyarat R7 | `Rich Text Editor` aman, `REST APIs` anti-SSRF, lookup antar-formulir *read-only* bebas PII, `Sheets`/`Excel`, `Geo-Address`, dan `AI` tanpa akses PII default; 4 blok berisiko tetap di luar cakupan. | P3 (P3.1) lulus lokal ([Bukti P3](BUKTI-P3.md)); provider eksternal `Sheets`/`Geo-Address`/`AI` berstatus `BLOCKED_PROVIDER`. |
| U23 | Isolasi analitik non-PII & offline PDP terukur | Proyeksi `analytics-aggregation-service` bebas plaintext PII, pembersihan data PDP lokal pada mode offline PWA (R7.3), serta uji kepatuhan & rotasi kunci/restore siap UAT PPID. | P3 (P3.2–P3.3) lulus lokal sebagian ([Bukti P3](BUKTI-P3.md)); Playwright WCAG & UAT PPID menunggu R8. |

## Aturan pembuktian dan acuan

Pemilik tiap irisan mengisi hasil aktual pada BUKTI-Rx.y.md dan memperbarui status baris tanpa mengganti target menjadi fitur yang lebih sempit. Uji satu consumer representatif untuk komponen bersama, lalu perluas karena perubahan, risiko atau kegagalan. Paritas UI meliputi interaksi/aksesibilitas dan hasil persisten, bukan hanya screenshot.

Acuan Google: jenis pertanyaan (7322334), editor/media/impor (2839737), kuis (7032287), respons/spreadsheet (2917686), dengan URL resmi pada blueprint. Screenshot pengguna menetapkan arah dashboard/editor. Beberapa fitur tambahan seperti mode Tabel dan analitik berdampingan adalah keputusan Teman Dinamis. Ekstensi dan AI tidak disamakan dengan ekosistem pihak ketiga yang tak terbatas.

# Blueprint Teman Dinamis

**Edisi 3.0 · 15 November 2026 · rancangan produk yang disetujui untuk pengembangan.** Master Word: [Blueprint Teman Dinamis v3.0](Blueprint_Teman_Dinamis_v3_0.docx). Dokumen ini menggantikan keputusan produk edisi 2.1 mengenai peninjauan, publikasi dan pengalaman pengguna. Implementasi aplikasi belum otomatis mengikuti revisi dokumen.

Mulai dari [fase terarah](docs/pengembangan/FASE.md), [matriks fitur](docs/pengembangan/MATRIKS-FITUR-V3.md), [perubahan dan status implementasi](docs/pengembangan/PETA-PERUBAHAN-V3.md), serta [kontrak rancangan v3](contracts/rancangan-v3.md). Aturan teknis lama yang tetap berlaku dipertahankan pada edisi ini. [Master 2.1](Blueprint_Aplikasi_Formulir_Dinamis_Microservices_v2_1.docx) dan [fase lama](docs/pengembangan/arsip/FASE-v2.1.md) adalah riwayat.

## 1. Tujuan dan batas produk

Teman Dinamis menyediakan formulir, survei, kuis dan daftar hadir untuk Pemerintah Kota Depok. Pengalaman pembuatan, pengaturan, penerbitan dan pengelolaan respons mengambil pola Google Forms. Identitas tetap Teman Dinamis dengan Bright Botanical Pastel, Bahasa Indonesia, React dan CSS native.

Dasar kesetaraan adalah inventaris fitur bawaan yang dinyatakan dalam matriks. Setiap tombol navbar, menu, toolbar mengambang dan pengaturan mempunyai perilaku, fase, dependensi serta bukti penerimaan. Integrasi dengan Google Sheets, provider AI, SSO dan katalog ekstensi dicatat tersendiri; keberadaannya tidak dianggap aktif hanya karena tombol tampil. Matriks diperluas bila ditemukan fungsi bawaan acuan yang belum terpetakan, lalu dampak fase/kontraknya ditinjau.

Tiga keputusan produk mengikat:
1. Beranda setelah login menggabungkan analitik, kartu Buat Formulir Baru, galeri template dan koleksi dengan tampilan Kartu/Daftar/Tabel.
2. Setiap akun pembuat mengelola dan menerbitkan formulir miliknya langsung. Tidak ada IN_REVIEW, persetujuan atasan atau izin approve sebagai syarat publikasi dalam alur produk baru.
3. Kuis adalah fitur inti. Katalog wajib berisi 13 kategori antarmuka, termasuk tanda tangan visual untuk daftar hadir. Fitur nominal uang yang sudah ada tetap tersedia sebagai ekstensi.

## 2. Kondisi saat ini dan urutan keputusan

F1.1–F2.2 menjadi fondasi versi, IAM dan draf. R1–R3 menambahkan kepemilikan akun, publikasi mandiri, dashboard/koleksi, 13 kategori, tata letak dan pengaturan kuis privat dengan bukti lokal.

Versi immutable, diff dan outbox dari F2.3 dipakai oleh kebijakan pemilik. R4.1a menambahkan publisher berumur panjang, transport gRPC dengan identitas mTLS, serta gerbang/snapshot/ledger pada Submission Engine. ACK aktual diberikan setelah commit consumer. Penerimaan respons mengikuti R4.1b, aset mengikuti R4.2 dan akses peserta mengikuti R4.3. [Kontrak aktivasi aktual](contracts/form-activation-r41a.md)

R1.1 telah memisahkan kapabilitas pembuat dari hak atas formulir. R1.2 menyediakan publikasi mandiri pemilik dengan snapshot immutable, penguncian revisi, RLS, dan outbox. R1.3 memungkinkan pemilik mengelola Lihat/Edit serta penugasan Penilai secara terpisah dengan validasi IAM dan audit per formulir. [Status implementasi](docs/pengembangan/FASE.md) · [Bukti R1.1](docs/pengembangan/BUKTI-R1.1.md) · [Bukti R1.2](docs/pengembangan/BUKTI-R1.2.md) · [Bukti R1.3](docs/pengembangan/BUKTI-R1.3.md)

Penyempurnaan UI setelah UX1 meliputi navbar sticky, sidebar ringkas, kartu penyunting, tema, pratinjau terpisah, berbagi dan embed per formulir. Tab Respons memakai data nyata per versi dan mendukung CSV serta penilaian kuis. Status dan batas implementasi dicatat pada [bukti UX2](docs/pengembangan/BUKTI-UX2.md) dan [kontrak respons dan penyematan](contracts/form-responses-ux2.md).

Kontrol ruang kerja menggunakan Live Search dan Ctrl+K, Data Tables berizin, grafik dengan detail respons, combo yang dapat dicari, serta Dropzone untuk isian lampiran. Pemilik dapat menghapus permanen formulir tanpa jawaban, termasuk versi yang sudah terbit. [Kontrak kontrol ruang kerja](contracts/workspace-interactions.md)

Untuk formulir publik yang sudah terbit, pemilik dapat menetapkan satu alamat singkat melalui menu Tautan Formulir atau panel Bagikan. Alamat `/s/{nama}` mengikuti status efektif formulir. [Kontrak tautan singkat](contracts/short-form-links.md)

## 3. Arsitektur dan versi teknologi

### Versi teknologi

| Komponen | Versi target | Kontrol |
| --- | --- | --- |
| Podman | 5.7.0 di VPS, 6.2.1 engine lokal | VPS memakai Podman rootless. Periksa versi engine aktual dan socket Unix sebelum menjalankan Compose. |
| Docker Compose | 5.8.1 | Biner khusus proyek dipin di `scripts/compose.version` dan dipakai wrapper Docker serta Podman. |
| Nginx | 1.31.10 | Gateway memakai image resmi Alpine Slim yang dipin dengan digest. Periksa `nginx -v`, `nginx -t`, dan satu `X-Request-ID` per respons API. |
| PostgreSQL | 18.7 | Server dan migrator memakai image turunan `postgres:18.7-alpine3.24` yang dipin dengan `su-exec`, `libxml2` minimal `2.13.9-r3`, dan klaster ICU `en-US`. Periksa `SHOW server_version` dan hasil pemindaian image. [Cutover Alpine](docs/pengembangan/BUKTI-CUTOVER-POSTGRES-ALPINE.md) · [Remediasi libxml2](docs/pengembangan/BUKTI-REMEDIASI-LIBXML2.md) |
| Go | 1.27.5 | Builder Alpine dan metadata biner sesuai target. |
| React | 19.3 | Lockfile saat ini menyelesaikan 19.3.0; jangan memperbarui diam-diam. |
| Node.js | 26.15.0 LTS | Image builder frontend dipin dengan digest. Periksa `node --version` pada image builder. |
| ClamAV | 1.5.5 | Image turunan memakai basis resmi yang dipin dengan digest dan `libxml2` minimal `2.13.9-r3`. Periksa `clamd --version` dan jalur unggah pada stack. [Remediasi libxml2](docs/pengembangan/BUKTI-REMEDIASI-LIBXML2.md) |

Nama proyek Compose untuk Dev dan produksi adalah `teman-dinamis`. Staging yang berbagi host memakai nama proyek, port, dan volume tersendiri. Gunakan biner dari `setup-local.ps1` melalui `compose-podman.ps1` pada Windows dan socket Podman rootless pada VPS. Catat pin target, digest artefak dan versi runtime secara terpisah.

| Layanan pemilik | Tanggung jawab v3 |
| --- | --- |
| iam-rbac-service | Identitas, MFA/sesi, membership, kapabilitas akun dan keputusan akses. |
| form-schema-service | Kepemilikan form, ACL kolaborator, folder/favorit, template, bank soal, draf, tema, aturan, konfigurasi kuis privat, versi dan command aktivasi. |
| submission-engine-service | Gerbang efektif, attempt/timer, respons, ledger idempotensi, kuota, aset privat termasuk tanda tangan, penilaian, penerbitan nilai dan ledger sertifikat. |
| analytics-aggregation-service | Proyeksi analitik akun/form/unit, statistik kuis, filter, pagination dan job ekspor. |
| notification-audit-service | Audit, SSE, notifikasi/webhook dan pengiriman artefak berdasarkan event berizin. |

Lima service Go dan satu web-client dipertahankan. REST untuk web, gRPC untuk integrasi internal yang dibangun pada R4, event/outbox untuk proyeksi dan audit. Setiap layanan menulis skema miliknya; konsumen tidak mengimpor internal layanan lain. Renderer ekspor/sertifikat memakai perintah pemilik data dan tidak mengubah ledger layanan lain.

## 4. Kepemilikan akun dan publikasi mandiri

Akun pembuat adalah akun aktif dengan membership ruang kerja dan kapabilitas membuat form. Kapabilitas ini dipisahkan dari jabatan administratif; akun analis/verifier internal dapat menjadi pemilik formulirnya sendiri. Responden publik atau akun tanpa ruang kerja tidak otomatis menjadi pembuat.

Pemilik diturunkan dari actor_id sesi di server. Entitas/unit tetap membatasi ruang data. Kolaborator menerima izin objek yang eksplisit. Peran administratif bukan bukti kepemilikan dan tidak otomatis memberi akses menulis, menerbitkan, membaca jawaban rinci, kunci kuis atau tanda tangan milik akun lain.

| Subjek | Wewenang bawaan rancangan |
| --- | --- |
| Pemilik form | Membuat, menyunting, berbagi, menerbitkan, menutup/membuka, mengarsipkan serta mengelola respons/nilai miliknya dalam ruang kerja. |
| Kolaborator pembaca | Membaca materi yang secara eksplisit dibagikan; izin respons/ekspor diberikan tersendiri. |
| Kolaborator editor | Menyunting draf yang dibagikan; tidak otomatis menerbitkan, mengubah pemilik atau melihat kunci/jawaban rinci. |
| Penguji yang ditunjuk | Menilai respons pada kuis yang ditugaskan; tidak menerbitkan form atau mengambil alih kepemilikan. |
| Admin sistem/entitas/unit | Mengelola sistem, membership dan analitik sesuai lingkup; tetap memerlukan kepemilikan/ACL untuk tindakan konten. |
| Analis | Melihat agregat yang diizinkan; detail, ekspor dan aset privat memerlukan izin terpisah. |

Tujuh kode ROLE yang sudah ada dipertahankan untuk kompatibilitas, lalu dipisahkan dari relasi owner/editor/grader. Kontrak baru merancang form:create, form:publish:own, form:edit:shared, form:responses:read dan quiz:grade:assigned sebagai kapabilitas tindakan; nama final disahkan pada R1.1. form:publish:approve lama tidak dipetakan menjadi hak menerbitkan semua akun.

Siklus bisnis: DRAFT → PUBLISHED → CLOSED → ARCHIVED. CLOSED dapat dibuka kembali oleh pemilik. Arsip mempertahankan riwayat; hard delete mengikuti retensi dan kewenangan terpisah. Tindakan moderasi insiden oleh administrator, bila diperlukan, memakai kewenangan containment tersendiri dengan alasan/audit; tidak mengubah isi atau menerbitkan atas nama pemilik.

Publikasi mandiri tetap membuat versi immutable, memeriksa revisi, lalu menunggu ACK teknis mesin penerimaan. ACK tidak memerlukan tindakan pejabat. Pisahkan desired_status, effective_status dan delivery_state; timeout menampilkan status tertunda yang jujur.

## 5. Beranda dan pengalaman penyusun

### Beranda setelah login

Navigasi memuat merek, pencarian, konteks ruang kerja dan menu akun. Area utama menempatkan ringkasan analitik berdampingan dengan Buat Formulir Baru dan Pilih Template. Galeri menyediakan formulir kosong, survei layanan, pendaftaran, presensi bertanda tangan, evaluasi, kuis, pendataan dan pengaduan.

Koleksi mendukung Kartu, Daftar dan Tabel dengan filter milik saya/dibagikan, jenis form, status, unit, favorit, folder dan waktu perubahan. Pencarian, pengurutan dan pagination berjalan di server dengan urutan stabil. Preferensi tampilan disimpan per akun. Kartu memuat judul, tipe, status, waktu ubah dan tindakan yang diizinkan; thumbnail tidak membocorkan jawaban atau kunci.

Jumlah form dapat berasal dari Form Schema pada R2. Statistik respons/kuis menunggu sumber Submission/Analytics. Nilai 0 hanya digunakan jika sumber otoritatif menyatakan nol; dependensi belum aktif tampil sebagai belum tersedia. Grafik selalu mempunyai ringkasan teks/tabel dan waktu pembaruan.

R2.1 menyediakan ringkasan formulir berizin dan koleksi Kartu/Daftar/Tabel dengan preferensi akun. R2.2 menyediakan galeri template bawaan/pribadi/unit, folder, favorit, dan menu tindakan. R3.2 menambahkan tipe tanda tangan ke draf baru dari template Daftar Hadir bawaan. Konfigurasi kuis mengikuti R3.4. [Kontrak koleksi](contracts/form-collection-r21.md) · [Bukti R2.1](docs/pengembangan/BUKTI-R2.1.md) · [Bukti R2.2](docs/pengembangan/BUKTI-R2.2.md)

### Penyusun seperti pola Google Forms

Navbar memuat nama/favorit/lokasi form, status autosave, tema, pratinjau, undo/redo, kolaborator, Terbitkan dan menu lanjutan. Tab utama: Pertanyaan, Respons dan Pengaturan. Tab Respons tidak menampilkan data contoh ketika mesin respons belum ada.

R3.1 menyediakan kartu edit langsung, navigasi akun, tema bertoken, autosave berantrean, undo/redo, serta riwayat dan pemulihan ke revisi draf baru. Tab Respons menunjukkan kesiapan integrasi penerimaan. [Kontrak penyusun](contracts/form-editor-r31.md) · [Bukti R3.1](docs/pengembangan/BUKTI-R3.1.md)

Pertanyaan berupa kartu yang dapat disunting langsung. Toolbar mengambang menyediakan tambah/impor pertanyaan, judul/deskripsi, gambar, video dan bagian. Gambar pada pertanyaan/opsi, duplikasi item/bagian, drag dan keyboard, wajib isi, deskripsi, validasi, acak opsi serta percabangan mempunyai kontrak tersendiri. Bagian, judul dan media adalah blok tata letak, bukan kategori jawaban tambahan.

R3.3 menambahkan tata letak dan percabangan berversi, aturan perbandingan numerik, dan blok perhitungan dengan operator tetap. Impor berizin memakai revisi sumber. Pratinjau memakai jalur pilihan dan urutan acak yang stabil selama sesi. Media gambar/video statis memakai URL Wikimedia yang divalidasi. [Kontrak layout dan profil v3](contracts/form-layout-r33.md)

R4.2 menambah unggah PNG/JPEG untuk blok, pertanyaan, opsi dan header. Gambar dari versi efektif dapat tampil pada formulir publik sesuai jadwal dan kuota. Draf serta template memerlukan sesi berizin. [Kontrak aset R4.2](contracts/form-assets-r42.md)

Autosave menggunakan antrean perubahan dan CAS, dengan status menyimpan/tersimpan/gagal/konflik. Undo/redo tidak memaksa overwrite revisi server. Konflik mempertahankan edit lokal. Pemulihan versi menciptakan revisi draf baru. Pada ponsel toolbar menjadi dock/menu yang dapat dicapai keyboard tanpa menutupi tombol kirim atau fokus.

Tema mengatur header, warna dan tipografi melalui token yang dibatasi. Tidak menerima JavaScript/HTML bebas dari pengguna. Identitas aplikasi mengikuti panduan merek Teman Dinamis.

## 6. Katalog wajib 13 kategori isian

Jumlah 13 adalah kategori pemilih antarmuka; jumlah ID kanonis dapat berbeda karena tanggal/waktu memakai varian kompatibel. Registry runtime tidak diganti hanya lewat dokumentasi.

| No | Kategori UI | Pemetaan rancangan | Aturan utama |
| --- | --- | --- | --- |
| 1 | Teks pendek | text_short | Panjang, format, pola disetujui; NIK/NIP tetap string. |
| 2 | Paragraf | text_long | Karakter/kata dan tampilan teks aman. |
| 3 | Pilihan tunggal | radio_group | ID opsi stabil, lainnya, gambar opsi dan acak. |
| 4 | Kotak centang | checkbox_group | Pilihan jamak, min/max, lainnya dan ID unik. |
| 5 | Dropdown | select_combo | Tunggal sebagai default; pencarian/grup dan mode jamak enterprise dipertahankan. |
| 6 | Unggah berkas | file_attachment | Referensi privat, batas jenis/ukuran/jumlah, karantina dan pemindaian. |
| 7 | Skala linear | linear_scale baru | Awal 0/1, akhir 2–10, label kutub; terpisah dari rating. |
| 8 | Rating | rating_scale | Ikon bintang/hati/jempol, rentang 3–10; perilaku numeric/5/10 lama tetap terbaca. |
| 9 | Kisi pilihan tunggal | matrix_grid | Satu kolom per baris, baris wajib dan batas satu per kolom bila dipilih. |
| 10 | Kisi kotak centang | matrix_checkbox baru | Array ID kolom unik per baris, min/max dan baris wajib. |
| 11 | Tanggal | datetime_picker mode date | Rentang/kalender; varian datetime lama tidak diubah. |
| 12 | Waktu atau durasi | datetime_picker mode time/duration | Waktu memakai HH:mm. Durasi memakai detik bulat dengan batas inklusif. |
| 13 | Tanda tangan visual | signature baru | Gambar via mouse/stylus/sentuhan; reset, wajib/opsional dan referensi aset privat. |

number_currency tetap sebagai ekstensi di luar 13 kategori minimum. R3.2 memperluas registry dan fixture dengan penyimpanan JSON yang sudah ada. ID field/opsi/baris/kolom stabil selama makna jawabannya dipertahankan. Perubahan tipe atau peralihan ke/dari durasi menggunakan ID field baru. Snapshot tetap membawa skema dan profil dari saat versi dibuat.

Compiler tetap Draft 2020-12 ditambah profil domain berversi. Perilaku baru memakai versi skema 2 dengan profil teman-dinamis/2, sementara skema lama tetap memakai teman-dinamis/1. Fixture valid/batas/invalid mencakup kategori dan varian. Penyusun serta pratinjau memakai registry bersama. R4.1a memeriksa dukungan profil saat pemasangan versi dan R4.1b menerapkannya saat menerima jawaban. [Kontrak kategori dan profil](contracts/schema/r32.md)

### Tanda tangan dan daftar hadir

signature menerima gambar visual, bukan klaim TTE tersertifikasi. Penyusun mengatur label, petunjuk, kewajiban dan metode yang diizinkan. Capture mendukung layar ponsel, clear/ulang dan pratinjau; unggah PNG milik responden menyediakan alternatif yang dapat dioperasikan keyboard. Perubahan ukuran layar tidak menghapus gambar tanpa pemberitahuan.

Nilai respons merujuk `asset_id` privat. Server mengikat aset pada tiket unggah, entitas, unit, formulir, versi, isian dan respons. PNG dibatasi 1 MiB dan 2.048 × 2.048 piksel, dipindai, diperiksa isinya dan dikode ulang sebelum disimpan. Format aset menyimpan piksel tanda tangan. [Bukti R4.2](docs/pengembangan/BUKTI-R4.2.md)

Template Daftar Hadir menggabungkan nama, unit/instansi, kegiatan, tanggal kegiatan dan tanda tangan. received_at dari server dipisahkan dari tanggal yang diisi peserta. Aturan satu kehadiran harus menyebut identitas acuannya; form anonim tidak mengklaim membuktikan identitas orang hanya dari gambar. QR merujuk URL/tiket berizin, tidak memuat tanda tangan atau jawaban.

Pemilik dapat memperoleh rekap dan PDF bertanda tangan pada R6.2; ekspor/download memeriksa izin lagi, diaudit dan kedaluwarsa. Signature tidak menjadi thumbnail publik, prompt AI atau data agregat administrator.

## 7. Kuis sebagai fitur inti

Pemilik dapat memilih mode Formulir, Survei atau Kuis. R3.4 menyediakan pengaturan kunci, poin, rubrik, umpan balik, visibilitas dan waktu pelepasan nilai di penyusun. Konfigurasi disimpan privat pada revisi yang sama dengan snapshot draf. Pelaksanaan penilaian otomatis/manual mengikuti R5 dan ringkasan distribusi nilai mengikuti R6. [Kontrak konfigurasi kuis](contracts/form-quiz-r34.md)

Konfigurasi penilaian disimpan privat dan berversi, terpisah dari proyeksi responden. Preview sebagai peserta tidak membocorkan kunci. Jawaban dan nilai mengacu pada versi soal/rubrik saat attempt dimulai; edit berikutnya tidak menghitung ulang nilai lama diam-diam. Penilaian ulang menghasilkan revisi nilai dengan alasan, pelaku dan audit.

Pemilik atau grader yang ditunjuk melakukan penilaian. PENDING_MANUAL bukan nilai nol. Pelepasan nilai hanya mengungkap informasi yang dipilih pemilik dan milik peserta itu. Pemeriksaan jawaban kuis tidak menjadi persetujuan penerbitan formulir.

Bank soal, tag/topik/kesulitan, paket acak, durasi, batas percobaan dan ambang kelulusan menjadi unggulan tahap R5.2. Server membekukan paket, urutan soal/opsi, waktu mulai dan tenggat per attempt. Refresh perangkat tidak mereset timer atau menghasilkan paket baru. Batas waktu diputuskan server; pergantian tab tidak dianggap bukti pasti kecurangan.

## 8. Fitur unggulan terintegrasi

| Unggulan | Hasil yang dituju | Fase |
| --- | --- | --- |
| Bank soal/paket ujian | Reuse soal berizin, paket reproducible, bobot dan percobaan terkontrol. | R5.2 |
| Analitik layanan/pembelajaran | Tren per periode/unit, penyelesaian dan analisis butir; data/filter dapat direkonsiliasi. | R6.1 |
| Asisten AI Indonesia | Usulan form/kuis, perbaikan pertanyaan/pembahasan; pemilik memeriksa sebelum menerapkan. | R7.1 |
| Logika/perhitungan lanjutan | Percabangan bagian, validasi antarfield, kalkulasi deterministik di server. | R3.3, R7.2 |
| Pengisian tahan gangguan | Progres dan retry aman; dukungan offline terukur dengan sinkronisasi yang jelas. | R4.1, R7.3 |
| Template layanan Depok | Galeri pribadi dan unit untuk survei, kegiatan, pendataan, pengaduan, evaluasi, daftar hadir dan kuis. | R2.2, R6.2 |
| Sertifikat/bukti pengisian | Ledger penerbitan, PDF/nomor unik, QR dengan proyeksi verifikasi minimal. | R7.2 |
| Integrasi/portabilitas | CSV/Excel/PDF, API/webhook; konektor Sheets/Teman Belajar sesuai kontrak. | R6.2, R7.2 |

Fitur unggulan adalah keputusan cakupan yang dikembangkan bertahap, bukan pernyataan bahwa semuanya sudah tersedia. Provider AI, IdP dan konektor belum dipilih/diaktifkan. Tanpa dependensi, UI menyatakan belum tersedia dan tidak memberi hasil simulasi. AI tidak mengakses respons/tanda tangan secara default dan tidak menjadi penilai final otomatis.

## 9. Data, pengiriman dan integritas

Model konseptual menambah AccountFormOwner, FormCollaborator, Template, Folder/Favorite, ContentBlock/Section, QuizSettings, AnswerKey, QuestionBankItem, Attempt, AttemptAssignment, GradeRevision, SignatureAsset dan CertificateIssue di samping draf/versi/command/respons yang sudah ada. Nama tabel final mengikuti kontrak layanan pada fase pemilik; ini bukan instruksi membuat semuanya sekaligus.

Form Schema memisahkan public_projection dari grading_config/private metadata. Submission mengambil konfigurasi penilaian hanya melalui kanal internal terautentikasi dan menyimpannya dalam ruang layanan yang tidak dikirim ke browser peserta. Analytics menerima event/proyeksi sesuai izin, tanpa kunci dan gambar tanda tangan.

Intake publik dan aset privat telah diuji lokal pada R4.1b dan R4.2. R4.3 menambah undangan token satu respons, email tanpa verifikasi, edit respons formulir/survei, isian pilihan awal dan QR tautan. SSO memerlukan penyedia identitas. [Kontrak intake](contracts/submission-intake-r41b.md) · [Kontrak aset](contracts/form-assets-r42.md) · [Kontrak akses peserta](contracts/participant-access-r43.md)

R4.4 mengirim event respons lewat mTLS dari outbox Submission ke ledger Notification Audit. Pemilik dapat memantau aktivitas melalui SSE dan memilih tujuan webhook yang didaftarkan operator. Retry membawa ID event yang sama agar penerima dapat menerapkan satu efek per ID. [Kontrak R4.4](contracts/response-events-r44.md)

Penerimaan menyimpan ledger idempotensi, kuota, respons, tanda terima dan outbox dalam satu transaksi. Retry identik memakai kunci dan hasil sama; kunci sama dengan payload berbeda memberi 409. Periksa replay sah sebelum menolak karena kemudian ditutup. Versi lama, command terlambat, kuota habis dan file belum bersih tidak boleh menghasilkan respons baru.

Outbox bernomor urut tetap digunakan untuk aktif/tutup/buka/arsip. ACK diberikan sesudah commit consumer. Balasan lama tidak membuka kembali formulir yang sudah ditutup. Izin menerbitkan memerlukan kepemilikan formulir dan penugasan IAM internal aktif pada lingkupnya. Upload/tanda tangan mengikat scope dan tiket sementara. Aset yatim mengikuti retensi.

Partisi, ledger lintas periode, penghapusan, backup dan restore direncanakan sebelum data nyata. Pemilik menetapkan tujuan pengumpulan, klasifikasi, retensi, identitas peserta dan batas retry. Tidak menghapus/menolkan data sebagai bagian transisi blueprint.

## 10. Keamanan, aksesibilitas dan SEO

Semua operasi privat memeriksa sesi, aksi, tenant/unit dan objek di server, termasuk daftar, total, template, ekspor, kunci dan aset. RLS baru menggabungkan owner/ACL; manage_all berdasarkan jabatan tidak boleh menjadi bypass penulisan konten. Uji dua akun dalam unit yang sama, dua unit dan dua tenant; pencabutan kolaborator berlaku pada akses berikutnya.

Pertahankan MFA, cookie Secure/HttpOnly/SameSite, CSRF dan rate limit. Jangan mencetak kredensial/kunci MFA atau menaruh jawaban di log. Audit publikasi mandiri, perubahan ACL, penilaian ulang, unduhan sensitif dan tindakan sistem; jelaskan pelaku dan scope. Ekspor menetralkan formula CSV serta memeriksa izin saat unduh, bukan hanya saat job dibuat.

WCAG 2.2 AA menjadi sasaran alur inti: keyboard, fokus, reader representatif, kontras, reflow 320 CSS px, zoom dan alternatif signature. Status sukses dan error dibedakan secara semantik. Media mempunyai teks alternatif; dialog dan toolbar tidak menjebak fokus. UI Bahasa Indonesia; pengenal teknis Bahasa Inggris.

Akses publik, token, SSO dan hak indeks adalah pengaturan berbeda. Draf/preview/dasbor/kunci/nilai privat/signature tetap noindex dan no-store. Form publik melalui tautan default noindex. Hanya opt-in pemilik yang boleh menghasilkan halaman publik terindeks, HTML awal, canonical bersih, metadata aman dan sitemap. Tarik indeks/akses bersama invalidasi cache. Nilai, token, signature dan jawaban tidak masuk metadata berbagi.

## 11. Kinerja dan operasi

| Sasaran awal | Profil pembuktian |
| --- | --- |
| Render <50 ms | Catat operasi, ukuran skema/opsi/matriks, perangkat, versi browser dan sampel; uji R3 dan ulang bila komponen bersama berubah. |
| API p99 <35 ms; ≥10.000 submit/detik | Target kapasitas yang belum otomatis lulus; tetapkan payload, konkurensi, DB/CPU/RAM dan durasi sebelum uji R8. |
| Uptime ≥99,95% per bulan | Telemetri jalur sah, probe dan anggaran galat; dibuktikan dari operasi aktual. |
| RPO ≤15 menit; RTO ≤4 jam | Restore terisolasi DB, aset privat, ledger, nilai dan event; catat hasil aktual. |
| Web p75 LCP ≤2,5 dtk, INP ≤200 ms, CLS ≤0,1 | Lab representatif dan kemudian pengukuran lapangan tanpa data jawaban. |

Server-side pagination, agregat berizin dan cache ber-scope wajib; jangan mengambil seluruh koleksi untuk pagination browser. Angka render sebelumnya hanya bukti profil lokal lama. SLO serta UAT bukan hasil yang dapat diasumsikan dari build/unit test.

## 12. Aturan implementasi manusia dan AI

Ikuti AGENTS.md dan urutan Explore → Analyze → Plan → Execute → Verify → Refine. Mulai dari fase terkecil yang prasyaratnya terpenuhi. Pisahkan tampilan, domain, izin dan akses data; gunakan komponen/registry kanonis dan tipe eksplisit di batas API. Komentari alasan/invariant pada owner check, revisi, versioning kuis, perhitungan server, signature dan migrasi.

Perubahan skema aditif dan diuji dengan data lama; satu layanan satu pemilik tulis. Jangan mengganti pin, arsitektur atau pustaka UI tanpa keputusan yang sesuai. Tidak ada seeding demo ke jalur produksi, tombol yang mengaku aktif padahal tidak terintegrasi, atau bypass persetujuan lama melalui pelemahan otorisasi.

Gunakan minimum test set yang membuktikan requirement. Perluas untuk izin, SQL, upload, kunci jawaban dan kegagalan. Setelah lulus, ulang hanya area yang berubah atau masih berisiko. Semua bukti membedakan source/build, uji lokal, CI, UAT dan produksi. Perubahan dokumen ini tidak memberi izin deployment produksi, pengiriman pesan eksternal atau penghapusan data.

## 13. Rujukan dan keluaran paket

Rancangan merujuk tangkapan layar pengguna dan dokumentasi resmi Google untuk inventaris, bukan menyalin aset mereknya. Spesifikasi Teman Dinamis mencakup tambahan enterprise di atas kebutuhan pengguna.
- [Jenis pertanyaan](https://support.google.com/docs/answer/7322334?hl=en).
- [Editor, impor, media dan bagian](https://support.google.com/docs/answer/2839737?hl=en).
- [Kuis dan penilaian](https://support.google.com/docs/answer/7032287?hl=en).
- [Respons dan tujuan spreadsheet](https://support.google.com/docs/answer/2917686?hl=en).

Paket aktif: BLUEPRINT.md, master Word v3.0, FASE.md, MATRIKS-FITUR-V3.md, PETA-PERUBAHAN-V3.md, kontrak rancangan v3, ADR keputusan dan aturan AI. Perubahan berikutnya menyelaraskan seluruh rujukan aktif, sementara bukti/edisi lama tetap dapat ditelusuri.

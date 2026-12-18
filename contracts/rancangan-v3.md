# Kontrak rancangan v3

**Target, belum kontrak runtime.** Dokumen HTTP/IDL lain mencatat implementasi lama. R1–R7 menerjemahkan rancangan ini menjadi kontrak yang diuji dengan produsen/konsumen. Jangan menamai ulang endpoint atau mengubah role/registry hanya untuk menyamakan dokumen.

## Identitas dan otorisasi

Owner account berasal dari sesi; backfill memakai created_by yang terbukti, bukan admin entitas. Pisahkan creator provenance dari ownership jika perpindahan kepemilikan kelak ditambahkan. Tenant/unit tidak menjadi pengganti owner. ACL objek memuat subject, capability, scope dan revocation. Akun pembuat aktif dapat publish miliknya tanpa approve; editor/grader memerlukan penugasan terpisah.

R1.1 menetapkan nama final tindakan dan migrasi policy. R1.2 memperkenalkan jalur owner publish yang menjaga ID form/draf/versi serta CAS. Endpoint lama review/approve tidak menjadi bypass; kebijakan pensiun/kompatibilitasnya didokumentasikan. GET versi lama tetap berizin dan immutable.

Pending command lama direkonsiliasi terhadap aktor/owner dan revisi asli. Command dari nonpemilik tidak dilepas otomatis hanya karena perubahan policy. Pertahankan audit, tandai kebutuhan konfirmasi dan buat urutan baru setelah tindakan pemilik yang sah. Tidak menulis ulang envelope lama agar tampak berasal dari pemilik.

## Skema dan proyeksi

Pisahkan schema_version, domain_validation_profile, publication_policy_version dan protokol aktivasi. Versi baru dinegosiasikan, bukan dipaksakan pada consumer lama. Draft 2020-12 tetap dialect kompilasi; profil v1 dan payload lama tetap terbaca.

13 kategori UI mengikuti tabel blueprint. R3.2 menyediakan linear_scale, matrix_checkbox dan signature. Tanggal, waktu dan durasi memakai datetime_picker dengan varian eksplisit. Mode waktu tetap memakai HH:mm; durasi memakai bilangan bulat detik. Rating diperluas secara berversi. number_currency tersedia sebagai ekstensi enterprise. [Kontrak aktual dan fixture R3.2](schema/r32.md)

Jawaban kisi tunggal tetap objek row_id → column_id. Kisi checkbox menjadi row_id → array column_id unik. Signature menjadi objek {asset_id}; metadata berkas/capture/waktu disimpan pada layanan aset yang berwenang. Aturan field/opsi/baris/kolom berlaku pada versi saat ditampilkan. Mengganti tipe/makna menggunakan ID baru; duplikasi/import memetakan seluruh referensi.

ContentBlock dan Section mempunyai ID serta urutan; judul/deskripsi/media tidak menghasilkan jawaban. Branching, kalkulasi dan kondisi membentuk graf yang divalidasi server. Bagian tidak aktif tidak memaksa field wajib. Ekspresi tidak mengeksekusi kode bebas.

public_projection tidak berisi kunci, rubric privat, PIC internal, ACL, source API key atau aset jawaban. grading_config disimpan berversi dan hanya dikirim melalui operasi internal/privat khusus yang memeriksa izin kunci. Hak editor form tidak otomatis menjadi hak bank soal/kunci/penilaian.

R3.4 menerapkan konfigurasi privat pemilik pada `quiz_revisions` dengan CAS revisi draf. Tipe otomatis, rubrik manual, umpan balik, visibilitas dan kebijakan pelepasan dijelaskan pada [kontrak aktual kuis](form-quiz-r34.md). Integrasi penilaian attempt mengikuti R5.

## Aktivasi dan pengiriman

Pertahankan command ID, urutan monoton, lingkup, versi/hash dan correlation. ACK teknis sesudah commit adalah otoritas status efektif. Tidak menghidupkan kembali approval manusia. Transport gRPC aktual pada R4.1a menggantikan ketergantungan pembuktian pada HTTP harness sintetis; server normal tidak menghasilkan ACK.

Ledger penerimaan, kuota, respons/attempt, receipt dan outbox satu transaksi. Satu kunci/payload identik memberi hasil sama; payload berbeda pada kunci sama memberi konflik. Replay sah diperiksa sebelum kebijakan tutup yang datang kemudian. Tenggat/kondisi saat kirim pertama tetap diperiksa untuk respons baru.

## Kuis dan penilaian

Attempt membekukan form_version, question_set/option_order, grading_version dan deadline server. Pilihan acak tidak dihitung ulang saat refresh. Mode Form/Survey/Quiz dan kebijakan nilai termasuk snapshot.

Kunci otomatis berlaku hanya pada tipe yang semantiknya ditetapkan. Auto-grade teks menyebut aturan normalisasi/case/alternatif; checkbox/kisi menyebut kebijakan penuh/parsial. Jawaban esai/file/signature tidak dianggap telah dinilai otomatis. Manual grading menyimpan grade_revision, scorer, reason, points dan release_state. Nilai tertunda bukan nol. Regrade tidak menghapus nilai terdahulu.

## Aset, tanda tangan dan daftar hadir

Unggah menggunakan tiket scope form/version/field/responden atau nonce pra-submit yang terbatas. Server memeriksa actual MIME, decode/dimensi/ukuran, scan dan status bersih sebelum binding. Pemilik aset dan jawaban tidak ditentukan melalui URL/file ID yang dipercaya dari klien.

Signature draw/unggah diproses menjadi PNG privat. Tolak gambar kosong/tak sesuai, sumber asing dan data URL dalam jawaban. Timestamp penerimaan berasal dari server; tanggal kegiatan adalah field bisnis terpisah. Download/ekspor PDF membutuhkan hak aset dan jawaban saat digunakan. Gambar tanda tangan tidak dipakai untuk analitik agregat, preview koleksi atau AI.

## Dashboard, ekspor dan integrasi

Endpoint koleksi dan total menerapkan permission filter sebelum penghitungan/pagination. Chart, tabel dan ekspor membawa filter/versi/waktu batas data yang sama. Admin aggregate endpoint terpisah dari endpoint owner/detail. Sumber belum tersedia memberi capability/unavailable, tidak mengembalikan nol simulasi.

Ekspor dibuat oleh layanan pemilik job dengan snapshot konsisten dan tiket unduh kedaluwarsa. Integrasi bersifat opt-in dengan scope minimum dan revocation. AI hanya menerima konteks yang diizinkan, memberikan usulan, dan tidak menerbitkan atau menilai final atas nama pemilik.

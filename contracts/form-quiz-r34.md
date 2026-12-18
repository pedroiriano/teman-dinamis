# Konfigurasi kuis privat R3.4

Pemilik akun mengatur mode, kunci, poin, rubrik dan kebijakan nilai. IAM memvalidasi sesi serta ruang kerja pada setiap permintaan. Operasi konfigurasi memeriksa `created_by` di server. Kolaborator Lihat/Edit, admin nonpemilik, dan Penilai yang ditunjuk mempunyai jalur izin sesuai tindakan masing-masing. Konfigurasi kuis pada fase ini hanya dapat dibaca dan diubah pemilik.

## Endpoint dan versi

Gunakan awalan `/api/forms/entities/{entity}/drafts/{draft}` dan query `?unit={unit}`.

| Operasi | Kontrak |
| --- | --- |
| GET `/quiz` | Mode efektif, revisi draf, `config`, serta `validation_error` bila pertanyaan terkini memerlukan penyesuaian kunci. |
| PUT `/quiz` | `{revision,mode,config}`. Mode `FORM/SURVEY/QUIZ`. Pemeriksaan revisi memakai kunci baris draf. Konten, mode, snapshot revisi dan konfigurasi privat ditulis dalam satu transaksi. Revisi usang menghasilkan 409 dan UI mempertahankan edit lokal. |
| GET `/versions/{version}/quiz` | Mode dan konfigurasi yang berlaku pada `source_revision` dari versi terbit itu. Menggunakan pemeriksaan pemilik dan ruang kerja yang sama. |

Default untuk draf lama adalah Formulir, atau Survei bila kategori lamanya Survei. Kategori template QUIZ lama tetap menjadi struktur awal hingga pemilik mengaktifkan mode kuis. Pemanggil lama yang menghilangkan `metadata.mode` mempertahankan mode tersimpan. Mutasi mode pada endpoint konten ditolak, sehingga pengaturan melalui endpoint kuis mengikuti pemeriksaan pemilik.

Migrasi 012 menambah `form_schema.quiz_revisions` dengan kunci gabungan `draft_id,revision`, referensi ke snapshot draf, aktor dan waktu simpan. Tabel memakai RLS khusus pemilik pada ruang kerja aktif dan hanya memberi SELECT/INSERT kepada role runtime. Pembacaan konfigurasi memilih entri terakhir dengan revisi paling besar yang masih berada pada atau sebelum revisi sumber. Runtime tidak dapat mengubah baris historis.

## Bentuk konfigurasi

`config.schema_version` bernilai 1 dan terpisah dari versi skema isian. `questions` memuat paling banyak satu aturan per ID field. Pertanyaan tanpa aturan dinyatakan tanpa poin. Aturan mencantumkan strategi, poin 1–1.000, kunci atau rubrik, dan umpan balik. Draf boleh menyimpan konfigurasi kosong.

| Strategi/tipe | Aturan |
| --- | --- |
| AUTO pilihan tunggal | `answer` berupa satu UUID opsi. Opsi bebas “lainnya” tidak menjadi kunci otomatis. |
| AUTO kotak centang atau dropdown jamak | `answer` berupa array UUID opsi unik yang terisi. Konsumen penilaian menerapkan kecocokan seluruh himpunan untuk poin penuh. |
| AUTO teks pendek | `text_answers` berisi 1–10 alternatif hingga 1.000 karakter. Spasi tepi dihapus. `text_match:EXACT` membandingkan teks persis, `FOLD` memakai Unicode simple case folding. Alternatif yang sama menurut kebijakan ditolak. |
| AUTO nominal, rating, skala linear, durasi | `answer` berupa angka yang lolos aturan pertanyaan, termasuk nol bila diizinkan. Konsumen mempertahankan token desimal pada penghitungan nominal. |
| MANUAL seluruh tipe | Kunci otomatis dihilangkan. Rubrik opsional berisi maksimal 12 kriteria. Kriteria mempunyai label unik, deskripsi opsional dan poin positif dengan jumlah sama dengan poin pertanyaan. |

Tipe esai, tanggal/waktu kalender, kisi, lampiran dan tanda tangan menggunakan strategi manual pada irisan ini. Validator kunci memakai compiler JSON Schema dan aturan domain tipe isian. Referensi yang hilang, opsi di luar pertanyaan, jumlah pilihan salah, skor invalid dan rubrik tidak seimbang ditolak. [Fixture konfigurasi](../services/form-schema-service/internal/schema/testdata/quiz-r34.json)

Umpan balik berupa teks biasa hingga 2.000 karakter per jenis. Semua strategi mendukung `general`, strategi otomatis juga mendukung `correct` dan `incorrect`. Browser merendernya sebagai nilai kontrol teks. Eksekusi markup tidak menjadi bagian kontrak.

## Visibilitas dan pelepasan nilai

`release_policy` menggunakan `MANUAL` atau `WHEN_GRADED`. Default MANUAL memberi pemilik kendali pelepasan. WHEN_GRADED menunggu semua penilaian otomatis dan manual selesai pada attempt yang bersangkutan. Konfigurasi visibilitas menyatakan `total_score`, `item_points`, `incorrect_items`, `correct_answers` dan `feedback`. Default hanya nilai total aktif.

R3.4 menyimpan dan memversikan kebijakan tersebut. Penerapan penilaian, status PENDING_MANUAL dan pengiriman nilai/umpan balik kepada peserta mengikuti R5.1 setelah attempt R4 tersedia. Penugasan Penilai R1.3 sendiri tetap hanya relasi otorisasi. [Kontrak akses](form-access-r13.md)

## Perubahan konten dan pelestarian data

Perubahan konten oleh Edit tidak membaca kunci privat. Label dan urutan mempertahankan rujukan berbasis ID. Perubahan skema dapat membuat kunci perlu diperbaiki, lalu pemilik menerima `validation_error` pada panelnya. Publikasi kuis memvalidasi konfigurasi terhadap skema terkini. Respons validasi konten editor mengikuti struktur publik, sehingga penyuntingan tidak menjadi sarana menebak kunci.

Pemilik dapat mematikan kuis sambil mempertahankan konfigurasi tersimpan. Restore oleh pemilik memulihkan mode serta konfigurasi pada revisi sumber dan membuat revisi baru. Restore oleh Edit memulihkan konten dengan mode serta konfigurasi aktif yang tetap dikelola pemilik. Duplikasi membuat salinan konten dalam mode Formulir dengan konfigurasi privat kosong. Template dan impor pertanyaan membawa struktur yang sudah diizinkan pada R3.3. Pemilik mengatur kunci baru pada salinan.

Proyeksi peserta memuat konten, tata letak, skema isian, dan mode. Kunci, poin penilaian, rubrik, umpan balik privat dan kebijakan pelepasan berada pada endpoint privat. Skor opsi warisan serta sumber opsi internal disaring dari proyeksi peserta. Versi lama tetap dapat dibaca dengan isi dan konfigurasi yang berlaku ketika diterbitkan.

R4.1a mengambil konfigurasi versi melalui RPC material dengan mTLS dan menyimpannya privat pada Submission. Eksekusi penilaian dan pengiriman nilai kepada peserta mengikuti R5. [Kontrak aktivasi aktual](form-activation-r41a.md)

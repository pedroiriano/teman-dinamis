# Tata letak, impor dan aturan R3.3

Form Schema menyimpan struktur opsional pada `metadata.layout` dalam revisi draf dan snapshot versi. Draf tanpa struktur memakai urutan `fields` dengan profil [v1/v2](schema/r32.md). Penyusun memakai CAS dan pemulihan revisi yang sama. Klien yang menghilangkan `metadata.layout` mempertahankan struktur yang tersimpan selama field yang dikirim masih cocok dengan struktur dan referensinya.

## Bentuk dan batas

| Properti | Kontrak |
| --- | --- |
| `sections` | 1–20 bagian dalam urutan traversal. Tiap bagian memuat `id`, `title` dan array `items`. Setiap pertanyaan wajib muncul tepat sekali. Draf tetap dibatasi 100 pertanyaan dan maksimal 200 item tata letak. |
| `items` | `{id,kind:"field"}` menunjuk field yang sudah ada. Blok `text`, `image`, `video` dan `calculation` mempunyai UUID sendiri, judul, serta deskripsi opsional. Blok tidak mempunyai jawaban. |
| `images` | Peta dari ID pertanyaan/opsi ke `{url,alt}`. Blok media mempunyai properti `media` dengan bentuk sama. |
| `shuffle_options`, `sections[].shuffle_questions` | Pengacakan pilihan dan slot pertanyaan. Blok konten mempertahankan posisi. Urutan dibekukan selama satu pratinjau, dengan jawaban tetap mengacu pada UUID. |
| `sections[].next`, `routes` | Default maju berurutan, menuju UUID bagian setelahnya, atau `END`. Aturan pertama yang cocok menang. `{field_id,option_id,target}` menunjuk pilihan tunggal dari bagian itu. Asal, opsi, dan tujuan divalidasi. Cabang mundur, tujuan sendiri, dan pilihan ganda ditolak. |
| `sections[].checks` | Maksimal 20 aturan per bagian dengan `{left,operator,right}`. `LTE/GTE/EQ` membandingkan dua jawaban numerik yang aktif dan terisi. Kiri berada pada bagian saat ini, kanan pada bagian yang sama atau sebelumnya. |
| `items[].math` | `{left,operator,right}` membaca dua jawaban numerik dengan `ADD/SUBTRACT/MULTIPLY/DIVIDE`. Operand dan hasil dibatasi hingga nilai absolut 1 miliar. Hasil dibulatkan hingga enam desimal. Operand kosong, pembagian nol, dan hasil di luar batas menghasilkan keadaan tanpa nilai. |

Formulir terstruktur menggunakan `x-schema-version:3`, `x-domain-validation:"teman-dinamis/3"`, dan `x-layout` pada schema Draft 2020-12. JSON Schema memvalidasi bentuk, tipe, dan batas jawaban. Setelahnya profil domain menentukan jalur aktif, menyaring kondisi field, menolak jawaban di luar jalur, menegakkan wajib isi, menjalankan perbandingan, serta menghitung hasil di server dari operand sah. Evaluasi hanya menggunakan aturan deklaratif dan tidak membaca hasil hitungan dari payload jawaban.

## Akses, salinan, dan media

- `POST /api/forms/entities/{entity}/drafts/{dest}/import-questions?unit={unit}` menerima `source_id`, `source_revision` dan `field_ids`. Sumber harus bisa dibaca dan tujuan harus bisa diedit lewat RLS pada ruang kerja yang sama. Sumber berubah menghasilkan 409. Pemilihan kondisi harus menyertakan field sumbernya. Respons mengembalikan field, gambar dan shuffle yang dipetakan ulang, tanpa menyimpan tujuan. Editor memasukkannya ke bagian terpilih dan menggunakan penyimpanan CAS biasa.
- Impor mengambil struktur pertanyaan dan kondisinya. Cabang, kalkulasi blok, bagian, nilai, data responden, sumber opsi internal dan penugasan tidak dibawa. Duplikasi formulir dan instansiasi template memetakan keseluruhan graf, termasuk UUID bagian, blok, kondisi, operand, cabang dan gambar.
- R3.3 menerima gambar dan video statis HTTPS dari `upload.wikimedia.org` pada jalur Wikimedia yang diizinkan. URL bebas, parameter, SVG serta iframe tidak dipakai. UI dan server memvalidasi URL/alt, CSP membatasi sumber jaringan browser dan gateway mengirim `Referrer-Policy: no-referrer`. Browser mengakses host media, tanpa proxy atau unggah pada Form Schema. Gunakan media yang boleh dibagikan; unggah privat dan otorisasi aset mengikuti R4.2.
- Migrasi 011 menambah kolom `layout` yang dapat kosong pada template. Snapshot dan konten draf memakai JSON yang sudah ada. Duplikasi dan restore memakai snapshot, sehingga tidak meminta ulang opsi eksternal.

Proyeksi aktivasi menyertakan layout pada skema kompilasi dan properti `layout`. Protokol tetap `td.activation.v1`. R4.1a memeriksa profil dan kecocokan layout sebelum commit serta ACK. R4.1b menjalankan validator jawaban pada snapshot aktif, dan R5.2 menyimpan urutan shuffle pada attempt aktual. [Kontrak aktivasi](form-activation-r41a.md)

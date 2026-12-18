# Kontrak draf Form Schema F2.1–F2.2

Kontrak draf berlaku untuk pemanggil lama. Untuk cara penerbitan saat ini, lihat [kontrak publikasi mandiri R1.2](form-publication-r12.md). [Rancangan kontrak v3](rancangan-v3.md) memuat rencana 13 kategori dan kuis.

R3.1 menambah deskripsi pertanyaan, tema, daftar riwayat berhalaman, dan pemulihan ke revisi draf baru. [Kontrak penyusun R3.1](form-editor-r31.md)

**Perilaku izin terkini mengikuti [kontrak R1.1](form-access-r11.md).** Ketentuan lama yang membuka draf melalui peran administratif telah diganti oleh akses pemilik atau ACL. Izin publikasi lama sekarang juga harus lolos pemeriksaan pemilik.

Gateway menyajikan `/api/forms`. Semua jalur draf memerlukan cookie sesi IAM yang sah. Mutasi JSON memerlukan header `Origin` yang sesuai origin aplikasi. Respons memakai `Cache-Control: no-store` dan `X-Robots-Tag: noindex`. Parameter `unit` yang kosong berarti draf pada lingkup entitas. Nilai unit berupa UUID membatasi operasi ke unit tersebut.

| Metode dan jalur setelah awalan API | Hasil |
| --- | --- |
| `GET /entities/{entity}/drafts?unit={unit}&before={cursor}` | `200` berisi `items` maksimal 20 draf dan `next_cursor`. Urutan ID menurun, kursor diambil dari ID terakhir halaman sebelumnya. Filter pemilik berlaku sebelum pagination. |
| `POST /entities/{entity}/drafts?unit={unit}` | `201` berisi draf tersimpan. Kirim `title` dan `field` dengan `type: "text_short"`, `label`, serta `required`. ID dan revisi pertama ditetapkan server. |
| `GET /entities/{entity}/drafts/{id}?unit={unit}` | `200` berisi draf dalam lingkup yang diotorisasi. ID yang berada di luar lingkup atau milik Form Creator lain memberikan `404`. |
| `PUT /entities/{entity}/drafts/{id}?unit={unit}` | Kirim `title`, `revision` asal, serta `field` lama atau `fields` F2.2 (pilih salah satu). Sukses `200` mengembalikan revisi bertambah satu. Revisi lama menghasilkan `409`. Pemilik, entitas, unit dan ID formulir tidak dapat dipindahkan. Tipe pada ID field yang sudah ada tetap. |
| `POST /entities/{entity}/drafts/{id}/duplicate?unit={unit}` | `201` salinan revisi tersimpan pada lingkup yang sama; pemilik aktor terkini, revisi 1, ID formulir/field/opsi/baris/kolom baru dan kondisi dipetakan ulang. Tidak membaca respons. Tidak menerima lingkup tujuan dari badan permintaan. |
| `GET /entities/{entity}/drafts/{id}/revisions/{revision}?unit={unit}` | `200` snapshot revisi immutable, dengan pemeriksaan IAM dan RLS yang sama. Di luar entitas/unit/pemilik atau revisi tidak tersedia memberikan `404`. |
| `GET /health/ready` | Memeriksa migrasi melalui koneksi runtime Form Schema. Dipakai healthcheck internal Compose. |

Draf mengandung `id`, `entity_id`, `unit_id`, `created_by`, `title`, `field`, `revision`, dan `updated_at` UTC. Judul berisi 1–200 karakter setelah trim. Label berisi 1–300 karakter. Tipe F2.1 adalah `text_short`. Field asing ditolak. JSON atau UUID yang invalid menghasilkan `400`, payload yang melanggar kontrak menghasilkan `422`, dan kegagalan dependensi menghasilkan `503`.

## Identitas dan pemilik objek

Form Schema meneruskan cookie sesi ke `GET /internal/entities/{entity}/form-access?unit={unit}` pada IAM dengan bearer key antarlayanan. IAM mengevaluasi sesi, entitas, unit dan penugasan terkini. Jawaban internal menyertakan `actor_id`, `roles`, dan `permissions`. Gateway menutup akses browser ke awalan internal tersebut.

Izin `form:schema:create` diperlukan untuk memakai penyusun. Pemegang `form:schema:update` dapat membaca dan mengubah draf pada lingkupnya. Form Creator memiliki izin membuat draf, lalu hanya dapat melihat dan memperbarui draf dengan `created_by` yang sama dengan aktor dari IAM. RLS dan hak kolom database menjaga batas ini pada SELECT, INSERT serta UPDATE. Dukungan penugasan formulir kepada pengguna lain dapat ditambahkan oleh pemilik layanan pada fase yang membutuhkannya.

Jika aktor belum masuk, layanan menjawab `401`. Jika lingkup atau tindakan tidak diizinkan, layanan menjawab `403`. Form Schema membaca skema miliknya melalui role `form_runtime`; kredensial layanan ini tidak memiliki akses ke tabel IAM.

## Ekstensi F2.2

`POST` juga menerima `{title,fields,metadata?}`. `PUT` menerima `{title,fields,metadata?,revision}`. Draf mengembalikan tambahan `fields`, `metadata`, dan `compiled_schema`. [Kontrak sepuluh tipe dan validasi domain](schema/README.md) menetapkan konfigurasi serta format jawaban bagi konsumen berikutnya.

`metadata` berisi `description` maksimal 4.000 karakter, `document_code` 100, dan `owner_pic` 150. PIC adalah teks penanggung jawab, bukan pemindahan kepemilikan akun. Entitas, unit, `created_by`, revisi, ID formulir dan waktu selalu berasal dari server.

Klien baru membuat UUID field/opsi/baris/kolom sekali saat menambah objek; server memeriksa format dan keunikannya atau melengkapi ID yang kosong. Mengurutkan mengubah urutan array, bukan ID. Mengganti tipe memerlukan pertanyaan baru. Penghapusan tidak mengubah snapshot sebelumnya.

Proyeksi `field` tetap tersedia sebagai field pertama. Pemanggil F2.1 yang mengirim `field` memperbarui field dengan ID itu sambil mempertahankan field lain, metadata yang tidak dikirim, konfigurasi yang tidak dikenal klien lama dan kondisi F2.2. Penggantian ID pada permintaan legacy ditolak. Untuk mengubah/menghapus kondisi dan mengelola beberapa pertanyaan, gunakan `fields`.

Maksimum badan JSON 256 KiB; properti asing ditolak. Skema tidak sah menghasilkan `422`. Revisi lama diperiksa setelah kunci baris diperoleh dan sebelum validasi domain serta pengambilan sumber opsi. Transaksi memperbarui draf, menaikkan revisi, lalu menambahkan snapshot; kegagalan membatalkan semuanya. Role runtime tidak mendapat UPDATE/DELETE pada snapshot dan tidak dapat mengubah pemilik/lingkup draf.

Migrasi 002 menambahkan JSONB dan tabel `draft_revisions` dalam skema milik Form Schema. Backfill mempertahankan ID field lama; default dan hasil kompilasi snapshot legacy yang belum memiliki schema dilengkapi saat baca. Job migrasi memakai advisory lock dan pencatatan versi agar replay tidak menggandakan backfill. Tidak ada migrasi turun atau penghapusan volume. Binary F2.1 tidak memahami fitur multi-tipe; gunakan API F2.2 untuk mengedit draf baru dan lakukan penilaian kompatibilitas sebelum rollback binary.

Pratinjau bersifat privat, tanpa penyimpanan jawaban. Penerimaan referensi/unggahan berkas masuk F3; persetujuan dan snapshot terbit masuk F2.3. Snapshot revisi draf F2.2 belum merupakan versi formulir yang disetujui untuk menerima respons.

## Workflow dan versi terbit F2.3

**Riwayat F2.3.** Aturan peninjauan di bawah berlaku pada alur lama. Rute mutasi yang aktif dan kompatibilitasnya dijelaskan dalam [kontrak R1.2](form-publication-r12.md).

Awalan objek tetap `/entities/{entity}/drafts/{id}`, selalu dengan parameter unit dan cookie IAM. Semua endpoint ini privat, no-store dan noindex. Seluruhnya memeriksa objek lewat RLS. Kegagalan lingkup IAM memberi 403; objek di luar lingkup atau pemilik memberi 404.

| Metode dan akhiran | Perilaku |
| --- | --- |
| GET `/workflow` | Status peninjauan, kebijakan, kode, revisi workflow, status/versi target dan efektif, urutan, pending, ringkasan pengiriman dan izin persetujuan. Capabilities intake/token/SSO/index delivery false pada F2.3. |
| POST `/workflow/{action}` | Mutasi atomik dengan `draft_revision`, `revision` workflow, `request_id` UUID dan alasan opsional. Idempoten untuk aktor/payload yang sama; konflik memberi 409. |
| GET `/versions?before={number}` | Maksimal 20 snapshot, urutan nomor menurun dan next_cursor; objek tanpa versi tetap membuktikan lingkup sebelum mengembalikan daftar kosong. |
| GET `/versions/{number}` | Snapshot terbit tetap beserta ID, digest dan waktu pembuatan. |
| GET `/compare?from=1&to=2` | Perbedaan judul, metadata, field/opsi/aturan/urutan, kebijakan dan pengaturan. Jalur field/opsi mengacu pada ID stabil; order dilaporkan terpisah. |

Semua aksi selain request-review memerlukan `form:publish:approve` dari IAM. Super Admin, Entity Owner dan Unit Manager hanya berlaku dalam lingkup penugasannya. Form Creator dapat mengajukan draf miliknya; role verifier tidak diberi izin persetujuan. RLS pemilik tetap diperiksa meskipun request ID atau URL dimanipulasi.

| Action | Kondisi dan hasil |
| --- | --- |
| configure | Kirim settings dan/atau review_required. Membatalkan review/approval lama. Tidak mengubah pengaturan versi efektif yang sudah terbit. |
| request-review | Kebijakan memerlukan review, status kerja DRAFT → IN_REVIEW pada revisi asal. |
| approve | IN_REVIEW pada revisi draf terkini → APPROVED, mencatat aktor/waktu. |
| return | IN_REVIEW pada revisi terkini → DRAFT; reason wajib. |
| publish | Persetujuan revisi terkini bila diwajibkan, tidak ada command tertunda, jadwal belum berakhir. Membentuk versi immutable dan target PUBLISHED. Efektif menunggu ACK. |
| close | Target PUBLISHED → target CLOSED; boleh mendahului aktivasi tertunda. |
| reopen | Efektif CLOSED dengan ACK selesai dan versi masih dalam masa jadwal → target PUBLISHED pada snapshot versi itu. |
| archive | Semua keadaan selain arsip → target ARCHIVED. Terminal, menolak edit/publikasi berikutnya dan mempertahankan riwayat. |

Approval bukan izin baru untuk mengedit. Izin menyunting tidak berarti izin menyetujui. Kebijakan default review_required true; perubahan menjadi false merupakan tindakan pemegang izin persetujuan dan tercatat pada audit/snapshot. Tidak ada kewajiban dua orang berbeda yang ditambahkan di luar blueprint.

Settings: access_mode PUBLIC/TOKEN/SSO, indexable default false dan hanya boleh pada PUBLIC, timezone IANA, starts_at/ends_at RFC3339 opsional, quota integer 1–1.000.000.000 atau kosong, sso_provider opsional untuk mode SSO. Awal harus sebelum akhir. UI mengonversi waktu lokal zona terpilih ke instan UTC dan menolak gap DST. Pengaturan belum merupakan integrasi akses nyata.

Edit draf membatalkan review/approval, menaikkan revisi workflow, dan tetap mempertahankan versi terbit serta command yang sudah terbentuk. Penyunting dan panel publikasi menjaga edit lokal agar perubahan pengaturan tidak hilang ketika draf dimuat ulang/disimpan. Konflik 409 tidak mengganti input lokal.

Mutasi workflow dibatasi 8 KiB JSON. Properti asing atau format JSON salah memberi 400; domain invalid 422; aksi/objek tidak diizinkan 403/404; revisi/state/idempotensi konflik 409. [Kontrak aktivasi dan retry](form-activation.md) menentukan perubahan status efektif sesudah ACK. Integrasi consumer aktual tetap F3.

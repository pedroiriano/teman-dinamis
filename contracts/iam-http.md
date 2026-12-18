# Kontrak HTTP IAM lokal

Gateway menyajikan API dari origin antarmuka dengan awalan `/api/iam`. Respons IAM memakai `Cache-Control: no-store`. Kegagalan terkontrol mengembalikan objek JSON `{"error":"pesan"}`. Mutasi browser memerlukan header `Origin` yang sesuai konfigurasi IAM.

| Metode dan jalur | Input | Hasil |
| --- | --- | --- |
| `POST /login` | JSON `email`, `password`, `code` enam digit | `200` dengan email serta cookie sesi. `400` untuk input invalid, `401` untuk kredensial atau kode yang ditolak, `403` untuk origin tersilang dan `429` saat dibatasi. |
| `POST /logout` | Cookie sesi | `204` sesudah token dicabut. |
| `GET /session` | Cookie sesi | `200` dengan email akun atau `401` jika sesi invalid, kedaluwarsa, atau akun nonaktif. |
| `GET /entities` | Cookie sesi | `200` dengan daftar `id`, `name`, dan `category` dari penugasan aktif. Entitas dari migrasi fondasi tanpa kategori menghilangkan field `category`. |
| `GET /entities/{entity}/units` | ID entitas UUID dan cookie sesi | `200` dengan daftar `id` dan `name` unit dalam lingkup. Entitas di luar penugasan mendapat `403`. |
| `GET /entities/{entity}/access` | Cookie sesi, UUID entitas, opsional query `unit` dan `action` | `200` mengembalikan `roles` dan `permissions` pada entitas atau unit itu. Unit dari entitas lain, peran tanpa lingkup, dan aksi tanpa izin mendapat `403`. UUID atau kode aksi invalid mendapat `400`. |
| `GET /health/ready` | — | `200` saat migrasi IAM v6 dapat dibaca oleh akun basis data runtime, atau `503`. |

## Pengaturan akun sendiri

| Metode dan jalur | Input | Hasil |
| --- | --- | --- |
| `GET /account/profile` | Cookie sesi | `200` dengan `email`, `full_name`, `job_title`, dan `phone_masked`. |
| `PATCH /account/profile` | JSON `full_name` dan/atau `phone` | Memperbarui field yang dikirim dan mengembalikan profil. `phone: ""` menghapus nomor. Kolom kontak disimpan terenkripsi. |
| `POST /account/password` | JSON `current_password`, `new_password`, `code` | `204` setelah kata sandi dan langkah MFA diperbarui, sesi lain dicabut dan audit tercatat dalam satu transaksi. Kata sandi atau kode yang ditolak menghasilkan `403`. Batas percobaan menghasilkan `429`. |

Identitas berasal dari sesi aktif tanpa pemilihan entitas. Payload tidak menerima ID akun, email, jabatan, peran, atau metadata direktori. Perubahan profil dan kata sandi merekam akun, jenis tindakan dan waktu pada `iam.self_account_events`. Sesi saat ini tetap aktif selama masa berlakunya.

Kode aksi mengikuti matriks Bab IV. Penugasan yang hanya berlaku pada unit memerlukan UUID unit. Pemeriksaan izin di sini menentukan lingkup IAM awal. Operasi formulir, verifikasi respons, publikasi, dan ekspor memerlukan pemeriksaan objek pada layanan pemiliknya. Pembuatan akun serta pemberian dan pencabutan penugasan lokal dilakukan oleh operator melalui job `iam-admin`.

F2.1 menambahkan endpoint internal yang memvalidasi sesi dan lingkup untuk Form Schema. Endpoint ini memerlukan bearer key layanan dan ditutup oleh gateway. [Kontrak antarlayanan](form-schema-http.md#identitas-dan-pemilik-objek)

R1.1 menambah kapabilitas `form:create` bagi akun internal dengan penugasan aktif di lingkup permintaan. Gunakan `action=form:create` untuk memeriksa kapabilitas tersebut. Form Schema mengevaluasi pemilik dan ACL per objek. [Kontrak R1.1](form-access-r11.md)

R1.3 menambah `GET /internal/entities/{entity}/form-subjects` dengan cookie sesi, bearer key Form Schema, dan parameter `unit`. Gunakan `q` dan `after` untuk pencarian, atau paling banyak 20 parameter `id` untuk memeriksa kelayakan akun tertentu. IAM mengembalikan `id` serta `email` akun aktif yang memenuhi kebijakan `form:create` dalam lingkup itu. Form Schema terlebih dahulu memeriksa kepemilikan formulir sebelum mengakses direktori. Gateway memblokir jalur internal. [Kontrak R1.3](form-access-r13.md)

## Pengelolaan Akun RBAC (Migrasi IAM v4)

Semua metode mutasi browser (`POST`, `PUT`, `PATCH`, `DELETE`) mewajibkan header `Origin` yang sesuai konfigurasi IAM dan dilindungi RLS per `entity_id` serta pemeriksaan kapabilitas di server. Tujuh kode peran bawaan sistem dipertahankan; peran kustom hanya dapat memakai katalog izin kanonis yang diketahui server.

| Metode dan jalur | Kewenangan minimum | Ringkasan kontrak |
| --- | --- | --- |
| `GET /entities/{entity}/rbac/overview` | Admin entitas atau manajer unit | Mengembalikan kapabilitas aktor, statistik ringkas RBAC, dan `permission_catalog`. |
| `GET/POST /entities/{entity}/rbac/patterns`, `PUT/DELETE .../patterns/{pattern}` | Baca: anggota RBAC; Tulis: pengelola entitas | Pengelolaan Pola Organisasi dan Level Sub Organisasi (1–10 tingkat) beserta `attribute_schema` tiap level. Menolak penghapusan level/pola yang masih digunakan struktur (`409`). |
| `GET/POST /entities/{entity}/rbac/structures`, `PUT/DELETE .../structures/{unit}` | Pengelola entitas atau manajer unit pada sub-pohonnya | Pengelolaan nama struktur, kode, hierarki induk–anak, pola/level, atribut dinamis JSONB, dan status aktif. Menolak siklus hierarki dan ketidakcocokan kedalaman level. |
| `GET/POST /entities/{entity}/rbac/roles`, `PUT/DELETE .../roles/{code}` | Baca: anggota RBAC; Tulis: pengelola entitas | Menampilkan peran bawaan lama dan `ROLE_MEMBER` (Anggota), serta CRUD peran kustom per entitas beserta matriks izin. Izin `entity_only` ditolak pada peran lingkup `UNIT`. |
| `GET/POST /entities/{entity}/rbac/users`, `PUT .../users/{user}` | Pengelola entitas atau manajer unit (lingkup kelolaannya) | Direktori pengguna terisolasi per entitas, pembuatan akun dengan sandi Argon2id + rahasia MFA TOTP sekali tampil (`mfa_secret`, `otpauth_uri`), dan ubah profil pegawai. |
| `POST .../users/{user}/status`, `.../reset-password`, `.../reset-mfa`, `.../revoke-sessions` | Pengelola entitas atau manajer unit (bukan akun admin entitas) | Aktif/nonaktif akun (mencegah nonaktifkan diri sendiri atau admin entitas terakhir), reset sandi/MFA, serta pencabutan sesi segera. |
| `POST/DELETE /entities/{entity}/rbac/assignments` | Pengelola entitas atau manajer unit (sesuai sub-pohon & batas peran) | Pemberian dan pencabutan penugasan peran per entitas atau struktur dengan pencegahan eskalasi hak dan penguncian admin terakhir. |
| `PUT /entities/{entity}/rbac/assignments` | Pengelola entitas atau manajer unit sesuai kewenangan pada penugasan asal dan tujuan | Mengganti satu penugasan dalam satu transaksi. Kirim `account_id`, `from` dan `to`, masing-masing penugasan berisi `role` dan `unit_id` (kosong untuk entitas). Respons 204 jika tersimpan. Tujuan sudah ada atau penugasan asal berubah menghasilkan 409. Pengelolaan Administrator Sistem dan Pemilik Entitas mengikuti jalur administrator. |
| `GET /entities/{entity}/rbac/audit` | Admin entitas atau manajer unit | Riwayat audit perubahan RBAC per entitas tanpa menyimpan sandi maupun rahasia MFA. |

### Pilihan akses awal (IAM 007)

- `POST /entities/{entity}/rbac/users` menerima `access: {mode:"ORGANIZATION",unit_id?:uuid}`. Server memasang `ROLE_MEMBER` pada entitas di URL atau unit aktif yang dipilih. Manajer unit wajib memilih unit pada cabang yang dikelolanya. Anggota dapat membuat dan mengelola formulir miliknya dengan pemeriksaan objek yang sudah berlaku.
- `access: {mode:"SYSTEM",role:"ROLE_SUPER_ADMIN"}` memerlukan `can_manage_system_access` dan tanpa unit. Akses ini mencakup entitas sekarang dan mendatang. Pemberian pertama melalui UI memerlukan penugasan Administrator Sistem pada seluruh entitas terdaftar. Operator dapat menetapkan administrator sistem pertama melalui pelaksana `iam-admin -provision` dengan rencana tunggal `{"BootstrapSystemAccountID":"<UUID akun yang telah ditunjuk>"}`. Target harus merupakan Super Admin aktif. Setelah penetapan pertama, hanya akun berstatus Akses Sistem yang dapat memberikannya. Akses Sistem diproyeksikan ke penugasan per entitas dan tidak dapat dicabut melalui endpoint penugasan entitas. Pengelola lingkup terbatas tidak dapat mengubah status atau mengatur ulang kredensial akun sistem.
- Pemanggil lama tetap dapat mengirim `assignments`. Server menolak payload yang mengirim kedua bentuk sekaligus. `GET .../rbac/overview` memberikan `can_manage_system_access`. Entri direktori memiliki `system_access` dan `manageable` untuk membedakan cakupan dan tindakan yang tersedia.

### Analitik organisasi

`GET /api/analytics/entities/{entity}/summary?unit={unit}&from={tanggal}&to={tanggal}` memerlukan `analytics:account:view`. Analytics mengambil lingkup dari `GET /internal/entities/{entity}/analytics-scope` dengan kredensial layanan dan sesi IAM. Bagi peran bawaan pengawas, unit aktif mencakup unit tersebut dan cabang aktif turunannya. Peran Analis atau peran kustom pada unit hanya membaca unit terpilih. Lingkup entitas memerlukan penugasan dan izin pada tingkat entitas.

`total_responses`, `daily_trend`, `unit_breakdown`, dan `per_form` memakai satu snapshot serta batas daftar unit yang sama. Penghitungan organisasi tetap berupa agregat. Isi formulir, jawaban individual, kunci kuis, dan tindakan terhadap formulir memakai izin objek masing-masing.

# Aset R4.2

## Tanda tangan responden

- Format jawaban `{"asset_id":"<uuid>"}` mengikuti profil R3.2. `POST /api/respond/forms/{form}/attachments/{field}` menerima multipart `file`, `X-Intake-Ticket` dan `X-Signature-Method` bernilai `draw` atau `png` sesuai snapshot efektif. Metode menyatakan jalur input antarmuka.
- Batas PNG adalah 1 MiB sebelum dan sesudah encode ulang serta 2.048 × 2.048 piksel. Server memeriksa MIME dari isi, meminta hasil bersih eksplisit ClamAV, mendekode, memeriksa minimal delapan piksel tinta yang terlihat, lalu mengode ulang tanpa metadata. Penolakan scanner menghasilkan 422 dan kegagalan scanner menghasilkan 503. Pemindaian memakai memori sementara sebelum penulisan aset.
- Penyimpanan sementara menggunakan RLS dan terikat entitas, unit, formulir, versi, tiket dan isian. Unggahan baru mengganti staging pada tiket dan isian yang sama. `DELETE /api/respond/forms/{form}/attachments/{asset}` melepas aset yang masih sementara. Aset kedaluwarsa mengikuti pembersihan attachment yang sudah ada.
- Binding memakai transaksi intake dan kunci formulir yang sama dengan gerbang aktivasi. Kegagalan binding membatalkan penulisan respons, ledger dan tanda terima. Replay permintaan yang sah mengembalikan tanda terima lama. `received_at` dicatat server dan terpisah dari tanggal kegiatan.
- Unduhan terikat respons memakai `GET /api/forms/entities/{entity}/drafts/{draft}/responses/assets/{asset}?unit=…` dan memeriksa pemilik melalui IAM, lingkup, serta keberadaan respons pada versi itu. Submission mencatat aktor, lingkup, ID aset dan waktu pada `submission.asset_reads`. Kebijakan retensi data nyata dan PDF rekap mengikuti keputusan pemilik dan R6.2.

## Media editor

- `POST /api/forms/entities/{entity}/drafts/{draft}/media?unit=…` menerima isi PNG/JPEG, dengan pemeriksaan Origin, sesi, hak OWNER/EDIT dan RLS. Hasil 201 berisi `asset_id`. Batas gambar 2 MiB sebelum/sesudah encode ulang dan 2.400 × 2.400 piksel. Antrean pemindaian dibatasi. Server menolak input jika scanner belum mengembalikan hasil bersih.
- Blok gambar, gambar pertanyaan/opsi memakai `{asset_id,alt}`. Header memakai `theme.header_asset_id`. Kontrak lama `{url,alt}` dan `header_image` tetap berlaku. Video statis memakai URL yang lolos allowlist Wikimedia R3.3.
- Referensi diikat saat simpan revisi. Aset yang sudah dirujuk bersifat immutable agar riwayat dan versi terbit tetap dapat dibaca. Maksimum 30 aset per draf mencakup riwayat. Staging berlaku 24 jam, lalu ditolak saat baca/simpan dan dibersihkan pada operasi kapasitas berikutnya.
- Penyalinan melalui duplikasi, impor dan template mengharuskan akses ke sumber serta izin pada tujuan. Aset diikat ke objek salinan dalam transaksi yang sama. Template membawa gambar tata letak sesuai proyeksi konten yang berlaku.
- Bacaan privat `GET …/drafts/{draft}/media/{asset}?unit=…` atau `GET …/templates/{template}/media/{asset}?unit=…` selalu melalui sesi IAM dan RLS. Bacaan publik `GET /api/forms/published-media/{form}/{asset}` hanya mengirim gambar yang dirujuk snapshot efektif setelah Submission memeriksa mode PUBLIC, status, jadwal dan kuota. Semua bacaan memakai `no-store` dan `noindex`.

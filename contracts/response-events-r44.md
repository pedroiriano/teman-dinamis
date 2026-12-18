# Aktivitas respons dan webhook R4.4

Submission mencatat event penerimaan, edit, penilaian, pelepasan nilai, dan unduhan aset pada transaksi yang sama dengan aksi sumber. ID event stabil. Worker mengambil lease dengan `SKIP LOCKED`, mengirim lewat mTLS, lalu menandai berhasil setelah Notification mengembalikan 204. Lease kedaluwarsa dapat diambil kembali. Role runtime membaca antrean lintas lingkup lewat fungsi yang mengembalikan envelope kanonis. Envelope memuat ID, jenis, waktu, entitas/unit/formulir, versi, ID respons, dan aktor jika tersedia. Jawaban, email peserta, lampiran, kunci, nilai dan rubrik tetap pada layanan pemilik.

Notification menyimpan satu event per ID dan membuat antrean webhook dalam transaksi yang sama. Replay dengan isi dan scope identik mengembalikan 204 tanpa menambah riwayat atau antrean. ID dengan isi/scope berbeda mengembalikan 409. Kegagalan sementara dapat diulang. RLS membatasi pembacaan event, pengaturan, dan status pengiriman per entitas serta unit.

## Antarmuka pemilik

- `GET /api/forms/entities/{entity}/drafts/{draft}/notifications/stream?unit=…` memakai SSE dengan event `activity`, ID event, dan `Cache-Control: no-store`. Batch awal memuat maksimal 30 event terakhir. Sambungan berikutnya memakai `Last-Event-ID`. Kursor divalidasi terhadap formulir dan scope. Form Schema memeriksa IAM dan kepemilikan di setiap sambungan serta memeriksa ulang sebelum mengirim batch berisi data.
- `GET` dan `PUT /api/forms/entities/{entity}/drafts/{draft}/notifications/webhook?unit=…` khusus pemilik. PUT menerima `{target,revision}`, dengan string kosong untuk menonaktifkan. Revisi usang mendapat 409. Perubahan direkam dengan aktor. GET mengembalikan ID tujuan yang dapat dipilih dan jumlah pengiriman per status.
- Panel **Respons → Aktivitas dan webhook** membuka SSE saat pengguna membentangkannya. Penerimaan data SSE berlanjut saat browser menyambungkan kembali. Akses VIEW/EDIT dan Penilai mengikuti hak masing-masing di luar panel ini.

## Konfigurasi dan pengiriman webhook

Operator mengisi file secret `.local/secrets/notification_webhook_targets.json` melalui saluran administrasi. File bawaan berisi `[]`. Setiap entri memuat `id` berupa slug, `url` HTTPS tujuan langsung di port 443, dan `key` berupa 32 byte heksadesimal dari penerima yang berizin. Muat ulang layanan Notification untuk membaca konfigurasi. Pemilik kemudian memilih ID tujuan melalui panel. Persetujuan terikat pada tujuan aktual. Pergantian URL memerlukan persetujuan pemilik kembali.

Webhook mengirim POST JSON berisi `id`, `type`, `form_id`, `version`, dan `occurred_at`. Header `X-TD-Event-ID` membawa ID stabil. `X-TD-Timestamp` memuat detik Unix pengiriman. `X-TD-Signature` memuat awalan `sha256=` dan HMAC-SHA256 heksadesimal atas timestamp, titik, dan byte JSON. Konsumen memverifikasi HMAC dan jendela waktu serta menerapkan efek secara atomik dengan deduplikasi ID sebelum mengembalikan 2xx.

Pengiriman eksternal memakai *at least once*. Timeout, 408, 425, 429 dan 5xx dijadwalkan ulang dengan backoff hingga 10 percobaan. Balasan 2xx menandai terkirim. Respons permanen menandai gagal. DNS diperiksa sebelum dial, alamat privat/khusus dan redirect ditolak. Penyimpanan antrean terikat ke revisi persetujuan. Perubahan atau pencabutan membatalkan pekerjaan lama saat diambil worker. Pengiriman yang sudah berlangsung dapat selesai. Event sebelum persetujuan tetap tersedia pada audit dan SSE.

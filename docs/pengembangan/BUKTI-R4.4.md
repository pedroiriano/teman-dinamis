# Bukti R4.4 — Aktivitas, Audit, dan Webhook

| Elemen | Lingkup |
| --- | --- |
| Tujuan | Pemilik melihat aktivitas respons secara langsung dan mengelola tujuan webhook yang tersedia. |
| Produsen | Submission memakai outbox transaksional. Migrasi 010 menambah lease, status pengiriman dan tipe event edit/unduhan. |
| Consumer | Notification Audit memiliki schema, ledger dedup, audit perubahan webhook dan antrean pengiriman. TLS memakai CA proyek dengan satu identitas layanan tambahan. |
| Akses | Form Schema memeriksa IAM dan kepemilikan. Notification menggunakan RLS. SSE mengulang dari ID event dan menjaga data pribadi pada layanan sumber. |
| Webhook | Penerima HTTPS harus didaftarkan operator dan disetujui pemilik. Pengiriman eksternal memakai kunci deduplikasi stabil dan tanda tangan HMAC. |

[Kontrak R4.4](../../contracts/response-events-r44.md)

## Verifikasi lokal

- PASS `scripts/setup-local.ps1` dan `go -C contracts test ./cmd/local-pki`. Penambahan identitas tidak mengubah CA atau pasangan identitas sebelumnya.
- PASS migrasi Submission 010 dan Notification 001. Docker build menjalankan uji Go untuk Form Schema, Submission dan Notification, serta build Vite dan pemeriksaan Nginx. Gateway dan layanan terdampak sehat.
- PASS API `node scripts/smoke-r44-events.cjs`. Submit dan edit commit saat Notification berhenti. Sesudah consumer hidup, dua event mendapat ACK. Replay lewat transport mTLS meninggalkan dua baris audit dan dua baris antrean. Tujuan simulasi yang ditarik berstatus dibatalkan. Scope lintas sesi/unit/entitas, role VIEW, kursor salah, dan revisi webhook usang ditolak. Klien langsung tanpa sertifikat ditolak.
- PASS `node scripts/smoke-r44-events.cjs --ui-only` pada Edge 390×844. Panel dapat dibuka lewat keyboard. Respons baru muncul melalui SSE tanpa muat ulang. Label tujuan webhook dapat dikenali teknologi bantu.
- PASS uji Go dengan penerima HTTPS sintetis. Penerima memverifikasi HMAC dan menerapkan satu efek untuk dua percobaan dengan ID event yang sama setelah balasan awal 503. Uji penyaringan alamat menolak IP privat, loopback, CGNAT dan metadata. Pengiriman ke tujuan eksternal memerlukan konfigurasi operator.

## Coba lokal

Buka formulir sebagai pemilik, pilih **Respons → Aktivitas dan webhook**, lalu kirim jawaban melalui tautan peserta. Aktivitas muncul saat panel terhubung. Operator dapat menyiapkan tujuan HTTPS sesuai kontrak sebelum pemilik mengaktifkannya di panel.

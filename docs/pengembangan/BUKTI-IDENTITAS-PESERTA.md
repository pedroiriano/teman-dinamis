# Bukti Fase 1 — Identitas peserta dan perlindungan email

| Elemen | Hasil |
| --- | --- |
| Tujuan | Pemilik dapat mengatur Nama wajib dan Email wajib untuk versi baru formulir atau kuis. Submission memvalidasi dan melindungi identitas pada saat penerimaan. |
| Lingkup | Web Client, pengaturan publikasi Form Schema, kontrak aktivasi, serta migrasi aditif 021 dan worker Submission. |
| Penerimaan | Setelah versi efektif, server menolak identitas wajib yang kosong, input email tidak sah, atau persetujuan privasi yang belum diberikan. Detail tersamar, pembukaan diaudit, dan retensi menghapus identitas sambil mempertahankan jawaban biasa dan tanda terima. |
| Data lama | Snapshot dan fingerprint ledger untuk payload lama dipertahankan. Worker mengonversi email lama dalam transaksi dan mempertahankan tenggat yang sudah ada. Jika tenggat kosong pada respons lama, masa transisi 90 hari mulai saat konversi. Kiriman baru dari versi email lama tanpa deklarasi memakai 90 hari sejak diterima. |
| Risiko operasional | SQL menghapus nilai dari baris aktif. Arsip lama, cadangan, dan WAL tetap mengikuti kebijakan retensi infrastruktur. |

## Verifikasi lokal

| Pemeriksaan | Hasil |
| --- | --- |
| `./scripts/compose.ps1 build gateway form-schema-service submission-engine-service` | PASS. Uji Go dalam Dockerfile, build Vite, dan pemeriksaan gateway lulus. |
| `./scripts/compose.ps1 run --rm --no-deps submission-migrate` dan `./scripts/compose.ps1 up -d --no-deps --wait gateway form-schema-service form-publisher submission-engine-service` | PASS. Skema Submission 21. Gateway HTTP 200 sesudah aktivasi. |
| `node scripts/smoke-r43-participant.cjs` | PASS. Formulir biasa dan kuis memvalidasi nama, email dan persetujuan. Publikasi menolak deklarasi kosong dan pemilik tanpa kapabilitas PDP. Ciphertext terikat respons, tenggat deklarasi 30 hari, penyamaran, pembukaan teraudit, dan penolakan pengguna lain diperiksa. |
| Worker konversi dan retensi pada smoke yang sama | PASS. Worker mengonversi fixture email teks lama ke ciphertext dan menetapkan tenggat transisi. Respons sintetis kedaluwarsa dibersihkan oleh worker aktual setelah restart Submission, mengirim satu event retensi, dan masih mengembalikan tanda terima yang sama saat replay. Jawaban biasa tetap dapat dibaca. |
| Browser Edge 390 × 844 pada smoke yang sama | PASS. Pemilik membuka Identitas peserta dengan keyboard dan menyimpan perubahan. Snapshot terbit tetap memakai pengaturan lama hingga penerbitan versi baru. Halaman peserta, isian awal, edit, dan QR lulus. |
| Pemeriksaan basis data setelah cleanup | PASS. Tidak ada baris dengan email pada kolom teks lama dan tidak ada entitas fixture R4.3 yang tersisa. Pemeriksaan hanya mengembalikan hitungan. |

## Cara mencoba

1. Buka draf sebagai pemilik lalu pilih **Pengaturan → Identitas peserta**.
2. Centang **Nama wajib**, **Email wajib**, atau keduanya. Simpan pengaturan identitas.
3. Lengkapi **Kepatuhan PDP** dan terbitkan versi baru dengan akun yang memiliki kapabilitas pengumpulan PDP umum.
4. Buka tautan peserta. Periksa penolakan isian wajib kosong. Setelah submit, buka detail respons untuk melihat identitas tersamar. Akun pemilik dengan izin buka PDP dapat membuka nilai dengan alasan teraudit.

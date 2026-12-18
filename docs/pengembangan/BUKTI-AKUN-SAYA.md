# Bukti Pengaturan akun saya

| Elemen | Hasil |
| --- | --- |
| Tujuan | Pengguna yang sudah masuk membuka **Akun → Pengaturan akun saya**, memperbarui nama dan nomor kontak, atau mengganti kata sandi dengan kode autentikator. |
| Kontrak | IAM mengambil identitas dari cookie sesi. Nomor kontak terenkripsi. Perubahan kata sandi, langkah MFA, audit dan pencabutan sesi lain commit bersama. [Kontrak IAM](../../contracts/iam-http.md#pengaturan-akun-sendiri) |
| Rilis lokal | **PASS** build Docker IAM dan gateway, uji Go IAM, build Vite dan `nginx -t`. Migrasi 006 aditif diterapkan dan health check IAM serta gateway lulus. |
| Penerimaan | **PASS** `node scripts/smoke-self-account.cjs` dengan Edge pada lebar 320 px. Menu dan dialog dapat digunakan lewat keyboard, fokus kembali ke menu, profil tetap tersimpan, data akun lain terisolasi, dan permintaan dari origin asing ditolak. |
| Keamanan | **PASS** kode autentikator bekas dan kata sandi salah ditolak. Login dengan kata sandi baru berhasil. Sesi lain dari akun yang sama dicabut, sesi saat ini aktif, dan audit hanya mencatat jenis tindakan, akun dan waktu. Fixture dibersihkan. |

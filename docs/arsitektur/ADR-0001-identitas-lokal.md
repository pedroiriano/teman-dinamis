# Identitas dan MFA pada stack lokal F1.3

| Elemen | Isi |
| --- | --- |
| Status | Diterapkan pada lingkungan lokal F1.3. Pemilihan IdP dan kebijakan MFA produksi masih terbuka. |
| Tanggal dan pemilik keputusan | 15 November 2026. Keputusan implementasi lokal untuk pekerjaan Platform dan IAM. |
| Masalah | F1.3 memerlukan identitas yang dapat diuji, MFA, penugasan peran dan batas tenant. Blueprint belum menunjuk IdP Pemerintah Kota Depok. |
| Keputusan | Akun lokal dikelola operator. IAM menyimpan hash Argon2id dan mengenkripsi seed TOTP dengan AES-GCM. Browser memakai token sesi acak dalam cookie `Secure`, `HttpOnly`, `SameSite=Strict`. Database hanya menyimpan hash token dan masa berlaku. |
| Lingkup akses | Tujuh peran terikat pada penugasan entitas atau unit. Administrator sistem juga memerlukan penugasan entitas eksplisit di lingkungan lokal. Jika peran dicabut, IAM membaca penugasan terkini pada permintaan berikutnya. |
| Konsekuensi | Login dan isolasi dapat diuji tanpa kredensial eksternal. Akun lokal memerlukan provisioning operator dan penyimpanan aman untuk kunci MFA. Pembatasan IP di Nginx serta pembatasan akun di IAM berlaku pada stack lokal satu replika. |
| Tindak lanjut | Pemilik produk dan Platform menetapkan IdP, integrasi SSO, pemulihan akun, TLS dan penyimpanan kunci sebelum mengaktifkan layanan untuk pengguna produksi. Kredensial antarservice ditetapkan saat konsumen pertama tersedia. |

Rujukan [PostgreSQL Row Security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) dan [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) mendasari pembatasan baris serta format kode autentikator yang diuji.

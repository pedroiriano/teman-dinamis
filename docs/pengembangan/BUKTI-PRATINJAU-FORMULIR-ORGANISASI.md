# Visibilitas dan pratinjau formulir organisasi

24 November 2026 · Tindak lanjut pengelolaan akses organisasi Teman Dinamis

| Elemen | Hasil |
| --- | --- |
| Tujuan | Administrator tingkat entitas dapat melihat formulir seluruh unit aktif dalam entitas. Manajer unit dapat melihat formulir unit yang diawasi dan turunannya. |
| Akar masalah | Koleksi akun memakai izin pemilik dan kolaborator. Halaman pengawasan dibatasi oleh unit aktif dan daftar hanya memproyeksikan metadata. Pemeriksaan kasus yang dilaporkan mengonfirmasi bahwa formulir ada di unit aktif dalam entitas penugasan administrator. |
| Perubahan | Halaman Formulir organisasi membuka seluruh entitas jika IAM mengizinkannya. Pengguna dapat membatasi tampilan ke cabang unit aktif. Pratinjau baca-saja menampilkan pertanyaan dan label opsi melalui `form:oversight:preview` dan izin daftar. |
| Otorisasi dan migrasi | IAM menentukan entitas dan unit per permintaan. Migrasi aditif Form Schema 019 menambahkan proyeksi baca-saja dengan RLS, pemeriksaan objek, dan akses eksekusi terbatas. Izin pengawasan kustom yang hanya memiliki daftar tetap hanya memperoleh metadata. |
| Risiko dan kompatibilitas | Koleksi pribadi dan kontrak pemilik/kolaborator tetap terpisah. Pratinjau hanya membawa atribut yang tercantum di kontrak. Penugasan tingkat entitas tidak berubah menjadi Akses Sistem. |

## Verifikasi lokal

- `go test ./...` lulus dalam build IAM dan Form Schema. Tiga uji HTTP loopback Form Schema gagal pada pemeriksaan awal di sandbox Windows dan lulus saat diuji ulang di host. Build web dan pemasangan layanan terdampak juga lulus. [Log build](../../.local/evidence/rbac-form-preview-20261124/build.log) · [Uji ulang loopback](../../.local/evidence/rbac-form-preview-20261124/host-loopback-retest.log)
- Migrasi 019 dan pemeriksaan ACL fungsi lulus. Kueri baca-saja untuk kasus yang dilaporkan mengembalikan satu formulir dalam lingkup entitas dan nol baris di luar lingkup unit. Bukti hanya menyimpan hasil pemeriksaan. [Migrasi](../../.local/evidence/rbac-form-preview-20261124/migration-proof.txt) · [Kasus yang dilaporkan](../../.local/evidence/rbac-form-preview-20261124/reported-case.txt)
- `node scripts/smoke-organization-forms.cjs` lulus. Administrator melihat seluruh entitas, Dinas dan Bidang melihat turunannya, akses sejajar/atas/lintas entitas ditolak, dan peran daftar kustom tidak mendapat isi pertanyaan. Analitik, paginasi, akses langsung, keyboard, reflow ponsel 390 px, dan pembersihan fixture terverifikasi. [Uji API dan browser](../../.local/evidence/rbac-form-preview-20261124/smoke.log)
- Trivy melaporkan 0 Critical dan 0 High pada image IAM, Form Schema, dan gateway yang diganti. ID kontainer dicocokkan dengan laporan scan. [Identitas image](../../.local/evidence/rbac-form-preview-20261124/image-proof.json)

Di aplikasi lokal, buka **Formulir → Formulir organisasi** dan klik judul untuk membuka pratinjau. [Kontrak pengawasan formulir](../../contracts/form-access-r13.md)

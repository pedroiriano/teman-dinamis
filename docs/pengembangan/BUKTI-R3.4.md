# Bukti R3.4 — Kuis di penyusun

| Elemen | Hasil irisan |
| --- | --- |
| Tujuan dan lingkup | Pemilik mengatur mode, kunci, poin, rubrik, umpan balik, visibilitas dan waktu pelepasan nilai dari penyusun. Form Schema memiliki konfigurasi privat dan versi. Web-client menyediakan panel kanonis pada Pengaturan dan tombol Kuis di navbar. |
| Penerimaan | Pengaturan tersimpan setelah reload. Konflik 409 mempertahankan edit lokal. Pemilik dapat mengganti mode dan memulihkan revisi. Proyeksi peserta dan bacaan kolaborator memakai konten yang sesuai izin. |
| Risiko dan kontrol | Kunci memakai tabel privat dengan RLS pemilik. Endpoint memeriksa sesi, lingkup dan objek. Snapshot konten dan konfigurasi menggunakan revisi CAS serta transaksi yang sama. Versi penilaian mengacu source_revision. |
| Rencana dan pelaksanaan | Validasi konfigurasi, migrasi aditif, endpoint privat, panel kuis, penyaringan proyeksi, dan verifikasi Go/API/browser. |

## Perubahan dan keputusan

Migrasi 012 menambah tabel append-only `quiz_revisions`, dengan aktor/waktu dan referensi gabungan ke snapshot draf. Mode disimpan sebagai metadata publik yang terbatas. Kunci, rubrik, poin dan umpan balik berada pada konfigurasi privat. API konten lama mempertahankan mode tersimpan ketika properti tersebut dihilangkan.

Panel menyediakan pilihan otomatis untuk tipe yang mendukung dan manual untuk seluruh tipe. Jawaban teks memakai alternatif serta pencocokan EXACT/FOLD, pilihan jamak memakai seluruh himpunan, dan kunci angka mengikuti validasi field. Rubrik memeriksa jumlah poin. Umpan balik berupa teks biasa. Pemilik memilih MANUAL atau WHEN_GRADED untuk pelepasan, serta informasi yang kelak dapat diterima peserta. Default MANUAL dengan hanya nilai total aktif.

Konten bersama tetap dapat disunting lewat izin Edit. Jika perubahan skema membuat kunci usang, panel pemilik menyatakan konfigurasi perlu diperbaiki dan publikasi kuis memvalidasinya kembali. Pemilik dapat menonaktifkan kuis sambil mempertahankan konfigurasi dorman. Restore pemilik memulihkan kunci dan mode sesuai revisi sumber. Duplikasi/template/impor membawa struktur, dan salinan memperoleh pengaturan privat baru saat pemilik mengonfigurasinya.

[Kontrak kuis dan batas izin](../../contracts/form-quiz-r34.md) · [Fixture portabel konfigurasi](../../services/form-schema-service/internal/schema/testdata/quiz-r34.json)

## Hasil aktual

| Perintah | Hasil |
| --- | --- |
| `go test ./internal/forms -run 'TestQuiz\|TestPortableFixtures\|TestR32PortableFixtures\|TestLayout' -count=1` | PASS. Fixture kuis, profil isian lama, tata letak serta penyaringan skor opsi warisan. |
| `go test ./... -count=1` pada Form Schema | PASS pada Go 1.27.4 dengan akses loopback untuk server sintetis IAM/sumber opsi. |
| `./scripts/compose.ps1 build form-schema-service gateway` dan startup melalui wrapper | PASS pada stack `teman-dinamis`. Migrasi 012 menambah penyimpanan privat. |
| `node scripts/smoke-r34-quiz.cjs` | PASS. Pemilik membaca/menulis, VIEW/EDIT/admin nonpemilik/Penilai ditolak, isolasi unit/entitas, RLS tabel privat, dua mutasi 200/409, perubahan konten dan konfigurasi usang, mode nonkuis, riwayat versi, restore serta penyaringan template/impor/duplikasi. |
| `node scripts/smoke-r34-browser.cjs` | PASS pada Edge headless 390 × 844. Toggle, kunci, poin, rubrik, umpan balik, visibilitas/release, persistensi reload dan konflik dua tab. Edit konflik tetap lokal sampai pengguna memuat ulang. Pratinjau bebas marker kunci/rubrik/feedback sintetis. |
| `node scripts/smoke-r33-layout.cjs` dan `node scripts/smoke-r31-revisions.cjs` | PASS. Tata letak, impor, CAS, RLS, pemulihan dan snapshot versi terbit. |
| `node scripts/smoke-schema-browser.cjs` | PASS. Sepuluh tipe lama, kondisi, keyboard, ponsel, ID, konflik dan render pada profil F2.2. |
| Digest baca-saja PostgreSQL, pemeriksaan akun sintetis dan `./scripts/compose.ps1 ps` | PASS. Data awal seluruh pekerjaan cocok setelah pengujian. Pengulangan API terisolasi juga mempertahankan digest konfigurasi privat serta template. Akun fixture bersih, dan empat layanan healthy. |

Fixture konfigurasi memuat 18 kasus valid/invalid, mencakup kunci pilihan, himpunan jamak, alternatif teks, angka nol, rubrik manual, ID/opsi asing, duplikasi opsi, versi kebijakan salah dan batas poin. Pengujian API memakai akun serta entitas sintetis dan membersihkannya setelah selesai.

## Render dan batas integrasi

Edge 157.0.4341.60 pada Windows, i7-1165G7, delapan CPU logis dan RAM 16 GiB, viewport 390 × 844. Batas operasi mencakup klik pembukaan ulang pratinjau, frame berikutnya dan pembacaan tata letak. Dua pemanasan dikeluarkan, diikuti sepuluh sampel per ukuran. HTTP/login berada di luar batas tersebut.

| Pertanyaan / terlihat | Median | p95 / maksimum |
| --- | --- | --- |
| 10 / 9 | 17,20 ms | 19,70 ms |
| 100 / 90 | 16,75 ms | 21,70 ms |

Uji publikasi pertama menghasilkan command tertunda. Percobaan publikasi berikutnya mendapat 409 karena ACK teknis belum tersedia. Uji kunci usang yang menolak publikasi dengan 422 dilakukan pada formulir sintetis terpisah tanpa command tertunda.

R3.4 menyediakan konfigurasi. R4.1a membangun integrasi aktivasi dan kanal layanan privat berdasarkan versi. R4.1b membangun penerimaan/attempt. R5.1 menjalankan penilaian serta pelepasan nilai kepada peserta. Protected CI belum dijalankan. Pemeriksaan API kuis ditambahkan pada workflow. Workspace lokal tidak memiliki metadata Git untuk mencatat SHA.

## Cara mencoba

1. Buka `http://127.0.0.1:18080`, lalu buka draf milik sendiri dan simpan perubahan kontennya.
2. Pilih **Kuis** di navbar, aktifkan **Buat sebagai kuis**, lalu pilih pertanyaan yang dinilai. Atur kunci dan poin untuk strategi otomatis atau rubrik untuk strategi manual.
3. Atur umpan balik, pelepasan nilai serta informasi peserta, lalu pilih **Simpan pengaturan kuis**. Muat ulang untuk memeriksa persistensi dan buka **Pratinjau** untuk tampilan peserta.

## Handoff

**R3.4 terverifikasi lokal dan gerbang penyusun R3 lulus lokal. R4.1a siap dimulai** untuk integrasi Submission Engine dan ACK aktual. Kesiapan penerimaan kuis end-to-end memerlukan R4 dan R5.

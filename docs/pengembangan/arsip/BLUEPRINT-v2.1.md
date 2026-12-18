# Blueprint Teman Dinamis

**Panduan implementasi edisi 2.1 · 15 November 2026.** [Master blueprint microservices](../../../Blueprint_Aplikasi_Formulir_Dinamis_Microservices_v2_1.docx) menetapkan arsitektur, peran, tipe isian, standar UI dan lima fase. [Dokumen sumber](../../../Blueprint_Aplikasi_Formulir_Dinamis_Microservices_v1.docx) menyimpan SOP serta contoh SQL, Go, React, Docker dan Nginx edisi sebelumnya. [Prototipe TSX](../../../aplikasi_formulir_dinamis_analitik_terpadu.tsx) menjadi referensi interaksi dengan data di memori. Keputusan teknologi mengacu ke master. Versi paket, kapasitas, SLO dan kesiapan operasi memerlukan hasil verifikasi.

## 1. Produk dan temuan pada prototipe

Pemilik formulir mengatur pertanyaan dan publikasi. Responden mengirim jawaban untuk satu versi terbit. Analis membaca hasil sesuai izin. Lima kategori pemilik di prototipe (instansi pemerintah, perusahaan, unit kerja, organisasi, pribadi) adalah atribut klasifikasi. Satu organisasi dapat menaungi beberapa unit dan formulir. Hak atas data mengikuti keanggotaan tenant, yaitu ruang data organisasi atau pemilik pribadi.

| Alur dan titik rujukan di TSX | Perilaku yang perlu dipertahankan | Perubahan yang diperlukan |
| --- | --- | --- |
| Dasbor akun · `GeneralAccountDashboard` | KPI, distribusi kategori pemilik, pencarian judul/kode/PIC, filter status, buat dan duplikasi formulir | Terapkan izin sebelum menghitung total atau memfilter. Buat dan duplikasi sebagai draf baru tanpa respons. Ganti penghapusan langsung formulir beserta respons dengan arsip dan proses retensi. |
| Penyusun · `DynamicFormBuilder` | Metadata entitas/unit/PIC, tambah, edit, urutkan dan hapus pertanyaan, kelola opsi, inspeksi skema | Simpan draf dengan deteksi konflik. Pratinjau memakai perender responden. Publikasi membuat versi tetap yang bisa dirujuk kembali. |
| Pengisian · `DynamicFormResponder`, `validateFieldValue` | Wajib isi, validasi per pertanyaan, status Aktif/Ditutup, konfirmasi pengiriman | Server memeriksa status serta versi dalam transaksi. Terbitkan tanda terima setelah commit. Pisahkan isi otomatis dan simulasi dari jalur publik. |
| Hasil · `PerFormAnalyticsDashboard`, `FieldAnalyticsCard` | Ringkasan per pertanyaan, tabel dinamis, pencarian, inspeksi detail, CSV dan JSON | Tabel, agregasi dan ekspor memakai filter serta izin di server. Tampilkan versi dan waktu hitung. Detail serta ekspor memerlukan izin tersendiri. |

**Temuan yang menentukan urutan kerja.** `App` menyimpan semua data pada `useState`, termasuk respons dengan contoh NIK dan nomor telepon. Muat ulang mengembalikan seed. ID formulir dan respons memakai potongan waktu sehingga dapat berulang. Penyuntingan mengubah skema yang juga dipakai untuk membaca respons lama. Ekspor CSV memakai semua respons formulir dan label pertanyaan terkini. Pembuatan tabel dan KPI memindai koleksi di browser. Navigasi berbasis state belum menyediakan URL publik tersendiri. Karena itu persistensi, isolasi tenant dan versi skema mendahului analitik serta optimasi SEO.

## 2. Arsitektur dan aliran data

### Versi teknologi

| Komponen | Versi target | Bukti pada F1 |
| --- | --- | --- |
| Docker Engine | `29.9.3` | Catat versi **Server** dari `docker version`. [Catatan rilis Docker](https://docs.docker.com/engine/release-notes/29/#2993) |
| Nginx | `1.31.8` | Catat `nginx -v` di gateway yang dibangun, digest image dan hasil `nginx -t`. [Riwayat rilis Nginx](https://nginx.org/en/CHANGES) |
| PostgreSQL | `18.7` | Periksa `SHOW server_version` di server target serta digest image basis data. [Catatan rilis PostgreSQL](https://www.postgresql.org/docs/release/18.7/) |
| Docker Compose | `5.7.1` | Periksa versi biner khusus proyek melalui `./scripts/compose.ps1 version --short`. [Catatan rilis Compose](https://github.com/docker/compose/releases/tag/v5.7.1) |
| Go | `1.27.4` | Acuan blueprint sumber. Verifikasi ketersediaan toolchain dan versi build. |
| React | `19.3` | Acuan blueprint sumber. Verifikasi ketersediaan paket dan versi resolusi pada lockfile. |

Versi target adalah acuan pengembangan. Tambahkan bukti runtime ketika lingkungan F1 tersedia.

Nama proyek Docker Compose ditetapkan **`teman-dinamis`**. Pada berkas Compose yang dibuat di F1, gunakan deklarasi tingkat atas berikut.

```yaml
name: teman-dinamis
```

Jika skrip atau CI memakai `COMPOSE_PROJECT_NAME` atau opsi `-p`, nilainya juga harus `teman-dinamis`. Verifikasi nama proyek efektif pada konfigurasi Compose sebelum menjalankan layanan.

Lima microservice Go di belakang Nginx melayani web-client React berbasis HTML semantik dan CSS native. Kontrak eksternal menggunakan REST, kontrak internal menggunakan gRPC dan notifikasi/audit menggunakan event. PostgreSQL menyimpan data relasional dan dokumen JSONB. Docker Compose mendeskripsikan dependensi dan jaringan. Nama dan batas penulisan ada di [katalog layanan](../../../services/README.md).

| Layanan | Data yang dimiliki |
| --- | --- |
| `iam-rbac-service` | Identitas, profil entitas, penugasan peran, pencabutan akses dan evaluasi kebijakan. |
| `form-schema-service` | Draf, revisi, aturan kondisional, jadwal, konfigurasi kuota, peninjauan dan snapshot terbit. |
| `submission-engine-service` | Gerbang penerimaan efektif, snapshot lokal, sisa kuota, lampiran, ledger dan respons. |
| `analytics-aggregation-service` | Proyeksi baca untuk dua dasbor, agregat, kursor dan job ekspor. |
| `notification-audit-service` | Audit, langganan SSE dan pengiriman webhook per entitas. |

Gateway meneruskan konteks terverifikasi. Layanan pemilik mengotorisasi sumber daya aktual. Aktivasi/tutup memakai perintah berurutan dan ACK dari mesin submit. Sampai ACK, pengelola melihat status transisi tertunda. Outbox transaksi, deduplikasi event dan replay menjaga audit dan agregat saat konsumen terganggu. Komponen UI memuat grafik dan builder hanya pada rute yang membutuhkan.

### Entitas dan invariannya

| Entitas usulan | Kunci, aturan, dan siklus hidup |
| --- | --- |
| Tenant, membership | Identitas pengguna stabil dari penyedia identitas. Keanggotaan mengikat pengguna, tenant, peran serta batas unit. Cabut akses saat keanggotaan berakhir. |
| Form | ID unik dari server, `tenant_id`, kode unik dalam tenant, slug publik unik pada rutenya, status dan versi aktif. Tenant merupakan bagian dari kunci relasi ke tabel anak. |
| FormDraft | Skema dapat diedit, nomor revisi naik setiap penyimpanan. Update bersyarat terhadap revisi yang dibaca mencegah saling menimpa. |
| FormVersion | Snapshot tetap berisi urutan dan ID field, label, tipe, opsi dengan ID stabil, aturan validasi dan klasifikasi data. Unik per tenant/form/nomor versi. Ubah makna atau tipe field dengan ID baru. |
| Submission | ID server, tenant/form/versi, waktu UTC dari server, jawaban berdasarkan ID field/opsi, dan referensi tanda terima acak. FK gabungan mengikat respons pada snapshot lokal milik entitas/form yang sama. |
| SubmissionRequest | Kunci idempotensi acak dari klien, hash dari payload terkanonisasi termasuk versi, serta referensi respons. Constraint unik pada tenant/form/kunci. Simpan bersama respons dalam satu transaksi. Tetapkan jendela retry dan retensinya di kontrak. |
| AuditEvent, ExportJob | Peristiwa audit hanya dapat ditambah oleh peran layanan yang berwenang. Job membawa lingkup pemohon, filter, versi, waktu batas data, status, dan kedaluwarsa unduhan. |

Draf pertama tidak menerima respons. Urutan status DRAFT, IN_REVIEW bila diwajibkan, PUBLISHED, CLOSED dan ARCHIVED mengikuti Bab II master. Terbit membuka versi pertama. Edit terhadap formulir aktif terjadi pada draf terpisah. Publikasi berikutnya efektif setelah perintah aktivasi versi diakui mesin submit. Tutup menghentikan penerimaan baru, buka kembali mengaktifkan versi terbit, arsip menghentikan akses responden dan mempertahankan riwayat sesuai retensi. Duplikasi membuat identitas dan kode baru. Hapus permanen mengikuti kewenangan dan jadwal retensi yang disetujui pemilik data.

### Kontrak perilaku minimum

| Operasi rencana | Hasil sukses | Kondisi yang harus diuji |
| --- | --- | --- |
| Simpan draf dengan revisi asal, lalu terbitkan | Server mengembalikan revisi baru. Publikasi mencatat versi tetap dan audit dalam satu transaksi. | Dua editor dari revisi sama menghasilkan satu simpan sukses dan satu konflik 409. UI mempertahankan edit lokal untuk dibandingkan. |
| Baca formulir responden | Proyeksi berisi judul, instruksi dan skema versi yang boleh diisi. | Draf, arsip, detail internal PIC dan jawaban responden lain tidak terungkap. Otorisasi diperiksa juga pada permintaan langsung. |
| Kirim jawaban dengan versi dan kunci idempotensi | Permintaan baru menghasilkan 201 dan tanda terima. Pengulangan identik dalam jendela retry mengembalikan tanda terima semula. | Periksa replay yang sah sebelum menolak karena formulir kemudian ditutup. Kunci sama dengan payload berbeda memberi 409. Untuk permintaan baru, serialisasi penerimaan terhadap tutup/publikasi. Versi kedaluwarsa memberi 409, data invalid 422 dengan ID field, pembatasan laju 429. |
| Baca daftar, KPI dan ekspor | Filter yang sama menghasilkan himpunan data yang dapat direkonsiliasi pada waktu batas yang sama. | Paginasi kursor dengan urutan stabil waktu dan ID. Kueri detail/ekspor memeriksa izin tambahan. Ekspor lintas versi mempertahankan identitas, tipe dan label historis. |

**Kontrak sepuluh tipe.** Pemetaan demo ke tipe kanonis: `text → text_short`, `textarea → text_long`, `select → select_combo`, `radio → radio_group`, `checkbox → checkbox_group`, `number → number_currency`, `date → datetime_picker`, `rating → rating_scale`. Tambahkan `file_attachment` dan `matrix_grid`. Aturan per tipe dan variasi cakupan enterprise ada pada Bab V master. Lampiran memakai referensi privat yang sudah dipindai; matriks menyimpan ID baris dan kolom yang stabil. Simpan uang dengan presisi desimal dan identitas digit sebagai teks. Rating mengikuti rentang versi. Semua tipe memiliki fixture valid, batas dan invalid yang dikonsumsi renderer dan validator server.

## 3. Keamanan dan tata kelola data

Gunakan tujuh peran kanonis dalam matriks Bab IV: `ROLE_SUPER_ADMIN`, `ROLE_ENTITY_OWNER`, `ROLE_UNIT_MANAGER`, `ROLE_FORM_CREATOR`, `ROLE_DATA_ANALYST`, `ROLE_VERIFIER` dan `ROLE_RESPONDENT`. Nilai YA, TERBATAS atau TIDAK dievaluasi terhadap entitas, unit, formulir serta aksi yang sama. Izin baca, verifikasi, ekspor dan persetujuan publikasi diperiksa tersendiri. Data sensitif mengikuti kebijakan masking.

- Tolak akses secara default. Turunkan tenant/unit dari konteks tepercaya. Periksa izin untuk daftar, jumlah, detail, mutasi, job, dan unduhan. Gunakan kueri berparameter. Uji dengan dua tenant, dua unit, serta keanggotaan yang dicabut sesudah job dibuat.
- Gunakan TLS, cookie sesi `Secure`, `HttpOnly`, kebijakan `SameSite` sesuai alur masuk, perlindungan CSRF untuk mutasi berbasis cookie, dan pembatasan percobaan masuk/kirim. Kelola secret per lingkungan. Terapkan MFA untuk pengelola berhak istimewa melalui penyedia identitas. Label, opsi dan jawaban ditampilkan sebagai teks yang di-escape.
- Tentukan tujuan, pemilik, klasifikasi, akses, masa simpan dan prosedur penghapusan sebelum mengumpulkan data pribadi. Tandai field sensitif pada versi. Masking bawaan berlaku pada detail dan ekspor. Agregat dengan kelompok kecil mengikuti ambang pengungkapan yang disepakati. Jangan kirim isi jawaban ke log, telemetry, URL, cache bersama, CI, atau konteks agen.
- Catat perubahan peran, publikasi, penutupan, pembacaan sensitif dan ekspor dengan ID korelasi. Periksa kembali izin saat file diunduh. Hapus artefak saat kedaluwarsa. Pada CSV, lakukan escaping delimiter/kutip/baris dan netralisasi sel yang dapat dievaluasi sebagai rumus, termasuk judul kolom. Gunakan fixture sintetis untuk memeriksa hasil CSV dan JSON.

## 4. Keandalan dan kecepatan

Angka berikut merupakan target awal untuk perencanaan kapasitas. Pemilik produk dan operasi mengesahkan profil beban, periode pengukuran, dan anggaran sebelum rilis.

| Indikator | Target usulan | Cara membuktikan |
| --- | --- | --- |
| Ketersediaan jalur pengiriman | ≥99,95% per bulan | Ukur rasio permintaan sah yang dilayani tanpa 5xx/timeout dan pantau probe sintetis terisolasi. Beri alarm saat anggaran kesalahan terkonsumsi cepat. |
| Latensi server | Sasaran sumber API p99 <35 ms; sasaran uji F3 ≥10.000 submit/detik | Tentukan ukuran payload, data, konkurensi, endpoint dan kapasitas lingkungan. Naikkan beban bertahap, catat p95/p99, galat, kuota serta rekonsiliasi respons tersimpan. |
| Pemulihan | RPO ≤15 menit, RTO ≤4 jam | Cadangan terenkripsi dan pemulihan ke titik waktu. Pulihkan ke lingkungan terisolasi, cocokkan relasi versi/respons dan catat kehilangan data maksimum serta durasi aktual. |
| Pengalaman web publik | Target lab sumber LCP <0,9 detik. Indikator lapangan p75 LCP ≤2,5 detik, INP ≤200 ms, CLS ≤0,1 | Sebelum rilis gunakan profil mobile dan rekaman interaksi lab. Setelah trafik mencukupi ukur per kelas perangkat dari pengguna nyata tanpa merekam jawaban. [Panduan Core Web Vitals](https://web.dev/articles/vitals) |

Indeks awal daftar respons mengikuti `(tenant_id, form_id, submitted_at, id)`. Terapkan batas halaman di server, kursor dan proyeksi kolom. Bandingkan rencana kueri dengan data representatif sebelum menambah indeks. Hitung agregat di server dan tampilkan waktu pembaruan bila memakai cache. Sertakan tenant, lingkup izin, filter dan versi pada kunci cache agregat. Halaman privat memakai `private, no-store`. Hindari cache bersama untuk keputusan apakah pengiriman masih dibuka.

Tetapkan timeout per operasi. Coba ulang hanya operasi yang aman diulang dengan jeda dan batas percobaan. Bila ekspor gagal, job dapat diulang dari snapshot yang sama tanpa menerbitkan berkas parsial. Pantau latensi, tingkat gagal, saturasi koneksi, antrean ekspor dan umur cadangan. Runbook operasi memuat diagnosis, pemulihan aplikasi ke versi kompatibel dengan migrasi aditif, verifikasi data, dan penanggung jawab insiden.

## 5. Antarmuka dan pengalaman pengguna

Nama platform dan layanan untuk Pemerintah Kota Depok adalah **Teman Dinamis**. Gunakan [panduan identitas](../../identitas/TEMAN-DINAMIS.md) untuk memilih logo, warna navbar dan footer, favicon, ikon aplikasi dan gambar berbagi publik.

Gunakan Bright Botanical Pastel sesuai master, kartu ringkasan, status berlabel teks, serta pasangan grafik dan tabel. CSS native dan komponen kustom menggantikan kelas utilitas serta pustaka ikon pada demo. Definisikan token warna, tipografi, jarak, radius dan fokus di satu tempat. Pisahkan navigasi pengelola (dasbor → formulir → penyusun/hasil) dari halaman pengisian yang hanya menampilkan identitas penyelenggara, tujuan, instruksi dan tindakan responden.

| Layar | Perilaku penerimaan |
| --- | --- |
| Dasbor dan hasil | Filter aktif dapat dilihat dan direset. Bedakan “belum ada respons”, “tidak ada hasil filter”, “sedang memuat” dan “gagal memuat”. Grafik memiliki ringkasan teks atau tabel setara. Tabel lebar bergulir di dalam area berlabel. |
| Penyusun | Desktop memakai daftar pertanyaan, kanvas dan panel properti. Pada ponsel panel menjadi langkah terpisah dengan konteks pertanyaan tetap terlihat. Tombol pindah naik/turun tersedia lewat keyboard. Tampilkan status menyimpan, tersimpan, gagal, atau konflik. Tombol terbit menampilkan ringkasan perubahan. |
| Responden | Gunakan satu kolom pada layar sempit, label persisten, penanda wajib dan contoh seperlunya. Kaitkan label/petunjuk/error secara programatis, kelompok pilihan memakai legend. Kesalahan mengarahkan fokus dan mempertahankan nilai. Saat jaringan terputus, pertahankan jawaban di memori tab dan gunakan kunci yang sama saat mengirim ulang payload identik. |
| Konfirmasi | Tampilkan tanda terima dan waktu pengiriman. Formulir tertutup menjelaskan status serta langkah yang tersedia. Aksi berisiko menyebut nama objek dan dampaknya. |

Target aksesibilitas adalah WCAG 2.2 AA untuk alur inti. Verifikasi melalui keyboard, pembaca layar pada satu alur representatif, fokus setelah dialog, kontras, reflow pada lebar 320 CSS px, dan zoom. Periksa manual pengumuman error serta sukses. UAT mencakup editor yang menyiapkan versi kedua untuk diterbitkan oleh pemegang izin, responden yang memperbaiki isian di ponsel, dan analis yang merekonsiliasi filter dengan ekspor. [Rujukan WCAG](https://www.w3.org/WAI/WCAG22/quickref/)

## 6. SEO dan batas publikasi

Visibilitas akses dan izin untuk diindeks merupakan dua pengaturan terpisah. Formulir baru memakai draf privat. Untuk publikasi lewat tautan, pengindeksan tetap nonaktif sampai pemilik berizin secara eksplisit memilih publikasi di mesin pencari.

| Permukaan | Respons halaman dan kebijakan |
| --- | --- |
| Beranda dan formulir publik yang disetujui untuk indeks | HTML awal berisi judul, deskripsi, satu heading utama, bahasa Indonesia, canonical absolut bersih, dan metadata berbagi yang hanya memakai informasi publik. Sitemap memuat URL kanonis aktif. Aset diberi dimensi dan dimuat sesuai kebutuhan. |
| Formulir publik lewat tautan, tanpa indeks | `noindex` pada HTML awal atau header HTTP dan keluarkan dari sitemap. Izinkan crawler membaca aturan tersebut. Siapa pun yang mengetahui tautan masih dapat mengakses halaman publik ini. |
| Draf, pratinjau privat, formulir terbatas, dasbor, detail, tanda terima privat, ekspor | Periksa autentikasi/otorisasi sebelum merender data. Beri `noindex` dan `no-store` pada respons terkait, keluarkan dari sitemap. Hindari PII, token dan jawaban dalam metadata serta tautan berbagi. |
| Penutupan dan penarikan | Formulir ditutup sementara menampilkan status yang benar. Saat izin indeks ditarik, perbarui metadata dan sitemap serta invalidasi cache. Arsip publik yang ditarik permanen memberi 404/410 tanpa rincian privat. |

Uji HTML awal tanpa JavaScript, status HTTP, header, canonical dan keanggotaan sitemap untuk setiap kelas rute. Periksa perubahan dari publik terindeks menjadi privat termasuk akses ke URL lama dan cache. Mesin pencari harus dapat membaca arahan `noindex` pada halaman publik yang akan dikeluarkan dari indeks. [Google Search Central](https://developers.google.com/search/docs/crawling-indexing/block-indexing)

## 7. Implementasi dan pemeliharaan

Gunakan [peta struktur](../STRUKTUR.md) untuk menentukan pemilik kode, [aturan kontributor](../../../AGENTS.md) untuk penulisan kode dan komentar penting, dan [fase pengembangan](../FASE.md) untuk memilih irisan kerja serta bukti selesai. Bila keputusan tentang identitas, penyimpanan, atau kebijakan data berubah, catat alasan dalam [format ADR](../../arsitektur/TEMPLATE-ADR.md) dan selaraskan bagian blueprint yang terdampak.

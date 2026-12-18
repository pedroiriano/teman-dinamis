# Bukti Fase 3 — Survei, kuis, dan daftar hadir

## Cakupan

Tiga alur dimulai dari template bawaan dan memakai akun serta respons sintetis. Pemilik menyimpan dan menerbitkan dari antarmuka. Peserta mengirim dari browser terpisah, lalu pemilik membuka respons, melepas nilai, atau mengunduh rekap sesuai alur.

Perangkat uji Edge headless memakai emulasi ponsel **390 × 844** untuk penyusun dan **320 × 800** untuk peserta. Koneksi peserta disimulasikan dengan latensi **400 ms**, unduh **400 kbps**, unggah **256 kbps**, dan putus koneksi pada tahap terpilih. Navigasi dan aktivasi tombol menggunakan keyboard. PNG tanda tangan sintetis dipilih dengan keyboard melalui pemilih berkas.

## Perubahan

- Dialog **Terbitkan** memperbarui status dari workflow server sampai publikasi efektif. Jika balasan putus, perintah yang sama dapat dikirim ulang dengan ID dan revisi semula.
- Halaman peserta dapat mencoba buka ulang pada gangguan sementara. Status membedakan penyimpanan lokal, isian yang hanya dapat dikirim ulang dari tab itu, dan tanda terima yang sudah dikonfirmasi server.
- Sesi kuis menunggu paket dari server sebelum isian aktif. Pengulangan dari tiket yang sama melanjutkan paket dan batas waktu yang sama. Pengumuman pembaca layar dipicu saat waktu habis.
- Unggahan PNG tanda tangan yang terganggu dapat diulang dari tab yang sama. Berkas pilihan berada di memori komponen selama percobaan ulang.
- Nginx mengompresi JavaScript dan CSS hasil build pada `/assets/`. Untuk JavaScript utama, pengukuran `curl.exe` pada stack lokal memberikan **683.751 byte** tanpa kompresi dan **237.760 byte** dengan gzip, turun **65,2%**. Browser uji menerima `Content-Encoding: gzip`.

## Hasil verifikasi

| Alur | Bukti |
| --- | --- |
| Survei layanan | PASS. Perintah terbit dengan balasan terputus menghasilkan tepat satu versi. Peserta memulihkan pembukaan halaman, mencapai isian dengan Tab, dan mengirim ulang setelah offline. Ledger 0 saat offline dan 1 setelah tanda terima. Pemilik membaca jawaban saran melalui tab Respons. |
| Kuis | PASS. Pemilik mengatur kunci, 5 poin, dan waktu 3 menit melalui penyusun. Balasan awal sesi yang hilang dipulihkan dengan ID percobaan dan tenggat yang sama pada presisi milidetik. Balasan submit yang terputus sesudah commit dipulihkan tanpa respons ganda. Pemilik melepas nilai dan peserta melihat 5/5. |
| Daftar hadir | PASS. Pemilik melengkapi deklarasi PDP. Peserta menyetujui pemberitahuan, mengulang unggah PNG dengan keyboard, dan tetap memiliki isian saat offline. Browser menyimpan cadangan PDP terenkripsi. Pengiriman ulang menghasilkan satu tanda terima. Pemilik mengunduh PDF dengan gambar tanda tangan dan pencatatan akses aset. |
| Tampilan | PASS. Penyusun dan halaman peserta untuk ketiga alur tampil tanpa gulir horizontal pada viewport uji. |

Perintah verifikasi adalah `./scripts/compose.ps1 build gateway submission-engine-service`, `./scripts/compose.ps1 up -d --no-deps --wait gateway submission-engine-service`, `./scripts/compose.ps1 exec -T gateway nginx -t`, dan `node scripts/smoke-three-form-flows.cjs` dengan opsi `survey`, `quiz`, atau `attendance` untuk uji terarah.

Hasil ini merupakan bukti teknis lokal pada browser dan profil koneksi di atas. UAT resmi dan pembuktian kapasitas tetap mengikuti R8.

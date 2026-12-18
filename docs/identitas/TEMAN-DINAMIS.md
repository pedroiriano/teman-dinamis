# Teman Dinamis

![Kartu identitas Teman Dinamis](../../web-client/public/brand/teman-dinamis-cover.png)

**Teman Dinamis** adalah aplikasi formulir dinamis Pemerintah Kota Depok. Perangkat daerah menyusun formulir sesuai kebutuhan layanan, warga dan pegawai mengirim jawaban, lalu pengelola memeriksa serta mengolah hasilnya. Gunakan nama yang sama pada antarmuka, katalog aplikasi, dokumentasi dan materi publikasi.

| Konteks | Penulisan |
| --- | --- |
| Nama produk | Teman Dinamis |
| Deskriptor | Formulir Dinamis Pemerintah Kota Depok |
| Kalimat pengenal | Formulir dinamis untuk layanan kota. |
| Uraian katalog | Sistem Informasi Administrasi Pemerintahan untuk pengelolaan formulir dinamis dan analitik respons di lingkungan Pemerintah Kota Depok. |
| Judul formulir yang dibagikan | [Judul kegiatan] · Teman Dinamis. Cantumkan perangkat daerah penyelenggara di dekat judul. |

## Logo dan warna

Monogram `td` dibuat dari dua garis membulat. Palang lavender membentuk huruf **t**; garis mint melingkar membentuk **d**. Titik aprikot menjadi aksen pada ukuran besar. Favicon menyederhanakan detail itu agar kedua huruf terbaca di tab browser. Pada sampul, lapisan lembar formulir, kotak pilihan, dan diagram batang menggambarkan perjalanan dari isian ke hasil. Motif belimbing muncul sebagai aksen pada ilustrasi.

| Warna | Kode | Pemakaian |
| --- | --- | --- |
| Deep Slate Ink | `#2D3142` | Teks utama, bidang ikon dan footer |
| Lavender muda | `#C4B9E4` | Huruf t, lembar formulir dan aksen |
| Mint muda | `#A8DECF` | Huruf d, status navigasi dan ilustrasi |
| Aprikot muda | `#F5BDA8` | Titik monogram dan motif belimbing |
| Alabaster Pearl / Lavender Mist | `#FAF9F6` / `#F4F1FA` | Latar terang dan teks pada permukaan gelap |

Palet memakai warna tinta dan permukaan Bright Botanical Pastel dari blueprint dengan turunan pastel untuk logo. Gunakan teks gelap pada permukaan pastel. Beri ruang kosong minimal seperenam tinggi ikon di sekeliling komposisi. Pertahankan proporsi aset saat mengubah ukuran.

## Aset siap pakai

| Kebutuhan | Aset | Penggunaan |
| --- | --- | --- |
| Logo utama | [Master SVG](../../web-client/public/brand/teman-dinamis-logo.svg) · [PNG transparan](../../web-client/public/brand/teman-dinamis-logo.png) | Untuk katalog dan dokumen berlatar terang. Nama institusi sudah menyatu dengan logo. |
| Navbar | [Logo ringkas SVG](../../web-client/public/brand/teman-dinamis-navbar.svg) | Latar terang. Di prototipe, tombol logo membuka dasbor umum dan dapat diakses dengan keyboard. |
| Footer | [Logo untuk latar gelap SVG](../../web-client/public/brand/teman-dinamis-footer.svg) | Pakai di atas Deep Slate Ink. Teks berwarna terang dan aksen mint. |
| Favicon | [SVG](../../web-client/public/favicon.svg) · [ICO](../../web-client/public/favicon.ico) | SVG untuk browser modern. ICO mencakup ukuran 16, 32 dan 48 piksel. |
| Ikon aplikasi | [SVG](../../web-client/public/brand/teman-dinamis-icon.svg) · [192 px](../../web-client/public/brand/teman-dinamis-icon-192.png) · [512 px](../../web-client/public/brand/teman-dinamis-icon-512.png) · [Apple Touch 180 px](../../web-client/public/apple-touch-icon.png) | Ikon katalog, peluncur aplikasi atau pintasan perangkat. |
| Ilustrasi dan gambar berbagi | [Ilustrasi SVG](../../web-client/public/brand/teman-dinamis-cover.svg) · [PNG 1200 × 630](../../web-client/public/brand/teman-dinamis-cover.png) | Sampul presentasi dan gambar Open Graph pada halaman publik. Gunakan URL absolut sesuai origin saat rute publik tersedia. |

Sajikan isi `web-client/public/` dari akar situs. Pada tombol logo, beri nama aksesibel yang menjelaskan tujuan, misalnya “Teman Dinamis — buka dasbor umum”, dan gunakan `alt=""` pada gambar di dalamnya. Pada logo mandiri gunakan `alt="Teman Dinamis — Pemerintah Kota Depok"`. Gambar berbagi publik memakai ilustrasi generik dan tidak memuat identitas responden atau isi jawaban.

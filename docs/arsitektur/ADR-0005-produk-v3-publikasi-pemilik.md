# ADR 0005 Produk v3 dan publikasi oleh pemilik

**Keputusan rancangan diterima 15 November 2026; implementasi menunggu R1.** Pemilik proyek meminta pola pengalaman Google Forms, dashboard/koleksi tiga tampilan, kuis inti dengan fitur unggulan, serta signature sebagai kategori UI ke-13 untuk Daftar Hadir.

Keputusan mengenai kewenangan menggantikan bagian review/approve pada ADR-0004 dan master 2.1. Pemilik akun mengelola serta menerbitkan miliknya. Peran administratif mengelola sistem dan analitik sesuai scope; bukan hak menulis/menerbitkan seluruh konten. Kolaborasi/grading memakai izin objek yang eksplisit.

Snapshot immutable, revisi optimistis, RLS dan outbox/ACK teknis tetap diperlukan. ACK mesin tidak menjadi persetujuan atasan. Data/metadata approval terdahulu tidak dihapus; intent tertunda lama direkonsiliasi agar kewenangan nonpemilik tidak terbawa ke kebijakan baru.

13 adalah kategori antarmuka dengan pemetaan kanonis yang kompatibel. linear_scale, matrix_checkbox dan signature ditambahkan pada kontrak bertahap; date/time memakai varian. number_currency tetap ekstensi. Kuis membekukan grading config dan attempt; kunci tidak masuk participant projection. Signature visual adalah aset privat terikat jawaban dan tidak menjadi klaim TTE tersertifikasi.

Lima service Go, React/CSS native, Bright Botanical Pastel, nama Compose dan versi teknologi dipertahankan. Pekerjaan ini adalah pembaruan rancangan, tidak memberi efek perubahan role/DB/layanan saat dokumen ditulis. [Blueprint](../../BLUEPRINT.md) dan [fase](../pengembangan/FASE.md) menjadi acuan aktif; kontrak runtime lama tetap dipertahankan untuk migrasi.

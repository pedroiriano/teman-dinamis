# Peta perubahan dan status v3

**Keputusan pemilik 15 November 2026.** Paket ini mengemas pola Google Forms dengan dashboard/koleksi/editor, kuis serta unggulan terintegrasi, dan kategori signature untuk Daftar Hadir. Master Word mencatat rancangan saat keputusan dibuat. Status implementasi diperbarui pada [fase aktif](FASE.md).

| Area | Kondisi lama/implementasi | Keputusan v3 | Tindak lanjut |
| --- | --- | --- | --- |
| Beranda | Dashboard berizin, kartu buat, pilihan Kartu/Daftar/Tabel, pencarian dan pagination server | Galeri template, folder, favorit dan menu konteks terverifikasi lokal pada R2.2. | [Bukti R2.1](BUKTI-R2.1.md), [Bukti R2.2](BUKTI-R2.2.md) |
| Penyusun | Kartu edit langsung, tema, autosave, undo/redo, pemulihan, 13 kategori, toolbar, blok dan percabangan. R3.4 menambah pengaturan kuis privat. | Integrasi penerimaan dan penilaian mengikuti R4/R5. | [Bukti R3.1](BUKTI-R3.1.md) · [Bukti R3.2](BUKTI-R3.2.md) · [Bukti R3.3](BUKTI-R3.3.md) · [Bukti R3.4](BUKTI-R3.4.md) |
| Publikasi | Pemilik menentukan pengaturan dan menerbitkan langsung. R4.1a memasang command melalui gRPC dan ACK aktual. | Halaman dan penerimaan respons mengikuti R4.1b. | [Bukti R1.2](BUKTI-R1.2.md) · [Bukti R4.1a](BUKTI-R4.1a.md) |
| Kelola akses | Pemilik mengelola Lihat/Edit dan Penilai. Audit serta pencabutan berlaku per formulir. | R1.3 terverifikasi lokal. Operasi penilaian mengikuti R5. | [Bukti R1.3](BUKTI-R1.3.md) |
| Versi/aktivasi | Snapshot, outbox, publisher gRPC dan ledger consumer tersedia. ACK sesudah commit memakai identitas mTLS dan HMAC. | Aktivasi lokal terverifikasi. | R1.2, [R4.1a](BUKTI-R4.1a.md) |
| Kuis | Mode, kunci privat, poin, rubrik, umpan balik dan kebijakan nilai terverifikasi lokal pada R3.4. | Penilaian, pelepasan nilai kepada peserta, bank soal dan timer mengikuti R5. | [Bukti R3.4](BUKTI-R3.4.md), R5 |
| Tanda tangan | Kategori ke-13, capture dan PNG lokal di pratinjau. Template Daftar Hadir bawaan menyertakan signature pada draf baru. | Penerimaan aset privat dan PDF daftar hadir. | R4.2, R6.2 |
| Analitik | Fondasi/rancangan; mesin respons belum terintegrasi | Data nyata berizin, tren/statistik/ekspor terukur | R2.1, R6 |
| Unggulan | Perbandingan dan perhitungan numerik dasar tersedia di R3.3. | AI, konektor, sertifikat, kalkulasi lanjutan, offline dan template Depok. | R7 |

## Bukti yang boleh dirujuk

F1.1, F1.2, F1.3, F2.1 dan F2.2 mempunyai dokumen BUKTI tersendiri. Bukti tersebut milik scope/versinya; tidak membuktikan owner publish, 13 kategori, kuis atau dashboard baru.

F2.3 lama mempunyai source, migrasi 003/004, skrip API/browser dan log lokal pada .local. Log yang tersedia mencatat uji workflow, ACK sintetis, backfill dan regresi. Pekerjaan tersebut terhenti pada perubahan arah produk dan belum merupakan gerbang lulus v3. [Catatan titik henti](BUKTI-F2.3.md). Tidak menjalankan ulang stack/aplikasi saat konsolidasi dokumen ini.

R3 memiliki 13 kategori utama dan ekstensi nominal dengan profil v1/v2/v3. R4.1a menyediakan aktivasi gRPC aktual dan snapshot kuis privat. Halaman/kiriman respons, provider SSO/AI, grading, aset tanda tangan dan dashboard respons mengikuti fase berikutnya. CI remote/UAT/produksi memerlukan verifikasi tersendiri.

## Preservasi dan migrasi berikutnya

Pertahankan file sumber, master 2.1, snapshot/audit, volume, akun Super Admin, sesi/MFA dan secret. R1 membedakan peran sistem, kapabilitas pembuat dan owner/ACL. R1.2 mengidentifikasi command tertunda lama, menghentikan pelepasan intent nonpemilik tanpa konfirmasi, serta mempertahankan metadata review sebagai sejarah.

Jangan mengganti tipe/ID lama untuk mengejar angka 13. Tambahkan tipe/varian dan schema/profile version baru. Jangan menyamakan perender signature dengan bukti berkas tersimpan atau release score dengan approval form.

## Dokumen aktif dan historis

Aktif: BLUEPRINT.md edisi 3.0, master Word v3.0, FASE.md R0–R8, MATRIKS-FITUR-V3.md, contracts/rancangan-v3.md, ADR-0005 dan AGENTS.md.

Historis/kompatibilitas: master v1/v2.1, salinan blueprint/fase dalam arsip, bukti F1/F2, kontrak HTTP/IDL yang menggambarkan runtime lama, serta ADR-0004. Banner pada dokumen terkait menjelaskan perbedaannya. Kontrak aktual baru diterbitkan setelah irisan implementasinya diuji.

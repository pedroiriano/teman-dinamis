# Kontrak antarlayanan

[Rancangan kontrak v3](rancangan-v3.md) merupakan acuan fase baru. Kontrak HTTP/IDL terdahulu di bawah mencatat perilaku kompatibilitas aplikasi edisi 2.1.

[Kontrak kepemilikan dan izin R1.1](form-access-r11.md) mencatat kapabilitas pembuat, pemeriksaan owner/ACL dan batas workflow kompatibilitas.

[Pengelolaan akses R1.3](form-access-r13.md) menetapkan API pencarian terbatas, perubahan ACL, pencabutan, audit, dan kontrak penugasan Penilai untuk R5.

[Beranda dan koleksi R2.1](form-collection-r21.md) menetapkan ringkasan berizin, pencarian, pagination, status formulir, dan preferensi tampilan akun.

[Template dan organisasi koleksi R2.2](form-templates-r22.md) menetapkan galeri, izin template pribadi/unit, remap ID, folder, favorit, dan tindakan formulir.

[Penyusun dan riwayat revisi R3.1](form-editor-r31.md) menetapkan token tema, deskripsi pertanyaan, autosave, dan pemulihan dengan CAS.

| Kontrak yang dibuat pada fase implementasi | Pemilik dan bukti kompatibilitas |
| --- | --- |
| `openapi/` | Pemilik endpoint menentukan status, izin, lingkup, kursor dan bentuk error. Uji konsumen terhadap respons dan status lama. |
| `proto/` | Penyedia RPC mendefinisikan deadline, idempotensi, status transisi dan perilaku saat timeout. Pertahankan nomor field lama. |
| `events/` | Produsen menetapkan ID event, entitas, agregat, urutan, versi, waktu dan data minimum. Uji duplikat, urutan terbalik dan replay oleh konsumen. |
| `schema/` | Form Schema memiliki registry sepuluh tipe dan JSON Schema 2020-12. Web dan Submission memakai fixture yang sama untuk versi aktif maupun historis. |

Simpan contoh payload sintetis, hasil yang diharapkan dan perubahan konsumen pada kartu tugas. Sebelum menghapus field, buktikan bahwa tidak ada konsumen atau data versi lama yang masih memerlukannya.

[Kontrak HTTP IAM](iam-http.md) mencatat jalur browser dan evaluasi izin F1.3.

[Kontrak draf Form Schema](form-schema-http.md) mencatat scope, pemilik, kursor, dan penolakan revisi lama pada F2.1.

[Kontrak sepuluh tipe F2.2](schema/README.md) mencatat registry kanonis, JSON Schema 2020-12, fixture portabel, kondisi, metadata dan sumber opsi terdaftar.

[Publikasi mandiri R1.2](form-publication-r12.md) menjelaskan transisi, revisi, izin serta snapshot. [Workflow F2.3](form-schema-http.md#workflow-dan-versi-terbit-f23) menyimpan riwayat alur lama. [Kontrak aktivasi](form-activation.md) dan [IDL gRPC](proto/form_activation.proto) menetapkan identitas perintah, urutan, ACK dan kewajiban consumer R4.1a.

[Aktivasi aktual R4.1a](form-activation-r41a.md) menjelaskan mTLS, material privat, publisher, ledger consumer, profil skema dan ACK setelah commit.

R4.1b: [penerimaan publik, kuota dan receipt](submission-intake-r41b.md). Modul Go `contracts/form` memiliki tipe, compiler dan validator domain kanonis yang dipakai Form Schema serta Submission; fixture tetap berada pada pemilik registry dan diuji kedua layanan.

[Kontrak kebijakan PDP dan ekstensi komponen](pdp-policy-and-extensions.md) (mengacu [ADR-0006](../docs/arsitektur/ADR-0006-kebijakan-pdp-dan-ekstensi-komponen.md), disetujui Owner untuk Fase P1–P3) menetapkan deteksi pola Data Pribadi, pembatasan izin per OPD/Bidang/Unit Kerja, enkripsi tingkat field, masking, retensi, panduan PDP di UI, serta peta ekstensi komponen bergaya Clappia (implementasi runtime berjalan bertahap di P1–P3; fondasi kapabilitas IAM v4 sudah lulus lokal).

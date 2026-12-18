# Kontrak identitas untuk draf lokal

| Elemen | Keputusan F2.1 |
| --- | --- |
| Status dan tanggal | Diterapkan lokal pada 15 November 2026. |
| Kebutuhan | Form Schema harus memeriksa sesi serta penugasan terkini tanpa membaca tabel IAM. Form Creator hanya mengubah draf miliknya. |
| Keputusan | IAM menyediakan endpoint HTTP internal khusus Form Schema, dilindungi secret antarlayanan yang terpasang pada kedua container. Form Schema memanggil endpoint pada setiap permintaan, dengan timeout dan penolakan akses bila IAM gagal. |
| Kepemilikan data | IAM memiliki sesi, entitas, unit dan izin. Form Schema memiliki ID draf/field, pemilik draf, revisi dan perubahan. Scope diperiksa IAM sebelum operasi draf dan diterapkan dalam konteks transaksi PostgreSQL. |
| Konsistensi simpan | Row lock dan revisi asal diperiksa dalam satu transaksi. Satu pembaruan dari revisi yang sama dapat commit. Editor yang mendapat konflik mempertahankan nilai lokal. |
| Konsekuensi | Kontrak HTTP memakai adapter IAM yang sudah tersedia pada stack lokal. Pemanggil menerima UUID aktor hanya melalui endpoint internal. Integrasi gRPC dari roadmap dapat memakai kontrak yang sama saat transport itu diimplementasikan. |
| Tindak lanjut | Sebelum pemakaian lintas host, tetapkan TLS dan identitas layanan sesuai lingkungan. F2.2 memperluas registry field, F2.3 menambahkan versi terbit. |

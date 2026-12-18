# Kartu kerja penyesuaian kontrol ruang kerja

| Elemen | Isi |
| --- | --- |
| Tujuan | Pencarian instan lintas halaman dan konten, tabel dan grafik interaktif, kontrol visual konsisten, Dropzone privat dan hapus formulir kosong. |
| Lingkup | React, Form Schema, Submission Engine, gRPC privat, PostgreSQL, Nginx dan ClamAV. |
| Penerimaan | Navigasi dari Ctrl+K, tabel berizin dengan kursor server, detail grafik, modal dan menu via keyboard/ponsel, unggah dipindai, respons terlindungi saat penghapusan beradu dengan intake. |
| Risiko | Kebocoran pencarian lintas scope, pengiriman lampiran palsu atau asing, race penghapusan, kehilangan fokus dan layar kecil. |
| Cara pembuktian | Modul terdampak, smoke API dari fixture sintetis, satu desktop dan satu ponsel. |
| Handoff | [Kontrak](../../contracts/workspace-interactions.md) dan [bukti](BUKTI-KONTROL-RUANG-KERJA.md). |

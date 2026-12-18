# Kartu tugas F2.2 · Sepuluh tipe dan validasi skema

| Elemen | Isi aktual |
| --- | --- |
| Tujuan dan fase | Perancang berizin menyusun beberapa pertanyaan, mengatur sepuluh tipe, kondisi, metadata, urutan, menyimpan dan mempratinjau draf pada stack lokal. Prasyarat F2.1 terverifikasi. |
| Lingkup | Form Schema sebagai pemilik tulis/migrasi, React sebagai konsumen HTTP/registry, gateway untuk batas payload, skrip pengujian dan CI. Kontrak IAM tetap. |
| Penerimaan | Draf lama tetap dapat diedit; sepuluh tipe tersimpan/reload; ID dan snapshot lama terjaga; kondisi invalid ditolak; 409 tidak menghapus edit; akses tenant/unit/pemilik terisolasi; keyboard/ponsel berfungsi; render terukur <50 ms pada fixture tercatat. |
| Risiko dan kontrol | Migrasi aditif, RLS pada riwayat, snapshot atomik, izin kolom dibatasi, sumber opsi HTTPS berizin lingkup, tidak menerima berkas/jawaban pada F2.2. Secret dan volume existing dipertahankan. |
| Rencana terlaksana | Model kompatibel → registry/compiler/fixture → penyimpanan/snapshot/duplikasi → editor/renderer → unit/integrasi/browser → perbaikan aksesibilitas dan kompatibilitas → dokumentasi bukti. |
| Verifikasi | [Bukti F2.2](BUKTI-F2.2.md), [kontrak](../../contracts/form-schema-http.md), [fixture dan aturan](../../contracts/schema/README.md). Identitas sumber/image dicatat tanpa mengarang SHA Git. |
| Handoff | F2.3 melanjutkan state draf/peninjauan/persetujuan/publikasi dan kontrak aktivasi. Tidak ada PR/CI jarak jauh karena workspace belum menjadi checkout Git dengan remote. |

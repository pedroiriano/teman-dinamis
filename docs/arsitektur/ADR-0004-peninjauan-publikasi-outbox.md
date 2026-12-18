# ADR-0004 · Peninjauan revisi, versi terbit dan outbox

**Historis untuk F2.3 lokal, 15 November 2026.** Keputusan kewenangan produk aktif mengikuti [ADR-0005](ADR-0005-produk-v3-publikasi-pemilik.md). Gunakan kembali versi dan outbox dari implementasi ini pada fase yang relevan.

Identitas draf F2.1/F2.2 tetap menjadi identitas formulir. Tabel workflow menyimpan kode, kebijakan, status peninjauan, target dan keadaan efektif. Baris draf adalah salinan kerja; tabel versions menyimpan snapshot terbit immutable. Pengelola dapat menyunting salinan kerja tanpa memutasi versi yang dipasang pada mesin penerimaan.

Izin IAM `form:publish:approve` mengendalikan konfigurasi kebijakan, persetujuan, pengembalian, publikasi, tutup/buka dan arsip. Izin membuat/menyunting saja tidak mencukupi. Form Creator mengajukan draf miliknya lewat RLS. Tidak ada penambahan peran atau pemberian izin persetujuan kepada verifier. Blueprint tidak mewajibkan dua orang berbeda; pemegang izin persetujuan dapat menyetujui drafnya sendiri. Kebijakan default tetap membutuhkan peninjauan.

Persetujuan mengikat revisi draf dan pengaturan publikasi. Edit draf atau perubahan kebijakan/pengaturan membatalkannya. Nomor revisi workflow terpisah dari revisi isi draf; mutasi memeriksa keduanya. Urutan kunci transaksi selalu draf → workflow → command.

Publikasi membentuk snapshot immutable dan command bernomor urut, bersama target workflow dan jurnal idempoten. Efek tidak dinyatakan aktif sebelum ACK sah untuk command terkini. Tutup/arsip boleh mendahului aktivasi tertunda. Buka kembali memakai versi terbit yang telah diakui, bukan draf kerja. Arsip terminal; tidak ada hard delete atau reset data.

Antrean mempunyai claim ber-lease, retry dan deduplikasi. Satu fungsi SECURITY DEFINER dengan search_path tetap dapat mengambil satu item antrean; PUBLIC tidak memiliki hak eksekusi. Pengecualian owner hanya berlaku pada tabel commands, bukan draf/versi. Runtime tetap dibatasi RLS dan tidak dapat mengubah isi snapshot/envelope, identitas workflow atau jurnal audit.

Migrasi 003 menambah tabel baru. Audit menemukan bahwa FORCE RLS juga membatasi form_owner ketika melakukan backfill. Migrasi 004 memperbaiki representasi legacy kosong dan mengisi workflow/snapshot terbaru yang belum ada lewat migrator administratif, tanpa melonggarkan policy aplikasi. Trigger deferred mengisi workflow untuk penulis F2.2 yang belum mengenalnya. ID/revisi/data bisnis dan snapshot yang sudah ada dipertahankan.

Kontrak produksi antarlayanan tetap gRPC sebagaimana blueprint. F2.3 menerbitkan IDL dan menguji produsen melalui HTTP harness lokal pada profil ops dengan entitas sintetis eksplisit. Server normal tidak memakai adapter tersebut dan tidak membuat ACK otomatis. SDK/transport gRPC, consumer durable serta gerbang submit atomik merupakan integrasi F3. [Kontrak aktivasi](../../contracts/form-activation.md).

Mode publik/token/SSO, jadwal, kuota dan opt-in indeks adalah konfigurasi berversi. F2.3 tidak membuka endpoint pengisian atau menyalakan SSO/pengindeksan. Snapshot, pratinjau dan workflow tetap privat, noindex dan no-store.

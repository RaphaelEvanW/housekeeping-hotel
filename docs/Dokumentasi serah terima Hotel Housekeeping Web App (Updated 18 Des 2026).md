# Dokumentasi Serah Terima Hotel Housekeeping Web App

**Dec 18, 2026 · Versi Aplikasi `0.1.0` (cabang `fix/feature`, commit `ecf55cc`)** · Raphael Evan Wijayanto

Dokumen ini disusun sebagai panduan serah terima pengelolaan aplikasi web **Hotel Housekeeping** (Next.js) kepada pengelola berikutnya. Isinya mencakup gambaran umum aplikasi, arsitektur dan model stok, pembagian role, proses bisnis, proses audit stok (termasuk mekanisme freeze dan stok cadangan), referensi tabel database, tampilan dan navigasi, API dan layanan server, pengaturan aplikasi, serta temuan, risiko, dan panduan pemeliharaan.

Aplikasi ini adalah produk **terpisah** dari aplikasi AppSheet *HK APP-DEV - Stock Refactor* yang berjalan paralel. Keduanya tidak berbagi database, tidak saling memanggil API, dan tidak menyinkronkan data. Aplikasi AppSheet hanya menjadi acuan alur kerja bisnis (lihat dokumen serah terimanya yang terpisah).

## Daftar Isi

1. [Ringkasan](#1-ringkasan)
   - [Alur utama aplikasi](#alur-utama-aplikasi)
   - [Gambaran role dan pembagian tugas](#gambaran-role-dan-pembagian-tugas)
2. [Arsitektur, sumber data, dan model stok](#2-arsitektur-sumber-data-dan-model-stok)
   - [Teknologi yang dipakai](#teknologi-yang-dipakai)
   - [Struktur kode](#struktur-kode)
   - [Tabel per kelompok](#tabel-per-kelompok)
   - [Cara stok dihitung](#cara-stok-dihitung)
   - [Jenis pergerakan](#jenis-pergerakan)
3. [Peran pengguna dan hak akses](#3-peran-pengguna-dan-hak-akses)
   - [Matriks izin](#matriks-izin)
   - [Aturan akses yang perlu diketahui](#aturan-akses-yang-perlu-diketahui)
4. [Proses bisnis](#4-proses-bisnis)
   - [Barang dan tambah stok](#barang-dan-tambah-stok)
   - [Tamu dan peminjaman](#tamu-dan-peminjaman)
   - [Pengembalian](#pengembalian)
   - [Maintenance](#maintenance)
   - [Kehilangan barang dan penyelesaiannya](#kehilangan-barang-dan-penyelesaiannya)
   - [Penonaktifan dan reaktivasi jenis barang](#penonaktifan-dan-reaktivasi-jenis-barang)
5. [Proses audit stok](#5-proses-audit-stok)
   - [Tabel audit](#tabel-audit)
   - [Tahapan proses](#tahapan-proses)
   - [Mekanisme freeze stok dan stok cadangan (reserve)](#mekanisme-freeze-stok-dan-stok-cadangan-reserve)
   - [Angka ringkasan audit](#angka-ringkasan-audit)
   - [Status penyelesaian modul audit](#status-penyelesaian-modul-audit)
6. [Referensi tabel dan kolom](#6-referensi-tabel-dan-kolom)
   - [Pola penguncian dan konsistensi](#pola-penguncian-dan-konsistensi)
7. [Tampilan dan navigasi](#7-tampilan-dan-navigasi)
   - [Navigasi utama dan menu](#navigasi-utama-dan-menu)
   - [Halaman penting](#halaman-penting)
   - [Komponen UI bersama](#komponen-ui-bersama)
8. [API dan layanan server](#8-api-dan-layanan-server)
   - [Kelompok endpoint](#kelompok-endpoint)
   - [Aturan umum endpoint tulis](#aturan-umum-endpoint-tulis)
9. [Pengaturan aplikasi](#9-pengaturan-aplikasi)
10. [Temuan dan risiko](#10-temuan-dan-risiko)
11. [Panduan bagi pengelola berikutnya](#11-panduan-bagi-pengelola-berikutnya)

---

## 1. Ringkasan

**Hotel Housekeeping** adalah aplikasi web full-stack untuk mengelola inventaris barang pinjaman tamu, peminjaman, pengembalian, maintenance, penanganan barang hilang, audit stok, dan riwayat operasional hotel, untuk departemen **Housekeeping (HK)** dan **Food & Beverage (FB)**. Stok dicatat berbasis **jumlah** (*quantity*) per jenis barang, per lokasi, dan per status. Peminjaman dicatat per **nomor kamar** dengan **tanda tangan tamu**.

| Hal | Nilai |
|---|---|
| Jenis aplikasi | Aplikasi web mandiri (Next.js App Router, TypeScript), bahasa antarmuka Indonesia |
| Versi paket | `0.1.0` (`package.json`) |
| Cabang dan commit terakhir | `fix/feature`, `ecf55cc` (26 commit di atas `main`) |
| Pull request | PR #1 di GitHub (`RaphaelEvanW/housekeeping-hotel`), siap ditinjau, belum digabung |
| Sumber data | Database PostgreSQL 17 (Docker lokal untuk pengembangan), dikelola lewat Prisma 7 |
| Login | Email dan kata sandi lewat Better Auth. Pendaftaran mandiri dinonaktifkan; akun dibuat oleh System Admin |
| Halaman awal setelah login | `/start`, yang mengarahkan ke menu pertama yang boleh dibuka role pengguna |
| Role | 9 role (4 operasional, 1 audit, 3 pemantau, 1 administrator) |
| Halaman | 17 halaman di area kerja, ditambah login, akses ditolak, dan halaman awal |
| Endpoint | 74 route handler di bawah `/api` |
| Migrasi database | 31 migrasi |
| Tes otomatis | 98 file, 1513 tes (unit dan integrasi), semuanya lulus pada pemeriksaan terakhir |
| Status produksi | **Belum dinyatakan siap produksi.** Target hosting, backup/restore, dan uji end-to-end dengan sesi nyata belum diputuskan atau dibuktikan |

### Alur utama aplikasi

Secara garis besar, aplikasi menjalankan enam alur operasional yang saling terhubung:

1. **Tambah Barang dan Tambah Stok** — *Tambah Barang* membuat jenis barang baru (pada departemen pembuat). *Tambah Stok* menambah jumlah barang yang sudah ada ke satu lokasi penerimaan, dengan foto wajib. Stok bertambah di status `READY` dan dicatat sebagai `STOCK_IN` pada ledger.
2. **Peminjaman ke Tamu (`BORROW`)** — Staf membuka form **Peminjaman baru** dari header, mengisi nomor kamar dan daftar barang, melampirkan foto, dan meminta tamu menandatangani. Stok siap berkurang secara atomik dan kewajiban pinjaman tercatat per baris. Kunjungan tamu untuk kamar itu dipakai atau dibuat otomatis.
3. **Pengembalian (`RETURN`)** — Dari detail tamu, staf menerima barang kembali (sebagian atau seluruhnya) dengan tanda tangan tamu. Barang baik kembali ke stok siap. Barang rusak, atau barang baik yang dicentang **Perlu maintenance**, langsung masuk **Dalam maintenance** dan sebuah kasus maintenance dibuat otomatis.
4. **Maintenance dan Verifikasi** — Kasus maintenance dijalankan: *Mulai* (siap → dalam perawatan) → *Selesai maintenance* (→ pending verifikasi) → *Verifikasi Supervisor* (layak → stok siap, belum layak → kembali dalam perawatan). Supervisor juga dapat melakukan *rilis* langsung.
5. **Kehilangan Barang** — Barang pinjaman yang tidak kembali dilaporkan hilang, diputuskan Supervisor, lalu diselesaikan lewat penggantian, kompensasi, atau write-off (disetujui Management), atau ditemukan kembali. Stok tanpa pinjaman yang hilang dilaporkan dan dikonfirmasi tersendiri.
6. **Audit Stok (`STOCK_ADJUSTMENT`)** — Tim audit membuat sesi per departemen (`DRAFT`), menentukan barang yang masuk scope dan **stok cadangan (reserve)** yang boleh tetap dipinjam, lalu memulai sesi (`ACTIVE`). Selama sesi aktif, stok gudang barang dalam scope **dibekukan**. Setelah hitungan gudang dan cek pinjaman/maintenance lengkap, sesi diselesaikan (`COMPLETED`), selisih ditulis ke ledger, dan freeze dilepas.

### Gambaran role dan pembagian tugas

Hak akses ditentukan oleh role yang tercatat pada akun pengguna (tabel `user_role`). Satu pengguna boleh memegang beberapa role dan izinnya digabung. Role dibagi menjadi empat kelompok:

- **Operasional Departemen (`HK_STAFF`, `HK_SUPERVISOR`, `FB_STAFF`, `FB_SUPERVISOR`)** — Menjalankan transaksi harian (tambah barang/stok, peminjaman, pengembalian, laporan kehilangan, maintenance) hanya untuk barang departemennya. Supervisor menambah keputusan: keputusan kehilangan dan penyelesaian, verifikasi, pensiun/reaktivasi, penonaktifan jenis, dan pengajuan write-off.
- **Tim Audit (`AUDIT`)** — Satu-satunya role yang dapat membuat dan menjalankan sesi audit stok. Melihat kedua departemen.
- **Pemantau dan Manajemen (`FRONT_OFFICE`, `DUTY_MANAGER`, `MANAGEMENT`)** — Akses baca ke kedua departemen. `MANAGEMENT` juga menyetujui write-off dan dapat melihat audit.
- **Administrator (`SYSTEM_ADMIN`)** — Mengelola akun dan akses. Tidak otomatis boleh operasi stok atau menyetujui keputusan bisnis.

---

## 2. Arsitektur, sumber data, dan model stok

### Teknologi yang dipakai

| Lapisan | Teknologi |
|---|---|
| Kerangka web | Next.js `16.4.3` (App Router), React `19.3.0`, TypeScript strict |
| Gaya | Tailwind CSS 4, token `ws-*`, ikon Phosphor, font Inter |
| Database | PostgreSQL 17 (Docker), Prisma `7.10.0` dengan adapter `pg` |
| Autentikasi | Better Auth `1.7.7` (email + kata sandi, tanpa pendaftaran mandiri) |
| Validasi | Zod `4.6.7` di setiap input server |
| Gambar | `sharp` untuk konversi tanda tangan dan foto |
| Pengujian | Vitest `4.1.11` (unit dan integrasi dengan database nyata) |

Next.js versi ini memiliki perubahan API dibanding versi lama. Sebelum menulis kode kerangka, baca panduan yang terpasang di `node_modules/next/dist/docs/` (lihat `AGENTS.md`).

### Struktur kode

| Lokasi | Isi |
|---|---|
| `src/app/(workspace)/...` | Halaman area kerja yang butuh login (dashboard, inventaris, tamu, maintenance, kehilangan, audit, riwayat, administrasi) |
| `src/app/api/...` | Route handler (74 endpoint) |
| `src/app/login`, `src/app/access-denied`, `src/app/start` | Halaman publik dan pengarah |
| `src/server/*.ts` | Logika domain sisi server: layanan transaksi, input Zod, daftar/baca, guard Department, audit, foto |
| `src/lib/*.ts` | Utilitas yang aman dipakai klien: izin (`permissions.ts`), navigasi, label, filter live |
| `src/components/*` | Komponen UI bersama (sidebar, tautan tertunda, tanda tangan, filter live, logo) |
| `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed-reference.ts` | Skema, migrasi berversi, dan seed referensi |
| `scripts/*` | Skrip bantu (akun dev, migrasi DB uji, backfill stok lama, audit foto) |
| `tests/unit`, `tests/integration` | 59 file tes unit dan 39 file tes integrasi |
| `docs/*` | Konteks kerja (`CONTEXT.md`), catatan kemajuan (`DEVLOG.md`), desain, dan catatan teknis |
| `PROJECT.md`, `AGENTS.md` | Spesifikasi bisnis (sumber kebenaran) dan aturan kerja agen |

Kode yang menyentuh database ditandai `server-only` dan tidak boleh diimpor ke komponen klien. `src/server/db.ts` membuat klien Prisma tunggal dengan adapter PostgreSQL.

### Tabel per kelompok

Skema memiliki 36 model. Berikut pengelompokannya (nama tabel fisik memakai `snake_case`, lihat bagian 6):

| Kelompok | Model |
|---|---|
| Akun dan akses | `User`, `Session`, `Account`, `Verification`, `Role`, `UserRole` |
| Master | `Location`, `Item`, `ItemPhoto` |
| Stok (model kuantitas, aktif) | `StockBatch`, `StockBatchPhoto`, `StockBalance`, `StockMovement` |
| Tamu dan peminjaman (aktif) | `GuestVisit`, `Borrowing`, `StockBorrowingLine`, `StockIssueAllocation`, `StockBorrowingPhoto` |
| Pengembalian (aktif) | `ReturnBatch`, `StockReturnLine`, `StockReturnPhoto` |
| Maintenance stok (aktif) | `StockMaintenanceEntry`, `StockMaintenanceRelease` |
| Audit stok | `StockAudit`, `StockAuditScopeItem`, `StockAuditCheckDetail`, `StockAuditLog` |
| Kehilangan dan penyelesaian | `BorrowingLossReport`, `BorrowingLossSettlement`, `BorrowingLossSettlementPhoto` |
| Penonaktifan jenis barang | `ItemDeactivationRequest` |
| Model unit fisik lama (untuk riwayat dan penyelesaian lama) | `ItemUnit`, `ItemUnitPhoto`, `BorrowingLine`, `ReturnLine` |
| Jejak audit umum | `AuditEvent` |

**Dua generasi model hidup berdampingan.** Model awal berbasis unit fisik (`ItemUnit`, `BorrowingLine`, `ReturnLine`) masih ada untuk riwayat dan penyelesaian pinjaman lama. Alur baru memakai model kuantitas (`stock_*`). Baris pinjaman unit lama yang sudah punya padanan `stock_borrowing_line` dihitung sekali (`src/server/legacy-outstanding.ts`).

### Cara stok dihitung

Stok **tidak** disimpan sebagai satu angka. Angka dihitung dari dua sumber (`src/server/item-stock-summary.ts`):

| Angka | Sumber |
|---|---|
| Siap dipinjam (`ready`) | Jumlah `stock_balance` berstatus `READY` pada lokasi aktif selain `WITH_GUEST`. Bernilai 0 bila jenis barang nonaktif |
| Dalam maintenance (`inCare`) | `stock_balance` berstatus `IN_CARE` |
| Pending verifikasi | `stock_balance` berstatus `PENDING_VERIFICATION` |
| Hilang (`missing`), Dikonfirmasi hilang (`lost`), Pensiun (`retired`) | `stock_balance` berstatus `MISSING`, `LOST`, `RETIRED` |
| Dipinjam (`borrowed`) | Jumlah `outstandingQuantity` pada `stock_borrowing_line` |

`stock_balance` memiliki kunci gabungan (jenis barang, lokasi, status). Setiap transaksi stok juga menulis satu atau lebih baris ke `stock_movement` (ledger *append-only*) dalam transaksi database yang sama. Saldo adalah angka operasional; ledger adalah jejak pergerakan dan dasar riwayat global.

Saat barang dibekukan oleh audit aktif, ringkasan juga memuat `isAuditFrozen`, `auditReservedQty`, dan `auditAvailableReserve` (batas yang masih boleh dipinjam).

### Jenis pergerakan

Ledger `stock_movement` memakai enum `StockMovementType` dan perpindahan status (`fromStatus` → `toStatus`):

| Jenis | Arti | Perpindahan umum |
|---|---|---|
| `OPENING` | Saldo awal | `OPENING → AVAILABLE` |
| `STOCK_IN` | Tambah stok | `OPENING → AVAILABLE` |
| `BORROW` | Peminjaman ke tamu | `AVAILABLE → BORROWED` |
| `RETURN` | Pengembalian | `BORROWED → AVAILABLE` (baik) atau `BORROWED → MAINTENANCE` (rusak/perlu maintenance) |
| `CONDITION_TRANSFER` | Perpindahan kondisi, mis. barang gudang masuk maintenance | `AVAILABLE → MAINTENANCE` |
| `MAINTENANCE_RELEASE` | Rilis dari maintenance ke stok siap | `MAINTENANCE/PENDING_VERIFICATION → AVAILABLE` |
| `STOCK_ADJUSTMENT` | Koreksi selisih hasil audit | `ADJUSTMENT ↔ AVAILABLE` |

Status ledger: `OPENING`, `AVAILABLE`, `BORROWED`, `MAINTENANCE`, `PENDING_VERIFICATION`, `ADJUSTMENT`. Kolom `movementKey` unik dipakai sebagai kunci anti-dobel (mis. `AUDIT-<scopeItemId>`); fungsi `recordStockMovement` melewati penulisan bila kunci sudah ada.

---

## 3. Peran pengguna dan hak akses

Hak akses ditentukan di server oleh `src/lib/permissions.ts`. Pengguna wajib berstatus aktif (`user.isActive`). Sesi tidak dapat dibuat untuk akun nonaktif.

| RoleCode | Nama | Kewenangan di aplikasi |
|---|---|---|
| `HK_STAFF` | Housekeeping Staff | Seluruh operasi harian untuk barang departemen HK: tambah barang/stok, tamu, peminjaman, pengembalian, laporan kehilangan, maintenance, pengajuan penonaktifan |
| `HK_SUPERVISOR` | HK Supervisor | Sama dengan staf, ditambah keputusan kehilangan dan penyelesaian, verifikasi, pensiun dan reaktivasi, keputusan/reaktivasi penonaktifan jenis, pengajuan write-off |
| `FB_STAFF` | Food & Beverage Staff | Sama dengan `HK_STAFF`, untuk barang departemen FB |
| `FB_SUPERVISOR` | Food & Beverage Supervisor | Sama dengan `HK_SUPERVISOR`, untuk departemen FB |
| `AUDIT` | Stock Auditor | Melihat kedua departemen; satu-satunya role dengan `audit:manage` (membuat, memulai, mengisi, menyelesaikan, membatalkan sesi audit) |
| `FRONT_OFFICE` | Front Office | Hanya melihat (kedua departemen) |
| `DUTY_MANAGER` | Duty Manager | Hanya melihat (kedua departemen) |
| `MANAGEMENT` | Management | Melihat semua, melihat audit, dan satu-satunya role yang menyetujui write-off |
| `SYSTEM_ADMIN` | System Admin / IT | Administrasi akun saja. Dapat melihat kedua departemen tetapi tidak boleh operasi stok atau menyetujui write-off |

### Matriks izin

Izin dikelompokkan menurut daftar role (`permissionRoles`). *Peran operasional* = 4 role HK/FB; *Pemantau* = 4 role operasional + `AUDIT`, `FRONT_OFFICE`, `DUTY_MANAGER`, `MANAGEMENT`.

| Kelompok izin | Izin | Role yang berhak |
|---|---|---|
| Lihat | `dashboard`, `inventory`, `guests`, `borrowing`, `returns`, `maintenance`, `loss`, `history` (`:view`) | Pemantau |
| Audit | `audit:view` | `AUDIT`, `MANAGEMENT` |
| Audit | `audit:manage` | `AUDIT` |
| Administrasi | `administration:view`, `administration:users:create`, `administration:users:update` | `SYSTEM_ADMIN` |
| Tamu | `guests:create`, `guests:update`, `guests:checkout` | Operasional |
| Peminjaman dan pengembalian | `borrowing:create`, `returns:create` | Operasional |
| Barang | `inventory:item:create`, `:update`, `inventory:stock:add`, `inventory:unit:update`, `inventory:item:deactivation:request`, `:cancel` | Operasional |
| Barang (khusus Supervisor) | `inventory:item:deactivation:decide`, `inventory:item:reactivate`, `inventory:unit:retire`, `inventory:unit:reactivate`, `inventory:unit:missing:confirm-loss` | Supervisor HK/FB |
| Kehilangan | `loss:report`, `loss:recover`, `loss:settle:propose` | Operasional |
| Kehilangan (khusus Supervisor) | `loss:decide`, `loss:settle:decide`, `write-off:propose` | Supervisor HK/FB |
| Write-off | `write-off:approve` | `MANAGEMENT` |
| Maintenance dan unit | `maintenance:handover`, `maintenance:receive`, `inventory:unit:damage:report`, `:condition:update`, `:missing:report`, `:missing:recover`, `:lost:recover` | Operasional |
| Verifikasi | `inspection:verify` | Supervisor HK/FB |

### Aturan akses yang perlu diketahui

- **Login**: email dan kata sandi lewat Better Auth. Pendaftaran mandiri (`disableSignUp`) dan pembaruan profil mandiri (`/update-user`) dinonaktifkan. Akun hanya dibuat oleh `SYSTEM_ADMIN` (atau skrip akun dev di lokal). Kata sandi minimal 12 karakter saat dibuat atau diganti lewat Better Auth.
- **Dua jenis cakupan Department.** `getViewableDepartments` untuk *membaca* (Audit, Management, System Admin, Front Office, Duty Manager melihat HK dan FB; role HK/FB hanya departemennya). `getOperableDepartments` untuk *semua mutasi* (HK_* → HK, FB_* → FB). Jangan pernah memakai fungsi *viewable* untuk guard mutasi.
- **Barang di luar cakupan tampak "tidak ditemukan"** (404) pada pembacaan, dan memberi `403 DEPARTMENT_FORBIDDEN` pada mutasi.
- **Role gabungan** menggabungkan izin. Contoh `SYSTEM_ADMIN` + `FB_STAFF` dapat mengelola akun dan mengoperasikan stok FB, tetapi tetap tidak dapat mengoperasikan stok HK.
- **System Admin tidak otomatis boleh operasi.** Izin bisnis mengikuti role yang benar-benar dimiliki. Pengelola akun dapat membuat akun, mengaktifkan/menonaktifkan, memberi atau mencabut role HK dan Management dengan alasan wajib dan tercatat. Sistem melindungi **System Admin aktif terakhir** agar tidak dinonaktifkan atau kehilangan aksesnya. Tidak ada pelindung serupa untuk Management.
- **Penegakan di server.** Menyembunyikan tombol di UI bukan otorisasi. Setiap endpoint tulis memeriksa izin, cakupan Department, dan ketersediaan stok di server.
- **Daftar lokasi penerimaan dipakai bersama lintas Department** (keputusan owner 18 Desember 2026).

---

## 4. Proses bisnis

Semua proses tulis berjalan dalam **transaksi database atomik** dan aman terhadap permintaan bersamaan. Pencatatan ke `stock_movement` dilakukan oleh layanan server, bukan oleh pengguna.

### Barang dan tambah stok

- **Tambah Barang** membuat jenis barang (`item`). Nama dinormalisasi (huruf kecil, spasi dirapikan) dan **unik**, sehingga variasi huruf besar/kecil atau spasi tidak menghasilkan duplikat. Barang baru masuk ke departemen pembuat; dropdown departemen hanya muncul untuk pengguna yang dapat mengoperasikan lebih dari satu departemen (field `department` di `POST /api/items` harus termasuk departemen yang boleh dioperasikan).
- **Tambah Stok** menambah jumlah untuk jenis barang yang sudah ada. Staf memilih **satu lokasi penerimaan** untuk seluruh jumlah dan melampirkan **foto wajib**. Hasilnya: `stock_batch`, saldo `READY` bertambah, ledger `STOCK_IN`. Ditolak dengan `AUDIT_FROZEN` bila barang sedang dibekukan audit.
- Halaman **Inventaris** menampilkan jumlah menurut status tanpa rincian lokasi (Siap dipinjam, Dipinjam, Dalam maintenance, Pending verifikasi, Hilang, Dikonfirmasi hilang, Pensiun). Kartu atau baris barang dapat diklik ke detail. Barang dengan stok kosong atau nonaktif ditampilkan dengan foto abu-abu dan lencana *Stok kosong* / *Nonaktif*.

### Tamu dan peminjaman

- Hanya tamu terdaftar yang meminjam. Pendaftaran baru cukup **nomor kamar**; nama, nomor booking, dan tanggal menginap bersifat opsional/kosong untuk kunjungan baru. Kamar dibandingkan tanpa membedakan huruf besar/kecil. Kamar yang masih berstatus `STAYING` ditolak dengan `409 POSSIBLE_DUPLICATE` dan menyertakan `matchingVisitId`. Label kunjungan tanpa nama: `Kamar <nomor>`.
- **Peminjaman baru** dibuka dari tombol di header (varian `header` dari `IssueBorrowingDialog`). Form berisi nomor kamar, daftar barang beserta jumlah, foto, nama penanda tangan, dan **tanda tangan tamu yang wajib** (kanvas dengan mode layar penuh). Kunjungan `STAYING` untuk kamar itu dipakai, atau dibuat dalam transaksi yang sama.
- Server memeriksa ulang ketersediaan: jumlah tidak boleh melebihi stok siap. Bila barang dibekukan audit aktif, jumlah juga dibatasi cadangan audit (`AUDIT_RESERVE_EXCEEDED`). Barang di luar departemen operasi pengguna ditolak (`DEPARTMENT_FORBIDDEN`).
- Hasil: satu baris `borrowing` per kejadian peminjaman, satu `stock_borrowing_line` per jenis barang (`issuedQuantity`, `outstandingQuantity`), alokasi per lokasi (`stock_issue_allocation`), foto dan tanda tangan, saldo `READY` berkurang, ledger `BORROW`. Tanda tangan dikonversi ke WebP, divalidasi (kosong atau blank ditolak `SIGNATURE_REQUIRED`/`INVALID_PHOTO`), dan hanya dapat dibaca lewat endpoint bertanda izin.
- **Checkout tamu** dengan pinjaman yang belum kembali meminta konfirmasi (`acknowledgeOutstanding`). Checkout tidak menutup kewajiban dan tidak memblokir pengembalian di kemudian hari; hanya peminjaman *baru* yang mensyaratkan status `STAYING`.

### Pengembalian

- Pengembalian dilakukan **per kunjungan tamu** dari detail tamu: staf memilih baris pinjaman yang masih terbuka dan jumlah yang benar-benar kembali, lalu tamu menandatangani. **Pengembalian sebagian** didukung; baris pinjaman asal hanya berkurang sebesar jumlah yang diterima. Satu transaksi disimpan seluruhnya atau tidak sama sekali.
- Setiap baris menampilkan checkbox **Perlu maintenance** (*Centang jika barang perlu dicuci, dibersihkan, diperbaiki, atau memerlukan penanganan lain*). Aturan hasil:

| Kondisi yang diterima | Hasil |
|---|---|
| Baik, tidak dicentang | Kembali ke stok siap (`RETURN`, `BORROWED → AVAILABLE`) |
| Baik, dicentang Perlu maintenance | Masuk Dalam maintenance, kasus maintenance dibuat otomatis |
| Rusak / kurang komponen | Masuk Dalam maintenance, kasus maintenance dibuat otomatis |

- **Foto pengembalian** opsional bila semua barang kembali baik, dan **wajib** bila ada barang rusak. Pengembalian ganda ditolak; permintaan ulang dengan `requestId` yang sama (replay) dijawab dengan hasil yang sama tanpa menggandakan efek.
- Tombol retur di detail tamu hanya muncul bila ada baris pinjaman pada departemen yang boleh dioperasikan pengguna.

### Maintenance

Maintenance stok dikelola di halaman **Inspeksi & Maintenance** (`/maintenance`), dengan kasus stok di bagian atas dan riwayat unit lama di bawah.

| Tahap | Aksi | Perpindahan | Izin |
|---|---|---|---|
| Mulai | Pindahkan jumlah dari stok siap ke maintenance (kasus sumber `AVAILABLE`) | `READY → IN_CARE` | Operasional |
| Selesai maintenance | Penanganan selesai, barang kembali dalam penguasaan HK | `IN_CARE → PENDING_VERIFICATION` | `maintenance:receive` |
| Verifikasi | Supervisor menilai **layak** atau **belum layak** | Layak → `READY`; belum layak → `IN_CARE` | `inspection:verify` (Supervisor) |
| Rilis langsung | Supervisor mengembalikan jumlah ke stok siap tanpa tahap lain | `→ READY` | Supervisor |

Maintenance dan verifikasi mencatat hasil, catatan, dan petugas, **tanpa foto wajib**. Kasus bersumber `RETURN` dibuat otomatis oleh pengembalian. Aksi maintenance menerima `requestId` opsional untuk replay aman; kunci advisory dan kunci baris mencegah dua petugas mengubah kasus yang sama bersamaan (`REQUEST_MISMATCH` bila `requestId` dipakai ulang dengan isi berbeda). Semua aksi ditolak `AUDIT_FROZEN` saat barang dibekukan audit.

### Kehilangan barang dan penyelesaiannya

**Barang pinjaman yang hilang** (halaman `/loss`):

1. Staf melaporkan baris pinjaman hilang (catatan insiden wajib, foto tidak wajib). Bila barang kembali saat laporan masih `PENDING`, laporan dibatalkan otomatis di transaksi pengembalian.
2. Supervisor memutuskan laporan (disetujui/ditolak).
3. Setelah disetujui, kewajiban pinjaman diselesaikan lewat salah satu cara:

| Metode | Siapa dan syarat | Akibat |
|---|---|---|
| `REPLACEMENT` (penggantian) | Staf mencatat barang pengganti dan foto wajib; Supervisor menyetujui | Kewajiban selesai; barang pengganti masuk ke stok. Jenis barang pengganti boleh berbeda |
| `COMPENSATION` (kompensasi uang) | Staf mencatat jumlah dan mata uang (boleh desimal); Supervisor menyetujui | Kewajiban selesai; tidak membuat stok. Tidak ada pembayaran atau penagihan di aplikasi |
| `WRITE_OFF` | Hanya Supervisor yang mengajukan; **Management** menyetujui | Kewajiban selesai tanpa stok baru. System Admin saja tidak dapat menyetujui |

4. Penyelesaian tidak memalsukan pengembalian fisik. Bila barang ditemukan kemudian dan diterima fisik, tercatat sebagai **pemulihan fisik** (`PHYSICAL_RECOVERY`), bukan pengembalian tamu; pemulihan setelah penyelesaian tidak membuka ulang penyelesaian.

**Stok tanpa pinjaman yang hilang**: staf melaporkan **Hilang** (stok langsung tidak dapat dipinjam); Supervisor mengonfirmasi **Dikonfirmasi hilang**. Staf atau Supervisor dapat mencatat penemuan kembali tanpa persetujuan baru, dengan lokasi, kondisi, dan waktu nyata. Halaman `/inventory/stock-loss` menampilkan laporan ini.

### Penonaktifan dan reaktivasi jenis barang

- Staf mengajukan **penonaktifan jenis barang** dengan alasan; Supervisor menyetujui atau menolak; staf dapat membatalkan pengajuan sendiri. Halaman `/inventory/deactivation-requests` menampilkan daftar dan filternya, terbatas pada departemen yang boleh dilihat.
- **Reaktivasi jenis barang** adalah alur terpisah (Supervisor, alasan wajib). Riwayatnya di `/inventory/[itemId]/reactivations`. Reaktivasi tidak menghapus penahanan (*hold*) unit lama.
- Barang nonaktif tetap tersimpan untuk riwayat dan tidak dapat dipinjam (stok siap dihitung 0).

---

## 5. Proses audit stok

Modul audit mencatat hitungan fisik stok gudang per departemen dan menuliskan koreksi selisih ke ledger. Hanya role `AUDIT` yang dapat mengelola sesi (`audit:manage`); `AUDIT` dan `MANAGEMENT` dapat melihat (`audit:view`). Halaman: `/audit` dan `/audit/[auditId]`.

### Tabel audit

| Tabel | Fungsi |
|---|---|
| `stock_audit` | Satu baris per sesi: `sessionCode` unik, `department`, `auditDate`, `status` (`DRAFT`, `ACTIVE`, `COMPLETED`, `CANCELED`), `snapshotAt`, pembuat/pemulai/penyelesai, catatan |
| `stock_audit_scope_item` | Satu baris per barang dalam sesi: `isInScope`, `reservedQty`, snapshot (gudang/pinjam/maintenance), hasil hitungan gudang (`warehouseStatus`, `warehouseQty`, `expectedWarehouseQty`, `warehouseDifference`, `warehouseReason`). Unik per (sesi, barang) |
| `stock_audit_check_detail` | Cek rinci per barang: `checkType` `BORROWED` (satu per baris pinjaman terbuka) atau `MAINTENANCE` (satu per kasus maintenance terbuka), `expectedQty`, `verificationStatus`, `verifiedQty`, `reason`, `needsFollowUp` |
| `stock_audit_log` | Log kejadian sesi (dibuat, dimulai, diselesaikan, dibatalkan) dengan pelaku dan deskripsi |

Status hitungan gudang dan cek memakai nilai `BELUM_DIPERIKSA`, `TERVERIFIKASI`, `BELUM_DAPAT_DIVERIFIKASI`.

### Tahapan proses

1. **Buat sesi (Draft).** Auditor memilih departemen dan tanggal audit. Sistem membuat kode sesi dan mengisi daftar barang dalam scope. Pada tahap Draft, auditor dapat mengeluarkan barang dari scope dan mengisi **stok cadangan** per barang (tidak boleh melebihi stok siap).
2. **Mulai audit (Active).** Sistem memeriksa: scope tidak kosong; tidak ada sesi aktif lain yang scope-nya beririsan (`PARALLEL_ACTIVE_CONFLICT`); cadangan tidak melebihi stok siap. Lalu sistem menyimpan **snapshot** stok gudang, dipinjam, dan maintenance per barang (maintenance = dalam perawatan + pending verifikasi), membuat satu **cek pinjaman** untuk tiap baris pinjaman yang masih terbuka dan satu **cek maintenance** untuk tiap kasus maintenance yang masih terbuka, lalu mengubah status menjadi `ACTIVE`. Dari titik ini barang dalam scope dibekukan.
3. **Isi hasil hitungan gudang.** Untuk tiap barang, auditor memilih `TERVERIFIKASI` dan mengisi jumlah fisik di gudang (wajib), atau `BELUM_DAPAT_DIVERIFIKASI` dengan alasan (wajib). Bila ada selisih terhadap angka harapan, alasan selisih wajib.
4. **Verifikasi cek pinjaman dan maintenance.** Untuk tiap cek, auditor mengisi status verifikasi dan jumlah terverifikasi (wajib bila terverifikasi). Alasan wajib bila ada selisih atau belum dapat diverifikasi; selisih bertanda perlu tindak lanjut.
5. **Selesaikan sesi (Completed).** Hanya bila semua barang gudang sudah diperiksa, semua cek terisi, dan semua alasan selisih lengkap (`INCOMPLETE_AUDIT` bila tidak). Untuk barang bertanda `TERVERIFIKASI` dengan selisih ≠ 0: selisih positif menambah saldo `READY` pada lokasi gudang bawaan (`HK_MAIN_STORAGE` atau `FB_MAIN_STORAGE`), selisih negatif mengurangi saldo `READY` pada lokasi aktif (selain `WITH_GUEST`). Bila stok siap tidak cukup untuk koreksi minus, sesi gagal dengan `INSUFFICIENT_READY_STOCK` dan tidak ada yang ditulis. Setiap koreksi dicatat ke ledger sebagai `STOCK_ADJUSTMENT` (kunci `AUDIT-<scopeItemId>`). Freeze dilepas otomatis karena sesi tidak lagi `ACTIVE`.
6. **Batalkan sesi.** Sesi `DRAFT` atau `ACTIVE` dapat dibatalkan (`CANCELED`) dan freeze dilepas tanpa koreksi stok.

### Mekanisme freeze stok dan stok cadangan (reserve)

Sebuah barang **dibekukan** selama berada dalam sesi `ACTIVE` dengan `isInScope = true`. Pengaruhnya:

| Aksi | Selama barang dibekukan |
|---|---|
| Tambah stok | Ditolak (`AUDIT_FROZEN`) |
| Mulai/selesai/verifikasi/rilis maintenance | Ditolak (`AUDIT_FROZEN`) |
| Peminjaman | Diizinkan hanya sampai **sisa cadangan** (`AUDIT_RESERVE_EXCEEDED` bila lebih) |
| Pengembalian | Tetap diizinkan; barang yang kembali menambah pool cadangan |

Sisa cadangan dihitung dengan rumus `max(0, reservedQty − keluar langsung + masuk langsung)`, di mana "keluar" dan "masuk" langsung adalah total pergerakan ledger dari/ke `AVAILABLE` sesudah waktu snapshot (`getActiveAuditFreezeState` di `src/server/stock-audit-freeze.ts`). Kolom stok di dialog peminjaman dan badge pada ringkasan stok menampilkan keadaan freeze dan cadangan.

### Angka ringkasan audit

`computeAuditCounts` menghasilkan angka yang ditampilkan di daftar dan detail sesi:

| Angka | Arti |
|---|---|
| Jumlah barang dalam scope | Barang dengan `isInScope = true` |
| Gudang belum diperiksa | Barang yang `warehouseStatus` masih `BELUM_DIPERIKSA` |
| Cek belum diperiksa | Cek pinjaman/maintenance yang `verificationStatus` masih `BELUM_DIPERIKSA` |
| Alasan selisih belum lengkap | Barang atau cek dengan selisih/status belum terverifikasi tetapi alasan kosong |
| Barang selisih | Barang gudang dengan selisih ≠ 0 |
| Perlu tindak lanjut | Cek bertanda `needsFollowUp` |

Sesi hanya dapat diselesaikan bila tiga angka pertama yang menandakan pekerjaan tertunda bernilai 0 dan scope tidak kosong.

### Status penyelesaian modul audit

- Layanan server, endpoint, dan halaman audit sudah ada dan lulus tes integrasi (termasuk `stock-audit-ledger`: tulis ledger, gagal bila stok siap tidak cukup, dan konsistensi saldo-ledger).
- Pada pemeriksaan browser, pembuatan sesi Draft FB berhasil (`201`). Tombol **Mulai Audit** memakai dialog `confirm()` yang tidak dapat dijawab pada panel browser pengujian, sehingga **mulai dan selesaikan audit lewat UI belum terbukti di browser**; keduanya hanya terbukti lewat tes integrasi.

---

## 6. Referensi tabel dan kolom

Nama tabel fisik di PostgreSQL (`@@map`). Kolom waktu memakai `timestamptz(3)`. Kolom `id` berupa UUID kecuali tabel Better Auth (ID buram) dan beberapa tabel transaksi yang memakai ID yang dibuat klien untuk replay aman.

| Tabel | Kolom penting dan fungsi |
|---|---|
| `user`, `session`, `account`, `verification` | Tabel Better Auth. `user.isActive` menentukan apakah sesi dapat dibuat |
| `role`, `user_role` | Sembilan kode role; `user_role` berkunci gabungan (pengguna, role) |
| `location` | `code` unik (`HK_MAIN_STORAGE`, `FB_MAIN_STORAGE`, `WITH_GUEST`), `name`, `isActive` |
| `item` | `name`, `normalizedName` (unik), `department` (`HK`/`FB`), `isActive`, `photoKey`, pembuat/pengubah |
| `item_photo` | Foto jenis barang (privat) |
| `stock_batch`, `stock_batch_photo` | Satu penerimaan stok (jenis barang, lokasi awal, jumlah, `requestHash`) dan fotonya |
| `stock_balance` | Saldo per (barang, lokasi, status `READY`/`IN_CARE`/`PENDING_VERIFICATION`/`MISSING`/`LOST`/`RETIRED`) |
| `stock_movement` | Ledger append-only: `movementKey` unik, `movementType`, `fromStatus`, `toStatus`, `quantity`, `referenceId`, `notes`, pembuat |
| `guest_visit` | `roomNumber`, `status` (`STAYING`/`CHECKED_OUT`), `primaryGuestName` (nullable), `bookingNumber` (nullable), tanggal menginap (nullable), `isDuplicate` |
| `borrowing` | Satu kejadian peminjaman: kunjungan, snapshot kamar dan nama tamu, `issuedBy`, `issuedAt`, `signatureKey`, `signerName`, `requestHash` |
| `stock_borrowing_line` | `itemId`, `issuedQuantity`, `outstandingQuantity` per jenis barang dalam satu peminjaman |
| `stock_issue_allocation` | Alokasi jumlah per lokasi untuk satu baris pinjaman |
| `stock_borrowing_photo` | Foto kondisi awal peminjaman |
| `return_batch` | Satu transaksi pengembalian: kunjungan, lokasi bawaan, penerima, waktu, tanda tangan |
| `stock_return_line` | Jumlah dikembalikan per baris pinjaman, kondisi, lokasi, tanda perlu maintenance |
| `stock_return_photo` | Foto pengembalian |
| `stock_maintenance_entry` | Kasus maintenance: `sourceType` (`AVAILABLE`/`RETURN`), `quantity`, `releasedQuantity`, `pendingQuantity`, `status` (`DRAFT`, `IN_MAINTENANCE`, `PARTIALLY_RELEASED`, `COMPLETED`), catatan. `stockReturnLineId` unik |
| `stock_maintenance_release` | Satu rilis jumlah dari kasus maintenance ke stok siap |
| `stock_audit`, `stock_audit_scope_item`, `stock_audit_check_detail`, `stock_audit_log` | Modul audit (lihat bagian 5) |
| `borrowing_loss_report` | Laporan kehilangan pinjaman: status `PENDING`/`APPROVED`/`REJECTED`/`CANCELLED`, catatan |
| `borrowing_loss_settlement`, `borrowing_loss_settlement_photo` | Penyelesaian (`COMPENSATION`/`REPLACEMENT`/`WRITE_OFF`), status `PENDING`/`APPROVED`/`REJECTED`, foto |
| `item_deactivation_request` | Pengajuan penonaktifan jenis barang: status, alasan, pemohon, pemutus |
| `item_unit`, `item_unit_photo`, `borrowing_line`, `return_line` | Model unit fisik lama (lifecycle, custody, condition, readiness, lossState) untuk riwayat dan penyelesaian lama |
| `audit_event` | Jejak audit umum: pelaku, aksi, tipe dan ID entitas, nilai lama/baru JSON (bukan kunci asing ke tabel operasional) |

### Pola penguncian dan konsistensi

- **Hapus dibatasi (`onDelete: Restrict`)** pada hampir semua relasi, sehingga riwayat tidak hilang saat pengguna, barang, atau lokasi dinonaktifkan. Pengguna tidak dihapus; mereka dinonaktifkan.
- **Transaksi database** membungkus setiap mutasi yang mengubah beberapa tabel (peminjaman, pengembalian, maintenance, audit, penyelesaian).
- **Kunci anti-dobel**: `movementKey` unik pada ledger; `requestHash`/`requestId` pada peminjaman, pengembalian, dan maintenance untuk replay aman. `requestHash` pinjam/retur mencakup hash tanda tangan.
- **Kunci konkurensi**: kunci advisory dan kunci baris pada maintenance dan audit; kunci unik pada `stock_audit_scope_item (auditId, itemId)` dan `stock_borrowing_line`/alokasi.
- **Audit append-only secara konvensi.** `audit_event` dan `stock_movement` hanya diisi lewat layanan; skema saja tidak mencegah pemilik database mengubah baris.
- **Migrasi berversi** (`prisma migrate deploy`). Migrasi yang sudah diterapkan di database bersama tidak boleh diedit.

---

## 7. Tampilan dan navigasi

### Navigasi utama dan menu

Sidebar (navy, dengan logo Mövenpick putih) menampilkan menu sesuai izin pengguna (`src/lib/navigation.ts`):

| Menu | Rute | Izin |
|---|---|---|
| Dashboard | `/dashboard` | `dashboard:view` |
| Inventaris | `/inventory` | `inventory:view` |
| Tamu | `/guests` | `guests:view` |
| Inspeksi & Maintenance | `/maintenance` | `maintenance:view` |
| Kehilangan | `/loss` | `loss:view` |
| Audit Stok | `/audit` | `audit:view` |
| Riwayat | `/history` | `history:view` |
| Administrasi | `/administration` | `administration:view` |

Header halaman menampilkan label divisi sesuai cakupan pengguna: *Divisi Housekeeping*, *Divisi Food & Beverage*, atau *Semua divisi*. Pengguna tanpa izin ke suatu halaman diarahkan ke `/access-denied`. Halaman `/start` mengarahkan pengguna ke menu pertama yang boleh dibuka.

### Halaman penting

| Halaman | Isi |
|---|---|
| `/login` | Form masuk dengan logo Mövenpick besar di atas kolom email dan kata sandi |
| `/dashboard` | Metrik nyata: terdaftar, siap, pensiun, ditahan, pending inspeksi, pending verifikasi, hilang, dikonfirmasi hilang, dan jumlah pinjaman terbuka. Difilter Department |
| `/inventory` | Katalog barang (kartu atau tabel) dengan ringkasan stok, filter live, dialog Tambah Barang dan Tambah Stok, detail barang dan riwayat |
| `/inventory/stock-loss` | Laporan dan konfirmasi stok hilang tanpa pinjaman |
| `/inventory/deactivation-requests` | Daftar pengajuan penonaktifan jenis barang |
| `/inventory/[itemId]/reactivations` | Riwayat reaktivasi jenis barang |
| `/guests` | Daftar tamu (kolom pertama Kamar), tombol header **Peminjaman baru** |
| `/guests/[visitId]` | Detail kunjungan: KPI, barang sedang dipinjam, aksi retur dan checkout, bagian "Peminjaman dan pengembalian stok" dengan gambar tanda tangan |
| `/guests/[visitId]/borrowings/[borrowingId]` | Detail satu kejadian peminjaman |
| `/maintenance`, `/maintenance/new`, `/maintenance/[handoverId]` | Kasus maintenance stok dan riwayat unit lama, pencatatan baru, detail serah terima |
| `/loss`, `/loss/[reportId]` | Daftar dan detail laporan kehilangan pinjaman, keputusan, dan penyelesaian |
| `/audit`, `/audit/[auditId]` | Daftar sesi audit dan detail sesi (scope, hitungan, cek) |
| `/history` | Riwayat global (gabungan audit unit lama dan ledger stok), filter pencarian, aktivitas, tanggal (zona Asia/Jakarta), 10 baris per halaman |
| `/administration` | Daftar dan pengelolaan akun, status, role, reset kata sandi |

### Komponen UI bersama

- **Filter live** (`src/components/live-filters.tsx`, `src/lib/live-filter-query.ts`): perubahan filter diterapkan lewat navigasi lunak tanpa tombol *Terapkan*. Teks tertunda 200 ms, pilihan dropdown dan tanggal langsung, halaman kembali ke 1, nilai bawaan tidak masuk URL.
- **Tautan tertunda** (`src/components/pending-link.tsx`): spinner pada tombol paginasi dan daftar diredupkan saat transisi.
- **Tanda tangan** (`src/components/signature-pad.tsx`): kanvas dengan mode layar penuh.
- **Logo** (`src/components/brand-logo.tsx`): logo Mövenpick putih untuk latar gelap dengan lebar dapat diatur (`widthClass`); dipakai di sidebar, login, dan akses ditolak.
- Seluruh layar dirancang responsif (diperiksa pada lebar 375 px) dan mengikuti panduan desain di `docs/DESIGN_SYSTEM.md`: konten terang, sidebar navy, aksen amber/oranye.

---

## 8. API dan layanan server

### Kelompok endpoint

Semua endpoint berada di bawah `/api` (74 route handler). Pengelompokan:

| Kelompok | Endpoint utama |
|---|---|
| Autentikasi | `/api/auth/[...all]` (Better Auth) |
| Administrasi akun | `/api/administration/users`, `/users/[userId]`, `/users/[userId]/password-reset` |
| Barang | `/api/items`, `/items/[itemId]`, `/items/[itemId]/photo`, `/photos/[photoId]`, `/stock` (ringkasan stok untuk form pinjam), `/units`, `/deactivation-requests`, `/reactivations` |
| Penerimaan stok | `/api/stock-receipts`, `/api/stock-batches` |
| Tamu | `/api/guest-visits`, `/[visitId]`, `/[visitId]/borrowings`, `/[visitId]/checkout`, `/[visitId]/outstanding-stock` |
| Peminjaman dan pengembalian stok | `/api/stock-borrowings`, `/[borrowingId]/signature`, `/api/stock-returns`, `/[returnBatchId]`, `/photos/[photoId]`, `/signature` |
| Maintenance stok | `/api/stock-maintenance`, `/[entryId]/complete`, `/[entryId]/verify`, `/[entryId]/release` |
| Audit stok | `/api/stock-audits`, `/[auditId]`, `/start`, `/complete`, `/cancel`, `/scope-items/[scopeItemId]`, `/warehouse-check`, `/checks/[checkId]` |
| Kehilangan pinjaman | `/api/borrowing-loss-reports`, `/[reportId]`, `/decision`, `/recovery`, `/compensations`, `/replacements`, `/write-offs` (beserta `/decision`), foto penyelesaian |
| Penonaktifan jenis | `/api/item-deactivation-requests`, `/[requestId]/decision`, `/[requestId]/cancel` |
| Riwayat dan dashboard | `/api/history`, `/api/dashboard/summary` |
| Model unit lama (riwayat dan penyelesaian) | `/api/borrowings`, `/returns`, `/item-units/*`, `/item-unit-*` (kondisi, kerusakan, hilang, pemulihan, pensiun, reaktivasi), `/unit-maintenance/*`, `/unit-verifications` |

### Aturan umum endpoint tulis

- Memeriksa izin lewat `authorizeApi(<izin>)` dan cakupan Department di server; hasil 401/403 untuk akses tak sah, 404 untuk barang di luar cakupan lihat.
- Memvalidasi Origin dan isi permintaan (`validate-mutation-request`), batas ukuran JSON 256 KiB, multipart 16 MiB, foto 2 MiB (JPEG/PNG/WebP statis).
- Menolak konflik dengan 409 (stok berubah, data kedaluwarsa, replay dengan isi berbeda), dan memakai kode galat yang stabil (mis. `DEPARTMENT_FORBIDDEN`, `AUDIT_FROZEN`, `AUDIT_RESERVE_EXCEEDED`, `SIGNATURE_REQUIRED`, `POSSIBLE_DUPLICATE`, `INSUFFICIENT_READY_STOCK`, `REQUEST_MISMATCH`).
- Mengembalikan `Cache-Control: no-store` untuk data operasional dan privat.
- Foto dan tanda tangan disajikan lewat URL privat yang membutuhkan sesi, bukan berkas publik.

---

## 9. Pengaturan aplikasi

| Pengaturan | Nilai dan keterangan |
|---|---|
| Node.js | 24 LTS, npm |
| Database dev | PostgreSQL 17 di Docker, `127.0.0.1:5433`, database dan pengguna `housekeeping_dev`, penyimpanan volume Docker bernama |
| Database uji | PostgreSQL 17 di Docker, `127.0.0.1:5434`, database dan pengguna `housekeeping_test`, penyimpanan sementara (hilang saat kontainer berhenti) |
| Berkas lingkungan | `.env` (dibuat dari `.env.example`), `.env.local`. **Tidak pernah dikomit.** Kunci yang dipakai: `POSTGRES_DEV_PASSWORD`, `POSTGRES_TEST_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, opsional `BETTER_AUTH_TRUSTED_ORIGINS`, `ITEM_PHOTO_DIR`, `UNIT_PHOTO_DIR`, `DEV_TEST_USERS_PASSWORD` |
| Penyimpanan foto | Direktori privat di disk (`.data/item-photos`, `.data/unit-photos`, atau jalur dari `ITEM_PHOTO_DIR`/`UNIT_PHOTO_DIR`). Tidak dibundel ke build dan tidak masuk Git |
| Autentikasi | Better Auth dengan adapter Prisma; `disableSignUp`, `/update-user` dinonaktifkan; minimal 12 karakter; sesi ditolak bagi akun nonaktif |
| Zona waktu | Batas tanggal riwayat memakai Asia/Jakarta |

**Skrip npm (`package.json`):**

| Skrip | Fungsi |
|---|---|
| `npm run dev` | Server pengembangan Next.js |
| `npm run build`, `npm run start` | Build produksi dan server produksi. `start` hanya menyajikan hasil build terakhir; setiap perubahan kode perlu `build` ulang |
| `npm run db:up`, `db:stop` | Menyalakan/menghentikan kontainer PostgreSQL dev dan uji |
| `npm run db:generate`, `db:validate` | Membuat klien Prisma, memvalidasi skema |
| `npm run db:migrate` | `prisma migrate deploy` ke database dev |
| `npm run db:migrate:test` | Migrasi ke database uji (wajib setiap kontainer uji dinyalakan ulang) |
| `npm run db:seed` | Seed referensi: 9 role dan 3 lokasi, aman diulang, tidak membuat pengguna atau data demo |
| `npm run dev:users` | Membuat akun dev untuk semua role (kata sandi dari `DEV_TEST_USERS_PASSWORD`) |
| `npm run db:backfill-legacy-stock` | Menyalin pinjaman unit lama ke model kuantitas. Bawaannya *dry-run*; `--execute` hanya untuk `housekeeping_dev` di localhost dan menolak jalan dua kali |
| `npm run photos:audit` | Memeriksa konsistensi referensi foto dan berkas (`--decode`, `--unreferenced`) |
| `npm run lint`, `typecheck` | ESLint dan TypeScript (typecheck membuat tipe rute dulu) |
| `npm test`, `test:unit`, `test:integration` | Vitest |

---

## 10. Temuan dan risiko

Status per tanggal dokumen ini. Prioritas menunjukkan dampak bila tidak ditangani sebelum produksi.

| # | Masalah | Dampak | Prioritas | Status |
|---|---|---|---|---|
| 1 | Kesiapan produksi belum terbukti: target hosting belum diputuskan; backup/restore, konfigurasi produksi, dan uji alur lengkap dengan sesi dan server nyata belum dilakukan | Aplikasi tidak boleh dipakai produksi sebelum ini tuntas | Tinggi | **Terbuka** |
| 2 | Keluaran `next dev` menampilkan peringatan bahwa versi Next.js `16.4.3` terkena celah keamanan, dengan anjuran menjalankan perintah upgrade. Kebenaran dan tingkat keparahannya **belum diverifikasi** | Kemungkinan kerentanan pada kerangka web | Tinggi | **Perlu diperiksa** lewat advisory resmi sebelum produksi; jangan menjalankan upgrade tanpa pengujian |
| 3 | Foto dan tanda tangan tersimpan di disk lokal (`.data/*`), bukan di penyimpanan terkelola, dan tidak masuk Git atau build | Hilang bila disk hilang; tidak ada backup/restore otomatis | Tinggi | **Terbuka** — tentukan lokasi persisten dan prosedur backup bersama database |
| 4 | Kata sandi uji bersama untuk semua akun dev dipegang owner di luar repo; rotasi kredensial QA belum dikonfirmasi tuntas | Akun uji tidak boleh terbawa ke produksi | Tinggi | **Terbuka** — buat akun produksi baru dengan kata sandi sendiri |
| 5 | Database dev dapat berisi akun dengan kata sandi lebih pendek dari 12 karakter yang dibuat langsung di database; login tetap berhasil | Aturan minimum 12 karakter hanya berlaku saat membuat/mengganti lewat Better Auth | Sedang | **Perlu dipantau** |
| 6 | Dua generasi model (unit lama dan kuantitas) hidup bersama; ada rute dan tabel lama | Membingungkan pengelola; risiko salah hitung bila baris lama tidak dicerminkan | Sedang | **Perlu dipantau** — pakai skrip backfill hanya di dev; bersihkan setelah dipastikan tak perlu untuk riwayat |
| 7 | Beberapa alur belum diperiksa di browser: halaman `/administration`, mulai/selesai audit lewat UI, tambah stok FB (butuh unggah foto), pinjam/retur FB | Bug UI mungkin tersisa walau tes server lulus | Sedang | **Terbuka** |
| 8 | Tombol retur di detail tamu hanya memeriksa halaman pertama daftar pinjaman | Tamu dengan banyak baris HK di depan bisa tidak melihat tombol meski ada baris FB di halaman berikutnya | Rendah | **Terbuka** |
| 9 | Peminjaman model lama yang memuat barang dua departemen tetap tampil penuh bagi yang melihat salah satunya; filter `GET /api/borrowings/[borrowingId]` belum punya tes sendiri | Detail lintas departemen dapat terbaca | Rendah | **Terbuka** |
| 10 | Server pada port 3000 yang memakai `next start` menyajikan build lama (tidak otomatis ikut perubahan kode) | Perubahan terbaru tidak terlihat sampai `npm run build` dan restart | Rendah | **Perilaku normal**, perlu disadari |
| 11 | Basis data uji bersifat sementara dan dua pengujian integrasi paralel pada satu database dapat gagal acak | Tes tampak gagal tanpa ada bug | Rendah | **Diketahui** — jalankan tes dengan `--no-file-parallelism` dan `db:migrate:test` setelah restart kontainer |
| 12 | Peringatan lint lama (9 peringatan `eslint-disable` yang tidak terpakai) | Tidak memengaruhi fungsi | Rendah | **Tersisa** |

Hal yang **sengaja tidak ada** (di luar ruang lingkup yang disetujui): integrasi PMS/AppSheet, pembayaran, multi-properti, ekspor data, penyetujuan baru di luar yang tertulis di `PROJECT.md`, dan pembagian peran `SYSTEM_ADMIN` lewat UI.

---

## 11. Panduan bagi pengelola berikutnya

### Memulai di komputer baru

1. Pasang Node.js 24 LTS, Docker Desktop (kontainer Linux dan Compose v2), dan Git.
2. `npm ci`, lalu salin `.env.example` ke `.env` (kata sandi contoh hanya untuk kontainer lokal) dan atur `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, serta kata sandi akun uji di `.env.local`.
3. Nyalakan Docker, jalankan `npm run db:up`, lalu `npm run db:generate`, `npm run db:migrate`, `npm run db:seed`, `npm run db:migrate:test`.
4. Buat akun dev dengan `npm run dev:users`, lalu jalankan `npm run dev` dan buka `http://localhost:3000`.
5. Pada Windows, bila `docker` tidak dikenali, letakkan folder Docker Desktop (`C:\Program Files\Docker\Docker\resources\bin`) di awal `PATH` terminal.

### Pemeriksaan sebelum menggabungkan perubahan

Jalankan secara berurutan: `npm run typecheck`, `npm run lint -- src tests`, lalu `npm test -- --no-file-parallelism tests/unit tests/integration` (setelah `npm run db:migrate:test`). Untuk perubahan UI, periksa juga di browser pada lebar desktop dan 375 px. Jangan menyatakan lulus bila perintah tidak dijalankan.

### Ketentuan saat mengubah aplikasi

- **Baca `PROJECT.md` dan `docs/CONTEXT.md` lebih dulu.** `PROJECT.md` adalah sumber kebenaran bisnis. Bila perubahan menyentuh aturan yang sudah dikonfirmasi, perbarui `PROJECT.md` secara eksplisit, jangan mengubah perilaku diam-diam.
- **Pertahankan pemisahan dimensi status**: jenis barang vs jumlah, lifecycle, penguasaan/lokasi, kondisi, kesiapan/hold, dan kewajiban pinjaman. `LOST`/`MISSING` adalah keadaan operasional, bukan kondisi fisik.
- **Jangan mengedit atau menghapus baris `stock_movement`, `audit_event`, atau riwayat transaksi langsung di database.** Koreksi dilakukan dengan transaksi baru (mis. `STOCK_ADJUSTMENT` lewat audit).
- **Selalu periksa ulang ketersediaan, izin, dan cakupan Department di server.** UI hanya membantu. Mutasi memakai `getOperableDepartments`; pembacaan memakai `getViewableDepartments`.
- **Mutasi harus atomik dan tahan permintaan bersamaan** (transaksi, kunci, `requestId`). Pertahankan `requestId`/payload/foto saat hasil belum pasti dan tangani konflik 409 tanpa mengganti fakta historis.
- **Migrasi berversi saja.** Buat dengan `npx prisma migrate dev --name <perubahan> --create-only`, tinjau SQL, lalu terapkan. Jangan mengedit migrasi yang sudah diterapkan di database bersama dan jangan mereset database tanpa izin.
- **Jangan menaruh rahasia di repo atau dokumen**: kata sandi, `BETTER_AUTH_SECRET`, token, dan isi `.env*`. Variabel berawalan `NEXT_PUBLIC_` terlihat oleh klien, jangan dipakai untuk rahasia.
- **Menambah role atau izin**: ubah `permissionRoles` di `src/lib/permissions.ts`, perbarui peta role di `tests/unit/role-matrix.test.ts`, dan seed role bila ada kode baru.
- **Menambah departemen atau mengubah istilah antarmuka**: istilah UI resmi tercatat di `PROJECT.md` bagian 1 (mis. *maintenance*, *Hilang*, *Dikonfirmasi hilang*, *Pending verifikasi*, *Write-off*, *Rilis*). Ubah di satu tempat dan cari semua pemakaian.
- **Dependensi**: periksa paket yang ada sebelum menambah baru dan jelaskan alasannya. Jangan mengaktifkan React Compiler atau Cache Components tanpa kebutuhan yang terbukti.
- **Catat kemajuan**: tambahkan entri ringkas dan terverifikasi ke `docs/DEVLOG.md` setelah tiap langkah, dan perbarui `docs/CONTEXT.md` bila peta kode atau status berubah.
- **Menyiapkan produksi** (belum dilakukan): putuskan hosting, rancang backup/restore database dan folder foto, atur variabel lingkungan produksi, jalankan `npm run build` dan uji dengan sesi nyata, tinjau peringatan keamanan Next.js (temuan 2), dan buat akun produksi baru.

### Dokumen pendukung di repositori

| Dokumen | Isi |
|---|---|
| `PROJECT.md` | Spesifikasi bisnis lengkap dan keputusan owner bertanggal |
| `AGENTS.md` | Aturan kerja pengembangan dan invarian domain |
| `docs/CONTEXT.md` | Ringkasan konteks kerja dan peta kode terbaru |
| `docs/DEVLOG.md` | Catatan kemajuan dan hasil verifikasi per langkah |
| `docs/DESIGN_SYSTEM.md`, `INVENTORY-DESIGN.md`, `LOGIN-DESIGN.md` | Desain antarmuka aktif |
| `docs/ITEM-CATALOG-STORAGE.md`, `DATABASE-QUERY-SERIALIZATION.md`, `GUEST-VISIT-REGISTRATION.md`, `UNIT-NAMES.md` | Catatan teknis khusus |
| `README.md` | Persiapan lokal, lingkungan, dan batas database |

# Housekeeping working context

Batch 1 sedang berjalan di `fix/feature` setelah `424fb41`. Perubahan lokal Better Auth menutup edit profil mandiri dan menerapkan minimum 12 karakter untuk ganti sandi mandiri. Tes integrasi auth mereproduksi keduanya sebelum perubahan dan lulus sesudahnya. Snapshot nama, sandi awal sementara, uji race reset, dan konfirmasi rotasi QA-001 masih terbuka.

Checkpoint 3 November 2026: branch `feature/frontend`, HEAD `7ba2a7c` (parent `ea8e95b`), staging kosong saat inspeksi. Paket Riwayat Global sudah diterapkan lokal: tiga file source berubah dan `tests/unit/global-history-page.test.ts` belum dilacak Git. Owner melaporkan semua tes passed tanpa output atau rincian perintah; agent tidak menjalankan ulang checks.

## Fase aktif dan batas bukti

- Daftar Kehilangan dan Perawatan mengikuti boundary dokumen Dashboard, dengan fallback detail dipertahankan. Enam putaran Chrome produksi mencatat median buka ulang lewat sidebar 331 → 93 ms dan 323 → 62 ms. Lihat DEVLOG untuk buka dokumen, klik pertama, dan cakupan browser.

- Dashboard kini memakai Suspense untuk dokumen dan indikator sidebar untuk perpindahan klien. Delapan putaran Chrome produksi lokal mencatat median buka awal dari `/start` 629 → 540 ms, klik pertama 342 → 121 ms dan buka ulang 328 → 66 ms. Efek paling konsisten terlihat pada buka ulang. Lihat DEVLOG untuk pembanding dan keterbatasan buka dokumen.

- Pilot navigasi Riwayat memakai Suspense hanya saat membuka dokumen dan indikator tertunda di sidebar saat transisi klien. Chrome produksi lokal, enam sampel per build, mencatat median buka ulang 327 → 131 ms dan klik pertama 397 → 368 ms. Pemeriksaan izin dan pembacaan server tetap ada pada setiap request data. Lihat DEVLOG untuk metode, biaya dan batas pengukuran.

- Checkpoint performa 4 November 2026. Detail Tamu melewati relasi laporan kehilangan ketika snapshot memastikan tidak ada laporan. Halaman Kehilangan mengambil field kartu saja. Build produksi, typecheck, lint terfokus, dan 300 tes terkait lulus. Benchmark service dan browser tercatat di entri terakhir DEVLOG.md. Prioritas berikutnya adalah mengisolasi variasi klik pertama Riwayat dan Kehilangan dengan kontrol Dashboard dalam rangkaian yang sama.

- Owner mengalihkan fase berikutnya ke integrasi FE dengan BE existing. Default tetap generate kode di chat; owner menerapkan dan menjalankan lint/typecheck/tes/build. Agent tidak mengedit source aplikasi/tes atau menjalankan checks tanpa instruksi baru. MD progres boleh diperbarui; jangan menaruh kode implementasi di MD.
- Owner melaporkan semua checks passed pada penutupan BE setelah koreksi warning build. Output rebuild dan totals akhir tidak diberikan. Bukti output build sebelumnya menunjukkan compile/TypeScript/generasi40 halaman selesai dengan satu warning tracing; koreksi resolve turbopackIgnore kini ada dalam ea8e95b. Agent tidak menjalankan ulang checks.
- Output photos:audit --decode yang dikirim owner pada 2 November09:02UTC:24 referensi,21 file unik,21 valid,issues kosong. Flag --unreferenced beserta unit/integration tests juga committed; totals kandidat pada data aktual belum diberikan.
- Bukti agent sebelumnya71file/1210tes, integration25file/810tes dan lint akun berasal dari run sebelum paket audit terbaru; typecheck alias previousRoles sesudahnya passed. Itu bukti historis, bukan run untuk ea8e95b.
- Fitur bisnis BE dalam backlog yang disetujui sudah tersedia. Ini bukan klaim siap produksi: pengujian seluruh alur dengan sesi/server nyata, deployment, backup/restore dan konfigurasi produksi belum dibuktikan. Target hosting belum diputuskan. Export dan assignment role SYSTEM_ADMIN di luar scope sekarang.

## Urutan baca dan skills

1. AGENTS.md, lalu dokumen ini; cocokkan Git/source sebelum melanjutkan.
2. PROJECT.md bagian domain yang disentuh; baca penuh saat orientasi pertama atau ketidakpastian lintas domain. Catatan historis bukan verifikasi terbaru.
3. Entri DEVLOG.md terbaru, lalu source input/service/route/permission/tests aktual.
4. Untuk FE: docs/DESIGN_SYSTEM.md adalah desain aktif; INVENTORY-DESIGN.md dan LOGIN-DESIGN.md pendamping. docs/design-history dan panduan rollout lama adalah arsip.
5. Baca SKILL.md relevan sesuai AGENTS.md: Housekeeping Context/Ponytail, React/Next, desain, TDD/Verification, Humanizer; Better Icons hanya saat mengambil ikon, browser skill hanya saat workflow browser diperlukan. Jangan mengklaim runtime browser tersedia hanya karena skill terpasang.

## Stack dan aturan kerja

- Next16.4.3, React19.3, TypeScript strict, Tailwind4, Prisma7.10/PostgreSQL, Better Auth1.7.7, Vitest4.1.11; package.json/lockfile adalah rujukan versi/scripts. Baca panduan Next terpasang sebelum menulis kode framework.
- Bahasa Indonesia. Workspace memakai konten terang, sidebar navy, aksen amber/oranye, Inter dan komponen existing sesuai DESIGN_SYSTEM.md; arahan espresso/crimson lama sudah diganti. Jangan redesign atau menambah dependency tanpa scope.
- Aplikasi independen dari PMS/AppSheet. Items adalah jenis; ItemUnits adalah fisik. Lifecycle/custody/kondisi/readiness/loss/kewajiban pinjaman terpisah. Total unit bukan ready stock. Riwayat tidak hilang saat checkout, jenis nonaktif, retirement atau settlement.
- SYSTEM_ADMIN mengelola akun, bukan otomatis boleh operasi HK atau approval WRITE_OFF. Permission actual server wajib; role gabungan menggabungkan izin. Management read operasional dan approval WRITE_OFF; jangan mengarang approval baru.
- Mutasi mempertahankan requestId/payload/foto saat hasil belum pasti, mencegah double-submit, menangani409 stale/conflict dan replay tanpa mengganti fakta historis. Jangan mengubah kontrak BE agar sesuai asumsi FE.
- Jangan commit/stage/push/switch/stash, migrasi atau mengubah dependency tanpa instruksi. Pertahankan perubahan lokal. Tampilkan kode terarah dengan path lengkap, anchor, baris petunjuk dan caller/tes yang diperlukan; tidak perlu mengirim ulang paket yang sudah diterapkan.

## Peta BE committed

- Inventaris: server/{items,list-items,item-units,stock-locations}.ts; /api/items, /api/items/[itemId]/units, /api/stock-batches. Penonaktifan jenis: server/item-deactivation.ts dan item-deactivation-requests; reaktivasi jenis: server/item-reactivation{,-input}.ts dan GET/POST /api/items/[itemId]/reactivations.
- Detail unit: server/item-unit-detail.ts, GET /api/item-units/[unitId]; registrationPhotos dari STOCK_UNIT_CREATED unit yang sama, termasuk replacement, melalui URL privat. PATCH dan /history tetap ada.
- Tamu/pinjam/kembali: /api/guest-visits, /[visitId], /[visitId]/borrowings, /[visitId]/checkout, /api/borrowings dan /api/returns. GET /api/borrowings/[borrowingId] memakai list-guest-borrowings dengan scope BORROWING; caller VISIT mempertahankan bentuk existing. Periksa input/respons dan tes sebelum membuat halaman detail.
- Checkout dengan outstanding meminta acknowledgeOutstanding; checkout tidak menutup kewajiban atau memblokir return. Partial return menyelesaikan hanya unit yang diterima. Tanggal menginap memakai checkout eksklusif; registrasi saat tamu hendak meminjam, bukan sensus hotel.
- Kehilangan pinjaman: /api/borrowing-loss-reports, /[reportId], /decision, /recovery, /compensations, /replacements, /write-offs beserta keputusan dan foto settlement. Settlement tidak memalsukan physical return; recovery terlambat tidak membatalkan settlement.
- Stok tanpa pinjaman: GET/POST /api/item-unit-missing-reports, POST /api/item-unit-loss-confirmations, /api/item-unit-missing-recoveries dan /api/item-unit-recoveries. MISSING recovery langsung Staff/Supervisor tanpa approval baru; LOST harus berasal dari konfirmasi Supervisor. Lokasi/kondisi/waktu/catatan wajib, foto tidak wajib. Pertahankan hold sebelumnya; recovery bukan perbaikan kondisi rusak.
- Unit lifecycle: /api/item-unit-retirements dan /api/item-unit-reactivations; Supervisor. Reactivation menggunakan verifikasi/foto baru, FIT mengaktifkan unit yang sama, UNFIT tetap RETIRED. Reaktivasi jenis adalah alur terpisah dengan alasan wajib dan tanpa membersihkan hold unit.
- Kondisi/perawatan/verifikasi: /api/item-unit-condition-updates, /api/item-unit-damage-reports, /api/unit-maintenance/handover dan /receive, /api/unit-maintenance/[handoverId], /api/unit-verifications. Engineering tidak punya akun; Staff/Supervisor mencatat custody/bukti nyata. Penerimaan Engineering perlu verifikasi Supervisor sebelum eligible.
- Riwayat: server/global-history{,-input}.ts, GET /api/history, history:view; q/activity/from/to/page,10 per halaman, batas tanggal Asia/Jakarta. Service mengembalikan filters/rows/pagination. Ini riwayat unit operasional, bukan audit administrasi akun.
- Dashboard: server/dashboard-summary.ts, GET /api/dashboard/summary, dashboard:view. inventory berisi registered/ready/retired/onHold/pendingInspection/pendingVerification/missing/lost; borrowings.outstandingUnits. Jangan mengarang okupansi, SLA, due-date atau permintaan yang tidak ada di kontrak.
- Akun: server/account-administration{,-input,-http}.ts; GET/POST /api/administration/users, GET/PATCH /[userId], POST /[userId]/password-reset. IT dapat create, aktif/nonaktif, role HK dan grant/revoke Management langsung, alasan/audit/version/replay/sessions. Guard hanya IT aktif terakhir; tidak ada approval Management/guard Management terakhir. ID akun opaque, bukan selalu UUID. Role/status tetap saat reset password.

## Posisi FE hasil inspeksi 7ba2a7c

- Sudah ada dan jangan dibangun ulang: inventaris/stock, registrasi/daftar/detail tamu, issue/partial-full return/checkout, penonaktifan jenis, kondisi/verifikasi, Engineering handover/receive, kehilangan barang pinjaman/settlement/recovery. FE terakhir sebelumnya ada dalam f25fc9f; uji lagi saat diintegrasikan.
- Riwayat Global tersambung lokal: `history/page.tsx` memeriksa `history:view`, memvalidasi query dengan schema existing, dan membaca `listGlobalHistory` di server. View menangani query invalid, hasil kosong dan halaman di luar hasil; filter, pagination, loading, retry dan link existing dipakai. Tes halaman tersedia; cakupan browser dengan sesi nyata belum dikonfirmasi.
- dashboard/page.tsx masih angka Data demonstrasi; sambungkan metrik yang benar-benar tersedia. Jangan mempertahankan KPI contoh sebagai data operasional.
- administration/page.tsx masih placeholder; perlu list/detail/create, status/role HK/Management, reset password, history dan guard UI sesuai permission/error server.
- inventory/unit-details-dialog.tsx menggunakan PATCH existing; foto awal di unit-history.tsx masih dicari melalui halaman history. Perlu konsumsi GET detail/registrationPhotos agar tidak melakukan pencarian foto pendaftaran lewat pagination history.
- GET detail borrowing sudah ada di BE, tetapi halaman/link FE khusus belum tersambung. Stok MISSING/konfirmasi LOST/recovery, retirement/reactivation unit dan reaktivasi jenis belum punya caller FE pada pencarian source ini; inspeksi kembali sebelum implementasi.
- Paket aktif: dashboard dengan metrik nyata. Setelah diterapkan dan diuji, lanjutkan detail/foto unit dan detail borrowing, lalu stok MISSING/lifecycle/reaktivasi jenis dan administrasi akun. Selesaikan satu alur lengkap per paket beserta tes.

## Foto, pengujian dan handoff

- Foto privat: server/item-photo.ts dan unit-photo.ts, ITEM_PHOTO_DIR/UNIT_PHOTO_DIR atau .data/{item,unit}-photos; test memakai .data/test-*. File runtime tidak dibundel. Pakai URL privat, next/image unoptimized untuk request ber-cookie, tanpa fallback foto pinjam/kembali sebagai foto pendaftaran.
- Batas existing: JSON256KiB, multipart16MiB termasuk framing, foto2MiB JPEG/PNG/WebP statis; foto per event/unit. Ubah hanya sesuai kontrak aktual. Rollback diketahui membersihkan staging; hasil COMMIT tidak pasti mempertahankan file. --unreferenced hanya kandidat read-only, bukan izin hapus.
- scripts/audit-photo-storage.ts: npm.cmd run photos:audit -- --decode --unreferenced. Exit0 tanpa masalah referensi,1 ada masalah file referensi,2 proses/argumen gagal; kandidat unreferenced sendiri tidak menaikkan exit code. Bukan backup/restore.
- Owner menjalankan npm.cmd run lint -- path-terdampak, npm.cmd run typecheck, focused npm.cmd test -- path-test --maxWorkers=2, lalu full suite/build sesuai kebutuhan. test:integration sudah menyertakan folder; untuk fokus gunakan npm.cmd test -- path. Jangan memakai regex pipe di Git Bash/npm.cmd.
- Sebelum integration: npm.cmd run db:up lalu npm.cmd run db:migrate:test. DB test tmpfs kehilangan schema setelah container berhenti. Jangan migrasi dev/prod sebagai pengganti test. Jalankan hanya owner kecuali agent diberi instruksi eksplisit.
- Browser diperlukan untuk validasi UI/flow nyata setelah implementasi, tetapi agent tidak otomatis diizinkan menjalankan checks. Bedakan API mock, DB integration, browser ber-session nyata dan laporan owner; jangan mengklaim hasil yang tidak dijalankan.
- Dokumen navigasi lanjutan: DEVLOG.md, ITEM-CATALOG-STORAGE.md, DATABASE-QUERY-SERIALIZATION.md, GUEST-VISIT-REGISTRATION.md dan UNIT-NAMES.md. Status historis di PROJECT.md/DEVLOG tidak menggantikan inspeksi source terbaru.

## Checkpoint optimasi inventaris 3 November 2026

- Detail inventaris memakai satu snapshot SQL di `src/server/item-units.ts`. Katalog Inventaris meminta `includeGallery: false` ke `listItems`. Jalur borrowable dan kontrak API galeri tetap tersedia. Benchmark dan cakupan tes dicatat di DEVLOG.

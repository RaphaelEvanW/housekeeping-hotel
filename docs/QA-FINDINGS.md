# Temuan QA Housekeeping

## QA-001 — Kata sandi masuk ke URL sebelum form login siap

**Dampak tinggi · Perbaikan UI terverifikasi lokal.** Ditemukan di Chrome lokal pada 3 November 2026 saat pengujian Riwayat di branch `feature/frontend`, HEAD `7ba2a7c`. Audit UI berikutnya memverifikasi bahwa form memakai POST, field dan tombol terkunci tanpa JavaScript, dan login normal berhasil.

- **Reproduksi aman.** Buka `/login` di context Playwright dengan JavaScript dinonaktifkan, isi email dan kata sandi dummy, lalu klik **Masuk**. Browser mengirim `GET /login` dengan kedua field di query. Gejala awal juga terjadi ketika tombol diklik sebelum JavaScript siap. [Bukti yang disanitasi](../output/playwright/history-results.json)
- **Dampak.** Riwayat browser dan log akses dapat menyimpan URL beserta kata sandi. Pada run awal, nilai akun uji masuk ke request lokal. Perlakukan kredensial itu sebagai terekspos. Data produksi tidak termasuk dalam pengujian ini.
- **Saran perbaikan.** Buat HTML form aman sejak render pertama. Untuk login yang memerlukan JavaScript, nonaktifkan field dan submit sampai handler aktif serta tetapkan `method="post"` sebagai lapisan cadangan. Jika login harus berjalan tanpa JavaScript, sediakan handler POST yang memvalidasi input dan meneruskan autentikasi ke alur Better Auth yang berlaku. Jangan menyalin isi body kredensial ke log. [Form login](../src/app/login/login-form.tsx) · [Perilaku method form](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/form#method)
- **Penanganan dan regresi.** Rotasi kredensial uji yang terdampak, cabut sesi terkait, dan batasi akses ke log yang sudah terlanjur merekam request. Tambahkan uji Playwright dengan input dummy untuk kondisi JavaScript dinonaktifkan atau dimuat lambat. Cek klik dan Enter tidak mengirim kredensial lewat URL, lalu pastikan login normal masih berhasil.
- **Bukti sebelum perbaikan.** Pada uji ulang Chrome headless saat HEAD `bd34edd`, JavaScript dinonaktifkan dan klik **Masuk** masih mengirim field kata sandi dummy lewat URL. Setelah perbaikan, source pada `424fb41` menetapkan POST dan mengunci field serta tombol sampai hidrasi. Uji browser pada versi setelah perbaikan tercatat di status entri ini. [Log sebelum perbaikan](../output/playwright/administration-mutation-qa.json) · [Form saat ini](../src/app/login/login-form.tsx#L52)

## QA-002 — Tautan perawatan dari Riwayat belum bisa diverifikasi

**Celah cakupan · Terblokir oleh data lokal.** Filter **Inspeksi & perawatan** menghasilkan nol aktivitas di UI dan API. Pengguna belum bisa menilai apakah tautan membuka serah terima dan unit yang tepat dari pengujian ini. [Bukti hasil kosong](../output/playwright/history-maintenance-empty.png)

- **Tindak lanjut.** Siapkan satu serah terima perawatan dengan unit uji yang jelas di database uji terpisah. Buat aktivitas melalui alur aplikasi, buka Riwayat sebagai Staff, klik **Detail perawatan**, lalu cocokkan ID record dan kode unit. Setelah ada fixture yang stabil, ulangi skenario ini sebagai regresi.

## QA-003 — Retry setelah kegagalan baca server belum diuji lewat browser

**Celah cakupan · Riwayat dan Dashboard.** Kedua halaman berhasil membaca data lokal selama pengujian. Pada Dashboard, Server Component memanggil `getDashboardSummary()` langsung, jadi intersepsi endpoint ringkasan dari browser tidak memicu kegagalan baca halaman. Tes unit yang tersedia mencakup service yang melempar error dan tampilan tombol **Coba lagi**. Kemampuan tombol untuk memulihkan halaman belum dibuktikan lewat browser. [Halaman Dashboard](../src/app/(workspace)/dashboard/page.tsx) · [Tes unit Dashboard](../tests/unit/dashboard-page.test.ts)

- **Tindak lanjut.** Di instance uji terisolasi, kendalikan agar pembacaan service gagal sekali setelah autentikasi berhasil, lalu pulihkan service. Buka halaman, periksa pesan error, klik **Coba lagi**, dan pastikan server membaca ulang data serta menampilkan hasil yang sesuai. Jalankan pengujian tanpa menghentikan database yang dipakai bersama.

## QA-004 — URL detail pinjaman yang salah mengembalikan HTTP 200

**Dampak sedang · Terkonfirmasi · Terbuka.** Sebagai Staff, buka transaksi valid, lalu ganti ID kunjungan pada URL dengan ID kunjungan lain yang valid. UI menampilkan halaman tidak ditemukan dan tidak menampilkan data transaksi. Respons dokumen tetap HTTP 200, padahal skenario QA mensyaratkan 404. Gejala terulang di Chrome headless dan Chrome dengan jendela terlihat. [Bukti browser](../output/playwright/unit-borrowing-visible-results.json)

- **Dampak.** Klien atau pemeriksaan yang membaca status HTTP dapat menganggap URL salah itu valid. Percobaan ini tidak menunjukkan kebocoran data transaksi.
- **Dugaan penyebab dan saran.** Pemeriksaan pasangan kunjungan dan transaksi terjadi setelah pembacaan service. Next.js bisa mengirim fallback loading sebelum `notFound()` dipanggil dan tidak bisa mengganti status setelah streaming dimulai. Jika HTTP 404 wajib, selesaikan validasi pasangan sebelum respons mulai dikirim. Pertahankan pemeriksaan role sebelum membaca data transaksi. [Halaman detail](../src/app/(workspace)/guests/%5BvisitId%5D/borrowings/%5BborrowingId%5D/page.tsx)
- **Regresi.** Buka URL salah langsung melalui browser dan periksa status dokumen 404, tampilan tidak ditemukan, dan tidak ada data transaksi. Ulangi dengan pasangan valid untuk memastikan status dan isi halaman normal.

## QA-005 — Fixture belum mencakup dua transaksi per kunjungan dan riwayat unit multihalaman

**Celah cakupan · Terblokir oleh data lokal.** Data lokal saat diuji memiliki maksimal satu transaksi per kunjungan dan empat aktivitas per unit. Pengujian dua tautan pada dua kunjungan berbeda serta pagination transaksi 12 unit lulus. Dua skenario yang membutuhkan fixture khusus masih terbuka. [Log pengujian](../output/playwright/unit-borrowing-results.json)

- **Tindak lanjut.** Siapkan satu kunjungan uji dengan dua transaksi dan snapshot yang berbeda, serta satu unit berfoto pendaftaran dengan lebih dari 10 aktivitas. Buka kedua tautan dari kunjungan yang sama dan cocokkan transaksi yang tampil. Untuk unit berfoto, pantau request saat berpindah halaman riwayat. Request riwayat harus berganti halaman, sedangkan GET detail unit dan request foto pendaftaran harus tetap pada hitungan awal.

## QA-006 — Koneksi database lokal tidak stabil saat uji stok dan akun

**Gangguan lingkungan QA · Teramati pada 3 November 2026.** Beberapa request sesi dan mutasi mendapat HTTP 500. Log server mencatat timeout koneksi PostgreSQL, dan percobaan koneksi langsung dari proses Node juga mengalami timeout. Setelah koneksi pulih, uji ulang satu per satu menyelesaikan case stok dan akun. Retry daftar serta detail akun masing-masing berhasil setelah satu kegagalan query yang disengaja di instance QA. [Log stok](../output/playwright/stock-lifecycle-qa.json) · [Log administrasi](../output/playwright/administration-mutation-qa.json) · [Retry daftar](../output/playwright/administration-read-retry-qa.json) · [Retry detail](../output/playwright/administration-detail-retry-qa.json)

- **Dampak.** Sebagian case berhenti sebelum mutasi. HTTP 500 saat submit juga membuat hasil penyimpanan belum pasti sampai state atau audit dicek ulang. Jangan menilai respons itu sebagai bukti bahwa mutasi gagal tersimpan atau bahwa alur produknya rusak.
- **Penanganan.** Pastikan koneksi database dan pembacaan sesi stabil sebelum melanjutkan. Periksa state fixture dan audit lebih dulu, lalu ulangi satu skenario mutasi per kali. Untuk kegagalan yang sengaja dipicu, gunakan instance dan database QA yang terisolasi. Catat status HTTP, hasil replay, dan jumlah audit supaya timeout lingkungan bisa dibedakan dari regresi aplikasi.

## Audit keamanan source — 3 November 2026

Review terfokus pada branch `fix/feature`, HEAD `424fb41`. Bukti berasal dari kode aplikasi, paket Better Auth 1.7.7 yang terpasang, dan catatan maintainer. Validasi dinamis memerlukan instance terisolasi dengan akun dummy dan kontrol jaringan, filesystem, serta sumber daya yang belum tersedia untuk audit ini.

### QA-007 — Pengguna bisa mengubah nama yang tampil pada audit lama

**Dampak sedang · Terkonfirmasi dari source · Terbuka.** Route catch-all Better Auth membuka `POST /api/auth/update-user`. Endpoint ini menerima perubahan `name` dari pemilik sesi, termasuk Staff, tanpa melalui administrasi akun. Riwayat global dan audit administrasi menampilkan nama dari record pengguna saat dibaca. Mengubah nama sendiri setelah mencatat aktivitas dapat membuat aktivitas lama terlihat dikerjakan oleh orang lain jika nama baru meniru petugas lain. ID aktor asli tetap tersimpan di database. [Route autentikasi](../src/app/api/auth/%5B...all%5D/route.ts#L5) · [Konfigurasi auth](../src/server/auth.ts#L9) · [Riwayat global](../src/server/global-history.ts#L123) · [Audit akun](../src/server/account-administration.ts#L76) · [Dokumentasi updateUser](https://better-auth.com/docs/concepts/users-accounts#update-user)

- **Saran perbaikan.** Jika pengguna tidak perlu mengubah profil sendiri, blokir `/update-user` di konfigurasi Better Auth. Jika perubahan nama diperlukan, beri jalur resmi yang diaudit dan simpan nama petugas saat kejadian bersama ID aktor. Untuk event lama tanpa snapshot, hindari menyajikan nama saat ini sebagai nama historis yang pasti.
- **Regresi.** Dengan dua akun dummy, catat satu aktivitas sebagai Staff lalu coba ubah nama melalui endpoint. Periksa penolakan dan pastikan nama di aktivitas lama tetap sama. Jika perubahan nama memang diizinkan, periksa event lama dan baru tetap bisa dibedakan.

### QA-008 — Jalur ganti kata sandi melewati batas minimum administrasi

**Dampak rendah · Terkonfirmasi dari source · Terbuka.** Administrasi mensyaratkan minimal 12 karakter untuk pembuatan akun dan reset. Better Auth 1.7.7 tetap membuka `POST /api/auth/change-password` dengan minimum bawaan 8 karakter karena konfigurasi tidak menetapkan batas sendiri. Pemilik sesi yang mengetahui kata sandi saat ini bisa memasang kata sandi 8–11 karakter. Jalur ini juga bisa mempertahankan sesi lain jika opsi pencabutan tidak dikirim, dan tidak mencatat event di audit administrasi Housekeeping. [Skema administrasi](../src/server/account-administration-input.ts#L27) · [Konfigurasi auth](../src/server/auth.ts#L17) · [Dokumentasi changePassword](https://better-auth.com/docs/concepts/users-accounts#change-password)

- **Saran perbaikan.** Jika pengelolaan kata sandi memang hanya lewat IT, blokir `/change-password`. Jika perubahan mandiri dibutuhkan, tetapkan minimum 12 karakter di Better Auth dan tentukan apakah sesi lama harus dicabut serta bagaimana perubahan dicatat tanpa menyimpan kata sandi.
- **Regresi.** Uji dengan akun dummy bahwa jalur bawaan ditolak atau menolak kata sandi 11 karakter sesuai kebijakan. Pastikan reset resmi tetap berhasil dan sesi target dicabut.

### QA-009 — Login yang beririsan dengan reset IT perlu diuji

**Perlu validasi dinamis · Terbuka.** Better Auth membaca dan memverifikasi hash sebelum membuat sesi. Di Housekeeping, reset IT mengganti hash dan menghapus sesi yang ada dalam satu transaksi. Hook pembuatan sesi hanya memeriksa bahwa akun aktif. Jika login memakai hash lama lalu menulis sesi setelah reset selesai, sesi baru itu berpotensi lolos dari penghapusan. QA reset sebelumnya menguji sesi yang sudah ada, sehingga tidak menguji urutan ini. Maintainer Better Auth mencatat pola yang sama. [Hook sesi](../src/server/auth.ts#L23) · [Reset IT](../src/server/account-administration.ts#L415) · [Isu upstream #11648](https://github.com/better-auth/better-auth/issues/11648)

- **Validasi aman.** Pada database uji terisolasi, tahan verifikasi login akun dummy setelah hash lama dibaca. Selesaikan reset IT, lanjutkan request login, lalu periksa apakah sesi hasilnya bisa membaca halaman terproteksi. Uji juga apakah ganti kata sandi bawaan yang sedang berjalan dapat menimpa reset IT, karena paket saat ini menulis kredensial berdasarkan ID setelah verifikasi terpisah.
- **Jika terkonfirmasi.** Ikat sesi pada versi kredensial yang benar-benar diverifikasi, naikkan versi itu secara atomik saat reset, dan tolak sesi dengan versi lama. Untuk perubahan mandiri, pastikan penulisan hanya berhasil jika versi kredensial masih sama dengan yang diverifikasi, atau tutup jalur bawaan jika tidak dibutuhkan.

## QA-010 — Inventaris lambat saat membuka detail dan berpindah halaman

**Dilaporkan pengguna · Penyebab belum diketahui.** Jeda paling terasa saat membuka Detail barang dan pindah halaman katalog. Pencarian juga terasa sedikit lambat.

- **Baseline server lokal.** Sepuluh ping PostgreSQL tes selesai tanpa timeout. Ping pertama 193 ms, berikutnya 2–4 ms. Setelah pembacaan pertama tiap skenario, katalog halaman pertama 11–15 ms, halaman kedua 8–11 ms, pencarian 9–19 ms, dan detail barang 12–16 ms. Database hanya memiliki dua jenis barang, jadi halaman kedua kosong. Angka ini tidak mencakup sesi, jaringan browser, render, atau foto.
- **Chrome headless, sesi Staff di localhost:3000.** Tiga putaran dengan 67 jenis barang. Katalog pertama terlihat dalam 1.734–2.569 ms. Detail terlihat dalam 1.010–2.106 ms dan foto siap 43–65 ms setelah drawer terlihat. Halaman kedua (baris 21–40) terlihat dalam 954–1.039 ms. Pencarian menampilkan 26 hasil dalam 1.565–1.780 ms. Angka browser ini belum memisahkan sesi, query dan render server pada instance yang sama. [Hasil pengukuran](../output/playwright/qa-010-headless.json)
- **Build produksi lokal setelah perubahan.** Layout dan halaman memakai hasil pemeriksaan sesi yang sama dalam satu render server. Dengan 67 jenis barang dan tiga putaran Chrome headless, katalog pertama 680–1.484 ms, drawer 517–922 ms, halaman kedua 394–555 ms, dan pencarian 635–1.135 ms. Karena baseline memakai server dev, selisih tidak mengisolasi efek deduplikasi sesi. [Hasil pengukuran](../output/playwright/qa-010-headless-production.json)
- **Drawer dipisah dari navigasi katalog.** Pada build produksi lokal, tiga pengukuran yang mengulang skenario sebelumnya mencatat median buka drawer 267 ms (sebelumnya 581 ms), dengan rentang 192–618 ms. Tes terpisah menahan respons unit dan memastikan cover serta status loading tampil lebih dulu, tanpa request navigasi detail melalui halaman katalog. Retry setelah HTTP 503, Escape dan pemulihan fokus, Back/Forward, serta tautan langsung lulus. [Pengukuran](../output/playwright/qa-010-headless-drawer-after.json) · [Verifikasi drawer](../output/playwright/qa-010-drawer-verified.json)
- **Tindak lanjut.** Pagination dan pencarian masih bervariasi. Uji build produksi dengan fixture lebih besar di database tes. Ukur query katalog, pencarian, dan detail pada volume tersebut dan periksa query plan sebelum menambah indeks.

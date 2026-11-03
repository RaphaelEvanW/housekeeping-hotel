# Temuan QA Housekeeping

## QA-001 — Kata sandi masuk ke URL sebelum form login siap

**Dampak tinggi · Terkonfirmasi · Terbuka.** Ditemukan di Chrome lokal pada 3 November 2026 saat pengujian Riwayat di branch `feature/frontend`, HEAD `7ba2a7c`.

- **Reproduksi aman.** Buka `/login` di context Playwright dengan JavaScript dinonaktifkan, isi email dan kata sandi dummy, lalu klik **Masuk**. Browser mengirim `GET /login` dengan kedua field di query. Gejala awal juga terjadi ketika tombol diklik sebelum JavaScript siap. [Bukti yang disanitasi](../output/playwright/history-results.json)
- **Dampak.** Riwayat browser dan log akses dapat menyimpan URL beserta kata sandi. Pada run awal, nilai akun uji masuk ke request lokal. Perlakukan kredensial itu sebagai terekspos. Data produksi tidak termasuk dalam pengujian ini.
- **Saran perbaikan.** Buat HTML form aman sejak render pertama. Untuk login yang memerlukan JavaScript, nonaktifkan field dan submit sampai handler aktif serta tetapkan `method="post"` sebagai lapisan cadangan. Jika login harus berjalan tanpa JavaScript, sediakan handler POST yang memvalidasi input dan meneruskan autentikasi ke alur Better Auth yang berlaku. Jangan menyalin isi body kredensial ke log. [Form login](../src/app/login/login-form.tsx) · [Perilaku method form](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/form#method)
- **Penanganan dan regresi.** Rotasi kredensial uji yang terdampak, cabut sesi terkait, dan batasi akses ke log yang sudah terlanjur merekam request. Tambahkan uji Playwright dengan input dummy untuk kondisi JavaScript dinonaktifkan atau dimuat lambat. Cek klik dan Enter tidak mengirim kredensial lewat URL, lalu pastikan login normal masih berhasil.
- **Uji ulang.** Chrome headless masih menemukan field dan tombol login aktif saat JavaScript dinonaktifkan. Klik **Masuk** mengirim field kata sandi dummy lewat URL. Uji ulang ini hanya memakai nilai dummy. [Log pengujian administrasi](../output/playwright/administration-mutation-qa.json)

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

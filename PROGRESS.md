# PROGRESS — PDF Manager

## Current Phase

**Pasca Fase 8: kredit, identifier baru, fitur opsional Reader + Compare, signing, uji perangkat Android nyata.** Berikutnya: lihat Next (terutama fallback simpan file di Android, lihat Known Issues).

## Done

### Satu splash di Android, tanpa nama app (2027-01-02)

- **Versi 0.3.2** (2027-01-02): rilis patch di atas 0.3.1, berisi perbaikan di bawah. `package.json`, `tauri.conf.json`, kedua `Cargo.toml` dan `Cargo.lock` disamakan. `versionCode` Android 3002 (> 3001). `cargo test -p pdf-core`, clippy, fmt, `pnpm check`, `pnpm test` dan lint hijau. Build: MSI + NSIS bertanda tangan, APK rilis arm64 lolos `apksigner verify` (v2, CN=Louise Derizhy); hasil di `/dist-release` (0.3.1 dihapus), `SHA256SUMS-0.3.2.txt` dicek. Smoke test exe rilis (WebView2 + CDP): halaman Split tampil, splash hilang, tanpa error konsol. Belum diuji: APK rilis 0.3.2 di perangkat (kode yang sama sudah diuji user) dan installer Windows.

Dilaporkan user: splash sistem hilang, layar kosong (putih atau hitam), lalu splash kedua, baru app. Direproduksi lewat rekaman layar di HP user (Android 16, 0.3.1).

- **Penyebab.** Splash sistem Android 12+ hilang begitu activity menggambar frame pertama (±0,7 dtk di HP user), saat WebView masih kosong. Splash web yang muncul sesudahnya adalah splash kedua. Perbaikan 0.3.1 hanya menyamakan warna jedanya.
- **Perbaikan (Android 12+).** `MainActivity.kt` menahan splash sistem dengan `OnPreDrawListener` (usulan yang dulu ditunda) sampai app siap. Halaman memberi tahu lewat jembatan JavaScript `AndroidLaunch.ready()`, dipasang di `onWebViewCreate` sebelum halaman pertama dimuat. `revealApp()` membuang splash web di baliknya, lalu memanggil `ready()`. Splash sistem dilepas setelah `postVisualStateCallback` (cadangan 500 ms), atau paling lama 6 dtk kalau halaman tidak pernah memanggil. `setOnExitAnimationListener` membuang splash sekaligus, karena animasi keluar sistem menghilangkan ikon lebih dulu. Aturan keep R8 untuk jembatan ada di `proguard-rules.pro`.
- Android 7–11 (tanpa splash sistem) dan desktop tetap memakai splash web.
- **Nama app dihapus dari semua splash** (permintaan user), jadi tinggal ikon: wordmark di `src/app.html` dan `static/splash.css`, `windowSplashScreenBrandingImage`, `drawable/splash_branding.xml`, dan `scripts/splash-wordmark.py`. Uraian wordmark di entri lama di bawah tidak berlaku lagi.
- **Diuji di HP user** (APK rilis arm64, sebelum `setOnExitAnimationListener` dan penghapusan nama): splash tetap tampil lalu langsung ke halaman Split, tanpa layar kosong dan tanpa splash kedua. Dari log sistem, splash tampil 1,2–1,5 dtk (2,9 dtk pada pembukaan pertama setelah pemasangan).
- **APK akhir** (splash dibuang sekaligus, tanpa nama) dipasang di HP user, dan user menyatakan sudah oke.
- **Belum diuji**: Android 7–11. Emulator tidak bisa dipakai karena RAM komputer habis.
- Test: `splash.test.ts` +1. Di Windows dengan RAM 8 GB, build dua arsitektur sekaligus gagal kehabisan memori; build satu per satu.

### Perbaikan splash screen (2026-12-30)

- **Versi 0.3.1** (2027-01-01): rilis patch di atas 0.3.0, berisi PR #10 (perbaikan splash di bawah). `package.json`, `tauri.conf.json`, kedua `Cargo.toml` dan `Cargo.lock` disamakan. `versionCode` Android 3001 (> 3000). `cargo test -p pdf-core`, clippy, `pnpm check` dan `pnpm test` hijau. Build: MSI + NSIS bertanda tangan, APK rilis arm64 lolos `apksigner verify` (v2, CN=Louise Derizhy); hasil di `/dist-release` (0.3.0 dihapus), `SHA256SUMS-0.3.1.txt` dicek. Sebelum versi dinaikkan, build debug dengan kode yang sama dijalankan di HP Android user dan user menyatakan berhasil. Belum diuji: APK rilis di perangkat, installer dan exe rilis Windows.

Dilaporkan user setelah 0.3.0. Di Android, splash sistem tampil "terzoom" dengan tulisan membengkak, lalu layar putih, lalu splash web yang lebih singkat. Di desktop, jendela putih sekitar 1 detik sebelum splash.

- **Tulisan membengkak (Android).** Penyebab, dari `SplashScreenView.java` (AOSP): branding image dipasang sebagai *background* view berukuran tetap 200 × 80 dp (`starting_surface_brand_image_width/height`), jadi direntangkan memenuhi kotak tanpa menjaga proporsi. Wordmark 124,6 × 24 dp menjadi 1,6× lebih lebar dan 3,3× lebih tinggi. Perbaikan: `scripts/splash-wordmark.py` kini membuat kotak persis 200 × 80 dp, dengan teks (tetap 124,6 dp) di tengah horizontal dan huruf kapital di tengah vertikal. Splash web memakai kotak yang sama, 60 px dari bawah, jadi teks naik ±27 px dari posisi sebelumnya dan sama dengan Android. Simulasi menggambar branding seperti sistem: versi 0.3.0 mereproduksi teks yang membengkak, versi baru tidak berubah bentuk.
- **Ikon buram dan tebal (Android, dari membaca kode, belum dilihat di perangkat).** `SplashscreenIconDrawableFactory`: ikon `vector` biasa digambar ke bitmap 108 dp lalu diperbesar 1,78× ke view 192 dp. Ikon yang `Animatable` digambar langsung sebagai vektor. Perbaikan: `drawable/splash_page_animated.xml` (`animated-vector` dari `splash_page.xml`, satu animasi tanpa efek selama 1 ms). Dengan durasi itu, `getShowingDuration` tidak menahan splash lebih lama. Ukuran ikon di atas kertas sudah benar sebelumnya: 160 dp × 1,2 = 192 dp, foreground 1,5× = 288 dp, kotak ikon 128 dp.
- **Layar putih di antara dua splash (Android).** Splash sistem hilang begitu activity menggambar frame pertama, saat WebView masih kosong, dan WebView berwarna putih sampai halamannya tergambar, juga di mode gelap. Perbaikan: `MainActivity.onWebViewCreate` memberi WebView warna `splash_bg` (putih, atau hitam di mode gelap). `onWebViewCreate` dipanggil wry dari `setWebView` di UI thread, sebelum wry memasang warna latarnya sendiri (tidak dipakai di app ini). Jeda sebelum splash web tetap ada, tapi warnanya sama dengan splash.
- **Jendela putih di desktop.** Jendela kini dibuat tersembunyi (`visible: false` di `tauri.conf.json`). Command baru `show_main_window` (`src-tauri/src/window.rs`) menampilkan dan memfokuskannya. Frontend memanggilnya lewat `revealApp()` (`src/lib/splash.ts`) dari layout dan halaman error, *sebelum* splash dipudarkan, karena jendela WebView2 yang tersembunyi bisa tidak menjalankan animation frame. Saat setup, `window::prepare` memberi jendela warna latar sesuai tema sistem (hitam atau putih) dan memasang pengaman: jendela tetap ditampilkan setelah 4 detik kalau frontend tidak pernah memanggil. Tidak ada permission webview baru: command milik app sendiri, capability tetap `core:default`. Android tidak terpengaruh: tao mengabaikan `visible` di Android (`set_visible` kosong), dan wry Android tidak membacanya.
- Tidak dikerjakan (usulan, belum diputuskan): menahan splash sistem Android sampai halaman siap (`OnPreDrawListener`), supaya tidak ada jeda sama sekali. Risikonya lebih tinggi karena tidak bisa diuji tanpa perangkat.
- Test: `splash.test.ts` +3 (`revealApp`: desktop menampilkan jendela lalu memudarkan splash; browser hanya memudarkan; gagal menampilkan tidak menghalangi splash hilang). `cargo clippy --workspace -- -D warnings` hijau (library WebKitGTK dipasang di lingkungan ini).
- **Belum diuji di perangkat**: APK tidak bisa di-build di sini (tidak ada Android SDK), dan desktop Windows belum dijalankan. XML Android hanya divalidasi sintaksnya.

### Splash screen (2026-12-30)

- **Versi 0.3.0** (2026-12-30): rilis minor (fitur baru) di atas 0.2.1, berisi PR #8 (splash screen di bawah). `package.json`, `tauri.conf.json`, kedua `Cargo.toml` dan `Cargo.lock` disamakan. `versionCode` Android 3000 (> 2001). Build: MSI + NSIS bertanda tangan, APK rilis arm64 lolos `apksigner verify` (v2, CN=Louise Derizhy); hasil di `/dist-release` (0.2.1 dihapus), `SHA256SUMS-0.3.0.txt` dicek. Smoke test exe rilis (WebView2 + CDP): splash hilang setelah app tampil, tanpa error konsol. Belum diuji: pemasangan installer dan APK di perangkat.

Permintaan user, di luar SPEC. Gayanya mengikuti referensi dari user: ikon garis di tengah, nama app tebal di tengah bawah, latar hitam atau putih.

- **Layar pembuka web** (semua platform), di `src/app.html`:
  - Ikon Lucide `file-text` (ISC, sudah jadi dependency) sebagai SVG garis: kotak 128 px tepat di tengah, stroke 2, ujung dan sudut membulat. Garis teksnya ditulis kiri ke kanan.
  - Wordmark "PDF Manager" sebagai path vektor: Archivo 600 (instance default font app), 20 px, tengah bawah, 60 px dari tepi. Dibuat oleh `scripts/splash-wordmark.py` (fonttools + uharfbuzz, sekali pakai, bukan dependency proyek), yang juga menulis drawable Android-nya. Path dipakai supaya splash tidak menunggu font dan supaya Android bisa memakainya sebagai gambar.
  - Gaya di `static/splash.css`, yang dimuat sebelum `app.css`, jadi warnanya menyalin token `--bg`, `--fg` dan aturan tema (sistem, atau `data-theme` dari `theme-init.js`).
  - Selama app memuat, garis teks ditarik mundur lalu diketik ulang dari kiri, satu per satu (stroke-dash). Animasi dimulai dari garis lengkap, sama seperti splash sistem, dan diam kalau `prefers-reduced-motion`.
- **Tidak ada waktu tampil minimum**: `src/lib/splash.ts` (`hideSplash`) memudarkan splash 180 ms setelah layout di-mount (frame berikutnya), atau langsung menghapusnya kalau gerakan dikurangi. `+error.svelte` juga memanggilnya. `static/splash.js` adalah pengaman: splash dibuang setelah 10 detik kalau app tidak pernah mount, supaya error tidak tertutup.
- **Splash sistem Android 12+**: `values-v31/themes.xml` dan `values-night-v31/themes.xml` (qualifier `night` mengalahkan `v31`, jadi keduanya perlu) memakai:
  - `windowSplashScreenBackground` = `splash_bg`;
  - `windowSplashScreenAnimatedIcon` = `drawable/splash_page.xml` (ikon yang sama, kotak 128 dp di kanvas 288 dp, di dalam lingkaran 192 dp);
  - `windowSplashScreenBrandingImage` = `drawable/splash_branding.xml` (wordmark yang sama). Sistem meletakkannya di tengah bawah dengan margin 60 dp (`splash_screen_view.xml` di AOSP).

  Warna `splash_bg` dan `splash_fg` ada di `values/colors.xml` dan `values-night/colors.xml`.
- Test: `splash.test.ts` (3, jsdom). Dicek dengan Playwright: terang, gelap, 360 px, frame-frame animasi, reduced motion, build produksi. Drawable Android dirender ulang sebagai SVG dari angkanya sendiri dan identik dengan splash web.
- **Belum diuji di perangkat**: saat fitur dibuat APK tidak bisa di-build (tidak ada Android SDK); APK rilis 0.3.0 berhasil di-build dengan resource ini, tampilannya di perangkat belum dilihat.
- Batasan yang diketahui:
  - Splash sistem Android mengikuti mode gelap *sistem*. Kalau user memilih tema app yang berbeda di Settings, splash sistem dan splash web berbeda warna sesaat.
  - Android 7–11 (minSdk 24) tidak punya splash sistem: yang tampil latar polos, lalu splash web.
  - Di WebView, konten diberi padding sebesar status bar dan navigation bar (`MainActivity.kt`), sedangkan splash sistem memakai layar penuh. Saat peralihan, wordmark bisa naik setinggi navigation bar (±24–48 dp), dan ikon bergeser beberapa dp.

### Dialog Print sistem Windows (2026-12-24)

- **Versi 0.2.1** (2026-12-24): rilis patch di atas 0.2.0, berisi PR #6 (dialog Print sistem Windows di bawah). `package.json`, `tauri.conf.json`, kedua `Cargo.toml` dan `Cargo.lock` disamakan. `versionCode` Android 2001 (> 2000). Build: MSI + NSIS bertanda tangan, APK rilis arm64 lolos `apksigner verify` (v2, CN=Louise Derizhy); hasil di `/dist-release` (0.2.0 dihapus), `SHA256SUMS-0.2.1.txt` dicek. Smoke test exe rilis: Ctrl+P membuka dialog "Print" Windows (`#32770`), setelah ditutup 8 lembar cetak tetap ada, tanpa error. Belum diuji: cetak sampai kertas, APK di perangkat.
- **Ctrl+P di Windows membuka dialog Print bawaan Windows**, bukan lagi preview cetak Edge/WebView2 (dilaporkan user: combobox terpotong, popover mepet, semua printer tertulis "Ready" padahal ada yang offline; dialog itu milik WebView2 dan tidak bisa diubah dari app). Command baru `print_page` (async; command sync jalan di main thread yang dibutuhkan `with_webview`): Windows memanggil `ICoreWebView2_16::ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM)`; macOS/Linux memakai `WebviewWindow::print()` (dialog sistem di sana); mobile mengembalikan error. Browser (dev server) tetap `window.print()`.
  - Catatan progres disembunyikan dan satu frame digambar sebelum dialog dibuka: dialog modal membekukan halaman di frame terakhir, sehingga sebelumnya "Menyiapkan halaman… 7 dari 8" terlihat di belakang dialog.
  - Wadah cetak tidak dibuang saat `afterprint` lagi untuk dialog sistem (dialog tidak memblokir pemanggil, waktunya tidak pasti); dibuang saat cetak berikutnya atau Reader ditutup. Hanya jalur `window.print()` di browser yang membersihkan saat `afterprint`.
  - Capability `core:webview:allow-print` dihapus lagi: app tidak memanggil `window.print()` di Tauri, jadi command bawaan itu tidak dipakai. Error baru `IoCode::Print` ("Tidak bisa membuka dialog cetak").
  - Diuji di exe rilis (WebView2 159, CDP + UI Automation): Ctrl+P → dialog "Print" Windows (`#32770`) dengan daftar printer dan status asli ("EPSON L3210 Series: Offline"), rentang 1–8; tanpa catatan progres di belakangnya; setelah dialog ditutup lembar cetak (8) tetap ada, tanpa error. Belum diuji: mencetak sampai ke kertas atau Microsoft Print to PDF lewat dialog ini, dan macOS/Linux.
  - Konsekuensi: tidak ada preview halaman di Windows (dialog sistem tidak punya preview).

### Cetak dari Reader (2026-12-23)

- **Versi 0.2.0** (2026-12-23): rilis minor (fitur baru) di atas 0.1.3, berisi PR #3: cetak PDF dari Reader (Ctrl+P, toolbar, menu), Ctrl+P diblokir di layar lain, menu klik kanan milik app (Salin, Cetak…). `package.json`, `tauri.conf.json`, kedua `Cargo.toml` dan `Cargo.lock` disamakan. `versionCode` Android 2000 (> 1003), jadi APK bisa dipasang di atas 0.1.3. Build: MSI + NSIS bertanda tangan, APK rilis arm64 lolos `apksigner verify` (v2, CN=Louise Derizhy). Smoke test exe rilis (WebView2, CSP rilis, lewat "Open with" + CDP): Ctrl+P menyiapkan 8 lembar dan gambarnya termuat, menu klik kanan Salin + Cetak…, tanpa error. Belum diuji: dialog cetak sungguhan dan APK di perangkat.
- **Cetak PDF dari Reader** (permintaan user, di luar SPEC; usulan: tambahkan sebagai R15). Sebelumnya Ctrl+P di Reader mencetak seluruh tampilan app (perilaku bawaan webview). Sekarang Ctrl+P (Cmd+P di macOS), tombol printer di toolbar (layar lebar) dan "Cetak…" di menu Aksi lain merender **halaman PDF itu sendiri** lalu membuka dialog cetak sistem.
  - `src/lib/features/reader/print.ts`: setiap halaman dirender PDF.js (`intent: 'print'`, isian form/anotasi ikut) ke PNG 150 DPI (batas 2²⁴ piksel per halaman), dimasukkan ke container `.print-sheets` yang hanya tampil di `@media print` (seluruh app disembunyikan di kertas), `@page` = ukuran halaman pertama dengan margin 0, lalu `window.print()`. Halaman yang orientasinya beda dengan halaman pertama diputar 90° supaya memenuhi kertas (seperti auto-rotate di Merge). Container dan blob URL dibuang saat `afterprint`, saat cetak berikutnya, atau saat Reader ditutup.
  - Di layar lain (Split, Merge, Compress, Settings, dan Reader tanpa dokumen) Ctrl+P dan Ctrl+Shift+P (cetak lewat dialog sistem di Chromium) ditelan oleh handler global di `src/routes/+layout.svelte`, jadi app tidak pernah mencetak tampilannya sendiri lewat keyboard. Menu klik kanan bawaan webview (Back, Reload, Save as, Print…) diganti **menu klik kanan milik app** (`src/lib/ui/ContextMenu.svelte` + `contextMenu.svelte.ts`, dipasang sekali di layout): **Salin** (Ctrl+C) untuk teks terpilih, plus item dari layar yang aktif lewat `contextMenu.extra`; Reader dengan dokumen terbuka menambah **Cetak…** (Ctrl+P). Di Reader menu selalu muncul (Salin nonaktif tanpa seleksi); di layar lain hanya muncul jika ada teks terpilih. Pola menu WAI-ARIA: fokus ke item pertama, ↑/↓/Home/End, Enter, Esc/Tab menutup dan fokus kembali; klik di luar, scroll, resize, atau jendela kehilangan fokus juga menutup. Posisi dijepit ke dalam jendela (`placeMenu`, membalik ke kiri/atas di tepi); tombol menu/Shift+F10 membuka di elemen yang fokus. Salin memakai `navigator.clipboard`, dengan `execCommand('copy')` sebagai cadangan dan toast jika gagal. Kolom teks (input/textarea/contenteditable) tetap memakai menu webview (cut, copy, paste, ejaan; tanpa Print). Android tidak diubah (tekan-lama membuka bar seleksi teks; WebView Android tidak bisa mencetak).
  - Selama menyiapkan: catatan progres "Menyiapkan halaman untuk dicetak: n dari N" dengan tombol Batalkan; Esc juga membatalkan; ganti/tutup dokumen membatalkan. Gagal render → toast dengan pesan jelas.
  - Capability: `core:webview:allow-print` ditambahkan (macOS). *Dihapus lagi 2026-12-24, lihat "Dialog Print sistem Windows".*
  - Keputusan: cetak lewat gambar per halaman (cara PDF.js viewer), bukan mengirim file ke aplikasi PDF lain di OS (butuh app pihak ketiga dan izin shell/opener) atau iframe PDF (WebView2 saja, tidak ada di WebKitGTK/Android). Konsekuensi: teks di hasil cetak berupa gambar 150 DPI; dokumen ratusan halaman butuh waktu dan memori (blob PNG) sebelum dialog muncul.
  - Tertunda: **Android** tidak punya tombol/shortcut cetak (`window.print()` di Android WebView tidak melakukan apa-apa; perlu `PrintManager` lewat plugin Kotlin). Hak akses "boleh dicetak" di PDF (permission flag) belum dihormati. Pilihan halaman dilakukan di dialog cetak sistem (tidak ada pemilih range di app).
  - Test: `print.test.ts` (8: rencana kertas/rotasi, skala DPI, CSS), `keys.test.ts` (+1). E2E baru `tests/e2e/browser-reader-print.mjs` (27 pemeriksaan, `pnpm dev` + Chromium): Ctrl+P → satu lembar per halaman, ukuran kertas = halaman pertama, tidak ada teks UI di kertas, Esc membatalkan dokumen 300 halaman, Ctrl+P/Ctrl+Shift+P diblokir di 5 layar lain, menu klik kanan app (tanpa seleksi tidak muncul, Salin mengisi clipboard, fokus/Esc, kolom teks tetap menu webview, Reader: Salin + Cetak…, Cetak dari menu mencetak PDF); `contextMenu.test.ts` (4: posisi dan state). Dicek visual dengan emulasi media print. Belum diuji: dialog cetak sungguhan di `pnpm tauri dev` (Windows/macOS/Linux).

### Perbaikan (2026-12-21)

- **Reader "500 Internal Error" di Android yang bertahan sampai Clear data** (dilaporkan user, build rilis). Penyebab: file dibandingkan dengan `JSON.stringify(FileRef)`. Rust mengirim field dalam urutan struct (`kind, uri, documentTopTreeUri`), sedangkan `tauri-plugin-store` menyimpannya lewat `serde_json::Map` yang mengurutkan kunci (`documentTopTreeUri, kind, uri`). Setelah restart, file yang sama dibuka lagi tidak dikenali sebagai entri recent yang sudah ada, jadi tersimpan dua kali. Setelah restart berikutnya keduanya identik, dan `{#each}` berkunci di `Recent.svelte` melempar `each_key_duplicate` (juga di build produksi), sehingga SvelteKit menampilkan 500 setiap kali app dibuka. Desktop tidak kena karena `{kind, path}` sudah urut abjad. Efek samping yang sama: bookmark dan posisi baca file Android "hilang" setelah restart.
  - Perbaikan: `src/lib/ipc/fileref.ts` (`fileKey` / `sameFile` yang tidak bergantung urutan field, `isFileRef`) dipakai di prefs, marks, tabs, loader, Recent, dan Compress. Saat dimuat, `normalizeRecent` dan `normalizeMarkSets` membuang entri rusak, menggabungkan duplikat (recent: entri terbaru menang; bookmark: per halaman yang `at`-nya terbaru), lalu menulis hasilnya kembali. Jadi perangkat yang sudah terkena pulih sendiri tanpa Clear data.
  - Test: `fileref.test.ts` (4), `prefs.test.ts` (3), `marks.test.ts` (+3). Reproduksi E2E (localStorage berisi recent dobel): sebelum perbaikan 500, sesudahnya Reader terbuka dengan 1 entri dan data tersimpan sudah bersih. Belum diuji ulang di tablet.
- **Halaman error yang menjelaskan penyebab** (permintaan user, di luar SPEC; menindaklanjuti aturan 7 di CLAUDE.md): `src/hooks.client.ts` (`handleError`, hanya untuk error `kind: 'unknown'`) menyimpan `detail` (`Nama: pesan`) dan maks. 12 baris stack lewat `src/lib/errors/report.ts`. `src/routes/+error.svelte` menampilkan status, penjelasan, detail, stack yang bisa dibuka, serta tombol Muat ulang / Ke Split / Salin detail (versi app, status, path, error, user agent). 404 tampil sebagai "Halaman tidak ditemukan". EN + ID. Test: `report.test.ts` (4). Dicek dengan Playwright (error sengaja dipicu di Reader, desktop + 390 px, terang/gelap). Catatan: error yang terjadi *setelah* halaman tampil (di effect atau async) tidak melewati `handleError`; itu tetap ditangani per fitur lewat toast.
- **Versi 0.1.1** (`package.json`, `tauri.conf.json`, `src-tauri` dan `pdf-core` di Cargo): rilis patch berisi dua perbaikan di atas. `versionCode` Android dihitung Tauri dari versi (1001 > 1000), jadi APK baru bisa dipasang di atas 0.1.0 tanpa uninstall.
- **Versi 0.1.3**: rilis patch di atas 0.1.2 (PR #2 sudah di-merge). Isinya commit `fbf26ac` (perubahan oleh user): lebar maksimum layar awal Reader (`.start`) 1080 → 1200 px, dan urutan import `Reader.svelte` dirapikan (tanpa perubahan perilaku). Versi di `package.json` sudah 0.1.3 di commit itu; `tauri.conf.json`, kedua `Cargo.toml` dan `Cargo.lock` disamakan. `versionCode` Android 1003. Catatan: file `package.json` sempat berisi `"0.1"` (suntingan belum selesai, bukan semver) dan dikembalikan ke 0.1.3.
- **Versi 0.1.2**: rilis patch berisi perbaikan lebar halaman di bawah. `versionCode` Android 1002 (> 1001), jadi APK bisa dipasang di atas 0.1.1.
- **Lebar halaman Reader tidak konsisten** (dilaporkan user; dirilis di 0.1.2). Dua gejala, dua penyebab di rumus zoom bernama PDF.js (diukur dengan Playwright di 2400/1400/1000/390 px):
  - *Tidak memenuhi layar lebar*: `auto` dibatasi `MAX_AUTO_SCALE` 1,25, jadi halaman A4 mentok 991 px (di area 2184 px sisa 1193 px kosong).
  - *Lebih lebar dari layar* (scroll horizontal): `page-width` dan `auto` dihitung dari halaman yang sedang aktif saja, jadi di PDF dengan ukuran halaman campuran halaman yang lebih lebar meluap (3034 px di area 2184 px), dan lebar dokumen ikut berubah menurut halaman yang aktif saat jendela di-resize.
  - Perbaikan: `src/lib/features/reader/fit.ts` (fungsi murni `fitScale`) menghitung `auto` dan `page-width` dari **halaman terlebar** dokumen, tanpa batas 125 %. `viewer.ts` menerapkannya sebagai skala numerik, mengingat nama zoom yang aktif (menu tetap menampilkan "Auto"/"Fit width"), dan menghitung ulang saat container di-resize, saat layout satu/dua halaman berubah, dan saat ukuran halaman selesai dipindai. Zoom manual (tombol, Ctrl+roda, pinch) menghapus nama itu sehingga tidak ditimpa. `auto` tetap menampilkan satu halaman utuh jika dokumen dibuka dengan halaman landscape (slide). `page-fit` (presentasi) tidak diubah.
  - Keputusan: ukuran halaman dipindai di latar belakang hanya untuk dokumen ≤ 300 halaman (`SCAN_LIMIT`). `disableAutoFetch` membuat PDF.js tidak membaca halaman lain, dan memindai semua halaman PDF besar yang di-stream berarti membaca hampir seluruh filenya (melanggar aturan "jangan muat PDF besar"). Dokumen lebih besar memakai halaman yang sudah dimuat PDF.js. Keterbatasan: di PDF > 300 halaman, halaman lebar yang muncul belakangan masih bisa meluap.
  - Efek yang disengaja: di layar sangat lebar, halaman kini ikut melebar (2144 px pada area 2184 px). Yang ingin lebih kecil memilih persentase tetap di menu zoom.
  - Mode Buku diukur juga: selalu di dalam area di semua ukuran, tidak diubah.
  - Test: `fit.test.ts` (9); E2E baru `tests/e2e/browser-reader-fit.mjs` (35 pemeriksaan, jalan di browser terhadap `pnpm dev`, tanpa Tauri). Pada `viewer.ts` lama E2E ini gagal 17 dari 35, pada yang baru lolos semua. Belum diuji: aplikasi desktop/Android sungguhan dan Compare (memakai `createViewer` dua kali dengan `setZoom` yang sama; ukuran halaman kedua sisi sama).

### Pasca Fase 8 (2026-12-19)

- **Kredit "© 2026 Louise Derizhy"**: `LICENSE` (MIT), README (Credits), `tauri.conf.json` (`copyright`, `publisher`), `authors` di Cargo workspace + `package.json`, grup **About** di Settings (nama, versi dari `package.json` lewat `__APP_VERSION__`, lisensi, kredit).
- **Identifier `com.derizhy.pdfmanager`** (Open Question 5 selesai): `tauri.conf.json`, namespace/applicationId Android, paket Kotlin dipindah ke `com/derizhy/pdfmanager`.
- **Reader R8/R9/R11/R13**: tab (maks. 12, hanya tab aktif yang dimuat, Ctrl+Tab/Ctrl+W), bookmark pribadi + catatan (Ctrl+D, panel "Bookmarks", disimpan di prefs `marks`, PDF tidak diubah), presentasi (F5, layar hitam, klik/Space/→ maju, sepertiga kiri mundur, Esc atau tombol Back keluar) dan layar penuh (F11, command `set_fullscreen`), menu "More" (komponen `ui/Menu.svelte`, WAI-ARIA) dengan aksi cepat: Split dari halaman N, Kirim ke Merge, Kompres PDF ini.
- **Compress "Compare"**: overlay dua panel PDF.js (asli vs hasil) dengan scroll dan zoom sinkron, keterangan ukuran + penghematan.
- **Signing**: Windows lewat `scripts/sign-windows.mjs` (`bundle.windows.signCommand`), sertifikat self-signed per mesin (thumbprint di `~/.pdfmanager/windows-signing.json`, tidak di repo); installer MSI/NSIS dan exe di dalamnya tertanda tangan. Android: keystore PKCS12 RSA 4096 di `~/.pdfmanager/`, `build.gradle.kts` membaca `keystore.properties` jika ada; APK rilis lolos `apksigner verify` (v2, CN=Louise Derizhy).
- **Uji perangkat nyata** (tablet Xiaomi Pad 8, Android 16 / HyperOS, WebView 158, APK rilis bertanda tangan): install + start ok; Settings About ok; buka PDF lewat picker SAF (content URI), render + thumbnail + daftar isi ok; bookmark + catatan ok dan bertahan setelah update app; dua tab, ganti tab menyimpan halaman; recent + posisi baca bertahan; presentasi: tap maju dan memunculkan kontrol keluar; menu More + aksi cepat Compress ok. **Bug ditemukan dan diperbaiki**: tombol Back Android saat presentasi keluar dari Reader → kini mengakhiri presentasi/layar penuh (entri history shallow `pushState`, dibuang lagi saat keluar dengan Esc/X). E2E desktop baru: "Back ends the presentation and stays in the Reader".
- **Folder output default Android: `Documents/PDF Manager`** (keputusan user). Jenis `DirRef` baru `appDocuments`; ditulis lewat MediaStore (`PublicStorage::create_new_file_with_pending` → tulis → `set_pending(false)`, dihapus jika gagal), tanpa picker, jadi tetap jalan di perangkat yang picker folder-nya rusak. "Ganti folder" tetap bisa memilih folder SAF; tombol "Pakai Documents/PDF Manager" mengembalikannya. Fitur `legacy-storage-permission` plugin: izin storage hanya untuk Android ≤ 9 (`maxSdkVersion 28`). Test: serialisasi `appDocuments`, default per platform, `dirLabel`. E2E desktop split/merge/compress ulang: ok. **Diuji di tablet**: photos.pdf 12,6 MB → 50 KB tersimpan di `Documents/PDF Manager` (PDF utuh, asli tidak berubah, langsung terlihat di picker app lain), Compare membuka hasil lewat URI MediaStore, scroll sinkron.
- **Split dan Merge di tablet**: Split "Each page" mixed-sizes-rotation.pdf → 8 file di `Documents/PDF Manager/mixed-sizes-rotation_split/` (ukuran halaman + `/Rotate` utuh); Merge outline.pdf + mixed → `outline_merged.pdf`, dibuka ulang dengan lopdf: 18 halaman, ukuran/rotasi benar, outline digabung dengan bookmark per file.
- **Installer Windows + "Open with"** (permintaan user, di luar SPEC):
  - Installer NSIS kini per-mesin (`installMode: perMachine`) → default `C:\Program Files\PDF Manager`, minta izin admin. MSI memang sudah per-mesin di Program Files.
  - Asosiasi file `.pdf` (`bundle.fileAssociations`, role Viewer; hanya di `tauri.windows.conf.json` dan `tauri.linux.conf.json`, karena di Android Tauri membuat intent filter yang belum ditangani app) di kedua installer: PDF Manager muncul di "Open with" dengan perintah "Open with PDF Manager".
  - App membuka PDF dari argumen baris perintah (`src-tauri/src/launch.rs`: antrean `LaunchFiles`, command `take_launch_files`, event `open-files`). Peluncuran kedua saat app sudah jalan diteruskan oleh `tauri-plugin-single-instance` 2.5.5 (MIT/Apache-2.0): jendela maju ke depan, file dibuka sebagai tab baru. Frontend: `FileGateway.onOpenFiles`, `session.readerFiles` (daftar, menggantikan `readerFile`), Reader juga menerima file saat sedang tampil.
  - Test: `launch.rs` (2: argumen → file PDF yang bisa dibaca, path relatif, flag/ekstensi lain/file hilang dibuang; antrean dikuras). E2E baru `tests/e2e/desktop-open-with.mjs` terhadap exe rilis: file saat start-up terbuka di Reader, peluncuran kedua keluar (kode 0) dan menambah tab, peluncuran saat Split tampil pindah ke Reader tanpa tab ganda — semua ok. `desktop-merge.mjs` kini juga memeriksa "Open in Reader". Script installer yang dihasilkan diperiksa: NSIS `$PROGRAMFILES64`, WiX `InstallScope="perMachine"` + ProgId `.pdf`.
- **"Open with" di Android** (permintaan user): intent filter `VIEW` + `content:` + `application/pdf` ditulis tangan di `AndroidManifest.xml` (bukan lewat `fileAssociations`, yang juga menambah SEND/BROWSABLE). Tauri/tao melaporkan intent itu sebagai `RunEvent::Opened` (saat start dan saat app sudah jalan, activity `singleTask`); `launch::opened` mendeskripsikan URI lewat android-fs (`files::android_describe_uri`: nama, ukuran, tipe PDF), memasukkannya ke antrean yang sama dengan desktop, dan frontend membuka file sebagai tab di Reader.
- **Ikon diseragamkan**: Android sebelumnya masih memakai logo bawaan Tauri; kini ikon launcher (adaptive: latar hitam + dokumen putih di zona aman, plus versi legacy dan bulat) dibuat dari `src-tauri/icons/icon.png`, sama dengan ikon desktop. Dilihat di tablet (halaman info aplikasi).
- **Mode buku di layar sentuh, diperbaiki** (ditemukan di tablet):
  - page-flip baru mengikuti jari setelah 250 ms, jadi **tap biasa tidak membalik halaman**. `FlipEngine` kini menangani tap cepat sendiri (`tapStep`: separuh kanan maju, separuh kiri mundur; tekan lama, drag dan swipe tetap ke page-flip, jadi tidak pernah membalik dua kali). Test `spreads.test.ts` (+2).
  - **Tablet portrait**: toolbar Reader bertumpuk (ikon saling menimpa, judul hilang) dan halaman buku terpotong di kanan. Penyebab: breakpoint 720 px memakai lebar *jendela*, padahal navigasi app memakan ±216 px, jadi Reader hanya ±560 px. Kini toolbar ringkas dan sidebar mengambang mengikuti lebar Reader sendiri (`@container reader (width < 800px)` + `ResizeObserver`, satu konstanta `NARROW_READER`). E2E baru: tidak ada kontrol toolbar yang bertumpuk pada 420–1100 px; sidebar mengambang di Reader sempit.
  - **Hover lengket di layar sentuh** (tombol tetap abu-abu, petunjuk "Ctrl 4" muncul setelah tap): semua gaya `:hover` (27 aturan) kini di dalam `@media (hover: hover)`; `:focus-visible` tetap berlaku untuk keyboard.
  - **Sampul dan halaman terakhir tidak membalik halus**: dengan `showCover`, page-flip membuat halaman pertama (dan halaman terakhir yang sendirian) "hard": berputar 3D, bayangan penuh langsung menutup separuh kosong di frame pertama, dan tidak mengikuti jari. `FlipEngine` kini menyetel semua halaman `soft` setelah `loadFromHTML`. Direkam di tablet (ke/dari sampul, ke/dari halaman 10): melengkung seperti halaman lain.
  - Diuji ulang di tablet: tap kanan/kiri, swipe cepat (tepat satu halaman), drag lambat (halaman mengikuti jari), portrait (toolbar dua baris, satu halaman di tengah) dan kembali ke landscape.
- **Tombol Back Android menutup lapisan teratas** (`src/lib/ui/backLayer.ts`): setiap dialog/overlay memegang satu entri history shallow; Back menutup lapisan teratas saja (stack, untuk lapisan bertumpuk), menutup dengan cara lain membuang entrinya. Dipakai oleh presentasi/layar penuh Reader, Compare, dan `Dialog` (mis. Simpan sebagai buku, password). Bug yang ditemukan di tablet: Back di Compare keluar dari Compress dan hasilnya hilang. Test: `backLayer.test.ts` (5); E2E "Back closes Compare and the results stay", "Back closes the dialog and stays in book view"; diuji ulang di tablet (Compare, presentasi).
- Test: `marks.test.ts` (5), `tabs.test.ts` (5), `keys.test.ts` (+2); E2E `desktop-reader-extras.mjs` (45 pemeriksaan termasuk axe pada tab, presentasi, menu, Compare).

### Fase 8 — Polish (2026-12-19)

- **i18n English + Bahasa Indonesia** (SPEC G8) tanpa library: `src/lib/i18n/index.svelte.ts` (`i18n.choice/locale`, `t()`, `formatNumber`, `formatDate`, `systemLocale()`), kamus `en/{common,errors,split,merge,compress,reader}.ts` dan `id/*` dengan tipe `Messages` yang sama (kunci yang hilang = error `pnpm check`). Teks berparameter adalah fungsi. Pilihan System / English / Bahasa Indonesia di Settings, disimpan di localStorage `pdfm.locale`; `<html lang>` ikut. Angka, ukuran file (`1,5 MB`) dan tanggal memakai `Intl` sesuai locale. Semua fitur, dialog, toast, aria-label dan placeholder diterjemahkan.
- **Pesan error manusiawi dan bisa diterjemahkan**: pesan tidak lagi dirakit di Rust. `pdf-core` punya `PlanIssue` (enum bertag `code` + parameter, mis. `pageOutOfRange {page,total}`) di dalam `PdfError::InvalidPlan`; `src-tauri` punya `AppError::Io { code: IoCode, reason: IoReason, path, detail }` (aksi apa yang gagal + sebabnya: tidak ditemukan / izin ditolak / disk penuh / lain). Frontend `ipc/errors.ts` menerjemahkan keduanya, mis. "Tidak bisa menulis “C:\out\a.pdf”: disk penuh." Field `message` bahasa Inggris tetap ada untuk log.
- **Aksesibilitas**: audit axe-core (WCAG 2.1 A/AA, termasuk kontras) di app desktop nyata: 5 layar kosong + Split/Merge/Compress/Read/Buku/dialog berisi file, Light/Dark × en/id = 68 pemeriksaan, **0 pelanggaran**. Setiap kontrol yang bisa di-Tab punya focus ring terlihat (dicek otomatis di 5 layar). `tests/e2e/desktop-a11y.mjs` juga memeriksa tidak ada teks Inggris tersisa di UI Indonesia.
- **Empty state** diperiksa per fitur: layar dropzone dengan penjelasan + tombol di keempat fitur, Merge dengan < 2 file, Reader tanpa daftar isi / pencarian tanpa hasil / recent kosong, Compress tanpa gambar ("Tanpa gambar: hanya pengemasan ulang…").
- **Uji E2E desktop ulang** (semua skrip `tests/e2e/` memaksa `pdfm.locale = en`, karena WebView2 mengikuti bahasa sistem): split, split-p1, merge, compress, read, book, a11y — semua ok.
- **Build rilis** `pnpm tauri build`: berhasil. Hasil `target/release/pdf-manager.exe` (15 MB), `bundle/msi/PDF Manager_0.1.0_x64_en-US.msi` (6,9 MB), `bundle/nsis/PDF Manager_0.1.0_x64-setup.exe` (5,5 MB). Exe rilis diuji lewat CDP: Reader merender PDF (worker PDF.js + byte range di bawah CSP rilis), Split memuat file, tanpa error konsol. **Bug yang hanya muncul di rilis, sudah diperbaiki**: Vite meng-inline subset font kecil sebagai `data:` URL, yang diblokir CSP `font-src 'self'` → `build.assetsInlineLimit` tidak pernah meng-inline font (`vite.config.ts`). CSP tidak dilonggarkan.
- `README.md`: cara build desktop (prasyarat per OS, output installer) dan Android (SDK/NDK/JDK, env, target Rust, APK/AAB, signing), daftar perintah pemeriksaan dan cara menjalankan E2E.
- Test: `src/lib/i18n/i18n.test.ts` (5: bentuk kamus sama, tidak ada teks kosong, deteksi locale sistem, ganti ke Indonesia, kata-kata IoError); `src-tauri` 2 test serialisasi error (`io_errors_serialize_with_code_and_reason`, `pdf_errors_keep_their_kind`).

### Fase 7 — Mode Buku (2026-12-19)

- **Tampilan buku di Reader** (layout "Book" di menu Page layout, juga di layar sempit): `src/lib/features/reader/book/`.
  - `FlipEngine.ts`: satu-satunya file yang mengimpor `page-flip` (mode HTML, ukuran `stretch`, `autoSize` mati sehingga buku dipaskan ke lebar **dan** tinggi area). Antarmuka: `next/prev/go/resize/destroy`, `page`, `orientation`. Tipe di `page-flip.d.ts` (paket tidak membawa deklarasi).
  - `pages.ts`: PDF.js merender halaman ke canvas sesuai ukuran tampil × devicePixelRatio (maks 3), lalu WebP blob URL. Satu render sekaligus, urutan: spread terlihat dulu lalu keluar. Halaman di luar jendela ±4 spread dilepas (`revokeObjectURL`). Ukuran dibulatkan per 160 px supaya resize kecil tidak memicu render ulang.
  - `spreads.ts` (murni, diuji): sampul tunggal lalu pasangan [1 2][3 4]…, portrait = satu halaman; jendela render, urutan render, langkah instan, label.
  - Balik halaman: drag sudut, klik, swipe (page-flip), panah/PageUp/PageDown/Home/End, tombol pager, kotak nomor halaman, daftar isi di sidebar (`destPage` di `outline.ts`). Portrait otomatis di bawah lebar 2 × 280 px. `prefers-reduced-motion`: tanpa animasi, bayangan, dan lipatan sudut.
  - Mode malam: halaman dirender dengan `pageColors` dari token (buku dibangun ulang). Zoom disembunyikan di tampilan buku; Find (tombol/Ctrl+F) keluar dari tampilan buku lalu membuka pencarian, karena buku tidak punya text layer.
  - Preferensi `reader.book` disimpan; posisi baca tetap tercatat di recent.
- **Simpan sebagai tampilan buku**: `pdf-core::book` dengan `preview_book_layout` (rencana: layout/mode saat ini, ada bookmark?, sudah buku?, incremental?, terenkripsi?) dan `save_book_layout`. Ditulis sebagai **incremental update** (byte asli utuh, katalog baru + xref bergaya sama ditambahkan). File yang xref-nya rusak (dibangun ulang lopdf) ditulis ulang utuh. File terenkripsi tetap terenkripsi dengan password yang sama. Command Tauri `preview_book_layout` / `save_book_layout` (atomic write, kebijakan bentrok nama, input dilindungi). UI: tombol "Save as book view…" di toolbar tampilan buku → dialog berisi penjelasan, nama file (`<nama>_book.pdf`), folder, kebijakan bentrok; PDF yang sudah buku → "No copy is needed".
- Test: `crates/pdf-core/tests/book.rs` (11: 1 halaman, outline, PageMode lama dipertahankan tanpa bookmark, sudah buku, password, password kosong tetap terenkripsi, xref stream → update xref stream, xref rusak → ditulis ulang, rotasi/form/anotasi/atribut warisan utuh, 300 halaman, input jelek). Vitest: `spreads.test.ts` (8), `save.test.ts` (4), `state.test.ts` (+1).
- E2E desktop `tests/e2e/desktop-book.mjs`: 26/26 ok (sampul tunggal, panah/tombol/klik, hanya ≤ 18 halaman ber-gambar, lompat ke 150 melepas halaman jauh, Home/End, diingat setelah reload, daftar isi, malam, sempit = satu halaman, simpan salinan = incremental + original utuh, salinan terdeteksi "sudah buku", Ctrl+F keluar dari buku, tanpa page error). Screenshot light/dark/malam/sempit/dialog diperiksa.
- Bug ditemukan E2E dan diperbaiki: setelah Enter di kotak nomor halaman fokus kembali ke scroller PDF.js yang tidak ada di tampilan buku, sehingga Home/End masuk ke input → `focusPages()`.

### Fase 6 — Compress (2026-12-19)

- `pdf-core::compress` (`src/compress.rs`): `analyze(input, password, options)` (rencana/preview tanpa menulis: jumlah gambar, porsi byte gambar, DPI efektif tiap gambar yang bisa diproses, gambar yang akan diturunkan, gambar yang dilewati per alasan, ada metadata/thumbnail/lampiran/JavaScript, terenkripsi?) dan `compress(input, password, options, sink)` → `(Option<bytes>, CompressReport)`.
- **Lossless** (selalu): hapus object tak terpakai, gabungkan stream identik (hash + verifikasi penuh, referensi dialihkan), Flate ulang level 9 (hanya dipakai jika lebih kecil; stream dengan predictor dibiarkan), simpan dengan object streams + xref stream.
- **Balanced / Strong / Custom**: DPI efektif dihitung dari penempatan di halaman (CTM `q/Q/cm` + `Do`, rekursif ke Form XObject dengan `/Matrix`, per sumbu, rotasi aman; penempatan terbesar menentukan). Gambar di atas ambang diturunkan (CatmullRom) dan di-encode JPEG (`image` crate, pure Rust); gambar lain di-encode ulang hanya jika ≥ 10 % lebih kecil. Opsi grayscale. Gambar yang posisinya tidak diketahui (thumbnail, pola, tampilan anotasi) tidak diturunkan.
- **Dilewati dan dihitung**: CMYK/ICC N=4, Separation/DeviceN, JBIG2, JPX, CCITT, Indexed, ImageMask/`/Mask`/SMask dengan `/Matte`, `/Decode` non-standar, bit ≠ 8, > 120 MP, data rusak. SMask biasa dibiarkan apa adanya (ukurannya boleh beda dari gambar).
- **Never-grow**: hasil tidak lebih kecil → tidak ada file baru, laporan "Already optimal".
- P1: hapus metadata (Info + XMP), thumbnail tertanam, lampiran (EmbeddedFiles + anotasi FileAttachment), JavaScript (Names/JavaScript, OpenAction/A JavaScript, semua `/AA`); Custom (target DPI, ambang, kualitas, grayscale).
- PDF terenkripsi: dibuka dengan password, hasil **dienkripsi ulang dengan password yang sama** (`Document::encrypt` dengan state asli).
- Tauri: `analyze_compress`, `compress_files` (batch berurutan, satu file di memori, event `done`/`failed` per file, gagal satu file tidak menghentikan batch, cancel menghentikan).
- UI `Compress.svelte`: daftar file dengan **strip komposisi** (porsi data gambar = bagian yang bisa dikecilkan), ekspektasi jujur per file (mis. "Images are only 4% of this file…", "3 images will be reduced to 150 DPI"), password per file, error per baris; preset + Custom dengan validasi per field; "Also remove" dengan info "Found in N of M"; nama (akhiran), folder (diingat), konflik; progress per file/gambar; tabel hasil `Name | Before | After | Saved | Notes` + total, Open di Reader, Open folder.
- Test: 22 test integrasi (`tests/compress.rs`: lossless/dedup/unused, never-grow, Balanced 375→150 DPI, Strong < Balanced, di bawah ambang, penempatan terbesar, Form XObject + rotasi, gambar tanpa penempatan, grayscale, gray + ICC, SMask, 5 jenis gambar dilewati dengan data tetap sama, strip 4 jenis, terenkripsi tetap berpassword, 300 halaman/form/outline/campuran, input jelek, xref rusak, cancel, progress, render hayro sebelum/sesudah) + 1 `#[ignore]` untuk `fixtures/real/`; 3 unit test; vitest `compress/state.test.ts`. E2E desktop `tests/e2e/desktop-compress.mjs` (12 cek: analisis, ekspektasi, password salah/benar, validasi Custom, foto 12,6 MB → 50 KB, catatan, password tetap, never-grow, sumber tidak berubah, tanpa `.tmp`, run kedua → `(2)`). Output dicek dengan `examples/inspect` dan dibuka di Reader. `cargo check` Android hijau.

### Fase 5 — Reader (2026-12-19)

- **Streaming**: PDF tidak pernah dibaca utuh ke frontend. File ≤ 2 MB dibaca sekali; yang lebih besar dimuat PDF.js lewat `PDFDataRangeTransport` (chunk 256 KB, `disableAutoFetch`) yang meminta byte range ke command Rust `open_reader` / `read_range` / `close_reader` (`src-tauri/src/reader.rs`: handle file terbuka, maks 32, range maks 16 MB). Desktop membuka path, Android membuka content URI lewat `open_file_readable`. `FileGateway.readBytes` diganti `openRange()`, command `read_file` dihapus. E2E: membuka PDF 4,1 MB / 200 halaman hanya membaca ~0,96 MB dalam 16 range.
- **Viewer** (`features/reader/viewer.ts`): `PDFViewer` + `EventBus` + `PDFLinkService` + `PDFFindController` dari `pdfjs-dist/web/pdf_viewer.mjs`. R1 virtualisasi (hanya halaman dekat viewport yang punya canvas), R5 text layer, link internal jalan, link eksternal **tidak dibuka**. R2 zoom: Auto / Fit width / Fit page / 50–400 %, tombol, Ctrl+=/−/0, Ctrl+roda dan pinch trackpad di titik pointer (`updateScale` + origin), pinch dua jari di layar sentuh; zoom bernama dihitung ulang saat container berubah ukuran (ResizeObserver). R6 tata letak: kontinu, satu halaman, dua halaman, dua halaman dengan cover sendiri.
- R3 sidebar: thumbnail lazy (IntersectionObserver, antrean loader yang sama dengan Splitter) dengan halaman aktif ditandai, dan daftar isi (outline) sebagai tree ARIA dengan nomor halaman, lipat/buka, entri yang sedang dibaca ditebalkan. Di layar sempit sidebar menjadi overlay.
- R4 cari: Ctrl+F, Enter/Shift+Enter/F3/Ctrl+Shift+G, "3 of 12" / "No matches", highlight abu-abu dari token (bukan warna PDF.js).
- R7: recent files (maks 20) + halaman terakhir, pengaturan reader (tata letak, zoom, sidebar, mode malam) disimpan lewat `tauri-plugin-store` di balik command `prefs_get` / `prefs_set` (`src-tauri/src/prefs.rs`, kunci di-whitelist, maks 512 KB). Folder output terakhir Split/Merge dipindah dari localStorage ke store (migrasi otomatis). Daftar recent menampilkan posisi baca ("Page 12 of 300") dan garis progres; file yang hilang → pesan jelas + "Remove from recent".
- R8 (P1, sebagian): mode malam memakai `pageColors` PDF.js dari token `--night-paper` / `--night-ink` (teks dan vektor diinversi, gambar tetap); viewer dibangun ulang dan posisi dipertahankan.
- R10 shortcut (`keys.ts`, diuji): ←/→, PgUp/PgDn, Home/End, Ctrl+F, Ctrl+G (fokus ke kotak halaman), Ctrl+zoom, Esc.
- Password: `PasswordException` → form password, "That password is not correct." jika salah.
- Perbaikan loader: antrean thumbnail tidak lagi membuka ulang dokumen yang sudah ditutup (sebelumnya membocorkan dokumen dan bisa "membuka" file yang sudah dihapus).
- CSS PDF.js dibungkus `@scope (.pdfjs-host)` (dibuat oleh `scripts/copy-pdfjs-assets.mjs`, di-gitignore), karena `pdf_viewer.css` asli menata `.sidebar`, `.dialog`, `.spread` dan `:root { color-scheme }` secara global dan merusak navigasi app.
- Test: `keys.test.ts`, `outline.test.ts`, `state.test.ts` (vitest 42 hijau). E2E desktop `tests/e2e/desktop-read.mjs` (17 cek: range loading, virtualisasi, text layer, keyboard, cari, zoom tombol/Ctrl+roda, 4 tata letak, mode malam, lompat via thumbnail, outline, resume dari recent, password, file hilang, recent bertahan setelah reload, tanpa error halaman). Tampilan dicek Light, Dark, sempit (400 px) + overlay sidebar. `cargo check --target aarch64-linux-android` hijau.

### Fase 4 — Merger (2026-12-19)

- `pdf-core::merge`: `preview_merge(page infos, request)` → `MergePlan` (per halaman output: file sumber, halaman, ukuran, `Placement` = kotak konten + rotasi total + clip) tanpa akses file; `merge(plan, passwords, read, sink)` mengeksekusi rencana, membaca sumber satu per satu (hanya satu PDF sumber di memori).
- **Keep**: halaman disalin apa adanya (lewat `extract_pages` + renumber), anotasi/link dipertahankan, field form digabung ke satu `/AcroForm`.
- **Uniform**: halaman sumber → Form XObject (`BBox` = CropBox, stream tunggal dipakai ulang tanpa dekode/encode ulang; banyak stream → didekode dengan batas 512 MB lalu dikompres) digambar dengan `cm` = translate(−crop) · rotate · scale · translate. Target A4/Letter/Legal/A3/A5/halaman pertama/terbesar/custom (mm), Fit/Fill (Fill di-clip ke kotak margin), auto-rotate (seperempat putaran berlawanan jarum jam), orientasi Portrait/Landscape/Mayoritas, margin mm. `/Rotate` dan CropBox sumber dihormati.
- P1: bookmark per file (judul = nama file) + bookmark asli (dipetakan ulang, bersarang di bawah bookmark file); halaman kosong setelah file berhalaman ganjil (kecuali file terakhir); rotasi per file 90/180/270.
- Error per file: `PdfError::InFile { file, name, error }` ("report.pdf: The password is incorrect."); error baru `Read`.
- **Test visual** (`tests/merge.rs`): output dirender ke bitmap dengan `hayro` (dev-dependency, Apache-2.0 OR MIT) dan dicek: ukuran raster = ukuran target, kotak tinta = kotak konten rencana (±2 px), penanda pojok kiri-atas sumber ada di kuadran yang benar (kiri-atas, atau kiri-bawah setelah auto-rotate), Fill tidak menggambar di luar margin, rotasi file di mode Keep. Ditambah test fungsional: ukuran asli, range + rotasi per file, form/anotasi, bookmark, halaman kosong, terenkripsi, rusak, cancel, atribut warisan, 300 halaman.
- `PickedFile.modified` (ms epoch; desktop dari metadata, Android dari `get_metadata`) untuk sort tanggal. Plugin dialog/opener dipindah ke dependency khusus desktop.
- UI `Merger.svelte`: daftar file (thumbnail halaman 1, jumlah halaman, ukuran), urutkan ulang dengan seret (pointer events) + tombol naik/turun + panah keyboard di handle, sort cepat (A–Z, Z–A, angka berurutan/natural, terlama dulu), range halaman + rotasi per file, password per file, panel ukuran halaman, opsi bookmark/halaman kosong, **lembar kontak hasil** (`ResultSheet.svelte`: tiap halaman output dengan thumbnail sumber ditempatkan/diskalakan/diputar sesuai rencana), nama file output, folder (diingat), konflik, progress + cancel, Open folder / Open in Reader.
- E2E desktop `tests/e2e/desktop-merge.mjs`: drop 3 file, sort nama, range salah dilaporkan di barisnya dan memblokir merge, reorder dengan keyboard, merge Keep (12 halaman) dan Uniform A4 (12 halaman, nama bentrok → `(2)`), sumber tidak berubah. Seret dengan mouse dicek terpisah. Output divalidasi dengan `examples/inspect` (ukuran/rotasi/bookmark). Tampilan dicek di layar sempit + Dark.

### Fase 3 — Splitter (2026-12-19)

- `pdf-core::split`: `SplitMode` (ranges, extract, everyN, equalParts, cutAfter, perPage, bookmarks, list) → `preview_split(total, outline, request)` mengembalikan `SplitPlan` (output, halaman, nama final, peringatan) tanpa menulis file; `split_groups` mengeksekusi rencana. Test plan→eksekusi untuk semua mode di `tests/split_core.rs` + `plan_tests`.
- Error baru `LineRange { line, range }` untuk mode daftar (`nama | halaman` per baris); peringatan `CutIgnored` untuk potong setelah halaman terakhir.
- Command Tauri `preview_split`, `fill_names`; `pick_dir` Android memanggil `persist_uri_permission`.
- UI `Splitter.svelte`: SegmentedControl mode, input per mode dengan validasi live (debounce 150 ms) dan token salah ditandai inversi, strip thumbnail PDF.js (badge nomor output, pembatas grup, gunting di celah untuk mode Cut after), editor nama (textarea ↔ tabel dua arah, pola untuk baris kosong, Fill/Clear/Copy), opsi simpan (folder diingat per fitur, subfolder `{nama}_split`, konflik rename/overwrite/skip, metadata), Ctrl+Enter, progress + Cancel, daftar hasil + Open folder + Open in Reader, peringatan file >200 MB di Android.
- P1 yang sudah masuk: bookmark (level 1–3), ganjil/genap (via Extract), range terbalik + peringatan, gunting visual, pertahankan/kosongkan metadata.
- P1 **pertahankan bookmark**: `ExtractOptions.keep_bookmarks` membangun ulang outline per output (halaman dipetakan ulang, bookmark di luar output dibuang, anaknya naik ke leluhur terdekat yang tersisa, judul non-ASCII sebagai UTF-16BE). Toggle "Keep bookmarks" hanya muncul jika PDF punya outline.
- P1 **split per ukuran maksimum**: `pdf_core::size_groups` mengestimasi ukuran per grup dari objek yang dijangkau halaman (objek bersama dihitung sekali per file), greedy berurutan; halaman yang sendirian melebihi batas dilaporkan (`oversized`). Hasilnya masuk plan lewat `SplitMode::Groups`. UI mode "Max size" (MB), ukuran nyata tiap file ditampilkan dan dicek setelah tulis. Test: estimasi vs ukuran nyata < 15%, objek bersama, halaman oversize, batas terlalu kecil, terenkripsi, cancel.
- Perbaikan layout: baris grid shell `minmax(0, 1fr)` + `.content` `position: relative` → yang scroll hanya area konten (sebelumnya seluruh dokumen ikut scroll). Strip thumbnail dibatasi `min(560px, 60vh)` dan scroll sendiri untuk PDF panjang.
- E2E kedua `tests/e2e/desktop-split-p1.mjs`: bookmark dipertahankan (divalidasi dengan `examples/inspect`), 300 halaman dengan batas 30 KB → 4 file, terbesar 25.9 KB.
- E2E desktop (`tests/e2e/desktop-split.mjs`, WebView2 via CDP): range salah → pesan + tombol nonaktif; `1-3, 4-end` + nama `intro`/`rest` → `intro.pdf`, `rest.pdf`; Each page → 8 file; tidak ada `.tmp`, file asli tidak berubah, tanpa error JS. Output divalidasi ulang dengan lopdf (ukuran + `/Rotate` sesuai sumber). Tampilan dicek di Light dan Dark.

### Fase 2 — Android spike (2026-12-19) — **berhasil di emulator**

**Yang dibangun**
- `pdf-core/extract.rs`: `extract_pages(doc, pages, opts)` membangun dokumen baru hanya dari objek yang terjangkau dari halaman terpilih (BFS). Referensi ke halaman yang tidak ikut (destinasi link, `/P` widget, node `/Pages`) diputus menjadi `null`, sehingga output tidak membawa seluruh dokumen. Atribut yang diwarisi (`Resources`, `MediaBox`, `CropBox`, `Rotate`) dijadikan eksplisit. Halaman yang diulang mendapat dict sendiri (tanpa `/Annots`). AcroForm ikut; Info opsional.
- `pdf-core/split.rs`: `split_groups(bytes, password, groups, opts, sink, on_output)` dengan callback per output: hanya **satu** output yang ditahan di memori sekaligus. Cancel dicek per halaman.
- `src-tauri`: `files.rs` (`FileRef` = path | content URI; tulis atomic di desktop: tmp di folder yang sama → `sync_all` → rename; kebijakan konflik Rename/Overwrite/Skip; file sumber **tidak pernah** ditimpa, apa pun kebijakannya; Android lewat `tauri-plugin-android-fs` `create_new_file` + `write`), `jobs.rs` (registry `CancelToken`), `commands.rs` (`pick_pdfs`, `describe_paths`, `pick_output_dir`, `default_output_dir`, `read_file` (respons biner), `inspect_file`, `preview_names`, `split_groups` (progress lewat `Channel`), `cancel_job`, `reveal_file`). Semua kerja berat di `spawn_blocking`.
- Capability dipersempit jadi **hanya `core:default`**: picker, dialog, reveal dipanggil dari Rust, jadi webview tidak punya permission plugin apa pun.
- Frontend: `src/lib/ipc/{types,commands,errors}.ts` (wrapper bertipe + pesan error dari `kind`), `src/lib/platform/` (`FileGateway`; implementasi Tauri desktop/android + browser in-memory untuk dev server/Playwright), `SplitSpike.svelte` di halaman Split (pilih → inspect → password jika perlu → folder → split per halaman → progress + cancel → Open folder).
- `tauri android init` (`src-tauri/gen/android` di-commit). `MainActivity` menerapkan inset system bar + cutout sebagai padding native (WebView Android tidak melaporkan `safe-area-inset-bottom` untuk gesture bar); latar window putih/hitam (values/values-night).

**Verifikasi**
- Android (emulator API 35 x86_64, AVD `export-test`, APK debug universal): pilih `spike-mixed.pdf` lewat SAF picker → 8 halaman terbaca dari content URI → pilih folder Documents lewat tree picker (+ izin) → 8 file ditulis. File ditarik dengan `adb pull` dan divalidasi dengan `cargo run -p pdf-core --example inspect`: ukuran dan `/Rotate` setiap halaman sama dengan sumber.
- `cargo check --target aarch64-linux-android` untuk `pdf-core` dan `pdf-manager` lolos; build APK x86_64 lolos.
- Desktop E2E nyata (`tests/e2e/desktop-split.mjs`, Playwright via CDP WebView2): drop file (event `tauri://drag-drop`) → split → 8 file, tidak ada `.tmp` tersisa, file sumber byte-identik, tanpa error JS.
- Test baru: 9 integrasi split (ukuran/rotasi per halaman, atribut diwarisi, urutan & pengulangan, output hanya berisi halamannya sendiri (300 hlm → 3 × <½ ukuran), sumber terenkripsi, form/annotation, halaman di luar batas, cancel, input rusak) + 4 test writer desktop (rename, overwrite/skip, sumber dilindungi, atomic tanpa sisa tmp) + 6 test vitest (dirLabel, errorMessage).

**Batasan memori / ukuran (perkiraan, belum diukur di perangkat nyata)**
- Arsitektur bytes: file sumber dibaca penuh ke memori (1×), lopdf mem-parse seluruh objek (≈1–3× ukuran file tergantung kompresi stream), lalu satu output sekaligus (≤ ukuran output). Puncak kasar ≈ 3–5× ukuran file. Untuk 200 MB itu 0,6–1 GB: terlalu besar untuk banyak ponsel. Peringatan > 200 MB (SPEC 5) wajib, dan sebaiknya ambang ~100 MB di Android → lihat Open Questions.
- `read_file` untuk PDF.js mengirim seluruh file lewat IPC; di Fase 5 Reader harus memakai range/stream (custom protocol) agar tidak menggandakan memori di WebView.

**Perubahan arsitektur yang dibutuhkan:** tidak ada yang besar. API bytes + `FileRef` berjalan sama di kedua platform. Catatan: di Android tidak ada "folder file asli" (URI dokumen tunggal tidak memberi akses ke foldernya), jadi **folder output wajib dipilih user** (`hasDefaultOutputDir = false`); SAF juga memilih nama bebas sendiri saat bentrok (biasanya `nama (1).pdf`), jadi kebijakan Overwrite/Skip tidak berlaku di Android.

### Fase 1 — pdf-core fondasi (2026-12-19)

- `error.rs`: `PdfError` (thiserror + serde `{"kind": ..., ...fields}` camelCase) dengan pesan Inggris yang bisa dibaca; `guard()` membungkus semua pemanggilan lopdf dengan `catch_unwind` → `PdfError::Internal`, jadi PDF rusak tidak pernah membuat app crash.
- `inspect.rs`: `load_document(bytes, password)` (cek header `%PDF-` dalam 1024 byte pertama, file kosong, bukan PDF, rusak, tanpa halaman, butuh password / password salah / enkripsi tak didukung) dan `inspect()` → jumlah halaman, MediaBox/CropBox (CropBox dipotong ke MediaBox), `/Rotate` dinormalisasi 0/90/180/270, ukuran tampil setelah rotasi, atribut yang diwarisi dari node `/Pages` (dengan batas siklus), outline datar (level, judul, halaman), status terenkripsi, versi, title/author, ada form/annotation.
- `ranges.rs`: parser SPEC 1.2 lengkap (`n`, `a-b`, `a-`, `a-end`, `-b`, `end`, `end-N`, `odd`, `even`, `b-a` terbalik + peringatan; pemisah koma/baris baru; en/em dash diterima). Error spesifik dengan token + offset UTF-16: `Empty`, `PageZero`, `OutOfBounds{page,total}`, `EndOffsetTooLarge`, `UnknownToken`, `MissingBound`, `NoMatchingPages`.
- `naming.rs`: `parse_lines` (baris, `nama | range`, TAB, CRLF), `resolve_names` (placeholder `{original} {n} {n:03} {start} {end} {pages} {date} {bookmark}`, pola default `{original}_part{n:02}`, `.pdf` tidak digandakan, sanitasi karakter ilegal/kontrol, nama reserved Windows termasuk `CON.x`, batas 200 karakter termasuk ekstensi, trailing dot/space, duplikat case-insensitive → ` (2)` tanpa mencuri nama yang diketik user, peringatan jumlah tidak cocok/baris tak terpakai/placeholder tak dikenal/nama kosong), `fill_from_pattern`.
- `progress.rs`: trait `ProgressSink` (+ `check()` untuk cancel), `CancelToken` (Arc<AtomicBool>), `NoProgress`, `FnSink`.
- Fixture deterministik: `tests/common/mod.rs` (builder lopdf) + `cargo run -p pdf-core --example gen_fixtures` → `tests/fixtures/generated/` (1 halaman, 300 halaman, campuran ukuran/orientasi/`/Rotate`/CropBox, outline 2 level, form + link annotation + metadata, atribut diwarisi, terenkripsi password kosong, terenkripsi password `secret`, xref rusak, file terpotong). Byte-identik antar-run.
- Test: 28 unit + 13 integrasi inspect (termasuk setiap prefix file dan 200 mutasi byte acak tanpa panic) + 5 proptest parser range (512 kasus masing-masing).
- Temuan: lopdf memulihkan fixture xref rusak (3 halaman terbaca); file terpotong → `Corrupt` ("failed parsing cross reference table").

### Fase 0 — Scaffold & design system (2026-12-19)

- Cargo workspace (`src-tauri`, `crates/pdf-core`), Tauri 2.13 + SvelteKit 3 (adapter-static, SPA fallback `200.html`, `ssr=false`, `prerender=true`), TS strict + `noUncheckedIndexedAccess`, pnpm.
- Vitest, ESLint (flat config, typescript-eslint, eslint-plugin-svelte), Prettier, svelte-check (`--fail-on-warnings`).
- Token monokrom light/dark di `src/app.css`; tema mengikuti sistem, bisa di-toggle (sidebar) atau dipilih di Settings; disimpan di localStorage dan diterapkan sebelum paint oleh `static/theme-init.js`.
- Font self-hosted: Archivo Variable (dengan axis lebar, dipakai untuk judul halaman) + JetBrains Mono.
- Komponen `src/lib/ui`: Button, IconButton, Field, TextField, Textarea, Select, SegmentedControl (roving tabindex), Toggle (role=switch), Dropzone (tumpukan kertas A4), ProgressBar, Toast (+ store), Dialog (native `<dialog>`), EmptyState, Table, PageHeader.
- App shell: sidebar (Split, Merge, Compress, Read, Settings) + bottom nav ≤720px; shortcut Ctrl+1..4 dan Ctrl+,.
- CSP ketat (`default-src self`, tanpa remote, tanpa inline script); capability hanya `core:default`, `dialog:allow-open/save`, `opener:allow-reveal-item-in-dir`. Tidak ada plugin fs/http/shell.
- Verifikasi: `pnpm tauri dev` membuka jendela dan memuat app; Playwright terhadap dev server: redirect `/`→`/split`, toggle tema, persistensi setelah reload, kembali ke System, Ctrl+2 → Merge, tanpa error console; screenshot light/dark × lebar/sempit sudah direview.

## Next

1. Sisa uji Android nyata: memori file besar (Open Question 4).
2. Fase 7 P2 (ditunda): ekspor Flipbook HTML. Rencana: render halaman satu per satu di frontend, kirim tiap gambar ke Rust yang menulis HTML ke file sementara secara streaming (page-flip + gambar base64 inline), lalu rename; dengan progress + batal dan peringatan ukuran/teks tidak bisa dicari. Tidak boleh menahan semua gambar di memori frontend.

---

## Rencana Fase 0–2

### Lingkungan mesin (dicek 2026-12-19)

| Tool | Versi | Catatan |
|---|---|---|
| Node | 24.13.0 | |
| pnpm | 10.33.4 | |
| Rust | 1.100.1 stable (MSVC) | Dipasang via `winget Rustlang.Rustup` saat sesi ini |
| MSVC | VS Community 2026, toolset 14.52 | + Windows SDK 10.0.26100 |
| WebView2 | 159 | |
| Java | OpenJDK 25 | |
| Android SDK | `%LOCALAPPDATA%\Android\Sdk` (platforms 36/37, emulator, system-image 35) | **NDK belum terpasang**, `ANDROID_HOME`/`NDK_HOME` belum di-set |

### Dependency (versi dicek di crates.io / npm pada 2026-12-19)

**Rust**

| Crate | Versi | Lisensi | Dipakai di |
|---|---|---|---|
| tauri | 2.13.1 | Apache-2.0 OR MIT | src-tauri |
| tauri-build | 2.8.1 | Apache-2.0 OR MIT | src-tauri |
| tauri-plugin-dialog | 2.9.0 | Apache-2.0 OR MIT | src-tauri (pilih file / folder) |
| tauri-plugin-store | 2.5.1 | Apache-2.0 OR MIT | src-tauri (Fase 5) |
| tauri-plugin-opener | 2.7.3 | Apache-2.0 OR MIT | src-tauri ("Open folder", G6) |
| tauri-plugin-android-fs | 31.0.1 | MIT OR Apache-2.0 | src-tauri, hanya target android (Fase 2) |
| lopdf | 0.48.0 | MIT | pdf-core |
| thiserror | 2.0.21 | MIT OR Apache-2.0 | pdf-core |
| serde / serde_json | 1.0.230 / 1.0.157 | MIT OR Apache-2.0 | pdf-core (fitur `serde`), src-tauri |
| proptest | 1.12.0 | MIT OR Apache-2.0 | pdf-core (dev) |
| hayro | 0.10.0 | Apache-2.0 OR MIT | pdf-core (dev, test visual merge: render PDF → bitmap) |
| image | 0.25.10 | MIT OR Apache-2.0 | pdf-core (Fase 6) |
| chrono | 0.4.46 | MIT OR Apache-2.0 | pdf-core (placeholder `{date}`) |

**npm**

| Paket | Versi | Lisensi |
|---|---|---|
| @tauri-apps/cli / @tauri-apps/api | 2.13.1 / 2.13.0 | Apache-2.0 OR MIT |
| @tauri-apps/plugin-dialog / -store / -opener | 2.9.0 / 2.5.1 / 2.7.3 | MIT OR Apache-2.0 |
| svelte | 5.61.1 | MIT |
| @sveltejs/kit | 3.5.3 | MIT |
| @sveltejs/adapter-static | 4.0.1 | MIT |
| @sveltejs/vite-plugin-svelte | 7.3.3 | MIT |
| vite | 8.4.4 | MIT |
| typescript | **6.0.3** (bukan 7.1.2, lihat Decisions) | Apache-2.0 |
| svelte-check | 4.8.1 | MIT |
| vitest | 5.1.2 | MIT |
| eslint / @eslint/js / typescript-eslint / eslint-plugin-svelte / globals | 10.17.0 / 10.0.1 / 8.76.0 / 3.24.1 / 17.15.0 | MIT |
| prettier / prettier-plugin-svelte | 3.10.3 / 4.2.0 | MIT |
| @lucide/svelte | 1.94.0 | ISC |
| @fontsource-variable/inter, @fontsource-variable/jetbrains-mono | 5.3.2 / 5.3.1 | OFL-1.1 (font) |
| pdfjs-dist | 6.5.438 | Apache-2.0 (Fase 3+) |
| page-flip | 2.0.7 | MIT (Fase 7) |
| axe-core | 4.14.1 | MPL-2.0 (Fase 8, devDependency: audit aksesibilitas E2E) |

### File yang akan dibuat

- Fase 0: `Cargo.toml` (workspace), `crates/pdf-core/{Cargo.toml,src/lib.rs}`, `src-tauri/{Cargo.toml,build.rs,tauri.conf.json,capabilities/default.json,src/{main,lib}.rs,icons/}`, `package.json`, `svelte.config.js`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `.prettierrc`, `src/app.html`, `src/app.css`, `src/routes/{+layout.ts,+layout.svelte,+page.ts,split,merge,compress,read,settings}`, `src/lib/ui/*.svelte`, `src/lib/theme.svelte.ts`.
- Fase 1: `crates/pdf-core/src/{inspect,ranges,naming,progress,error}.rs`, `crates/pdf-core/tests/{common/mod.rs,fixtures.rs,inspect.rs,...}`.
- Fase 2: `src/lib/platform/{FileGateway.ts,desktop.ts,android.ts,index.ts}`, `src/lib/ipc/*`, command `split_bytes` di src-tauri, `src-tauri/gen/android` (jika NDK tersedia).

### Risiko

1. **Android NDK tidak terpasang.** Spike di emulator kemungkinan tidak bisa dijalankan penuh di sesi ini. Mitigasi: abstraksi FileGateway + `cargo check --target aarch64-linux-android` untuk pdf-core (butuh NDK hanya untuk link; `check` tidak butuh linker).
2. **lopdf & PDF rusak.** lopdf bisa panic di input aneh. Mitigasi: `catch_unwind` di batas API pdf-core, fuzz/proptest di parser.
3. **Normalisasi ukuran (Form XObject).** Bagian paling kompleks; annotation tidak ikut transformasi. Didokumentasikan di Fase 4.
4. **Memori Android.** API bytes-based memuat seluruh PDF ke memori. Batas 200 MB (SPEC 5).
5. **page-flip tidak di-maintain.** Dibungkus adapter `FlipEngine`.

---

## Decisions

| Tanggal | Keputusan | Alasan |
|---|---|---|
| 2026-12-24 | Dialog Print sistem Windows lewat WebView2 `ShowPrintUI`, dependency `webview2-com` 0.39.1 (MIT) + `windows-core` 0.62.2 (MIT/Apache-2.0) hanya untuk Windows, versi sama dengan yang dipakai wry (bukan versi terbaru) | Preview cetak WebView2 tidak bisa diubah app dan menampilkan status printer yang salah; dialog sistem menampilkan status asli. Tipe COM dari Tauri (`PlatformWebview::controller`) hanya cocok dengan versi crate yang sama dengan wry. Alternatif dialog buatan sendiri ditolak user (jauh lebih besar). |
| 2026-12-19 | TypeScript **6.0.3**, bukan 7.1.2 | `typescript-eslint@8.76` mensyaratkan `typescript <6.1`; Kit & svelte-check menerima `^6`. |
| 2026-12-19 | `@lucide/svelte` alih-alih `lucide-svelte` | `lucide-svelte` (1.0.1) adalah paket lama untuk Svelte 4; `@lucide/svelte` adalah paket resmi Svelte 5. Lisensi ISC (setara MIT/BSD-2) — dianggap diizinkan karena CLAUDE.md sudah menyebut lucide. |
| 2026-12-19 | Font Inter & JetBrains Mono via `@fontsource-variable/*` (OFL-1.1) | Self-hosted, di-bundle Vite. OFL adalah lisensi font permisif standar; tidak menular ke kode. |
| 2026-12-19 | SvelteKit 3: konfigurasi di `sveltekit({...})` dalam `vite.config.ts` (tanpa `svelte.config.js`), alias `#lib/*` lewat `package.json#imports` dengan ekstensi eksplisit (`#lib/ui/index.ts`) | Kit 3 menolak `svelte.config.js` dan menandai `$lib` deprecated. |
| 2026-12-19 | Playwright 1.66.1 (Apache-2.0, devDependency Node) untuk uji UI, bukan versi Python dari skill | Python Playwright tidak terpasang; versi Node bisa dikunci di lockfile. |
| 2026-12-19 | Ikon iOS dari `tauri icon` dihapus | iOS bukan target. |
| 2026-12-19 | lopdf dengan `default-features = false, features = ["rayon"]` | Fitur default `chrono-clock` tidak dibutuhkan; rayon mempercepat parsing objek. |
| 2026-12-19 | `chrono` tidak dipakai; `{date}` diisi pemanggil lewat `NamingContext.date` | `pdf-core` tetap deterministik dan bebas jam sistem; frontend/Tauri tahu tanggal lokal user. |
| 2026-12-19 | Pesan error di Rust berbahasa Inggris, tapi semua error/peringatan diserialisasi terstruktur (`kind` + field) | i18n (G8) dikerjakan di frontend dari `kind`, bukan dengan menerjemahkan string. |
| 2026-12-19 | `end-N` selalu berarti "N halaman sebelum terakhir" (greedy), juga di `end-2-end` dan `5-end-1` | Menghindari ambiguitas `end-3` (offset vs range terbalik); sesuai contoh SPEC. |
| 2026-12-19 | Placeholder angka menerima `{n:03}` dan `{n:3}` (keduanya zero-pad); `{date:03}` atau format lain → placeholder tak dikenal, dibiarkan sebagai teks + peringatan | Toleran terhadap salah ketik tanpa diam-diam mengubah makna. |
| 2026-12-19 | Pemisah nama/range = `\|` atau TAB **pertama** di baris | `\|` tidak valid di nama file, jadi tidak ada kehilangan informasi. |
| 2026-12-19 | Fixture untuk test integrasi ada di `tests/common/mod.rs` (dipakai ulang oleh example lewat `#[path]`) | Tanpa feature flag atau self dev-dependency, sehingga `cargo test -p pdf-core` menjalankan semuanya. |
| 2026-12-19 | Output split/merge dari PDF terenkripsi disimpan **tanpa** enkripsi | lopdf mendekripsi saat load; enkripsi ulang butuh password pemilik dan UI tambahan. User diberi tahu di form password. |
| 2026-12-19 | Pemilih file, dialog folder dan "Open folder" dipanggil dari Rust, bukan dari JS | Capability webview cukup `core:default` (permukaan serangan minimal) dan satu jalur kode untuk desktop + Android. |
| 2026-12-19 | Ekstraksi halaman lewat penyalinan objek terjangkau (bukan clone dokumen + `delete_pages`) | Clone 300× untuk split per halaman tidak layak secara waktu/memori; BFS sebanding dengan ukuran output. |
| 2026-12-19 | NDK 30.0.16248370 dipasang via `sdkmanager`; target Rust `aarch64/armv7/i686/x86_64-linux-android` dipasang | Dibutuhkan untuk spike Fase 2. `ANDROID_HOME` dan `NDK_HOME` harus di-set di shell (belum di-set permanen di sistem). |
| 2026-12-19 | Identifier aplikasi tetap `app.pdfmanager.desktop` | Sudah dipakai untuk package Android; mengganti nanti menghapus data app terpasang. Lihat Open Questions. |
| 2026-12-19 | JPEG encoder: pakai encoder bawaan crate `image` (pure Rust, MIT/Apache) dan **tidak** menambah `jpeg-encoder` | `jpeg-encoder` 0.7.1 berlisensi `(MIT OR Apache-2.0) AND IJG`; IJG di luar daftar lisensi yang diizinkan secara eksplisit. Lihat Open Questions. |
| 2026-12-19 | Token `--paper` (selalu putih) untuk latar thumbnail | Halaman PDF tetap putih di tema Dark; komponen tetap tanpa hex. |
| 2026-12-19 | CSP `script-src` menambah `'wasm-unsafe-eval'`; aset PDF.js (cmaps, standard_fonts, iccs, wasm) disalin ke `static/pdfjs` oleh `scripts/copy-pdfjs-assets.mjs` (di-gitignore) | PDF.js 6 memakai WASM untuk JBIG2/JPX/ICC; tanpa CDN. `'unsafe-eval'` tetap dilarang. |
| 2026-12-19 | Folder output terakhir per fitur sementara disimpan di `localStorage` (`pdfm.outdir.<fitur>`) | `tauri-plugin-store` baru ditambahkan di Fase 5 bersama recent files; dipindah saat itu. |
| 2026-12-19 | Mode daftar (`nama \| halaman`) memakai error per baris `LineRange` | User perlu tahu baris mana yang salah, bukan hanya token. |
| 2026-12-19 | ESLint mengabaikan `static/pdfjs/` | File vendor hasil salin, bukan kode kita. |
| 2026-12-19 | Split per ukuran = estimasi di Rust (`size_groups`) lalu `SplitMode::Groups`, bukan mode di `preview_split` | `preview_split` sengaja tidak membaca file (cepat, dipanggil tiap ketikan); estimasi ukuran butuh isi PDF. Ukuran nyata diverifikasi setelah tulis sesuai SPEC ("perkiraan, diverifikasi setelah tulis"). |
| 2026-12-19 | Bookmark yang induknya dibuang dinaikkan ke leluhur terdekat yang tersisa | Lebih berguna daripada membuang seluruh cabang; tidak ada bookmark yang menunjuk halaman di luar file. |
| 2026-12-19 | Mode Uniform membuang anotasi, link, dan field form; UI memberi tahu | Rect anotasi tidak ikut matriks `cm`, dan widget form di dalam Form XObject tidak interaktif. Mentransformasi semua jenis anotasi dengan benar di luar cakupan v1 (SPEC mengizinkan "dibuang", asal didokumentasikan). |
| 2026-12-19 | Auto-rotate memutar konten seperempat putaran **berlawanan** jarum jam | Konvensi buku/cetak: bagian atas tabel landscape menghadap ke kiri. |
| 2026-12-19 | Orientasi (Portrait/Landscape/Mayoritas) hanya berlaku untuk ukuran preset dan custom; "Sama dengan halaman pertama/terbesar" memakai orientasi halaman itu sendiri | Membalik orientasi halaman acuan akan mengejutkan; opsi orientasi disembunyikan untuk dua target itu. |
| 2026-12-19 | Ukuran preset memakai nilai pasti (A4 = 595.28 × 841.89 pt), bukan dibulatkan | Sesuai ISO 216; viewer menampilkan "A4". |
| 2026-12-19 | Merge mengeksekusi rencana yang dikirim balik oleh UI (`MergePlan` bisa di-deserialize), bukan menghitung ulang | "Rencana dulu, eksekusi kemudian": yang dijalankan persis yang dipratinjau; nomor halaman tetap divalidasi saat ekstraksi. |
| 2026-12-19 | Urutan ulang daftar file memakai pointer events, bukan HTML5 drag & drop | Di Windows, HTML5 DnD mati selama `dragDropEnabled` (dibutuhkan untuk drop file dari OS); pointer events juga bekerja untuk sentuh di Android. |
| 2026-12-19 | `hayro` hanya sebagai dev-dependency untuk test visual | Renderer PDF pure Rust dengan lisensi yang diizinkan; tidak masuk ke aplikasi. |
| 2026-12-19 | Lisensi Zlib dan Unicode-3.0 diizinkan selain MIT/Apache-2.0/BSD/MPL-2.0 | Dikonfirmasi user. Dipakai transitif oleh Tauri (`foldhash`, `yoke`, `zerofrom`) dan dev-only `zlib-rs`. |
| 2026-12-19 | Reader streaming lewat command `open_reader`/`read_range` (byte range) + `PDFDataRangeTransport`, bukan custom protocol URI | Satu jalur untuk path desktop dan content URI Android, tanpa membuka scope protokol/asset ke filesystem; handle dibatasi 32, range 16 MB. |
| 2026-12-19 | Preferensi lewat command Rust sendiri (`prefs_get`/`prefs_set`) di atas `tauri-plugin-store`, bukan izin plugin store di webview | Capability webview tetap `core:default`; kunci di-whitelist dan ukuran dibatasi. |
| 2026-12-19 | Link eksternal di PDF tidak dibuka (`externalLinkEnabled = false`) | Aplikasi offline mutlak; tidak ada navigasi ke web dari dokumen. |
| 2026-12-19 | CSS viewer PDF.js dipakai dalam `@scope (.pdfjs-host)` hasil generate, bukan diimpor langsung | CSS asli menata nama global (`.sidebar`, `.dialog`, `:root`) dan merusak UI app. `@scope` butuh Chromium 118+ (WebView2 dan Android System WebView saat ini memenuhi). |
| 2026-12-19 | Mode malam: `pageColors` PDF.js dari token, gambar tidak diinversi; thumbnail tetap kertas putih | Menginversi foto membuatnya tidak terbaca; `pageColors` hanya mengubah teks dan grafik vektor. |
| 2026-12-19 | JPEG lewat crate `image` 0.25 (fitur `jpeg` saja; decode zune-jpeg), bukan `jpeg-encoder` | Menjawab Open Question 1 dengan opsi aman: semua dependensinya MIT/Apache/BSD/Zlib, pure Rust, lolos build Android. |
| 2026-12-19 | Hasil yang tidak lebih kecil → tidak menulis file sama sekali | "Simpan aslinya" ditafsirkan sebagai: aslinya tetap satu-satunya file; salinan identik tidak berguna. Laporan menjelaskannya. |
| 2026-12-19 | PDF terenkripsi dikompres lalu dienkripsi ulang dengan password yang sama | Diam-diam menghapus proteksi tidak aman. Konsekuensi: tanpa object streams untuk file terenkripsi (lopdf). |
| 2026-12-19 | Gambar hanya diganti jika lebih kecil (≥ 10 % kecuali diturunkan/grayscale); DPI dari penempatan terbesar; posisi tak diketahui → tidak diturunkan | Tidak pernah membuat gambar lebih besar atau lebih buram dari tampilan terbesarnya. |
| 2026-12-19 | Separation/DeviceN dilewati seperti CMYK; SMask tidak diubah | Warna spot untuk cetak; SMask boleh beresolusi berbeda dari gambarnya, kecuali `/Matte` (dilewati). |
| 2026-12-19 | Satu folder output untuk seluruh batch (default: folder file pertama) | Sama dengan Merge; Android memang butuh satu folder pilihan user. |
| 2026-12-19 | `analyze` mengembalikan DPI tiap gambar; UI menghitung ulang "to reduce" saat setelan berubah | Menghindari membaca/parse ulang file besar di Rust setiap kali slider/preset berubah. |
| 2026-12-19 | page-flip 2.0.7 (MIT, tanpa dependensi, terakhir rilis 2022) hanya lewat `FlipEngine.ts`, diimpor dari `dist/js/page-flip.module.js` dengan deklarasi tipe lokal | Library tidak dirawat lagi (SPEC); adapter membuatnya bisa diganti tanpa menyentuh Reader. CSS-nya disuntik sebagai `<style>` dengan prefix `stf__` (tidak bocor); CSP sudah `style-src 'unsafe-inline'`. |
| 2026-12-19 | Mode HTML page-flip (elemen `<img>` per halaman), bukan `loadFromImages` | `loadFromImages` memuat semua gambar sekaligus; dengan elemen sendiri gambar bisa dipasang/dilepas per jendela ±4 spread. |
| 2026-12-19 | `/PageMode /UseOutlines` hanya ditulis jika PDF punya bookmark; jika tidak, PageMode lama dipertahankan | SPEC menyebut keduanya; panel bookmark kosong di reader lain hanya mengganggu. |
| 2026-12-19 | "Simpan sebagai tampilan buku" = incremental update, fallback tulis ulang hanya untuk xref rusak | Perubahan sekecil mungkin: byte asli (termasuk tanda tangan digital) tetap utuh, ukuran hanya bertambah < 2 KB. |
| 2026-12-19 | Find di tampilan buku keluar ke layout sebelumnya | Halaman buku adalah gambar; pencarian butuh text layer PDF.js. |
| 2026-12-19 | i18n buatan sendiri (store runes + kamus TS bertipe), tanpa library | Dua bahasa dan ±400 teks tidak butuh pluralisasi ICU; tipe `Messages` membuat kunci yang hilang gagal di `pnpm check`; nol dependensi tambahan. |
| 2026-12-19 | Error dari Rust dikirim sebagai kode terstruktur (`PlanIssue`, `IoCode` + `IoReason`), teks dibuat di frontend | Satu tempat terjemahan; Rust tetap bebas bahasa UI. `message` Inggris tetap dikirim untuk log/debug. |
| 2026-12-19 | Akhiran nama file (`_part`, `_merged`, `_compressed`, `_book`, `_split`) tetap bahasa Inggris di kedua bahasa | Nama file bisa dibagikan lintas perangkat/bahasa; mengganti bahasa tidak boleh mengubah nama output yang sudah dikenal user atau skrip. |
| 2026-12-19 | axe-core 4.14.1 (MPL-2.0) sebagai devDependency untuk audit aksesibilitas | Hanya dipakai skrip E2E, tidak ikut ke bundle app. |
| 2026-12-19 | Identifier `com.derizhy.pdfmanager` | Pilihan user; nama domain terbalik milik pembuat, tanpa kata "desktop". |
| 2026-12-19 | Komponen `Menu` sendiri (WAI-ARIA menu button), tanpa library | Satu menu kecil; nol dependensi; perilaku keyboard diuji axe + E2E. |
| 2026-12-19 | Tab: hanya dokumen aktif yang dimuat; ganti tab memakai cache kecil loader | Sesuai aturan memori frontend; 12 tab tidak berarti 12 dokumen di memori. Tab tidak dipulihkan setelah restart (recent + posisi baca sudah ada). |
| 2026-12-19 | Bookmark pribadi + catatan di prefs (`marks`, maks. 200 file, catatan maks. 4000 karakter), bukan di PDF | File asli tidak pernah diubah; outline PDF tetap terpisah dari tanda pribadi. |
| 2026-12-19 | Presentasi tidak mengubah layout/zoom yang tersimpan; Back Android mengakhiri presentasi lewat entri history shallow | Presentasi sementara; Back adalah cara keluar alami di Android. |
| 2026-12-19 | Compare sebagai overlay di Compress, bukan membuka Reader | Hasil kompres tetap terlihat; dua viewer dengan scroll/zoom sinkron butuh tata letak sendiri. |
| 2026-12-19 | Output Android default ke `Documents/PDF Manager` lewat MediaStore, bukan wajib memilih folder | Picker folder SAF rusak di sebagian firmware (HyperOS); MediaStore tidak butuh izin di Android 10+ dan file pending membuat penulisan tetap atomik. Pilihan user dari dua usulan (vs dialog Simpan per file). |
| 2026-12-19 | Back Android lewat entri history shallow per lapisan (stack), bukan bridge native ke `OnBackPressedDispatcher` | Tauri meneruskan Back sebagai navigasi history WebView; solusi web murni juga berlaku di browser dan tidak butuh kode Kotlin. |
| 2026-12-19 | Tata letak Reader mengikuti lebar Reader (container query), bukan lebar jendela | Di tablet portrait navigasi app tetap tampil, sehingga breakpoint jendela memberi toolbar lebar pada Reader ±560 px. |
| 2026-12-19 | Tap cepat di mode buku ditangani di `FlipEngine`, bukan dengan menambal page-flip | page-flip tidak dirawat; adapter adalah satu-satunya tempat yang boleh tahu perilakunya. |
| 2026-12-19 | Installer per-mesin (Program Files) + asosiasi `.pdf` sebagai Viewer | Permintaan user. Asosiasi hanya mendaftarkan app di "Open with"; Windows 10/11 tetap memakai pilihan default user (UserChoice), jadi app lain yang sudah dipilih tidak direbut. |
| 2026-12-19 | Peluncuran kedua diteruskan ke jendela yang ada (single-instance), file diantre di Rust lalu dikuras frontend | Membuka beberapa PDF dari Explorer jadi tab di satu jendela; antrean (bukan payload event) supaya file yang datang sebelum halaman siap tidak hilang. |
| 2026-12-19 | Semua halaman buku `soft`, termasuk sampul dan halaman terakhir | Animasi "hard" page-flip patah (bayangan penuh mendadak, tidak mengikuti jari); satu gaya balik untuk semua halaman terasa konsisten. |
| 2026-12-19 | Signing dikonfigurasi per mesin (`~/.pdfmanager/`), bukan di repo; Windows self-signed untuk sekarang | Rahasia tidak pernah masuk git; build tanpa konfigurasi tetap jalan (tidak ditandatangani). Sertifikat publik (OV/EV) bisa menggantikan thumbprint tanpa ubah kode. |

## Open Questions

1. ~~`jpeg-encoder` (lisensi IJG tambahan)~~: **diputuskan 2026-12-19**: tidak dipakai; encoder JPEG `image` dipakai (lihat Decisions). Hasil di E2E baik (12,6 MB foto → 50 KB pada 150 DPI q75).

2. SPEC 1.2 bilang "spasi diabaikan". Diimplementasikan sebagai: spasi di sekitar token diabaikan (`1 - 3` = `1-3`), tapi `1 3` adalah **error**, bukan halaman 13. Alasan: menggabungkan angka diam-diam bisa menghasilkan split yang salah.
3. "Range kosong" di SPEC ditafsirkan dua kali: input tanpa item sama sekali (`Empty`) dan item valid yang tidak memilih halaman apa pun, mis. `even` di PDF 1 halaman (`NoMatchingPages`). Keduanya error.

4. Ambang peringatan ukuran file di Android: SPEC menyebut 200 MB; estimasi puncak memori 3–5× ukuran file. Usulan: peringatan di 100 MB, tolak dengan pesan jelas di atas ~400 MB. Perlu keputusan setelah diukur di perangkat nyata.
5. ~~Identifier `app.pdfmanager.desktop`~~: **diputuskan user 2026-12-19**: `com.derizhy.pdfmanager`.

6. ~~Lisensi Zlib / Unicode-3.0~~: **dijawab user 2026-12-19: boleh.** Lihat Decisions.

## Known Issues

- Mode buku: semua halaman memakai proporsi halaman 1; halaman dengan ukuran berbeda ditampilkan utuh (`object-fit: contain`) di atas kertas berproporsi halaman 1. Teks di tampilan buku tidak bisa dipilih/dicari (gambar).
- "Open with" untuk Windows, Linux (argumen) dan Android (intent VIEW). macOS mengirim file lewat `RunEvent::Opened` juga, tetapi belum ditangani (belum ada build macOS).
- Android: izin baca file dari "Open with" biasanya hanya berlaku selama app berjalan. Membuka file itu lagi dari daftar Recent setelah app ditutup bisa gagal dengan pesan "tidak bisa dibaca"; buka lagi lewat app asal atau picker.
- Installer per-mesin butuh izin admin; user tanpa hak admin tidak bisa memasang versi NSIS (dulu per-user).
- page-flip memasang listener `resize` sendiri di `window` dan tidak dirawat lagi; bug di dalamnya harus diperbaiki dengan mengganti engine di `FlipEngine.ts`.

- Compress: inline image (`BI … ID … EI`) dan gambar di dalam pola/tampilan anotasi tidak diturunkan resolusinya (hanya lossless). Gambar 16-bit dan 1-bit dibiarkan.
- Compress: PDF terenkripsi tidak mendapat object streams (keterbatasan lopdf saat menulis file terenkripsi), jadi penghematan lossless-nya lebih kecil.

- Build Windows ditandatangani dengan sertifikat **self-signed**: SmartScreen tetap memperingatkan di PC lain sampai memakai sertifikat code signing publik. `target/release/pdf-manager.exe` (lepas) tidak tertanda tangan karena Tauri mem-patch exe setelah signing; exe di dalam installer tertanda tangan. macOS belum ditandatangani. WiX/NSIS diunduh Tauri CLI saat build installer pertama (hanya alat build, bukan app).
- Identifier baru memindahkan lokasi data app: prefs/recent dari `app.pdfmanager.desktop` tidak dimigrasi (belum ada rilis publik).
- **Android (Xiaomi Pad 8, HyperOS / Android 16): picker folder sistem menolak semua folder** ("Can't use this folder", root tampil "No items", bahkan folder baru). Penyebab di firmware: `ExternalStorageProvider.isRestrictedPath` melempar `NoSuchFileException: /storage/emulated`, jadi semua folder dianggap terlarang; restart provider tidak membantu. Membuka file (Recent/Search di picker) tetap jalan. Diatasi dengan folder output default `Documents/PDF Manager` (MediaStore, tanpa picker); memilih folder lain tetap tidak mungkin di perangkat ini.
- Android: layar penuh/presentasi hanya menyembunyikan navigasi app, bukan status bar sistem. Nama tombol toggle (`aria-pressed`) dan tombol menu tidak terlihat di dump uiautomator (Chromium melaporkannya lewat field lain); perlu dicek dengan TalkBack.
- Android: ikon status bar mengikuti tema **sistem**, bukan pilihan tema di app (jika app dipaksa Light di sistem Dark, ikon status bar terang di latar putih). Perlu bridge kecil ke `WindowInsetsControllerCompat` (ditunda ke uji perangkat Android nyata).
- Android: padding atas sedikit dobel (inset native + `--space-5`). Kosmetik.

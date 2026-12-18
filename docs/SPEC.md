# SPEC — PDF Manager

Status: v1 draft. Prioritas: **P0** = wajib di v1, **P1** = v1 jika waktu cukup, **P2** = v2.

---

## 0. Global

| # | Fitur | Prio |
|---|---|---|
| G1 | Drag & drop file ke jendela / dropzone, atau pilih lewat dialog | P0 |
| G2 | Preview rencana sebelum eksekusi (daftar output, halaman, nama file) | P0 |
| G3 | Progress bar + tombol Cancel untuk setiap operasi | P0 |
| G4 | Folder output: default = folder file asli, bisa diganti; diingat per fitur | P0 |
| G5 | Konflik nama file di folder output: Rename otomatis `(2)` / Overwrite / Skip (default Rename) | P0 |
| G6 | Setelah selesai: "Open folder" dan "Open in Reader" | P0 |
| G7 | Tema Light/Dark monokrom, ikut sistem | P0 |
| G8 | i18n: English + Bahasa Indonesia | P1 |
| G9 | Batch queue: beberapa job berurutan, bisa lihat riwayat sesi | P1 |
| G10 | Thumbnail halaman (dirender PDF.js, di-cache) dipakai di Split/Merge | P0 |
| G11 | PDF terenkripsi: deteksi, minta password jika didukung, pesan jelas jika tidak | P0 |

---

## 1. PDF Splitter

### 1.1 Mode split

| Mode | Contoh input | Hasil | Prio |
|---|---|---|---|
| **Custom ranges** | `1-3, 5, 8-end` | 3 file: [1-3], [5], [8..n] | P0 |
| **Extract ke satu file** | `1-3, 5, 8-end` + toggle "Gabungkan jadi satu file" | 1 file berisi halaman tsb | P0 |
| **Setiap N halaman** | N = 4, total 10 | [1-4], [5-8], [9-10] | P0 |
| **Bagi jadi N bagian sama rata** | N = 3, total 10 | [1-4], [5-7], [8-10] (sisa dibagi ke bagian awal) | P0 |
| **Potong setelah halaman** | `3, 7` | [1-3], [4-7], [8..n] | P0 |
| **Per halaman** | — | n file, masing-masing 1 halaman | P0 |
| **Ganjil / genap** | `odd` / `even` | 1 file (untuk cetak duplex manual) | P1 |
| **Berdasarkan bookmark** | level outline 1 / 2 | 1 file per bab; nama default = judul bookmark | P1 |
| **Berdasarkan ukuran maksimum** | maks 10 MB | file berurutan masing-masing ≤ 10 MB (perkiraan, diverifikasi setelah tulis) | P1 |
| **Visual (gunting)** | klik celah antar thumbnail untuk menaruh titik potong | sama seperti "potong setelah" | P1 |
| **Halaman kosong sebagai pemisah** | scan batch dengan lembar kosong di antara dokumen | deteksi halaman kosong (render + threshold), halaman kosong dibuang | P2 |

### 1.2 Sintaks range (`ranges.rs`)

- Item dipisah koma atau baris baru. Spasi diabaikan.
- `n` — satu halaman. `a-b` — rentang inklusif. `a-` atau `a-end` — sampai akhir. `-b` — dari 1 sampai b.
- `end` = halaman terakhir. `end-2` = dua halaman sebelum terakhir.
- `odd`, `even` — semua halaman ganjil / genap.
- `b-a` dengan b > a → halaman dibalik urutannya (P1, tampilkan peringatan kecil).
- Error yang harus ditangkap dengan pesan spesifik: halaman 0, di luar batas (`halaman 52 > total 50`), token tidak dikenal, range kosong.
- Validasi live di UI saat mengetik (debounce 150ms), menunjuk token yang salah.

### 1.3 Textarea nama file output (`naming.rs`)

Satu textarea besar untuk memberi nama banyak output sekaligus.

**Format per baris:**

```
Nama File                 → nama untuk output ke-n (berurutan)
Nama File | 4-9           → nama + range sekaligus (mode "Daftar": textarea mendefinisikan split-nya)
```

- Satu baris = satu output. Baris kosong diabaikan. Whitespace di-trim.
- Akhiran `.pdf` ditambahkan otomatis; jika user sudah mengetik `.pdf`, tidak digandakan.
- Bisa paste langsung dari kolom Excel/Sheets (newline). Kolom kedua yang dipisah TAB diperlakukan sama seperti `|`.
- **Placeholder:** `{original}` nama file asli, `{n}` nomor urut, `{n:03}` nomor dengan padding, `{start}`, `{end}`, `{pages}` jumlah halaman, `{date}` (YYYY-MM-DD), `{bookmark}` judul bookmark (mode bookmark).
- **Pola default** untuk output yang tidak punya baris: `{original}_part{n:02}` (bisa diubah di setting).
- **Jumlah tidak cocok:**
  - Baris < output → sisanya memakai pola default, tampilkan peringatan "3 output memakai nama default".
  - Baris > output → tampilkan peringatan "2 baris tidak terpakai" dan tandai barisnya.
- **Sanitasi:** karakter `\ / : * ? " < > |` dan kontrol diganti `_`; nama reserved Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1`…`LPT9`) diberi akhiran `_`; panjang dibatasi 200 karakter; trailing dot/space dibuang.
- **Duplikat** dalam satu batch → akhiran ` (2)`, ` (3)`, dengan peringatan.
- **Preview tabel live** di sebelah textarea: `# | Halaman | Jumlah | Nama file akhir | Status`. Nama di tabel bisa diedit langsung dan sinkron balik ke textarea.
- Tombol bantu: "Isi dari pola" (generate baris dari template), "Bersihkan", "Salin daftar".

### 1.4 Opsi output split

- Pertahankan bookmark yang relevan dengan range (P1).
- Pertahankan metadata (title/author) atau kosongkan (P1).
- Hasil ke subfolder `{original}_split/` (toggle, default on).

---

## 2. PDF Merger

| # | Fitur | Prio |
|---|---|---|
| M1 | Daftar file dengan thumbnail halaman pertama, jumlah halaman, ukuran file | P0 |
| M2 | Urutkan ulang dengan drag & drop + tombol naik/turun (keyboard) | P0 |
| M3 | Sort cepat: nama A–Z / Z–A, tanggal ubah, natural sort (`file2` sebelum `file10`) | P0 |
| M4 | Range halaman per file (sintaks sama dengan Splitter) | P0 |
| M5 | **Mode ukuran halaman** (lihat 2.1) | P0 |
| M6 | Bookmark: pertahankan bookmark asli + tambahkan bookmark per file sumber (judul = nama file) | P1 |
| M7 | Sisipkan halaman kosong setelah file berhalaman ganjil (untuk cetak duplex) | P1 |
| M8 | Rotasi per file (90/180/270) sebelum merge | P1 |
| M9 | Interleave dua file (scan halaman depan + belakang terbalik) | P2 |

### 2.1 Mode ukuran halaman

**A. Pertahankan ukuran asli** — halaman disalin apa adanya.

**B. Seragamkan ukuran** — semua halaman dipetakan ke satu ukuran target:

- Target: A4, Letter, Legal, A3, A5, **Sama dengan halaman pertama**, **Halaman terbesar**, Custom (mm/inch).
- Penyesuaian: **Fit** (skala proporsional, sisa area putih, konten utuh — default) atau **Fill** (skala proporsional menutup halaman, sisi berlebih terpotong). Tidak ada stretch.
- **Auto-rotate:** jika orientasi konten berbeda dengan orientasi target (landscape ke portrait atau sebaliknya), konten diputar 90° agar mengisi halaman maksimal. Toggle, default on. Opsi orientasi target: Portrait / Landscape / Ikuti mayoritas.
- Margin opsional (mm).
- Hormati `/Rotate`, `/CropBox` vs `/MediaBox` halaman sumber sebelum menghitung skala.
- Implementasi: halaman sumber dijadikan Form XObject lalu digambar di halaman baru dengan matriks `cm` (scale + rotate + translate). Annotation/link yang tidak bisa ditransformasi dengan benar → dokumentasikan perilakunya (dibuang atau ditransformasi) dan beri tahu user di UI.

Preview: grid thumbnail hasil (halaman target dengan kotak konten) sebelum merge.

---

## 3. PDF Reader

| # | Fitur | Prio |
|---|---|---|
| R1 | Buka PDF, scroll kontinu dengan virtualisasi (render hanya halaman dekat viewport) | P0 |
| R2 | Zoom: fit width, fit page, %, Ctrl+scroll / pinch | P0 |
| R3 | Sidebar: thumbnail + outline (daftar isi) | P0 |
| R4 | Pencarian teks dengan highlight dan navigasi hasil | P0 |
| R5 | Seleksi & copy teks (text layer PDF.js) | P0 |
| R6 | Mode tampilan: kontinu, satu halaman, dua halaman (spread), spread dengan cover | P0 |
| R7 | Recent files + lanjut di posisi terakhir | P0 |
| R8 | Mode malam (invert dengan penanganan gambar), fullscreen / presentasi | P1 |
| R9 | Bookmark pribadi + catatan per halaman (disimpan lokal, bukan di PDF) | P1 |
| R10 | Shortcut keyboard (←/→, PgUp/PgDn, Home/End, Ctrl+F, Ctrl+G go to page) | P0 |
| R11 | Tab untuk beberapa dokumen | P1 |
| R12 | **Mode Buku** (lihat 3.1) | P1 |
| R13 | Aksi cepat dari Reader: "Split dari sini", "Kirim ke Merge", "Compress" | P1 |
| R14 | Anotasi (highlight, ink) yang ditulis ke PDF | P2 |

### 3.1 Mode Buku (page flip)

**Fakta penting:** tidak ada format PDF yang memaksa animasi balik halaman di semua viewer. Animasi selalu urusan aplikasi pembaca. Yang bisa disimpan di dalam PDF hanyalah `/PageLayout /TwoPageRight` (tampilan dua halaman seperti buku terbuka, statis).

Implementasi:

1. **Mode Buku di dalam app (P1):** halaman dirender PDF.js ke gambar (sesuai devicePixelRatio), lalu ditampilkan dengan `page-flip`. Drag sudut halaman / klik / swipe / tombol panah. Halaman sampul tampil tunggal. Portrait di layar sempit (satu halaman), landscape dua halaman. Render lazy: hanya ±4 spread di sekitar posisi saat ini; jangan render seluruh buku sekaligus. Bungkus `page-flip` di `lib/features/reader/book/FlipEngine.ts` agar bisa diganti.
2. **Opsi "Simpan sebagai tampilan buku" (P1):** tulis `/PageLayout /TwoPageRight` + `/PageMode /UseOutlines` ke salinan PDF. Viewer lain akan membukanya sebagai spread.
3. **Ekspor Flipbook HTML (P2):** satu file `.html` self-contained (gambar halaman + page-flip di-inline) yang bisa dibuka offline di browser mana pun dengan animasi balik halaman. Konsekuensi yang harus ditampilkan ke user: ukuran file besar, teks tidak bisa dicari/di-copy (kecuali text layer ikut diekspor).

---

## 4. Compress PDF

**Ekspektasi yang jujur (tampilkan di UI):** kompresi lossless biasanya hanya menghemat sedikit. Penghematan besar datang dari menurunkan resolusi/kualitas gambar (lossy). PDF berisi teks/vektor saja tidak akan mengecil banyak.

| Preset | Yang dilakukan | Prio |
|---|---|---|
| **Lossless** | Object streams, xref stream, hapus object tidak terpakai, deduplikasi stream identik, rekompresi Flate level maksimum | P0 |
| **Seimbang** | Lossless + gambar > 150 DPI diturunkan ke 150 DPI, JPEG quality 75 | P0 |
| **Kuat** | Lossless + gambar ke 100 DPI, JPEG quality 60 | P0 |
| **Custom** | Atur DPI target, quality, threshold DPI, konversi grayscale | P1 |

Opsi tambahan: hapus metadata/XMP, hapus thumbnail tertanam, hapus file attachment, hapus JavaScript (P1).

Aturan:

- **Never-grow:** jika hasil lebih besar dari aslinya, simpan aslinya dan beri tahu user ("File sudah optimal").
- Lewati gambar CMYK, JBIG2, dan gambar dengan SMask yang tidak bisa ditangani dengan aman; laporkan jumlahnya.
- Batch: banyak file sekaligus, tabel hasil `Nama | Sebelum | Sesudah | Hemat % | Catatan`.
- Setelah selesai: tombol "Bandingkan" membuka Reader side-by-side asli vs hasil (P1).

---

## 5. Android (fase akhir, tapi diuji dari awal)

- Fase spike awal: `tauri android init`, buka PDF lewat file picker SAF, jalankan split dengan `pdf-core`, simpan hasil lewat save dialog. Tujuannya membuktikan arsitektur bytes-based bekerja sebelum fitur dibangun di atasnya.
- UI responsif: bottom navigation, target sentuh ≥ 44px, tidak bergantung hover.
- Batasi ukuran file yang diproses sekaligus di Android (memori); tampilkan peringatan untuk file > 200 MB.
- Mode Buku memakai swipe.

---

## 6. Non-fungsional

- Split/merge PDF 300 halaman (~50 MB) di laptop menengah: < 5 detik.
- Startup app: < 2 detik.
- Tidak ada request jaringan (diverifikasi: CSP + tidak ada plugin http).
- Tidak ada crash pada PDF rusak; semua error dikembalikan sebagai `Result` dengan pesan yang bisa dibaca.
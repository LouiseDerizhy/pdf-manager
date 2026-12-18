# PROGRESS — PDF Manager

## Current Phase

**Fase 2 — Android spike** (sedang dikerjakan)

## Done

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

1. Fase 2: Android spike (FileGateway, `cargo check` target Android, command split bytes).
2. Fase 3: Splitter.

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
| 2026-12-19 | JPEG encoder: pakai encoder bawaan crate `image` (pure Rust, MIT/Apache) dan **tidak** menambah `jpeg-encoder` | `jpeg-encoder` 0.7.1 berlisensi `(MIT OR Apache-2.0) AND IJG`; IJG di luar daftar lisensi yang diizinkan secara eksplisit. Lihat Open Questions. |

## Open Questions

1. `jpeg-encoder` (disebut di CLAUDE.md) berlisensi IJG tambahan. Keputusan aman: tidak dipakai, ganti encoder `image`. Jika kualitas/ukuran JPEG `image` buruk, perlu persetujuan untuk IJG.

2. SPEC 1.2 bilang "spasi diabaikan". Diimplementasikan sebagai: spasi di sekitar token diabaikan (`1 - 3` = `1-3`), tapi `1 3` adalah **error**, bukan halaman 13. Alasan: menggabungkan angka diam-diam bisa menghasilkan split yang salah.
3. "Range kosong" di SPEC ditafsirkan dua kali: input tanpa item sama sekali (`Empty`) dan item valid yang tidak memilih halaman apa pun, mis. `even` di PDF 1 halaman (`NoMatchingPages`). Keduanya error.

## Known Issues

- (belum ada)

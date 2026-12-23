# CLAUDE.md — PDF Manager

Aplikasi desktop **offline** untuk Split, Merge, Compress, dan Read PDF. Target utama: Windows/macOS/Linux. Target berikutnya: Android (arsitektur HARUS siap dari hari pertama).

Spesifikasi fitur lengkap ada di `docs/SPEC.md`. Progres dan keputusan ada di `PROGRESS.md`. Baca keduanya di awal setiap sesi.

---

## Stack (jangan diganti tanpa mencatat alasannya di PROGRESS.md → "Decisions")

| Layer | Pilihan | Catatan |
|---|---|---|
| Shell | **Tauri 2** | Desktop + Android dari satu codebase |
| Frontend | **Svelte 5 (runes) + SvelteKit + adapter-static**, TypeScript strict | `ssr = false`, `prerender = true` di root layout |
| PDF engine | **Rust crate `pdf-core`** berbasis `lopdf` | Split, merge, normalisasi ukuran, compress |
| Gambar (compress) | `image` + `jpeg-encoder` (pure Rust) | Tanpa dependency C supaya mudah dikompilasi ke Android |
| Rendering/Reader | **pdfjs-dist** (PDF.js) | Worker di-bundle lokal |
| Mode buku | **page-flip** (StPageFlip, MIT) | Dibungkus adapter; library ini sudah tidak aktif di-maintain |
| File Android | `tauri-plugin-android-fs` | Storage Access Framework / content URI |
| Penyimpanan setting | `tauri-plugin-store` | Recent files, posisi baca, preferensi |
| Ikon | `lucide-svelte` | Di-bundle, bukan CDN |

**Lisensi terlarang:** AGPL/GPL (Ghostscript, MuPDF, presse, dsb.). Semua dependency harus MIT/Apache-2.0/BSD/MPL-2.0. Cek lisensi sebelum menambah dependency.

---

## Struktur repo

```
pdf-manager/
├── Cargo.toml                 # workspace: ["src-tauri", "crates/pdf-core"]
├── crates/pdf-core/           # PURE Rust. TIDAK BOLEH depend ke tauri.
│   ├── src/
│   │   ├── lib.rs
│   │   ├── ranges.rs          # parser "1-3, 5, 8-end, odd"
│   │   ├── naming.rs          # parser textarea nama file + template {n} dsb.
│   │   ├── split.rs
│   │   ├── merge.rs           # termasuk normalisasi ukuran + auto-rotate
│   │   ├── compress.rs
│   │   ├── inspect.rs         # page count, ukuran halaman, outline, encrypted?
│   │   ├── progress.rs        # trait ProgressSink + CancelToken
│   │   └── error.rs           # thiserror, pesan yang bisa ditampilkan ke user
│   └── tests/                 # integration test + fixtures/
├── src-tauri/                 # lapisan tipis: command, permission, event progress
│   └── capabilities/          # permission seminimal mungkin
├── src/                       # SvelteKit
│   ├── lib/
│   │   ├── features/{splitter,merger,compress,reader}/
│   │   ├── ui/                # komponen design system (Button, Field, Dropzone, ...)
│   │   ├── platform/          # abstraksi file: desktop.ts / android.ts → interface FileGateway
│   │   ├── ipc/               # wrapper typed untuk invoke() + Channel progress
│   │   └── i18n/              # en, id
│   └── routes/
├── docs/SPEC.md
└── PROGRESS.md
```

## Aturan arsitektur (wajib)

1. **Semua logika PDF ada di `pdf-core`.** `src-tauri` hanya meneruskan argumen, melaporkan progress, dan mengurus file I/O platform. Frontend tidak memanipulasi struktur PDF (kecuali render via PDF.js).
2. **`pdf-core` bekerja dengan bytes / `Read + Seek`, bukan path.** Android memberi content URI, bukan path. API utama: `fn split(input: &[u8], plan: &SplitPlan, sink: &dyn ProgressSink) -> Result<Vec<OutputDoc>>`. Wrapper berbasis path boleh ada khusus desktop.
3. **File asli tidak pernah dimodifikasi.** Output selalu file baru. Tulis ke file sementara lalu rename (atomic write).
4. **Operasi panjang = async + progress + bisa dibatalkan.** Gunakan `tauri::ipc::Channel` untuk progress, `CancelToken` dicek per halaman.
5. **Plan dulu, eksekusi kemudian.** Setiap operasi punya fungsi `preview_*` yang mengembalikan rencana (daftar output, range halaman, nama file, estimasi) tanpa menulis file. UI menampilkan preview ini sebelum user menekan tombol eksekusi.
6. **Offline mutlak.** Tidak ada request jaringan, tidak ada telemetry, tidak ada font/ikon dari CDN. CSP ketat di `tauri.conf.json`.
7. **Error harus jelas untuk manusia.** PDF terenkripsi, rusak, range di luar batas, nama file bentrok → pesan spesifik, bukan "Something went wrong".

## Design system

- Monokrom: hitam, putih, dan skala abu-abu saja. Tidak ada warna aksen. State (aktif, hover, error) dibedakan dengan inversi warna, ketebalan border, dan tipografi. Error boleh memakai ikon + teks tebal, bukan merah.
- Dua tema: Light (bg putih) dan Dark (bg hitam). Ikuti tema sistem secara default.
- Token di `src/app.css` sebagai CSS custom properties (`--bg`, `--fg`, `--muted`, `--border`, `--surface`, `--radius`, `--space-*`). Komponen hanya memakai token, tidak ada hex di komponen.
- Font self-hosted (mis. Inter + JetBrains Mono untuk angka halaman). Grid 8px. Border 1px. Radius 6–8px. Animasi 150–200ms, hormati `prefers-reduced-motion`.
- Layout: sidebar navigasi kiri (Split, Merge, Compress, Read) di desktop; bottom nav di layar sempit (persiapan Android).
- Semua fitur bisa dipakai dengan keyboard. Drag & drop file di mana pun yang masuk akal.
- Sebelum membuat atau mengubah UI, gunakan skill `frontend-design` jika terpasang.

## Perintah

```bash
pnpm install
pnpm tauri dev                 # jalankan app desktop
pnpm check                     # svelte-check + tsc
pnpm test                      # vitest (unit frontend: naming preview, ipc mapping)
pnpm lint
cargo test -p pdf-core         # WAJIB hijau sebelum commit
cargo clippy --workspace -- -D warnings
cargo fmt --all
pnpm tauri android dev         # setelah fase Android spike
```

## Definition of Done (setiap fitur/fase)

- `cargo test -p pdf-core`, `cargo clippy`, `pnpm check`, `pnpm test` semuanya hijau.
- Ada test untuk kasus normal DAN kasus jelek: PDF terenkripsi, PDF rusak (xref patah), PDF 1 halaman, PDF ratusan halaman, halaman campuran portrait/landscape, halaman dengan `/Rotate`, PDF yang punya form/annotation/outline.
- Output divalidasi: dibuka ulang dengan `lopdf`, jumlah halaman benar, ukuran halaman benar.
- UI diuji manual di `pnpm tauri dev` atau dengan Playwright (skill `webapp-testing`) terhadap dev server Vite.
- `PROGRESS.md` diperbarui: apa yang selesai, apa yang tertunda, keputusan dan alasannya.
- Commit kecil dengan pesan konvensional (`feat(split): ...`, `fix(merge): ...`, `test(core): ...`).

## Build release

1. Naikkan versi di `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `crates/pdf-core/Cargo.toml` (lalu `cargo update -w`), di branch `chore/release-X.Y.Z`. `versionCode` Android dihitung Tauri dari versi.
2. Build: `pnpm tauri build` (MSI + NSIS, ditandatangani) dan `pnpm tauri android build --apk --target aarch64` (ditandatangani, cek dengan `apksigner verify`).
3. **Pindahkan hasil build ke `/dist-release`** (di-gitignore) dengan nama:
   - `PDF-Manager_X.Y.Z_x64.msi` ← `target/release/bundle/msi/PDF Manager_X.Y.Z_x64_en-US.msi`
   - `PDF-Manager_X.Y.Z_x64-setup.exe` ← `target/release/bundle/nsis/PDF Manager_X.Y.Z_x64-setup.exe`
   - `PDF-Manager_X.Y.Z_android-arm64.apk` ← `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`
   - `SHA256SUMS-X.Y.Z.txt`: `sha256sum -b` ketiga file di atas (cek dengan `sha256sum -c`).
4. **Hapus release sebelumnya dari `/dist-release`**: hanya file versi yang baru dibuat yang tersisa.
5. Catat versi di `PROGRESS.md`, commit `chore(release): X.Y.Z`. Tag `vX.Y.Z` dan push hanya jika user meminta.

## Fixtures

- `crates/pdf-core/tests/fixtures/generated/` dibuat oleh helper test (lopdf) — deterministik, boleh di-commit.
- `crates/pdf-core/tests/fixtures/real/` berisi PDF asli dari user (scan, ebook, invoice). **Di-gitignore.** Test yang memakainya ditandai `#[ignore]` dan dijalankan dengan `cargo test -- --ignored`.

## Hal yang jangan dilakukan

- Jangan menambah fitur di luar `docs/SPEC.md` tanpa mencatatnya sebagai usulan di PROGRESS.md.
- Jangan memakai versi library dari ingatan. Cek versi terbaru di crates.io / npm sebelum menambah dependency.
- Jangan memuat seluruh PDF besar ke memori frontend. Reader memakai PDF.js dengan range/stream; operasi berat di Rust.
- Jangan menulis CSS dengan warna di luar token monokrom.
- Jangan melemahkan capability Tauri (mis. `fs:allow-*` dengan scope `**`) hanya agar sesuatu berjalan. Scope sesempit mungkin.
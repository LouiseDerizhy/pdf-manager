# Kickoff Prompt — PDF Manager (untuk Claude Code)

> Cara pakai: taruh `CLAUDE.md` di root folder project dan `SPEC.md` di `docs/`. Pasang skill (bagian paling bawah file ini). Lalu buka Claude Code di folder itu dan paste **Prompt Utama** di bawah.

---

## Prompt Utama

```
Kamu akan membangun "PDF Manager": aplikasi desktop offline (Tauri 2 + Svelte 5 + Rust) untuk Split, Merge, Compress, dan Read PDF, dengan arsitektur yang siap di-port ke Android.

Baca dulu CLAUDE.md dan docs/SPEC.md sampai selesai. Keduanya adalah sumber kebenaran. Jika ada yang ambigu atau bertentangan, catat di PROGRESS.md bagian "Open Questions", ambil keputusan paling aman, dan lanjutkan.

Cara kerja:
- Kerjakan per fase di bawah, berurutan. Jangan lompat fase.
- Di awal, buat PROGRESS.md dengan bagian: Current Phase, Done, Next, Decisions (dengan alasan), Open Questions, Known Issues.
- Sebelum menambah dependency, cek versi terbaru dan lisensinya (hanya MIT/Apache-2.0/BSD/MPL-2.0). Jangan memakai versi dari ingatan.
- Di akhir setiap fase: jalankan `cargo fmt --all`, `cargo clippy --workspace -- -D warnings`, `cargo test -p pdf-core`, `pnpm check`, `pnpm test`. Perbaiki sampai hijau. Lalu update PROGRESS.md dan commit (conventional commits). Baru lanjut ke fase berikutnya.
- Jika sebuah fase gagal 3 kali dengan pendekatan berbeda, berhenti, tulis analisisnya di PROGRESS.md → Known Issues, dan lanjut ke fase berikutnya yang tidak bergantung padanya.
- Jangan pernah melemahkan test, menghapus assertion, atau menambah #[ignore] hanya supaya hijau.

FASE 0 — Scaffold & design system
1. Init git. Buat Cargo workspace (src-tauri + crates/pdf-core). Scaffold Tauri 2 + SvelteKit (adapter-static, ssr=false) + TypeScript strict + pnpm.
2. Pasang Vitest, ESLint, Prettier, svelte-check.
3. Buat design token monokrom (light/dark) di src/app.css, font self-hosted, dan komponen dasar di src/lib/ui: Button, IconButton, TextField, Textarea, Select, SegmentedControl, Toggle, Dropzone, ProgressBar, Toast, Dialog, EmptyState, Table. Pakai skill frontend-design untuk arah visual: modern, minimalis, sleek, hitam-putih, tanpa warna aksen.
4. App shell: sidebar (Split, Merge, Compress, Read, Settings) + bottom nav di layar sempit. Halaman kosong per fitur dengan dropzone.
5. Kunci CSP dan capabilities Tauri seminimal mungkin.
Selesai jika: `pnpm tauri dev` membuka app, navigasi jalan, tema mengikuti sistem dan bisa di-toggle.

FASE 1 — pdf-core fondasi
1. `inspect.rs`: page count, ukuran tiap halaman (MediaBox/CropBox/Rotate), outline, status encrypted.
2. `ranges.rs`: parser sintaks range sesuai SPEC 1.2, dengan error spesifik (posisi token + alasan). Property test (proptest) untuk parser.
3. `naming.rs`: parser textarea nama file sesuai SPEC 1.3 (baris, `nama | range`, TAB, placeholder, sanitasi, nama reserved Windows, duplikat, mismatch jumlah). Hasilnya struct yang juga berisi daftar peringatan.
4. `progress.rs`: trait ProgressSink + CancelToken.
5. Helper test untuk generate fixture PDF deterministik (berbagai ukuran, orientasi, /Rotate, outline, 1 halaman, 300 halaman, terenkripsi, rusak).
Selesai jika: semua unit test hijau dan coverage kasus buruk di SPEC ada test-nya.

FASE 2 — Android spike (de-risk, JANGAN dilewati)
1. `tauri android init`. Pasang tauri-plugin-android-fs.
2. Buat abstraksi src/lib/platform/FileGateway (desktop vs android): pickFiles, readBytes, saveBytes, pickOutputDir.
3. Bukti konsep: di emulator, pilih PDF lewat picker → panggil split "per halaman" via pdf-core (bytes) → simpan hasil lewat save dialog.
4. Catat di PROGRESS.md apa yang berhasil, batasan memori/ukuran file, dan perubahan arsitektur yang dibutuhkan.
Jika Android SDK/emulator tidak tersedia di mesin ini: implementasikan abstraksinya, pastikan `cargo check --target aarch64-linux-android` (atau target yang tersedia) untuk pdf-core lolos, tulis langkah verifikasi manual di PROGRESS.md, lalu lanjut.

FASE 3 — Splitter (lengkap sesuai SPEC 1)
Core: semua mode P0, fungsi `preview_split` dan `split`. UI: pilih mode (SegmentedControl), input sesuai mode dengan validasi live, textarea nama file + tabel preview live yang bisa diedit dua arah, opsi output, progress + cancel, hasil + "Open folder". Thumbnail strip memakai PDF.js. Lalu mode P1 jika fase ini sudah stabil.

FASE 4 — Merger (lengkap sesuai SPEC 2)
Core: merge keep-original; lalu normalisasi ukuran (Form XObject + matriks), Fit/Fill, auto-rotate, margin, hormati /Rotate dan CropBox. Test visual: render hasil ke PNG di test dan bandingkan dimensi/orientasi. UI: daftar file drag-reorder + keyboard, sort cepat, range per file, panel mode ukuran, preview grid hasil.

FASE 5 — Reader (SPEC 3, tanpa Mode Buku)
PDF.js dengan worker lokal, virtualisasi halaman, zoom, sidebar thumbnail/outline, search, text layer, mode tampilan, recent files + posisi terakhir (tauri-plugin-store), shortcut keyboard. Jangan memuat PDF besar sebagai satu ArrayBuffer jika bisa di-stream lewat protokol asset/custom protocol dengan range request.

FASE 6 — Compress (SPEC 4)
Lossless dulu, ukur hasilnya pada fixture nyata. Lalu downsampling gambar + rekompresi JPEG. Never-grow rule. Laporan per file. Tampilkan ekspektasi jujur di UI.

FASE 7 — Mode Buku (SPEC 3.1)
Adapter FlipEngine di atas page-flip, render lazy ±4 spread, portrait/landscape, swipe/klik/keyboard. Opsi "Simpan sebagai tampilan buku" (/PageLayout /TwoPageRight). Ekspor Flipbook HTML hanya jika semua fase lain sudah hijau.

FASE 8 — Polish
i18n en/id, empty state, pesan error yang manusiawi, aksesibilitas (focus ring, aria, kontras), uji manual end-to-end di desktop, build release `pnpm tauri build`, tulis README (cara build desktop & Android).

Mulai dari FASE 0. Sebelum menulis kode, tulis rencana singkat Fase 0–2 di PROGRESS.md (file yang akan dibuat, dependency + versi + lisensi, risiko).
```

---

## Prompt lanjutan (untuk sesi berikutnya)

```
Baca CLAUDE.md, docs/SPEC.md, dan PROGRESS.md. Lanjutkan dari "Next" di PROGRESS.md. Ikuti aturan per fase yang sama: checks hijau → update PROGRESS.md → commit → lanjut.
```

## Prompt review (jalankan setelah tiap 2 fase, sebaiknya di sesi baru)

```
Kamu reviewer, bukan penulis kode ini. Baca CLAUDE.md dan docs/SPEC.md, lalu audit implementasi fase yang sudah selesai menurut PROGRESS.md:
1. Fitur SPEC mana yang diklaim selesai tapi belum benar-benar ada atau belum ada test-nya?
2. Pelanggaran aturan arsitektur (logika PDF di frontend, pdf-core depend ke tauri, path-based API, file asli dimodifikasi, request jaringan, capability terlalu lebar).
3. Kasus PDF jelek yang belum ditangani.
Tulis temuan di PROGRESS.md → "Review <tanggal>", urutkan dari yang paling berbahaya. Jangan memperbaiki apa pun dulu.
```

---

## Skill & tooling yang dipasang sebelum mulai

Jalankan di dalam Claude Code (di folder project):

```
# 1. Svelte resmi: MCP + skill svelte-code-writer & svelte-core-bestpractices
/plugin marketplace add sveltejs/ai-tools
/plugin install svelte

# 2. Skill resmi Anthropic: frontend-design, webapp-testing, skill-creator, pdf
/plugin marketplace add anthropics/skills
/plugin install example-skills@anthropic-agent-skills
/plugin install document-skills@anthropic-agent-skills
```

Skill Tauri (komunitas, bukan resmi). Baca SKILL.md-nya dulu sebelum memasang, dan pasang hanya yang dibutuhkan:

```bash
npx skills add dchuk/claude-code-tauri-skills --skill setting-up-tauri-projects
npx skills add dchuk/claude-code-tauri-skills --skill integrating-tauri-js-frontends
npx skills add dchuk/claude-code-tauri-skills --skill configuring-tauri-permissions
npx skills add dchuk/claude-code-tauri-skills --skill distributing-tauri-for-android
```

Catatan pemakaian:
- `pdf` (Anthropic) berbasis Python. **Jangan** dipakai di dalam aplikasi. Pakai hanya untuk membuat/memverifikasi fixture di luar app (mis. memeriksa hasil split dengan pypdf).
- `webapp-testing` menjalankan Playwright terhadap dev server Vite (`pnpm dev`), bukan terhadap jendela Tauri. Fungsi yang memanggil `invoke()` perlu di-mock di mode test.
- Setelah Fase 3 stabil, pakai `skill-creator` untuk membuat skill project sendiri, misalnya `pdf-core-testing` (cara generate fixture + checklist kasus jelek), supaya sesi berikutnya konsisten.
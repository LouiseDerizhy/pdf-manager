# PDF Manager

An offline desktop app to **split**, **merge**, **compress** and **read** PDF files. It runs on Windows, macOS and Linux, and the same codebase builds for Android.

- Nothing leaves your machine: there are no network requests and no telemetry, and fonts and icons are bundled.
- Your originals are never modified. Every result is a new file, written to a temporary file first and then renamed.
- Every operation shows a preview of the plan (outputs, page ranges, file names) before anything is written.
- The Reader opens several PDFs in tabs, keeps personal bookmarks and notes (on your device, never in the PDF), and has book, presentation and full-screen views. Compress results can be compared side by side with the original.
- The interface is available in English and Bahasa Indonesia, and follows the system language and theme (light/dark) by default. Change either one in Settings.

Stack: Tauri 2, Svelte 5 + SvelteKit (static), and a pure-Rust PDF engine (`crates/pdf-core`, built on `lopdf`). Rendering uses PDF.js. The full feature spec is in [docs/SPEC.md](docs/SPEC.md); progress and decisions are in [PROGRESS.md](PROGRESS.md).

## Features

- **Split**: by ranges (`1-3, 5, 8-end`), every N pages, equal parts, cut after pages, one file per page, by bookmarks, or from a list. Odd/even pages, reversed ranges, and optional bookmark and metadata keeping.
- **Merge**: drag in files, sort and reorder, pick page ranges and rotation per file. Keep each page size or normalize everything to one size. Builds a bookmark per file and keeps the originals' bookmarks.
- **Compress**: Lossless, Balanced and Strong presets plus custom image DPI and quality, with a side-by-side comparison against the original.
- **Read**: tabs, outline, search, bookmarks with notes, night pages, book view, presentation and full screen. Reading position is remembered per file.

## Download

Installers and the Android APK are attached to each [release](https://github.com/LouiseDerizhy/pdf-manager/releases). Both Windows installers install into `C:\Program Files\PDF Manager` (administrator permission is needed) and add PDF Manager to the "Open with" menu for PDF files. Your current default PDF app stays the default. On Android, PDF Manager appears when you open a PDF from another app (Files, downloads, mail). The builds are signed with a self-signed certificate, so Windows SmartScreen and Android may show a warning the first time. See [Signing](#signing-windows) if you want to verify or build your own.

## Repository layout

```
crates/pdf-core/   PDF logic (split, merge, compress, inspect, book layout); bytes in, bytes out, no Tauri
src-tauri/         thin Tauri layer: commands, file I/O per platform, progress events
src/               SvelteKit frontend (features/, ui/, platform/, ipc/, i18n/)
tests/e2e/         Playwright scripts that drive the real desktop app
```

## Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Node.js | 24 | |
| pnpm | 10.33 | `corepack enable` picks the version from `package.json` |
| Rust | stable, 1.85 or newer | `rustup` |
| Platform toolchain | | see [Tauri prerequisites](https://tauri.app/start/prerequisites/) |

The platform toolchain is:

- **Windows:** Visual Studio Build Tools with "Desktop development with C++", and WebView2 (preinstalled on Windows 10/11).
- **macOS:** Xcode Command Line Tools.
- **Linux:** `webkit2gtk-4.1`, `libayatana-appindicator3` (or `libappindicator3`), `librsvg2`, `build-essential`, `curl`, `wget`, `file`, `libssl-dev`, `libxdo-dev`.

## Desktop

```bash
pnpm install          # also copies the PDF.js worker and assets into static/
pnpm tauri dev        # run the app with hot reload
pnpm tauri build      # release build + installers
```

The release build writes:

| Platform | Output (under `target/release/`) |
|---|---|
| Windows | `pdf-manager.exe`, `bundle/msi/*.msi`, `bundle/nsis/*-setup.exe` |
| macOS | `bundle/macos/PDF Manager.app`, `bundle/dmg/*.dmg` |
| Linux | `bundle/deb/*.deb`, `bundle/rpm/*.rpm`, `bundle/appimage/*.AppImage` |

The installers register PDF Manager for `.pdf` files ("Open with"). The app opens a PDF given on the command line in the Reader; if the app is already running, the file opens as a new tab in that window.

On the first Windows build, the Tauri CLI downloads WiX and NSIS to make the installers. This needs network access once; the app itself never does. To build only the executable, run `pnpm tauri build --no-bundle`.

### Signing (Windows)

`pnpm tauri build` signs the executable and both installers through [scripts/sign-windows.mjs](scripts/sign-windows.mjs) when this machine has a code-signing certificate configured. Without one, the files are left unsigned and the build still succeeds.

To configure a certificate, create `~/.pdfmanager/windows-signing.json` (or set the environment variable `PDFM_SIGN_THUMBPRINT`):

```json
{ "thumbprint": "<SHA-1 thumbprint of a code-signing certificate in your user store>" }
```

Add `"timestampUrl": "http://timestamp.digicert.com"` (or your certificate authority's server) to keep signatures valid after the certificate expires. This contacts the timestamp server during the build only.

A self-signed certificate is enough to check that files were not altered. It does not stop SmartScreen warnings on other PCs; for that, buy a code-signing certificate from a certificate authority and put its thumbprint in the same file. To make one for testing (PowerShell, no admin needed):

```powershell
New-SelfSignedCertificate -Type CodeSigningCert -Subject "CN=Your Name" -CertStoreLocation Cert:\CurrentUser\My -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -NotAfter (Get-Date).AddYears(3)
```

macOS builds are not signed or notarized yet; Gatekeeper warns on first launch.

## Android

The Android project is already generated and committed in `src-tauri/gen/android`.

1. Install Android Studio, or only the command-line tools. Then, in the SDK Manager, install:
   - an SDK platform (API 36),
   - Platform-Tools and Build-Tools,
   - the **NDK (Side by side)**.
2. Install a JDK, 17 or newer. The one bundled with Android Studio works.
3. Set the environment variables (Windows paths shown; adjust for your system):

   ```bash
   export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"
   export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
   export NDK_HOME="$ANDROID_HOME/ndk/<version>"
   ```

4. Add the Rust targets:

   ```bash
   rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
   ```

5. Run or build:

   ```bash
   pnpm tauri android dev                                  # on a connected device or running emulator
   pnpm tauri android build --apk --debug --target x86_64  # debug APK for the emulator
   pnpm tauri android build --apk --target aarch64         # release APK for phones (sign it before installing)
   pnpm tauri android build --aab                          # Play Store bundle
   ```

   APKs land in `src-tauri/gen/android/app/build/outputs/apk/`.

### Signing (Android)

Release builds are signed when a `keystore.properties` file exists in `src-tauri/gen/android/` (gitignored) or in `~/.pdfmanager/`:

```properties
storeFile=C:/Users/you/.pdfmanager/pdf-manager-release.jks
keyAlias=pdfmanager
password=<store and key password>
```

Without one, release APKs are unsigned and will not install. To create a key:

```bash
keytool -genkeypair -keystore pdf-manager-release.jks -storetype PKCS12 -alias pdfmanager -keyalg RSA -keysize 4096 -validity 10000
```

Back up the `.jks` file and its password somewhere safe. Every update of the app must be signed with the same key; if it is lost, an installed app can never be updated.

On Android, files are opened through the system picker (Storage Access Framework). Android does not reveal the folder of an opened file, so results are saved to `Documents/PDF Manager` by default, with no folder picker needed. You can still choose another folder; the app remembers it.

## Checks

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test -p pdf-core              # engine tests; required before every commit
cargo test -p pdf-manager           # Tauri layer (error mapping)
pnpm check                          # svelte-check + TypeScript
pnpm test                           # Vitest unit tests
pnpm lint                           # Prettier + ESLint
```

Two kinds of tests are off by default:

- Tests against real-world PDFs in `crates/pdf-core/tests/fixtures/real/` (gitignored) are marked `#[ignore]`. Run them with `cargo test -p pdf-core -- --ignored`.
- The desktop end-to-end scripts in `tests/e2e/` drive the running app over the WebView2 DevTools protocol, so they run on Windows only. Each script's header lists the fixtures it needs. To run one:

  ```bash
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pnpm tauri dev
  node tests/e2e/desktop-a11y.mjs <fixture dir>   # axe-core WCAG 2.1 AA audit, light/dark, en/id
  ```

  `desktop-open-with.mjs` is different: it starts a built app itself, with a PDF as argument (`node tests/e2e/desktop-open-with.mjs target/release/pdf-manager.exe <fixture dir>`).

  `browser-reader-fit.mjs` needs no Tauri and runs on any system: it opens PDFs in a browser against the dev server (`pnpm dev`, then `node tests/e2e/browser-reader-fit.mjs`) and checks that pages fit the screen.

## Credits

© 2026 Louise Derizhy

## License

MIT, see [LICENSE](LICENSE). Every dependency is MIT, Apache-2.0, BSD, MPL-2.0, Zlib or Unicode-3.0. GPL and AGPL dependencies (Ghostscript, MuPDF and the like) are not used.

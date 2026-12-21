# Desktop delivery and local backend packaging

- Ticket: [#62](https://github.com/maniac23/rifftrace/issues/62) (wayfinder research for #67)
- Date: 2026-12-21
- Scope: delivery options only. No production code was written. Project bundle format is #63; Basic Pitch/Viterbi demotion is #68; audio engine placement is #60/#64.

## Bottom line

Use a **two-stage, shell-last** delivery path:

1. **Now (first practice slice): local browser app served by the existing FastAPI process.** Generate the Nuxt static bundle (`nuxt generate` → `.output/public`), serve it **same-origin** from FastAPI (plus API routes) on `127.0.0.1`, and launch it with a small dev/launcher command that starts Uvicorn and opens the default browser. This keeps `./scripts/check`, `./scripts/check-e2e`, `uv run`, `RIFFTRACE_DATA_DIR`, and the full Python/FFmpeg stack working, while forcing the frontend/backend boundary to be runtime-configurable instead of tied to a dev server.
2. **Target (packaged desktop): Tauri 2 shell over the same static SPA, with a Python sidecar only while Python still owns required functionality.** Bundle the backend with **PyInstaller `--onedir`** per OS/arch, ship an **LGPL-compatible FFmpeg** build (or remove the FFmpeg dependency), and exclude Basic Pitch by default. Defer signing, notarization, and auto-update until distribution beyond developer machines is actually planned.
3. **Fallback / trigger:** choose **Electron** over Tauri if WebKit differences (especially alphaTab rendering and print/popup PDF export), Chromium-only Web Audio/File System APIs, or WebKitGTK on Linux become blocking; choose **pure client-side SPA + optional local analysis service** if #60/#64/#68 conclude that no required feature needs Python/FFmpeg. Do not commit to Electron's bundled-Chromium footprint before that gate.

Two product decisions should be made in #67 rather than assumed from this research: **which OSes ship first** (macOS-only is a reasonable first distribution target) and **whether users can choose an arbitrary project folder** in addition to the app-managed library.

## Repo facts that constrain the choice

| Fact | Evidence |
| --- | --- |
| Nuxt 4.7.1 SPA (`ssr: false`); built static `frontend/.output/public` is 4.3 MB; Node 24 is build/dev only | `frontend/nuxt.config.ts`, `frontend/package.json`, `frontend/.nvmrc` |
| Frontend API base is a build/runtime config value **hardcoded to `http://127.0.0.1:8000`** | `frontend/nuxt.config.ts` (`runtimeConfig.public.apiBase`) |
| FastAPI backend on Python 3.11 via uv; audio stack is librosa/scipy/numpy/mido; Basic Pitch currently wired in | `backend/pyproject.toml`, `backend/app/main.py`, `backend/app/services/transcription.py` |
| Backend spawns FFmpeg as a system dependency | `backend/app/services/audio.py`, `backend/app/services/transcription_runtime.py` |
| Dev machine FFmpeg is a **GPL v3** Homebrew build (`--enable-gpl --enable-version3 --enable-libx264 --enable-libx265 ...`) | `ffmpeg -version` / `ffmpeg -L` in this repo environment |
| Single-user local JSON store: `${RIFFTRACE_DATA_DIR}/projects/<id>/` with atomic writes; default is `backend/data` next to the Python package; no auth/DB | `backend/app/storage/projects.py`, `backend/app/main.py`, ADR-0005 |
| CORS currently allows **any** `http://localhost:<port>` / `http://127.0.0.1:<port>` origin, `allow_credentials=False` | `backend/app/main.py` |
| E2E runs `pnpm dev` on 3123 against FastAPI on 8123 via `NUXT_PUBLIC_API_BASE`; `scripts/check` runs backend + frontend checks, `scripts/check-e2e` runs Playwright (Chromium default) | `frontend/playwright.config.ts`, `scripts/check`, `scripts/check-e2e` |
| alphaTab PDF/print path uses a popup (`window.open`) + `instance.print()` | `frontend/app/components/TablatureViewport.vue` |
| Backend `.venv` is ~485 MB with the current ML/analysis stack | repo observation |

Two consequences worth calling out early:

- **`_DEFAULT_DATA_DIR` is not usable in a packaged sidecar.** `Path(__file__).resolve().parent.parent / "data"` resolves inside the installed/read-only bundle (`_MEIPASS`/`.app` resources). A packaged shell must pass a writable data directory via `RIFFTRACE_DATA_DIR` (or a new argument), defaulting to the OS app-data directory.
- **The dev FFmpeg binary must not be redistributed.** Its GPL configuration triggers GPL obligations on the binary and conflicts with an LGPL-only distribution strategy unless the whole app is GPL-compatible. Packaging needs a separate LGPL build (`--disable-gpl` etc.) or keeping FFmpeg as a user-installed system dependency.

## Option comparison

| Dimension | A. Local browser app + FastAPI serves SPA | B. Tauri 2 shell + SPA + Python sidecar | C. Electron shell + SPA + Python sidecar | D. Pure client-side SPA (+ optional local analysis service / WASM) |
| --- | --- | --- | --- | --- |
| What ships | Python app + static Nuxt files; user opens browser | Native `.app`/installer + system webview + sidecar binary (+ FFmpeg) | Native app + bundled Chromium/Node + sidecar binary (+ FFmpeg) | Static files/PWA (or shell without sidecar); optional helper service |
| Time to first usable slice | **Lowest** — reuse FastAPI, tests, uv, FFmpeg, data store | High — Rust toolchain, bundling, sidecar lifecycle, signing | High — main/preload/IPC hardening, bundling, signing | Medium — rewrite/replace Python-dependent features in TS/WASM |
| Desktop feel / launch | Browser tab; launcher/terminal needed unless OS shortcut wraps it | Native window, dialogs, single-instance, app menu | Native window, dialogs, single-instance, app menu | Browser/PWA; installable but still browser-origin UX |
| Rendering/Web Audio parity | User's browser (Chrome/Firefox/Safari vary) | **Risk:** WKWebView (macOS), WebKitGTK (Linux), WebView2 (Windows); alphaTab + popup print need spikes | **Best parity:** same Chromium engine as Playwright tests; `webContents.print`/`printToPDF` documented | User's browser; no native print integration except browser |
| Backend/DSP capability | Full Python stack (librosa/scipy/numpy, FFmpeg, mido) | Full stack if sidecar shipped; smaller if Basic Pitch excluded | Full stack if sidecar shipped | Loses librosa/scipy/numpy/FFmpeg decoding/Basic Pitch unless replaced in TS/WASM or optional service; browser audio codec support varies (e.g. ALAC Safari-only; AAC in Firefox depends on OS) |
| Packaging / runtime | Requires user to have Python/uv/FFmpeg unless later frozen | Tauri sidecar (`externalBin`, target-triple filenames) supports PyInstaller-frozen Python API server; PyInstaller output is per-OS/arch/Python and cannot be cross-built | Electron main spawns Python via `child_process` (binaries inside ASAR must be unpacked); same per-OS PyInstaller requirement | No Python runtime; only static assets (and optional WASM/helper) |
| Size | Small app; relies on system Python/FFmpeg | Smallest shell (system webview; Tauri advertises <600 KB minimal) but Python sidecar + FFmpeg dominate (likely hundreds of MB, especially with Basic Pitch/Librosa; not measured) | Largest: Chromium+Node runtime plus Python sidecar/FFmpeg | Smallest runtime; large audio files stay local |
| Signing / notarization | None (local server); Gatekeeper not involved for repo checkout | macOS signing/notarization required for distribution; nested sidecar must be signed/hardened; Windows cert/SmartScreen; Linux no signing required | Same platform signing; macOS APIs (Keychain, Squirrel.Mac auto-update) require a valid signature; Electron docs recommend sign+notarize | None for web; same shell rules if wrapped |
| Auto-update | None; user pulls repo/restarts app | Tauri updater plugin: mandatory signatures, static JSON or update server; Linux updater artifact is AppImage, Windows MSI/NSIS, macOS `.app.tar.gz` | Built-in Squirrel autoUpdater covers macOS/Windows (update.electronjs.org also macOS/Windows only); Linux needs distro/package mechanism | Web deploy or user refresh; shell update same as B/C |
| Security surface | Localhost port reachable by any local page; current CORS regex trusts every localhost origin; no auth; needs strict Origin/token and bind `127.0.0.1` | Same local API concerns plus shell capabilities/ACL (`shell:allow-spawn` etc.) and sidecar env/args; custom protocol instead of `file://` preferred | Same local API concerns; Electron security checklist: contextIsolation, sandbox, CSP, custom protocol, navigation/window limits, fuses, IPC sender checks | No local API if pure; browser origin protects local files; File System Access API is limited/secure-context only |
| File system / project bundles | Backend owns `${RIFFTRACE_DATA_DIR}/projects`; browser doesn't need direct FS access; upload/download via API | Shell/backend share app-data path; Tauri dialog/fs plugins are capability-scoped; backend still writes bundle | Electron `app.getPath('userData')` convention (warned not for large files directly); backend still writes bundle | Needs File System Access API (limited availability) or OPFS/IndexedDB + explicit import/export; arbitrary folder sync is unreliable across browsers |
| Dev/check workflow | Almost unchanged; add production smoke route | Web dev unchanged; new Rust/sidecar build + per-OS CI matrix and e2e launch check | Web dev unchanged; new Electron/Forge build + per-OS CI matrix | Frontend checks unchanged; Python backend tests shrink/change; need client-side/WASM tests |
| Fit for "local, desktop-first" | Good for phase 1, weak for end-user desktop product | Best long-term if Python remains required | Best if rendering/print/Chromium parity dominates | Best if Python is no longer required for the core practice loop |

## Detailed findings

### 1. Local browser app + local FastAPI service

**How it works:** `nuxt generate` (with `ssr: false`) produces static HTML/JS/CSS in `.output/public` (4.3 MB today). FastAPI can serve those files as the root app and the existing `/api` routes on one origin; the browser needs no Node server. Nuxt's deployment docs explicitly describe this static output for `ssr: false` and Node-free hosting.

**Strengths**

- Reuses every backend capability (tempo/onset, librosa, FFmpeg, mido, project store) with zero rewrite and keeps current backend tests meaningful.
- No signing, notarization, installer, or updater work; fastest path to validating the new practice/verification slice with real guitar audio.
- Keeps dev/e2e workflow intact: `frontend` dev server + `backend` on separate ports for tests; production mode serves the generated static assets from FastAPI on one origin (so CORS can be tightened rather than widened).

**Required work / risks**

- **Launch orchestration:** a launcher must choose a free port (or fixed 8000 with conflict handling), start Uvicorn bound to `127.0.0.1`, wait for health, and open the browser; single-instance behavior is manual (reuse running instance or user launches twice), and shutdown is manual. A packaged shell later owns these concerns natively (Tauri single-instance plugin; Electron `requestSingleInstanceLock`).
- **Security:** current `allow_origin_regex` trusts any local webpage origin. Serving SPA and API same-origin removes the need for cross-origin access; add a per-launch token (header/cookie) or strict Origin check and bind only to loopback. This is also necessary before a package ships, not just for packaging.
- **Runtime API base:** `apiBase` must become runtime-resolved (e.g. same-origin default in production, injected config/port in shell) instead of compile-time `http://127.0.0.1:8000`.
- **File pickers and data:** browser file input is fine for importing GP/MIDI/audio; backend writes project directories and serves audio/waveform endpoints. No direct filesystem access is needed for the current model.
- **Offline:** works offline once assets/backend are local; no update mechanism unless the user updates the checkout/app.
- **User expectation:** users still need Python 3.11 + uv + FFmpeg installed (unless the launcher itself is later frozen), and the experience is a browser tab, not a desktop app. Good for developer/early validation, not the final consumer distribution.

### 2. Packaged native shell

#### Tauri 2 + Python sidecar

- Tauri explicitly documents the pattern: external binaries ("sidecars") in `bundle.externalBin`, naming each with `-$TARGET_TRIPLE` (e.g. `my-sidecar-aarch64-apple-darwin`), spawning via `app.shell().sidecar(...)` or JS `Command.sidecar(...)`, with `shell:allow-spawn`/`shell:allow-execute` capability allowlists. The docs name "Python CLI applications or API servers bundled using pyinstaller" as a common use case.
- **Webview split:** macOS uses WKWebView, Linux uses WebKitGTK, Windows uses WebView2/Chromium. Tauri's own docs note WebKitGTK versions vary widely by distro. This is both the size advantage (Tauri advertises minimal apps <600 KB because no browser engine is bundled) and the main cross-platform rendering/audio risk.
- **Print/PDF spike needed:** alphaTab's print/PDF flow opens a popup and calls print. In Tauri, `window.print()` is documented to work on all platforms, but `Webview::print()` is macOS-only on wry, and macOS requires the `core:webview:allow-print` permission; popup/print behavior under WKWebView and WebKitGTK (and whether `window.open` works for alphaTab's print view) must be validated before committing. If broken, open the print document in the system browser or keep native export paths separate.
- **Linux prerequisites:** `webkit2gtk-4.1` and related packages are build/runtime dependencies; Linux packaging/update is AppImage-centric via Tauri updater, with deb/rpm/Snap/Flatpak as separate distribution channels. Windows needs WebView2 (installer can bootstrap it).
- **Sidecar lifecycle:** the shell must spawn the sidecar with a writable data dir and a loopback port/token, wait for readiness before navigating, kill the child on exit/update (Windows installer auto-exits the app during update; use the before-exit hook for cleanup), and handle crashes/restart. `CommandChild::kill()` is exposed, but termination behavior on window close/quit needs an explicit implementation and test.
- **Native capabilities:** single-instance plugin, dialog plugin (pick file/folder), filesystem plugin with scoped permissions/path variables (`$APPDATA`, `$APPLOCALDATA`, etc.) cover the desktop integration; keep filesystem access least-privilege (the backend can own project writes, avoiding broad fs capabilities).

#### Electron + Python sidecar

- **Renderer parity:** bundles Chromium, so alphaTab/wavesurfer/Web Audio/print match Playwright's Chromium target; `webContents.print()` and `webContents.printToPDF()` are first-class. This removes the WebKit/WebKitGTK class of bugs and is Electron's strongest argument for RiffTrace.
- **Larger footprint and more security obligations:** Electron carries Chromium+Node in every app. Electron's security guide requires contextIsolation, sandboxing, CSP, limiting navigation/new windows, avoiding `file://` in favor of custom protocols, fuses, and validating IPC senders. Main process can spawn the Python sidecar via `child_process`; binaries/native modules inside ASAR are read-only and must be unpacked (`app.asar.unpacked`), and only `execFile` can execute binaries inside ASAR. (A Node utility process is for Node workers, not Python.)
- **Updates:** built-in autoUpdater is Squirrel-based for macOS/Windows; `update.electronjs.org` is free but requires macOS/Windows, a public GitHub repo, GitHub Releases, and a signed macOS build. Linux needs a separate package-manager/update mechanism.
- **Data paths:** `app.getPath('userData')` is the conventional writable app data location (`appData` on Windows `%APPDATA%`), but Electron docs warn against putting large files directly there (some environments cloud-backup it) and recommend a subdirectory rather than root `userData` (Chromium uses sibling directories). RiffTrace should keep project data in a dedicated library folder rather than scattering files in Chromium's userData root.

#### Python bundling (common to B and C)

- **PyInstaller is the standard frozen-Python choice** here; uv is a dev/build tool, not an end-user app packager. uv's docs cover lockfile-verified environments (`uv run`, `uv sync`) and portable managed Python builds for development (`uv python install`), but the packaged app should ship a frozen interpreter.
- **PyInstaller facts:** output is OS/Python-version/architecture specific and must be built on each target OS; default is `--onedir` (faster startup, simpler incremental updates), `--onefile` extracts to a temp dir on every start and is slower; `sys.frozen`/`sys._MEIPASS` affect resource paths; hidden imports and data files (librosa data, model files) need spec/hooks; the bootloader license is GPLv2-with-exception plus some Apache files, and generated bundles can be shipped under any license compatible with dependencies (no attribution requirement).
- **macOS specifics:** PyInstaller ad-hoc signs binaries by default; real signing uses `--codesign-identity` plus hardened runtime (`--options=runtime`), entitlements via `--osx-entitlements-file`. Tauri/Electron need the nested sidecar signed with the app identity anyway; plan an inside-out signing step and test on a clean machine. `universal2` depends on all wheels supporting it; architecture-specific builds (arm64/x86_64) are safer if any wheel is single-arch.
- **FFmpeg/licensing:** FFmpeg is LGPLv2.1+ by default, but GPL parts (or `--enable-nonfree`) change the binary's license; LGPL distribution requires dynamic linking, exact corresponding source/config line, attribution, and no anti-reverse-engineering terms. The local Homebrew FFmpeg 9.1 is GPLv3 (`--enable-gpl`, `x264`, `x265`, etc.), so **do not copy it into the app bundle**. Options: build an LGPL-only FFmpeg per OS (drop GPL codecs/encoders), use a separate non-FFmpeg decoder library where possible, or require system FFmpeg as an explicit prerequisite in the early local-browser stage. This is a licensing/product decision for #67, not just a build detail.
- **Size drivers:** the current `.venv` is ~485 MB, dominated by numpy/scipy/librosa and the transcription stack (CoreML/Basic Pitch on macOS). Excluding Basic Pitch (#68) and shipping `--onedir` without test/dev deps should materially cut the sidecar, but size is still dominated by scientific wheels and any bundled FFmpeg. `--onefile` buys a single file at the cost of startup extraction and temp-dir failure modes; `--onedir` inside a `.app`/installer is the better default.
- **Basic Pitch demotion matters for packaging:** CoreML/TensorFlow-backed model packaging is the hardest cross-platform wheel problem. If #68 removes it from the default practice path, the sidecar becomes a conventional FastAPI + numpy/scipy/librosa process; even faster if tempo/onset verification moves client-side or to a smaller runtime per #60/#64.

#### Signing, notarization, auto-update (defer until distribution)

- **macOS:** direct-download apps outside the App Store require code signing (Developer ID) and notarization; Apple Developer Program is annual-fee. Tauri signs/notarizes via `APPLE_SIGNING_IDENTITY` + App Store Connect API key or Apple ID app-specific password; Electron uses `@electron/osx-sign`/`@electron/notarize` or electron-builder tooling. Ad-hoc signing avoids nothing for Gatekeeper.
- **Windows:** unsigned apps trigger SmartScreen; options are Azure Artifact Signing (cheapest per Electron docs; availability limited by country) or traditional certificates; cross-compiling signed Windows installers from macOS/Linux needs custom sign commands.
- **Linux:** signing not required; AppImage can be GPG-signed and verified manually; deb/rpm/Snap/Flatpak have their own channels.
- **Updates:** both Tauri and Electron require signed update artifacts/keys and a hosting endpoint (static JSON is enough); Tauri plugin updates must be signed and cannot disable signature checks. Budget for key management and CI secrets. None of this is needed to validate the practice slice locally; it is needed the moment builds are handed to non-developers.
- **Audio permissions:** playback/analysis needs no microphone permission. If live input is added later, macOS hardened runtime/Info.plist and Windows privacy permissions must be revisited; out of scope for this pivot slice.

### 3. Pure client-side SPA (+ optional local analysis service / WASM)

- **Good fit:** playback, loops, speed/pitch controls, Web Audio EQ/compression, alphaTab rendering/playback already target browser APIs; static delivery removes Python runtime, FFmpeg licensing, signing, and updater work for the core practice experience. A PWA can work offline and store projects in IndexedDB/OPFS with explicit import/export bundles.
- **What breaks or needs replacement:**
  - **librosa/scipy/numpy DSP** (tempo/onset/beat/verification helpers) is Python-only; porting selected algorithms to TypeScript/WASM is possible but nontrivial and needs accuracy validation against the current backend. NumPy/SciPy in WASM is not a drop-in path.
  - **Basic Pitch** is not practical client-side and is already being demoted (#68); do not make it a delivery blocker.
  - **FFmpeg decoding/normalization:** browser audio decoding varies by engine and codec (MDN documents ALAC Safari-only and AAC in Firefox relying on OS support; container/codec matrix differs). Supporting arbitrary user formats without a local service requires either restricting accepted input, client-side transcoding/WASM (large, slower, and still a licensing question), or keeping a local Python/FFmpeg helper for import.
  - **MusicXML/MIDI/GP export-import:** alphaTab already handles much of GP/MusicXML in the browser; mido-based backend paths would need JS equivalents or an optional service.
  - **Project files:** browsers cannot transparently read/write `${RIFFTRACE_DATA_DIR}/projects`; File System Access API pickers are limited-availability and secure-context-only (MDN), and origin-private storage is per-browser/origin (clearing site data loses projects unless exported). This conflicts with a "projects are folders on disk" mental model unless a shell or local service owns the store.
- **Optional analysis service:** a "local browser app with most features client-side and Python only for optional analysis/import" is a valid middle ground if #60/#64 keep the core engine client-side. It still needs the local service lifecycle/signing story when the optional helper is shipped, so treat it as a later add-on rather than the default if Python is required for even basic import.

### 4. Project bundle location and format boundary

- **Existing layout:** `ProjectStore` writes `data_dir/projects/<uuid>/{project.json, source.wav, ...}` with atomic writes and `.tmp` staging; `RIFFTRACE_DATA_DIR` is the single override used by tests/e2e. Keeping that layout is the lowest-risk path for #63 and preserves all existing tests.
- **Default in a packaged app:** point `RIFFTRACE_DATA_DIR` at the OS app-data location and keep the `projects/<id>/` subtree:
  - macOS: `~/Library/Application Support/RiffTrace` (Apple's File System Programming Guide distinguishes app-managed support files from user-visible Documents).
  - Windows: `%APPDATA%\RiffTrace` / Electron `userData`-style app data; avoid Program Files/read-only install dirs (Tauri docs note per-machine Windows installs cannot rely on writable relative paths).
  - Linux: `$XDG_DATA_HOME/rifftrace` or `~/.local/share/rifftrace` (XDG Base Directory spec); `$XDG_DATA_HOME` defaults to `~/.local/share`.
- **User-chosen folder:** a discoverable library folder is valuable for backup, Git, and cross-machine sync, and some users will expect visible project folders. It adds folder picker UX, macOS sandbox/security-scoped bookmarks if ever sandboxed, external-change detection, and accidental-deletion risk. Recommendation: default to app-managed data dir, add **Import/Export bundle** (a zip or folder export containing `project.json`, tab source, audio, and future practice data with a schema/version marker) independent of storage location, and leave "open a user-chosen library folder as the workspace" as an explicit product option in #63/#67.
- **Shell coupling rule:** no UI or API should assume a shell-specific absolute path; the backend receives the data dir and returns project-relative URLs/ids. That keeps local browser, shell, and tests sharing the same store.

## Recommendation for #67

1. **Slice 1 delivery (decide now): local browser app served same-origin by FastAPI.** Add a static-serving path (or separate `uv` entry point) that serves the generated Nuxt bundle and API on `127.0.0.1` with a runtime config and launch helper. Keep dev/e2e unchanged. Make `apiBase` runtime-resolved and add a loopback-only launch token/Origin check before anything listens beyond localhost dev.
2. **Packaged target (intent now, implement after slice validation): Tauri 2 shell over the same static SPA.** Keep the frontend/backend boundary HTTP+JSON so the shell is swappable. Ship the Python backend as a PyInstaller `--onedir` sidecar **only for functionality that still needs Python**; pass `RIFFTRACE_DATA_DIR` and the loopback port/token from the shell; default storage to the OS app-data dir; keep import/export bundle independent of location.
3. **Decision gates:**
   - Run a short spike of the packed SPA in WKWebView and WebKitGTK covering alphaTab rendering, audio playback/waveform, and print/PDF popup behavior. If those fail or require unacceptable workarounds, switch the shell target to Electron (accepting bundle size) rather than fighting webview differences.
   - After #60/#64/#68, if the core practice loop needs no Python/FFmpeg (or only optional analysis), prefer a **client-side SPA with optional local analysis helper** and avoid shipping a Python sidecar at all. Keep Basic Pitch out of the packaged default.
   - Resolve **FFmpeg licensing** before bundling: LGPL-only build per target or system dependency/decoder replacement; never bundle the GPL Homebrew binary.
   - Defer macOS notarization, Windows signing, Linux packaging channels, and auto-update keys until external distribution is planned; the OS target order (macOS first vs three platforms) is a product decision for #67.
4. **Preserve the dev/check workflow:** keep `frontend` dev server + FastAPI on separate ports for `./scripts/check` and `./scripts/check-e2e`; add a separate production smoke check (build static bundle, serve via FastAPI, load in Playwright) and later a desktop-build CI job per OS. The Tauri/Electron shell is additive tooling, not a replacement for the browser dev loop.

## Open questions to hand to #67/#63/#68

- **#67:** Which OSes are first-class at distribution time? Is "no Python/uv/FFmpeg installed" a hard requirement for the first external build? Is a browser tab acceptable for phase 1, or must the practice slice ship in a shell immediately? Is Electron's Chromium parity worth the footprint if Tauri print/WebKit spikes fail? Is the app GPL-compatible or must FFmpeg be LGPL-only?
- **#63:** Is the canonical store app-managed data dir, user-chosen folder, or both? What is the export/import bundle format and versioning? How do existing `RIFFTRACE_DATA_DIR` projects migrate? Does the bundle include practice data (loops, EQ, sync anchors) per #63?
- **#68:** Can `basic-pitch`/CoreML be excluded from the default packaged backend (smaller sidecar, fewer per-arch wheel problems), and what legacy diagnostics/exports remain?
- **#60/#64:** Are tempo/onset/verification and audio stretch/EQ staying in Python/Web Audio? If verification moves fully client-side, the sidecar can shrink or disappear, changing the recommendation from Tauri+sidecar to shell-without-sidecar or client-only.

## Sources

**Primary vendor/tool docs (fetched 2026-12-21):**

- Nuxt deployment (static/SPA output, Node-free hosting): https://nuxt.com/docs/4.x/getting-started/deployment
- Tauri — What is Tauri (system webview, bundle size): https://tauri.app/start/
- Tauri — Prerequisites (macOS/Windows/Linux deps, WebView2): https://tauri.app/start/prerequisites/
- Tauri — Webview Versions (WebView2/WebKit/WKWebView/WebKitGTK, distro variance): https://v2.tauri.app/reference/webview-versions/
- Tauri — Embedding External Binaries (sidecars, target triples, PyInstaller use case): https://tauri.app/develop/sidecar/
- Tauri — Shell plugin/permissions: https://tauri.app/plugin/shell/
- Tauri — Single Instance plugin: https://tauri.app/plugin/single-instance/
- Tauri — Dialog plugin: https://v2.tauri.app/plugin/dialog/
- Tauri — File System plugin/scopes/path variables: https://tauri.app/plugin/file-system/
- Tauri — Updater plugin (signatures, artifacts per platform, Windows exit): https://tauri.app/plugin/updater/
- Tauri — Configuration reference (`frontendDist`, `externalBin`, `createUpdaterArtifacts`, bundle targets, macOS hardened runtime, Windows install modes): https://tauri.app/reference/config/
- Tauri — Distribute overview: https://tauri.app/distribute/
- Tauri — macOS signing/notarization: https://tauri.app/distribute/sign/macos/
- Tauri — Windows signing: https://tauri.app/distribute/sign/windows/
- Tauri — Linux signing: https://tauri.app/distribute/sign/linux/
- Tauri — Webview print API (`window.print()` vs `Webview::print`, macOS-only wry print, `core:webview:allow-print`): https://docs.rs/tauri/latest/tauri/webview/struct.Webview.html
- Electron — Process model: https://www.electronjs.org/docs/latest/tutorial/process-model
- Electron — Security checklist: https://www.electronjs.org/docs/latest/tutorial/security
- Electron — Code signing (macOS notarization, APIs requiring signing, Windows Azure Artifact Signing): https://www.electronjs.org/docs/latest/tutorial/code-signing
- Electron — Updates (`autoUpdater`/Squirrel, update.electronjs.org criteria): https://www.electronjs.org/docs/latest/tutorial/updates
- Electron — ASAR archives (read-only, `--unpack`, execFile caveat): https://www.electronjs.org/docs/latest/tutorial/asar-archives
- Electron — Utility process: https://www.electronjs.org/docs/latest/api/utility-process
- Electron — `app.getPath` / `userData` / single-instance lock: https://www.electronjs.org/docs/latest/api/app
- Electron — `webContents.print` / `printToPDF`: https://www.electronjs.org/docs/latest/api/web-contents
- PyInstaller — Operating mode (onedir vs onefile, per-OS builds, temp extraction): https://pyinstaller.org/en/stable/operating-mode.html
- PyInstaller — License (GPL exception, shipping bundles): https://pyinstaller.org/en/stable/license.html
- PyInstaller — Feature notes (macOS signing/hardened runtime, universal2): https://pyinstaller.org/en/stable/feature-notes.html
- PyInstaller — Runtime information (`sys.frozen`, `_MEIPASS`, `sys.executable`): https://pyinstaller.org/en/stable/runtime-information.html
- uv — Working on projects (`uv run`, lockfile, `uv sync`): https://docs.astral.sh/uv/guides/projects/
- uv — Python versions (managed python-build-standalone distributions; dev tooling): https://docs.astral.sh/uv/concepts/python-versions/
- FFmpeg — License and legal checklist (LGPL vs GPL, `--enable-gpl`, `--enable-nonfree`, source/attribution): https://ffmpeg.org/legal.html
- MDN — `Window.showOpenFilePicker` (limited availability, secure context): https://developer.mozilla.org/en-US/docs/Web/API/Window/showOpenFilePicker
- MDN — Web audio codec guide (browser codec/container support, ALAC/AAC caveats): https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Audio_codecs
- Apple — File System Programming Guide: File System Basics (app support vs user data): https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/FileSystemOverview/FileSystemOverview.html
- XDG Base Directory Specification (data/config/state dirs): https://specifications.freedesktop.org/basedir-spec/latest/

**Repo evidence:**

- `frontend/nuxt.config.ts`, `frontend/package.json`, `frontend/.nvmrc`, `frontend/playwright.config.ts`
- `backend/pyproject.toml`, `backend/app/main.py`, `backend/app/storage/projects.py`, `backend/app/services/audio.py`, `backend/app/services/transcription_runtime.py`
- `frontend/app/components/TablatureViewport.vue` (alphaTab print/popup)
- `docs/adr/0002-nuxt-4-spa.md`, `docs/adr/0005-local-json-persistence.md`
- `scripts/check`, `scripts/check-e2e`
- Local environment: `ffmpeg -version` / `ffmpeg -L` (Homebrew 9.1, GPL v3 configuration); `du -sh frontend/.output/public` (4.3 MB), `backend/.venv` (~485 MB)

---
description: Focus OS architecture, pure OLED-black UI invariants, Capacitor 8 Android rules, and safe git/build practices.
---

# Focus OS — Agent Guide

Minimalist OLED study tracker PWA with a Capacitor 8 native Android shell (`com.focusos.study`).

## 1. Project Architecture

- **Unified codebase:** Root static PWA (`index.html`, `styles.css`, `app.js`, `audio.js`, `db.js`, `icons.js`, `stats-*.js`, `sw.js`) deployed on GitHub Pages, plus Capacitor 8 Android shell under `android/`.
- **Web staging:** `npm run prepare:web` runs `scripts/prepare-web.mjs` to stage web assets into `www/` (gitignored). `npm run cap:sync` runs `prepare:web` followed by `npx cap sync android`.
- **Dual-platform invariant:** Keep both the **Web PWA fallback** and the **Native APK** working on every change. Guard native-only calls with `window.Capacitor?.isNativePlatform()`.
- **Service Worker guard:** Never register `sw.js` when `window.Capacitor?.isNativePlatform()` is true.

## 2. Strict Visual & UI Invariants

- **Palette:** Pure `#000000` OLED black background with `1px` crisp white hairlines across Events, Timer, Stats, and Settings. Zero gradients.
- **Geometry (Events, Timer, Stats, Settings):** Sharp `2px` corners. Zero rounded pill buttons and zero bulky cards. Do not restyle their content internals when working on Music or Header.
- **Unified 5-Tab Pure-Black Header (all views):** Pure `#000000` background with a faint `1px solid #141418` bottom hairline and a centered single-line row (`Events`, `Timer`, `Stats`, `Music`, `Settings`). No standalone settings gear icon. Active tab is `#FFFFFF` (`font-weight: 500`) with a `2px` white bottom underline; inactive tabs are `#8A8A93`. Keep mobile (`360px–430px`) tuned on one single line with zero overflow or wrapping.
- **Music Section Obsidian-Card System (intentional elevation):** Scoped strictly to `#view-music` and `#modal-audio`:
  - **Cards:** Near-black obsidian containers (`#09090B`–`#0C0C0E`), `1px solid #1C1C21` hairlines, `10px–12px` rounded corners (unified Now Playing card with embedded stream media & chapters, separate `ACTIVE MIX` card, recessed library banners).
  - **Controls & Pills:** Ultra-dark obsidian (`#070709`), `1px solid #1E1E23`, `#E4E4E7`/`#A1A1AA` text, subtle `#121216` hover/active lift (zero washed-out medium gray).
  - **Focal Accents:** Solid `#FFFFFF` with `#000000` icon/text strictly for (1) the circular Play/Pause transport button and (2) the currently selected filter pill (`All (N)` / selected playlist / mood pill).
  - **Active Row Highlight:** `#111115` surface, `8px` rounded corners, and a crisp `6px` white indicator dot on the left.
  - **Artwork & Glow:** Square Local cover (or minimal fallback plate), `16:9` Stream thumbnail (plus floating `#yt-persistent-host` on Web PWA fallback), and deterministic procedural SVG Atmospheric Plates for Built-in tracks, backed by a whisper-faint tightly clipped ambient glow (`opacity: 0.06–0.08`, small blur).
  - **Stream Tab:** Single unified list merging visible presets and saved streams under `All (N)` (no separate `RECOMMENDED STREAMS` section and no duplicate right-column player/chapters panel).
- **Typography & Settings Hub:** `fonts.js` + offline `assets/fonts/*.woff2` (66 presets across 8 genres including Roboto — 65 bundled Latin `.woff2` files, zero coding monos, lazy-loaded via `IntersectionObserver` — plus IndexedDB `customFonts` import excluded from JSON backups) drive `--font-ui` and `--font-timer` with Roboto proportion auto-calibration, real DOM OpenType `tnum` detection (`detectTimerTabular`) feeding one unified `renderTimerText` path across all clocks/countdowns (zero tab-swipe spacing drift), and post-switch reflow guards. New Typography UI components consume semantic CSS custom properties (`--surface-*`, `--border-*`, `--text-*`, `--accent-*`, `--radius-*`) for future multi-theme support. Settings (`#view-settings`) uses a 5-category obsidian Hub (`Display & Appearance`, `Typography & Fonts`, `Timer & Focus`, `Data & Backup`, `About & Storage`) with drill-down sub-pages, hardware back & swipe-right return-to-Hub navigation.
- **Timer bottom bar:** Symmetric layout — `Awake` (left), circular Play/Pause (center), `Sound: On/Paused/Off` (right).
- **Fullscreen Event Timer:** Single-line `tabular-nums` display (auto-fitted via `--fs-timer-fit-scale`).

## 3. Audio & Native Android Rules

- **Primary source mutex:** Single active primary music source (`builtin` | `local` | `stream`) with an independent ambient bus (`handleAudioFocus = false` so Nature & Focus Noise play underneath).
- **Native playback:** All three primary music sources play through native `FocusAudioService` (`Media3 ExoPlayer` + `MediaSessionService` with `ForwardingPlayer` for Bluetooth/lockscreen Play/Pause/Prev/Next) inside the APK, preserving the YouTube IFrame API fallback on Web PWA.
- **STRICT ANTI-SPAM RULE:** Never auto-retry `NewPipeExtractor` (`StreamInfo.getInfo`). Extraction must be strictly single-shot on explicit user tap (`Load` or manual `Retry`).
- **Chapters behavior:** Hide the chapters UI when a video has 0 chapters (showing only `+ Chapters`). Main `PREV`/`NEXT` and Bluetooth skip step chapters when chapters exist on a stream; keep standard track-skipping for Built-in and Local sources.
- **Phase 3 utilities (preserve):**
  - `FocusTimerService` (`foregroundServiceType="specialUse"`).
  - `AlarmManager` Pomodoro alarms respecting the `Pomodoro Chimes` Settings toggle.
  - Opt-in `Auto Do Not Disturb` restoring the previous interruption filter persisted in `SharedPreferences`.
  - `FileProvider` / `MediaStore` native exports.
- **Android API compatibility:** Avoid Kotlin `List.removeFirst()` / `List.removeLast()` (API 35 crash on Android 14 and below).

## 4. Git, Security & Build Workflow

- **Remotes:** Push **ONLY** to `origin` (`main`). Never touch or push to the `backup` remote.
- **Secrets & assets:** Never commit `.jks`, `.keystore`, `.p12`, `.pem`, `keystore.properties`, API keys, passwords, or copyrighted third-party audio files into this public repo.
- **Release minification:** Keep `minifyEnabled false` (and `shrinkResources false`) in Android `release` builds unless full R8 keep rules for `NewPipeExtractor`, `Rhino`, `Media3`, and Capacitor are verified.
- **Web change checklist:** Whenever web files change:
  1. Bump the `sw.js` cache version and matching `?v=` query strings in `index.html`.
  2. Run `npm run prepare:web` and `npx cap sync android`.
  3. Verify in a headless browser at both **mobile portrait (`390x844`)** and **tablet landscape (`1280x800`)** with zero console errors before committing.
- **CI signing:** `.github/workflows/build-android.yml` builds a signed release APK (`FocusOS-release.apk`) when `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD` secrets are all set, and falls back to `FocusOS-debug.apk` otherwise. `versionCode` auto-increments from `ANDROID_VERSION_CODE` or `GITHUB_RUN_NUMBER`.

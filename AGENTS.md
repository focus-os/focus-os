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

- **Palette:** Pure `#000000` OLED black background with `1px` crisp white hairlines. Zero gradients.
- **Geometry:** Sharp `2px` corners. Zero rounded pill buttons and zero bulky cards.
- **Typography:** Slender Roboto (`300` / `400` / `500`). Use `tabular-nums` on timers and counters.
- **Timer bottom bar:** Symmetric layout — `Awake` (left), circular Play/Pause (center), `Sound: On/Paused/Off` (right).
- **Fullscreen Event Timer:** Single-line `tabular-nums` display.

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

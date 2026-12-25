---
trigger: glob
globs: "android/**, capacitor.config.*, .github/workflows/**"
---

# Focus OS — Android & Native Rules

## Dual-Platform & Staging

- **Dual-platform invariant:** Keep both the **Web PWA fallback** and the **Native APK** working on every change. Guard native-only calls with `window.Capacitor?.isNativePlatform()`.
- **Service Worker guard:** Never register `sw.js` when `window.Capacitor?.isNativePlatform()` is true.
- **Web staging:** `npm run prepare:web` runs `scripts/prepare-web.mjs` to stage web assets into `www/` (gitignored). `npm run cap:sync` runs `prepare:web` followed by `npx cap sync android`. Only run these or Gradle/APK builds when explicitly requested.

## Audio & Native Services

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

## Build, Security & CI Signing

- **Secrets & assets:** Never commit `.jks`, `.keystore`, `.p12`, `.pem`, `keystore.properties`, API keys, passwords, or copyrighted third-party audio files into this public repo.
- **Release minification:** Keep `minifyEnabled false` (and `shrinkResources false`) in Android `release` builds unless full R8 keep rules for `NewPipeExtractor`, `Rhino`, `Media3`, and Capacitor are verified.
- **CI signing:** `.github/workflows/build-android.yml` builds a signed release APK (`FocusOS-release.apk`) when `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD` secrets are all set, and falls back to `FocusOS-debug.apk` otherwise. `versionCode` auto-increments from `ANDROID_VERSION_CODE` or `GITHUB_RUN_NUMBER`.
- **Repo map workflow:** `.github/workflows/update-repo-map.yml` ignores `REPO_MAP.md` and commits with `[skip ci]` so it neither loops nor triggers APK release builds.

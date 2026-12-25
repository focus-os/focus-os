# Focus OS — Agent Guide

Minimalist OLED study tracker PWA deployed on GitHub Pages with a Capacitor 8 native Android shell (`com.focusos.study`).

- **Core stack:** Root static PWA (`index.html`, `styles.css`, `app.js`, `audio.js`, `db.js`, `fonts.js`, `icons.js`, `queue.js`, `stats-*.js`, `sw.js`) + Capacitor 8 Android shell under `android/`.
- **Repo index:** Read `REPO_MAP.md` first for file sizes, `[LARGE]` flags, symbols, CSS/storage keys, and native bridge hooks.
- **Scoped rules:** Apply `.agents/rules/ui-design.md` for web UI/styling and `.agents/rules/android-native.md` for Capacitor/Android/workflow work.

## Strict Do-Not-Read List

Never open or search these unless explicitly told by the user:
- `node_modules/`, `dist/`, `www/`, `android/app/build/`, `android/.gradle/`
- Lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`)
- Fonts (`assets/fonts/*.woff2`, `*.ttf`, `*.woff`), sprites (`*.webp`, `*.png`, `*.jpg`), or audio assets (`assets/audio/*.opus`, `*.mp3`, `*.ogg`, `*.wav`)

## Execution Guardrails

1. Only open and edit files directly relevant to the user's request (`@filepath` targets take priority).
2. Do NOT run Gradle, Capacitor sync, APK builds, or full production builds unless explicitly requested.
3. Pipe or trim noisy command output so only error lines are shown.
4. **2-Strike Stop Rule:** If a fix or check fails twice, STOP immediately and report the exact error instead of retrying in a loop.
5. For any `[LARGE]` file, never read the whole file—use the line ranges from `REPO_MAP.md` (or search for a symbol first) and read only the narrow slice needed.
6. In your final report, if this run added, renamed, or deleted any file OR modified 150+ lines in a `[LARGE]` file, append a final line: `⚠️ Refresh REPO_MAP.md in your Gemini skill.`

## Core Invariants

- **Dual-platform:** Keep both the Web PWA fallback and Native APK working. Guard native-only calls with `window.Capacitor?.isNativePlatform()`, and never register `sw.js` on native.
- **Git & security:** Push **ONLY** to `origin` (`main`). Never touch or push to the `backup` remote. Never commit keystores, `.p12`/`.pem`, `keystore.properties`, API keys, passwords, or copyrighted third-party audio.
- **Web changes:** When web files change, bump the `sw.js` cache version and matching `?v=` query strings in `index.html`.

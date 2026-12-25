---
trigger: glob
globs: "*.html, *.css, src/**/*.css, src/**/*.js, src/**/*.ts, src/**/*.jsx, src/**/*.tsx"
---

# Focus OS — UI & Design Rules

## Strict Visual & Layout Invariants

- **Palette & thin-line layout:** Pure `#000000` OLED black background with `1px` crisp white/subtle dark hairlines (using `#212121`-class neutral dividers where appropriate) across Events, Timer, Stats, and Settings. Zero gradients.
- **Geometry (Events, Timer, Stats, Settings):** Sharp `2px` corners. Zero rounded pill buttons and zero bulky cards. Do not restyle their content internals when working on Music or Header.
- **Unified 5-Tab Pure-Black Header (all views):** Pure `#000000` background with a faint `1px solid #141418` bottom hairline and a centered single-line row (`Events`, `Timer`, `Stats`, `Music`, `Settings`). No standalone settings gear icon. Active tab is `#FFFFFF` (`font-weight: 500`) with a `2px` white bottom underline; inactive tabs are `#8A8A93`. Keep mobile (`360px–430px`) tuned on one single line with zero overflow or wrapping.
- **Monochrome studycons & YPT charts:** Keep studycon badges (`studycon-*.webp` via `icons.js`) monochrome-harmonized with the pure-black UI. Keep day/macro/extra study analytics (`stats-day.js`, `stats-macro.js`, `stats-extra.js`) in YPT-style crisp hairline chart layouts.
- **Timer bottom bar:** Symmetric layout — `Awake` (left), circular Play/Pause (center), `Sound: On/Paused/Off` (right).
- **Fullscreen Event Timer:** Single-line `tabular-nums` display (auto-fitted via `--fs-timer-fit-scale`).

## Music Section Obsidian-Card System

Scoped strictly to `#view-music` and `#modal-audio`:

- **Cards:** Near-black obsidian containers (`#09090B`–`#0C0C0E`), `1px solid #1C1C21` hairlines, `10px–12px` rounded corners (unified Now Playing card with embedded stream media & chapters, separate `ACTIVE MIX` card, recessed library banners).
- **Controls & Pills:** Ultra-dark obsidian (`#070709`), `1px solid #1E1E23`, `#E4E4E7`/`#A1A1AA` text, subtle `#121216` hover/active lift (zero washed-out medium gray).
- **Focal Accents:** Solid `#FFFFFF` with `#000000` icon/text strictly for (1) the circular Play/Pause transport button and (2) the currently selected filter pill (`All (N)` / selected playlist / mood pill).
- **Active Row Highlight:** `#111115` surface, `8px` rounded corners, and a crisp `6px` white indicator dot on the left.
- **Artwork & Glow:** Square Local cover (or minimal fallback plate), `16:9` Stream thumbnail (plus floating `#yt-persistent-host` on Web PWA fallback), and deterministic procedural SVG Atmospheric Plates for Built-in tracks, backed by a whisper-faint tightly clipped ambient glow (`opacity: 0.06–0.08`, small blur).
- **Stream Tab:** Single unified list merging visible presets and saved streams under `All (N)` (no separate `RECOMMENDED STREAMS` section and no duplicate right-column player/chapters panel).

## Typography & Settings Hub

- **Fonts:** `fonts.js` + offline `assets/fonts/*.woff2` (66 presets across 8 genres including Roboto — 65 bundled Latin `.woff2` files, zero coding monos, lazy-loaded via `IntersectionObserver` — plus IndexedDB `customFonts` import excluded from JSON backups) drive `--font-ui` and `--font-timer` with Roboto proportion auto-calibration.
- **Tabular numerals:** Real DOM OpenType `tnum` detection (`detectTimerTabular`) feeds one unified `renderTimerText` path across all clocks/countdowns (zero tab-swipe spacing drift), with post-switch reflow guards.
- **Semantic tokens:** New Typography UI components consume semantic CSS custom properties (`--surface-*`, `--border-*`, `--text-*`, `--accent-*`, `--radius-*`) for future multi-theme support.
- **Settings Hub (`#view-settings`):** 5-category obsidian Hub (`Display & Appearance`, `Typography & Fonts`, `Timer & Focus`, `Data & Backup`, `About & Storage`) with drill-down sub-pages, hardware back & swipe-right return-to-Hub navigation.

## Web Verification Checklist

When web files change:
1. Bump the `sw.js` cache version and matching `?v=` query strings in `index.html`.
2. Do not run `npm run prepare:web`, `npx cap sync android`, or APK builds unless explicitly requested.
3. When browser verification is requested, check both **mobile portrait (`390x844`)** and **tablet landscape (`1280x800`)** with zero console errors.

// Focus OS — 66-Font 8-Genre Offline Engine, DOM tnum Detector & Lazy Loader
window.FocusFonts = (() => {
  const REMOVED_FONT_IDS = new Set([
    'jetbrains-mono',
    'ibm-plex-mono',
    'poppins',
    'montserrat'
  ]);

  const DEFAULT_TYPOGRAPHY = {
    uiFontId: 'roboto',
    timerFontId: 'roboto',
    matchUiForTimer: true,
    autoCalibrate: true,
    uiScale: 1.0,
    timerScale: 1.0,
    letterSpacing: 0,
    favorites: []
  };

  const GENRES = [
    { id: 'obsidian',   label: 'Obsidian UI' },
    { id: 'geometric',  label: 'Geometric' },
    { id: 'watchface',  label: 'Watchface' },
    { id: 'expressive', label: 'Expressive' },
    { id: 'editorial',  label: 'Editorial' },
    { id: 'cyberpunk',  label: 'Cyberpunk' },
    { id: 'soft',       label: 'Soft & Anime' },
    { id: 'gothic',     label: 'Gothic' }
  ];

  const PAIRINGS = [
    { id: 'obsidian-native',  name: 'Obsidian Native',  uiFontId: 'geist',          timerFontId: 'barlow' },
    { id: 'braun-instrument', name: 'Braun Instrument', uiFontId: 'inter',          timerFontId: 'barlow-condensed' },
    { id: 'dark-academia',    name: 'Dark Academia',    uiFontId: 'hanken-grotesk', timerFontId: 'instrument-serif' },
    { id: 'night-watch',      name: 'Night Watch',      uiFontId: 'dm-sans',        timerFontId: 'space-grotesk' },
    { id: 'cyberpunk-hud',    name: 'Cyberpunk HUD',    uiFontId: 'saira',          timerFontId: 'oxanium' },
    { id: 'soft-lofi',        name: 'Soft Lofi',        uiFontId: 'nunito',         timerFontId: 'quicksand' },
    { id: 'dark-gothic',      name: 'Dark Gothic',      uiFontId: 'newsreader',     timerFontId: 'grenze-gotisch' },
    { id: 'study-journal',    name: 'Study Journal',    uiFontId: 'outfit',         timerFontId: 'fraunces' }
  ];

  const PRESETS = [
    // 1) Obsidian UI (10)
    { id: 'roboto',            name: 'Roboto',            genre: 'obsidian',   vibe: 'Default Clean',   files: [] },
    { id: 'geist',             name: 'Geist',             genre: 'obsidian',   vibe: 'Vercel Sharp',    files: [{ url: './assets/fonts/geist.woff2', weight: '400 600' }] },
    { id: 'inter',             name: 'Inter',             genre: 'obsidian',   vibe: 'Crisp UI',        files: [{ url: './assets/fonts/inter.woff2', weight: '400 600' }] },
    { id: 'dm-sans',           name: 'DM Sans',           genre: 'obsidian',   vibe: 'Calm Minimal',    files: [{ url: './assets/fonts/dm-sans.woff2', weight: '400 600' }] },
    { id: 'plus-jakarta-sans', name: 'Plus Jakarta Sans', genre: 'obsidian',   vibe: 'Warm Modern',     files: [{ url: './assets/fonts/plus-jakarta-sans.woff2', weight: '400 600' }] },
    { id: 'instrument-sans',   name: 'Instrument Sans',   genre: 'obsidian',   vibe: 'Studio Crisp',    files: [{ url: './assets/fonts/instrument-sans.woff2', weight: '400 600' }] },
    { id: 'hanken-grotesk',    name: 'Hanken Grotesk',    genre: 'obsidian',   vibe: 'Clean Swiss',     files: [{ url: './assets/fonts/hanken-grotesk.woff2', weight: '400 600' }] },
    { id: 'public-sans',       name: 'Public Sans',       genre: 'obsidian',   vibe: 'Neutral Stark',   files: [{ url: './assets/fonts/public-sans.woff2', weight: '400 600' }] },
    { id: 'onest',             name: 'Onest',             genre: 'obsidian',   vibe: 'Balanced Neo',    files: [{ url: './assets/fonts/onest.woff2', weight: '400 600' }] },
    { id: 'work-sans',         name: 'Work Sans',         genre: 'obsidian',   vibe: 'Open Light',      files: [{ url: './assets/fonts/work-sans.woff2', weight: '400 600' }] },

    // 2) Sleek Geometric (9)
    { id: 'manrope',           name: 'Manrope',           genre: 'geometric',  vibe: 'Precision Geo',   files: [{ url: './assets/fonts/manrope.woff2', weight: '400 600' }] },
    { id: 'outfit',            name: 'Outfit',            genre: 'geometric',  vibe: 'Sleek Smooth',    files: [{ url: './assets/fonts/outfit.woff2', weight: '400 600' }] },
    { id: 'jost',              name: 'Jost',              genre: 'geometric',  vibe: 'Bauhaus Pure',    files: [{ url: './assets/fonts/jost.woff2', weight: '400 600' }] },
    { id: 'sora',              name: 'Sora',              genre: 'geometric',  vibe: 'Modern Digital',  files: [{ url: './assets/fonts/sora.woff2', weight: '400 600' }] },
    { id: 'urbanist',          name: 'Urbanist',          genre: 'geometric',  vibe: 'Airy Thin',       files: [{ url: './assets/fonts/urbanist.woff2', weight: '400 600' }] },
    { id: 'figtree',           name: 'Figtree',           genre: 'geometric',  vibe: 'Clean Friendly',  files: [{ url: './assets/fonts/figtree.woff2', weight: '400 600' }] },
    { id: 'lexend',            name: 'Lexend',            genre: 'geometric',  vibe: 'Easy Reading',    files: [{ url: './assets/fonts/lexend.woff2', weight: '400 600' }] },
    { id: 'albert-sans',       name: 'Albert Sans',       genre: 'geometric',  vibe: 'Nordic Crisp',    files: [{ url: './assets/fonts/albert-sans.woff2', weight: '400 600' }] },
    { id: 'red-hat-display',   name: 'Red Hat Display',   genre: 'geometric',  vibe: 'Bold Geo',        files: [{ url: './assets/fonts/red-hat-display.woff2', weight: '400 600' }] },

    // 3) Watchface & Condensed (9)
    { id: 'barlow',            name: 'Barlow',            genre: 'watchface',  vibe: 'Braun Clock',     files: [{ url: './assets/fonts/barlow.woff2', weight: '400' }] },
    { id: 'barlow-condensed',  name: 'Barlow Condensed',  genre: 'watchface',  vibe: 'Tall Chrono',     files: [{ url: './assets/fonts/barlow-condensed.woff2', weight: '400' }] },
    { id: 'space-grotesk',     name: 'Space Grotesk',     genre: 'watchface',  vibe: 'Tech Sharp',      files: [{ url: './assets/fonts/space-grotesk.woff2', weight: '400 600' }] },
    { id: 'syne',              name: 'Syne',              genre: 'watchface',  vibe: 'Wide Avant',      files: [{ url: './assets/fonts/syne.woff2', weight: '400 600' }] },
    { id: 'oswald',            name: 'Oswald',            genre: 'watchface',  vibe: 'Tall Poster',     files: [{ url: './assets/fonts/oswald.woff2', weight: '400 600' }] },
    { id: 'antonio',           name: 'Antonio',           genre: 'watchface',  vibe: 'Slim Counter',    files: [{ url: './assets/fonts/antonio.woff2', weight: '400 600' }] },
    { id: 'saira-condensed',   name: 'Saira Condensed',   genre: 'watchface',  vibe: 'Sport Dash',      files: [{ url: './assets/fonts/saira-condensed.woff2', weight: '400' }] },
    { id: 'archivo-narrow',    name: 'Archivo Narrow',    genre: 'watchface',  vibe: 'Tight Editorial', files: [{ url: './assets/fonts/archivo-narrow.woff2', weight: '400 600' }] },
    { id: 'rajdhani',          name: 'Rajdhani',          genre: 'watchface',  vibe: 'Square Mech',     files: [{ url: './assets/fonts/rajdhani.woff2', weight: '500' }] },

    // 4) Expressive Sans (8)
    { id: 'bricolage-grotesque', name: 'Bricolage Grotesque', genre: 'expressive', vibe: 'Quirky Modern',   files: [{ url: './assets/fonts/bricolage-grotesque.woff2', weight: '400 600' }] },
    { id: 'darker-grotesque',    name: 'Darker Grotesque',    genre: 'expressive', vibe: 'Sharp Editorial', files: [{ url: './assets/fonts/darker-grotesque.woff2', weight: '400 600' }] },
    { id: 'unbounded',           name: 'Unbounded',           genre: 'expressive', vibe: 'Wide Futuristic', files: [{ url: './assets/fonts/unbounded.woff2', weight: '400 600' }] },
    { id: 'gabarito',            name: 'Gabarito',            genre: 'expressive', vibe: 'Crisp Punchy',    files: [{ url: './assets/fonts/gabarito.woff2', weight: '400 600' }] },
    { id: 'schibsted-grotesk',   name: 'Schibsted Grotesk',   genre: 'expressive', vibe: 'High Contrast',   files: [{ url: './assets/fonts/schibsted-grotesk.woff2', weight: '400 600' }] },
    { id: 'commissioner',        name: 'Commissioner',        genre: 'expressive', vibe: 'Sculpted Sans',   files: [{ url: './assets/fonts/commissioner.woff2', weight: '400 600' }] },
    { id: 'rubik',               name: 'Rubik',               genre: 'expressive', vibe: 'Soft Corner',     files: [{ url: './assets/fonts/rubik.woff2', weight: '400 600' }] },
    { id: 'mulish',              name: 'Mulish',              genre: 'expressive', vibe: 'Light Minimal',   files: [{ url: './assets/fonts/mulish.woff2', weight: '400 600' }] },

    // 5) Editorial & Dark Academia (10)
    { id: 'instrument-serif',   name: 'Instrument Serif',   genre: 'editorial', vibe: 'High Fashion',   files: [{ url: './assets/fonts/instrument-serif.woff2', weight: '400' }] },
    { id: 'newsreader',         name: 'Newsreader',         genre: 'editorial', vibe: 'Quiet Book',     files: [{ url: './assets/fonts/newsreader.woff2', weight: '400 600' }] },
    { id: 'playfair-display',   name: 'Playfair Display',   genre: 'editorial', vibe: 'Classic Luxury', files: [{ url: './assets/fonts/playfair-display.woff2', weight: '400 600' }] },
    { id: 'cormorant-garamond', name: 'Cormorant Garamond', genre: 'editorial', vibe: 'Delicate Ink',   files: [{ url: './assets/fonts/cormorant-garamond.woff2', weight: '400 600' }] },
    { id: 'fraunces',           name: 'Fraunces',           genre: 'editorial', vibe: 'Warm Soft Serif',files: [{ url: './assets/fonts/fraunces.woff2', weight: '400 600' }] },
    { id: 'bodoni-moda',        name: 'Bodoni Moda',        genre: 'editorial', vibe: 'Magazine Sharp', files: [{ url: './assets/fonts/bodoni-moda.woff2', weight: '400 600' }] },
    { id: 'libre-baskerville',  name: 'Libre Baskerville',  genre: 'editorial', vibe: 'Crisp Print',    files: [{ url: './assets/fonts/libre-baskerville.woff2', weight: '400' }] },
    { id: 'lora',               name: 'Lora',               genre: 'editorial', vibe: 'Balanced Literary', files: [{ url: './assets/fonts/lora.woff2', weight: '400 600' }] },
    { id: 'crimson-pro',        name: 'Crimson Pro',        genre: 'editorial', vibe: 'Academic Calm',  files: [{ url: './assets/fonts/crimson-pro.woff2', weight: '400 600' }] },
    { id: 'eb-garamond',        name: 'EB Garamond',        genre: 'editorial', vibe: 'Antique Scholar',files: [{ url: './assets/fonts/eb-garamond.woff2', weight: '400 600' }] },

    // 6) Cyberpunk & Sci-Fi HUD (8)
    { id: 'orbitron',     name: 'Orbitron',     genre: 'cyberpunk', vibe: 'Neon HUD',       files: [{ url: './assets/fonts/orbitron.woff2', weight: '400 600' }] },
    { id: 'michroma',     name: 'Michroma',     genre: 'cyberpunk', vibe: 'Wide Cockpit',   files: [{ url: './assets/fonts/michroma.woff2', weight: '400' }] },
    { id: 'oxanium',      name: 'Oxanium',      genre: 'cyberpunk', vibe: 'Sharp Cyber',    files: [{ url: './assets/fonts/oxanium.woff2', weight: '400 600' }] },
    { id: 'audiowide',    name: 'Audiowide',    genre: 'cyberpunk', vibe: 'Synth Wave',     files: [{ url: './assets/fonts/audiowide.woff2', weight: '400' }] },
    { id: 'exo-2',        name: 'Exo 2',        genre: 'cyberpunk', vibe: 'Sleek Aero',     files: [{ url: './assets/fonts/exo-2.woff2', weight: '400 600' }] },
    { id: 'jura',         name: 'Jura',         genre: 'cyberpunk', vibe: 'Clean Tech',     files: [{ url: './assets/fonts/jura.woff2', weight: '400 600' }] },
    { id: 'saira',        name: 'Saira',        genre: 'cyberpunk', vibe: 'Racing Digital', files: [{ url: './assets/fonts/saira.woff2', weight: '400 600' }] },
    { id: 'chakra-petch', name: 'Chakra Petch', genre: 'cyberpunk', vibe: 'Mecha Angular',  files: [{ url: './assets/fonts/chakra-petch.woff2', weight: '400' }] },

    // 7) Soft, Lofi & Anime (6)
    { id: 'quicksand',    name: 'Quicksand',    genre: 'soft', vibe: 'Soft Round',    files: [{ url: './assets/fonts/quicksand.woff2', weight: '400 600' }] },
    { id: 'comfortaa',    name: 'Comfortaa',    genre: 'soft', vibe: 'Bubble Light',  files: [{ url: './assets/fonts/comfortaa.woff2', weight: '400 600' }] },
    { id: 'nunito',       name: 'Nunito',       genre: 'soft', vibe: 'Gentle Pastel', files: [{ url: './assets/fonts/nunito.woff2', weight: '400 600' }] },
    { id: 'fredoka',      name: 'Fredoka',      genre: 'soft', vibe: 'Playful Anime', files: [{ url: './assets/fonts/fredoka.woff2', weight: '400 600' }] },
    { id: 'caveat',       name: 'Caveat',       genre: 'soft', vibe: 'Study Notes',   files: [{ url: './assets/fonts/caveat.woff2', weight: '400 600' }] },
    { id: 'patrick-hand', name: 'Patrick Hand', genre: 'soft', vibe: 'Clean Journal', files: [{ url: './assets/fonts/patrick-hand.woff2', weight: '400' }] },

    // 8) Gothic & Dark Fantasy (6)
    { id: 'cinzel',          name: 'Cinzel',          genre: 'gothic', vibe: 'Chiseled Dark',   files: [{ url: './assets/fonts/cinzel.woff2', weight: '400 600' }] },
    { id: 'grenze-gotisch',  name: 'Grenze Gotisch',  genre: 'gothic', vibe: 'Modern Gothic',   files: [{ url: './assets/fonts/grenze-gotisch.woff2', weight: '400 600' }] },
    { id: 'almendra',        name: 'Almendra',        genre: 'gothic', vibe: 'Dark Fantasy',    files: [{ url: './assets/fonts/almendra.woff2', weight: '400' }] },
    { id: 'im-fell-english', name: 'IM Fell English', genre: 'gothic', vibe: 'Haunted Print',   files: [{ url: './assets/fonts/im-fell-english.woff2', weight: '400' }] },
    { id: 'pirata-one',      name: 'Pirata One',      genre: 'gothic', vibe: 'Neo Blackletter', files: [{ url: './assets/fonts/pirata-one.woff2', weight: '400' }] },
    { id: 'special-elite',   name: 'Special Elite',   genre: 'gothic', vibe: 'Thriller Type',   files: [{ url: './assets/fonts/special-elite.woff2', weight: '400' }] }
  ];

  // In-memory caches for zero-lag switching and lazy preview loading
  const rawLoadedMap = new Map();     // fontId -> { id, family, loaded, ok, sources, promise? }
  const customBlobUrls = new Map();   // fontId -> objectURL
  const metricsCache = new Map();     // fontId -> { sizeAdjustPct, ascentOverridePct, descentOverridePct }
  const digitCache = new Map();       // cacheKey -> { nonTabular, widthEm, diff, minW, maxW }
  let customMetaList = [];            // [{ id, name, fileName, ext, sizeBytes, createdAt }]
  let lastDynamicCss = '';
  let lastAppliedUiId = 'roboto';
  let lastAppliedTimerId = 'roboto';
  let lastTimerNonTabular = false;
  let lastTimerDiff = 0;
  let previewObserver = null;
  let measureCanvas = null;
  let measureSpan = null;

  function getCtx() {
    if (!measureCanvas) {
      measureCanvas = document.createElement('canvas');
      measureCanvas.width = 1600;
      measureCanvas.height = 240;
    }
    return measureCanvas.getContext('2d');
  }

  function getMeasureSpan() {
    if (!measureSpan || !document.body.contains(measureSpan)) {
      measureSpan = document.createElement('span');
      measureSpan.setAttribute('aria-hidden', 'true');
      measureSpan.style.cssText = [
        'position:fixed',
        'top:-9999px',
        'left:-9999px',
        'visibility:hidden',
        'pointer-events:none',
        'font-size:100px',
        'line-height:1',
        'font-weight:400',
        'font-style:normal',
        'letter-spacing:0',
        'font-variant-numeric:tabular-nums',
        'font-feature-settings:"tnum" 1',
        'white-space:nowrap',
        'display:inline-block',
        'padding:0',
        'margin:0',
        'border:0'
      ].join(';');
      document.body.appendChild(measureSpan);
    }
    return measureSpan;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function normalizeTypography(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const uiScale = clamp(Number(src.uiScale) || 1.0, 0.85, 1.15);
    const timerScale = clamp(Number(src.timerScale) || 1.0, 0.85, 1.15);
    const letterSpacing = clamp(
      typeof src.letterSpacing === 'number' ? src.letterSpacing : (parseFloat(src.letterSpacing) || 0),
      -0.02,
      0.04
    );

    let uiFontId = typeof src.uiFontId === 'string' && src.uiFontId ? src.uiFontId : 'roboto';
    if (REMOVED_FONT_IDS.has(uiFontId)) uiFontId = 'roboto';

    let timerFontId = typeof src.timerFontId === 'string' && src.timerFontId ? src.timerFontId : 'roboto';
    if (REMOVED_FONT_IDS.has(timerFontId)) timerFontId = 'barlow';

    const favRaw = Array.isArray(src.favorites) ? src.favorites : [];
    const seenFav = new Set();
    const favorites = [];
    for (const id of favRaw) {
      if (typeof id !== 'string' || !id || REMOVED_FONT_IDS.has(id) || seenFav.has(id)) continue;
      seenFav.add(id);
      favorites.push(id);
    }

    return {
      uiFontId,
      timerFontId,
      matchUiForTimer: src.matchUiForTimer !== false,
      autoCalibrate: src.autoCalibrate !== false,
      uiScale: Math.round(uiScale * 100) / 100,
      timerScale: Math.round(timerScale * 100) / 100,
      letterSpacing: Math.round(letterSpacing * 1000) / 1000,
      favorites
    };
  }

  function getFormatHint(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    if (e === 'woff2') return 'woff2';
    if (e === 'otf') return 'opentype';
    return 'truetype';
  }

  function getMimeForExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    if (e === 'woff2') return 'font/woff2';
    if (e === 'otf') return 'font/otf';
    return 'font/ttf';
  }

  function getCustomFontsMeta() {
    return customMetaList.slice();
  }

  async function refreshCustomFontsMeta() {
    if (window.FocusDB && FocusDB.getCustomFontsMeta) {
      try {
        customMetaList = await FocusDB.getCustomFontsMeta();
      } catch (_) {
        customMetaList = [];
      }
    }
    return customMetaList.slice();
  }

  function getPreset(fontId) {
    return PRESETS.find((p) => p.id === fontId) || null;
  }

  function getGenreLabel(genreId) {
    if (genreId === 'custom') return 'Custom';
    const g = GENRES.find((x) => x.id === genreId);
    return g ? g.label : 'Custom';
  }

  function getFontMetaById(fontId) {
    const p = getPreset(fontId);
    if (p) return { ...p, isCustom: false };
    const c = customMetaList.find((x) => x.id === fontId);
    if (c) {
      return {
        id: c.id,
        name: c.name,
        genre: 'custom',
        vibe: `${(c.ext || 'font').toUpperCase()} Custom`,
        ext: c.ext,
        fileName: c.fileName,
        sizeBytes: c.sizeBytes,
        isCustom: true
      };
    }
    return null;
  }

  function getAllFonts() {
    return [
      ...PRESETS.map((p) => ({ ...p, isCustom: false })),
      ...customMetaList.map((c) => ({
        id: c.id,
        name: c.name,
        genre: 'custom',
        vibe: `${(c.ext || 'font').toUpperCase()} Custom`,
        ext: c.ext,
        fileName: c.fileName,
        sizeBytes: c.sizeBytes,
        isCustom: true
      }))
    ];
  }

  function getDynamicStyleEl() {
    let el = document.getElementById('focus-dynamic-fonts');
    if (!el) {
      el = document.createElement('style');
      el.id = 'focus-dynamic-fonts';
      document.head.appendChild(el);
    }
    return el;
  }

  function rawFamilyName(fontId) {
    return `FocusRaw_${fontId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  }

  function previewFamilyName(fontId) {
    if (!fontId || fontId === 'roboto') return `'Roboto', -apple-system, sans-serif`;
    return `'${rawFamilyName(fontId)}', 'Roboto', -apple-system, sans-serif`;
  }

  async function ensureFontLoaded(fontId) {
    if (!fontId || fontId === 'roboto') {
      return { id: 'roboto', family: 'Roboto', sources: [], loaded: true, ok: true };
    }
    if (rawLoadedMap.has(fontId)) {
      const cached = rawLoadedMap.get(fontId);
      if (cached.loaded) return cached;
      if (cached.promise) return cached.promise;
    }

    const loadPromise = (async () => {
      const preset = getPreset(fontId);
      if (preset) {
        const fam = rawFamilyName(preset.id);
        const sources = preset.files.map((f) => ({ url: f.url, weight: f.weight, format: 'woff2' }));
        try {
          if (typeof FontFace !== 'undefined' && document.fonts) {
            await Promise.all(
              sources.map(async (s) => {
                const face = new FontFace(fam, `url("${s.url}") format("woff2")`, {
                  weight: s.weight,
                  style: 'normal',
                  display: 'swap'
                });
                const loaded = await face.load();
                document.fonts.add(loaded);
              })
            );
          }
          const rec = { id: preset.id, family: fam, sources, loaded: true, ok: true };
          rawLoadedMap.set(fontId, rec);
          return rec;
        } catch (err) {
          console.warn('[FocusFonts] Failed loading preset', fontId, err);
          const rec = { id: preset.id, family: 'Roboto', sources: [], loaded: true, ok: false };
          rawLoadedMap.set(fontId, rec);
          return rec;
        }
      }

      // Custom font stored in IndexedDB
      if (!window.FocusDB || !FocusDB.getCustomFont) {
        return { id: 'roboto', family: 'Roboto', sources: [], loaded: true, ok: false };
      }
      const row = await FocusDB.getCustomFont(fontId);
      if (!row || !row.buffer) {
        const rec = { id: fontId, family: 'Roboto', sources: [], loaded: true, ok: false };
        rawLoadedMap.set(fontId, rec);
        return rec;
      }

      let blobUrl = customBlobUrls.get(fontId);
      if (!blobUrl) {
        const blob = new Blob([row.buffer], { type: getMimeForExt(row.ext) });
        blobUrl = URL.createObjectURL(blob);
        customBlobUrls.set(fontId, blobUrl);
      }

      const fam = rawFamilyName(fontId);
      const format = getFormatHint(row.ext);
      const sources = [{ url: blobUrl, weight: '100 900', format }];
      try {
        const face = new FontFace(fam, `url("${blobUrl}") format("${format}")`, {
          weight: '100 900',
          style: 'normal',
          display: 'swap'
        });
        const loaded = await face.load();
        document.fonts.add(loaded);
        const rec = { id: fontId, family: fam, sources, loaded: true, ok: true, isCustom: true };
        rawLoadedMap.set(fontId, rec);
        return rec;
      } catch (err) {
        console.warn('[FocusFonts] Failed loading custom font', fontId, err);
        const rec = { id: fontId, family: 'Roboto', sources: [], loaded: true, ok: false };
        rawLoadedMap.set(fontId, rec);
        return rec;
      }
    })();

    rawLoadedMap.set(fontId, { id: fontId, loaded: false, promise: loadPromise, sources: [] });
    return loadPromise;
  }

  function observePreviews(rootEl) {
    if (!rootEl) return;
    const targets = rootEl.querySelectorAll('[data-lazy-fonts]');
    if (!targets.length) return;

    const loadEl = (el) => {
      const raw = el.dataset.lazyFonts || '';
      if (!raw) return;
      const ids = raw.split(',');
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i].trim();
        if (id && id !== 'roboto' && !rawLoadedMap.has(id)) {
          ensureFontLoaded(id).catch(() => {});
        }
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach(loadEl);
      return;
    }

    if (!previewObserver) {
      previewObserver = new IntersectionObserver((entries, obs) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          loadEl(entry.target);
          obs.unobserve(entry.target);
        }
      }, { root: null, rootMargin: '120px' });
    }

    targets.forEach((el) => {
      if (el.dataset.lazyObserved === '1') return;
      el.dataset.lazyObserved = '1';
      previewObserver.observe(el);
    });
  }

  function disconnectPreviewObserver() {
    if (previewObserver) {
      previewObserver.disconnect();
      previewObserver = null;
    }
  }

  function measureMetrics(fontId, family) {
    if (fontId === 'roboto') {
      return { sizeAdjustPct: 100, ascentOverridePct: 93, descentOverridePct: 24 };
    }
    if (metricsCache.has(fontId)) return metricsCache.get(fontId);

    const ctx = getCtx();
    const refStr = 'Hamburgefonstiv 0123456789';
    ctx.font = `400 100px "Roboto", sans-serif`;
    const refM = ctx.measureText(refStr);
    const refCap = Math.max(1, refM.actualBoundingBoxAscent || 71);
    const refW = Math.max(1, refM.width || 1000);

    ctx.font = `400 100px "${family}", "Roboto", sans-serif`;
    const tgtM = ctx.measureText(refStr);
    const tgtCap = Math.max(1, tgtM.actualBoundingBoxAscent || refCap);
    const tgtDesc = Math.max(0, tgtM.actualBoundingBoxDescent || 22);
    const tgtW = Math.max(1, tgtM.width || refW);

    const widthRatio = refW / tgtW;
    const capHeightRatio = refCap / tgtCap;
    const sizeAdjustPct = clamp(Math.round((0.65 * capHeightRatio + 0.35 * widthRatio) * 100), 86, 112);

    const ascentOverridePct = clamp(Math.round(tgtCap * (100 / Math.max(50, tgtCap + tgtDesc)) * 1.18), 85, 104);
    const descentOverridePct = clamp(Math.round(tgtDesc), 18, 28);

    const res = { sizeAdjustPct, ascentOverridePct, descentOverridePct };
    metricsCache.set(fontId, res);
    return res;
  }

  // Real DOM OpenType `tnum` measurement across digits 0–9 at 100px.
  async function detectTimerTabular(aliasFamily, rawFamily, cacheKey) {
    if (digitCache.has(cacheKey)) return digitCache.get(cacheKey);

    const fontStack = aliasFamily && aliasFamily !== 'Roboto'
      ? `'${aliasFamily}', '${rawFamily}', 'Roboto', sans-serif`
      : `'Roboto', -apple-system, sans-serif`;

    const span = getMeasureSpan();
    span.style.fontFamily = fontStack;
    span.textContent = '0';
    // Force browser to fetch & activate the alias @font-face (with size-adjust & tnum)
    if (document.fonts && document.fonts.load) {
      try {
        await document.fonts.load(`400 100px "${aliasFamily || 'Roboto'}"`, '0123456789');
      } catch (_) {}
    }
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    } catch (_) {}

    let minW = Infinity;
    let maxW = 0;
    for (let d = 0; d <= 9; d++) {
      span.textContent = String(d);
      const w = span.getBoundingClientRect().width;
      if (w > 0) {
        if (w < minW) minW = w;
        if (w > maxW) maxW = w;
      }
    }
    span.textContent = '';

    if (!Number.isFinite(minW) || maxW <= 0) {
      return { nonTabular: false, widthEm: 0.6, diff: 0, minW: 0, maxW: 0 };
    }

    const diff = maxW - minW;
    const nonTabular = diff > 1.2;
    const widthEm = Number((maxW / 100).toFixed(3));
    const res = {
      nonTabular,
      widthEm,
      diff: Number(diff.toFixed(2)),
      minW: Number(minW.toFixed(2)),
      maxW: Number(maxW.toFixed(2))
    };
    digitCache.set(cacheKey, res);
    return res;
  }

  function buildFaceRule(aliasFamily, sources, metrics, autoCalibrate) {
    if (!sources || !sources.length) return '';
    return sources.map((s) => {
      const metricLines = autoCalibrate
        ? `size-adjust: ${metrics.sizeAdjustPct}%; ascent-override: ${metrics.ascentOverridePct}%; descent-override: ${metrics.descentOverridePct}%; line-gap-override: 0%;`
        : '';
      return `@font-face { font-family: '${aliasFamily}'; src: url('${s.url}') format('${s.format}'); font-weight: ${s.weight}; font-style: normal; font-display: swap; ${metricLines} }`;
    }).join('\n');
  }

  function applyScaleVars(typo) {
    const root = document.documentElement;
    root.style.setProperty('--ui-font-scale', String(typo.uiScale));
    root.style.setProperty('--timer-font-scale', String(typo.timerScale));
    root.style.setProperty('--ui-letter-spacing', `${typo.letterSpacing}em`);
  }

  async function applyTypography(rawTypo, opts = {}) {
    const typo = normalizeTypography(rawTypo);
    applyScaleVars(typo);

    const uiTargetId = typo.uiFontId || 'roboto';
    const timerTargetId = typo.matchUiForTimer ? uiTargetId : (typo.timerFontId || 'roboto');

    // Startup/switch invariant: load ONLY the 1–2 currently active fonts
    const [uiRec, timerRec] = await Promise.all([
      ensureFontLoaded(uiTargetId),
      timerTargetId === uiTargetId ? null : ensureFontLoaded(timerTargetId)
    ]);
    const resolvedUi = uiRec && uiRec.ok ? uiRec : { id: 'roboto', family: 'Roboto', sources: [], ok: true };
    const resolvedTimer = timerTargetId === uiTargetId
      ? resolvedUi
      : (timerRec && timerRec.ok ? timerRec : { id: 'roboto', family: 'Roboto', sources: [], ok: true });

    const uiMetrics = measureMetrics(resolvedUi.id, resolvedUi.family);
    const timerMetrics = resolvedTimer.id === resolvedUi.id
      ? uiMetrics
      : measureMetrics(resolvedTimer.id, resolvedTimer.family);

    const cssBlocks = [];
    if (resolvedUi.id !== 'roboto') {
      cssBlocks.push(buildFaceRule('FocusUI', resolvedUi.sources, uiMetrics, typo.autoCalibrate));
    }
    if (!typo.matchUiForTimer && resolvedTimer.id !== 'roboto') {
      cssBlocks.push(buildFaceRule('FocusTimer', resolvedTimer.sources, timerMetrics, typo.autoCalibrate));
    }
    const nextCss = cssBlocks.filter(Boolean).join('\n');
    if (nextCss !== lastDynamicCss) {
      getDynamicStyleEl().textContent = nextCss;
      lastDynamicCss = nextCss;
    }

    const root = document.documentElement;
    const uiStack = resolvedUi.id === 'roboto'
      ? `'Roboto', 'sans-serif-light', -apple-system, sans-serif`
      : `'FocusUI', 'Roboto', -apple-system, sans-serif`;
    const timerStack = typo.matchUiForTimer
      ? uiStack
      : (resolvedTimer.id === 'roboto'
        ? `'Roboto', 'sans-serif-light', -apple-system, sans-serif`
        : `'FocusTimer', 'Roboto', sans-serif`);

    root.style.setProperty('--font-ui', uiStack);
    root.style.setProperty('--font', uiStack);
    root.style.setProperty('--font-timer', timerStack);

    // Measure digits on the resolved active Timer font via real DOM tnum span
    const activeTimerAlias = typo.matchUiForTimer
      ? (resolvedUi.id === 'roboto' ? 'Roboto' : 'FocusUI')
      : (resolvedTimer.id === 'roboto' ? 'Roboto' : 'FocusTimer');
    const cacheKey = `${resolvedTimer.id}:${activeTimerAlias}:${typo.autoCalibrate ? timerMetrics.sizeAdjustPct : 100}`;
    const dInfo = await detectTimerTabular(activeTimerAlias, resolvedTimer.family, cacheKey);

    lastAppliedUiId = resolvedUi.id;
    lastAppliedTimerId = resolvedTimer.id;
    lastTimerNonTabular = dInfo.nonTabular;
    lastTimerDiff = dInfo.diff;

    root.dataset.timerNonTabular = dInfo.nonTabular ? 'true' : 'false';
    if (dInfo.nonTabular) {
      root.style.setProperty('--timer-digit-width', `${dInfo.widthEm.toFixed(3)}em`);
    } else {
      root.style.setProperty('--timer-digit-width', '0.6em');
    }

    if (opts.onAfterApply && typeof opts.onAfterApply === 'function') {
      requestAnimationFrame(() => opts.onAfterApply());
    }

    return {
      appliedUiId: resolvedUi.id,
      appliedTimerId: resolvedTimer.id,
      fallbackUi: resolvedUi.id !== uiTargetId,
      fallbackTimer: resolvedTimer.id !== timerTargetId,
      uiMetrics,
      timerMetrics,
      digitInfo: dInfo,
      typography: typo
    };
  }

  // Unified zero-jitter timer renderer used by ALL countdowns, clocks & previews.
  // Plain textContent for native tabular-nums fonts; exact-width .t-digit spans for proportional fonts.
  function renderTimerText(el, str) {
    if (!el) return;
    const text = String(str == null ? '' : str);
    const nonTab = document.documentElement.dataset.timerNonTabular === 'true';

    if (!nonTab) {
      if (el.dataset.nonTabMode === '1' || el.textContent !== text) {
        el.dataset.nonTabMode = '0';
        el.textContent = text;
      }
      return;
    }

    const needRebuild = el.dataset.nonTabMode !== '1' || el.childNodes.length !== text.length;
    if (needRebuild) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const span = document.createElement('span');
        const isDigit = ch >= '0' && ch <= '9';
        span.className = isDigit ? 't-digit' : 't-sep';
        span.textContent = ch;
        frag.appendChild(span);
      }
      el.textContent = '';
      el.appendChild(frag);
      el.dataset.nonTabMode = '1';
      return;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const node = el.childNodes[i];
      if (node.textContent !== ch) node.textContent = ch;
      const desiredCls = (ch >= '0' && ch <= '9') ? 't-digit' : 't-sep';
      if (node.className !== desiredCls) node.className = desiredCls;
    }
  }

  async function importFontFile(file) {
    if (!file) throw new Error('No file selected');
    const nameRaw = String(file.name || 'custom-font');
    const match = /\.(ttf|otf|woff2)$/i.exec(nameRaw);
    if (!match) {
      throw new Error('Unsupported format. Use .ttf, .otf, or .woff2.');
    }
    const ext = match[1].toLowerCase();
    const buffer = await file.arrayBuffer();
    if (!buffer || buffer.byteLength < 12) {
      throw new Error('Font file is empty or corrupted.');
    }

    let testFace = null;
    try {
      testFace = new FontFace('TestFont', buffer.slice(0));
      await testFace.load();
    } catch (_) {
      throw new Error('Invalid or corrupted font file.');
    }

    const baseName = nameRaw
      .replace(/\.(ttf|otf|woff2)$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 36) || 'Custom Font';

    const record = {
      id: `cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: baseName,
      fileName: nameRaw,
      ext,
      buffer,
      sizeBytes: buffer.byteLength,
      createdAt: Date.now()
    };

    if (window.FocusDB && FocusDB.putCustomFont) {
      await FocusDB.putCustomFont(record);
    }
    await refreshCustomFontsMeta();
    return {
      id: record.id,
      name: record.name,
      fileName: record.fileName,
      ext: record.ext,
      sizeBytes: record.sizeBytes,
      createdAt: record.createdAt
    };
  }

  async function deleteCustomFont(fontId) {
    if (!fontId) return;
    if (window.FocusDB && FocusDB.delCustomFont) {
      await FocusDB.delCustomFont(fontId);
    }
    const url = customBlobUrls.get(fontId);
    if (url) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      customBlobUrls.delete(fontId);
    }
    rawLoadedMap.delete(fontId);
    metricsCache.delete(fontId);
    for (const key of Array.from(digitCache.keys())) {
      if (key.startsWith(`${fontId}:`)) digitCache.delete(key);
    }
    await refreshCustomFontsMeta();
  }

  function getSummaryLabel(rawTypo) {
    const typo = normalizeTypography(rawTypo);
    const uiMeta = getFontMetaById(typo.uiFontId);
    const uiName = uiMeta ? uiMeta.name : 'Roboto';
    if (typo.matchUiForTimer) return `UI: ${uiName} · Timer: Match UI`;
    const tMeta = getFontMetaById(typo.timerFontId);
    const tName = tMeta ? tMeta.name : 'Roboto';
    return `UI: ${uiName} · Timer: ${tName}`;
  }

  function getTimerBadgeInfo() {
    return {
      nonTabular: lastTimerNonTabular,
      diff: lastTimerDiff,
      label: lastTimerNonTabular ? 'Anti-Jitter Active' : 'Native Tabular',
      uiId: lastAppliedUiId,
      timerId: lastAppliedTimerId
    };
  }

  function fmtBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  return {
    DEFAULT_TYPOGRAPHY,
    REMOVED_FONT_IDS,
    GENRES,
    PAIRINGS,
    PRESETS,
    normalizeTypography,
    refreshCustomFontsMeta,
    getCustomFontsMeta,
    getFontMetaById,
    getGenreLabel,
    getAllFonts,
    previewFamilyName,
    ensureFontLoaded,
    observePreviews,
    disconnectPreviewObserver,
    applyTypography,
    renderTimerText,
    importFontFile,
    deleteCustomFont,
    getSummaryLabel,
    getTimerBadgeInfo,
    isTimerNonTabular: () => lastTimerNonTabular,
    fmtBytes
  };
})();

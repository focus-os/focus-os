// Focus OS — Zero-Lag Font Engine, Proportion Calibrator & Zero-Jitter Timer Guard
window.FocusFonts = (() => {
  const DEFAULT_TYPOGRAPHY = {
    uiFontId: 'roboto',
    timerFontId: 'roboto',
    matchUiForTimer: true,
    autoCalibrate: true,
    uiScale: 1.0,
    timerScale: 1.0,
    letterSpacing: 0
  };

  const PRESETS = [
    { id: 'roboto',           name: 'Roboto',           category: 'Sans',  files: [], note: 'Default' },
    { id: 'inter',            name: 'Inter',            category: 'Sans',  files: [{ url: './assets/fonts/inter-var.woff2', weight: '300 700' }] },
    { id: 'poppins',          name: 'Poppins',          category: 'Sans',  files: [{ url: './assets/fonts/poppins-400.woff2', weight: '400' }, { url: './assets/fonts/poppins-500.woff2', weight: '500' }, { url: './assets/fonts/poppins-600.woff2', weight: '600' }] },
    { id: 'montserrat',       name: 'Montserrat',       category: 'Sans',  files: [{ url: './assets/fonts/montserrat-var.woff2', weight: '300 700' }] },
    { id: 'dm-sans',          name: 'DM Sans',          category: 'Sans',  files: [{ url: './assets/fonts/dm-sans-var.woff2', weight: '300 700' }] },
    { id: 'space-grotesk',    name: 'Space Grotesk',    category: 'Sans',  files: [{ url: './assets/fonts/space-grotesk-var.woff2', weight: '300 700' }] },
    { id: 'outfit',           name: 'Outfit',           category: 'Sans',  files: [{ url: './assets/fonts/outfit-var.woff2', weight: '300 700' }] },
    { id: 'jetbrains-mono',   name: 'JetBrains Mono',   category: 'Mono',  files: [{ url: './assets/fonts/jetbrains-mono-var.woff2', weight: '300 700' }] },
    { id: 'ibm-plex-mono',    name: 'IBM Plex Mono',    category: 'Mono',  files: [{ url: './assets/fonts/ibm-plex-mono-400.woff2', weight: '400' }, { url: './assets/fonts/ibm-plex-mono-500.woff2', weight: '500' }] },
    { id: 'playfair-display', name: 'Playfair Display', category: 'Serif', files: [{ url: './assets/fonts/playfair-display-var.woff2', weight: '400 700' }] }
  ];

  // In-memory caches for zero-lag synchronous switching
  const rawLoadedMap = new Map();     // fontId -> { family, loaded: bool, sources: [{url, weight, format}] }
  const customBlobUrls = new Map();   // fontId -> objectURL
  const metricsCache = new Map();     // fontId -> { sizeAdjustPct, ascentOverridePct, descentOverridePct }
  const digitCache = new Map();       // cacheKey -> { nonTabular, widthEm, diff }
  let customMetaList = [];            // [{ id, name, fileName, ext, sizeBytes, createdAt }]
  let previewInjected = false;
  let lastDynamicCss = '';
  let lastAppliedUiId = 'roboto';
  let lastAppliedTimerId = 'roboto';
  let lastTimerNonTabular = false;
  let lastTimerDiff = 0;

  let measureCanvas = null;
  function getCtx() {
    if (!measureCanvas) {
      measureCanvas = document.createElement('canvas');
      measureCanvas.width = 1600;
      measureCanvas.height = 240;
    }
    return measureCanvas.getContext('2d');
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
    return {
      uiFontId: typeof src.uiFontId === 'string' && src.uiFontId ? src.uiFontId : 'roboto',
      timerFontId: typeof src.timerFontId === 'string' && src.timerFontId ? src.timerFontId : 'roboto',
      matchUiForTimer: src.matchUiForTimer !== false,
      autoCalibrate: src.autoCalibrate !== false,
      uiScale: Math.round(uiScale * 100) / 100,
      timerScale: Math.round(timerScale * 100) / 100,
      letterSpacing: Math.round(letterSpacing * 1000) / 1000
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

  function getFontMetaById(fontId) {
    const p = getPreset(fontId);
    if (p) return { ...p, isCustom: false };
    const c = customMetaList.find((x) => x.id === fontId);
    if (c) {
      return {
        id: c.id,
        name: c.name,
        category: 'Custom',
        ext: c.ext,
        fileName: c.fileName,
        sizeBytes: c.sizeBytes,
        isCustom: true
      };
    }
    return null;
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

  function getPreviewStyleEl() {
    let el = document.getElementById('focus-preview-fonts');
    if (!el) {
      el = document.createElement('style');
      el.id = 'focus-preview-fonts';
      document.head.appendChild(el);
    }
    return el;
  }

  function rawFamilyName(fontId) {
    return `FocusRaw_${fontId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  }

  function previewFamilyName(fontId) {
    if (fontId === 'roboto') return `'Roboto', -apple-system, sans-serif`;
    return `'${rawFamilyName(fontId)}', 'Roboto', -apple-system, sans-serif`;
  }

  async function ensureFontLoaded(fontId) {
    if (!fontId || fontId === 'roboto') {
      return { id: 'roboto', family: 'Roboto', sources: [], ok: true };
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
        return { id: 'roboto', family: 'Roboto', sources: [], ok: false };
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

  // Register lightweight @font-face rules for preview tiles inside Typography sub-page
  async function registerPreviewFaces() {
    if (!previewInjected) {
      previewInjected = true;
      const rules = [];
      for (const p of PRESETS) {
        if (!p.files.length) continue;
        const fam = rawFamilyName(p.id);
        for (const f of p.files) {
          rules.push(
            `@font-face { font-family: '${fam}'; src: url('${f.url}') format('woff2'); font-weight: ${f.weight}; font-style: normal; font-display: swap; }`
          );
        }
      }
      getPreviewStyleEl().textContent = rules.join('\n');
    }
    // Warm custom font object URLs so custom preview tiles render immediately
    for (const c of customMetaList) {
      if (!rawLoadedMap.has(c.id)) {
        ensureFontLoaded(c.id).catch(() => {});
      }
    }
    // Trigger background load for presets (no blocking)
    for (const p of PRESETS) {
      if (p.id !== 'roboto' && !rawLoadedMap.has(p.id)) {
        ensureFontLoaded(p.id).catch(() => {});
      }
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

  function measureTimerDigits(fontId, family, autoCalibrate, sizeAdjustPct) {
    const cacheKey = `${fontId}:${autoCalibrate ? sizeAdjustPct : 100}`;
    if (digitCache.has(cacheKey)) return digitCache.get(cacheKey);

    const ctx = getCtx();
    // Measure at 100px with the actual loaded raw family (then adjust proportionally if calibrated)
    const scale = autoCalibrate ? sizeAdjustPct / 100 : 1;
    ctx.font = `400 100px "${family}", "Roboto", sans-serif`;
    let minW = Infinity;
    let maxW = 0;
    for (let d = 0; d <= 9; d++) {
      const w = ctx.measureText(String(d)).width * scale;
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
    }
    const diff = maxW - minW;
    const nonTabular = diff > 1.5;
    const widthEm = Number((maxW / 100 + 0.02).toFixed(3));
    const res = { nonTabular, widthEm, diff: Number(diff.toFixed(2)), minW, maxW };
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
        : `'FocusTimer', 'Roboto', monospace`);

    root.style.setProperty('--font-ui', uiStack);
    root.style.setProperty('--font', uiStack);
    root.style.setProperty('--font-timer', timerStack);

    // Measure digits on the resolved active Timer font for anti-jitter guard
    const dInfo = measureTimerDigits(resolvedTimer.id, resolvedTimer.family, typo.autoCalibrate, timerMetrics.sizeAdjustPct);
    lastAppliedUiId = resolvedUi.id;
    lastAppliedTimerId = resolvedTimer.id;
    lastTimerNonTabular = dInfo.nonTabular;
    lastTimerDiff = dInfo.diff;

    root.dataset.timerNonTabular = dInfo.nonTabular ? 'true' : 'false';
    if (dInfo.nonTabular) {
      root.style.setProperty('--timer-digit-width', `${dInfo.widthEm.toFixed(3)}em`);
    } else {
      root.style.setProperty('--timer-digit-width', '0.62em');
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

  // Zero-jitter timer text renderer: plain textContent for tabular fonts,
  // fixed-width per-digit spans updated in-place for non-tabular fonts.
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

    // Validate by loading into a temporary FontFace before saving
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
      label: lastTimerNonTabular ? 'Anti-Jitter Active' : 'Tabular',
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
    PRESETS,
    normalizeTypography,
    refreshCustomFontsMeta,
    getCustomFontsMeta,
    getFontMetaById,
    previewFamilyName,
    registerPreviewFaces,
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

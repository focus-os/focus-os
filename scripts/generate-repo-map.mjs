import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUTPUT_FILE = path.join(ROOT, 'REPO_MAP.md');

const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'www',
  'android/build',
  'android/.gradle',
  'android/app/build'
]);

const EXCLUDED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'REPO_MAP.md'
]);

const EXCLUDED_EXTS = new Set([
  '.webp',
  '.png',
  '.jpg',
  '.mp3',
  '.ogg',
  '.wav',
  '.ttf',
  '.woff',
  '.woff2',
  '.apk',
  '.keystore',
  // Additional binary assets present in this repo
  '.opus',
  '.jar'
]);

const CODE_STYLE_EXTS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.css',
  '.scss',
  '.html',
  '.java',
  '.kt',
  '.py',
  '.xml',
  '.gradle'
]);

const SYMBOL_EXTS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.java',
  '.kt',
  '.py'
]);

const LARGE_THRESHOLD = 400;
const SECTION_INDEX_EXTS = new Set(['.css', '.js', '.html']);
const SECTION_INDEX_THRESHOLD = 1000;
const MIN_DIVIDERS_BEFORE_FALLBACK = 4;
const MAX_DIVIDER_SECTIONS = 32;
const MAX_FALLBACK_ANCHORS = 18;
const MAX_LABEL_LEN = 28;

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function shouldExcludeDir(relPosix, name) {
  if (EXCLUDED_DIRS.has(name) || EXCLUDED_DIRS.has(relPosix)) return true;
  return false;
}

function shouldExcludeFile(relPosix, name) {
  if (EXCLUDED_FILES.has(name) || EXCLUDED_FILES.has(relPosix)) return true;
  const ext = path.extname(name).toLowerCase();
  if (EXCLUDED_EXTS.has(ext)) return true;
  return false;
}

function walkRepo(dir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPosix = toPosix(path.relative(ROOT, fullPath));

    if (entry.isDirectory()) {
      if (shouldExcludeDir(relPosix, entry.name)) continue;
      walkRepo(fullPath, results);
    } else if (entry.isFile()) {
      if (shouldExcludeFile(relPosix, entry.name)) continue;
      results.push({ fullPath, relPosix, name: entry.name, ext: path.extname(entry.name).toLowerCase() });
    }
  }
  return results;
}

function countLines(text) {
  if (text.length === 0) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  if (text.endsWith('\n')) count--;
  return count;
}

function uniqueAdd(list, seen, value) {
  if (!value || seen.has(value)) return;
  seen.add(value);
  list.push(value);
}

function extractSymbols(file, text) {
  const list = [];
  const seen = new Set();
  const { ext } = file;

  if (ext === '.java' || ext === '.kt') {
    for (const m of text.matchAll(/\b(?:public|internal)?\s*(?:final\s+|abstract\s+|data\s+)?(?:class|interface|enum)\s+([A-Za-z_]\w*)/g)) {
      uniqueAdd(list, seen, m[1]);
    }
    for (const m of text.matchAll(/@CapacitorPlugin\(\s*name\s*=\s*"([^"]+)"/g)) {
      uniqueAdd(list, seen, `plugin:${m[1]}`);
    }
    for (const m of text.matchAll(/@PluginMethod(?:\([^)]*\))?\s*(?:public\s+|fun\s+)?(?:\w+\s+)?([A-Za-z_]\w*)\s*\(/g)) {
      uniqueAdd(list, seen, m[1]);
    }
    if (list.length <= 2) {
      for (const m of text.matchAll(/^\s{2,8}(?:public|override)\s+(?:static\s+)?(?:synchronized\s+)?(?:void|boolean|int|long|String|[\w<>[\]]+)\s+([A-Za-z_]\w*)\s*\(/gm)) {
        if (!['onCreate', 'onDestroy', 'onStartCommand', 'onBind', 'onReceive', 'equals', 'hashCode', 'toString'].includes(m[1])) {
          uniqueAdd(list, seen, m[1]);
        }
      }
    }
  } else if (ext === '.py') {
    for (const m of text.matchAll(/^class\s+([A-Za-z_]\w*)\b/gm)) {
      uniqueAdd(list, seen, `class ${m[1]}`);
    }
    for (const m of text.matchAll(/^def\s+([A-Za-z_]\w*)\s*\(/gm)) {
      uniqueAdd(list, seen, m[1]);
    }
  } else {
    // JS / MJS / TS / JSX / TSX
    for (const m of text.matchAll(/^\s*(?:window|root|globalThis)\.([A-Za-z_]\w*)\s*=/gm)) {
      if (m[1] !== 'location' && m[1] !== 'document') {
        uniqueAdd(list, seen, `${m[1]}`);
      }
    }
    for (const m of text.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_]\w*)/gm)) {
      uniqueAdd(list, seen, m[1]);
    }
    for (const m of text.matchAll(/^(?:async\s+)?function\s+([A-Za-z_]\w*)\s*\(/gm)) {
      uniqueAdd(list, seen, m[1]);
    }
    for (const m of text.matchAll(/^class\s+([A-Za-z_]\w*)\b/gm)) {
      uniqueAdd(list, seen, m[1]);
    }
    for (const m of text.matchAll(/^const\s+([A-Z][A-Z0-9_]{2,})\b/gm)) {
      uniqueAdd(list, seen, m[1]);
    }
    // Fallback for IIFE-wrapped vanilla JS modules: extract 2-space indented functions & trailing return API
    if (list.length <= 2) {
      const jsKeywords = new Set(['if', 'else', 'for', 'while', 'switch', 'return', 'const', 'let', 'var', 'true', 'false', 'null']);
      for (const m of text.matchAll(/^  (?:async\s+)?function\s+([A-Za-z_]\w*)\s*\(/gm)) {
        uniqueAdd(list, seen, m[1]);
      }
      const apiMatch = text.match(/^  return\s*\{([\s\S]{1,1200}?)\n  \};\s*\n\}\)\(\)/m);
      if (apiMatch) {
        for (const m of apiMatch[1].matchAll(/^\s{4}([A-Za-z_]\w*)\s*(?:,|\(|:)/gm)) {
          if (!jsKeywords.has(m[1])) uniqueAdd(list, seen, m[1]);
        }
      }
    }
  }

  return list;
}

function summarizeList(items, limit = 8) {
  if (items.length <= limit) return items.join(', ');
  return `${items.slice(0, limit).join(', ')} (+${items.length - limit} more)`;
}

function summarizeCssVars(vars) {
  const prefixes = new Map();
  for (const v of vars) {
    const parts = v.slice(2).split('-');
    const key = parts.length > 1 ? `--${parts[0]}-*` : v;
    prefixes.set(key, (prefixes.get(key) || 0) + 1);
  }
  const grouped = [...prefixes.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, count]) => (count > 1 ? `${k}(${count})` : k));
  return `${vars.length} vars: ${summarizeList(grouped, 12)}`;
}

function extractAnchors(fileRecords) {
  const cssAnchors = [];
  const storageAnchors = [];
  const backupAnchors = [];
  const bridgeAnchors = [];
  const nativeServices = [];
  let configPlugins = [];

  const javaStringConsts = new Map();
  for (const { relPosix, ext, text } of fileRecords) {
    if (ext !== '.java' && ext !== '.kt') continue;
    const cls = path.basename(relPosix, ext);
    for (const m of text.matchAll(/(?:static\s+final\s+String|const\s+val)\s+([A-Z0-9_]+)\s*=\s*"([^"]+)"/g)) {
      javaStringConsts.set(m[1], m[2]);
      javaStringConsts.set(`${cls}.${m[1]}`, m[2]);
    }
  }

  for (const { relPosix, ext, text } of fileRecords) {
    if (relPosix === 'scripts/generate-repo-map.mjs') continue;

    // 1. CSS custom properties defined
    if (ext === '.css' || ext === '.scss' || ext === '.html') {
      const cssVars = [...new Set([...text.matchAll(/(--[a-z][a-z0-9-]*)\s*:/g)].map((m) => m[1]))];
      if (cssVars.length > 0) {
        cssAnchors.push(`- \`${relPosix}\`: ${summarizeCssVars(cssVars)}`);
      }
    }

    // 2. localStorage / IndexedDB / SharedPreferences / backup keys
    if (SYMBOL_EXTS.has(ext) || ext === '.html') {
      const constStrings = new Map();
      for (const m of text.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*['"`]([^'"`]+)['"`]/g)) {
        constStrings.set(m[1], m[2]);
      }

      const lsKeys = new Set();
      for (const m of text.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*(['"`])([^'"`]+)\1/g)) {
        lsKeys.add(m[2]);
      }
      for (const m of text.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(\s*([A-Z][A-Z0-9_]*)\b/g)) {
        lsKeys.add(constStrings.get(m[1]) || m[1]);
      }

      const idbStores = [...new Set([...text.matchAll(/createObjectStore\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]))];
      const dbNameMatch = text.match(/\bconst\s+DB_NAME\s*=\s*['"`]([^'"`]+)['"`]/);
      const dbVerMatch = text.match(/\bconst\s+DB_VERSION\s*=\s*(\d+)/);

      const prefs = [...new Set([...text.matchAll(/getSharedPreferences\(\s*([^,\s)]+)/g)].map((m) => {
        const raw = m[1].replace(/^['"`]|['"`]$/g, '');
        return javaStringConsts.get(raw) || constStrings.get(raw) || raw;
      }))];

      const parts = [];
      if (lsKeys.size > 0) parts.push(`localStorage: ${[...lsKeys].join(', ')}`);
      if (dbNameMatch) {
        const ver = dbVerMatch ? ` v${dbVerMatch[1]}` : '';
        parts.push(`IndexedDB \`${dbNameMatch[1]}\`${ver}`);
      }
      if (idbStores.length > 0) parts.push(`stores: ${idbStores.join(', ')}`);
      if (prefs.length > 0) parts.push(`SharedPreferences: ${prefs.join(', ')}`);
      if (parts.length > 0) storageAnchors.push(`- \`${relPosix}\`: ${parts.join('; ')}`);

      // Backup payload shape (e.g., exportAll())
      const exportMatch = text.match(/\bexportAll\s*\(\)\s*\{[\s\S]{0,600}?return\s*\{([^}]+)\}/);
      if (exportMatch) {
        const keys = [...new Set([...exportMatch[1].matchAll(/\b([a-zA-Z_]\w*)\b(?=\s*(?:,|:|$))/g)].map((m) => m[1]))]
          .filter((k) => !['version', 'exportedAt', 'true', 'false'].includes(k));
        if (keys.length > 0) {
          backupAnchors.push(`- \`${relPosix}\` (\`exportAll\`): ${keys.join(', ')}`);
        }
      }
    }

    // 3. Capacitor & native plugin hooks
    if (relPosix === 'capacitor.config.json') {
      try {
        const cfg = JSON.parse(text);
        if (cfg.plugins && typeof cfg.plugins === 'object') {
          configPlugins = Object.keys(cfg.plugins);
        }
      } catch {
        // Ignore invalid JSON during scan
      }
    } else if (SYMBOL_EXTS.has(ext)) {
      const jsPlugins = [...new Set([
        ...[...text.matchAll(/(?:Capacitor\.Plugins\.|Plugins\.)([A-Za-z_]\w*)/g)].map((m) => m[1]),
        ...[...text.matchAll(/registerPlugin\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1])
      ])];
      const nativeGuard = /isNativePlatform\(\)/.test(text);

      const capPluginNames = [...new Set([...text.matchAll(/@CapacitorPlugin\(\s*name\s*=\s*"([^"]+)"/g)].map((m) => m[1]))];
      const capMethods = [...new Set([...text.matchAll(/@PluginMethod(?:\([^)]*\))?\s*(?:public\s+|fun\s+)?(?:\w+\s+)?([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]))];
      const registeredClasses = [...new Set([...text.matchAll(/registerPlugin\(\s*([A-Za-z_]\w*)\.class\s*\)/g)].map((m) => m[1]))];
      const androidComp = text.match(/class\s+([A-Za-z_]\w*)\s+extends\s+(MediaSessionService|Service|BroadcastReceiver|BridgeActivity)\b/);

      if (jsPlugins.length > 0) {
        bridgeAnchors.push(`- \`${relPosix}\`: uses ${jsPlugins.join(', ')}${nativeGuard ? ' (guarded)' : ''}`);
      } else if (capPluginNames.length > 0) {
        bridgeAnchors.push(`- \`${relPosix}\`: \`${capPluginNames.join(', ')}\` (${summarizeList(capMethods, 8)})`);
      } else if (registeredClasses.length > 0) {
        bridgeAnchors.push(`- \`${relPosix}\`: registers ${registeredClasses.join(', ')}`);
      } else if (androidComp && androidComp[2] !== 'BridgeActivity') {
        nativeServices.push(`\`${relPosix}\` (${androidComp[2]})`);
      }
    }
  }

  const lines = [];
  if (cssAnchors.length > 0) lines.push('**CSS Custom Properties:**', ...cssAnchors);
  if (storageAnchors.length > 0) lines.push('**Storage Keys:**', ...storageAnchors);
  if (backupAnchors.length > 0) lines.push('**Backup Keys:**', ...backupAnchors);
  if (bridgeAnchors.length > 0 || configPlugins.length > 0 || nativeServices.length > 0) {
    lines.push('**Capacitor & Native Hooks:**');
    if (configPlugins.length > 0) lines.push(`- \`capacitor.config.json\`: plugins ${configPlugins.join(', ')}`);
    lines.push(...bridgeAnchors);
    if (nativeServices.length > 0) lines.push(`- Services/Receivers: ${nativeServices.join(', ')}`);
  }
  return lines;
}

const RULE_LINE_RE = /^[=\-─━═*#_~·•]{4,}$/;
const STRONG_RULE_RE = /[=═━*#]/;
const NOISE_LABEL_RE = /^(?:eslint|prettier|stylelint|tslint|jshint|@ts-|TODO|FIXME|HACK|XXX|NOTE|BUG|WARNING|CAUTION|https?:|file:|copyright|license|doctype)/i;

function cleanSectionLabel(raw, maxLen = MAX_LABEL_LEN) {
  if (!raw) return '';
  let s = raw
    .replace(/<!--|-->|\/\*|\*\//g, ' ')
    .replace(/\|/g, '/')
    .replace(/`/g, '')
    .replace(/^[\s=\-─━═*#_~·•+:;,.]+/, '')
    .replace(/[\s=\-─━═*#_~·•:;,.]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return '';
  if ((s.match(/[A-Za-z0-9]/g) || []).length < 2) return '';
  if (NOISE_LABEL_RE.test(s)) return '';

  if (s.length > maxLen) {
    let cut = s.slice(0, maxLen - 1);
    const spaceIdx = cut.lastIndexOf(' ');
    if (spaceIdx >= maxLen - 10) cut = cut.slice(0, spaceIdx);
    s = `${cut.replace(/[\s,;:.\-\/&]+$/, '')}…`;
  }
  return s;
}

function isAllCapsHeader(raw) {
  const s = raw.trim();
  if (s.length < 4 || s.length > 56) return false;
  if (/[a-z]/.test(s)) return false;
  if ((s.match(/[A-Z]/g) || []).length < 3) return false;
  return /^[A-Z0-9][A-Z0-9 &/(),'\-:+]+$/.test(s);
}

function classifySingleLineComment(inner) {
  const t = inner.trim();
  if (!t || RULE_LINE_RE.test(t)) return null;

  // Framed with strong rule chars (e.g. === Title ===, *** Title ***)
  let m = t.match(/^[=═━*#]{2,}\s*(.+?)\s*[=═━*#]{2,}$/);
  if (m) {
    const label = cleanSectionLabel(m[1]);
    return label ? { label, tier: 1 } : null;
  }
  // Leading strong rule chars (e.g. === Title)
  m = t.match(/^[=═━*#]{3,}\s+(.+)$/);
  if (m) {
    const label = cleanSectionLabel(m[1]);
    return label ? { label, tier: 1 } : null;
  }
  // Framed with dash/box rule chars (e.g. --- Title ---, ── Title ──)
  m = t.match(/^[\-─]{2,}\s*(.+?)\s*[\-─]{2,}$/);
  if (m) {
    const label = cleanSectionLabel(m[1]);
    return label ? { label, tier: 2 } : null;
  }
  // Leading dash/box rule chars (e.g. --- Title, ── Title)
  m = t.match(/^[\-─]{3,}\s+(.+)$/);
  if (m) {
    const label = cleanSectionLabel(m[1]);
    return label ? { label, tier: 2 } : null;
  }
  // Numbered major section comment (e.g. 1. Reset & Base)
  m = t.match(/^(\d{1,2}[.)]\s+[A-Za-z][A-Za-z0-9 &/(),'\-:+]{2,48})$/);
  if (m) {
    const label = cleanSectionLabel(m[1]);
    return label ? { label, tier: 2 } : null;
  }
  // Standalone ALL-CAPS section label
  if (isAllCapsHeader(t)) {
    const label = cleanSectionLabel(t);
    return label ? { label, tier: 2 } : null;
  }
  return null;
}

function sampleEvenly(items, maxCount) {
  if (items.length <= maxCount) return items;
  const sampled = [];
  for (let i = 0; i < maxCount; i++) {
    sampled.push(items[Math.floor((i * items.length) / maxCount)]);
  }
  return sampled;
}

function extractDividerSections(ext, lines) {
  const dividers = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];

    if (ext === '.html') {
      const m = rawLine.match(/^\s{0,6}<!--(.*)$/);
      if (!m) continue;
      const rest = m[1];
      const closeIdx = rest.indexOf('-->');
      if (closeIdx !== -1) {
        const inner = rest.slice(0, closeIdx);
        const hit = classifySingleLineComment(inner);
        if (hit) dividers.push({ line: i + 1, ...hit });
      } else {
        const collected = [rest];
        let endIdx = i;
        const limit = Math.min(lines.length, i + 12);
        for (let j = i + 1; j < limit; j++) {
          const lineJ = lines[j];
          const cIdx = lineJ.indexOf('-->');
          if (cIdx !== -1) {
            collected.push(lineJ.slice(0, cIdx));
            endIdx = j;
            break;
          }
          collected.push(lineJ);
          endIdx = j;
        }
        const stripped = collected.map((l) => l.trim()).filter(Boolean);
        const ruleLine = stripped.find((l) => RULE_LINE_RE.test(l));
        if (ruleLine) {
          const titleLine = stripped.find((l) => !RULE_LINE_RE.test(l) && cleanSectionLabel(l));
          if (titleLine) {
            dividers.push({
              line: i + 1,
              label: cleanSectionLabel(titleLine),
              tier: STRONG_RULE_RE.test(ruleLine) ? 1 : 2
            });
          }
        }
        i = endIdx;
      }
      continue;
    }

    // JS single-line banner or divider comments
    if (ext === '.js') {
      const lm = rawLine.match(/^\s{0,4}\/\/(.*)$/);
      if (lm) {
        const body = lm[1].trim();
        if (RULE_LINE_RE.test(body)) {
          if (i + 1 < lines.length) {
            const nextM = lines[i + 1].match(/^\s{0,4}\/\/(.*)$/);
            if (nextM) {
              const nextBody = nextM[1].trim();
              if (!RULE_LINE_RE.test(nextBody)) {
                const label = cleanSectionLabel(nextBody);
                if (label) {
                  dividers.push({
                    line: i + 1,
                    label,
                    tier: STRONG_RULE_RE.test(body) ? 1 : 2
                  });
                }
                i += 1;
                if (i + 1 < lines.length) {
                  const closeM = lines[i + 1].match(/^\s{0,4}\/\/(.*)$/);
                  if (closeM && RULE_LINE_RE.test(closeM[1].trim())) i += 1;
                }
                continue;
              }
            }
          }
          continue;
        }
        const hit = classifySingleLineComment(body);
        if (hit) {
          // Only allow bare ALL-CAPS // comments when preceded by a blank line
          const isExplicit = /^[=═━*#\-─]{2,}/.test(body) || /^\d{1,2}[.)]\s+/.test(body);
          if (isExplicit || i === 0 || lines[i - 1].trim() === '') {
            dividers.push({ line: i + 1, ...hit });
          }
        }
        continue;
      }
    }

    // Block comments for JS and CSS
    const bm = rawLine.match(/^\s{0,4}\/\*(.*)$/);
    if (!bm) continue;
    const rest = bm[1];
    const closeIdx = rest.indexOf('*/');
    if (closeIdx !== -1) {
      const inner = rest.slice(0, closeIdx).replace(/^\*+\s*/, '');
      const hit = classifySingleLineComment(inner);
      if (hit) {
        const isExplicit = /^[=═━*#\-─]{2,}/.test(inner.trim()) || /^\d{1,2}[.)]\s+/.test(inner.trim());
        if (isExplicit || ext === '.css' || i === 0 || lines[i - 1].trim() === '') {
          dividers.push({ line: i + 1, ...hit });
        }
      }
    } else {
      const collected = [rest];
      let endIdx = i;
      const limit = Math.min(lines.length, i + 12);
      for (let j = i + 1; j < limit; j++) {
        const lineJ = lines[j];
        const cIdx = lineJ.indexOf('*/');
        if (cIdx !== -1) {
          collected.push(lineJ.slice(0, cIdx));
          endIdx = j;
          break;
        }
        collected.push(lineJ);
        endIdx = j;
      }
      const stripped = collected
        .map((l) => l.replace(/^\s*\*?\s*/, '').trim())
        .filter(Boolean);
      const ruleLine = stripped.find((l) => RULE_LINE_RE.test(l));
      const startsWithRule = stripped.length > 0 && /^[=═━*#\-─]{3,}/.test(stripped[0]);
      if (ruleLine || startsWithRule) {
        const titleLine = stripped.find((l) => !RULE_LINE_RE.test(l) && !l.startsWith('@') && cleanSectionLabel(l));
        if (titleLine) {
          const ruleSource = ruleLine || stripped[0];
          dividers.push({
            line: i + 1,
            label: cleanSectionLabel(titleLine),
            tier: STRONG_RULE_RE.test(ruleSource) ? 1 : 2
          });
        }
      }
      i = endIdx;
    }
  }

  // Deduplicate adjacent markers within 2 lines (prefer tier 1)
  const deduped = [];
  for (const d of dividers) {
    const prev = deduped[deduped.length - 1];
    if (prev && d.line - prev.line <= 2) {
      if (d.tier < prev.tier) deduped[deduped.length - 1] = d;
      continue;
    }
    deduped.push(d);
  }

  let selected = deduped;
  if (selected.length > MAX_DIVIDER_SECTIONS) {
    const tier1 = selected.filter((d) => d.tier === 1);
    if (tier1.length >= MIN_DIVIDERS_BEFORE_FALLBACK) {
      selected = tier1;
    }
  }
  if (selected.length > MAX_DIVIDER_SECTIONS) {
    selected = sampleEvenly(selected, MAX_DIVIDER_SECTIONS);
  }
  return selected;
}

function extractStructuralAnchors(ext, lines) {
  const anchors = [];
  const pushAnchor = (line, rawLabel) => {
    const label = cleanSectionLabel(rawLabel, 24);
    if (!label) return;
    const prev = anchors[anchors.length - 1];
    if (prev && (prev.line === line || prev.label === label)) return;
    anchors.push({ line, label });
  };

  if (ext === '.js') {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      let m;
      if ((m = l.match(/^\s{0,2}(?:window|root|globalThis)\.([A-Za-z_]\w*)\s*=/))) {
        pushAnchor(i + 1, m[1]);
      } else if ((m = l.match(/^\s{0,2}(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_]\w*)\s*\(/))) {
        pushAnchor(i + 1, `${m[1]}()`);
      } else if ((m = l.match(/^\s{0,2}class\s+([A-Za-z_]\w*)\b/))) {
        pushAnchor(i + 1, `class ${m[1]}`);
      } else if ((m = l.match(/^\s{0,2}(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*(?:async\s+)?(?:\([^)]*\)\s*=>|function\b|\(\s*(?:function|\(\))\s*=>)/))) {
        pushAnchor(i + 1, m[1]);
      } else if ((m = l.match(/^\s{0,2}(?:const|let|var)\s+([A-Z][A-Z0-9_]{2,})\s*=/))) {
        pushAnchor(i + 1, m[1]);
      }
    }
  } else if (ext === '.html') {
    let inScript = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (inScript) {
        if (/<\/script>/i.test(l)) inScript = false;
        continue;
      }
      if (/^\s*<!--/.test(l)) continue;
      if (/<script\b/i.test(l) && !/<\/script>/i.test(l)) {
        const srcM = l.match(/\bsrc=["']([^"']+)["']/i);
        if (srcM) pushAnchor(i + 1, `script:${path.basename(srcM[1].split('?')[0])}`);
        inScript = true;
        continue;
      }
      const tagM = l.match(/^\s{0,10}<(section|main|header|footer|nav|aside|dialog|template|div|form)\b([^>]*)>/i);
      if (!tagM) continue;
      const tag = tagM[1].toLowerCase();
      const attrs = tagM[2];
      const idM = attrs.match(/\bid=["']([^"']+)["']/i);
      if (tag === 'div' || tag === 'form') {
        if (idM) pushAnchor(i + 1, `#${idM[1]}`);
      } else if (idM) {
        pushAnchor(i + 1, `${tag}#${idM[1]}`);
      } else {
        const clsM = attrs.match(/\bclass=["']([^\s"']+)/i);
        pushAnchor(i + 1, clsM ? `${tag}.${clsM[1]}` : tag);
      }
    }
  } else if (ext === '.css') {
    let depth = 0;
    let inComment = false;
    let lastGroup = '';
    const allSelectors = [];
    for (let i = 0; i < lines.length; i++) {
      let clean = lines[i];
      if (inComment) {
        const endC = clean.indexOf('*/');
        if (endC === -1) continue;
        clean = clean.slice(endC + 2);
        inComment = false;
      }
      clean = clean.replace(/\/\*[\s\S]*?\*\//g, '');
      const openC = clean.indexOf('/*');
      if (openC !== -1) {
        clean = clean.slice(0, openC);
        inComment = true;
      }

      const trimmed = clean.trim();
      if (depth === 0 && trimmed) {
        const atM = trimmed.match(/^@(media|keyframes|layer|supports|font-face)\b([^{;]*)/);
        if (atM) {
          const label = cleanSectionLabel(`@${atM[1]} ${atM[2].trim()}`, 24);
          if (label) {
            allSelectors.push({ line: i + 1, label });
            anchors.push({ line: i + 1, label });
            lastGroup = `@${atM[1]}`;
          }
        } else if (!trimmed.startsWith('}') && /^[:.#a-zA-Z*\[]/.test(trimmed)) {
          const firstSel = trimmed.split(/[,{]/)[0].trim().split(/\s+/)[0];
          const groupM = firstSel.match(/^([.#]?[a-zA-Z0-9]+|:[a-z-]+)/);
          const group = groupM ? groupM[1] : firstSel;
          const label = cleanSectionLabel(firstSel, 24);
          if (label) {
            allSelectors.push({ line: i + 1, label });
            if (group !== lastGroup) {
              anchors.push({ line: i + 1, label });
              lastGroup = group;
            }
          }
        }
      }

      for (let k = 0; k < clean.length; k++) {
        if (clean[k] === '{') depth++;
        else if (clean[k] === '}') depth = Math.max(0, depth - 1);
      }
    }
    if (anchors.length < 8 && allSelectors.length > anchors.length) {
      return sampleEvenly(allSelectors, MAX_FALLBACK_ANCHORS);
    }
  }

  return sampleEvenly(anchors, MAX_FALLBACK_ANCHORS);
}

function buildSectionIndex(fileRecords) {
  const candidates = fileRecords.filter(
    (f) => SECTION_INDEX_EXTS.has(f.ext) && f.lines > SECTION_INDEX_THRESHOLD
  );
  const out = [];

  for (const f of candidates) {
    const lines = f.text.split(/\r?\n/);
    let entries = extractDividerSections(f.ext, lines);
    let usedFallback = false;

    if (entries.length < MIN_DIVIDERS_BEFORE_FALLBACK) {
      entries = extractStructuralAnchors(f.ext, lines);
      usedFallback = true;
    }

    entries.sort((a, b) => a.line - b.line);
    const uniqueEntries = [];
    for (const e of entries) {
      if (uniqueEntries.length === 0 || e.line > uniqueEntries[uniqueEntries.length - 1].line) {
        uniqueEntries.push(e);
      }
    }
    if (uniqueEntries.length === 0) continue;

    const ranges = uniqueEntries.map((entry, idx) => {
      const start = entry.line;
      const nextStart = idx + 1 < uniqueEntries.length ? uniqueEntries[idx + 1].line - 1 : f.lines;
      const end = Math.max(start, Math.min(nextStart, f.lines));
      return `L${start}-L${end} ${entry.label}`;
    });

    const tag = usedFallback ? ', anchors' : '';
    out.push(`- \`${f.relPosix}\` (${f.lines}L${tag}): ${ranges.join(' | ')}`);
  }

  return out;
}

function generateRepoMap() {
  const files = walkRepo(ROOT);
  const fileRecords = files.map((file) => {
    const text = fs.readFileSync(file.fullPath, 'utf8');
    const lines = countLines(text);
    const isLarge = CODE_STYLE_EXTS.has(file.ext) && lines > LARGE_THRESHOLD;
    return { ...file, text, lines, isLarge };
  });

  const treeLines = fileRecords.map(
    (f) => `- \`${f.relPosix}\` (${f.lines})${f.isLarge ? ' **[LARGE]**' : ''}`
  );

  const symbolLines = [];
  for (const f of fileRecords) {
    if (!SYMBOL_EXTS.has(f.ext)) continue;
    const syms = extractSymbols(f, f.text);
    if (syms.length > 0) {
      symbolLines.push(`- \`${f.relPosix}\`: ${summarizeList(syms, 8)}`);
    }
  }

  const anchorLines = extractAnchors(fileRecords);
  const sectionLines = buildSectionIndex(fileRecords);

  const output = [
    '# REPO_MAP',
    `> Auto-generated by \`scripts/generate-repo-map.mjs\` (${fileRecords.length} files, \`[LARGE]\` > ${LARGE_THRESHOLD} lines). Do not edit manually.`,
    '',
    '## File Tree & Line Counts',
    ...treeLines,
    '',
    '## Key Symbols & Ownership',
    ...symbolLines,
    '',
    '## State & Bridge Anchors',
    ...anchorLines,
    '',
    '## Section Index (Line Ranges > 1000L)',
    ...sectionLines,
    ''
  ].join('\n');

  fs.writeFileSync(OUTPUT_FILE, output, 'utf8');
  return {
    outputPath: OUTPUT_FILE,
    lineCount: countLines(output),
    fileCount: fileRecords.length,
    largeFiles: fileRecords.filter((f) => f.isLarge).map((f) => ({ path: f.relPosix, lines: f.lines }))
  };
}

const result = generateRepoMap();
console.log(
  `Generated REPO_MAP.md: ${result.fileCount} files, ${result.lineCount} map lines, ${result.largeFiles.length} [LARGE] files.`
);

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

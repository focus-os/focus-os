#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');

// Only live web app files belong in ./www/ — excludes build scripts, configs, node_modules, android, .git, .github
const EXACT_FILES = new Set([
  'index.html',
  'styles.css',
  'manifest.json',
  'icon.svg',
  'sw.js'
]);

const EXCLUDED_JS = new Set([
  'capacitor.config.js',
  'eslint.config.js',
  'vite.config.js',
  'rollup.config.js',
  'webpack.config.js'
]);

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function shouldCopyRootFile(name) {
  if (EXACT_FILES.has(name)) return true;
  if (name.endsWith('.webp')) return true;
  if (name.endsWith('.js') && !EXCLUDED_JS.has(name) && !name.endsWith('.config.js')) return true;
  return false;
}

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

let fileCount = 0;
for (const entry of fs.readdirSync(ROOT)) {
  const src = path.join(ROOT, entry);
  const stat = fs.statSync(src);
  if (stat.isFile() && shouldCopyRootFile(entry)) {
    fs.copyFileSync(src, path.join(WWW, entry));
    fileCount++;
  } else if (stat.isDirectory() && entry === 'assets') {
    copyRecursive(src, path.join(WWW, 'assets'));
  }
}

// Count total files in www/
function countFiles(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir)) {
    const p = path.join(dir, e);
    n += fs.statSync(p).isDirectory() ? countFiles(p) : 1;
  }
  return n;
}

const total = countFiles(WWW);
console.log(`[prepare:web] Staged ${total} files (${fileCount} root files + assets/) into ./www/`);

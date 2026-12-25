const CACHE_NAME = 'focus-os-v27';
const AUDIO_CACHE_NAME = 'focus-os-audio-v1';
const FONT_CACHE_NAME = 'focus-os-fonts-v1';

// Core app shell — bundled offline fonts (.woff2) & .opus audio tracks use on-demand cache-first
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=27',
  './icons.js?v=25',
  './db.js?v=25',
  './fonts.js?v=25',
  './queue.js?v=25',
  './audio.js?v=27',
  './stats-day.js?v=26',
  './stats-macro.js?v=26',
  './stats-extra.js?v=26',
  './app.js?v=27',
  './studycon-knight.webp?v=8',
  './studycon-general.webp?v=8',
  './studycon-hamster-white.webp?v=8',
  './studycon-dragon.webp?v=8',
  './studycon-hamster-gold.webp?v=8',
  './studycon-murim-swordsman.webp?v=21',
  './studycon-joseon-scholar.webp?v=21',
  './studycon-greek-philosopher.webp?v=21',
  './studycon-onmyoji-mystic.webp?v=21',
  './studycon-med-student.webp?v=21',
  './studycon-aging-sage.webp?v=21',
  './manifest.json',
  './icon.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map((url) =>
          fetch(new Request(url, { cache: 'reload' }))
            .then((res) => (res.ok ? cache.put(url, res) : null))
            .catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  const keep = new Set([CACHE_NAME, AUDIO_CACHE_NAME, FONT_CACHE_NAME]);
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function buildRangeResponse(fullBuf, rangeHeader, contentType) {
  const total = fullBuf.byteLength;
  const type = contentType || 'audio/ogg; codecs=opus';
  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader || '');
  if (!match) {
    return new Response(fullBuf, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes'
      }
    });
  }
  const start = match[1] ? parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }
  const slice = fullBuf.slice(start, end + 1);
  return new Response(slice, {
    status: 206,
    headers: {
      'Content-Type': type,
      'Content-Length': String(slice.byteLength),
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const reqUrl = new URL(e.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  // Smart offline font cache: Cache-First from dedicated focus-os-fonts-v1 store
  if (reqUrl.pathname.includes('/assets/fonts/') && reqUrl.pathname.endsWith('.woff2')) {
    e.respondWith(
      caches.open(FONT_CACHE_NAME).then(async (cache) => {
        const cleanUrl = `${reqUrl.origin}${reqUrl.pathname}`;
        const cached = (await cache.match(cleanUrl)) || (await cache.match(e.request, { ignoreSearch: true }));
        if (cached) return cached;
        const res = await fetch(e.request);
        if (res && res.ok) {
          cache.put(cleanUrl, res.clone());
        }
        return res;
      })
    );
    return;
  }

  // Smart offline audio cache: Cache-First from dedicated focus-os-audio-v1 store
  if (reqUrl.pathname.includes('/assets/audio/') && reqUrl.pathname.endsWith('.opus')) {
    e.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(async (cache) => {
        const cleanUrl = `${reqUrl.origin}${reqUrl.pathname}`;
        const cached = (await cache.match(cleanUrl)) || (await cache.match(e.request, { ignoreSearch: true }));
        if (cached) {
          const rangeHeader = e.request.headers.get('range');
          if (rangeHeader) {
            const buf = await cached.arrayBuffer();
            return buildRangeResponse(buf, rangeHeader, cached.headers.get('content-type'));
          }
          return cached;
        }
        return fetch(e.request);
      })
    );
    return;
  }

  // Network-First for app shell: always fetch latest files when online, fall back to cache offline
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

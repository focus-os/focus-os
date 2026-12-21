// Focus OS v14 — Lazy Opus Catalog + Local On-Device Library + Dual Ambient Procedural Audio Engine
// Loads assets/audio/tracks.json lazily on Music tab open or playback start.
// 8 seamless procedural Web Audio layers (Nature & Noise) + IndexedDB localTracks + 3-layer mixer + focus-os-audio-v1 cache + MediaSession + Stream presets.
window.FocusAudio = (() => {
  const AUDIO_CACHE_NAME = 'focus-os-audio-v1';
  const CATALOG_URL = './assets/audio/tracks.json';

  const GENRES = [
    { id: 'favorites', name: '★ Favorites',          layer: 'both' },
    { id: 'midnight',  name: 'Late-Night Lo-Fi',     layer: 'music',    builtin: true },
    { id: 'chillhop',  name: 'Chillhop & Lo-Fi',     layer: 'music',    builtin: true },
    { id: 'classical', name: 'Piano & Classical',    layer: 'music',    builtin: true },
    { id: 'world',     name: 'Acoustic & World',     layer: 'music',    builtin: true },
    { id: 'ambient',   name: 'Deep Ambient & Space', layer: 'music',    builtin: true },
    { id: 'nature',    name: 'Nature & Noise',       layer: 'ambience' },
    { id: 'local',     name: 'Local',                layer: 'music' },
    { id: 'stream',    name: 'Stream',               layer: 'stream' }
  ];

  // Lightweight procedural Web Audio layers (always available offline with zero downloads)
  const NATURE_TRACKS = [
    { id: 'light_rain',      genre: 'nature', layer: 'ambience', name: 'Light Rain',        sub: 'Gentle steady drizzle outside' },
    { id: 'heavy_monsoon',   genre: 'nature', layer: 'ambience', name: 'Heavy Monsoon',     sub: 'Dense downpour & warm roof resonance' },
    { id: 'rain_window',     genre: 'nature', layer: 'ambience', name: 'Rain on Window',    sub: 'Muffled glass rainfall + soft drops' },
    { id: 'distant_thunder', genre: 'nature', layer: 'ambience', name: 'Distant Thunder',   sub: 'Soft rainfall with distant low rumbles' },
    { id: 'ocean_waves',     genre: 'nature', layer: 'ambience', name: 'Ocean Surf',        sub: 'Slow rhythmic rolling shoreline waves' },
    { id: 'forest_wind',     genre: 'nature', layer: 'ambience', name: 'Forest Wind',       sub: 'Slow swaying breeze through tall pines' },
    { id: 'brown_noise',     genre: 'nature', layer: 'ambience', name: 'Deep Brown Noise',  sub: 'Low smooth acoustic focus blanket' },
    { id: 'pink_noise',      genre: 'nature', layer: 'ambience', name: 'Soft Pink Noise',   sub: 'Balanced natural ambient mask' }
  ];

  // Populated lazily from assets/audio/tracks.json (plus permanent NATURE_TRACKS)
  const TRACKS = [...NATURE_TRACKS];
  const localTracks = [];
  let catalogLoaded = false;
  let catalogLoading = false;
  let catalogPromise = null;
  let catalogError = '';

  // Opt-in built-in YouTube study stream presets
  const STREAM_PRESETS = [
    {
      id: 'preset_1am_study',
      name: '1 A.M. Study Session (Official YouTube)',
      sub: 'Late-night lofi study mix · YouTube',
      url: 'https://youtu.be/lTRiuFIWV54',
      embedUrl: 'https://www.youtube-nocookie.com/embed/lTRiuFIWV54?autoplay=1&rel=0'
    },
    {
      id: 'preset_lofi_study',
      name: 'Lofi Girl — Beats to Study To',
      sub: 'Live 24/7 radio · YouTube',
      url: 'https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow/live',
      embedUrl: 'https://www.youtube-nocookie.com/embed/live_stream?channel=UCSJ4gkVC6NrvII8umztf0Ow&autoplay=1&rel=0'
    },
    {
      id: 'preset_synthwave',
      name: 'Lofi Girl — Synthwave Radio',
      sub: 'Late-night chill synthwave · YouTube',
      url: 'https://www.youtube.com/watch?v=4xDzrJKXOOY',
      embedUrl: 'https://www.youtube-nocookie.com/embed/4xDzrJKXOOY?autoplay=1&rel=0'
    },
    {
      id: 'preset_classical_piano',
      name: 'Classical Piano — 8h Study Mix',
      sub: 'Chopin, Debussy, Mozart, Bach · YouTube',
      url: 'https://www.youtube.com/watch?v=WLWJy1eXX2c',
      embedUrl: 'https://www.youtube-nocookie.com/embed/WLWJy1eXX2c?autoplay=1&rel=0'
    }
  ];

  // Valid 100ms silent 16-bit PCM WAV (8000 Hz mono) for reliable Android gesture unlock
  const SILENT_WAV_URI = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

  // Procedural ambient WAV blob cache (up to 8 layers, instant re-toggle)
  const ambBlobCache = new Map();
  // Smart offline Opus cache tracking (synced with focus-os-audio-v1 Cache API)
  const cachedIds = new Set();
  const cachingIds = new Set();

  const AUDIO_SESSION_KEY = 'focus_os_audio_session';
  const LONG_PAUSE_RELOAD_MS = 60 * 1000;

  let artworkPngUrl = null;
  let paused = false;
  let pausedAt = 0;
  let masterVolume = 1.0;
  let lastError = '';
  let listeners = [];
  let progressListeners = [];
  let onSkipCb = null;

  function persistAudioSession() {
    try {
      const payload = {
        paused,
        pausedAt,
        musicId: layers.music.trackId,
        amb1Id: layers.amb1.trackId,
        amb2Id: layers.amb2.trackId,
        times: {
          music: layers.music.savedTime || 0,
          amb1: layers.amb1.savedTime || 0,
          amb2: layers.amb2.savedTime || 0
        },
        savedAt: Date.now()
      };
      if (!payload.musicId && !payload.amb1Id && !payload.amb2Id) {
        localStorage.removeItem(AUDIO_SESSION_KEY);
      } else {
        localStorage.setItem(AUDIO_SESSION_KEY, JSON.stringify(payload));
      }
    } catch (_) {}
  }

  function emitProgress() {
    const p = getProgress();
    progressListeners.forEach((fn) => {
      try { fn(p); } catch (_) {}
    });
  }

  function applyEffectiveVolume(L) {
    if (!L || L.rendering || !L.srcUrl) return;
    L.el.volume = Math.min(1, Math.max(0, L.volume * masterVolume));
  }

  function createAudioEl(slotName) {
    const a = document.createElement('audio');
    a.loop = true;
    a.preload = 'none';
    a.setAttribute('playsinline', '');
    a.style.display = 'none';
    a.dataset.focusAudio = slotName;
    if (document.body) {
      document.body.appendChild(a);
    } else {
      document.addEventListener('DOMContentLoaded', () => document.body.appendChild(a), { once: true });
    }
    a.addEventListener('play', () => {
      if (layers[slotName].trackId && !layers[slotName].rendering) {
        layers[slotName].needsReload = false;
        syncMediaSession();
        emitProgress();
      }
    });
    a.addEventListener('pause', () => {
      const L = layers[slotName];
      if (L.trackId && !L.rendering) {
        if (Number.isFinite(a.currentTime) && a.currentTime > 0) {
          L.savedTime = a.currentTime;
        }
        syncMediaSession();
        emitProgress();
      }
    });
    a.addEventListener('timeupdate', () => {
      const L = layers[slotName];
      if (L.trackId && !L.rendering && Number.isFinite(a.currentTime) && a.currentTime >= 0) {
        L.savedTime = a.currentTime;
      }
      const primarySlot = layers.music.trackId ? 'music' : (layers.amb1.trackId ? 'amb1' : 'amb2');
      if (slotName === primarySlot && L.trackId && !L.rendering) {
        emitProgress();
      }
    });
    a.addEventListener('loadedmetadata', () => {
      if (layers[slotName].trackId && Number.isFinite(a.duration) && a.duration > 0) {
        layers[slotName].loopSec = a.duration;
        emitProgress();
      }
    });
    a.addEventListener('error', () => {
      const L = layers[slotName];
      if (L && L.trackId && !L.rendering) {
        L.needsReload = true;
      }
    });
    a.addEventListener('emptied', () => {
      const L = layers[slotName];
      if (L && L.trackId && !L.rendering && !a.src) {
        L.needsReload = true;
      }
    });
    return a;
  }

  const layers = {
    music: {
      el: createAudioEl('music'),
      trackId: null,
      srcUrl: null,
      isTempObjectUrl: false,
      loopSec: 36,
      volume: 0.48,
      savedTime: 0,
      needsReload: false,
      rendering: false,
      reqToken: 0
    },
    amb1: {
      el: createAudioEl('amb1'),
      trackId: null,
      srcUrl: null,
      isTempObjectUrl: false,
      loopSec: 16,
      volume: 0.36,
      savedTime: 0,
      needsReload: false,
      rendering: false,
      reqToken: 0
    },
    amb2: {
      el: createAudioEl('amb2'),
      trackId: null,
      srcUrl: null,
      isTempObjectUrl: false,
      loopSec: 16,
      volume: 0.28,
      savedTime: 0,
      needsReload: false,
      rendering: false,
      reqToken: 0
    }
  };

  function fmtBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  function fmtDurShort(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function setLocalTrackMeta(metaList) {
    localTracks.length = 0;
    (Array.isArray(metaList) ? metaList : []).forEach((m) => {
      if (!m || !m.id) return;
      const parts = ['On-device'];
      const d = fmtDurShort(m.durationSec);
      if (d) parts.push(d);
      if (m.size) parts.push(fmtBytes(m.size));
      localTracks.push({
        id: m.id,
        genre: 'local',
        layer: 'music',
        local: true,
        name: m.title || 'Untitled Audio',
        sub: parts.join(' · '),
        durationSec: Number(m.durationSec) || 0,
        size: Number(m.size) || 0,
        mimeType: m.mimeType || 'audio/*',
        addedAt: Number(m.addedAt) || 0
      });
    });
    notify();
  }

  function getAllTracks() {
    return [...TRACKS, ...localTracks];
  }

  function getBuiltinTracks() {
    return TRACKS.filter((t) => t.builtin);
  }

  function getTrack(id) {
    return TRACKS.find((t) => t.id === id) || localTracks.find((t) => t.id === id) || null;
  }

  function getGenre(id) {
    return GENRES.find((g) => g.id === id) || null;
  }

  function isCatalogLoaded() {
    return catalogLoaded;
  }

  function isCatalogLoading() {
    return catalogLoading;
  }

  function getCatalogError() {
    return catalogError;
  }

  async function ensureCatalogLoaded() {
    if (catalogLoaded) return TRACKS;
    if (catalogPromise) return catalogPromise;
    catalogLoading = true;
    catalogError = '';
    catalogPromise = fetch(CATALOG_URL, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : (Array.isArray(data && data.tracks) ? data.tracks : []);
        const mapped = list
          .filter((item) => item && item.id && item.src)
          .map((item) => ({
            id: item.id,
            genre: item.genre || 'midnight',
            layer: 'music',
            builtin: true,
            name: item.title || item.name || item.id,
            sub: item.sub || [item.key, item.bpm ? `${item.bpm} BPM` : ''].filter(Boolean).join(' · '),
            bpm: Number(item.bpm) || 0,
            key: item.key || '',
            durationSec: Number(item.durationSec) || 0,
            src: item.src,
            tags: Array.isArray(item.tags) ? item.tags : []
          }));
        TRACKS.length = 0;
        TRACKS.push(...mapped, ...NATURE_TRACKS);
        catalogLoaded = true;
        catalogError = '';
        refreshCacheStatus();
        notify();
        return TRACKS;
      })
      .catch(() => {
        catalogError = 'Could not load built-in catalog';
        catalogPromise = null;
        notify();
        return TRACKS;
      })
      .finally(() => {
        catalogLoading = false;
      });
    return catalogPromise;
  }

  function getArtworkPng() {
    if (artworkPngUrl) return artworkPngUrl;
    try {
      const c = document.createElement('canvas');
      c.width = 192;
      c.height = 192;
      const g = c.getContext('2d');
      g.fillStyle = '#000000';
      g.fillRect(0, 0, 192, 192);
      g.strokeStyle = 'rgba(255,255,255,0.65)';
      g.lineWidth = 3;
      g.strokeRect(18, 18, 156, 156);
      g.fillStyle = '#FFFFFF';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '500 28px Roboto, system-ui, sans-serif';
      g.fillText('FOCUS', 96, 86);
      g.fillStyle = '#FF6B1A';
      g.font = '400 15px Roboto, system-ui, sans-serif';
      g.fillText('OS · AUDIO', 96, 118);
      artworkPngUrl = c.toDataURL('image/png');
    } catch (_) {
      artworkPngUrl = null;
    }
    return artworkPngUrl;
  }

  function notify() {
    const st = getState();
    listeners.forEach((fn) => {
      try { fn(st); } catch (_) {}
    });
  }

  function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // ---------- YOUTUBE / YOUTUBE MUSIC URL PARSER (OPT-IN STREAM TAB) ----------
  function parseStreamUrl(raw) {
    const input = (raw || '').trim();
    if (!input) return null;

    // Raw 11-char video ID fallback
    if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
      return {
        label: 'YouTube Stream',
        url: `https://www.youtube.com/watch?v=${input}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${input}?autoplay=1&rel=0`
      };
    }

    let u;
    try {
      u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    } catch (_) {
      return null;
    }

    const host = u.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
    const isYt = host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be';
    if (!isYt) return null;

    let videoId = null;
    let playlistId = u.searchParams.get('list');
    let channelId = null;

    if (host === 'youtu.be') {
      videoId = u.pathname.slice(1).split('/')[0];
    } else if (u.pathname.startsWith('/watch')) {
      videoId = u.searchParams.get('v');
    } else if (u.pathname.startsWith('/live/')) {
      videoId = u.pathname.split('/')[2];
    } else if (u.pathname.startsWith('/embed/')) {
      if (u.pathname.includes('live_stream')) {
        channelId = u.searchParams.get('channel');
      } else {
        videoId = u.pathname.split('/')[2];
      }
    } else if (u.pathname.startsWith('/shorts/')) {
      videoId = u.pathname.split('/')[2];
    } else if (u.pathname.startsWith('/channel/')) {
      channelId = u.pathname.split('/')[2];
    }

    const cleanId = (s) => (s && /^[A-Za-z0-9_-]{6,64}$/.test(s) ? s : null);
    videoId = cleanId(videoId);
    playlistId = cleanId(playlistId);
    channelId = cleanId(channelId);

    if (channelId) {
      return {
        label: 'YouTube Live Radio',
        url: `https://www.youtube.com/channel/${channelId}/live`,
        embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${channelId}&autoplay=1&rel=0`
      };
    }
    if (videoId && playlistId) {
      return {
        label: host === 'music.youtube.com' ? 'YouTube Music Playlist' : 'YouTube Playlist',
        url: input,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?list=${playlistId}&autoplay=1&rel=0`
      };
    }
    if (videoId) {
      return {
        label: host === 'music.youtube.com' ? 'YouTube Music Stream' : 'YouTube Stream',
        url: input,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`
      };
    }
    if (playlistId) {
      return {
        label: host === 'music.youtube.com' ? 'YouTube Music Playlist' : 'YouTube Playlist',
        url: input,
        embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?list=${playlistId}&autoplay=1&rel=0`
      };
    }
    return null;
  }

  // ---------- SMART OFFLINE CACHE (focus-os-audio-v1) ----------
  function absoluteUrl(rel) {
    try {
      return new URL(rel, window.location.href).href;
    } catch (_) {
      return rel;
    }
  }

  async function refreshCacheStatus() {
    if (!('caches' in window)) return [];
    try {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const keys = await cache.keys();
      cachedIds.clear();
      const keySet = new Set(keys.map((r) => new URL(r.url).pathname));
      for (const t of TRACKS) {
        if (t.src && keySet.has(new URL(absoluteUrl(t.src)).pathname)) {
          cachedIds.add(t.id);
        }
      }
      notify();
      return Array.from(cachedIds);
    } catch (_) {
      return [];
    }
  }

  function isCached(trackId) {
    return cachedIds.has(trackId);
  }

  function isCaching(trackId) {
    return cachingIds.has(trackId);
  }

  async function cacheTrack(trackId, silent = false) {
    const trk = getTrack(trackId);
    if (!trk || !trk.src || !('caches' in window)) return false;
    if (cachedIds.has(trackId) || cachingIds.has(trackId)) return true;

    cachingIds.add(trackId);
    if (!silent) notify();
    try {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const abs = absoluteUrl(trk.src);
      const existing = await cache.match(abs);
      if (existing) {
        cachedIds.add(trackId);
        return true;
      }
      const res = await fetch(abs, { mode: 'cors', credentials: 'same-origin' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      await cache.put(abs, res.clone());
      cachedIds.add(trackId);
      return true;
    } catch (_) {
      return false;
    } finally {
      cachingIds.delete(trackId);
      notify();
    }
  }

  async function uncacheTrack(trackId) {
    const trk = getTrack(trackId);
    if (!trk || !trk.src || !('caches' in window)) return false;
    try {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      await cache.delete(absoluteUrl(trk.src));
      cachedIds.delete(trackId);
      notify();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function toggleOfflineCache(trackId) {
    if (cachedIds.has(trackId)) return uncacheTrack(trackId);
    return cacheTrack(trackId, false);
  }

  async function resolveMusicPlayableUrl(trk) {
    if (trk.local) {
      if (!window.FocusDB || !FocusDB.getLocalTrack) {
        throw new Error('Local storage unavailable');
      }
      const rec = await FocusDB.getLocalTrack(trk.id);
      if (!rec || !rec.blob) {
        throw new Error('Local audio file missing');
      }
      return { url: URL.createObjectURL(rec.blob), isTemp: true };
    }
    if (!trk.src) return { url: '', isTemp: false };
    const abs = absoluteUrl(trk.src);
    if ('caches' in window) {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        const hit = await cache.match(abs);
        if (hit) {
          cachedIds.add(trk.id);
          const blob = await hit.blob();
          return { url: URL.createObjectURL(blob), isTemp: true };
        }
      } catch (_) {}
    }
    // Not yet cached: stream directly and auto-cache in background for offline replay
    cacheTrack(trk.id, true).catch(() => {});
    return { url: abs, isTemp: false };
  }

  // ---------- PROCEDURAL WEB AUDIO (GENRE 5 — NATURE & FOCUS NOISE) ----------
  function wrapAndEncodeWav(renderedBuffer, loopSamples, crossfadeSamples) {
    const sr = renderedBuffer.sampleRate;
    const nCh = Math.min(2, renderedBuffer.numberOfChannels);
    const totalLen = renderedBuffer.length;
    const chData = [];

    for (let c = 0; c < nCh; c++) {
      const src = renderedBuffer.getChannelData(c);
      const out = new Float32Array(loopSamples);
      for (let i = 0; i < loopSamples; i++) out[i] = src[i];

      const tailLen = Math.min(loopSamples, totalLen - loopSamples);
      for (let i = 0; i < tailLen; i++) {
        out[i] += src[loopSamples + i];
      }
      if (crossfadeSamples > 0 && tailLen >= crossfadeSamples) {
        for (let i = 0; i < crossfadeSamples; i++) {
          const t = i / crossfadeSamples;
          out[i] = src[i] * t + src[loopSamples + i] * (1 - t);
        }
      }
      chData.push(out);
    }

    let peak = 0;
    for (let c = 0; c < nCh; c++) {
      const arr = chData[c];
      for (let i = 0; i < loopSamples; i++) {
        const v = Math.abs(arr[i]);
        if (v > peak) peak = v;
      }
    }
    const norm = peak > 0.92 ? 0.92 / peak : 1.0;

    const bytesPerSample = 2;
    const dataSize = loopSamples * nCh * bytesPerSample;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, nCh, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * nCh * bytesPerSample, true);
    view.setUint16(32, nCh * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < loopSamples; i++) {
      for (let c = 0; c < nCh; c++) {
        let s = chData[c][i] * norm;
        if (s > 1) s = 1;
        else if (s < -1) s = -1;
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  function createNoiseBuf(ctx, type, durSec, seed = 7) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durSec);
    const buf = ctx.createBuffer(2, len, sr);
    const rand = makeRng(seed);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1;
      } else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const w = rand() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }
      } else if (type === 'brown') {
        let last = 0;
        for (let i = 0; i < len; i++) {
          const w = rand() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        }
      } else if (type === 'crackle') {
        for (let i = 0; i < len; i++) {
          const r = rand();
          if (r > 0.9989) d[i] = (rand() * 2 - 1) * 0.72;
          else if (r > 0.995) d[i] = (rand() * 2 - 1) * 0.16;
          else d[i] = (rand() * 2 - 1) * 0.01;
        }
      }
    }
    return buf;
  }

  function addBgNoise(ctx, dest, type, durSec, gainVal, filters, seed = 31) {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuf(ctx, type, durSec, seed);
    let head = src;
    if (filters) {
      const list = Array.isArray(filters) ? filters : [filters];
      for (const cfg of list) {
        const f = ctx.createBiquadFilter();
        f.type = cfg.type;
        f.frequency.value = cfg.freq;
        if (cfg.Q) f.Q.value = cfg.Q;
        head.connect(f);
        head = f;
      }
    }
    const g = ctx.createGain();
    g.gain.value = gainVal;
    head.connect(g);
    g.connect(dest);
    src.start(0);
    return { src, gain: g, lastFilter: head };
  }

  function addOfflineLfo(ctx, rateHz, depth, targetParam, durSec) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = rateHz;
    lg.gain.value = depth;
    lfo.connect(lg);
    lg.connect(targetParam);
    lfo.start(0);
    lfo.stop(durSec);
  }

  async function renderAmbienceLayer(trackId) {
    const sr = 22050;
    const loopSec = 18.0;
    const tailSec = 1.6;
    const crossfadeSec = 1.2;
    const totalSec = loopSec + tailSec;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new OAC(2, Math.ceil(totalSec * sr), sr);

    switch (trackId) {
      case 'light_rain':
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.42, [
          { type: 'highpass', freq: 580 }, { type: 'lowpass', freq: 4200 }
        ], 11);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.22, { type: 'lowpass', freq: 420 }, 12);
        break;

      case 'heavy_monsoon': {
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.58, [
          { type: 'highpass', freq: 280 }, { type: 'lowpass', freq: 4800 }
        ], 21);
        const sub = addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.52, { type: 'lowpass', freq: 480 }, 22);
        addOfflineLfo(ctx, 2 / loopSec, 0.1, sub.gain.gain, totalSec);
        break;
      }

      case 'rain_window':
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.46, { type: 'lowpass', freq: 1100 }, 31);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.36, { type: 'lowpass', freq: 340 }, 32);
        addBgNoise(ctx, ctx.destination, 'crackle', totalSec, 0.22, { type: 'bandpass', freq: 1750, Q: 1.4 }, 33);
        break;

      case 'distant_thunder': {
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.40, [
          { type: 'highpass', freq: 480 }, { type: 'lowpass', freq: 3200 }
        ], 41);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.26, { type: 'lowpass', freq: 380 }, 42);
        [3.6, 12.2].forEach((tt, idx) => {
          const ts = ctx.createBufferSource();
          ts.buffer = createNoiseBuf(ctx, 'brown', 4.6, 50 + idx);
          const flt = ctx.createBiquadFilter();
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(145, tt);
          flt.frequency.exponentialRampToValueAtTime(52, tt + 4.0);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, tt);
          g.gain.linearRampToValueAtTime(0.58, tt + 0.65);
          g.gain.exponentialRampToValueAtTime(0.001, tt + 4.4);
          ts.connect(flt); flt.connect(g); g.connect(ctx.destination);
          ts.start(tt);
        });
        break;
      }

      case 'ocean_waves': {
        const surf = addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.38, { type: 'lowpass', freq: 860 }, 71);
        addOfflineLfo(ctx, 2 / loopSec, 0.25, surf.gain.gain, totalSec);
        addOfflineLfo(ctx, 2 / loopSec, 440, surf.lastFilter.frequency, totalSec);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.30, { type: 'lowpass', freq: 220 }, 72);
        break;
      }

      case 'forest_wind': {
        const w = addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.38, { type: 'bandpass', freq: 520, Q: 1.8 }, 61);
        addOfflineLfo(ctx, 2 / loopSec, 240, w.lastFilter.frequency, totalSec);
        addOfflineLfo(ctx, 1 / loopSec, 0.14, w.gain.gain, totalSec);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.24, { type: 'lowpass', freq: 260 }, 62);
        break;
      }

      case 'brown_noise':
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.72, { type: 'lowpass', freq: 440 }, 91);
        break;

      case 'pink_noise':
      default:
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.55, { type: 'lowpass', freq: 2400 }, 93);
        break;
    }

    const rendered = await ctx.startRendering();
    const blob = wrapAndEncodeWav(rendered, Math.floor(loopSec * sr), Math.floor(crossfadeSec * sr));
    return { url: URL.createObjectURL(blob), loopSec };
  }

  // ---------- MEDIA SESSION (LOCKSCREEN & NOTIFICATION CONTROLS) ----------
  function syncMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const activeSlots = ['music', 'amb1', 'amb2'].filter((s) => Boolean(layers[s].trackId));
    if (activeSlots.length === 0) {
      navigator.mediaSession.playbackState = 'none';
      try { navigator.mediaSession.metadata = null; } catch (_) {}
      return;
    }

    const trks = activeSlots.map((s) => getTrack(layers[s].trackId)).filter(Boolean);
    const title = trks.map((t) => t.name).join(' + ');
    const primaryTrk = trks[0] || null;
    const isPrimaryLocal = Boolean(primaryTrk && primaryTrk.local);
    const primaryGenre = primaryTrk
      ? (isPrimaryLocal ? 'Focus OS' : (getGenre(primaryTrk.genre)?.name || 'Study Soundscapes'))
      : 'Study Soundscapes';

    const anyAudible = activeSlots.some((s) => !layers[s].el.paused && Boolean(layers[s].srcUrl));
    const art = getArtworkPng();
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: isPrimaryLocal ? 'Local Library' : 'Focus OS',
        album: primaryGenre,
        artwork: art ? [{ src: art, sizes: '192x192', type: 'image/png' }] : []
      });
    } catch (_) {}

    navigator.mediaSession.playbackState = anyAudible && !paused ? 'playing' : 'paused';

    const dur = Math.max(...activeSlots.map((s) => layers[s].loopSec || 0));
    if (dur > 0 && navigator.mediaSession.setPositionState) {
      try {
        navigator.mediaSession.setPositionState({ duration: dur, playbackRate: 1.0, position: 0 });
      } catch (_) {}
    }

    const setHandler = (act, fn) => {
      try { navigator.mediaSession.setActionHandler(act, fn); } catch (_) {}
    };
    setHandler('play', () => resume());
    setHandler('pause', () => pause());
    setHandler('stop', () => stopAll());
    setHandler('nexttrack', () => { if (onSkipCb) onSkipCb(1); else skipTrack(1); });
    setHandler('previoustrack', () => { if (onSkipCb) onSkipCb(-1); else skipTrack(-1); });
  }

  // ---------- LAYER PLAYBACK HELPERS ----------
  function primeLayer(L) {
    try {
      L.el.muted = true;
      L.el.loop = true;
      if (!L.el.src || L.el.paused) {
        L.el.src = SILENT_WAV_URI;
        const p = L.el.play();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (_) {}
  }

  function releaseLayerUrl(L) {
    if (L.isTempObjectUrl && L.srcUrl) {
      try { URL.revokeObjectURL(L.srcUrl); } catch (_) {}
    }
    L.srcUrl = null;
    L.isTempObjectUrl = false;
  }

  function clearLayer(slotName) {
    const L = layers[slotName];
    if (!L) return;
    L.reqToken++;
    L.rendering = false;
    L.trackId = null;
    L.loopSec = 0;
    L.savedTime = 0;
    L.needsReload = false;
    try { L.el.pause(); } catch (_) {}
    L.el.removeAttribute('src');
    try { L.el.load(); } catch (_) {}
    releaseLayerUrl(L);
  }

  function waitForAudioReady(el) {
    return new Promise((resolve) => {
      if (el.readyState >= 2) return resolve();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        el.removeEventListener('canplay', finish);
        el.removeEventListener('loadeddata', finish);
        el.removeEventListener('error', finish);
        resolve();
      };
      el.addEventListener('canplay', finish, { once: true });
      el.addEventListener('loadeddata', finish, { once: true });
      el.addEventListener('error', finish, { once: true });
      setTimeout(finish, 1800);
    });
  }

  async function startSlotUrl(L, url, isTemp, loopSec) {
    releaseLayerUrl(L);
    L.srcUrl = url;
    L.isTempObjectUrl = isTemp;
    L.loopSec = loopSec;
    L.savedTime = 0;
    L.needsReload = false;
    L.rendering = false;

    try { L.el.pause(); } catch (_) {}
    L.el.src = url;
    L.el.loop = true;
    L.el.muted = false;
    applyEffectiveVolume(L);
    L.el.load();

    await waitForAudioReady(L.el);

    if (!paused) {
      try {
        await L.el.play();
        lastError = '';
      } catch (_) {
        paused = true;
        lastError = 'Tap Resume to start audio';
      }
    }
    syncMediaSession();
    notify();
  }

  function findAmbienceSlot(trackId) {
    if (layers.amb1.trackId === trackId) return 'amb1';
    if (layers.amb2.trackId === trackId) return 'amb2';
    return null;
  }

  function chooseAmbienceSlot() {
    if (!layers.amb1.trackId) return 'amb1';
    if (!layers.amb2.trackId) return 'amb2';
    return 'amb2'; // Both slots occupied -> replace second slot
  }

  async function playMusicInSlot(trk) {
    const L = layers.music;
    primeLayer(L);
    const token = ++L.reqToken;
    L.trackId = trk.id;
    L.rendering = true;
    paused = false;
    lastError = '';
    notify();

    try {
      const { url, isTemp } = await resolveMusicPlayableUrl(trk);
      if (token !== L.reqToken) {
        if (isTemp) URL.revokeObjectURL(url);
        return null;
      }
      await startSlotUrl(L, url, isTemp, trk.durationSec || 38);
      return trk.id;
    } catch (_) {
      if (token === L.reqToken) {
        clearLayer('music');
        lastError = 'Could not load track';
        notify();
      }
      return null;
    }
  }

  async function playAmbienceInSlot(slotName, trk) {
    const L = layers[slotName];
    const cached = ambBlobCache.get(trk.id);
    if (cached) {
      L.reqToken++;
      L.trackId = trk.id;
      paused = false;
      lastError = '';
      await startSlotUrl(L, cached.url, false, cached.loopSec);
      return trk.id;
    }

    primeLayer(L);
    const token = ++L.reqToken;
    L.trackId = trk.id;
    L.rendering = true;
    paused = false;
    lastError = '';
    notify();

    try {
      const entry = await renderAmbienceLayer(trk.id);
      ambBlobCache.set(trk.id, entry);
      if (token !== L.reqToken) return null;
      await startSlotUrl(L, entry.url, false, entry.loopSec);
      return trk.id;
    } catch (_) {
      if (token === L.reqToken) {
        clearLayer(slotName);
        lastError = 'Audio render error';
        notify();
      }
      return null;
    }
  }

  async function toggleTrack(trackId) {
    let trk = getTrack(trackId);
    if (!trk && !catalogLoaded) {
      await ensureCatalogLoaded();
      trk = getTrack(trackId);
    }
    if (!trk) return null;
    lastError = '';

    if (trk.layer === 'music') {
      const L = layers.music;
      if (L.trackId === trackId && !paused && !L.rendering) {
        clearLayer('music');
        if (!anyTrackSelected()) paused = false;
        syncMediaSession();
        notify();
        return null;
      }
      if (L.trackId === trackId && paused && L.srcUrl) {
        resume();
        return trackId;
      }
      return playMusicInSlot(trk);
    }

    // Ambience layer (up to 2 simultaneous!)
    const existingSlot = findAmbienceSlot(trackId);
    if (existingSlot) {
      const L = layers[existingSlot];
      if (!paused && !L.rendering) {
        clearLayer(existingSlot);
        if (!anyTrackSelected()) paused = false;
        syncMediaSession();
        notify();
        return null;
      }
      if (paused && L.srcUrl) {
        resume();
        return trackId;
      }
      return trackId;
    }
    const targetSlot = chooseAmbienceSlot();
    return playAmbienceInSlot(targetSlot, trk);
  }

  async function applyMix(mix) {
    if (!mix) return;
    if (mix.musicId && !getTrack(mix.musicId) && !catalogLoaded) {
      await ensureCatalogLoaded();
    }
    lastError = '';
    paused = false;

    const targetMusic = mix.musicId ? getTrack(mix.musicId) : null;
    const targetAmbIds = Array.isArray(mix.ambIds)
      ? mix.ambIds.filter((id) => Boolean(getTrack(id))).slice(0, 2)
      : [];

    if (typeof mix.musicVol === 'number') setLayerVolume('music', mix.musicVol);
    if (Array.isArray(mix.ambVols)) {
      if (typeof mix.ambVols[0] === 'number') setLayerVolume('amb1', mix.ambVols[0]);
      if (typeof mix.ambVols[1] === 'number') setLayerVolume('amb2', mix.ambVols[1]);
    }

    const jobs = [];
    if (targetMusic) jobs.push(playMusicInSlot(targetMusic));
    else clearLayer('music');

    if (targetAmbIds[0]) jobs.push(playAmbienceInSlot('amb1', getTrack(targetAmbIds[0])));
    else clearLayer('amb1');

    if (targetAmbIds[1]) jobs.push(playAmbienceInSlot('amb2', getTrack(targetAmbIds[1])));
    else clearLayer('amb2');

    await Promise.all(jobs);
    syncMediaSession();
    notify();
  }

  function anyTrackSelected() {
    return Boolean(layers.music.trackId || layers.amb1.trackId || layers.amb2.trackId);
  }

  function pause() {
    paused = true;
    pausedAt = Date.now();
    ['music', 'amb1', 'amb2'].forEach((k) => {
      const L = layers[k];
      if (L.trackId) {
        if (Number.isFinite(L.el.currentTime) && L.el.currentTime >= 0) {
          L.savedTime = L.el.currentTime;
        }
        try { L.el.pause(); } catch (_) {}
      }
    });
    persistAudioSession();
    syncMediaSession();
    notify();
  }

  async function reloadAndPlaySlot(slotName, allowRetry = true) {
    const L = layers[slotName];
    const trk = L.trackId ? getTrack(L.trackId) : null;
    if (!trk) return false;
    const token = ++L.reqToken;
    const resumeTime = Math.max(0, L.savedTime || L.el.currentTime || 0);
    L.rendering = true;
    L.needsReload = false;
    notify();

    try {
      let url = '';
      let isTemp = false;
      let loopSec = L.loopSec || (trk.layer === 'music' ? 38 : 18);

      if (trk.layer === 'music') {
        const resolved = await resolveMusicPlayableUrl(trk);
        url = resolved.url;
        isTemp = resolved.isTemp;
      } else {
        // Re-use cached WAV blob first; if retry requested, regenerate fresh blob
        let cached = allowRetry ? ambBlobCache.get(trk.id) : null;
        if (!cached) {
          cached = await renderAmbienceLayer(trk.id);
          ambBlobCache.set(trk.id, cached);
        }
        url = cached.url;
        isTemp = false;
        loopSec = cached.loopSec;
      }

      if (token !== L.reqToken || paused) {
        if (isTemp && url) {
          try { URL.revokeObjectURL(url); } catch (_) {}
        }
        L.rendering = false;
        return false;
      }

      releaseLayerUrl(L);
      L.srcUrl = url;
      L.isTempObjectUrl = isTemp;
      L.loopSec = loopSec;
      L.el.src = url;
      L.el.loop = true;
      L.el.muted = false;
      applyEffectiveVolume(L);
      L.el.load();

      await waitForAudioReady(L.el);
      if (token !== L.reqToken || paused) {
        L.rendering = false;
        return false;
      }

      // Restore exact paused timestamp safely
      if (resumeTime > 0 && Number.isFinite(L.el.duration) && L.el.duration > 0.5) {
        try {
          L.el.currentTime = resumeTime % L.el.duration;
        } catch (_) {}
      }

      L.rendering = false;
      await L.el.play();
      L.needsReload = false;
      return true;
    } catch (_) {
      L.rendering = false;
      if (token === L.reqToken && allowRetry && !paused) {
        // Force one clean fresh rebuild/fetch retry (e.g. evicted blob URL on Android)
        if (trk.layer !== 'music') ambBlobCache.delete(trk.id);
        return reloadAndPlaySlot(slotName, false);
      }
      return false;
    }
  }

  async function resume() {
    const activeSlots = ['music', 'amb1', 'amb2'].filter((k) => Boolean(layers[k].trackId));
    if (activeSlots.length === 0) return;

    const pauseDurationMs = pausedAt > 0 ? (Date.now() - pausedAt) : 0;
    const isLongPause = pauseDurationMs >= LONG_PAUSE_RELOAD_MS;

    paused = false;
    pausedAt = 0;
    lastError = '';
    syncMediaSession();
    notify();

    // Fast path: attempt synchronous gesture-bound play() when buffer is still warm & healthy
    const recoverySlots = [];
    const playPromises = [];

    for (const k of activeSlots) {
      const L = layers[k];
      const stale = isLongPause
        || L.needsReload
        || !L.srcUrl
        || !L.el.currentSrc
        || Boolean(L.el.error)
        || L.el.readyState < 2;

      if (stale) {
        recoverySlots.push(k);
        continue;
      }

      L.el.muted = false;
      applyEffectiveVolume(L);
      try {
        const p = L.el.play();
        if (p && p.catch) {
          playPromises.push(p.catch(async () => {
            const ok = await reloadAndPlaySlot(k, true);
            if (!ok) {
              paused = true;
              pausedAt = Date.now();
              lastError = 'Tap Play to resume';
            }
          }));
        }
      } catch (_) {
        recoverySlots.push(k);
      }
    }

    if (recoverySlots.length > 0) {
      const results = await Promise.all(recoverySlots.map((k) => reloadAndPlaySlot(k, true)));
      if (results.some((ok) => !ok) && !activeSlots.some((k) => !layers[k].el.paused)) {
        paused = true;
        pausedAt = Date.now();
        lastError = 'Tap Play to resume';
      }
    }

    if (playPromises.length > 0) {
      await Promise.all(playPromises);
    }

    persistAudioSession();
    syncMediaSession();
    emitProgress();
    notify();
  }

  // Keep MediaSession truthful & auto-recover silent OS drops when returning to foreground
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        ['music', 'amb1', 'amb2'].forEach((k) => {
          const L = layers[k];
          if (L.trackId && Number.isFinite(L.el.currentTime) && L.el.currentTime >= 0) {
            L.savedTime = L.el.currentTime;
          }
        });
        persistAudioSession();
        return;
      }
      if (document.visibilityState === 'visible') {
        const anyDead = ['music', 'amb1', 'amb2'].some((k) => {
          const L = layers[k];
          return L.trackId && !L.rendering && (L.needsReload || Boolean(L.el.error) || (L.el.readyState < 2 && L.srcUrl));
        });
        if (!paused && anyDead) {
          resume();
        } else {
          syncMediaSession();
          emitProgress();
        }
      }
    });
  }

  function stopLayer(slotName) {
    clearLayer(slotName);
    lastError = '';
    if (!anyTrackSelected()) {
      paused = false;
      pausedAt = 0;
    }
    persistAudioSession();
    syncMediaSession();
    emitProgress();
    notify();
  }

  function stopAll() {
    clearLayer('music');
    clearLayer('amb1');
    clearLayer('amb2');
    paused = false;
    pausedAt = 0;
    lastError = '';
    persistAudioSession();
    syncMediaSession();
    emitProgress();
    notify();
  }

  async function skipTrack(delta) {
    if (!catalogLoaded) await ensureCatalogLoaded();
    const pool = getAllTracks().filter((t) => t.layer === 'music');
    if (pool.length === 0) return;
    const curId = layers.music.trackId;
    const idx = pool.findIndex((t) => t.id === curId);
    const next = pool[(idx + delta + pool.length) % pool.length];
    if (next) playMusicInSlot(next);
  }

  function setLayerVolume(slotName, val) {
    const L = layers[slotName];
    if (!L) return;
    L.volume = Math.min(1, Math.max(0, Number(val)));
    applyEffectiveVolume(L);
  }

  function setMasterVolume(val) {
    masterVolume = Math.min(1, Math.max(0, Number(val)));
    ['music', 'amb1', 'amb2'].forEach((k) => applyEffectiveVolume(layers[k]));
  }

  function getProgress() {
    const slot = layers.music.trackId ? layers.music
      : (layers.amb1.trackId ? layers.amb1 : (layers.amb2.trackId ? layers.amb2 : null));
    if (!slot || !slot.trackId || slot.rendering) {
      return { currentTime: 0, duration: 0, pct: 0 };
    }
    const dur = (Number.isFinite(slot.el.duration) && slot.el.duration > 0)
      ? slot.el.duration
      : (slot.loopSec || 0);
    const cur = Number.isFinite(slot.el.currentTime) ? slot.el.currentTime : 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    return { currentTime: cur, duration: dur, pct };
  }

  function seekPct(pct) {
    const slot = layers.music.trackId ? layers.music
      : (layers.amb1.trackId ? layers.amb1 : (layers.amb2.trackId ? layers.amb2 : null));
    if (!slot || !slot.trackId || slot.rendering) return;
    const dur = Number.isFinite(slot.el.duration) && slot.el.duration > 0 ? slot.el.duration : 0;
    if (dur <= 0) return;
    const clamped = Math.min(1, Math.max(0, Number(pct)));
    try {
      slot.el.currentTime = clamped * dur;
      emitProgress();
    } catch (_) {}
  }

  function getState() {
    const activeIds = [layers.music.trackId, layers.amb1.trackId, layers.amb2.trackId].filter(Boolean);
    return {
      paused,
      error: lastError,
      musicId: layers.music.trackId,
      amb1Id: layers.amb1.trackId,
      amb2Id: layers.amb2.trackId,
      ambienceId: layers.amb1.trackId || layers.amb2.trackId,
      musicRendering: layers.music.rendering,
      amb1Rendering: layers.amb1.rendering,
      amb2Rendering: layers.amb2.rendering,
      masterVol: masterVolume,
      musicVol: layers.music.volume,
      amb1Vol: layers.amb1.volume,
      amb2Vol: layers.amb2.volume,
      activeCount: activeIds.length,
      activeIds,
      anyActive: activeIds.length > 0,
      anyRendering: layers.music.rendering || layers.amb1.rendering || layers.amb2.rendering,
      cachedCount: cachedIds.size,
      catalogLoaded,
      catalogLoading
    };
  }

  function onChange(cb) {
    listeners.push(cb);
  }

  function onProgress(cb) {
    progressListeners.push(cb);
  }

  function setSkipHandler(cb) {
    onSkipCb = cb;
  }

  return {
    AUDIO_CACHE_NAME,
    GENRES,
    TRACKS,
    localTracks,
    STREAM_PRESETS,
    getAllTracks,
    getBuiltinTracks,
    getTrack,
    getGenre,
    ensureCatalogLoaded,
    isCatalogLoaded,
    isCatalogLoading,
    getCatalogError,
    setLocalTrackMeta,
    parseStreamUrl,
    toggleTrack,
    applyMix,
    play: toggleTrack,
    pause,
    resume,
    stopLayer,
    stopAll,
    stop: stopAll,
    skipTrack,
    setLayerVolume,
    setMasterVolume,
    getProgress,
    seekPct,
    isCached,
    isCaching,
    cacheTrack,
    uncacheTrack,
    toggleOfflineCache,
    refreshCacheStatus,
    getState,
    onChange,
    onProgress,
    setSkipHandler
  };
})();

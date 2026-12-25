// Focus OS v15 — Single-Primary-Source Audio Mutex + YouTube IFrame Player API + Tracklist Parser + Ambient Bus
// Primary source mutex: 'builtin' | 'local' | 'stream' | null
// Independent ambient bus: up to 2 simultaneous procedural Nature & Noise layers stay running underneath any primary source.
window.FocusAudio = (() => {
  const AUDIO_CACHE_NAME = 'focus-os-audio-v1';
  const CATALOG_URL = './assets/audio/tracks.json';

  // 19 Late-Night Lo-Fi tracks permanently removed in v15 — pruned from saved favorites/mixes on startup
  const DELETED_TRACK_IDS = [
    'midnight_amber_desk',
    'midnight_warm_tea',
    'midnight_sodium_street',
    'midnight_notebook_ink',
    'midnight_paper_lantern',
    'midnight_last_train',
    'midnight_velvet_vinyl',
    'midnight_ceiling_fan',
    'midnight_library_aisle',
    'midnight_side_b_flip',
    'midnight_chalk_dust',
    'midnight_porch_sway',
    'midnight_attic_tape',
    'midnight_thermos_steam',
    'midnight_dim_hallway',
    'midnight_wool_blanket',
    'midnight_two_am_glow',
    'midnight_loose_leaf',
    'midnight_first_light'
  ];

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

  // Opt-in recommended YouTube study stream presets (individually removable; persisted in dismissedStreamPresets)
  const STREAM_PRESETS = [
    {
      id: 'preset_1am_study',
      name: '1 A.M. Study Session (Official YouTube)',
      sub: 'Late-night lofi study mix · YouTube',
      videoId: 'lTRiuFIWV54',
      url: 'https://youtu.be/lTRiuFIWV54',
      isLive: false
    },
    {
      id: 'preset_lofi_study',
      name: 'Lofi Girl — Beats to Study To',
      sub: 'Live 24/7 radio · YouTube',
      videoId: 'jfKfPfyJRdk',
      channelId: 'UCSJ4gkVC6NrvII8umztf0Ow',
      url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      isLive: true
    },
    {
      id: 'preset_synthwave',
      name: 'Lofi Girl — Synthwave Radio',
      sub: 'Late-night chill synthwave · YouTube',
      videoId: '4xDzrJKXOOY',
      url: 'https://www.youtube.com/watch?v=4xDzrJKXOOY',
      isLive: true
    },
    {
      id: 'preset_classical_piano',
      name: 'Classical Piano — 8h Study Mix',
      sub: 'Chopin, Debussy, Mozart, Bach · YouTube',
      videoId: 'WLWJy1eXX2c',
      url: 'https://www.youtube.com/watch?v=WLWJy1eXX2c',
      isLive: false
    }
  ];

  // Official public Audius REST API (no API key required)
  const AUDIUS_API_BASE = 'https://api.audius.co/v1';
  const AUDIUS_APP_NAME = 'FocusOS';

  // Legacy passive internet radio stations removed — pruned from savedStreams/playlists on startup
  const REMOVED_RADIO_IDS = [
    'radio_somafm_groovesalad',
    'radio_somafm_dronezone',
    'radio_somafm_deepspaceone',
    'radio_somafm_lush',
    'radio_somafm_spacestation',
    'radio_nightride_chillsynth',
    'radio_nightwave_plaza',
    'radio_paradise_mellow'
  ];

  const REMOVED_RADIO_URLS = [
    'https://ice1.somafm.com/groovesalad-128-mp3',
    'https://ice1.somafm.com/dronezone-128-mp3',
    'https://ice1.somafm.com/deepspaceone-128-mp3',
    'https://ice1.somafm.com/lush-128-mp3',
    'https://ice1.somafm.com/spacestation-128-mp3',
    'https://stream.nightride.fm/chillsynth.mp3',
    'https://radio.plaza.one/mp3',
    'https://stream.radioparadise.com/mellow-192'
  ];

  // Valid 100ms silent 16-bit PCM WAV (8000 Hz mono) for reliable Android gesture unlock
  const SILENT_WAV_URI = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

  // Procedural ambient WAV blob cache (up to 8 layers, instant re-toggle)
  const ambBlobCache = new Map();
  // Smart offline Opus cache tracking (synced with focus-os-audio-v1 Cache API)
  const cachedIds = new Set();
  const cachingIds = new Set();

  const AUDIO_SESSION_KEY = 'focus_os_audio_session';

  // Single central primary source mutex: 'builtin' | 'local' | 'stream' | null
  let primarySource = null;
  let loopMode = 'off'; // 'off' | 'all' | 'one'
  let musicLoop = false;

  let artworkPngUrl = null;
  let paused = false;
  let pausedAt = 0;
  let masterVolume = 1.0;
  let lastError = '';
  let listeners = [];
  let progressListeners = [];
  let streamProgressListeners = [];
  let onSkipCb = null;
  let onMusicEndedCb = null;
  let onStreamEndedCb = null;
  let onStreamMetaCb = null;
  let onLocalMetaUpdatedCb = null;

  // Native Android stream plugin state (NewPipeExtractor + Media3 MediaSessionService)
  let nativeListenersBound = false;
  let nativeLoadSeq = 0;
  let musicNativeEngine = false;
  let musicNativeCurrentTime = 0;
  let musicNativeDuration = 0;
  let musicNativePlaying = false;
  let musicNativeBuffering = false;
  let hydratedResume = null; // { source, trackId, positionSec, durationSec, streamMeta }

  function getNativeStreamPlugin() {
    if (
      window.Capacitor
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform()
      && window.Capacitor.Plugins
      && window.Capacitor.Plugins.NativeStream
    ) {
      return window.Capacitor.Plugins.NativeStream;
    }
    return null;
  }

  function isNativeStreamAvailable() {
    return Boolean(getNativeStreamPlugin());
  }

  // Persistent YouTube IFrame Player API state (Web PWA fallback)
  let ytApiPromise = null;
  let ytPlayer = null;
  let ytReady = false;
  let ytPollTimer = null;
  let ytPendingLoad = null;
  let ytControlsEnabled = false; // Default controls: 0 so YouTube red scrubber never pops up
  let ytPendingStartSec = 0;
  let ytPendingAutoPlay = true;
  const ytState = {
    active: false,
    videoId: null,
    playlistId: null,
    channelId: null,
    title: '',
    uploader: '',
    thumbnailUrl: '',
    url: '',
    isLive: false,
    isDirectStream: false,
    source: '',
    nativeEngine: false,
    playerState: -1, // YT.PlayerState: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
    currentTime: 0,
    duration: 0,
    volume: 75,
    muted: false,
    nativeControls: false,
    loading: false,
    error: '',
    errorCode: ''
  };

  function isBotCheckMessage(msg) {
    return /\bbot\b|sign[- ]?in|confirm you'?re not a bot|verify you are not a bot/i.test(String(msg || ''));
  }

  let directStreamEl = null;
  function ensureDirectStreamEl() {
    if (directStreamEl) return directStreamEl;
    const a = document.createElement('audio');
    a.preload = 'none';
    a.setAttribute('playsinline', '');
    a.style.display = 'none';
    a.dataset.focusAudio = 'direct-stream';
    if (document.body) {
      document.body.appendChild(a);
    } else {
      document.addEventListener('DOMContentLoaded', () => document.body.appendChild(a), { once: true });
    }
    a.addEventListener('playing', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      ytState.loading = false;
      ytState.error = '';
      ytState.errorCode = '';
      ytState.playerState = 1;
      paused = false;
      pausedAt = 0;
      syncMediaSession();
      emitStreamProgress();
      notify();
    });
    a.addEventListener('waiting', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      ytState.loading = true;
      ytState.playerState = 3;
      notify();
    });
    a.addEventListener('pause', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      if (a.ended) return;
      ytState.loading = false;
      ytState.playerState = 2;
      syncMediaSession();
      emitStreamProgress();
      notify();
    });
    a.addEventListener('timeupdate', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      if (Number.isFinite(a.currentTime) && a.currentTime >= 0) {
        ytState.currentTime = a.currentTime;
      }
      if (Number.isFinite(a.duration) && a.duration > 0) {
        ytState.duration = ytState.isLive ? 0 : a.duration;
      }
      emitStreamProgress();
    });
    a.addEventListener('loadedmetadata', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      if (Number.isFinite(a.duration) && a.duration > 0) {
        ytState.duration = ytState.isLive ? 0 : a.duration;
      } else {
        ytState.duration = 0;
      }
      emitStreamProgress();
      notify();
    });
    a.addEventListener('ended', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      ytState.loading = false;
      ytState.playerState = 0;
      emitStreamProgress();
      notify();
      if (onStreamEndedCb) onStreamEndedCb(ytState.videoId || ytState.url);
    });
    a.addEventListener('error', () => {
      if (primarySource !== 'stream' || !ytState.active || !ytState.isDirectStream || ytState.nativeEngine) return;
      ytState.loading = false;
      ytState.playerState = -1;
      ytState.errorCode = 'DIRECT_STREAM_ERROR';
      ytState.error = 'Could not play audio stream — check connection or tap Retry.';
      notify();
    });
    directStreamEl = a;
    return a;
  }

  function persistAudioSession() {
    try {
      const payload = {
        paused,
        pausedAt,
        primarySource,
        musicId: layers.music.trackId,
        amb1Id: layers.amb1.trackId,
        amb2Id: layers.amb2.trackId,
        streamVideoId: ytState.active ? ytState.videoId : null,
        times: {
          music: layers.music.savedTime || 0,
          amb1: layers.amb1.savedTime || 0,
          amb2: layers.amb2.savedTime || 0
        },
        savedAt: Date.now()
      };
      if (!payload.musicId && !payload.amb1Id && !payload.amb2Id && !payload.streamVideoId) {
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

  function applyNativeMusicVolume() {
    const native = getNativeStreamPlugin();
    if (!native || !musicNativeEngine) return;
    const effective = Math.min(1, Math.max(0, layers.music.volume * masterVolume));
    try {
      if (native.setMuted) native.setMuted({ muted: effective === 0 });
      if (native.setVolume) native.setVolume({ volume: effective });
    } catch (_) {}
  }

  function applyEffectiveVolume(L) {
    if (!L) return;
    if (L === layers.music && musicNativeEngine) {
      applyNativeMusicVolume();
      return;
    }
    if (L.rendering || !L.srcUrl) return;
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
    a.addEventListener('ended', () => {
      if (slotName === 'music' && layers.music.trackId && !layers.music.rendering && !a.loop) {
        if (onMusicEndedCb) onMusicEndedCb(layers.music.trackId);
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
    const canConvert = Boolean(window.Capacitor && typeof window.Capacitor.convertFileSrc === 'function');
    (Array.isArray(metaList) ? metaList : []).forEach((m) => {
      if (!m || !m.id) return;
      const artist = m.artist || 'Local Audio';
      const parts = [artist && artist !== 'Local Audio' ? artist : 'On-device'];
      const d = fmtDurShort(m.durationSec);
      if (d) parts.push(d);
      if (m.size) parts.push(fmtBytes(m.size));
      let artworkUrl = '';
      if (m.artworkPath && canConvert) {
        try {
          artworkUrl = window.Capacitor.convertFileSrc(m.artworkPath);
        } catch (_) {}
      }
      localTracks.push({
        id: m.id,
        genre: 'local',
        layer: 'music',
        local: true,
        name: m.title || 'Untitled Audio',
        artist,
        sub: parts.join(' · '),
        durationSec: Number(m.durationSec) || 0,
        size: Number(m.size) || 0,
        mimeType: m.mimeType || 'audio/*',
        filePath: m.filePath || '',
        artworkPath: m.artworkPath || '',
        artworkUrl,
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

  // ---------- AUDIUS / SOUNDCLOUD / YOUTUBE / DIRECT AUDIO URL PARSER + TRACKLIST PARSER ----------
  function isDirectAudioUrl(raw) {
    const input = String(raw || '').trim();
    if (!input) return false;
    let u;
    try {
      u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    } catch (_) {
      return false;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
      return false;
    }
    if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com') || host === 'audius.co') {
      return false;
    }
    const pathAndQuery = `${u.pathname}${u.search}`.toLowerCase();
    if (host === 'api.audius.co' && /\/v1\/tracks\/[^/]+\/stream/i.test(u.pathname)) return true;
    if (/\.(mp3|aac|m4a|ogg|oga|opus|flac|wav|m3u8)(\?|#|&|$)/i.test(pathAndQuery)) return true;
    if (/(^|\.)(ice\d*|stream|shoutcast|icecast)(\.|$)/i.test(host)) return true;
    if (/\/(stream|listen|live|mp3|aac)(\/|$|-|\?)/i.test(pathAndQuery)) return true;
    if (u.port && /\/;|\/stream|\/live|\/listen/i.test(pathAndQuery)) return true;
    return false;
  }

  function parseStreamUrl(raw) {
    const input = (raw || '').trim();
    if (!input) return null;

    // Raw 11-char video ID fallback
    if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
      return {
        label: 'YouTube Stream',
        source: 'youtube',
        videoId: input,
        playlistId: null,
        channelId: null,
        isLive: false,
        isDirectStream: false,
        url: `https://www.youtube.com/watch?v=${input}`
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
    if (!isYt) {
      if ((u.protocol === 'https:' || u.protocol === 'http:') && (host === 'soundcloud.com' || host.endsWith('.soundcloud.com'))) {
        const seg = (u.pathname.split('/').filter(Boolean).pop() || '')
          .replace(/[-_]+/g, ' ')
          .trim();
        const label = seg ? `${seg}` : 'SoundCloud Track';
        return {
          label,
          title: label,
          uploader: 'SoundCloud',
          source: 'soundcloud',
          videoId: null,
          playlistId: null,
          channelId: null,
          isLive: false,
          isDirectStream: false,
          url: u.href
        };
      }
      if ((u.protocol === 'https:' || u.protocol === 'http:') && host === 'api.audius.co' && /\/v1\/tracks\/[^/]+\/stream/i.test(u.pathname)) {
        return {
          label: 'Audius Track',
          title: 'Audius Track',
          uploader: 'Audius',
          source: 'audius',
          videoId: null,
          playlistId: null,
          channelId: null,
          isLive: false,
          isDirectStream: true,
          url: u.href
        };
      }
      if ((u.protocol === 'https:' || u.protocol === 'http:') && (host === 'audius.co' || host.endsWith('.audius.co'))) {
        const seg = (u.pathname.split('/').filter(Boolean).pop() || '')
          .replace(/[-_]+/g, ' ')
          .trim();
        return {
          label: seg || 'Audius Track',
          title: seg || 'Audius Track',
          uploader: 'Audius',
          source: 'audius',
          videoId: null,
          playlistId: null,
          channelId: null,
          isLive: false,
          isDirectStream: false,
          url: u.href
        };
      }
      if ((u.protocol === 'https:' || u.protocol === 'http:') && isDirectAudioUrl(u.href)) {
        const cleanHost = host.replace(/^ice\d*\./i, '');
        const seg = (u.pathname.split('/').filter(Boolean).pop() || '')
          .replace(/\.(mp3|aac|m4a|ogg|oga|opus|flac|wav|m3u8)$/i, '')
          .replace(/[-_]+/g, ' ')
          .trim();
        const label = seg ? `${cleanHost} — ${seg}` : cleanHost;
        const isStaticFile = /\.(mp3|aac|m4a|ogg|oga|opus|flac|wav)$/i.test(u.pathname)
          && !/(^|\.)(ice\d*|stream)(\.|$)/i.test(host);
        return {
          label,
          title: label,
          uploader: cleanHost,
          source: 'direct',
          videoId: null,
          playlistId: null,
          channelId: null,
          isLive: !isStaticFile,
          isDirectStream: true,
          url: u.href
        };
      }
      return null;
    }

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
        label: 'YouTube Live Stream',
        source: 'youtube',
        videoId: null,
        playlistId: null,
        channelId,
        isLive: true,
        url: `https://www.youtube.com/channel/${channelId}/live`
      };
    }
    if (videoId && playlistId) {
      return {
        label: host === 'music.youtube.com' ? 'YouTube Music Playlist' : 'YouTube Playlist',
        source: 'youtube',
        videoId,
        playlistId,
        channelId: null,
        isLive: false,
        url: input
      };
    }
    if (videoId) {
      return {
        label: host === 'music.youtube.com' ? 'YouTube Music Stream' : 'YouTube Stream',
        source: 'youtube',
        videoId,
        playlistId: null,
        channelId: null,
        isLive: false,
        url: input
      };
    }
    if (playlistId) {
      return {
        label: host === 'music.youtube.com' ? 'YouTube Music Playlist' : 'YouTube Playlist',
        source: 'youtube',
        videoId: null,
        playlistId,
        channelId: null,
        isLive: false,
        url: input
      };
    }
    return null;
  }

  function decodeHtmlEntities(raw) {
    let s = String(raw || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    s = s
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#0*39;/g, "'")
      .replace(/&#x0*27;/gi, "'")
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    return s;
  }

  function cleanChapterTitle(raw) {
    let s = String(raw || '').trim();
    // Strip leading track numbers like "1.", "02)", "3 -", "04:"
    s = s.replace(/^\d{1,3}\s*[\.\)\-:]\s+/, '');
    // Strip wrapping brackets/parens/hyphens/dashes/pipes/bullets
    s = s.replace(/^[\[\(\{\s\-–—|:•·\)\]]+/, '').replace(/[\]\)\}\s\-–—|:•·\(]+$/, '');
    // Collapse excess whitespace
    s = s.replace(/\s+/g, ' ').trim();
    if (!s || /^\d+$/.test(s)) return '';
    return s;
  }

  // Parses common YouTube timestamp tracklist formats:
  //   0:05:48 Debussy - Clair de Lune
  //   1:23:07 Bach - Prelude
  //   [00:15] WYS - Snowman
  //   1. WYS - Snowman (00:15) / 1. WYS – Snowman 00:15
  //   00:15 - WYS - Snowman / 00:15 WYS - Snowman
  // Matches 3-part H:MM:SS strictly BEFORE 2-part MM:SS so hours never split.
  function parseTracklist(text) {
    const decoded = decodeHtmlEntities(text);
    const lines = decoded.split(/\r?\n/);
    const hmsRe = /(?<![:\d])(\d{1,2}):(\d{2}):(\d{2})(?![:\d])/;
    const msRe = /(?<![:\d])(\d{1,2}):(\d{2})(?![:\d])/;
    const byTime = new Map();

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      let timeSec = null;
      let matchIdx = -1;
      let matchLen = 0;

      const hms = hmsRe.exec(line);
      if (hms) {
        timeSec = parseInt(hms[1], 10) * 3600 + parseInt(hms[2], 10) * 60 + parseInt(hms[3], 10);
        matchIdx = hms.index;
        matchLen = hms[0].length;
      } else {
        const ms = msRe.exec(line);
        if (ms) {
          timeSec = parseInt(ms[1], 10) * 60 + parseInt(ms[2], 10);
          matchIdx = ms.index;
          matchLen = ms[0].length;
        }
      }
      if (timeSec === null || Number.isNaN(timeSec) || timeSec < 0) continue;

      let before = line.slice(0, matchIdx);
      let after = line.slice(matchIdx + matchLen);
      if (before.endsWith('[') || before.endsWith('(')) before = before.slice(0, -1);
      if (after.startsWith(']') || after.startsWith(')')) after = after.slice(1);

      let title = '';
      if (matchIdx <= 8) {
        title = cleanChapterTitle(after.trim() ? after : before);
      } else {
        title = cleanChapterTitle(`${before} ${after}`);
      }
      if (!title) continue;
      if (!byTime.has(timeSec)) {
        byTime.set(timeSec, { timeSec, title });
      }
    }

    return Array.from(byTime.values()).sort((a, b) => a.timeSec - b.timeSec);
  }

  // ---------- ON-DEMAND SEARCH: AUDIUS (WEB + ANDROID) & SOUNDCLOUD (ANDROID NATIVE) ----------
  function mapAudiusTrack(t) {
    if (!t || !t.id) return null;
    const tid = String(t.id);
    const artwork = (t.artwork && (t.artwork['480x480'] || t.artwork['150x150'] || t.artwork['1000x1000'])) || '';
    const artist = (t.user && (t.user.name || t.user.handle)) || 'Audius Artist';
    const duration = Math.max(0, Number(t.duration) || 0);
    return {
      id: `audius_${tid}`,
      trackId: tid,
      title: String(t.title || 'Untitled Track'),
      artist: String(artist),
      uploader: String(artist),
      duration,
      durationSec: duration,
      artwork: String(artwork),
      thumbnailUrl: String(artwork),
      url: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(tid)}/stream?app_name=${encodeURIComponent(AUDIUS_APP_NAME)}`,
      permalink: t.permalink ? `https://audius.co${t.permalink}` : '',
      source: 'audius',
      isLive: false,
      isDirectStream: true
    };
  }

  async function searchAudius(query, limit = 20) {
    const q = String(query || '').trim();
    if (!q) return [];
    const capped = Math.max(1, Math.min(30, Number(limit) || 20));
    const url = `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(q)}&limit=${capped}&app_name=${encodeURIComponent(AUDIUS_APP_NAME)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Audius search failed (HTTP ${res.status})`);
    const json = await res.json();
    const rows = Array.isArray(json && json.data) ? json.data : [];
    return rows.map(mapAudiusTrack).filter(Boolean);
  }

  async function resolveAudiusUrl(rawUrl) {
    const target = String(rawUrl || '').trim();
    if (!target) return null;
    if (/^https?:\/\/api\.audius\.co\/v1\/tracks\/[^/]+\/stream/i.test(target)) {
      return {
        label: 'Audius Track',
        title: 'Audius Track',
        artist: 'Audius',
        uploader: 'Audius',
        url: target,
        source: 'audius',
        isLive: false,
        isDirectStream: true
      };
    }
    const apiUrl = `${AUDIUS_API_BASE}/resolve?url=${encodeURIComponent(target)}&app_name=${encodeURIComponent(AUDIUS_APP_NAME)}`;
    const res = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Could not resolve Audius link (HTTP ${res.status})`);
    const json = await res.json();
    const data = json && json.data;
    const track = Array.isArray(data) ? data[0] : data;
    const mapped = mapAudiusTrack(track);
    if (!mapped) throw new Error('Audius link did not resolve to a playable track.');
    return {
      ...mapped,
      label: mapped.title,
      permalink: target
    };
  }

  async function searchSoundCloud(query, limit = 15) {
    const q = String(query || '').trim();
    if (!q) return [];
    const native = getNativeStreamPlugin();
    if (!native || typeof native.searchSoundCloud !== 'function') {
      const err = new Error('SoundCloud search requires the Android APK — use Audius on web');
      err.code = 'NATIVE_REQUIRED';
      throw err;
    }
    const res = await native.searchSoundCloud({
      query: q,
      limit: Math.max(1, Math.min(25, Number(limit) || 15))
    });
    const rows = Array.isArray(res && res.results) ? res.results : [];
    return rows
      .filter((t) => t && t.url)
      .map((t) => {
        const duration = Math.max(0, Number(t.duration) || 0);
        const artwork = String(t.artwork || '');
        const artist = String(t.artist || 'SoundCloud Artist');
        return {
          id: `sc_${t.id || Math.random().toString(36).slice(2, 8)}`,
          title: String(t.title || 'Untitled Track'),
          artist,
          uploader: artist,
          duration,
          durationSec: duration,
          artwork,
          thumbnailUrl: artwork,
          url: String(t.url),
          source: 'soundcloud',
          isLive: false,
          isDirectStream: false
        };
      });
  }

  // ---------- PERSISTENT YOUTUBE IFRAME PLAYER API ----------
  function emitStreamProgress() {
    const p = getStreamProgress();
    streamProgressListeners.forEach((fn) => {
      try { fn(p); } catch (_) {}
    });
  }

  function stopStreamPoll() {
    if (ytPollTimer) {
      clearInterval(ytPollTimer);
      ytPollTimer = null;
    }
  }

  function startStreamPoll() {
    stopStreamPoll();
    ytPollTimer = setInterval(() => {
      if (!ytState.active || !ytPlayer || !ytReady) return;
      try {
        const cur = Number(ytPlayer.getCurrentTime && ytPlayer.getCurrentTime());
        const dur = Number(ytPlayer.getDuration && ytPlayer.getDuration());
        if (Number.isFinite(cur) && cur >= 0) ytState.currentTime = cur;
        if (Number.isFinite(dur) && dur >= 0) ytState.duration = dur;
      } catch (_) {}
      emitStreamProgress();
    }, 500);
  }

  function ensureNativeStreamListeners() {
    const plugin = getNativeStreamPlugin();
    if (!plugin || nativeListenersBound || typeof plugin.addListener !== 'function') return;
    nativeListenersBound = true;

    plugin.addListener('stateChange', (ev) => {
      if (!ev) return;
      const mode = ev.sourceMode || (primarySource === 'stream' ? 'stream' : '');

      if (mode === 'builtin' || mode === 'local') {
        if (primarySource !== mode || !musicNativeEngine || !layers.music.trackId) return;
        if (ev.trackId && ev.trackId !== layers.music.trackId) return;
        if (typeof ev.currentTimeSec === 'number' && Number.isFinite(ev.currentTimeSec)) {
          musicNativeCurrentTime = Math.max(0, ev.currentTimeSec);
          layers.music.savedTime = musicNativeCurrentTime;
        }
        if (typeof ev.durationSec === 'number' && Number.isFinite(ev.durationSec) && ev.durationSec > 0) {
          musicNativeDuration = ev.durationSec;
          layers.music.loopSec = ev.durationSec;
        }
        musicNativeBuffering = Boolean(ev.isBuffering);
        layers.music.rendering = musicNativeBuffering;
        if (ev.ended) {
          musicNativePlaying = false;
        } else if (ev.isPlaying) {
          musicNativePlaying = true;
          lastError = '';
          paused = false;
          pausedAt = 0;
        } else {
          musicNativePlaying = false;
          // Keep ambient layers synced if Android paused playback externally (e.g. headphone unplug)
          if (!ev.isBuffering && ev.playWhenReady === false && !paused) {
            paused = true;
            pausedAt = Date.now();
            ['amb1', 'amb2'].forEach((k) => {
              if (layers[k].trackId) {
                try { layers[k].el.pause(); } catch (_) {}
              }
            });
          }
        }
        emitProgress();
        notify();
        return;
      }

      if (primarySource !== 'stream' || !ytState.active) return;
      if (typeof ev.currentTimeSec === 'number' && Number.isFinite(ev.currentTimeSec)) {
        ytState.currentTime = Math.max(0, ev.currentTimeSec);
      }
      if (typeof ev.durationSec === 'number' && Number.isFinite(ev.durationSec)) {
        ytState.duration = ev.isLive ? 0 : Math.max(0, ev.durationSec);
      }
      if (typeof ev.isLive === 'boolean') ytState.isLive = ev.isLive;
      if (ev.title) ytState.title = ev.title;
      if (ev.uploader) ytState.uploader = ev.uploader;
      if (ev.thumbnailUrl) ytState.thumbnailUrl = ev.thumbnailUrl;
      if (ev.videoId) ytState.videoId = ev.videoId;
      ytState.loading = Boolean(ev.isBuffering);
      if (ev.ended) {
        ytState.playerState = 0;
      } else if (ev.isPlaying) {
        ytState.playerState = 1;
        ytState.error = '';
        paused = false;
        pausedAt = 0;
      } else if (ev.isBuffering) {
        ytState.playerState = 3;
      } else {
        ytState.playerState = 2;
      }
      syncMediaSession();
      emitStreamProgress();
      notify();
    });

    plugin.addListener('ended', (ev) => {
      const mode = (ev && ev.sourceMode) || (primarySource === 'stream' ? 'stream' : primarySource);
      if ((mode === 'local' || mode === 'builtin') && musicNativeEngine && primarySource === mode) {
        musicNativeBuffering = false;
        musicNativePlaying = false;
        layers.music.rendering = false;
        emitProgress();
        notify();
        if (loopMode !== 'one' && onMusicEndedCb) {
          onMusicEndedCb((ev && ev.trackId) || layers.music.trackId);
        }
        return;
      }
      if (primarySource !== 'stream' || !ytState.active) return;
      ytState.loading = false;
      ytState.playerState = 0;
      emitStreamProgress();
      notify();
      if (onStreamEndedCb) onStreamEndedCb((ev && ev.videoId) || ytState.videoId);
    });

    plugin.addListener('mediaAction', (ev) => {
      if (!ev || !ev.action) return;
      if (ev.action === 'next') {
        if (onSkipCb) onSkipCb(1); else skipTrack(1);
      } else if (ev.action === 'previous') {
        if (onSkipCb) onSkipCb(-1); else skipTrack(-1);
      } else if (ev.action === 'play') {
        if (paused && anyTrackSelected()) resume();
      } else if (ev.action === 'pause') {
        if (!paused && anyTrackSelected()) pause();
      }
    });

    plugin.addListener('error', (ev) => {
      const mode = (ev && ev.sourceMode) || '';
      if ((mode === 'builtin' || mode === 'local') && musicNativeEngine) {
        musicNativeBuffering = false;
        musicNativePlaying = false;
        layers.music.rendering = false;
        lastError = (ev && ev.message) || 'Audio playback error';
        notify();
        return;
      }
      if (primarySource !== 'stream' || !ytState.active) return;
      ytState.loading = false;
      const errMsg = (ev && ev.message) || 'Native stream error';
      const rawCode = (ev && ev.code) || '';
      ytState.error = errMsg;
      ytState.errorCode = (rawCode === 'BOT_CHECK' || isBotCheckMessage(errMsg)) ? 'BOT_CHECK' : rawCode;
      notify();
    });
  }

  function applyYtVolume() {
    const native = getNativeStreamPlugin();
    if (native && ytState.nativeEngine) {
      const effective = Math.min(1, Math.max(0, (ytState.volume / 100) * masterVolume));
      const muted = Boolean(ytState.muted || effective === 0);
      try {
        if (native.setMuted) native.setMuted({ muted });
        if (native.setVolume) native.setVolume({ volume: muted ? 0 : effective });
      } catch (_) {}
      return;
    }
    if (ytState.isDirectStream && directStreamEl) {
      const effective = Math.min(1, Math.max(0, (ytState.volume / 100) * masterVolume));
      const muted = Boolean(ytState.muted || effective === 0);
      directStreamEl.muted = muted;
      directStreamEl.volume = muted ? 0 : effective;
      return;
    }
    if (!ytPlayer || !ytReady) return;
    try {
      const effective = Math.round(Math.min(100, Math.max(0, ytState.volume * masterVolume)));
      if (ytState.muted || effective === 0) {
        if (ytPlayer.mute) ytPlayer.mute();
      } else {
        if (ytPlayer.unMute) ytPlayer.unMute();
        if (ytPlayer.setVolume) ytPlayer.setVolume(effective);
      }
    } catch (_) {}
  }

  function loadYouTubeApi() {
    if (isNativeStreamAvailable()) {
      return Promise.reject(new Error('NativeStream active — skipping YouTube IFrame API'));
    }
    if (window.YT && typeof window.YT.Player === 'function') {
      return Promise.resolve(window.YT);
    }
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise((resolve, reject) => {
      const prevReady = window.onYouTubeIframeAPIReady;
      const timer = setTimeout(() => {
        if (!window.YT || typeof window.YT.Player !== 'function') {
          ytApiPromise = null;
          reject(new Error('YouTube IFrame API load timeout'));
        }
      }, 15000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        if (typeof prevReady === 'function') {
          try { prevReady(); } catch (_) {}
        }
        resolve(window.YT);
      };
      const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existing) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        tag.onerror = () => {
          clearTimeout(timer);
          ytApiPromise = null;
          reject(new Error('Failed to load YouTube IFrame API'));
        };
        document.head.appendChild(tag);
      }
    });
    return ytApiPromise;
  }

  function executeYtLoad(info) {
    if (!ytPlayer || !ytReady || !info) return;
    try {
      ytState.loading = true;
      ytState.error = '';
      applyYtVolume();
      const startSec = Math.max(0, Number(info.startSeconds || ytPendingStartSec || 0));
      const shouldPlay = info.autoPlay !== false && ytPendingAutoPlay !== false;
      if (info.videoId) {
        if (shouldPlay && ytPlayer.loadVideoById) {
          ytPlayer.loadVideoById({ videoId: info.videoId, startSeconds: startSec });
        } else if (!shouldPlay && ytPlayer.cueVideoById) {
          ytPlayer.cueVideoById({ videoId: info.videoId, startSeconds: startSec });
        }
      } else if (info.playlistId) {
        ytPlayer.loadPlaylist({ list: info.playlistId, listType: 'playlist', index: 0 });
      } else if (info.channelId) {
        ytPlayer.loadPlaylist({ list: info.channelId, listType: 'user_uploads' });
      }
      ytPendingStartSec = 0;
      ytPendingAutoPlay = true;
      startStreamPoll();
      notify();
    } catch (_) {
      ytState.loading = false;
      ytState.error = 'Could not load YouTube stream';
      notify();
    }
  }

  async function ensureYtPlayer(initialInfo, startSeconds = 0, autoPlay = true) {
    if (ytPlayer && ytReady) return ytPlayer;
    if (ytPlayer && !ytReady) {
      ytPendingLoad = initialInfo || ytPendingLoad;
      ytPendingStartSec = startSeconds;
      ytPendingAutoPlay = autoPlay;
      return ytPlayer;
    }

    const mount = document.getElementById('yt-player-mount');
    if (!mount) throw new Error('Missing #yt-player-mount');

    ytPendingLoad = initialInfo || null;
    ytPendingStartSec = Math.max(0, Number(startSeconds) || 0);
    ytPendingAutoPlay = Boolean(autoPlay);
    await loadYouTubeApi();
    if (ytPlayer) return ytPlayer;

    const pVars = {
      controls: ytControlsEnabled ? 1 : 0,
      fs: 0,
      disablekb: 1,
      iv_load_policy: 3,
      rel: 0,
      playsinline: 1,
      enablejsapi: 1,
      autoplay: autoPlay ? 1 : 0
    };
    if (ytPendingStartSec > 0) {
      pVars.start = Math.floor(ytPendingStartSec);
    }
    if (window.location && /^https?:/.test(window.location.origin || '')) {
      pVars.origin = window.location.origin;
    }

    ytPlayer = new window.YT.Player('yt-player-mount', {
      height: '100%',
      width: '100%',
      videoId: (initialInfo && initialInfo.videoId) || undefined,
      host: 'https://www.youtube-nocookie.com',
      playerVars: pVars,
      events: {
        onReady: () => {
          ytReady = true;
          ytState.loading = false;
          applyYtVolume();
          if (ytPendingLoad && ytState.active) {
            const pending = ytPendingLoad;
            const pStart = ytPendingStartSec;
            const pPlay = ytPendingAutoPlay;
            ytPendingLoad = null;
            ytPendingStartSec = 0;
            ytPendingAutoPlay = true;
            if (initialInfo && pending.videoId && pending.videoId === initialInfo.videoId && !pending.playlistId) {
              try {
                if (pStart > 0 && ytPlayer.seekTo) ytPlayer.seekTo(pStart, true);
                if (pPlay && ytPlayer.playVideo) ytPlayer.playVideo();
                else if (!pPlay && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
              } catch (_) {}
              startStreamPoll();
            } else {
              executeYtLoad({ ...pending, startSeconds: pStart, autoPlay: pPlay });
            }
          }
          notify();
          emitStreamProgress();
        },
        onStateChange: (ev) => {
          const code = ev && typeof ev.data === 'number' ? ev.data : -1;
          ytState.playerState = code;
          if (!ytState.active) return;

          if (code === 1) { // PLAYING
            ytState.loading = false;
            ytState.error = '';
            paused = false;
            pausedAt = 0;
            startStreamPoll();
          } else if (code === 2) { // PAUSED
            ytState.loading = false;
            if (primarySource === 'stream') {
              paused = true;
              pausedAt = Date.now();
            }
            try {
              const cur = Number(ytPlayer.getCurrentTime && ytPlayer.getCurrentTime());
              if (Number.isFinite(cur) && cur >= 0) ytState.currentTime = cur;
            } catch (_) {}
          } else if (code === 3) { // BUFFERING
            ytState.loading = true;
          } else if (code === 0) { // ENDED
            ytState.loading = false;
            if (onStreamEndedCb) onStreamEndedCb(ytState.videoId);
          }
          syncMediaSession();
          emitStreamProgress();
          notify();
        },
        onError: (ev) => {
          const code = ev && ev.data;
          ytState.loading = false;
          if (code === 101 || code === 150) {
            ytState.error = 'Embed blocked by owner — use Open in Browser';
          } else if (code === 100) {
            ytState.error = 'Video unavailable or removed';
          } else {
            ytState.error = 'Stream playback error';
          }
          notify();
        }
      }
    });
    return ytPlayer;
  }

  async function setYtControlsEnabled(enabled) {
    const next = Boolean(enabled);
    if (ytControlsEnabled === next) return ytControlsEnabled;
    ytControlsEnabled = next;
    ytState.nativeControls = next;

    if (!ytPlayer) {
      notify();
      return ytControlsEnabled;
    }

    let resumeSec = Number(ytState.currentTime) || 0;
    const wasActive = Boolean(ytState.active && primarySource === 'stream');
    const wasPlaying = wasActive && !paused && (ytState.playerState === 1 || ytState.playerState === 3);
    try {
      if (ytPlayer.getCurrentTime) {
        const cur = Number(ytPlayer.getCurrentTime());
        if (Number.isFinite(cur) && cur >= 0) resumeSec = cur;
      }
    } catch (_) {}
    ytState.currentTime = resumeSec;

    const info = wasActive ? {
      videoId: ytState.videoId,
      playlistId: ytState.playlistId,
      channelId: ytState.channelId,
      title: ytState.title,
      url: ytState.url,
      isLive: ytState.isLive
    } : null;

    stopStreamPoll();
    try {
      if (ytPlayer.destroy) ytPlayer.destroy();
    } catch (_) {}
    ytPlayer = null;
    ytReady = false;

    const host = document.getElementById('yt-persistent-host');
    if (host && !document.getElementById('yt-player-mount')) {
      const mount = document.createElement('div');
      mount.id = 'yt-player-mount';
      host.insertBefore(mount, host.firstChild);
    }

    notify();
    if (info) {
      ytState.loading = true;
      notify();
      try {
        await ensureYtPlayer(info, resumeSec, wasPlaying);
      } catch (_) {
        ytState.loading = false;
        ytState.error = 'Could not switch YouTube UI';
        notify();
      }
    }
    return ytControlsEnabled;
  }

  function toggleYtControls() {
    return setYtControlsEnabled(!ytControlsEnabled);
  }

  function isYtControlsEnabled() {
    return ytControlsEnabled;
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
    // When native ExoPlayer + MediaSessionService owns the active primary track,
    // don't compete with a duplicate WebView notification card.
    if (isNativeStreamAvailable() && (musicNativeEngine || (ytState.active && ytState.nativeEngine))) {
      navigator.mediaSession.playbackState = 'none';
      try { navigator.mediaSession.metadata = null; } catch (_) {}
      return;
    }
    const activeSlots = ['music', 'amb1', 'amb2'].filter((s) => Boolean(layers[s].trackId));
    const hasStream = ytState.active && primarySource === 'stream';
    if (activeSlots.length === 0 && !hasStream) {
      navigator.mediaSession.playbackState = 'none';
      try { navigator.mediaSession.metadata = null; } catch (_) {}
      return;
    }

    const parts = [];
    let primaryLabel = 'Study Soundscapes';
    let artist = 'Focus OS';
    if (hasStream) {
      parts.push(ytState.title || 'YouTube Stream');
      primaryLabel = 'YouTube Stream';
    }
    const trks = activeSlots.map((s) => getTrack(layers[s].trackId)).filter(Boolean);
    trks.forEach((t, idx) => {
      parts.push(t.name);
      if (!hasStream && idx === 0) {
        artist = t.local ? 'Local Library' : 'Focus OS';
        primaryLabel = t.local ? 'Focus OS' : (getGenre(t.genre)?.name || 'Study Soundscapes');
      }
    });

    const anyAudioAudible = activeSlots.some((s) => !layers[s].el.paused && Boolean(layers[s].srcUrl));
    const isPlayingNow = (hasStream && ytState.playerState === 1) || (anyAudioAudible && !paused);
    const art = getArtworkPng();
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: parts.join(' + ') || 'Focus OS Audio',
        artist,
        album: primaryLabel,
        artwork: art ? [{ src: art, sizes: '192x192', type: 'image/png' }] : []
      });
    } catch (_) {}

    navigator.mediaSession.playbackState = isPlayingNow ? 'playing' : 'paused';

    const dur = hasStream
      ? (ytState.duration > 0 ? ytState.duration : 0)
      : Math.max(0, ...activeSlots.map((s) => layers[s].loopSec || 0));
    if (dur > 0 && navigator.mediaSession.setPositionState) {
      try {
        const pos = hasStream ? Math.min(dur, Math.max(0, ytState.currentTime || 0)) : Math.min(dur, Math.max(0, layers.music.savedTime || 0));
        navigator.mediaSession.setPositionState({ duration: dur, playbackRate: 1.0, position: pos });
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

  function resetNativeMusicFlags() {
    musicNativeEngine = false;
    musicNativeCurrentTime = 0;
    musicNativeDuration = 0;
    musicNativePlaying = false;
    musicNativeBuffering = false;
  }

  function clearLayer(slotName, opts = {}) {
    const L = layers[slotName];
    if (!L) return;
    L.reqToken++;
    L.rendering = false;
    L.trackId = null;
    L.loopSec = 0;
    L.savedTime = 0;
    L.needsReload = false;
    if (slotName === 'music' && musicNativeEngine) {
      const native = getNativeStreamPlugin();
      resetNativeMusicFlags();
      if (native && !opts.skipNativeStop) {
        try {
          if (native.stop) native.stop().catch(() => {});
        } catch (_) {}
      }
    }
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

  async function startSlotUrl(L, url, isTemp, loopSec, shouldLoop = true, startSec = 0) {
    releaseLayerUrl(L);
    L.srcUrl = url;
    L.isTempObjectUrl = isTemp;
    L.loopSec = loopSec;
    L.savedTime = Math.max(0, Number(startSec) || 0);
    L.needsReload = false;
    L.rendering = false;

    try { L.el.pause(); } catch (_) {}
    L.el.src = url;
    L.el.loop = Boolean(shouldLoop);
    L.el.muted = false;
    applyEffectiveVolume(L);
    L.el.load();

    await waitForAudioReady(L.el);

    if (L.savedTime > 0) {
      const maxDur = Number.isFinite(L.el.duration) && L.el.duration > 0 ? L.el.duration : (loopSec || 0);
      if (maxDur > 0.5) {
        try {
          const target = Math.min(Math.max(0, maxDur - 0.25), L.savedTime);
          L.el.currentTime = target;
          L.savedTime = target;
        } catch (_) {}
      }
    }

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
    return 'amb2';
  }

  // Strictly enforces single primarySource mutex across 'builtin' | 'local' | 'stream'
  // Independent ambient bus (amb1, amb2) is NEVER stopped when switching primary sources!
  function stopPrimaryOtherThan(nextSource, skipNativeStop = false) {
    if (nextSource !== 'stream' && ytState.active) {
      stopStreamInternal(false, skipNativeStop);
    }
    if (nextSource !== 'builtin' && nextSource !== 'local') {
      if (layers.music.trackId) clearLayer('music', { skipNativeStop });
    } else if (primarySource && primarySource !== nextSource) {
      // Switching between 'builtin' and 'local' -> stop previous track immediately
      if (layers.music.trackId) clearLayer('music', { skipNativeStop });
    }
  }

  function stopStreamInternal(emit = true, skipNativeStop = false) {
    stopStreamPoll();
    ytPendingLoad = null;
    nativeLoadSeq++;
    const native = getNativeStreamPlugin();
    if (native && ytState.nativeEngine && !skipNativeStop) {
      try {
        if (native.stop) native.stop().catch(() => {});
      } catch (_) {}
    } else if (!ytState.nativeEngine) {
      if (directStreamEl) {
        try {
          directStreamEl.pause();
          directStreamEl.removeAttribute('src');
          directStreamEl.load();
        } catch (_) {}
      }
      try {
        if (ytPlayer && ytReady && ytPlayer.stopVideo) {
          ytPlayer.stopVideo();
        } else if (ytPlayer && ytReady && ytPlayer.pauseVideo) {
          ytPlayer.pauseVideo();
        }
      } catch (_) {}
    }
    ytState.active = false;
    ytState.nativeEngine = false;
    ytState.isDirectStream = false;
    ytState.loading = false;
    ytState.playerState = -1;
    ytState.currentTime = 0;
    ytState.duration = 0;
    ytState.uploader = '';
    ytState.thumbnailUrl = '';
    ytState.error = '';
    ytState.errorCode = '';
    if (primarySource === 'stream') {
      primarySource = null;
      if (hydratedResume && hydratedResume.source === 'stream') hydratedResume = null;
    }
    if (emit) {
      if (!anyTrackSelected()) {
        paused = false;
        pausedAt = 0;
      }
      persistAudioSession();
      syncMediaSession();
      emitProgress();
      emitStreamProgress();
      notify();
    }
  }

  async function loadStream(info) {
    if (!info || (!info.videoId && !info.playlistId && !info.channelId && !info.url)) return false;

    const native = getNativeStreamPlugin();
    hydratedResume = null;
    // 1. Stop any playing Built-in or Local primary source BEFORE starting stream
    // On native Android, skip intermediate native.stop() because native.loadAndPlay replaces the ExoPlayer MediaItem cleanly.
    stopPrimaryOtherThan('stream', Boolean(native));
    if (layers.music.trackId) clearLayer('music', { skipNativeStop: Boolean(native) });

    primarySource = 'stream';
    paused = false;
    pausedAt = 0;
    lastError = '';

    const targetUrl = info.url || (info.videoId ? `https://www.youtube.com/watch?v=${info.videoId}` : '');
    const isAudiusUrl = /audius\.co/i.test(targetUrl);
    const isSoundCloudUrl = /soundcloud\.com/i.test(targetUrl);
    const isDirect = Boolean(
      info.isDirectStream
      || (!info.videoId && !info.playlistId && !info.channelId && targetUrl && isDirectAudioUrl(targetUrl))
    );
    const artUrl = String(info.thumbnailUrl || info.artwork || '');
    const artistName = String(info.artist || info.uploader || '');
    const streamSource = info.source || (isAudiusUrl ? 'audius' : (isSoundCloudUrl ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
    const initDur = Math.max(0, Number(info.duration || info.durationSec) || 0);
    const isLiveStream = typeof info.isLive === 'boolean'
      ? info.isLive
      : (isDirect ? (!isAudiusUrl && !/\.(mp3|aac|m4a|ogg|oga|opus|flac|wav)(\?|#|$)/i.test(targetUrl)) : false);

    if (native) {
      ensureNativeStreamListeners();
      if (!targetUrl) return false;

      const sameNativeLoaded = !info.forceReload
        && !ytState.error
        && ytState.active
        && ytState.nativeEngine
        && ((isDirect && ytState.isDirectStream && ytState.url === targetUrl)
          || (!isDirect && info.videoId && info.videoId === ytState.videoId && !info.playlistId)
          || (!isDirect && isSoundCloudUrl && ytState.url === targetUrl));

      ytState.active = true;
      ytState.nativeEngine = true;
      ytState.isDirectStream = isDirect;
      ytState.source = streamSource;
      ytState.videoId = isDirect ? null : (info.videoId || null);
      ytState.playlistId = isDirect ? null : (info.playlistId || null);
      ytState.channelId = isDirect ? null : (info.channelId || null);
      ytState.title = info.title || info.label || info.name || (isAudiusUrl ? 'Audius Track' : (isSoundCloudUrl ? 'SoundCloud Track' : (isDirect ? 'Audio Stream' : 'YouTube Stream')));
      ytState.uploader = artistName || (isAudiusUrl ? 'Audius' : (isSoundCloudUrl ? 'SoundCloud' : ''));
      ytState.thumbnailUrl = artUrl;
      ytState.url = targetUrl;
      ytState.isLive = isLiveStream;
      ytState.error = '';
      ytState.errorCode = '';

      if (sameNativeLoaded) {
        try {
          if (native.resume) await native.resume();
        } catch (_) {}
        ytState.playerState = 1;
        persistAudioSession();
        syncMediaSession();
        emitStreamProgress();
        notify();
        return true;
      }

      const seq = ++nativeLoadSeq;
      ytState.currentTime = 0;
      ytState.duration = isLiveStream ? 0 : initDur;
      ytState.loading = true;
      ytState.playerState = 3;
      notify();

      try {
        applyYtVolume();
        const payload = {
          url: targetUrl,
          startAtSec: isDirect && isLiveStream ? 0 : Math.max(0, Number(info.startSeconds) || 0),
          titleOverride: info.titleOverride || info.title || info.label || info.name || '',
          uploader: artistName,
          thumbnailUrl: artUrl,
          isDirectStream: isDirect
        };
        if (typeof info.isLive === 'boolean') payload.isLive = info.isLive;
        else if (isAudiusUrl || isSoundCloudUrl) payload.isLive = false;
        const res = await native.loadAndPlay(payload);
        if (seq !== nativeLoadSeq || !ytState.active || primarySource !== 'stream') {
          return false;
        }
        if (res && res.cancelled) return false;
        if (res) {
          if (typeof res.isDirectStream === 'boolean') ytState.isDirectStream = res.isDirectStream;
          if (res.videoId) ytState.videoId = ytState.isDirectStream ? null : res.videoId;
          if (res.title) ytState.title = res.title;
          if (res.uploader) ytState.uploader = res.uploader;
          if (typeof res.durationSec === 'number' && res.durationSec > 0) ytState.duration = res.isLive ? 0 : Math.max(0, res.durationSec);
          if (typeof res.isLive === 'boolean') ytState.isLive = res.isLive;
          if (res.thumbnailUrl) ytState.thumbnailUrl = res.thumbnailUrl;
          if (onStreamMetaCb && !ytState.isDirectStream) {
            try { onStreamMetaCb(res); } catch (_) {}
          }
        }
        applyYtVolume();
        ytState.loading = false;
        ytState.playerState = 1;
        persistAudioSession();
        syncMediaSession();
        emitStreamProgress();
        notify();
        return true;
      } catch (err) {
        if (seq === nativeLoadSeq) {
          ytState.loading = false;
          ytState.playerState = -1;
          const errMsg = (err && (err.message || err.errorMessage)) || (isDirect ? 'Could not play audio stream' : 'Could not extract native audio stream');
          const rawCode = (err && (err.code || err.errorCode)) || '';
          ytState.error = errMsg;
          ytState.errorCode = (!isDirect && (rawCode === 'BOT_CHECK' || isBotCheckMessage(errMsg))) ? 'BOT_CHECK' : rawCode;
          notify();
        }
        return false;
      }
    }

    // Web PWA fallback: HTML5 <audio> for direct Audius / audio stream URLs
    if (isDirect) {
      if (!targetUrl) return false;
      stopStreamPoll();
      ytPendingLoad = null;
      try {
        if (ytPlayer && ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
      } catch (_) {}

      const a = ensureDirectStreamEl();
      const sameDirectLoaded = !info.forceReload
        && !ytState.error
        && ytState.active
        && !ytState.nativeEngine
        && ytState.isDirectStream
        && ytState.url === targetUrl
        && Boolean(a.src);

      ytState.active = true;
      ytState.nativeEngine = false;
      ytState.isDirectStream = true;
      ytState.source = streamSource;
      ytState.videoId = null;
      ytState.playlistId = null;
      ytState.channelId = null;
      ytState.title = info.title || info.label || info.name || (isAudiusUrl ? 'Audius Track' : 'Audio Stream');
      ytState.uploader = artistName || (isAudiusUrl ? 'Audius' : '');
      ytState.thumbnailUrl = artUrl;
      ytState.url = targetUrl;
      ytState.isLive = isLiveStream;
      ytState.error = '';
      ytState.errorCode = '';

      if (sameDirectLoaded) {
        try {
          applyYtVolume();
          await a.play();
        } catch (_) {
          ytState.loading = false;
          ytState.playerState = 2;
          notify();
          return false;
        }
        ytState.playerState = 1;
        persistAudioSession();
        syncMediaSession();
        emitStreamProgress();
        notify();
        return true;
      }

      ytState.currentTime = 0;
      ytState.duration = isLiveStream ? 0 : initDur;
      ytState.loading = true;
      ytState.playerState = 3;
      notify();

      try {
        a.pause();
        a.src = targetUrl;
        applyYtVolume();
        a.load();
        await a.play();
        ytState.loading = false;
        ytState.playerState = 1;
        persistAudioSession();
        syncMediaSession();
        emitStreamProgress();
        notify();
        return true;
      } catch (_) {
        ytState.loading = false;
        ytState.playerState = -1;
        ytState.errorCode = 'DIRECT_STREAM_ERROR';
        ytState.error = 'Could not play audio stream — check connection or tap Retry.';
        notify();
        return false;
      }
    }

    // Web PWA fallback: persistent YouTube IFrame Player API
    if (directStreamEl) {
      try {
        directStreamEl.pause();
        directStreamEl.removeAttribute('src');
        directStreamEl.load();
      } catch (_) {}
    }
    const sameLoaded = ytState.active
      && !ytState.isDirectStream
      && ytPlayer
      && ytReady
      && ((info.videoId && info.videoId === ytState.videoId && !info.playlistId)
        || (info.playlistId && info.playlistId === ytState.playlistId && !info.videoId));

    ytState.active = true;
    ytState.nativeEngine = false;
    ytState.isDirectStream = false;
    ytState.source = streamSource;
    ytState.videoId = info.videoId || null;
    ytState.playlistId = info.playlistId || null;
    ytState.channelId = info.channelId || null;
    ytState.title = info.label || info.title || info.name || 'YouTube Stream';
    ytState.uploader = artistName;
    ytState.thumbnailUrl = artUrl;
    ytState.url = info.url || (info.videoId ? `https://www.youtube.com/watch?v=${info.videoId}` : '');
    ytState.isLive = Boolean(info.isLive);
    ytState.error = '';
    ytState.errorCode = '';

    if (sameLoaded) {
      // Already loaded in persistent player -> simply resume without re-cueing
      try {
        ytPlayer.playVideo();
        startStreamPoll();
      } catch (_) {}
      persistAudioSession();
      syncMediaSession();
      notify();
      return true;
    }

    ytState.currentTime = 0;
    ytState.duration = 0;
    ytState.loading = true;
    ytState.playerState = 3;
    notify();

    try {
      await ensureYtPlayer(info, Math.max(0, Number(info.startSeconds) || 0), true);
      if (ytReady && ytState.active) {
        executeYtLoad(info);
      }
      persistAudioSession();
      syncMediaSession();
      emitStreamProgress();
      notify();
      return true;
    } catch (_) {
      ytState.loading = false;
      ytState.error = 'Could not load YouTube Player API';
      notify();
      return false;
    }
  }

  function pauseStream() {
    if (!ytState.active) return;
    paused = true;
    pausedAt = Date.now();
    const native = getNativeStreamPlugin();
    if (native && ytState.nativeEngine) {
      try {
        if (native.pause) native.pause().catch(() => {});
      } catch (_) {}
    } else if (ytState.isDirectStream && directStreamEl) {
      try {
        if (Number.isFinite(directStreamEl.currentTime) && directStreamEl.currentTime >= 0) {
          ytState.currentTime = directStreamEl.currentTime;
        }
        directStreamEl.pause();
      } catch (_) {}
    } else {
      try {
        if (ytPlayer && ytReady && ytPlayer.getCurrentTime) {
          const cur = Number(ytPlayer.getCurrentTime());
          if (Number.isFinite(cur) && cur >= 0) ytState.currentTime = cur;
        }
        if (ytPlayer && ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
      } catch (_) {}
    }
    ytState.playerState = 2;
    persistAudioSession();
    syncMediaSession();
    emitStreamProgress();
    notify();
  }

  function resumeStream() {
    if (!ytState.active) return;
    if (hydratedResume && hydratedResume.source === 'stream') {
      const hr = hydratedResume;
      const meta = hr.streamMeta || {};
      const startSec = Math.max(0, Number(ytState.currentTime || hr.positionSec) || 0);
      hydratedResume = null;
      loadStream({
        label: meta.title || ytState.title || 'YouTube Stream',
        title: meta.title || ytState.title || 'YouTube Stream',
        uploader: meta.uploader || ytState.uploader || '',
        thumbnailUrl: meta.thumbnailUrl || ytState.thumbnailUrl || '',
        videoId: meta.videoId || ytState.videoId || null,
        playlistId: meta.playlistId || ytState.playlistId || null,
        channelId: meta.channelId || ytState.channelId || null,
        url: meta.url || ytState.url || '',
        isLive: Boolean(meta.isLive || ytState.isLive),
        isDirectStream: Boolean(meta.isDirectStream || ytState.isDirectStream),
        startSeconds: startSec,
        forceReload: true
      });
      return;
    }
    paused = false;
    pausedAt = 0;
    lastError = '';
    const native = getNativeStreamPlugin();
    if (native && ytState.nativeEngine) {
      try {
        applyYtVolume();
        if (native.resume) native.resume().catch(() => {});
      } catch (_) {}
    } else if (ytState.isDirectStream && directStreamEl) {
      try {
        applyYtVolume();
        if (!directStreamEl.src && ytState.url) directStreamEl.src = ytState.url;
        directStreamEl.play().catch(() => {});
      } catch (_) {}
    } else {
      try {
        if (ytPlayer && ytReady && ytPlayer.playVideo) ytPlayer.playVideo();
        startStreamPoll();
      } catch (_) {}
    }
    ytState.playerState = 1;
    persistAudioSession();
    syncMediaSession();
    emitStreamProgress();
    notify();
  }

  function stopStream() {
    stopStreamInternal(true);
  }

  function seekStream(seconds, forcePlay = false) {
    if (!ytState.active) return;
    const sec = Math.max(0, Number(seconds) || 0);
    ytState.currentTime = sec;
    if (hydratedResume && hydratedResume.source === 'stream') {
      hydratedResume.positionSec = sec;
      emitStreamProgress();
      if (forcePlay) resumeStream();
      else notify();
      return;
    }
    const native = getNativeStreamPlugin();
    if (native && ytState.nativeEngine) {
      try {
        if (native.seekTo) native.seekTo({ seconds: sec }).catch(() => {});
        if (forcePlay && native.resume) {
          native.resume().catch(() => {});
          paused = false;
          pausedAt = 0;
          ytState.playerState = 1;
        }
      } catch (_) {}
      emitStreamProgress();
      syncMediaSession();
      notify();
      return;
    }
    if (ytState.isDirectStream && directStreamEl) {
      try {
        if (!ytState.isLive && Number.isFinite(directStreamEl.duration) && directStreamEl.duration > 0) {
          directStreamEl.currentTime = Math.min(directStreamEl.duration, sec);
        }
        if (forcePlay) {
          directStreamEl.play().catch(() => {});
          paused = false;
          pausedAt = 0;
          ytState.playerState = 1;
        }
      } catch (_) {}
      emitStreamProgress();
      syncMediaSession();
      notify();
      return;
    }
    if (!ytPlayer || !ytReady) return;
    try {
      if (ytPlayer.seekTo) ytPlayer.seekTo(sec, true);
      if (forcePlay && ytPlayer.playVideo) {
        ytPlayer.playVideo();
        paused = false;
        pausedAt = 0;
        ytState.playerState = 1;
        startStreamPoll();
      }
    } catch (_) {}
    emitStreamProgress();
    syncMediaSession();
    notify();
  }

  function setStreamVolume(val) {
    const v = Math.round(Math.min(100, Math.max(0, Number(val))));
    ytState.volume = v;
    if (v > 0 && ytState.muted) ytState.muted = false;
    applyYtVolume();
    notify();
  }

  function toggleStreamMute() {
    ytState.muted = !ytState.muted;
    applyYtVolume();
    notify();
    return ytState.muted;
  }

  function getStreamProgress() {
    if (!ytState.active) {
      return { active: false, currentTime: 0, duration: 0, isLive: false, pct: 0 };
    }
    const dur = Number(ytState.duration) || 0;
    const cur = Number(ytState.currentTime) || 0;
    const isLive = Boolean(ytState.isLive && dur <= 0) || dur <= 0;
    const pct = !isLive && dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    return { active: true, currentTime: cur, duration: dur, isLive, pct };
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read audio blob'));
      reader.readAsDataURL(blob);
    });
  }

  function guessExtFromMime(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
    if (m.includes('ogg') || m.includes('opus')) return 'opus';
    if (m.includes('wav')) return 'wav';
    if (m.includes('flac')) return 'flac';
    if (m.includes('webm')) return 'webm';
    return 'mp3';
  }

  async function ensureNativeLocalFilePath(native, trk) {
    if (trk.filePath) return trk;
    if (!window.FocusDB || !FocusDB.getLocalTrack || !native.stageLocalBase64) {
      throw new Error('Local audio file missing');
    }
    const rec = await FocusDB.getLocalTrack(trk.id);
    if (rec && rec.filePath) {
      trk.filePath = rec.filePath;
      trk.artworkPath = rec.artworkPath || trk.artworkPath || '';
      trk.artist = rec.artist || trk.artist || 'Local Audio';
      return trk;
    }
    if (!rec || !rec.blob) {
      throw new Error('Local audio file missing');
    }
    const base64Data = await blobToBase64(rec.blob);
    const ext = guessExtFromMime(rec.mimeType || rec.blob.type);
    const staged = await native.stageLocalBase64({
      id: trk.id,
      filename: `${rec.title || trk.name || trk.id}.${ext}`,
      base64Data
    });
    if (!staged || !staged.filePath) {
      throw new Error('Could not stage local audio');
    }
    const updatedRec = {
      id: trk.id,
      title: staged.title || rec.title || trk.name || 'Untitled Audio',
      artist: staged.artist || rec.artist || 'Local Audio',
      mimeType: staged.mimeType || rec.mimeType || 'audio/mpeg',
      size: Number(staged.size) || Number(rec.size) || 0,
      durationSec: Number(staged.durationSec) || Number(rec.durationSec) || 0,
      filePath: staged.filePath,
      artworkPath: staged.artworkPath || '',
      addedAt: Number(rec.addedAt) || Date.now()
    };
    if (FocusDB.putLocalTrack) {
      await FocusDB.putLocalTrack(updatedRec);
    }
    trk.filePath = updatedRec.filePath;
    trk.artworkPath = updatedRec.artworkPath;
    trk.artist = updatedRec.artist;
    if (updatedRec.durationSec > 0) trk.durationSec = updatedRec.durationSec;
    if (window.Capacitor && typeof window.Capacitor.convertFileSrc === 'function' && updatedRec.artworkPath) {
      try { trk.artworkUrl = window.Capacitor.convertFileSrc(updatedRec.artworkPath); } catch (_) {}
    }
    if (onLocalMetaUpdatedCb) {
      try { onLocalMetaUpdatedCb(); } catch (_) {}
    }
    return trk;
  }

  async function playMusicInSlot(trk, opts = {}) {
    const startSec = Math.max(0, Number(opts && opts.startSec) || 0);
    const nextSource = trk.local ? 'local' : 'builtin';
    const native = getNativeStreamPlugin();
    hydratedResume = null;
    // Enforce mutex: stop YouTube stream or previous primary source BEFORE starting new track
    // Skip intermediate native.stop() on native Android because playAsset/playLocalFile swaps MediaItem directly.
    stopPrimaryOtherThan(nextSource, Boolean(native));
    primarySource = nextSource;

    const L = layers.music;
    const token = ++L.reqToken;
    L.trackId = trk.id;
    L.rendering = true;
    paused = false;
    pausedAt = 0;
    lastError = '';

    if (native && ((trk.local && native.playLocalFile) || (!trk.local && native.playAsset))) {
      ensureNativeStreamListeners();
      // Silence WebView <audio> element so only native ExoPlayer outputs this track
      try { L.el.pause(); } catch (_) {}
      L.el.removeAttribute('src');
      releaseLayerUrl(L);

      musicNativeEngine = true;
      musicNativeCurrentTime = startSec;
      musicNativeDuration = Number(trk.durationSec) || 0;
      musicNativePlaying = false;
      musicNativeBuffering = true;
      L.loopSec = Number(trk.durationSec) || 0;
      L.savedTime = startSec;
      L.needsReload = false;
      notify();

      try {
        applyNativeMusicVolume();
        if (trk.local) {
          const readyTrk = await ensureNativeLocalFilePath(native, trk);
          if (token !== L.reqToken) return null;
          await native.playLocalFile({
            filePath: readyTrk.filePath,
            title: readyTrk.name,
            artist: readyTrk.artist || 'Local Audio',
            artworkPath: readyTrk.artworkPath || '',
            loop: loopMode === 'one',
            trackId: readyTrk.id
          });
        } else {
          const genreName = getGenre(trk.genre)?.name || 'Focus OS';
          await native.playAsset({
            assetPath: trk.src,
            title: trk.name,
            artist: genreName,
            loop: loopMode === 'one',
            trackId: trk.id
          });
        }
        if (token !== L.reqToken) return null;
        if (startSec > 0 && native.seekTo) {
          try { await native.seekTo({ seconds: startSec }); } catch (_) {}
        }
        applyNativeMusicVolume();
        persistAudioSession();
        syncMediaSession();
        emitProgress();
        notify();
        return trk.id;
      } catch (err) {
        if (token === L.reqToken) {
          clearLayer('music');
          if (primarySource === nextSource) primarySource = null;
          lastError = (err && (err.message || err.errorMessage)) || 'Could not load track';
          notify();
        }
        return null;
      }
    }

    // Web PWA fallback (HTML <audio>)
    resetNativeMusicFlags();
    primeLayer(L);
    notify();

    try {
      const { url, isTemp } = await resolveMusicPlayableUrl(trk);
      if (token !== L.reqToken) {
        if (isTemp) URL.revokeObjectURL(url);
        return null;
      }
      await startSlotUrl(L, url, isTemp, trk.durationSec || 38, loopMode === 'one', startSec);
      persistAudioSession();
      return trk.id;
    } catch (_) {
      if (token === L.reqToken) {
        clearLayer('music');
        if (primarySource === nextSource) primarySource = null;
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
      pausedAt = 0;
      lastError = '';
      await startSlotUrl(L, cached.url, false, cached.loopSec, true);
      persistAudioSession();
      return trk.id;
    }

    primeLayer(L);
    const token = ++L.reqToken;
    L.trackId = trk.id;
    L.rendering = true;
    paused = false;
    pausedAt = 0;
    lastError = '';
    notify();

    try {
      const entry = await renderAmbienceLayer(trk.id);
      ambBlobCache.set(trk.id, entry);
      if (token !== L.reqToken) return null;
      await startSlotUrl(L, entry.url, false, entry.loopSec, true);
      persistAudioSession();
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
      if (hydratedResume && hydratedResume.trackId === trackId && paused) {
        await resume();
        return trackId;
      }
      if (L.trackId === trackId && !paused && !L.rendering) {
        pause();
        return trackId;
      }
      if (L.trackId === trackId && paused && (musicNativeEngine || (L.srcUrl && !L.needsReload && !L.el.error))) {
        resume();
        return trackId;
      }
      return playMusicInSlot(trk);
    }

    // Independent ambient bus (up to 2 simultaneous layers alongside ANY primary source!)
    const existingSlot = findAmbienceSlot(trackId);
    if (existingSlot) {
      const L = layers[existingSlot];
      if (!paused && !L.rendering) {
        clearLayer(existingSlot);
        if (!anyTrackSelected()) {
          paused = false;
          pausedAt = 0;
        }
        persistAudioSession();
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
    pausedAt = 0;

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
    if (targetMusic) {
      jobs.push(playMusicInSlot(targetMusic));
    } else {
      clearLayer('music');
      if (primarySource !== 'stream') primarySource = null;
    }

    if (targetAmbIds[0]) jobs.push(playAmbienceInSlot('amb1', getTrack(targetAmbIds[0])));
    else clearLayer('amb1');

    if (targetAmbIds[1]) jobs.push(playAmbienceInSlot('amb2', getTrack(targetAmbIds[1])));
    else clearLayer('amb2');

    await Promise.all(jobs);
    syncMediaSession();
    notify();
  }

  function anyTrackSelected() {
    return Boolean(layers.music.trackId || layers.amb1.trackId || layers.amb2.trackId || ytState.active);
  }

  function isActivelyPlaying() {
    if (ytState.active && primarySource === 'stream' && (ytState.playerState === 1 || ytState.playerState === 3 || ytState.loading) && !paused) {
      return true;
    }
    if (musicNativeEngine && layers.music.trackId && (musicNativePlaying || musicNativeBuffering) && !paused) {
      return true;
    }
    return ['music', 'amb1', 'amb2'].some((k) => {
      if (k === 'music' && musicNativeEngine) return false;
      const L = layers[k];
      return Boolean(L.trackId && (!L.el.paused || L.rendering) && !paused);
    });
  }

  // Strictly pauses in-place: NEVER resets src, NEVER calls load(), NEVER re-cues YouTube!
  function pause() {
    if (!anyTrackSelected()) return;
    paused = true;
    pausedAt = Date.now();
    ['music', 'amb1', 'amb2'].forEach((k) => {
      const L = layers[k];
      if (!L.trackId) return;
      if (k === 'music' && musicNativeEngine) {
        musicNativePlaying = false;
        const native = getNativeStreamPlugin();
        if (native && native.pause) {
          try { native.pause().catch(() => {}); } catch (_) {}
        }
        return;
      }
      if (Number.isFinite(L.el.currentTime) && L.el.currentTime >= 0) {
        L.savedTime = L.el.currentTime;
      }
      try { L.el.pause(); } catch (_) {}
    });
    if (ytState.active && primarySource === 'stream') {
      const native = getNativeStreamPlugin();
      if (native && ytState.nativeEngine) {
        try {
          if (native.pause) native.pause().catch(() => {});
        } catch (_) {}
      } else {
        try {
          if (ytPlayer && ytReady && ytPlayer.getCurrentTime) {
            const cur = Number(ytPlayer.getCurrentTime());
            if (Number.isFinite(cur) && cur >= 0) ytState.currentTime = cur;
          }
          if (ytPlayer && ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
        } catch (_) {}
      }
      ytState.playerState = 2;
    }
    persistAudioSession();
    syncMediaSession();
    emitProgress();
    emitStreamProgress();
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
      L.el.loop = trk.layer === 'music' ? (loopMode === 'one') : true;
      L.el.muted = false;
      applyEffectiveVolume(L);
      L.el.load();

      await waitForAudioReady(L.el);
      if (token !== L.reqToken || paused) {
        L.rendering = false;
        return false;
      }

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
        if (trk.layer !== 'music') ambBlobCache.delete(trk.id);
        return reloadAndPlaySlot(slotName, false);
      }
      return false;
    }
  }

  // Strictly resumes in-place from exact paused timestamp without reloading healthy media!
  async function resume() {
    if (hydratedResume) {
      const hr = hydratedResume;
      if (hr.source === 'stream') {
        resumeStream();
        return;
      }
      const trk = getTrack(hr.trackId);
      if (trk) {
        const startSec = Math.max(0, Number(layers.music.savedTime || hr.positionSec) || 0);
        await playMusicInSlot(trk, { startSec });
        return;
      }
      hydratedResume = null;
    }

    const activeSlots = ['music', 'amb1', 'amb2'].filter((k) => Boolean(layers[k].trackId));
    const hasStream = ytState.active && primarySource === 'stream';
    if (activeSlots.length === 0 && !hasStream) return;

    paused = false;
    pausedAt = 0;
    lastError = '';

    if (hasStream) {
      const native = getNativeStreamPlugin();
      if (native && ytState.nativeEngine) {
        try {
          applyYtVolume();
          if (native.resume) native.resume().catch(() => {});
        } catch (_) {}
      } else {
        try {
          if (ytPlayer && ytReady && ytPlayer.playVideo) ytPlayer.playVideo();
          startStreamPoll();
        } catch (_) {}
      }
      ytState.playerState = 1;
    }

    if (musicNativeEngine && layers.music.trackId) {
      const native = getNativeStreamPlugin();
      if (native && native.resume) {
        try {
          applyNativeMusicVolume();
          native.resume().catch(() => {});
        } catch (_) {}
      }
      musicNativePlaying = true;
    }

    syncMediaSession();
    emitStreamProgress();
    notify();

    const recoverySlots = [];
    const playPromises = [];

    for (const k of activeSlots) {
      if (k === 'music' && musicNativeEngine) continue;
      const L = layers[k];
      // Only reload if the element truly lost its src or hit an error — never on normal pause!
      const broken = L.needsReload
        || !L.srcUrl
        || !L.el.src
        || Boolean(L.el.error);

      if (broken) {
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
      const anyPlayingLocal = activeSlots.some((k) => (k === 'music' && musicNativeEngine) || !layers[k].el.paused);
      if (results.some((ok) => !ok) && !anyPlayingLocal && !hasStream) {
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

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        ['music', 'amb1', 'amb2'].forEach((k) => {
          if (k === 'music' && musicNativeEngine) return;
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
          if (k === 'music' && musicNativeEngine) return false;
          const L = layers[k];
          return L.trackId && !L.rendering && (L.needsReload || Boolean(L.el.error) || !L.el.src);
        });
        if (!paused && anyDead) {
          resume();
        } else {
          syncMediaSession();
          emitProgress();
          emitStreamProgress();
        }
      }
    });
  }

  function stopLayer(slotName) {
    if (slotName === 'stream') {
      stopStream();
      return;
    }
    clearLayer(slotName);
    if (slotName === 'music' && primarySource !== 'stream') {
      primarySource = null;
      hydratedResume = null;
    }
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
    stopStreamInternal(false);
    primarySource = null;
    hydratedResume = null;
    paused = false;
    pausedAt = 0;
    lastError = '';
    persistAudioSession();
    syncMediaSession();
    emitProgress();
    emitStreamProgress();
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
    applyYtVolume();
  }

  function setLoopMode(mode) {
    const valid = mode === 'one' || mode === 'all' ? mode : 'off';
    loopMode = valid;
    musicLoop = valid === 'one';
    if (primarySource === 'local' || primarySource === 'builtin') {
      if (musicNativeEngine) {
        const native = getNativeStreamPlugin();
        if (native && native.setLoopMode) {
          try { native.setLoopMode({ repeatOne: musicLoop }).catch(() => {}); } catch (_) {}
        } else if (native && native.setRepeatMode) {
          try { native.setRepeatMode({ loop: musicLoop }).catch(() => {}); } catch (_) {}
        }
      } else if (layers.music.el) {
        layers.music.el.loop = musicLoop;
      }
    }
    notify();
    return loopMode;
  }

  function getLoopMode() {
    return loopMode;
  }

  function setMusicLoop(shouldLoop) {
    setLoopMode(shouldLoop ? 'one' : (loopMode === 'one' ? 'off' : loopMode));
  }

  function getProgress() {
    if (primarySource === 'stream' && ytState.active) {
      const sp = getStreamProgress();
      return { currentTime: sp.currentTime, duration: sp.duration, pct: sp.pct, isLive: sp.isLive };
    }
    if (hydratedResume && (hydratedResume.source === 'builtin' || hydratedResume.source === 'local') && layers.music.trackId === hydratedResume.trackId) {
      const dur = Math.max(0, Number(layers.music.loopSec || hydratedResume.durationSec) || 0);
      const cur = Math.max(0, Number(layers.music.savedTime || hydratedResume.positionSec) || 0);
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
      return { currentTime: cur, duration: dur, pct, isLive: false };
    }
    if (musicNativeEngine && layers.music.trackId) {
      const dur = musicNativeDuration > 0 ? musicNativeDuration : (layers.music.loopSec || 0);
      const cur = Math.max(0, musicNativeCurrentTime || 0);
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
      return { currentTime: cur, duration: dur, pct, isLive: false };
    }
    const slot = layers.music.trackId ? layers.music
      : (layers.amb1.trackId ? layers.amb1 : (layers.amb2.trackId ? layers.amb2 : null));
    if (!slot || !slot.trackId || slot.rendering) {
      return { currentTime: 0, duration: 0, pct: 0, isLive: false };
    }
    const dur = (Number.isFinite(slot.el.duration) && slot.el.duration > 0)
      ? slot.el.duration
      : (slot.loopSec || 0);
    const cur = Number.isFinite(slot.el.currentTime) ? slot.el.currentTime : 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    return { currentTime: cur, duration: dur, pct, isLive: false };
  }

  function seekPct(pct) {
    if (primarySource === 'stream' && ytState.active) {
      if (ytState.duration > 0) {
        const clamped = Math.min(1, Math.max(0, Number(pct)));
        seekStream(clamped * ytState.duration, false);
      }
      return;
    }
    if (hydratedResume && (hydratedResume.source === 'builtin' || hydratedResume.source === 'local') && layers.music.trackId === hydratedResume.trackId) {
      const dur = Math.max(0, Number(layers.music.loopSec || hydratedResume.durationSec) || 0);
      if (dur <= 0) return;
      const clamped = Math.min(1, Math.max(0, Number(pct)));
      const targetSec = clamped * dur;
      layers.music.savedTime = targetSec;
      hydratedResume.positionSec = targetSec;
      emitProgress();
      return;
    }
    if (musicNativeEngine && layers.music.trackId) {
      const dur = musicNativeDuration > 0 ? musicNativeDuration : (layers.music.loopSec || 0);
      if (dur <= 0) return;
      const clamped = Math.min(1, Math.max(0, Number(pct)));
      const targetSec = clamped * dur;
      musicNativeCurrentTime = targetSec;
      layers.music.savedTime = targetSec;
      const native = getNativeStreamPlugin();
      if (native && native.seekTo) {
        try { native.seekTo({ seconds: targetSec }).catch(() => {}); } catch (_) {}
      }
      emitProgress();
      return;
    }
    const slot = layers.music.trackId ? layers.music
      : (layers.amb1.trackId ? layers.amb1 : (layers.amb2.trackId ? layers.amb2 : null));
    if (!slot || !slot.trackId || slot.rendering) return;
    const dur = Number.isFinite(slot.el.duration) && slot.el.duration > 0 ? slot.el.duration : 0;
    if (dur <= 0) return;
    const clamped = Math.min(1, Math.max(0, Number(pct)));
    try {
      slot.el.currentTime = clamped * dur;
      slot.savedTime = slot.el.currentTime;
      emitProgress();
    } catch (_) {}
  }

  function getState() {
    const activeIds = [layers.music.trackId, layers.amb1.trackId, layers.amb2.trackId].filter(Boolean);
    const hasStream = ytState.active && primarySource === 'stream';
    const anyActive = activeIds.length > 0 || hasStream;
    const activeCount = activeIds.length + (hasStream ? 1 : 0);
    return {
      primarySource,
      loopMode,
      paused,
      isPlaying: isActivelyPlaying(),
      error: lastError || (hasStream ? ytState.error : ''),
      musicId: layers.music.trackId,
      amb1Id: layers.amb1.trackId,
      amb2Id: layers.amb2.trackId,
      ambienceId: layers.amb1.trackId || layers.amb2.trackId,
      musicRendering: layers.music.rendering,
      amb1Rendering: layers.amb1.rendering,
      amb2Rendering: layers.amb2.rendering,
      musicNativeEngine: Boolean(musicNativeEngine),
      masterVol: masterVolume,
      musicVol: layers.music.volume,
      amb1Vol: layers.amb1.volume,
      amb2Vol: layers.amb2.volume,
      stream: {
        active: hasStream,
        videoId: ytState.videoId,
        playlistId: ytState.playlistId,
        channelId: ytState.channelId,
        title: ytState.title,
        uploader: ytState.uploader,
        thumbnailUrl: ytState.thumbnailUrl,
        url: ytState.url,
        nativeEngine: Boolean(ytState.nativeEngine),
        isDirectStream: Boolean(ytState.isDirectStream),
        source: ytState.source || '',
        isLive: Boolean(ytState.isLive && ytState.duration <= 0),
        playerState: ytState.playerState,
        currentTime: ytState.currentTime,
        duration: ytState.duration,
        volume: ytState.volume,
        muted: ytState.muted,
        nativeControls: ytState.nativeControls,
        loading: ytState.loading,
        error: ytState.error,
        errorCode: ytState.errorCode || ''
      },
      activeCount,
      activeIds,
      anyActive,
      anyRendering: layers.music.rendering || layers.amb1.rendering || layers.amb2.rendering || (hasStream && ytState.loading),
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

  function onStreamProgress(cb) {
    streamProgressListeners.push(cb);
  }

  function setSkipHandler(cb) {
    onSkipCb = cb;
  }

  function setOnMusicEnded(cb) {
    onMusicEndedCb = cb;
  }

  function setOnStreamEnded(cb) {
    onStreamEndedCb = cb;
  }

  function setOnStreamMeta(cb) {
    onStreamMetaCb = cb;
  }

  function setOnLocalMetaUpdated(cb) {
    onLocalMetaUpdatedCb = cb;
  }

  async function deleteNativeLocalFile(filePath, artworkPath) {
    const native = getNativeStreamPlugin();
    if (!native || !native.deleteLocalFile) return false;
    try {
      await native.deleteLocalFile({ filePath: filePath || '', artworkPath: artworkPath || '' });
      return true;
    } catch (_) {
      return false;
    }
  }

  function hydratePaused(payload) {
    if (!payload || !payload.source || !payload.trackId) return false;
    const source = payload.source;
    const pos = Math.max(0, Number(payload.positionSec) || 0);
    const dur = Math.max(0, Number(payload.durationSec) || 0);

    // Never auto-play, never load network streams, never touch NewPipeExtractor
    clearLayer('music', { skipNativeStop: true });
    stopStreamInternal(false, true);
    lastError = '';
    paused = true;
    pausedAt = Date.now();

    if (source === 'stream') {
      const sm = payload.streamMeta;
      if (!sm || (!sm.videoId && !sm.url)) return false;
      primarySource = 'stream';
      ytState.active = true;
      ytState.nativeEngine = isNativeStreamAvailable();
      ytState.videoId = sm.videoId || null;
      ytState.playlistId = sm.playlistId || null;
      ytState.channelId = sm.channelId || null;
      ytState.title = sm.title || 'YouTube Stream';
      ytState.uploader = sm.uploader || '';
      ytState.thumbnailUrl = sm.thumbnailUrl || '';
      ytState.url = sm.url || (sm.videoId ? `https://www.youtube.com/watch?v=${sm.videoId}` : '');
      ytState.isLive = Boolean(sm.isLive);
      ytState.isDirectStream = Boolean(sm.isDirectStream || (!sm.videoId && !sm.playlistId && !sm.channelId && sm.url && isDirectAudioUrl(sm.url)));
      ytState.loading = false;
      ytState.error = '';
      ytState.errorCode = '';
      ytState.playerState = 2;
      ytState.duration = sm.isLive ? 0 : dur;
      ytState.currentTime = sm.isLive ? 0 : (dur > 0 ? Math.min(dur, pos) : pos);
      hydratedResume = {
        source: 'stream',
        trackId: String(payload.trackId),
        positionSec: ytState.currentTime,
        durationSec: ytState.duration,
        streamMeta: { ...sm }
      };
      emitStreamProgress();
      emitProgress();
      notify();
      return true;
    }

    const trk = getTrack(payload.trackId);
    if (!trk || trk.layer !== 'music') return false;
    const resolvedDur = dur > 0 ? dur : (Number(trk.durationSec) || 0);
    const clampedPos = resolvedDur > 0 ? Math.min(resolvedDur, pos) : pos;
    primarySource = trk.local ? 'local' : 'builtin';
    layers.music.trackId = trk.id;
    layers.music.loopSec = resolvedDur;
    layers.music.savedTime = clampedPos;
    layers.music.rendering = false;
    layers.music.needsReload = true;
    musicNativeEngine = false;
    musicNativeCurrentTime = clampedPos;
    musicNativeDuration = resolvedDur;
    musicNativePlaying = false;
    musicNativeBuffering = false;
    hydratedResume = {
      source: primarySource,
      trackId: trk.id,
      positionSec: clampedPos,
      durationSec: resolvedDur,
      streamMeta: null
    };
    emitProgress();
    notify();
    return true;
  }

  function isHydratedPaused() {
    return Boolean(hydratedResume);
  }

  function getLastPlaybackSnapshot() {
    if (primarySource === 'stream' && ytState.active) {
      const tid = ytState.videoId || ytState.url;
      if (!tid) return null;
      return {
        source: 'stream',
        trackId: String(tid),
        positionSec: ytState.isLive ? 0 : Math.max(0, Number(ytState.currentTime) || 0),
        durationSec: ytState.isLive ? 0 : Math.max(0, Number(ytState.duration) || 0),
        streamMeta: {
          videoId: ytState.videoId || null,
          playlistId: ytState.playlistId || null,
          channelId: ytState.channelId || null,
          title: ytState.title || 'YouTube Stream',
          uploader: ytState.uploader || '',
          thumbnailUrl: ytState.thumbnailUrl || '',
          url: ytState.url || (ytState.videoId ? `https://www.youtube.com/watch?v=${ytState.videoId}` : ''),
          isLive: Boolean(ytState.isLive)
        }
      };
    }
    if (layers.music.trackId && (primarySource === 'builtin' || primarySource === 'local')) {
      const p = getProgress();
      return {
        source: primarySource,
        trackId: layers.music.trackId,
        positionSec: Math.max(0, Number(p.currentTime) || 0),
        durationSec: Math.max(0, Number(p.duration) || 0),
        streamMeta: null
      };
    }
    return null;
  }

  async function refreshTrackMetadata(trackId) {
    if (!trackId) return;
    if (layers.music.trackId === trackId) {
      syncMediaSession();
      const native = getNativeStreamPlugin();
      const trk = getTrack(trackId);
      // On native Android, update MediaSession title/artist immediately if actively playing local file
      if (native && musicNativeEngine && !paused && trk && trk.local && trk.filePath && native.playLocalFile) {
        const curSec = Math.max(0, Number(musicNativeCurrentTime) || 0);
        try {
          await native.playLocalFile({
            filePath: trk.filePath,
            title: trk.name,
            artist: trk.artist || 'Local Audio',
            artworkPath: trk.artworkPath || '',
            loop: loopMode === 'one',
            trackId: trk.id
          });
          if (curSec > 0.5 && native.seekTo) {
            await native.seekTo({ seconds: curSec });
          }
        } catch (_) {}
      }
      notify();
    }
  }

  return {
    AUDIO_CACHE_NAME,
    DELETED_TRACK_IDS,
    GENRES,
    TRACKS,
    localTracks,
    STREAM_PRESETS,
    REMOVED_RADIO_IDS,
    REMOVED_RADIO_URLS,
    AUDIUS_API_BASE,
    AUDIUS_APP_NAME,
    isDirectAudioUrl,
    isNativeStreamAvailable,
    searchAudius,
    resolveAudiusUrl,
    searchSoundCloud,
    getAllTracks,
    getBuiltinTracks,
    getTrack,
    getGenre,
    ensureCatalogLoaded,
    isCatalogLoaded,
    isCatalogLoading,
    getCatalogError,
    setLocalTrackMeta,
    deleteNativeLocalFile,
    parseStreamUrl,
    parseTracklist,
    loadStream,
    pauseStream,
    resumeStream,
    stopStream,
    seekStream,
    setStreamVolume,
    toggleStreamMute,
    setYtControlsEnabled,
    toggleYtControls,
    isYtControlsEnabled,
    getStreamProgress,
    toggleTrack,
    applyMix,
    play: toggleTrack,
    pause,
    resume,
    hydratePaused,
    isHydratedPaused,
    getLastPlaybackSnapshot,
    refreshTrackMetadata,
    stopLayer,
    stopAll,
    stop: stopAll,
    skipTrack,
    setLayerVolume,
    setMasterVolume,
    setLoopMode,
    getLoopMode,
    setMusicLoop,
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
    onStreamProgress,
    setSkipHandler,
    setOnMusicEnded,
    setOnStreamEnded,
    setOnStreamMeta,
    setOnLocalMetaUpdated
  };
})();

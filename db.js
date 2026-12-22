// Focus OS v15 — IndexedDB Offline Storage Engine
window.FocusDB = (() => {
  const DB_NAME = 'FocusOS_DB';
  const DB_VERSION = 3;
  let db = null;

  const DEFAULT_SETTINGS = {
    dayResetHour: 5,
    monochrome: false,
    keepAwake: true,
    pomoWorkMin: 50,
    pomoBreakMin: 10,
    pomoChimes: true,
    autoDnd: false,
    breakMinSec: 30,
    breakTags: ['#meals', '#bathroom', '#rest', '#other'],
    activeSubjectId: 'subj_physics',
    lastSessionEnd: null,
    stepLineColor: '#FF6B1A',
    studyconPack: 'knight',
    dailyGoalHours: 0,
    streakMinMin: 30,
    favoriteSounds: ['rainy_rhodes', 'nocturne_cm', 'light_rain'],
    savedMixes: [],
    lastStreamUrl: '',
    dismissedStreamPresets: [],
    savedStreams: [],
    localPlaylists: [],
    streamPlaylists: [],
    musicShuffle: false,
    musicLoopMode: 'off',
    musicSortPrefs: {},
    lastPlayback: null,
    streamVolume: 75,
    streamMuted: false,
    soundVolume: 0.45,
    masterVolume: 1.0,
    musicVolume: 0.48,
    ambienceVolume: 0.36,
    ambienceVolume2: 0.28,
    lastBackupAt: null
  };

  const DEFAULT_SUBJECTS = [
    { id: 'subj_physics', name: 'Physics', color: '#E84A7F', targetMin: 0 },
    { id: 'subj_bio', name: 'Bio', color: '#4CAF70', targetMin: 0 },
    { id: 'subj_orgchem', name: 'Org Chem', color: '#5C8DF6', targetMin: 0 }
  ];

  function open() {
    return new Promise((resolve, reject) => {
      if (db) return resolve(db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains('events')) {
          d.createObjectStore('events', { keyPath: 'id' });
        }
        if (!d.objectStoreNames.contains('subjects')) {
          d.createObjectStore('subjects', { keyPath: 'id' });
        }
        if (!d.objectStoreNames.contains('sessions')) {
          const s = d.createObjectStore('sessions', { keyPath: 'id' });
          s.createIndex('startTime', 'startTime');
        }
        if (!d.objectStoreNames.contains('breaks')) {
          const b = d.createObjectStore('breaks', { keyPath: 'id' });
          b.createIndex('startTime', 'startTime');
        }
        if (!d.objectStoreNames.contains('meta')) {
          d.createObjectStore('meta', { keyPath: 'key' });
        }
        if (!d.objectStoreNames.contains('localTracks')) {
          const lt = d.createObjectStore('localTracks', { keyPath: 'id' });
          lt.createIndex('addedAt', 'addedAt');
        }
        if (!d.objectStoreNames.contains('streamChapters')) {
          d.createObjectStore('streamChapters', { keyPath: 'videoId' });
        }
      };
      req.onsuccess = async () => {
        db = req.result;
        await seedIfNeeded();
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(storeName, mode = 'readonly') {
    return db.transaction(storeName, mode).objectStore(storeName);
  }

  function getAll(storeName) {
    return new Promise((resolve, reject) => {
      const req = tx(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function getOne(storeName, key) {
    return new Promise((resolve, reject) => {
      const req = tx(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function put(storeName, obj) {
    return new Promise((resolve, reject) => {
      const req = tx(storeName, 'readwrite').put(obj);
      req.onsuccess = () => resolve(obj);
      req.onerror = () => reject(req.error);
    });
  }

  function del(storeName, key) {
    return new Promise((resolve, reject) => {
      const req = tx(storeName, 'readwrite').delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function clearStore(storeName) {
    return new Promise((resolve, reject) => {
      const req = tx(storeName, 'readwrite').clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // Stream metadata only via cursor so audio Blobs stay out of JS heap until played
  function getLocalTrackMeta() {
    return new Promise((resolve, reject) => {
      const store = tx('localTracks', 'readonly');
      const idx = store.indexNames.contains('addedAt') ? store.index('addedAt') : store;
      const req = idx.openCursor(null, 'prev');
      const list = [];
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return resolve(list);
        const v = cursor.value;
        if (v && v.id) {
          list.push({
            id: v.id,
            title: v.title || 'Untitled Audio',
            artist: v.artist || 'Local Audio',
            mimeType: v.mimeType || 'audio/*',
            size: Number(v.size) || 0,
            durationSec: Number(v.durationSec) || 0,
            filePath: v.filePath || '',
            artworkPath: v.artworkPath || '',
            addedAt: Number(v.addedAt) || 0
          });
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  }

  function getLocalTrack(id) {
    return getOne('localTracks', id);
  }

  function putLocalTrack(record) {
    return put('localTracks', record);
  }

  function delLocalTrack(id) {
    return del('localTracks', id);
  }

  function getStreamChapters(videoId) {
    if (!videoId) return Promise.resolve(null);
    return getOne('streamChapters', videoId);
  }

  function getAllStreamChapters() {
    return getAll('streamChapters');
  }

  function putStreamChapters(videoId, chapters) {
    return put('streamChapters', {
      videoId,
      updatedAt: Date.now(),
      chapters: Array.isArray(chapters) ? chapters : []
    });
  }

  function delStreamChapters(videoId) {
    return del('streamChapters', videoId);
  }

  async function getSettings() {
    const rows = await getAll('meta');
    const found = rows.find((r) => r.key === 'settings');
    return { ...DEFAULT_SETTINGS, ...(found ? found.value : {}) };
  }

  async function saveSettings(settings) {
    await put('meta', { key: 'settings', value: settings });
    return settings;
  }

  async function seedIfNeeded() {
    const subjects = await getAll('subjects');
    if (subjects.length === 0) {
      for (const s of DEFAULT_SUBJECTS) {
        await put('subjects', s);
      }
    }
    const rows = await getAll('meta');
    if (!rows.find((r) => r.key === 'settings')) {
      await put('meta', { key: 'settings', value: DEFAULT_SETTINGS });
    }
  }

  // Computes logical study date ('YYYY-MM-DD') honoring custom dayResetHour
  function getStudyDateKey(timestampMs, resetHour) {
    const shifted = new Date(timestampMs - resetHour * 3600 * 1000);
    const y = shifted.getFullYear();
    const m = String(shifted.getMonth() + 1).padStart(2, '0');
    const d = String(shifted.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Default study-log backup strictly excludes localTracks binary blobs
  async function exportAll() {
    const [events, subjects, sessions, breaks, settings, streamChapters] = await Promise.all([
      getAll('events'),
      getAll('subjects'),
      getAll('sessions'),
      getAll('breaks'),
      getSettings(),
      getAll('streamChapters').catch(() => [])
    ]);
    return { version: 2, exportedAt: Date.now(), settings, subjects, events, sessions, breaks, streamChapters };
  }

  async function importAll(payload) {
    if (!payload || !Array.isArray(payload.subjects)) {
      throw new Error('Invalid backup file');
    }
    for (const store of ['events', 'subjects', 'sessions', 'breaks']) {
      await clearStore(store);
    }
    for (const s of payload.subjects) await put('subjects', s);
    for (const ev of payload.events || []) await put('events', ev);
    for (const ses of payload.sessions || []) await put('sessions', ses);
    for (const br of payload.breaks || []) await put('breaks', br);
    if (Array.isArray(payload.streamChapters)) {
      await clearStore('streamChapters');
      for (const ch of payload.streamChapters) {
        if (ch && ch.videoId) await put('streamChapters', ch);
      }
    }
    if (payload.settings) {
      await saveSettings({ ...DEFAULT_SETTINGS, ...payload.settings });
    }
  }

  return {
    open,
    getAll,
    put,
    del,
    getLocalTrackMeta,
    getLocalTrack,
    putLocalTrack,
    delLocalTrack,
    getStreamChapters,
    getAllStreamChapters,
    putStreamChapters,
    delStreamChapters,
    getSettings,
    saveSettings,
    getStudyDateKey,
    exportAll,
    importAll
  };
})();

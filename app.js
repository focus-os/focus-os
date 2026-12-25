// Focus OS v14 — Lazy Opus Catalog, Midnight Lo-Fi Library, On-Device Local Files & Stream Presets
(() => {
  const SWATCH_COLORS = [
    '#E84A7F', '#4CAF70', '#5C8DF6', '#F2994A',
    '#BB6BD9', '#56CCF2', '#F2C94C', '#EB5757'
  ];

  const STEP_LINE_COLORS = [
    '#FF6B1A', '#FFFFFF', '#E84A7F', '#4CAF70',
    '#5C8DF6', '#F2C94C', '#BB6BD9', '#56CCF2'
  ];

  const PIXEL_SHIFT_STEPS = [
    [0, 0], [2, 0], [2, 2], [0, 2],
    [-2, 2], [-2, 0], [-2, -2], [0, -2], [2, -2]
  ];

  const ACTIVE_TIMER_KEY = 'focus_os_active_timer';
  const MAIN_VIEWS = ['events', 'timer', 'stats', 'music'];
  const NAV_ORDER = ['events', 'timer', 'stats', 'music', 'settings'];

  let state = {
    view: 'events',
    prevView: 'events',
    activeSettingsPage: null, // null | 'appearance' | 'typography' | 'timer' | 'data' | 'about'
    typoTarget: 'ui',         // 'ui' | 'timer'
    typoGenre: 'obsidian',    // genre id | 'favorites' | 'custom'
    typoSearch: '',
    typoPreviewSec: 128 * 86400 + 23 * 3600 + 56 * 60 + 52,
    eventTab: 'active',
    statsTab: 'day',
    settings: null,
    storageCounts: { sessions: 0, events: 0, subjects: 0, breaks: 0, localTracks: 0, customFonts: 0 },
    subjects: [],
    events: [],
    sessions: [],
    breaks: [],
    timerMode: 'stopwatch', // 'stopwatch' | 'pomodoro'
    pomoPhase: 'work',      // 'work' | 'break'
    running: null,          // { subjectId, startTime, mode, pomoPhase, targetMs }
    pendingBreak: null,     // { startTime, endTime, durationMs }
    focusEventId: null,
    focusFormat: 0,         // 0: D:H:M:S, 1: Total Hours, 2: Centiseconds
    wakeLock: null,
    wakeRequested: false,
    zenMode: false,
    pixelShiftIdx: 0,
    pixelShiftTimer: null,
    dDayEventId: null,      // Currently displayed event on Timer (tap to cycle)
    expandedChecklists: {}, // eventId -> bool
    audioGenre: 'builtin',  // 'favorites' | 'builtin' | 'nature' | 'local' | 'stream'
    builtinFilter: 'all',   // 'all' | 'late-night' | 'warm' | 'quiet-focus'
    musicQuery: '',
    localTracksMeta: [],
    localAudioStatus: '',
    localAudioError: false,
    activeLocalPlaylistId: 'all',
    playbackQueue: window.FocusQueue
      ? window.FocusQueue.createEmptyQueue({ scope: 'single', shuffle: false, loopMode: 'off' })
      : { scope: 'single', playlistId: null, baseOrder: [], playOrder: [], currentIndex: -1, shuffle: false, loopMode: 'off' },
    activeStreamPlaylistId: 'all',
    streamMode: 'audius', // 'audius' | 'soundcloud' | 'saved' | 'url'
    streamSearchQuery: { audius: '', soundcloud: '' },
    streamSearchResults: { audius: [], soundcloud: [] },
    streamSearchLoading: { audius: false, soundcloud: false },
    streamSearchError: { audius: '', soundcloud: '' },
    streamSearchDone: { audius: false, soundcloud: false },
    streamSearchReqSeq: { audius: 0, soundcloud: 0 },
    companionPollTimer: null,
    companionState: null,
    streamChaptersMap: {},  // videoId -> [{ timeSec, title }] (user-saved overrides in IndexedDB)
    autoStreamChaptersMap: {}, // videoId -> [{ timeSec, title }] (auto-extracted by NativeStream)
    isScrubbingStream: false,
    isScrubbingMusic: false,
    chaptersModalVideoId: null,
    chaptersModalTitle: '',
    plModalCtx: null,       // { kind: 'local'|'stream', mode: 'create'|'rename', id?, afterCreateAssignTrackId? }
    plaAssignTrackId: null,
    plaAssignTrackIds: [],  // batch support for + Add to Playlist
    reorderScopes: {},      // scopeKey -> bool
    isDraggingReorder: false,
    localSelectMode: false,
    selectedLocalIds: new Set(),
    renameTrackId: null,
    rowMenuCtx: null,       // { trackId, isLocal, isMusic }
    obsToastTimer: null,
    lastPlaybackSaveAt: 0,
    lastPlaybackKey: '',
    lastAudioPaused: true,
    activeStream: null,     // { label, videoId, playlistId, channelId, url, isLive }
    streamError: '',
    saveMixOpen: false,
    lastSavedSession: null, // { id, prevLastEnd }
    toastTimer: null,
    backupBannerDismissed: false,
    rafId: null,
    tickInterval: null
  };

  const $ = (id) => document.getElementById(id);

  function isNativeApp() {
    return Boolean(
      window.Capacitor
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform()
    );
  }

  function isNativeStreamMode() {
    return Boolean(
      window.FocusAudio
      && typeof FocusAudio.isNativeStreamAvailable === 'function'
      && FocusAudio.isNativeStreamAvailable()
    );
  }

  function getEffectiveStreamChapters(videoId) {
    if (!videoId) return [];
    const custom = state.streamChaptersMap[videoId];
    if (Array.isArray(custom) && custom.length > 0) return custom;
    const auto = state.autoStreamChaptersMap[videoId];
    return Array.isArray(auto) ? auto : [];
  }

  function hasCustomStreamChapters(videoId) {
    const custom = state.streamChaptersMap[videoId];
    return Boolean(videoId && Array.isArray(custom) && custom.length > 0);
  }

  function getFocusNative() {
    if (!isNativeApp()) return null;
    const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FocusNative;
    return p || null;
  }

  function handleNativeTimerAction(action) {
    if (action === 'pause' || action === 'stop') {
      if (state.running) stopCurrentSession(true, action === 'pause');
    } else if (action === 'resume') {
      if (!state.running) startSession(true);
    }
  }

  async function reconcilePendingTimerAction() {
    const fn = getFocusNative();
    if (!fn || typeof fn.consumePendingTimerAction !== 'function') return;
    try {
      const res = await fn.consumePendingTimerAction();
      if (res && res.action) handleNativeTimerAction(res.action);
    } catch (_) {}
  }

  function syncNativeTimerStart(active) {
    const fn = getFocusNative();
    if (!fn || !active || typeof fn.startTimer !== 'function') return;
    const subj = getSubject(active.subjectId);
    const isPomo = active.mode === 'pomodoro';
    const triggerAtMillis = isPomo && active.targetMs ? (active.startTime + active.targetMs) : 0;
    const baseEpochMs = isPomo ? triggerAtMillis : active.startTime;
    const phaseLabel = isPomo
      ? (active.pomoPhase === 'break' ? 'Break Complete' : 'Focus Complete')
      : 'Study Session';
    fn.startTimer({
      subject: subj ? subj.name : 'Study Session',
      modeLabel: isPomo ? (active.pomoPhase === 'break' ? 'Break' : 'Pomodoro') : 'Stopwatch',
      isPomodoro: isPomo,
      baseEpochMs,
      dndEnabled: Boolean(state.settings.autoDnd),
      chimesEnabled: state.settings.pomoChimes !== false,
      triggerAtMillis,
      phaseLabel
    }).catch(() => {});
  }

  function syncNativeTimerStop(asPause = false) {
    const fn = getFocusNative();
    if (!fn) return;
    if (asPause && typeof fn.pauseTimer === 'function') {
      fn.pauseTimer({ frozenText: 'Paused · Session saved' }).catch(() => {});
    } else if (typeof fn.stopTimer === 'function') {
      fn.stopTimer().catch(() => {});
    }
  }

  async function refreshDndStatusUi() {
    const dndBtn = $('set-auto-dnd');
    const dndSub = $('set-auto-dnd-sub');
    const permRow = $('set-dnd-perm-row');
    if (!dndBtn || !dndSub || !permRow) return;

    const fn = getFocusNative();
    if (!fn) {
      dndBtn.textContent = 'APK only';
      dndBtn.classList.add('muted');
      dndSub.textContent = 'Silence notifications while studying (APK only)';
      permRow.classList.add('hidden');
      return;
    }

    let granted = false;
    try {
      const st = await fn.getDndStatus();
      granted = Boolean(st && st.granted);
    } catch (_) {}

    const on = Boolean(state.settings.autoDnd);
    dndBtn.textContent = on ? 'On' : 'Off';
    dndBtn.classList.toggle('muted', !on);
    dndSub.textContent = granted
      ? 'Silence notifications while timer runs (auto-restores on stop)'
      : 'Requires Android Do Not Disturb access';
    permRow.classList.toggle('hidden', !(on && !granted));
  }

  function initNativeShell() {
    if (!isNativeApp()) return;
    const plugins = (window.Capacitor && window.Capacitor.Plugins) || {};

    if (plugins.NativeStream) {
      const ytHost = $('yt-persistent-host');
      if (ytHost && ytHost.parentNode) ytHost.parentNode.removeChild(ytHost);
    }

    const verEl = $('set-app-version');
    const verSub = $('set-app-version-sub');
    if (verEl) verEl.textContent = 'Native APK (v1.0)';
    if (verSub) verSub.textContent = 'Bundled offline native app shell';

    if (plugins.StatusBar) {
      try {
        if (plugins.StatusBar.setStyle) plugins.StatusBar.setStyle({ style: 'DARK' }).catch(() => {});
        if (plugins.StatusBar.setBackgroundColor) plugins.StatusBar.setBackgroundColor({ color: '#000000' }).catch(() => {});
        if (plugins.StatusBar.setOverlaysWebView) plugins.StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
      } catch (_) {}
    }

    if (plugins.FocusNative && typeof plugins.FocusNative.addListener === 'function') {
      plugins.FocusNative.addListener('timerAction', (ev) => {
        if (ev && ev.action) handleNativeTimerAction(ev.action);
      });
    }

    if (plugins.App && typeof plugins.App.addListener === 'function') {
      plugins.App.addListener('appStateChange', (ev) => {
        if (ev && ev.isActive) {
          reconcilePendingTimerAction();
          refreshDndStatusUi();
        } else {
          saveLastPlayback(true);
        }
      });
      plugins.App.addListener('backButton', () => {
        if (isRowMenuOpen()) {
          closeRowMenu();
          return;
        }
        const openModals = document.querySelectorAll('.modal-backdrop:not(.hidden)');
        if (openModals.length > 0) {
          const top = openModals[openModals.length - 1];
          if (top.id === 'modal-audio') closeAudioModal();
          else if (top.id === 'modal-queue') closeQueueModal();
          else if (top.id === 'yt-signin-success-modal') closeYtSignInSuccessModal();
          else top.classList.add('hidden');
          return;
        }
        if (state.focusEventId) {
          closeEventFocus();
          return;
        }
        if (state.zenMode) {
          state.zenMode = false;
          document.body.classList.remove('zen-mode');
          return;
        }
        if (state.localSelectMode) {
          exitLocalSelectMode();
          return;
        }
        if (state.view === 'settings') {
          if (state.activeSettingsPage !== null) {
            openSettingsPage(null);
            return;
          }
          switchView(state.prevView);
          return;
        }
        if (state.view !== 'timer') {
          switchView('timer');
          return;
        }
        if (typeof plugins.App.minimizeApp === 'function') {
          plugins.App.minimizeApp();
        }
      });
    }
  }

  // ---------- INIT ----------
  async function init() {
    if ('serviceWorker' in navigator && !isNativeApp()) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => { reg.update().catch(() => {}); })
        .catch(() => {});
    }
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
    initNativeShell();

    await FocusDB.open();
    await reloadAll();
    await pruneDeletedTracks();

    if (window.FocusAudio) {
      const masterV = typeof state.settings.masterVolume === 'number'
        ? state.settings.masterVolume
        : 1.0;
      const mVol = typeof state.settings.musicVolume === 'number'
        ? state.settings.musicVolume
        : (typeof state.settings.soundVolume === 'number' ? state.settings.soundVolume : 0.48);
      const a1Vol = typeof state.settings.ambienceVolume === 'number'
        ? state.settings.ambienceVolume
        : 0.36;
      const a2Vol = typeof state.settings.ambienceVolume2 === 'number'
        ? state.settings.ambienceVolume2
        : 0.28;
      const sVol = typeof state.settings.streamVolume === 'number'
        ? state.settings.streamVolume
        : 75;
      FocusAudio.setMasterVolume(masterV);
      FocusAudio.setLayerVolume('music', mVol);
      FocusAudio.setLayerVolume('amb1', a1Vol);
      FocusAudio.setLayerVolume('amb2', a2Vol);
      if (FocusAudio.setStreamVolume) FocusAudio.setStreamVolume(sVol);
      if (state.settings.streamMuted && FocusAudio.toggleStreamMute) FocusAudio.toggleStreamMute();
      const savedLoopMode = (window.FocusQueue ? FocusQueue.normalizeLoopMode(state.settings.musicLoopMode) : (state.settings.musicLoopMode || 'off'));
      const savedShuffle = Boolean(state.settings.musicShuffle);
      state.playbackQueue.shuffle = savedShuffle;
      state.playbackQueue.loopMode = savedLoopMode;
      if (FocusAudio.setLoopMode) FocusAudio.setLoopMode(savedLoopMode);

      FocusAudio.onChange(() => {
        const st = FocusAudio.getState();
        const curKey = st.primarySource === 'stream' && st.stream && st.stream.active
          ? `stream:${st.stream.videoId || st.stream.url || ''}`
          : (st.musicId ? `${st.primarySource || 'builtin'}:${st.musicId}` : '');
        const pausedNow = Boolean(st.paused || !st.isPlaying);
        if ((curKey && curKey !== state.lastPlaybackKey) || (pausedNow && !state.lastAudioPaused)) {
          saveLastPlayback(true);
        }
        state.lastPlaybackKey = curKey;
        state.lastAudioPaused = pausedNow;

        updateSoundLabel();
        if (state.view === 'music' || isAudioModalOpen()) {
          renderMusicView();
        }
        if (isQueueModalOpen()) {
          renderQueueModal();
        }
        syncYtHostPosition();
      });
      FocusAudio.onProgress((p) => {
        if (state.view === 'music' || isAudioModalOpen()) {
          updateMusicProgress(p);
        }
        saveLastPlayback(false);
      });
      if (FocusAudio.onStreamProgress) {
        FocusAudio.onStreamProgress((sp) => {
          if (state.view === 'music' || isAudioModalOpen()) {
            updateStreamProgressUi(sp);
          }
          saveLastPlayback(false);
        });
      }
      FocusAudio.setSkipHandler((delta) => skipMusicTrack(delta));
      if (FocusAudio.setOnMusicEnded) {
        FocusAudio.setOnMusicEnded((trackId) => handleMusicTrackEnded(trackId));
      }
      if (FocusAudio.setOnStreamEnded) {
        FocusAudio.setOnStreamEnded((videoId) => handleStreamEnded(videoId));
      }
      if (FocusAudio.setOnStreamMeta) {
        FocusAudio.setOnStreamMeta((meta) => {
          if (meta && meta.videoId && Array.isArray(meta.chapters) && meta.chapters.length > 0) {
            state.autoStreamChaptersMap[meta.videoId] = meta.chapters;
          }
          if (meta && meta.videoId) {
            rememberSavedStream(meta);
          }
          saveLastPlayback(true);
          if (state.view === 'music' || isAudioModalOpen()) {
            renderMusicView();
          }
        });
      }
      if (FocusAudio.setOnLocalMetaUpdated) {
        FocusAudio.setOnLocalMetaUpdated(() => {
          refreshLocalTracksMeta().then(() => {
            if (state.view === 'music' || isAudioModalOpen()) renderMusicView();
          });
        });
      }

      // Smart Resume: hydrate last played track in PAUSED state (never auto-plays!)
      await hydrateLastPlayback();
    }

    const savedActive = localStorage.getItem(ACTIVE_TIMER_KEY);
    if (savedActive) {
      try {
        const parsed = JSON.parse(savedActive);
        if (parsed && parsed.startTime) {
          state.running = parsed;
          state.timerMode = parsed.mode || 'stopwatch';
          state.pomoPhase = parsed.pomoPhase || 'work';
        }
      } catch (_) {}
    }

    await reconcilePendingTimerAction();
    initIconsAndControls();
    bindEvents();
    applyTheme();
    if (window.FocusFonts) {
      await FocusFonts.refreshCustomFontsMeta();
      await FocusFonts.applyTypography(state.settings.typography, { onAfterApply: reflowAfterFontChange });
    }
    renderAll();
    reflowAfterFontChange();
    syncYtHostPosition();
    startClockLoop();
  }

  async function pruneDeletedTracks() {
    if (!window.FocusAudio || !Array.isArray(FocusAudio.DELETED_TRACK_IDS)) return;
    const deleted = new Set(FocusAudio.DELETED_TRACK_IDS);
    let dirty = false;

    if (Array.isArray(state.settings.favoriteSounds)) {
      const next = state.settings.favoriteSounds.filter((id) => !deleted.has(id));
      if (next.length !== state.settings.favoriteSounds.length) {
        state.settings.favoriteSounds = next;
        dirty = true;
      }
    }
    if (Array.isArray(state.settings.favoriteTracks)) {
      const next = state.settings.favoriteTracks.filter((id) => !deleted.has(id));
      if (next.length !== state.settings.favoriteTracks.length) {
        state.settings.favoriteTracks = next;
        dirty = true;
      }
    }
    if (Array.isArray(state.settings.savedMixes)) {
      const next = state.settings.savedMixes.filter((mix) => !mix || !mix.musicId || !deleted.has(mix.musicId));
      if (next.length !== state.settings.savedMixes.length) {
        state.settings.savedMixes = next;
        dirty = true;
      }
    }
    if (dirty) {
      await FocusDB.saveSettings(state.settings);
    }
  }

  async function reloadAll() {
    const [settings, subjects, events, sessions, breaks, localMeta, chaptersRows] = await Promise.all([
      FocusDB.getSettings(),
      FocusDB.getAll('subjects'),
      FocusDB.getAll('events'),
      FocusDB.getAll('sessions'),
      FocusDB.getAll('breaks'),
      FocusDB.getLocalTrackMeta ? FocusDB.getLocalTrackMeta().catch(() => []) : Promise.resolve([]),
      FocusDB.getAllStreamChapters ? FocusDB.getAllStreamChapters().catch(() => []) : Promise.resolve([])
    ]);
    state.settings = settings;
    state.subjects = subjects;
    state.events = events;
    state.sessions = sessions;
    state.breaks = breaks;
    state.localTracksMeta = Array.isArray(localMeta) ? localMeta : [];
    state.streamChaptersMap = {};
    (Array.isArray(chaptersRows) ? chaptersRows : []).forEach((row) => {
      if (row && row.videoId && Array.isArray(row.chapters)) {
        state.streamChaptersMap[row.videoId] = row.chapters;
      }
    });

    if (window.FocusAudio && FocusAudio.setLocalTrackMeta) {
      FocusAudio.setLocalTrackMeta(state.localTracksMeta);
    }

    if (!Array.isArray(state.settings.favoriteSounds)) state.settings.favoriteSounds = [];
    if (!Array.isArray(state.settings.savedMixes)) state.settings.savedMixes = [];
    if (!Array.isArray(state.settings.dismissedStreamPresets)) state.settings.dismissedStreamPresets = [];
    if (!Array.isArray(state.settings.savedStreams)) state.settings.savedStreams = [];
    if (!Array.isArray(state.settings.localPlaylists)) state.settings.localPlaylists = [];
    if (!Array.isArray(state.settings.streamPlaylists)) state.settings.streamPlaylists = [];
    // Auto-prune legacy removed passive radio stations from saved storage on load
    const removedRadioIds = new Set(window.FocusAudio?.REMOVED_RADIO_IDS || []);
    const removedRadioUrls = new Set(window.FocusAudio?.REMOVED_RADIO_URLS || []);
    const isLegacyRadio = (item) => Boolean(
      item && ((item.id && removedRadioIds.has(item.id)) || (item.url && removedRadioUrls.has(String(item.url).trim())))
    );
    let prunedRadio = false;
    const prevSavedLen = state.settings.savedStreams.length;
    state.settings.savedStreams = state.settings.savedStreams.filter((s) => !isLegacyRadio(s));
    if (state.settings.savedStreams.length !== prevSavedLen) prunedRadio = true;
    const prevDisLen = state.settings.dismissedStreamPresets.length;
    state.settings.dismissedStreamPresets = state.settings.dismissedStreamPresets.filter((id) => !removedRadioIds.has(id));
    if (state.settings.dismissedStreamPresets.length !== prevDisLen) prunedRadio = true;
    state.settings.streamPlaylists.forEach((pl) => {
      if (!Array.isArray(pl.items)) { pl.items = []; return; }
      const before = pl.items.length;
      pl.items = pl.items.filter((it) => !isLegacyRadio(it));
      if (pl.items.length !== before) prunedRadio = true;
    });
    if (state.settings.lastStreamUrl && removedRadioUrls.has(String(state.settings.lastStreamUrl).trim())) {
      state.settings.lastStreamUrl = '';
      prunedRadio = true;
    }
    if (prunedRadio && window.FocusDB && FocusDB.saveSettings) {
      FocusDB.saveSettings(state.settings).catch(() => {});
    }
    if (!state.settings.musicSortPrefs || typeof state.settings.musicSortPrefs !== 'object') {
      state.settings.musicSortPrefs = {};
    }
    if (!state.activeStreamPlaylistId || state.activeStreamPlaylistId === 'youtube' || state.activeStreamPlaylistId === 'radio') {
      state.activeStreamPlaylistId = 'all';
    }
    if (!state.subjects.find((s) => s.id === state.settings.activeSubjectId) && state.subjects[0]) {
      state.settings.activeSubjectId = state.subjects[0].id;
    }
    if (window.FocusFonts) {
      state.settings.typography = FocusFonts.normalizeTypography(state.settings.typography);
    }
    if (window.FocusDB && FocusDB.getStorageCounts) {
      state.storageCounts = await FocusDB.getStorageCounts().catch(() => state.storageCounts);
    }
  }

  function initIconsAndControls() {
    if (window.FocusIcons && FocusIcons.UI) {
      const setHtml = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
      setHtml('music-search-icon', FocusIcons.UI.search);
      setHtml('stream-search-icon', FocusIcons.UI.search);
      setHtml('stream-url-icon', FocusIcons.UI.link);
      setHtml('music-master-icon', FocusIcons.UI.speaker);
      setHtml('music-shuffle-all-icon', FocusIcons.UI.shuffle);
      setHtml('music-shuffle-builtin-icon', FocusIcons.UI.shuffle);
      setHtml('music-shuffle-local-icon', FocusIcons.UI.shuffle);
      setHtml('music-companion-art-fallback', FocusIcons.UI.musicNote);
      setHtml('music-companion-prev', FocusIcons.UI.prev);
      setHtml('music-companion-playpause', FocusIcons.UI.play);
      setHtml('music-companion-next', FocusIcons.UI.next);
      setHtml('music-np-local-fallback', renderMinimalGlyphPlate('local'));
      setHtml('music-np-stream-thumb-fallback', renderMinimalGlyphPlate('stream'));
      document.querySelectorAll('[data-set-icon]').forEach((el) => {
        const key = el.getAttribute('data-set-icon');
        if (key && FocusIcons.UI[key]) el.innerHTML = FocusIcons.UI[key];
      });
    }
    const sel = $('set-reset-hour');
    sel.innerHTML = '';
    for (let h = 0; h < 24; h++) {
      const opt = document.createElement('option');
      opt.value = h;
      const suffix = h < 12 ? 'AM' : 'PM';
      const hr12 = h % 12 === 0 ? 12 : h % 12;
      opt.textContent = `${hr12}:00 ${suffix}`;
      sel.appendChild(opt);
    }
  }

  function hexToGlow(hex) {
    const clean = (hex || '#FF6B1A').replace('#', '');
    if (clean.length !== 6) return 'rgba(255, 107, 26, 0.35)';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, 0.35)`;
  }

  function applyTheme() {
    const isMono = Boolean(state.settings.monochrome);
    document.body.classList.toggle('monochrome', isMono);
    const activeCol = isMono ? '#FFFFFF' : (state.settings.stepLineColor || '#FF6B1A');
    document.documentElement.style.setProperty('--step-line', activeCol);
    document.documentElement.style.setProperty('--step-line-glow', hexToGlow(activeCol));
    document.body.classList.toggle('step-line-white', activeCol.toUpperCase() === '#FFFFFF');
  }

  // ---------- ZEN MODE & AMOLED PIXEL SHIFT ----------
  function setZenMode(enable) {
    state.zenMode = Boolean(enable);
    document.body.classList.toggle('zen-mode', state.zenMode);
  }

  function applyPixelShiftOffset(dx, dy) {
    const tf = dx === 0 && dy === 0 ? '' : `translate3d(${dx}px, ${dy}px, 0)`;
    const ts = $('timer-stage');
    const ef = $('ef-center');
    if (ts) ts.style.transform = tf;
    if (ef) ef.style.transform = tf;
  }

  function updatePixelShiftLoop() {
    const shouldShift = Boolean(state.wakeLock || state.wakeRequested);
    if (shouldShift && !state.pixelShiftTimer) {
      // Shift by ±2px every 5 minutes to prevent OLED burn-in
      state.pixelShiftTimer = setInterval(() => {
        state.pixelShiftIdx = (state.pixelShiftIdx + 1) % PIXEL_SHIFT_STEPS.length;
        const [dx, dy] = PIXEL_SHIFT_STEPS[state.pixelShiftIdx];
        applyPixelShiftOffset(dx, dy);
      }, 300000);
    } else if (!shouldShift && state.pixelShiftTimer) {
      clearInterval(state.pixelShiftTimer);
      state.pixelShiftTimer = null;
      state.pixelShiftIdx = 0;
      applyPixelShiftOffset(0, 0);
    }
  }

  // ---------- NAVIGATION ----------
  function switchView(viewName) {
    if (viewName === state.view) return;
    if (state.zenMode && viewName !== 'timer') setZenMode(false);

    const oldIdx = NAV_ORDER.indexOf(state.view);
    const newIdx = NAV_ORDER.indexOf(viewName);
    const dirClass = (oldIdx !== -1 && newIdx !== -1)
      ? (newIdx > oldIdx ? 'slide-from-right' : 'slide-from-left')
      : null;

    if (viewName !== 'settings') state.prevView = viewName;
    if (isAudioModalOpen()) closeAudioModal();
    if (isRowMenuOpen()) closeRowMenu();
    if (viewName !== 'music' && state.localSelectMode) exitLocalSelectMode(false);
    state.view = viewName;

    document.querySelectorAll('.view').forEach((el) => {
      el.classList.remove('active', 'slide-from-right', 'slide-from-left');
    });

    const targetEl = $(`view-${viewName}`);
    targetEl.classList.add('active');
    if (dirClass) {
      void targetEl.offsetWidth;
      targetEl.classList.add(dirClass);
    }

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const isActive = btn.dataset.view === viewName;
      btn.classList.toggle('active', isActive);
      if (isActive) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    window.scrollTo(0, 0);

    if (viewName === 'events') renderEvents();
    if (viewName === 'timer') renderTimerStatic();
    if (viewName === 'stats') renderStats();
    if (viewName === 'music') {
      ensureMusicCatalog();
      renderMusicView();
      startYtSyncLoop(280);
      syncMediaCompanionPolling();
    } else {
      stopMediaCompanionPolling();
    }
    if (viewName === 'settings') {
      state.activeSettingsPage = null;
      renderSettings();
      if (window.FocusDB && FocusDB.getStorageCounts) {
        FocusDB.getStorageCounts().then((counts) => {
          state.storageCounts = counts;
          renderSettingsHubSummaries();
          if (state.activeSettingsPage === 'about') renderAboutCounts();
        }).catch(() => {});
      }
    }
    syncYtHostPosition();
  }

  function reflowAfterFontChange() {
    // 1. Re-measure Now Playing marquee title
    const npTitle = $('music-np-title');
    if (npTitle && npTitle._marqueeState) {
      npTitle._marqueeState.lastMeasuredKey = null;
      if (typeof applyMarqueeMeasurement === 'function') {
        applyMarqueeMeasurement(npTitle, true);
      }
    }

    // 2. Keep 5-tab mobile header on one single line without overflow
    const navTabs = document.querySelector('.nav-tabs');
    if (navTabs) {
      navTabs.classList.remove('nav-compact');
      const topbar = $('main-topbar');
      const maxW = topbar ? Math.max(0, topbar.clientWidth - 16) : window.innerWidth - 16;
      if (navTabs.scrollWidth > maxW + 1 || navTabs.scrollWidth > navTabs.clientWidth + 1) {
        navTabs.classList.add('nav-compact');
      }
    }

    // 3. Keep Fullscreen Event Countdown strictly single-line
    const digitsEl = $('ef-digits');
    if (digitsEl && state.focusEventId) {
      digitsEl.style.setProperty('--fs-timer-fit-scale', '1');
      const parent = $('ef-center');
      const avail = parent ? Math.max(200, parent.clientWidth - 8) : Math.max(200, window.innerWidth - 32);
      const actual = digitsEl.scrollWidth;
      if (actual > avail + 1) {
        const ratio = Math.max(0.45, Math.min(1, (avail / actual) * 0.96));
        digitsEl.style.setProperty('--fs-timer-fit-scale', ratio.toFixed(4));
      }
    }
  }
  window.reflowAfterFontChange = reflowAfterFontChange;

  function bindSwipeNavigation() {
    let startX = 0, startY = 0, startT = 0, tracking = false;

    const hasOpenModal = () =>
      Boolean(state.focusEventId) ||
      Boolean(isRowMenuOpen()) ||
      Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));

    const isBlockedTarget = (el) => {
      if (!el || typeof el.closest !== 'function') return false;
      if (state.isDraggingReorder || state.isScrubbingMusic || state.isScrubbingStream) return true;
      if (el.closest('input, select, textarea, option, label')) return true;
      if (el.closest('.obs-slider, .set-slider, .music-scrubber, .music-progress-track, .reorder-handle, [data-drag-handle], .reorder-step-btn, .audio-genres, .music-genres, .music-pill-bar, .playlist-tabs-bar, .stats-subtabs, .local-batch-bar, .obs-row-menu, .typo-pairings-strip, .typo-genre-pills, .typo-segmented')) return true;
      let node = el;
      while (node && node !== document.body) {
        if (node.scrollWidth > node.clientWidth + 4) {
          const ovx = getComputedStyle(node).overflowX;
          if (ovx === 'auto' || ovx === 'scroll') return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    document.addEventListener('touchstart', (e) => {
      tracking = false;
      if (e.touches.length !== 1) return;
      if (state.zenMode) return;
      if (!NAV_ORDER.includes(state.view)) return;
      if (hasOpenModal()) return;
      if (state.isDraggingReorder || state.isScrubbingMusic || state.isScrubbingStream) return;

      const t = e.touches[0];
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if (isBlockedTarget(e.target)) return;

      startX = t.clientX;
      startY = t.clientY;
      startT = Date.now();
      tracking = true;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      if (!tracking) return;
      if (e.touches.length !== 1 || state.isDraggingReorder || state.isScrubbingMusic || state.isScrubbingStream) {
        tracking = false;
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) tracking = false;
    }, { passive: true });

    document.addEventListener('touchcancel', () => { tracking = false; }, { passive: true });

    document.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (e.changedTouches.length !== 1) return;
      if (state.zenMode || !NAV_ORDER.includes(state.view) || hasOpenModal()) return;
      if (state.isDraggingReorder || state.isScrubbingMusic || state.isScrubbingStream) return;

      const t = e.changedTouches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const dt = Date.now() - startT;

      // Inside a Settings sub-page, swiping right returns to Settings Hub
      if (state.view === 'settings' && state.activeSettingsPage !== null) {
        if (dt <= 650 && Math.abs(dx) > Math.abs(dy) * 1.4 && dx >= (dt < 220 ? 36 : 54)) {
          openSettingsPage(null);
        }
        return;
      }

      let nextView = null;
      if (window.FocusQueue && FocusQueue.resolveSwipeTarget) {
        nextView = FocusQueue.resolveSwipeTarget(state.view, dx, dy, dt, { tabs: NAV_ORDER });
      } else {
        if (dt > 650 || Math.abs(dx) <= Math.abs(dy) * 1.4) return;
        const minDist = dt < 220 ? 36 : 54;
        if (Math.abs(dx) < minDist) return;
        const curIdx = NAV_ORDER.indexOf(state.view);
        if (dx < 0 && curIdx < NAV_ORDER.length - 1) nextView = NAV_ORDER[curIdx + 1];
        else if (dx > 0 && curIdx > 0) nextView = NAV_ORDER[curIdx - 1];
      }
      if (nextView) switchView(nextView);
    }, { passive: true });
  }

  // ---------- WAKE LOCK (WEB + NATIVE CAPACITOR KeepAwake) ----------
  async function setWakeLock(enable) {
    state.wakeRequested = enable;
    const keepPlugin = (isNativeApp() && window.Capacitor.Plugins && window.Capacitor.Plugins.KeepAwake) || null;
    if (keepPlugin) {
      try {
        if (enable && keepPlugin.keepAwake) await keepPlugin.keepAwake();
        else if (!enable && keepPlugin.allowSleep) await keepPlugin.allowSleep();
      } catch (_) {}
    }
    if (enable) {
      if ('wakeLock' in navigator) {
        try {
          state.wakeLock = await navigator.wakeLock.request('screen');
          state.wakeLock.addEventListener('release', () => {
            state.wakeLock = null;
            updateAwakeLabels();
            updatePixelShiftLoop();
          });
        } catch (_) {}
      }
    } else if (state.wakeLock) {
      try { await state.wakeLock.release(); } catch (_) {}
      state.wakeLock = null;
    }
    updateAwakeLabels();
    updatePixelShiftLoop();
  }

  function updateAwakeLabels() {
    const on = Boolean(state.wakeLock || state.wakeRequested);
    $('timer-btn-awake').textContent = `Awake: ${on ? 'On' : 'Off'}`;
    $('timer-btn-awake').classList.toggle('muted', !on);
    $('ef-btn-awake').textContent = `Keep Awake: ${on ? 'On' : 'Off'}`;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopClockLoop();
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      return;
    }
    if (state.wakeRequested && !state.wakeLock) {
      setWakeLock(true);
    }
    if (state.running && state.running.mode === 'pomodoro') {
      const remMs = state.running.targetMs - (Date.now() - state.running.startTime);
      if (remMs <= 0) handlePomodoroComplete();
    }
    if (state.view === 'events') updateEventTicks();
    if (state.view === 'timer') updateTimerTick();
    if (state.focusEventId) {
      updateEventFocusTick();
      if (state.focusFormat === 2) startFocusRaf();
    }
    startClockLoop();
  });

  // ---------- FORMATTERS ----------
  function fmtHMS(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  function fmtShortDur(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function fmtDateShort(ms) {
    const d = new Date(ms);
    return d.toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
  }

  function fmtClockTime(ms) {
    return new Date(ms).toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit'
    });
  }

  function toDatetimeLocal(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtBackupAge(ts) {
    if (!ts) return 'Never backed up';
    const diffMs = Math.max(0, Date.now() - ts);
    const mins = Math.floor(diffMs / 60000);
    if (mins < 2) return 'Last backup: Just now';
    if (mins < 60) return `Last backup: ${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `Last backup: ${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `Last backup: ${days} ${days === 1 ? 'day' : 'days'} ago`;
  }

  // ---------- EVENTS ENGINE (PACING + MINI-CHECKLIST) ----------
  function getStudiedMsInRange(startMs, endMs) {
    const now = Date.now();
    const capEnd = Math.min(endMs, now);
    let total = 0;
    for (const s of state.sessions) {
      const ov = Math.min(s.endTime, capEnd) - Math.max(s.startTime, startMs);
      if (ov > 0) total += ov;
    }
    if (state.running && state.running.pomoPhase !== 'break') {
      const ov = Math.min(now, capEnd) - Math.max(state.running.startTime, startMs);
      if (ov > 0) total += ov;
    }
    return total;
  }

  function getEventPacingInfo(ev, studiedMs, now) {
    const targetH = Number(ev.targetHours) || 0;
    if (targetH <= 0) return null;
    const studiedH = studiedMs / 3600000;
    const remH = Math.max(0, targetH - studiedH);
    const pct = Math.min(100, (studiedH / targetH) * 100);
    if (remH <= 0.01) {
      return { text: `Target ${targetH}h reached ✓`, sub: `${fmtShortDur(studiedMs)} / ${targetH}h`, pct: 100 };
    }
    const remDays = Math.max(0.25, (ev.endTime - now) / 86400000);
    if (ev.endTime <= now) {
      return { text: `${studiedH.toFixed(1)}h / ${targetH}h completed`, sub: `${Math.round(pct)}%`, pct };
    }
    const pacePerDay = remH / remDays;
    return {
      text: `${pacePerDay.toFixed(1)}h / day needed`,
      sub: `${fmtShortDur(studiedMs)} / ${targetH}h`,
      pct
    };
  }

  function formatAndRenderEventCountdown(cdEl, remMs) {
    if (!cdEl) return;
    const rem = Math.max(0, remMs);
    const d = Math.floor(rem / 86400000);
    const h = Math.floor((rem % 86400000) / 3600000);
    const m = Math.floor((rem % 3600000) / 60000);
    const s = Math.floor((rem % 60000) / 1000);
    const dd = String(d).padStart(2, '0');
    const hh = String(h).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');

    if (!cdEl.querySelector('.ev-cd-num')) {
      cdEl.innerHTML =
        `<span class="ev-cd-num" data-u="d"></span><span class="unit">d</span>` +
        `<span class="ev-cd-num" data-u="h"></span><span class="unit">h</span>` +
        `<span class="ev-cd-num" data-u="m"></span><span class="unit">m</span>` +
        `<span class="ev-cd-num" data-u="s"></span><span class="unit">s</span>`;
    }
    const renderNum = (el, val) => {
      if (window.FocusFonts && FocusFonts.renderTimerText) FocusFonts.renderTimerText(el, val);
      else if (el) el.textContent = val;
    };
    renderNum(cdEl.querySelector('[data-u="d"]'), dd);
    renderNum(cdEl.querySelector('[data-u="h"]'), hh);
    renderNum(cdEl.querySelector('[data-u="m"]'), mm);
    renderNum(cdEl.querySelector('[data-u="s"]'), ss);
  }

  function renderEvents() {
    const now = Date.now();
    const listEl = $('events-list');
    const filtered = state.events
      .filter((ev) => (state.eventTab === 'active' ? ev.endTime > now : ev.endTime <= now))
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.endTime - b.endTime);

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-state">${
        state.eventTab === 'active'
          ? 'No active events. Tap + to track an exam or deadline.'
          : 'Completed events will appear here automatically.'
      }</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((ev) => {
      const totalSpan = Math.max(1, ev.endTime - ev.startTime);
      const elapsed = Math.min(totalSpan, Math.max(0, now - ev.startTime));
      const pct = (elapsed / totalSpan) * 100;
      const studiedMs = getStudiedMsInRange(ev.startTime, ev.endTime);

      const cdPlaceholder = state.eventTab === 'active' ? '' : `Completed`;

      const pacing = getEventPacingInfo(ev, studiedMs, now);
      const pacingHtml = pacing ? `
        <div class="event-pacing-row tabular">
          <span>${pacing.sub}</span>
          <span class="event-pace-accent">${pacing.text}</span>
        </div>
      ` : '';

      const cl = Array.isArray(ev.checklist) ? ev.checklist : [];
      const doneCount = cl.filter((x) => x.done).length;
      const isOpen = Boolean(state.expandedChecklists[ev.id]);
      const clLabel = cl.length > 0 ? `Checklist · ${doneCount}/${cl.length}` : '+ Checklist';

      const clItemsHtml = isOpen ? `
        <div class="event-checklist" data-cl-stop="1">
          ${cl.map((item) => `
            <div class="cl-item ${item.done ? 'done' : ''}">
              <button class="cl-toggle" data-cl-toggle="${ev.id}" data-item-id="${item.id}">
                <span class="cl-box">${item.done ? '✓' : ''}</span>
                <span class="cl-text">${escapeHtml(item.text)}</span>
              </button>
              <button class="tiny-icon-btn" data-cl-del="${ev.id}" data-item-id="${item.id}" aria-label="Remove item">×</button>
            </div>
          `).join('')}
          <div class="cl-add-row">
            <input type="text" class="cl-add-input" data-cl-input="${ev.id}" placeholder="Add chapter or mock test..." maxlength="70" />
            <button class="text-action" data-cl-add="${ev.id}">Add</button>
          </div>
        </div>
      ` : '';

      return `
        <article class="event-card" data-ev-id="${ev.id}">
          <div class="event-card-top">
            <div>
              <div class="event-title">${escapeHtml(ev.title)}</div>
              <div class="event-range">${fmtDateShort(ev.startTime)} → ${fmtDateShort(ev.endTime)}</div>
            </div>
            <div class="event-card-actions">
              <button class="tiny-icon-btn ${ev.pinned ? 'pinned' : ''}" data-action="pin" data-id="${ev.id}">${ev.pinned ? 'Pinned' : 'Pin'}</button>
              <button class="tiny-icon-btn" data-action="edit" data-id="${ev.id}">Edit</button>
            </div>
          </div>
          <div class="event-countdown tabular" data-cd-id="${ev.id}">${cdPlaceholder}</div>
          <div class="event-footer">
            <div class="hairline-track">
              <div class="hairline-fill" data-bar-id="${ev.id}" style="width:${pct.toFixed(2)}%"></div>
            </div>
            <span class="event-studied" data-st-id="${ev.id}">${fmtShortDur(studiedMs)} studied</span>
          </div>
          ${pacingHtml}
          <div class="event-cl-bar" data-cl-stop="1">
            <button class="tiny-icon-btn" data-action="toggle-cl" data-id="${ev.id}">${clLabel}</button>
            <span class="muted-xs">${isOpen ? 'Hide' : ''}</span>
          </div>
          ${clItemsHtml}
        </article>
      `;
    }).join('');

    if (state.eventTab === 'active') {
      for (const ev of filtered) {
        const cdEl = document.querySelector(`[data-cd-id="${ev.id}"]`);
        if (cdEl) formatAndRenderEventCountdown(cdEl, ev.endTime - now);
      }
    }
  }

  function updateEventTicks() {
    const now = Date.now();
    let rolledOver = false;

    for (const ev of state.events) {
      const cdEl = document.querySelector(`[data-cd-id="${ev.id}"]`);
      if (!cdEl) continue;
      const rem = ev.endTime - now;
      if (rem <= 0 && state.eventTab === 'active') {
        rolledOver = true;
        continue;
      }
      if (rem > 0) {
        formatAndRenderEventCountdown(cdEl, rem);

        const barEl = document.querySelector(`[data-bar-id="${ev.id}"]`);
        if (barEl) {
          const totalSpan = Math.max(1, ev.endTime - ev.startTime);
          const pct = Math.min(100, Math.max(0, ((now - ev.startTime) / totalSpan) * 100));
          barEl.style.width = `${pct.toFixed(2)}%`;
        }
      }
    }
    if (rolledOver) renderEvents();
  }

  // ---------- EVENT FOCUS MODE ----------
  function openEventFocus(evId) {
    const ev = state.events.find((e) => e.id === evId);
    if (!ev) return;
    state.focusEventId = evId;
    $('ef-title').textContent = ev.title;
    $('ef-start').textContent = fmtDateShort(ev.startTime);
    $('ef-end').textContent = fmtDateShort(ev.endTime);
    $('ef-controls').classList.remove('faded');
    $('event-focus-overlay').classList.remove('hidden');
    updateEventFocusTick();
    if (state.focusFormat === 2) startFocusRaf();
  }

  function closeEventFocus() {
    state.focusEventId = null;
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    $('event-focus-overlay').classList.add('hidden');
  }

  function startFocusRaf() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const step = () => {
      if (!state.focusEventId || state.focusFormat !== 2) return;
      updateEventFocusTick();
      state.rafId = requestAnimationFrame(step);
    };
    state.rafId = requestAnimationFrame(step);
  }

  function updateEventFocusTick() {
    if (!state.focusEventId) return;
    const ev = state.events.find((e) => e.id === state.focusEventId);
    if (!ev) return;
    const now = Date.now();
    const rem = Math.max(0, ev.endTime - now);
    const totalSpan = Math.max(1, ev.endTime - ev.startTime);
    const pct = Math.min(100, Math.max(0, ((now - ev.startTime) / totalSpan) * 100));

    const d = Math.floor(rem / 86400000);
    const h = Math.floor((rem % 86400000) / 3600000);
    const m = Math.floor((rem % 3600000) / 60000);
    const s = Math.floor((rem % 60000) / 1000);
    const cs = Math.floor((rem % 1000) / 10);

    const digitsEl = $('ef-digits');
    const unitsEl = $('ef-units');
    const renderNum = (el, s) => {
      if (window.FocusFonts && FocusFonts.renderTimerText) FocusFonts.renderTimerText(el, s);
      else el.textContent = s;
    };
    if (state.focusFormat === 0) {
      const dStr = String(d).padStart(2, '0');
      const hStr = String(h).padStart(2, '0');
      const mStr = String(m).padStart(2, '0');
      const sStr = String(s).padStart(2, '0');
      const desiredCls = `focus-digits tabular mode-dhms${d >= 1000 ? ' is-long' : ''}`;
      if (digitsEl.className !== desiredCls) digitsEl.className = desiredCls;
      if (!digitsEl.querySelector('.focus-cd-grid')) {
        digitsEl.innerHTML = `<div class="focus-cd-grid">`
          + `<div class="focus-cd-col"><span class="focus-cd-num" id="ef-num-d"></span><span class="focus-cd-lbl">DAYS</span></div>`
          + `<span class="focus-cd-sep">:</span>`
          + `<div class="focus-cd-col"><span class="focus-cd-num" id="ef-num-h"></span><span class="focus-cd-lbl">HRS</span></div>`
          + `<span class="focus-cd-sep">:</span>`
          + `<div class="focus-cd-col"><span class="focus-cd-num" id="ef-num-m"></span><span class="focus-cd-lbl">MIN</span></div>`
          + `<span class="focus-cd-sep">:</span>`
          + `<div class="focus-cd-col"><span class="focus-cd-num" id="ef-num-s"></span><span class="focus-cd-lbl">SEC</span></div>`
          + `</div>`;
      }
      renderNum($('ef-num-d'), dStr);
      renderNum($('ef-num-h'), hStr);
      renderNum($('ef-num-m'), mStr);
      renderNum($('ef-num-s'), sStr);
      unitsEl.classList.add('hidden');
      $('ef-btn-format').textContent = 'Format: D:H:M:S';
    } else if (state.focusFormat === 1) {
      const totalH = Math.floor(rem / 3600000);
      digitsEl.className = `focus-digits tabular mode-hours${totalH >= 10000 ? ' is-long' : ''}`;
      renderNum(digitsEl, `${totalH}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`);
      unitsEl.classList.add('hidden');
      $('ef-btn-format').textContent = 'Format: Total Hrs';
    } else {
      digitsEl.className = `focus-digits tabular mode-cs${d >= 1000 ? ' is-long' : ''}`;
      renderNum(digitsEl, `${String(d).padStart(2, '0')}:${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`);
      unitsEl.classList.add('hidden');
      $('ef-btn-format').textContent = 'Format: Centisec';
    }
    const fitKey = `${state.focusFormat}:${d >= 1000 ? 'L' : 'S'}:${document.documentElement.dataset.timerNonTabular || 'false'}`;
    if (digitsEl.dataset.fitKey !== fitKey) {
      digitsEl.dataset.fitKey = fitKey;
      reflowAfterFontChange();
    }

    const studiedMs = getStudiedMsInRange(ev.startTime, ev.endTime);
    $('ef-progress-fill').style.width = `${pct.toFixed(2)}%`;
    $('ef-pct').textContent = `${pct.toFixed(1)}% elapsed`;
    $('ef-studied').textContent = `${fmtShortDur(studiedMs)} logged since start`;

    const pacing = getEventPacingInfo(ev, studiedMs, now);
    const paceEl = $('ef-pace');
    if (pacing) {
      paceEl.textContent = `${pacing.sub} · ${pacing.text}`;
      paceEl.classList.remove('hidden');
    } else {
      paceEl.classList.add('hidden');
    }
  }

  // ---------- EVENT MODAL ----------
  function openEventModal(evId = null) {
    const now = Date.now();
    if (evId) {
      const ev = state.events.find((e) => e.id === evId);
      if (!ev) return;
      $('ev-modal-title').textContent = 'Edit Event';
      $('ev-input-id').value = ev.id;
      $('ev-input-title').value = ev.title;
      $('ev-input-start').value = toDatetimeLocal(ev.startTime);
      $('ev-input-end').value = toDatetimeLocal(ev.endTime);
      $('ev-input-target').value = ev.targetHours > 0 ? ev.targetHours : '';
      $('ev-input-pin').checked = Boolean(ev.pinned);
      $('ev-btn-delete').classList.remove('hidden');
    } else {
      $('ev-modal-title').textContent = 'New Event';
      $('ev-input-id').value = '';
      $('ev-input-title').value = '';
      $('ev-input-start').value = toDatetimeLocal(now);
      $('ev-input-end').value = toDatetimeLocal(now + 7 * 86400000);
      $('ev-input-target').value = '';
      $('ev-input-pin').checked = state.events.length === 0;
      $('ev-btn-delete').classList.add('hidden');
    }
    $('modal-event').classList.remove('hidden');
  }

  async function saveEventFromModal() {
    const title = $('ev-input-title').value.trim();
    const startMs = new Date($('ev-input-start').value).getTime();
    const endMs = new Date($('ev-input-end').value).getTime();
    const targetHours = Math.max(0, parseFloat($('ev-input-target').value) || 0);
    const pin = $('ev-input-pin').checked;
    if (!title || isNaN(startMs) || isNaN(endMs) || endMs <= startMs) {
      alert('Enter a title and ensure End time is after Start time.');
      return;
    }

    const existingId = $('ev-input-id').value;
    const prevEv = existingId ? state.events.find((e) => e.id === existingId) : null;

    if (pin) {
      for (const e of state.events) {
        if (e.pinned && e.id !== existingId) {
          e.pinned = false;
          await FocusDB.put('events', e);
        }
      }
      state.dDayEventId = existingId || null;
    }

    const ev = {
      id: existingId || `ev_${Date.now()}`,
      title,
      startTime: startMs,
      endTime: endMs,
      targetHours,
      checklist: prevEv && Array.isArray(prevEv.checklist) ? prevEv.checklist : [],
      pinned: pin,
      createdAt: prevEv ? prevEv.createdAt : Date.now()
    };
    await FocusDB.put('events', ev);
    await reloadAll();
    $('modal-event').classList.add('hidden');
    renderEvents();
    renderTimerStatic();
  }

  // ---------- TIMER ENGINE ----------
  function getActiveEventsSorted() {
    const now = Date.now();
    return state.events
      .filter((e) => e.endTime > now)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.endTime - b.endTime);
  }

  function getTodayTotals() {
    const now = Date.now();
    const todayKey = FocusDB.getStudyDateKey(now, state.settings.dayResetHour);
    let todaySec = 0;
    let subjectSec = 0;
    const activeSubj = state.settings.activeSubjectId;

    for (const s of state.sessions) {
      if (FocusDB.getStudyDateKey(s.startTime, state.settings.dayResetHour) === todayKey) {
        const sec = s.durationMs / 1000;
        todaySec += sec;
        if (s.subjectId === activeSubj) subjectSec += sec;
      }
    }

    if (state.running && state.running.pomoPhase !== 'break') {
      const liveSec = Math.max(0, (now - state.running.startTime) / 1000);
      todaySec += liveSec;
      if (state.running.subjectId === activeSubj) subjectSec += liveSec;
    }

    return { todaySec, subjectSec, todayKey };
  }

  function updateSoundLabel() {
    const btn = $('timer-btn-sound');
    if (!window.FocusAudio || !btn) return;
    const st = FocusAudio.getState();
    if (st.isPlaying) {
      btn.textContent = 'Sound: On';
      btn.classList.remove('muted', 'sound-paused');
      btn.classList.add('sound-on');
    } else if (st.anyActive) {
      btn.textContent = 'Sound: Paused';
      btn.classList.remove('muted', 'sound-on');
      btn.classList.add('sound-paused');
    } else {
      btn.textContent = 'Sound: Off';
      btn.classList.remove('sound-on', 'sound-paused');
      btn.classList.add('muted');
    }
  }

  const TIMER_PLAY_ICON = '<svg class="timer-toggle-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7,4 20,12 7,20"/></svg>';
  const TIMER_PAUSE_ICON = '<svg class="timer-toggle-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="0.5"/><rect x="14" y="4" width="4" height="16" rx="0.5"/></svg>';

  function syncTimerToggleButton() {
    const btn = $('timer-btn-toggle');
    if (!btn) return;
    const isRunning = Boolean(state.running);
    const nextState = isRunning ? 'running' : 'idle';
    const nextLabel = isRunning ? 'Pause timer' : 'Start timer';
    if (btn.dataset.timerState !== nextState || !btn.querySelector('svg')) {
      btn.dataset.timerState = nextState;
      btn.innerHTML = isRunning ? TIMER_PAUSE_ICON : TIMER_PLAY_ICON;
    }
    btn.classList.toggle('is-running', isRunning);
    btn.setAttribute('aria-pressed', String(isRunning));
    if (btn.getAttribute('aria-label') !== nextLabel) {
      btn.setAttribute('aria-label', nextLabel);
    }
  }

  function renderTimerStatic() {
    const activeEvs = getActiveEventsSorted();
    let shown = activeEvs.find((e) => e.id === state.dDayEventId) || activeEvs[0] || null;
    state.dDayEventId = shown ? shown.id : null;

    if (shown) {
      const daysLeft = Math.ceil((shown.endTime - Date.now()) / 86400000);
      const idx = activeEvs.findIndex((e) => e.id === shown.id);
      const cycleHint = activeEvs.length > 1 ? ` (${idx + 1}/${activeEvs.length})` : '';
      $('timer-d-day').textContent = `D-${daysLeft} · ${shown.title}${cycleHint}`;
    } else {
      $('timer-d-day').textContent = 'D-?';
    }

    const isPomo = state.timerMode === 'pomodoro';
    $('timer-mode-stopwatch').classList.toggle('active', !isPomo);
    $('timer-mode-pomo').classList.toggle('active', isPomo);
    $('timer-btn-reset-pomo').classList.toggle('hidden', !isPomo);
    $('timer-pomo-sep').classList.toggle('hidden', !isPomo);

    const subj = state.subjects.find((s) => s.id === state.settings.activeSubjectId) || state.subjects[0];
    if (subj) {
      $('timer-subject-name').textContent = subj.name;
      $('timer-subject-dot').style.backgroundColor = subj.color;
    }

    syncTimerToggleButton();
    updateAwakeLabels();
    updateSoundLabel();
    updateTimerTick();
  }

  function updateTimerTick() {
    const now = Date.now();
    const { todaySec, subjectSec } = getTodayTotals();
    syncTimerToggleButton();

    const renderTimer = (el, s) => {
      if (window.FocusFonts && FocusFonts.renderTimerText) FocusFonts.renderTimerText(el, s);
      else el.textContent = s;
    };

    if (state.running) {
      const elapsedMs = Math.max(0, now - state.running.startTime);
      if (state.running.mode === 'pomodoro') {
        const remMs = state.running.targetMs - elapsedMs;
        if (remMs <= 0) {
          handlePomodoroComplete();
          return;
        }
        $('timer-state-label').textContent = state.running.pomoPhase === 'work' ? 'Focusing · Pomodoro' : 'Break · Pomodoro';
        renderTimer($('timer-display'), fmtHMS(Math.ceil(remMs / 1000)));
      } else {
        $('timer-state-label').textContent = 'Focusing';
        renderTimer($('timer-display'), fmtHMS(elapsedMs / 1000));
      }
    } else {
      if (state.timerMode === 'pomodoro') {
        const mins = state.pomoPhase === 'work' ? state.settings.pomoWorkMin : state.settings.pomoBreakMin;
        $('timer-state-label').textContent = state.pomoPhase === 'work' ? 'Pomodoro Ready' : 'Break Ready';
        renderTimer($('timer-display'), fmtHMS(mins * 60));
      } else {
        $('timer-state-label').textContent = 'Ready';
        renderTimer($('timer-display'), '0:00:00');
      }
    }

    renderTimer($('timer-subject-total'), fmtHMS(subjectSec));
    renderTimer($('timer-today-total'), fmtHMS(todaySec));

    // Daily goal hairline bar under Today
    const goalH = Number(state.settings.dailyGoalHours) || 0;
    const goalTrack = $('timer-goal-track');
    if (goalH > 0) {
      const pct = Math.min(100, (todaySec / (goalH * 3600)) * 100);
      $('timer-today-label').textContent = `Today · ${goalH}h`;
      $('timer-goal-fill').style.width = `${pct.toFixed(1)}%`;
      goalTrack.classList.remove('hidden');
    } else {
      $('timer-today-label').textContent = 'Today';
      goalTrack.classList.add('hidden');
    }

    const packId = state.settings.studyconPack || 'knight';
    const tier = FocusIcons.getStudyTier(todaySec, packId);
    const cacheKey = `${packId}:${tier.level}`;
    if ($('timer-icon-slot').dataset.level !== cacheKey) {
      $('timer-icon-slot').innerHTML = FocusIcons.renderStudyIcon(todaySec, packId);
      $('timer-icon-slot').dataset.level = cacheKey;
      $('timer-tier-label').textContent = tier.label;
    }
  }

  function playSoftChime() {
    if (state.settings.pomoChimes === false) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(528, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.9);
    } catch (_) {}
  }

  async function handlePomodoroComplete() {
    playSoftChime();
    const finished = state.running;
    await stopCurrentSession(false, false);

    if (finished.pomoPhase === 'work') {
      state.pomoPhase = 'break';
    } else {
      state.pomoPhase = 'work';
    }
    renderTimerStatic();
  }

  async function startSession(skipBreakCheck = false) {
    hideSessionToast();
    const now = Date.now();
    const lastEnd = state.settings.lastSessionEnd;
    const resetH = state.settings.dayResetHour;

    if (
      !skipBreakCheck &&
      state.pomoPhase === 'work' &&
      lastEnd &&
      FocusDB.getStudyDateKey(lastEnd, resetH) === FocusDB.getStudyDateKey(now, resetH)
    ) {
      const gapMs = now - lastEnd;
      if (gapMs >= state.settings.breakMinSec * 1000) {
        state.pendingBreak = { startTime: lastEnd, endTime: now, durationMs: gapMs };
        openBreakLogModal(state.pendingBreak);
      }
    }

    const targetMs = state.timerMode === 'pomodoro'
      ? (state.pomoPhase === 'work' ? state.settings.pomoWorkMin : state.settings.pomoBreakMin) * 60 * 1000
      : null;

    state.running = {
      subjectId: state.settings.activeSubjectId,
      startTime: now,
      mode: state.timerMode,
      pomoPhase: state.timerMode === 'pomodoro' ? state.pomoPhase : 'work',
      targetMs
    };
    localStorage.setItem(ACTIVE_TIMER_KEY, JSON.stringify(state.running));
    syncTimerToggleButton();

    try {
      syncNativeTimerStart(state.running);
    } catch (_) {}
    if (state.settings.keepAwake) {
      setWakeLock(true).catch(() => {});
    }
    renderTimerStatic();
  }

  async function stopCurrentSession(updateLastEnd = true, asPause = false) {
    if (!state.running) return;
    const now = Date.now();
    const active = state.running;
    const durationMs = Math.max(0, now - active.startTime);

    state.running = null;
    localStorage.removeItem(ACTIVE_TIMER_KEY);
    syncTimerToggleButton();
    try {
      syncNativeTimerStop(asPause);
    } catch (_) {}

    if (durationMs >= 2000) {
      if (active.pomoPhase === 'break') {
        await FocusDB.put('breaks', {
          id: `brk_${active.startTime}`,
          tag: '#rest',
          startTime: active.startTime,
          endTime: now,
          durationMs
        });
      } else {
        const prevLastEnd = state.settings.lastSessionEnd;
        const sesObj = {
          id: `ses_${active.startTime}`,
          subjectId: active.subjectId,
          startTime: active.startTime,
          endTime: now,
          durationMs,
          mode: active.mode,
          note: ''
        };
        await FocusDB.put('sessions', sesObj);
        if (updateLastEnd) {
          state.settings.lastSessionEnd = now;
          await FocusDB.saveSettings(state.settings);
        }
        state.lastSavedSession = { id: sesObj.id, prevLastEnd };
        showSessionToast(sesObj);
      }
      await reloadAll();
    }
    renderTimerStatic();
  }

  // ---------- POST-STOP QUICK TRIM / UNDO TOAST ----------
  function showSessionToast(ses) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    $('toast-msg').textContent = `Saved ${fmtShortDur(ses.durationMs)}`;
    $('session-toast').classList.remove('hidden');
    state.toastTimer = setTimeout(() => hideSessionToast(), 7500);
  }

  function hideSessionToast() {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = null;
    $('session-toast').classList.add('hidden');
  }

  function openTrimModal() {
    if (!state.lastSavedSession) return;
    const ses = state.sessions.find((s) => s.id === state.lastSavedSession.id);
    if (!ses) return;
    hideSessionToast();
    $('trim-current-info').textContent = `Recorded: ${fmtShortDur(ses.durationMs)} (${fmtClockTime(ses.startTime)} – ${fmtClockTime(ses.endTime)})`;
    $('trim-input-min').value = '';
    $('trim-input-note').value = ses.note || '';
    document.querySelectorAll('.trim-chip').forEach((c) => c.classList.remove('active'));
    $('modal-trim').classList.remove('hidden');
  }

  // ---------- SOUNDSCAPES POPUP MODAL + DEDICATED MUSIC VIEW (v15 PERSISTENT YT HOST) ----------
  function ensureMusicCatalog() {
    if (!window.FocusAudio || !FocusAudio.ensureCatalogLoaded) return;
    if (!FocusAudio.isCatalogLoaded() && !FocusAudio.isCatalogLoading()) {
      FocusAudio.ensureCatalogLoaded().then(() => {
        if (state.view === 'music' || isAudioModalOpen()) renderMusicView();
      });
    }
  }

  async function refreshLocalTracksMeta() {
    if (!FocusDB.getLocalTrackMeta) return;
    try {
      const meta = await FocusDB.getLocalTrackMeta();
      state.localTracksMeta = Array.isArray(meta) ? meta : [];
      if (window.FocusAudio && FocusAudio.setLocalTrackMeta) {
        FocusAudio.setLocalTrackMeta(state.localTracksMeta);
      }
    } catch (_) {}
  }

  // CRITICAL: #yt-persistent-host stays mounted under <body> permanently.
  // We ONLY toggle offscreen vs. positioned over #audio-stream-slot (never reparent, never display:none).
  let ytSyncRafId = 0;
  let ytHudTimer = null;
  let ytSlotObserver = null;

  function hideYtHud() {
    if (ytHudTimer) {
      clearTimeout(ytHudTimer);
      ytHudTimer = null;
    }
    const host = $('yt-persistent-host');
    if (host) host.classList.remove('hud-open');
  }

  function showYtHudAutoFade() {
    const host = $('yt-persistent-host');
    if (!host || host.classList.contains('native-ui')) return;
    host.classList.add('hud-open');
    if (ytHudTimer) clearTimeout(ytHudTimer);
    ytHudTimer = setTimeout(() => {
      const h = $('yt-persistent-host');
      if (h) h.classList.remove('hud-open');
      ytHudTimer = null;
    }, 3000);
  }

  function syncYtUiButtons() {
    if (!window.FocusAudio) return;
    const st = FocusAudio.getState();
    const nativeOn = Boolean(st.stream && st.stream.nativeControls);
    const host = $('yt-persistent-host');
    if (host) {
      host.classList.toggle('native-ui', nativeOn);
      if (nativeOn) hideYtHud();
    }
    const headerBtn = $('stream-btn-ytui');
    if (headerBtn) {
      headerBtn.classList.toggle('active', nativeOn);
      headerBtn.textContent = nativeOn ? 'Focus UI' : 'YT UI';
    }
    const hudPlay = $('yt-hud-playpause');
    if (hudPlay && window.FocusIcons) {
      hudPlay.innerHTML = st.isPlaying ? FocusIcons.UI.pause : FocusIcons.UI.play;
      hudPlay.setAttribute('aria-label', st.isPlaying ? 'Pause' : 'Play');
    }
  }

  function ensureYtSlotObserver() {
    const slot = $('audio-stream-slot');
    if (!slot || typeof ResizeObserver === 'undefined' || ytSlotObserver) return;
    ytSlotObserver = new ResizeObserver(() => syncYtHostPosition());
    ytSlotObserver.observe(slot);
  }

  function startYtSyncLoop(durationMs = 280) {
    if (ytSyncRafId) cancelAnimationFrame(ytSyncRafId);
    const endAt = performance.now() + durationMs;
    const tick = () => {
      syncYtHostPosition();
      if (performance.now() < endAt) {
        ytSyncRafId = requestAnimationFrame(tick);
      } else {
        ytSyncRafId = 0;
        syncYtHostPosition();
      }
    };
    ytSyncRafId = requestAnimationFrame(tick);
  }

  function syncYtHostPosition() {
    if (isNativeStreamMode()) return;
    const host = $('yt-persistent-host');
    if (!host || !window.FocusAudio) return;
    syncYtUiButtons();

    const st = FocusAudio.getState();
    const inMusicSurface = (state.view === 'music' || isAudioModalOpen());
    const slot = $('audio-stream-slot');
    const mediaBox = $('music-np-stream-media');
    const show = Boolean(
      st.stream
      && st.stream.active
      && !st.stream.isDirectStream
      && inMusicSurface
      && slot
      && mediaBox
      && !mediaBox.classList.contains('hidden')
    );

    if (!show) {
      host.classList.remove('visible');
      host.style.left = '-9999px';
      host.style.top = '0px';
      host.style.width = '1px';
      host.style.height = '1px';
      host.style.opacity = '';
      host.style.pointerEvents = '';
      host.style.clipPath = '';
      host.style.zIndex = '-1';
      host.setAttribute('aria-hidden', 'true');
      return;
    }

    ensureYtSlotObserver();
    const r = slot.getBoundingClientRect();
    let clipTop = Math.max(0, r.top);
    let clipBottom = Math.min(window.innerHeight, r.bottom);
    let clipLeft = Math.max(0, r.left);
    let clipRight = Math.min(window.innerWidth, r.right);

    const clipAncestors = [
      $('music-np-card'),
      document.querySelector('#music-layout-root .music-left-col'),
      isAudioModalOpen() ? $('audio-modal-body') : null,
      !isAudioModalOpen() ? $('main-topbar') : null
    ];
    for (const anc of clipAncestors) {
      if (!anc) continue;
      const ar = anc.getBoundingClientRect();
      if (anc.id === 'main-topbar') {
        clipTop = Math.max(clipTop, ar.bottom);
      } else {
        clipTop = Math.max(clipTop, ar.top);
        clipBottom = Math.min(clipBottom, ar.bottom);
        clipLeft = Math.max(clipLeft, ar.left);
        clipRight = Math.min(clipRight, ar.right);
      }
    }

    const visW = clipRight - clipLeft;
    const visH = clipBottom - clipTop;
    if (r.width < 16 || r.height < 16 || visW < 4 || visH < 4) {
      host.classList.remove('visible');
      host.style.left = '-9999px';
      host.style.top = '0px';
      host.style.width = '1px';
      host.style.height = '1px';
      host.style.opacity = '0.001';
      host.style.pointerEvents = 'none';
      host.style.clipPath = '';
      host.style.zIndex = '-1';
      host.setAttribute('aria-hidden', 'true');
      return;
    }

    const insetTop = Math.max(0, clipTop - r.top);
    const insetRight = Math.max(0, r.right - clipRight);
    const insetBottom = Math.max(0, r.bottom - clipBottom);
    const insetLeft = Math.max(0, clipLeft - r.left);

    host.classList.add('visible');
    host.style.left = `${r.left}px`;
    host.style.top = `${r.top}px`;
    host.style.width = `${r.width}px`;
    host.style.height = `${r.height}px`;
    host.style.opacity = '1';
    host.style.pointerEvents = 'auto';
    host.style.borderRadius = '10px';
    host.style.clipPath = `inset(${insetTop}px ${insetRight}px ${insetBottom}px ${insetLeft}px round 10px)`;
    host.style.zIndex = isAudioModalOpen() ? '160' : '15';
    host.setAttribute('aria-hidden', 'false');
  }

  function probeAudioDuration(file) {
    return new Promise((resolve) => {
      let url = '';
      let done = false;
      const a = document.createElement('audio');
      a.preload = 'metadata';
      const finish = (sec) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        a.onloadedmetadata = null;
        a.onerror = null;
        a.removeAttribute('src');
        if (url) {
          try { URL.revokeObjectURL(url); } catch (_) {}
        }
        resolve(Number.isFinite(sec) && sec > 0 ? Math.round(sec * 100) / 100 : 0);
      };
      const timer = setTimeout(() => finish(0), 2500);
      try {
        url = URL.createObjectURL(file);
        a.onloadedmetadata = () => finish(a.duration);
        a.onerror = () => finish(0);
        a.src = url;
      } catch (_) {
        finish(0);
      }
    });
  }

  async function importLocalAudioFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (files.length === 0 || !FocusDB.putLocalTrack) return;
    state.localAudioError = false;
    state.localAudioStatus = `Importing ${files.length} file${files.length > 1 ? 's' : ''}...`;
    renderMusicView();

    let added = 0;
    const activePl = state.activeLocalPlaylistId !== 'all'
      ? (state.settings.localPlaylists || []).find((pl) => pl.id === state.activeLocalPlaylistId)
      : null;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const durationSec = await probeAudioDuration(f);
        const cleanTitle = (f.name || 'Untitled Audio').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled Audio';
        const id = `local_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
        await FocusDB.putLocalTrack({
          id,
          title: cleanTitle.slice(0, 80),
          mimeType: f.type || 'audio/mpeg',
          size: f.size,
          durationSec,
          addedAt: Date.now() + i,
          blob: f
        });
        if (activePl) {
          if (!Array.isArray(activePl.trackIds)) activePl.trackIds = [];
          activePl.trackIds.push(id);
        }
        added++;
      } catch (_) {}
    }

    if (activePl && added > 0) {
      await FocusDB.saveSettings(state.settings);
    }
    await refreshLocalTracksMeta();
    if (added > 0) {
      state.localAudioError = false;
      state.localAudioStatus = `Imported ${added} track${added > 1 ? 's' : ''} offline.`;
    } else {
      state.localAudioError = true;
      state.localAudioStatus = 'Could not import audio file(s).';
    }
    renderMusicView();
  }

  async function importNativeLocalAudioFiles() {
    const plugin = isNativeStreamMode() ? window.Capacitor.Plugins.NativeStream : null;
    if (!plugin || !plugin.pickLocalAudioFiles || !FocusDB.putLocalTrack) return;
    state.localAudioError = false;
    state.localAudioStatus = 'Opening audio picker...';
    renderMusicView();

    try {
      const res = await plugin.pickLocalAudioFiles();
      if (!res || res.cancelled || !Array.isArray(res.tracks) || res.tracks.length === 0) {
        state.localAudioStatus = '';
        renderMusicView();
        return;
      }
      const activePl = state.activeLocalPlaylistId !== 'all'
        ? (state.settings.localPlaylists || []).find((pl) => pl.id === state.activeLocalPlaylistId)
        : null;

      let added = 0;
      for (const tr of res.tracks) {
        if (!tr || !tr.id || !tr.filePath) continue;
        await FocusDB.putLocalTrack({
          id: tr.id,
          title: (tr.title || 'Untitled Audio').slice(0, 100),
          artist: (tr.artist || 'Local Audio').slice(0, 80),
          mimeType: tr.mimeType || 'audio/mpeg',
          size: Number(tr.size) || 0,
          durationSec: Number(tr.durationSec) || 0,
          filePath: tr.filePath,
          artworkPath: tr.artworkPath || '',
          addedAt: Number(tr.addedAt) || Date.now()
        });
        if (activePl) {
          if (!Array.isArray(activePl.trackIds)) activePl.trackIds = [];
          activePl.trackIds.push(tr.id);
        }
        added++;
      }

      if (activePl && added > 0) {
        await FocusDB.saveSettings(state.settings);
      }
      await refreshLocalTracksMeta();
      if (added > 0) {
        state.localAudioError = false;
        state.localAudioStatus = `Imported ${added} track${added > 1 ? 's' : ''} offline.`;
      } else {
        state.localAudioError = true;
        state.localAudioStatus = 'Could not import audio file(s).';
      }
    } catch (err) {
      state.localAudioError = true;
      state.localAudioStatus = (err && (err.message || err.errorMessage)) || 'Could not import audio file(s).';
    }
    renderMusicView();
  }

  // ---------- REUSABLE SINGLE-LINE CONDITIONAL INFINITE MARQUEE ----------
  const MARQUEE_GAP_PX = 48;
  const MARQUEE_SPEED_PX_PER_SEC = 40;
  const MARQUEE_PAUSE_SEC = 1.5;
  const MARQUEE_MIN_SCROLL_SEC = 2.5;
  const marqueeKeyframeRegistry = new Set();

  function ensureMarqueeKeyframes(pausePct) {
    const key = Math.round(pausePct * 10);
    const animName = `focus-marquee-hold-${key}`;
    if (marqueeKeyframeRegistry.has(animName)) return animName;
    marqueeKeyframeRegistry.add(animName);
    let styleEl = document.getElementById('focus-marquee-keyframes');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'focus-marquee-keyframes';
      document.head.appendChild(styleEl);
    }
    const pctStr = (key / 10).toFixed(1);
    styleEl.textContent += `\n@keyframes ${animName} { 0%, ${pctStr}% { transform: translateX(0); } 100% { transform: translateX(calc(-1 * var(--marquee-distance, 0px))); } }`;
    return animName;
  }

  function applyMarqueeMeasurement(containerEl, force = false) {
    const meta = containerEl && containerEl._marqueeState;
    if (!meta) return;
    const text = meta.text || '';
    const containerWidth = containerEl.clientWidth;
    if (containerWidth <= 0) {
      containerEl.classList.remove('is-marquee');
      containerEl.textContent = text;
      return;
    }
    const lastKey = `${text}::${containerWidth}`;
    if (!force && meta.lastMeasuredKey === lastKey) return;

    // Render single static span to measure true rendered width without duplicating text
    containerEl.classList.remove('is-marquee');
    containerEl.style.removeProperty('--marquee-distance');
    containerEl.style.removeProperty('--marquee-duration');
    containerEl.style.removeProperty('--marquee-anim-name');
    containerEl.innerHTML = '';
    const measureSpan = document.createElement('span');
    measureSpan.className = 'marquee-single';
    measureSpan.textContent = text;
    containerEl.appendChild(measureSpan);

    const textWidth = Math.max(
      Math.ceil(measureSpan.getBoundingClientRect().width),
      measureSpan.scrollWidth || 0
    );
    meta.lastMeasuredKey = lastKey;

    if (textWidth <= containerWidth + 1) {
      // Fits cleanly: keep static single-line, zero animation, zero duplicate, zero mask
      return;
    }

    const distance = textWidth + MARQUEE_GAP_PX;
    const scrollSec = Math.max(MARQUEE_MIN_SCROLL_SEC, distance / MARQUEE_SPEED_PX_PER_SEC);
    const totalSec = MARQUEE_PAUSE_SEC + scrollSec;
    const pausePct = (MARQUEE_PAUSE_SEC / totalSec) * 100;
    const animName = ensureMarqueeKeyframes(pausePct);

    const track = document.createElement('div');
    track.className = 'marquee-track';

    const copy1 = document.createElement('span');
    copy1.className = 'marquee-text';
    copy1.textContent = text;

    const spacer = document.createElement('span');
    spacer.className = 'marquee-spacer';
    spacer.setAttribute('aria-hidden', 'true');

    const copy2 = document.createElement('span');
    copy2.className = 'marquee-text';
    copy2.setAttribute('aria-hidden', 'true');
    copy2.textContent = text;

    track.appendChild(copy1);
    track.appendChild(spacer);
    track.appendChild(copy2);

    containerEl.innerHTML = '';
    containerEl.appendChild(track);
    containerEl.style.setProperty('--marquee-distance', `${distance}px`);
    containerEl.style.setProperty('--marquee-duration', `${totalSec.toFixed(2)}s`);
    containerEl.style.setProperty('--marquee-anim-name', animName);
    containerEl.classList.add('is-marquee');
  }

  function setupMarqueeTitle(containerEl, text) {
    if (!containerEl) return;
    const nextText = String(text == null ? '' : text);
    containerEl.classList.add('marquee-container');

    if (!containerEl._marqueeState) {
      containerEl._marqueeState = { text: null, lastMeasuredKey: null, observer: null, fontsBound: false };
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => {
          applyMarqueeMeasurement(containerEl, false);
        });
        ro.observe(containerEl);
        containerEl._marqueeState.observer = ro;
      }
      if (!containerEl._marqueeState.fontsBound && document.fonts && document.fonts.ready) {
        containerEl._marqueeState.fontsBound = true;
        document.fonts.ready.then(() => {
          if (containerEl._marqueeState) {
            applyMarqueeMeasurement(containerEl, true);
          }
        }).catch(() => {});
      }
    }

    const meta = containerEl._marqueeState;
    if (meta.text === nextText && meta.lastMeasuredKey && containerEl.clientWidth > 0) {
      return;
    }
    meta.text = nextText;
    meta.lastMeasuredKey = null;
    applyMarqueeMeasurement(containerEl, true);
  }
  window.setupMarqueeTitle = setupMarqueeTitle;

  // ---------- OBSIDIAN TOAST ----------
  function showToast(msg, ms = 2200) {
    const el = $('obs-toast');
    if (!el || !msg) return;
    if (state.obsToastTimer) clearTimeout(state.obsToastTimer);
    el.textContent = String(msg);
    el.classList.remove('hidden');
    state.obsToastTimer = setTimeout(() => {
      el.classList.add('hidden');
      state.obsToastTimer = null;
    }, ms);
  }

  // ---------- SMART RESUME (PERSIST & HYDRATE PAUSED — NEVER AUTO-PLAYS) ----------
  function saveLastPlayback(force = false) {
    if (!window.FocusAudio || !FocusAudio.getLastPlaybackSnapshot || !state.settings) return;
    if (!force && Date.now() - (state.lastPlaybackSaveAt || 0) < 4800) return;
    const snap = FocusAudio.getLastPlaybackSnapshot();
    if (!snap) return;
    const q = state.playbackQueue || {};
    const raw = {
      ...snap,
      scope: snap.source === 'stream' ? 'stream' : (q.scope || snap.source),
      playlistId: snap.source === 'stream' ? null : (q.playlistId || null),
      updatedAt: Date.now()
    };
    const serialized = window.FocusQueue && FocusQueue.serializeLastPlayback
      ? FocusQueue.serializeLastPlayback(raw)
      : raw;
    if (!serialized) return;
    state.lastPlaybackSaveAt = Date.now();
    state.settings.lastPlayback = serialized;
    FocusDB.saveSettings(state.settings).catch(() => {});
  }

  async function hydrateLastPlayback() {
    if (!window.FocusAudio || !FocusAudio.hydratePaused || !state.settings) return false;
    const parsed = window.FocusQueue && FocusQueue.parseLastPlayback
      ? FocusQueue.parseLastPlayback(state.settings.lastPlayback)
      : state.settings.lastPlayback;
    if (!parsed) return false;

    if (parsed.source === 'builtin') {
      if (FocusAudio.ensureCatalogLoaded && !FocusAudio.isCatalogLoaded()) {
        await FocusAudio.ensureCatalogLoaded().catch(() => {});
      }
      if (!FocusAudio.getTrack(parsed.trackId)) return false;
      const scope = parsed.scope || 'builtin';
      const tracks = getTracksForScope(scope, parsed.playlistId);
      if (tracks.length > 0 && window.FocusQueue) {
        state.playbackQueue = FocusQueue.buildQueue({
          scope,
          playlistId: parsed.playlistId || null,
          items: tracksToQueueItems(tracks),
          shuffle: state.playbackQueue.shuffle,
          loopMode: state.playbackQueue.loopMode,
          startTrackId: parsed.trackId
        });
      }
      const ok = FocusAudio.hydratePaused(parsed);
      if (ok) {
        state.lastPlaybackKey = `builtin:${parsed.trackId}`;
        state.lastAudioPaused = true;
      }
      return ok;
    }

    if (parsed.source === 'local') {
      if (!FocusAudio.getTrack(parsed.trackId)) return false;
      const scope = parsed.scope || 'local';
      const tracks = getTracksForScope(scope, parsed.playlistId);
      if (tracks.length > 0 && window.FocusQueue) {
        state.playbackQueue = FocusQueue.buildQueue({
          scope,
          playlistId: parsed.playlistId || null,
          items: tracksToQueueItems(tracks),
          shuffle: state.playbackQueue.shuffle,
          loopMode: state.playbackQueue.loopMode,
          startTrackId: parsed.trackId
        });
      }
      const ok = FocusAudio.hydratePaused(parsed);
      if (ok) {
        state.lastPlaybackKey = `local:${parsed.trackId}`;
        state.lastAudioPaused = true;
      }
      return ok;
    }

    if (parsed.source === 'stream' && parsed.streamMeta) {
      const sm = parsed.streamMeta;
      if (isRemovedRadioItem(sm)) return false;
      const urlStr = String(sm.url || '');
      const isAudius = sm.source === 'audius' || /audius\.co/i.test(urlStr);
      const isSc = sm.source === 'soundcloud' || /soundcloud\.com/i.test(urlStr);
      const isDirect = Boolean(sm.isDirectStream || isAudius || (!sm.videoId && !sm.playlistId && !sm.channelId && !isSc && FocusAudio.isDirectAudioUrl && FocusAudio.isDirectAudioUrl(urlStr)));
      const src = sm.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
      state.activeStream = {
        label: sm.title || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Audio Stream' : 'YouTube Stream'))),
        title: sm.title || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Audio Stream' : 'YouTube Stream'))),
        artist: sm.artist || sm.uploader || '',
        uploader: sm.uploader || sm.artist || '',
        artwork: sm.artwork || sm.thumbnailUrl || '',
        thumbnailUrl: sm.thumbnailUrl || sm.artwork || '',
        source: src,
        videoId: (isDirect || isSc || isAudius) ? null : (sm.videoId || null),
        playlistId: (isDirect || isSc || isAudius) ? null : (sm.playlistId || null),
        channelId: (isDirect || isSc || isAudius) ? null : (sm.channelId || null),
        url: urlStr,
        isLive: Boolean(sm.isLive && !isAudius && !isSc),
        isDirectStream: isDirect
      };
      if (!isDirect && !isSc && !isAudius && sm.videoId && FocusDB.getStreamChapters && !state.streamChaptersMap[sm.videoId]) {
        const rec = await FocusDB.getStreamChapters(sm.videoId).catch(() => null);
        if (rec && Array.isArray(rec.chapters)) state.streamChaptersMap[sm.videoId] = rec.chapters;
      }
      const ok = FocusAudio.hydratePaused(parsed);
      if (ok) {
        state.lastPlaybackKey = `stream:${sm.videoId || urlStr || ''}`;
        state.lastAudioPaused = true;
      }
      return ok;
    }
    return false;
  }

  // ---------- PER-SCOPE SORTING & PERSISTENT CUSTOM ORDER ----------
  const SORT_OPTIONS_BASE = [
    { id: 'custom', label: 'Custom' },
    { id: 'name-asc', label: 'Name A–Z' },
    { id: 'name-desc', label: 'Name Z–A' },
    { id: 'duration-asc', label: 'Duration ↑' },
    { id: 'duration-desc', label: 'Duration ↓' },
    { id: 'recent', label: 'Recent' }
  ];

  function getScopeSortPref(scopeKey, allowArtist = false) {
    const prefs = (state.settings && state.settings.musicSortPrefs) || {};
    const raw = prefs[scopeKey] || {};
    const sortMode = window.FocusQueue && FocusQueue.normalizeSortMode
      ? FocusQueue.normalizeSortMode(raw.sortMode || 'custom', allowArtist)
      : (raw.sortMode || 'custom');
    const customOrder = Array.isArray(raw.customOrder) ? raw.customOrder.map(String) : [];
    return { sortMode, customOrder };
  }

  function ensureMusicSortPrefsObj() {
    if (!state.settings.musicSortPrefs || typeof state.settings.musicSortPrefs !== 'object') {
      state.settings.musicSortPrefs = {};
    }
    return state.settings.musicSortPrefs;
  }

  function isScopeReordering(scopeKey) {
    return Boolean(scopeKey && state.reorderScopes && state.reorderScopes[scopeKey]);
  }

  function getScopeKeyFromActiveQueue() {
    const q = state.playbackQueue;
    if (!q) return '';
    if (q.scope === 'builtin') return 'builtin';
    if (q.scope === 'local') return 'local';
    if (q.scope === 'local-playlist' && q.playlistId) return `local-playlist:${q.playlistId}`;
    return '';
  }

  function syncActiveQueueIfMatchingScope(scopeKey) {
    if (!window.FocusQueue || !window.FocusAudio) return;
    const q = state.playbackQueue;
    if (!q || q.shuffle) return;
    const activeScopeKey = getScopeKeyFromActiveQueue();
    if (!activeScopeKey || activeScopeKey !== scopeKey) return;
    const tracks = getTracksForScope(q.scope, q.playlistId);
    const st = FocusAudio.getState();
    FocusQueue.syncUnshuffledOrder(q, tracksToQueueItems(tracks), st.musicId || null);
  }

  function sortTracksForScope(tracks, scopeKey, allowArtist = false) {
    if (!Array.isArray(tracks) || tracks.length < 2 || !window.FocusQueue || !FocusQueue.sortItems) {
      return Array.isArray(tracks) ? tracks.slice() : [];
    }
    const pref = getScopeSortPref(scopeKey, allowArtist);
    // For local playlists in Custom mode, playlist.trackIds already IS the authoritative order
    if (scopeKey.startsWith('local-playlist:') && pref.sortMode === 'custom') {
      return tracks.slice();
    }
    return FocusQueue.sortItems(tracks, {
      sortMode: pref.sortMode,
      customOrder: pref.customOrder,
      getId: (t) => t.id,
      getTitle: (t) => t.name || t.title || '',
      getDuration: (t) => Number(t.durationSec) || 0,
      getRecent: (t) => Number(t.addedAt) || 0,
      getArtist: (t) => t.artist || ''
    });
  }

  function sortStreamsForScope(items, scopeKey) {
    if (!Array.isArray(items) || items.length < 2 || !window.FocusQueue || !FocusQueue.sortItems) {
      return Array.isArray(items) ? items.slice() : [];
    }
    const pref = getScopeSortPref(scopeKey, false);
    if (scopeKey.startsWith('stream-playlist:') && pref.sortMode === 'custom') {
      return items.slice();
    }
    return FocusQueue.sortItems(items, {
      sortMode: pref.sortMode,
      customOrder: pref.customOrder,
      getId: (it) => it.id,
      getTitle: (it) => it.title || it.name || '',
      getDuration: (it) => Number(it.durationSec) || 0,
      getRecent: (it) => Number(it.addedAt || it.updatedAt) || 0
    });
  }

  async function setScopeSortMode(scopeKey, sortMode, allowArtist = false) {
    if (!scopeKey) return;
    const prefs = ensureMusicSortPrefsObj();
    const prev = getScopeSortPref(scopeKey, allowArtist);
    const nextMode = window.FocusQueue && FocusQueue.normalizeSortMode
      ? FocusQueue.normalizeSortMode(sortMode, allowArtist)
      : sortMode;
    prefs[scopeKey] = { sortMode: nextMode, customOrder: prev.customOrder };
    if (nextMode !== 'custom' && state.reorderScopes[scopeKey]) {
      state.reorderScopes[scopeKey] = false;
    }
    await FocusDB.saveSettings(state.settings);
    syncActiveQueueIfMatchingScope(scopeKey);
    renderMusicView();
  }

  async function saveScopeCustomOrder(scopeKey, orderedIds) {
    if (!scopeKey || !Array.isArray(orderedIds)) return;
    const ids = orderedIds.map(String);
    const prefs = ensureMusicSortPrefsObj();
    prefs[scopeKey] = { sortMode: 'custom', customOrder: ids };

    if (scopeKey.startsWith('local-playlist:')) {
      const plId = scopeKey.slice('local-playlist:'.length);
      const pl = (state.settings.localPlaylists || []).find((x) => x.id === plId);
      if (pl) {
        const existing = Array.isArray(pl.trackIds) ? pl.trackIds.slice() : [];
        const idSet = new Set(ids);
        const remainder = existing.filter((id) => !idSet.has(id));
        pl.trackIds = [...ids, ...remainder];
      }
    } else if (scopeKey.startsWith('stream-playlist:')) {
      const plId = scopeKey.slice('stream-playlist:'.length);
      const pl = (state.settings.streamPlaylists || []).find((x) => x.id === plId);
      if (pl && Array.isArray(pl.items)) {
        const map = new Map(pl.items.map((it) => [String(it.id), it]));
        const nextItems = [];
        ids.forEach((id) => {
          const it = map.get(id);
          if (it) {
            nextItems.push(it);
            map.delete(id);
          }
        });
        map.forEach((it) => nextItems.push(it));
        pl.items = nextItems;
      }
    }

    await FocusDB.saveSettings(state.settings);
    syncActiveQueueIfMatchingScope(scopeKey);
  }

  async function toggleScopeReorder(scopeKey, currentVisibleIds = [], allowArtist = false) {
    if (!scopeKey) return;
    const next = !isScopeReordering(scopeKey);
    state.reorderScopes[scopeKey] = next;
    if (next) {
      if (state.localSelectMode && (scopeKey === 'local' || scopeKey.startsWith('local-playlist:'))) {
        exitLocalSelectMode(false);
      }
      const pref = getScopeSortPref(scopeKey, allowArtist);
      // Automatically switch to Custom mode and snapshot current order so manual edits stick
      if (pref.sortMode !== 'custom' || (currentVisibleIds.length > 0 && pref.customOrder.length === 0)) {
        const baseIds = currentVisibleIds.length > 0 ? currentVisibleIds : pref.customOrder;
        await saveScopeCustomOrder(scopeKey, baseIds);
      }
    }
    renderMusicView();
  }

  function renderScopeToolsHtml(scopeKey, allowArtist = false) {
    const pref = getScopeSortPref(scopeKey, allowArtist);
    const isReorder = isScopeReordering(scopeKey);
    const opts = allowArtist
      ? [...SORT_OPTIONS_BASE, { id: 'artist', label: 'Artist' }]
      : SORT_OPTIONS_BASE;
    const optHtml = opts.map((o) =>
      `<option value="${o.id}" ${pref.sortMode === o.id ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
    ).join('');
    return `
      <select class="obs-select" data-scope-sort="${escapeHtml(scopeKey)}" data-allow-artist="${allowArtist ? '1' : '0'}" aria-label="Sort order">${optHtml}</select>
      <button type="button" class="obs-btn obs-btn-xs ${isReorder ? 'active' : ''}" data-scope-reorder="${escapeHtml(scopeKey)}" data-allow-artist="${allowArtist ? '1' : '0'}" aria-pressed="${isReorder ? 'true' : 'false'}">${isReorder ? 'Done' : 'Reorder'}</button>
    `;
  }

  async function moveScopeItemByDelta(scopeKey, itemId, delta, visibleIds) {
    if (!Array.isArray(visibleIds) || visibleIds.length < 2) return;
    const fromIdx = visibleIds.indexOf(String(itemId));
    if (fromIdx < 0) return;
    const toIdx = fromIdx + delta;
    if (toIdx < 0 || toIdx >= visibleIds.length) return;
    const nextIds = window.FocusQueue && FocusQueue.moveArrayItem
      ? FocusQueue.moveArrayItem(visibleIds, fromIdx, toIdx)
      : visibleIds.slice();
    await saveScopeCustomOrder(scopeKey, nextIds);
    renderMusicView();
  }

  // ---------- POINTER-EVENT DRAG REORDER ENGINE (ANDROID TOUCH-SAFE) ----------
  function bindPointerReorder(containerEl, { itemSelector = '[data-reorder-id]', handleSelector = '[data-drag-handle]', onCommit } = {}) {
    if (!containerEl || containerEl._reorderBound) return;
    containerEl._reorderBound = true;

    let active = null;

    const findScrollParent = (el) => {
      let node = el ? el.parentElement : null;
      while (node && node !== document.body && node !== document.documentElement) {
        const st = getComputedStyle(node);
        if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 4) {
          return node;
        }
        node = node.parentElement;
      }
      return window;
    };

    const updateDropIndicator = (dropIdx) => {
      const items = active.items;
      if (dropIdx === active.fromIdx || dropIdx === active.fromIdx + 1 || items.length === 0) {
        containerEl.removeAttribute('data-drop-active');
        return;
      }
      let y = 0;
      let refRect = null;
      if (dropIdx <= 0) {
        refRect = items[0].getBoundingClientRect();
        y = refRect.top - 1;
      } else if (dropIdx >= items.length) {
        refRect = items[items.length - 1].getBoundingClientRect();
        y = refRect.bottom + 1;
      } else {
        const prevRect = items[dropIdx - 1].getBoundingClientRect();
        const nextRect = items[dropIdx].getBoundingClientRect();
        refRect = nextRect;
        y = (prevRect.bottom + nextRect.top) / 2;
      }
      containerEl.setAttribute('data-drop-active', 'true');
      containerEl.style.setProperty('--drop-x', `${Math.round(refRect.left)}px`);
      containerEl.style.setProperty('--drop-y', `${Math.round(y)}px`);
      containerEl.style.setProperty('--drop-w', `${Math.round(refRect.width)}px`);
    };

    const calcDropIndex = (clientY) => {
      const items = active.items;
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        const mid = r.top + r.height / 2;
        if (clientY < mid) return i;
      }
      return items.length;
    };

    const autoScrollStep = () => {
      if (!active) return;
      const scroller = active.scroller;
      const isWin = scroller === window;
      const topEdge = isWin ? 64 : scroller.getBoundingClientRect().top + 48;
      const botEdge = isWin ? window.innerHeight - 64 : scroller.getBoundingClientRect().bottom - 48;
      let delta = 0;
      if (active.lastClientY < topEdge) {
        delta = -Math.min(18, Math.max(4, (topEdge - active.lastClientY) * 0.25));
      } else if (active.lastClientY > botEdge) {
        delta = Math.min(18, Math.max(4, (active.lastClientY - botEdge) * 0.25));
      }
      if (delta !== 0) {
        if (isWin) window.scrollBy(0, delta);
        else scroller.scrollTop += delta;
        const curScroll = isWin ? window.scrollY : scroller.scrollTop;
        const dy = (active.lastClientY - active.startY) + (curScroll - active.startScroll);
        active.itemEl.style.transform = `translate3d(0, ${Math.round(dy)}px, 0) scale(1.015)`;
        active.dropIdx = calcDropIndex(active.lastClientY);
        updateDropIndicator(active.dropIdx);
      }
      active.rafId = requestAnimationFrame(autoScrollStep);
    };

    const cleanup = (commit) => {
      if (!active) return;
      const ctx = active;
      active = null;
      state.isDraggingReorder = false;
      document.body.classList.remove('is-reordering');
      if (ctx.rafId) cancelAnimationFrame(ctx.rafId);
      containerEl.removeAttribute('data-drop-active');
      containerEl.style.removeProperty('--drop-x');
      containerEl.style.removeProperty('--drop-y');
      containerEl.style.removeProperty('--drop-w');
      ctx.itemEl.classList.remove('is-drag-item');
      ctx.itemEl.style.transform = '';
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
      document.removeEventListener('keydown', onKeyDown, true);
      try {
        if (ctx.handleEl.hasPointerCapture && ctx.handleEl.hasPointerCapture(ctx.pointerId)) {
          ctx.handleEl.releasePointerCapture(ctx.pointerId);
        }
      } catch (_) {}

      if (commit && typeof onCommit === 'function') {
        const fromIdx = ctx.fromIdx;
        let toIdx = ctx.dropIdx;
        if (toIdx > fromIdx) toIdx -= 1;
        if (toIdx !== fromIdx && toIdx >= 0 && toIdx < ctx.items.length) {
          onCommit({ fromIdx, toIdx, ids: ctx.items.map((el) => el.dataset.reorderId), containerEl });
        }
      }
    };

    const onMove = (e) => {
      if (!active || e.pointerId !== active.pointerId) return;
      e.preventDefault();
      active.lastClientY = e.clientY;
      const isWin = active.scroller === window;
      const curScroll = isWin ? window.scrollY : active.scroller.scrollTop;
      const dy = (e.clientY - active.startY) + (curScroll - active.startScroll);
      active.itemEl.style.transform = `translate3d(0, ${Math.round(dy)}px, 0) scale(1.015)`;
      active.dropIdx = calcDropIndex(e.clientY);
      updateDropIndicator(active.dropIdx);
    };

    const onUp = (e) => {
      if (!active || e.pointerId !== active.pointerId) return;
      cleanup(true);
    };

    const onCancel = (e) => {
      if (!active || (e.pointerId != null && e.pointerId !== active.pointerId)) return;
      cleanup(false);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape' && active) {
        e.preventDefault();
        cleanup(false);
      }
    };

    containerEl.addEventListener('pointerdown', (e) => {
      const handleEl = e.target.closest(handleSelector);
      if (!handleEl || !containerEl.contains(handleEl)) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      if (active) return;
      const itemEl = handleEl.closest(itemSelector);
      if (!itemEl) return;
      const items = Array.from(containerEl.querySelectorAll(itemSelector));
      const fromIdx = items.indexOf(itemEl);
      if (fromIdx < 0 || items.length < 2) return;

      e.preventDefault();
      e.stopPropagation();

      const scroller = findScrollParent(containerEl);
      const startScroll = scroller === window ? window.scrollY : scroller.scrollTop;

      active = {
        pointerId: e.pointerId,
        handleEl,
        itemEl,
        items,
        fromIdx,
        dropIdx: fromIdx,
        startY: e.clientY,
        lastClientY: e.clientY,
        scroller,
        startScroll,
        rafId: 0
      };
      state.isDraggingReorder = true;
      document.body.classList.add('is-reordering');
      itemEl.classList.add('is-drag-item');
      try {
        if (handleEl.setPointerCapture) handleEl.setPointerCapture(e.pointerId);
      } catch (_) {}
      document.addEventListener('pointermove', onMove, true);
      document.addEventListener('pointerup', onUp, true);
      document.addEventListener('pointercancel', onCancel, true);
      document.addEventListener('keydown', onKeyDown, true);
      active.rafId = requestAnimationFrame(autoScrollStep);
    });
  }

  // ---------- ROW ACTIONS MENU (⋯) & PLAY NEXT ----------
  function isRowMenuOpen() {
    const el = $('obs-row-menu');
    return Boolean(el && !el.classList.contains('hidden'));
  }

  function closeRowMenu() {
    const el = $('obs-row-menu');
    if (el) {
      el.classList.add('hidden');
      el.innerHTML = '';
    }
    state.rowMenuCtx = null;
  }

  function openRowMenu(triggerEl, trackId) {
    const menu = $('obs-row-menu');
    if (!menu || !triggerEl || !window.FocusAudio) return;
    if (isRowMenuOpen() && state.rowMenuCtx && state.rowMenuCtx.trackId === trackId) {
      closeRowMenu();
      return;
    }
    const trk = FocusAudio.getTrack(trackId);
    if (!trk) return;
    const isLocal = Boolean(trk.local);
    const isMusic = trk.layer === 'music';
    state.rowMenuCtx = { trackId, isLocal, isMusic };

    const items = [];
    if (isMusic) {
      items.push(`<button type="button" class="obs-row-menu-item" data-rm-action="play-next"><span>Play Next</span><span class="muted-xs">↵</span></button>`);
    }
    if (isLocal) {
      items.push(`<button type="button" class="obs-row-menu-item" data-rm-action="add-pl"><span>Add to Playlist</span><span class="muted-xs">+</span></button>`);
      items.push(`<button type="button" class="obs-row-menu-item" data-rm-action="rename"><span>Rename</span></button>`);
      items.push(`<button type="button" class="obs-row-menu-item danger" data-rm-action="delete"><span>Delete</span><span>×</span></button>`);
    }
    menu.innerHTML = items.join('');
    menu.classList.remove('hidden');

    // Viewport-aware positioning: flip up if near bottom edge
    const r = triggerEl.getBoundingClientRect();
    const mw = menu.offsetWidth || 168;
    const mh = menu.offsetHeight || 120;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
    let top = r.bottom + 4;
    if (top + mh > window.innerHeight - 12) {
      top = Math.max(8, r.top - mh - 4);
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  async function queueTrackPlayNext(trackId) {
    if (!window.FocusAudio || !window.FocusQueue) return;
    const trk = FocusAudio.getTrack(trackId);
    if (!trk || trk.layer !== 'music') return;
    const st = FocusAudio.getState();

    // Ensure queue has current active track anchored when playing Built-in/Local
    if (state.playbackQueue.playOrder.length === 0 && st.musicId) {
      const fallbackScope = st.primarySource === 'local' ? 'local' : 'builtin';
      const tracks = getTracksForScope(fallbackScope, null);
      state.playbackQueue = FocusQueue.buildQueue({
        scope: fallbackScope,
        items: tracksToQueueItems(tracks),
        shuffle: state.playbackQueue.shuffle,
        loopMode: state.playbackQueue.loopMode,
        startTrackId: st.musicId
      });
    } else if (st.musicId) {
      FocusQueue.syncCurrentTrack(state.playbackQueue, st.musicId);
    }

    const res = FocusQueue.insertPlayNext(state.playbackQueue, {
      source: trk.local ? 'local' : 'builtin',
      id: trk.id
    });
    if (res.alreadyCurrent) {
      showToast('Already playing');
    } else {
      showToast('Queued next');
    }
    if (isQueueModalOpen()) renderQueueModal();
  }

  // ---------- UP NEXT QUEUE DRAWER ----------
  function isQueueModalOpen() {
    const el = $('modal-queue');
    return Boolean(el && !el.classList.contains('hidden'));
  }

  function openQueueModal() {
    const modal = $('modal-queue');
    if (!modal) return;
    closeRowMenu();
    if (state.obsToastTimer) {
      clearTimeout(state.obsToastTimer);
      state.obsToastTimer = null;
    }
    const toast = $('obs-toast');
    if (toast) toast.classList.add('hidden');
    renderQueueModal();
    modal.classList.remove('hidden');
  }

  function closeQueueModal() {
    const modal = $('modal-queue');
    if (modal) modal.classList.add('hidden');
  }

  function renderQueueModal() {
    const nowSlot = $('queue-now-playing-slot');
    const listEl = $('queue-upcoming-list');
    const metaEl = $('queue-modal-meta');
    const upCountEl = $('queue-upcoming-count');
    if (!nowSlot || !listEl || !window.FocusAudio) return;

    const st = FocusAudio.getState();
    const q = state.playbackQueue;
    const playOrder = Array.isArray(q && q.playOrder) ? q.playOrder : [];
    const curIdx = q ? q.currentIndex : -1;

    if (st.primarySource === 'stream' && st.stream && st.stream.active) {
      nowSlot.innerHTML = `
        <div class="queue-row is-current">
          <span class="queue-row-dot" aria-hidden="true"></span>
          <div class="queue-row-text">
            <div class="queue-row-title">${escapeHtml(st.stream.title || 'YouTube Stream')}</div>
            <div class="queue-row-sub">${escapeHtml(st.stream.uploader || 'YouTube Stream')}</div>
          </div>
        </div>
      `;
    } else if (st.musicId) {
      const trk = FocusAudio.getTrack(st.musicId);
      nowSlot.innerHTML = trk ? `
        <div class="queue-row is-current">
          <span class="queue-row-dot" aria-hidden="true"></span>
          <div class="queue-row-text">
            <div class="queue-row-title">${escapeHtml(trk.name)}</div>
            <div class="queue-row-sub">${escapeHtml(trk.local ? (trk.artist || 'Local Audio') : (trk.sub || 'Built-in'))}</div>
          </div>
        </div>
      ` : `<div class="queue-empty">Nothing playing</div>`;
    } else {
      nowSlot.innerHTML = `<div class="queue-empty">Nothing playing</div>`;
    }

    const upcoming = [];
    for (let i = Math.max(0, curIdx + 1); i < playOrder.length; i++) {
      const item = playOrder[i];
      const trk = item ? FocusAudio.getTrack(item.id) : null;
      if (!trk) continue;
      upcoming.push({ qIdx: i, item, trk });
    }

    if (upCountEl) upCountEl.textContent = upcoming.length > 0 ? `(${upcoming.length})` : '(0)';
    if (metaEl) {
      const shufTag = q && q.shuffle ? ' · Shuffle' : '';
      metaEl.textContent = `${upcoming.length} upcoming${shufTag}`;
    }

    if (upcoming.length === 0) {
      listEl.innerHTML = `<div class="queue-empty">Queue is empty.<br/>Tap <strong>⋯ → Play Next</strong> on any track to queue it here.</div>`;
      return;
    }

    listEl.innerHTML = upcoming.map(({ qIdx, trk }, pos) => `
      <div class="queue-row" data-reorder-id="${qIdx}" data-queue-idx="${qIdx}">
        <button type="button" class="reorder-handle" data-drag-handle="${qIdx}" aria-label="Drag to reorder ${escapeHtml(trk.name)}">⋮⋮</button>
        <button type="button" class="queue-row-main" data-queue-jump="${qIdx}">
          <span class="queue-row-dot" aria-hidden="true"></span>
          <div class="queue-row-text">
            <div class="queue-row-title">${escapeHtml(trk.name)}</div>
            <div class="queue-row-sub">${escapeHtml(trk.local ? (trk.artist || 'Local') : (fmtMinSec(trk.durationSec) || 'Built-in'))}</div>
          </div>
        </button>
        <div class="reorder-step-group">
          <button type="button" class="obs-icon-btn" data-queue-remove="${qIdx}" aria-label="Remove ${escapeHtml(trk.name)} from queue">×</button>
        </div>
      </div>
    `).join('');
  }

  // ---------- LOCAL TRACK QUICK RENAME ----------
  function openTrackRenameModal(trackId) {
    const trk = window.FocusAudio ? FocusAudio.getTrack(trackId) : null;
    if (!trk || !trk.local) return;
    state.renameTrackId = trackId;
    $('tr-input-title').value = trk.name || '';
    $('tr-input-artist').value = trk.artist || 'Local Audio';
    $('modal-track-rename').classList.remove('hidden');
    setTimeout(() => {
      $('tr-input-title').focus();
      $('tr-input-title').select();
    }, 20);
  }

  async function commitTrackRename() {
    const tid = state.renameTrackId;
    const title = ($('tr-input-title').value || '').trim();
    const artist = ($('tr-input-artist').value || '').trim() || 'Local Audio';
    if (!tid || !title || !FocusDB.getLocalTrack || !FocusDB.putLocalTrack) return;
    const rec = await FocusDB.getLocalTrack(tid);
    if (rec) {
      rec.title = title.slice(0, 100);
      rec.artist = artist.slice(0, 80);
      await FocusDB.putLocalTrack(rec);
    }
    await refreshLocalTracksMeta();
    if (window.FocusAudio && FocusAudio.refreshTrackMetadata) {
      await FocusAudio.refreshTrackMetadata(tid);
    }
    $('modal-track-rename').classList.add('hidden');
    state.renameTrackId = null;
    renderMusicView();
    showToast('Track updated');
  }

  // ---------- LOCAL BATCH MULTI-SELECT ----------
  function updateLocalBatchBar() {
    const bar = $('local-batch-bar');
    const selBtn = $('local-audio-select-btn');
    const countEl = $('local-batch-count');
    const addBtn = $('local-batch-add-pl');
    const delBtn = $('local-batch-delete');
    const count = state.selectedLocalIds ? state.selectedLocalIds.size : 0;
    const active = Boolean(state.localSelectMode && state.audioGenre === 'local' && !state.musicQuery);
    if (bar) bar.classList.toggle('hidden', !active);
    if (selBtn) {
      selBtn.classList.toggle('active', Boolean(state.localSelectMode));
      selBtn.setAttribute('aria-pressed', String(Boolean(state.localSelectMode)));
      selBtn.textContent = state.localSelectMode ? 'Done' : 'Select';
    }
    if (countEl) countEl.textContent = `${count} selected`;
    if (addBtn) addBtn.disabled = count === 0;
    if (delBtn) delBtn.disabled = count === 0;
  }

  function exitLocalSelectMode(rerender = true) {
    state.localSelectMode = false;
    state.selectedLocalIds.clear();
    updateLocalBatchBar();
    if (rerender) renderMusicView();
  }

  function toggleLocalSelectMode() {
    if (state.localSelectMode) {
      exitLocalSelectMode(true);
    } else {
      closeRowMenu();
      state.reorderScopes['local'] = false;
      if (state.activeLocalPlaylistId !== 'all') {
        state.reorderScopes[`local-playlist:${state.activeLocalPlaylistId}`] = false;
      }
      state.localSelectMode = true;
      state.selectedLocalIds.clear();
      renderMusicView();
    }
  }

  async function deleteSelectedLocalTracks() {
    const ids = Array.from(state.selectedLocalIds);
    if (ids.length === 0) return;
    const st = window.FocusAudio ? FocusAudio.getState() : {};
    for (const lid of ids) {
      const meta = (state.localTracksMeta || []).find((x) => x.id === lid)
        || (window.FocusAudio && FocusAudio.getTrack(lid))
        || null;
      if (st.musicId === lid && window.FocusAudio) FocusAudio.stopLayer('music');
      if (meta && (meta.filePath || meta.artworkPath) && window.FocusAudio && FocusAudio.deleteNativeLocalFile) {
        await FocusAudio.deleteNativeLocalFile(meta.filePath, meta.artworkPath);
      }
      if (FocusDB.delLocalTrack) await FocusDB.delLocalTrack(lid);
    }
    const idSet = new Set(ids);
    state.settings.favoriteSounds = (state.settings.favoriteSounds || []).filter((x) => !idSet.has(x));
    (state.settings.localPlaylists || []).forEach((pl) => {
      pl.trackIds = (pl.trackIds || []).filter((x) => !idSet.has(x));
    });
    await FocusDB.saveSettings(state.settings);
    await refreshLocalTracksMeta();
    exitLocalSelectMode(false);
    showToast(`Deleted ${ids.length} track${ids.length === 1 ? '' : 's'}`);
    renderMusicView();
  }

  // ---------- MULTI-SCOPE PLAYBACK QUEUE & SHUFFLE / LOOP ENGINE ----------
  function getTracksForScope(scope, playlistId = null) {
    const allBuiltin = (window.FocusAudio && FocusAudio.getBuiltinTracks)
      ? FocusAudio.getBuiltinTracks()
      : [];
    const allLocal = (window.FocusAudio && FocusAudio.localTracks)
      ? FocusAudio.localTracks
      : [];

    if (scope === 'all') {
      return [...sortTracksForScope(allBuiltin, 'builtin', false), ...sortTracksForScope(allLocal, 'local', true)];
    }
    if (scope === 'builtin') {
      return sortTracksForScope(allBuiltin, 'builtin', false);
    }
    if (scope === 'local') {
      return sortTracksForScope(allLocal, 'local', true);
    }
    if (scope === 'local-playlist' && playlistId) {
      const pl = (state.settings.localPlaylists || []).find((x) => x.id === playlistId);
      if (!pl) return [];
      const idMap = new Map(allLocal.map((t) => [t.id, t]));
      const ordered = (pl.trackIds || []).map((id) => idMap.get(id)).filter(Boolean);
      return sortTracksForScope(ordered, `local-playlist:${playlistId}`, true);
    }
    return [...allBuiltin, ...allLocal];
  }

  function tracksToQueueItems(tracks) {
    return (tracks || []).map((t) => ({
      source: t.local ? 'local' : 'builtin',
      id: t.id
    }));
  }

  function syncAudioLoopModeFromQueue() {
    if (!window.FocusAudio || !FocusAudio.setLoopMode) return;
    FocusAudio.setLoopMode(state.playbackQueue.loopMode || 'off');
  }

  async function saveQueuePrefs() {
    state.settings.musicShuffle = Boolean(state.playbackQueue.shuffle);
    state.settings.musicLoopMode = state.playbackQueue.loopMode || 'off';
    await FocusDB.saveSettings(state.settings);
  }

  function getActiveLocalPlaylistTracks() {
    const allLocal = (window.FocusAudio && FocusAudio.localTracks) ? FocusAudio.localTracks : [];
    if (state.activeLocalPlaylistId === 'all') {
      return sortTracksForScope(allLocal, 'local', true);
    }
    const pl = (state.settings.localPlaylists || []).find((x) => x.id === state.activeLocalPlaylistId);
    if (!pl) return sortTracksForScope(allLocal, 'local', true);
    const idMap = new Map(allLocal.map((t) => [t.id, t]));
    const ordered = (pl.trackIds || []).map((id) => idMap.get(id)).filter(Boolean);
    return sortTracksForScope(ordered, `local-playlist:${pl.id}`, true);
  }

  function syncLocalLoopMode() {
    syncAudioLoopModeFromQueue();
  }

  async function startScopedQueue(scope, opts = {}) {
    if (!window.FocusAudio || !window.FocusQueue) return false;
    if ((scope === 'all' || scope === 'builtin') && FocusAudio.ensureCatalogLoaded && !FocusAudio.isCatalogLoaded()) {
      await FocusAudio.ensureCatalogLoaded();
    }
    const playlistId = opts.playlistId || null;
    const tracks = getTracksForScope(scope, playlistId);
    if (tracks.length === 0) {
      if (scope === 'local' || scope === 'local-playlist') {
        showToast(scope === 'local-playlist' ? 'This playlist is empty' : 'No local tracks imported yet');
      } else {
        showToast('No tracks available to shuffle');
      }
      return false;
    }

    const useShuffle = typeof opts.shuffle === 'boolean' ? opts.shuffle : state.playbackQueue.shuffle;
    const nextLoopMode = opts.loopMode ? FocusQueue.normalizeLoopMode(opts.loopMode) : state.playbackQueue.loopMode;

    state.playbackQueue = FocusQueue.buildQueue({
      scope,
      playlistId,
      items: tracksToQueueItems(tracks),
      shuffle: useShuffle,
      loopMode: nextLoopMode,
      startTrackId: opts.startTrackId || null
    });

    if (FocusAudio.setLoopMode) FocusAudio.setLoopMode(state.playbackQueue.loopMode);
    if (opts.persist !== false) await saveQueuePrefs();

    const first = FocusQueue.getCurrentItem(state.playbackQueue);
    if (first) {
      await FocusAudio.toggleTrack(first.id);
    }
    renderMusicView();
    return true;
  }

  async function toggleNowPlayingShuffle() {
    if (!window.FocusQueue || !window.FocusAudio) return;
    const st = FocusAudio.getState();
    if (st.primarySource === 'stream') return;

    const nextShuffle = !state.playbackQueue.shuffle;
    if (state.playbackQueue.playOrder.length === 0) {
      if (FocusAudio.ensureCatalogLoaded && !FocusAudio.isCatalogLoaded()) {
        await FocusAudio.ensureCatalogLoaded();
      }
      const fallbackScope = st.primarySource === 'local'
        ? (state.activeLocalPlaylistId !== 'all' ? 'local-playlist' : 'local')
        : (st.primarySource === 'builtin' ? 'builtin' : 'all');
      const playlistId = fallbackScope === 'local-playlist' ? state.activeLocalPlaylistId : null;
      const tracks = getTracksForScope(fallbackScope, playlistId);
      state.playbackQueue = FocusQueue.buildQueue({
        scope: fallbackScope,
        playlistId,
        items: tracksToQueueItems(tracks),
        shuffle: nextShuffle,
        loopMode: state.playbackQueue.loopMode,
        startTrackId: st.musicId || null
      });
    } else {
      if (st.musicId) FocusQueue.syncCurrentTrack(state.playbackQueue, st.musicId);
      FocusQueue.toggleShuffle(state.playbackQueue, nextShuffle);
    }
    await saveQueuePrefs();
    renderMusicView();
  }

  async function cycleNowPlayingLoopMode() {
    if (!window.FocusQueue || !window.FocusAudio) return;
    const st = FocusAudio.getState();
    if (st.primarySource === 'stream') return;

    const nextMode = FocusQueue.cycleLoopMode(state.playbackQueue.loopMode);
    FocusQueue.setLoopMode(state.playbackQueue, nextMode);
    FocusAudio.setLoopMode(nextMode);
    await saveQueuePrefs();
    renderMusicView();
  }

  async function toggleLocalPlaylistLoop(playlistId) {
    if (!playlistId || !window.FocusQueue || !window.FocusAudio) return;
    const q = state.playbackQueue;
    const isSamePlLooping = q.scope === 'local-playlist' && q.playlistId === playlistId && q.loopMode === 'all';
    const nextMode = isSamePlLooping ? 'off' : 'all';

    if (q.scope === 'local-playlist' && q.playlistId === playlistId) {
      FocusQueue.setLoopMode(q, nextMode);
    } else {
      const tracks = getTracksForScope('local-playlist', playlistId);
      const st = FocusAudio.getState();
      const hasCurrent = Boolean(st.musicId && tracks.some((t) => t.id === st.musicId));
      state.playbackQueue = FocusQueue.buildQueue({
        scope: 'local-playlist',
        playlistId,
        items: tracksToQueueItems(tracks),
        shuffle: q.shuffle,
        loopMode: nextMode,
        startTrackId: hasCurrent ? st.musicId : null
      });
    }
    FocusAudio.setLoopMode(nextMode);
    await saveQueuePrefs();
    renderMusicView();
  }

  function handleMusicTrackEnded(endedTrackId) {
    if (!window.FocusAudio || !window.FocusQueue) return;
    const q = state.playbackQueue;
    if (q.loopMode === 'one') return;

    if (q.playOrder.length > 0) {
      if (endedTrackId) FocusQueue.syncCurrentTrack(q, endedTrackId);
      const res = FocusQueue.advanceNext(q, { isAutoEnd: true });
      if (res.stop) {
        FocusAudio.stopLayer('music');
        return;
      }
      if (res.item) {
        syncAudioLoopModeFromQueue();
        FocusAudio.play(res.item.id);
      }
      return;
    }

    // Fallback: if no queue was initialized yet, use active Local playlist list
    const list = getActiveLocalPlaylistTracks();
    if (list.length < 2) return;
    const idx = list.findIndex((t) => t.id === endedTrackId);
    if (q.loopMode === 'off' && idx >= list.length - 1) {
      FocusAudio.stopLayer('music');
      return;
    }
    const next = list[(idx + 1) % list.length];
    if (next) {
      FocusAudio.play(next.id);
    }
  }

  function getActiveStreamPlaylist() {
    return (state.settings.streamPlaylists || []).find((p) => p.id === state.activeStreamPlaylistId) || null;
  }

  function handleStreamEnded(videoId) {
    const pl = getActiveStreamPlaylist();
    if (!pl || !Array.isArray(pl.items) || pl.items.length < 2) return;
    const idx = pl.items.findIndex((it) => it.videoId === videoId);
    if (idx < 0) return;
    const next = pl.items[(idx + 1) % pl.items.length];
    if (next) startStreamFromItem(next);
  }

  async function startStreamFromItem(item, opts = {}) {
    if (!window.FocusAudio || !item) return;
    state.streamError = '';
    const url = String(item.url || (item.videoId ? `https://www.youtube.com/watch?v=${item.videoId}` : ''));
    const isAudius = item.source === 'audius' || /audius\.co/i.test(url);
    const isSc = item.source === 'soundcloud' || /soundcloud\.com/i.test(url);
    const isDirect = Boolean(
      item.isDirectStream
      || isAudius
      || (!item.videoId && !item.playlistId && !item.channelId && !isSc && url && FocusAudio.isDirectAudioUrl && FocusAudio.isDirectAudioUrl(url))
    );
    const src = item.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
    const artist = item.artist || item.uploader || (isAudius ? 'Audius' : (isSc ? 'SoundCloud' : ''));
    const art = item.artwork || item.thumbnailUrl || '';
    const dur = Math.max(0, Number(item.duration || item.durationSec) || 0);
    const isLiveFlag = typeof item.isLive === 'boolean'
      ? item.isLive
      : (isDirect ? (!isAudius && !/\.(mp3|aac|m4a|ogg|oga|opus|flac|wav)(\?|#|$)/i.test(url)) : false);
    const info = {
      label: item.title || item.name || item.label || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Audio Stream' : 'YouTube Stream'))),
      title: item.title || item.name || item.label || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Audio Stream' : 'YouTube Stream'))),
      artist,
      uploader: artist,
      artwork: art,
      thumbnailUrl: art,
      duration: dur,
      durationSec: dur,
      source: src,
      videoId: (isDirect || isSc || isAudius) ? null : (item.videoId || null),
      playlistId: (isDirect || isSc || isAudius) ? null : (item.playlistId || null),
      channelId: (isDirect || isSc || isAudius) ? null : (item.channelId || null),
      url,
      isLive: isLiveFlag,
      isDirectStream: isDirect
    };
    state.activeStream = info;
    if (info.url && !opts.skipRemember) {
      const inp = $('audio-stream-url');
      if (inp) inp.value = info.url;
      state.settings.lastStreamUrl = info.url;
      rememberSavedStream(info);
      await FocusDB.saveSettings(state.settings);
    }
    if (!isDirect && !isSc && !isAudius && info.videoId && FocusDB.getStreamChapters && !state.streamChaptersMap[info.videoId]) {
      const rec = await FocusDB.getStreamChapters(info.videoId).catch(() => null);
      if (rec && Array.isArray(rec.chapters)) state.streamChaptersMap[info.videoId] = rec.chapters;
    }
    await FocusAudio.loadStream(info);
    updateSoundLabel();
    renderMusicView();
    syncYtHostPosition();
  }

  function isAudioModalOpen() {
    const modal = $('modal-audio');
    return Boolean(modal && !modal.classList.contains('hidden'));
  }

  function openAudioModal() {
    const modal = $('modal-audio');
    const body = $('audio-modal-body');
    const root = $('music-layout-root');
    if (!modal || !body || !root) return;
    if (root.parentElement !== body) body.appendChild(root);
    ensureMusicCatalog();
    refreshLocalTracksMeta().then(() => {
      if (isAudioModalOpen()) renderMusicView();
    });
    if (window.FocusAudio && FocusAudio.refreshCacheStatus && FocusAudio.isCatalogLoaded()) {
      FocusAudio.refreshCacheStatus();
    }
    renderMusicView();
    modal.classList.remove('hidden');
    requestAnimationFrame(syncYtHostPosition);
  }

  function closeAudioModal() {
    const modal = $('modal-audio');
    const viewMusic = $('view-music');
    const root = $('music-layout-root');
    if (modal) modal.classList.add('hidden');
    if (root && viewMusic && root.parentElement !== viewMusic) {
      viewMusic.appendChild(root);
    }
    requestAnimationFrame(syncYtHostPosition);
  }

  async function skipMusicTrack(delta) {
    if (!window.FocusAudio) return;
    const st = FocusAudio.getState();

    // Unified chapter-aware PREV / NEXT for streams (used by Now Playing header AND lockscreen/MediaSession)
    if (st.primarySource === 'stream') {
      const vid = st.stream && st.stream.videoId;
      const chapters = getEffectiveStreamChapters(vid);
      const curSec = Number(st.stream && st.stream.currentTime) || 0;
      const pl = getActiveStreamPlaylist();
      const hasPl = Boolean(pl && Array.isArray(pl.items) && pl.items.length > 0);
      const plIdx = hasPl ? pl.items.findIndex((it) => it.videoId === vid) : -1;

      if (chapters.length > 0) {
        const idx = getActiveChapterIndex(chapters, curSec);
        if (delta > 0) {
          if (idx < chapters.length - 1) {
            FocusAudio.seekStream(chapters[idx + 1].timeSec, st.isPlaying);
            return;
          }
          if (hasPl && plIdx >= 0 && plIdx < pl.items.length - 1) {
            await startStreamFromItem(pl.items[plIdx + 1]);
          }
          return;
        }
        // delta < 0 (PREV)
        if (curSec - chapters[idx].timeSec > 4) {
          FocusAudio.seekStream(chapters[idx].timeSec, st.isPlaying);
          return;
        }
        if (idx > 0) {
          FocusAudio.seekStream(chapters[idx - 1].timeSec, st.isPlaying);
          return;
        }
        if (hasPl && plIdx > 0) {
          await startStreamFromItem(pl.items[plIdx - 1]);
          return;
        }
        FocusAudio.seekStream(0, st.isPlaying);
        return;
      }

      // No chapters -> step through active Stream Playlist (if any)
      if (hasPl) {
        const nextIdx = (plIdx >= 0 ? plIdx : 0) + delta;
        const wrapped = (nextIdx + pl.items.length) % pl.items.length;
        const next = pl.items[wrapped];
        if (next) await startStreamFromItem(next);
      }
      return;
    }

    if (FocusAudio.ensureCatalogLoaded && !FocusAudio.isCatalogLoaded()) {
      await FocusAudio.ensureCatalogLoaded();
    }

    if (window.FocusQueue) {
      const q = state.playbackQueue;
      const hasCurrentInQueue = Boolean(st.musicId && q.playOrder.some((it) => it.id === st.musicId));
      if (q.playOrder.length === 0 || (st.musicId && !hasCurrentInQueue)) {
        const fallbackScope = st.primarySource === 'local'
          ? (state.activeLocalPlaylistId !== 'all' ? 'local-playlist' : 'local')
          : (st.primarySource === 'builtin' ? 'builtin' : 'all');
        const plId = fallbackScope === 'local-playlist' ? state.activeLocalPlaylistId : null;
        const tracks = getTracksForScope(fallbackScope, plId);
        state.playbackQueue = FocusQueue.buildQueue({
          scope: fallbackScope,
          playlistId: plId,
          items: tracksToQueueItems(tracks),
          shuffle: q.shuffle,
          loopMode: q.loopMode,
          startTrackId: st.musicId || null
        });
      } else if (st.musicId) {
        FocusQueue.syncCurrentTrack(q, st.musicId);
      }

      const activeQ = state.playbackQueue;
      if (activeQ.playOrder.length === 0) return;

      if (delta > 0) {
        const res = FocusQueue.advanceNext(activeQ, { isAutoEnd: false });
        if (res.item) {
          syncAudioLoopModeFromQueue();
          FocusAudio.play(res.item.id);
        }
        return;
      }

      const prog = FocusAudio.getProgress ? FocusAudio.getProgress() : { currentTime: 0 };
      const elapsedSec = Number(prog && prog.currentTime) || 0;
      const res = FocusQueue.stepPrev(activeQ, { elapsedSec });
      if (res.restart) {
        if (FocusAudio.seekPct) FocusAudio.seekPct(0);
        return;
      }
      if (res.item) {
        syncAudioLoopModeFromQueue();
        FocusAudio.play(res.item.id);
      }
      return;
    }

    const allMusic = FocusAudio.getAllTracks().filter((t) => t.layer === 'music');
    if (allMusic.length === 0) return;
    const idx = allMusic.findIndex((t) => t.id === st.musicId);
    const next = allMusic[(idx + delta + allMusic.length) % allMusic.length];
    if (next) FocusAudio.play(next.id);
  }

  function fmtMinSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  // ---------- V22 OBSIDIAN MUSIC HELPERS: VIBES, PLATES, GLOW & SLIDER FILL ----------
  const BUILTIN_VIBES = [
    { id: 'late-night',  label: 'Late Night' },
    { id: 'warm',        label: 'Warm' },
    { id: 'quiet-focus', label: 'Quiet Focus' }
  ];

  const BUILTIN_TRACK_META = {
    rainy_rhodes:            { vibe: 'warm',        motif: 'rain',     accent: '#B49A78' },
    coffeehouse_jazz:        { vibe: 'warm',        motif: 'vinyl',    accent: '#C49A6C' },
    nocturne_cm:             { vibe: 'late-night',  motif: 'crescent', accent: '#8FA2C2' },
    nylon_study:             { vibe: 'warm',        motif: 'strings',  accent: '#B9987A' },
    nordic_harp:             { vibe: 'quiet-focus', motif: 'horizon',  accent: '#8AB0BC' },
    submerged_horizon:       { vibe: 'quiet-focus', motif: 'ripple',   accent: '#6F8FAF' },
    tibetan_resonance:       { vibe: 'quiet-focus', motif: 'bowl',     accent: '#A89B84' },
    midnight_window_rain:    { vibe: 'late-night',  motif: 'window',   accent: '#7D95B2' },
    midnight_blue_margin:    { vibe: 'warm',        motif: 'grid',     accent: '#7B93B8' },
    midnight_quiet_balcony:  { vibe: 'late-night',  motif: 'lantern',  accent: '#B6A080' },
    midnight_fog_glass:      { vibe: 'late-night',  motif: 'rain',     accent: '#8A96A3' },
    midnight_neon_puddle:    { vibe: 'late-night',  motif: 'ripple',   accent: '#9A8AB8' },
    midnight_graph_paper:    { vibe: 'quiet-focus', motif: 'grid',     accent: '#89A19B' },
    midnight_coffee_ring:    { vibe: 'warm',        motif: 'lamp',     accent: '#C29D72' },
    midnight_rooftop_breeze: { vibe: 'late-night',  motif: 'horizon',  accent: '#8CA3BC' }
  };

  function getBuiltinMeta(track) {
    if (!track) return { vibe: 'quiet-focus', label: 'Quiet Focus', motif: 'vinyl', accent: '#94A3B8' };
    const mapped = BUILTIN_TRACK_META[track.id];
    if (mapped) {
      const vibeObj = BUILTIN_VIBES.find((v) => v.id === mapped.vibe);
      return { ...mapped, label: vibeObj ? vibeObj.label : 'Quiet Focus' };
    }
    let vibe = 'quiet-focus';
    if (track.genre === 'midnight') vibe = 'late-night';
    else if (track.genre === 'chillhop' || track.genre === 'world') vibe = 'warm';
    const vibeObj = BUILTIN_VIBES.find((v) => v.id === vibe);
    return { vibe, label: vibeObj ? vibeObj.label : 'Quiet Focus', motif: 'vinyl', accent: '#94A3B8' };
  }

  function renderEqBars(isPlaying) {
    return `<span class="eq-bars ${isPlaying ? 'active' : ''}" aria-hidden="true"><i></i><i></i><i></i></span>`;
  }

  function renderMotifSvg(motif, accent) {
    const stroke = accent || '#B4B4BE';
    const faint = 'rgba(255,255,255,0.28)';
    switch (motif) {
      case 'lamp':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="48" r="34" stroke="${stroke}" stroke-opacity="0.34" stroke-width="1.0"/>
          <path d="M44 46 C44 35 76 35 76 46 L70 50 L50 50 Z" stroke="rgba(255,255,255,0.72)" stroke-width="1.2"/>
          <line x1="60" y1="22" x2="60" y2="35" stroke="rgba(255,255,255,0.46)" stroke-width="1.0"/>
          <line x1="50" y1="50" x2="34" y2="86" stroke="${stroke}" stroke-opacity="0.52" stroke-width="1.0"/>
          <line x1="70" y1="50" x2="86" y2="86" stroke="${stroke}" stroke-opacity="0.52" stroke-width="1.0"/>
          <line x1="22" y1="86" x2="98" y2="86" stroke="${faint}" stroke-width="1.0"/>
        </svg>`;
      case 'lantern':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="58" r="28" stroke="${stroke}" stroke-opacity="0.38" stroke-width="1.0"/>
          <circle cx="60" cy="58" r="18" stroke="${stroke}" stroke-opacity="0.58" stroke-width="1.0"/>
          <rect x="52" y="47" width="16" height="22" rx="4" stroke="rgba(255,255,255,0.72)" stroke-width="1.2"/>
          <line x1="60" y1="24" x2="60" y2="47" stroke="${faint}" stroke-width="1.0"/>
          <circle cx="60" cy="58" r="3.4" fill="${stroke}" fill-opacity="0.82"/>
        </svg>`;
      case 'rain':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <line x1="30" y1="28" x2="22" y2="52" stroke="${stroke}" stroke-opacity="0.68" stroke-width="1.2"/>
          <line x1="48" y1="22" x2="38" y2="58" stroke="rgba(255,255,255,0.46)" stroke-width="1.0"/>
          <line x1="68" y1="30" x2="58" y2="68" stroke="${stroke}" stroke-opacity="0.76" stroke-width="1.2"/>
          <line x1="88" y1="24" x2="78" y2="54" stroke="rgba(255,255,255,0.42)" stroke-width="1.0"/>
          <line x1="42" y1="68" x2="34" y2="90" stroke="rgba(255,255,255,0.38)" stroke-width="1.0"/>
          <line x1="76" y1="64" x2="68" y2="92" stroke="${stroke}" stroke-opacity="0.56" stroke-width="1.1"/>
          <line x1="20" y1="92" x2="100" y2="92" stroke="${faint}" stroke-width="1.0"/>
        </svg>`;
      case 'window':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <rect x="30" y="26" width="60" height="66" rx="2" stroke="rgba(255,255,255,0.52)" stroke-width="1.2"/>
          <line x1="60" y1="26" x2="60" y2="92" stroke="${faint}" stroke-width="1.0"/>
          <line x1="30" y1="59" x2="90" y2="59" stroke="${faint}" stroke-width="1.0"/>
          <line x1="42" y1="34" x2="36" y2="52" stroke="${stroke}" stroke-opacity="0.72" stroke-width="1.2"/>
          <line x1="78" y1="38" x2="71" y2="55" stroke="${stroke}" stroke-opacity="0.58" stroke-width="1.1"/>
          <line x1="52" y1="66" x2="45" y2="85" stroke="${stroke}" stroke-opacity="0.62" stroke-width="1.1"/>
        </svg>`;
      case 'crescent':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <path d="M68 32 A22 22 0 1 0 82 68 A17 17 0 1 1 68 32 Z" stroke="${stroke}" stroke-opacity="0.82" stroke-width="1.2"/>
          <line x1="18" y1="84" x2="102" y2="84" stroke="${faint}" stroke-width="1.0"/>
          <line x1="30" y1="90" x2="90" y2="90" stroke="${stroke}" stroke-opacity="0.34" stroke-width="0.9"/>
        </svg>`;
      case 'horizon':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <path d="M36 66 A24 24 0 0 1 84 66" stroke="${stroke}" stroke-opacity="0.74" stroke-width="1.2"/>
          <line x1="18" y1="66" x2="102" y2="66" stroke="rgba(255,255,255,0.5)" stroke-width="1.0"/>
          <line x1="28" y1="74" x2="92" y2="74" stroke="${stroke}" stroke-opacity="0.42" stroke-width="1.0"/>
          <line x1="40" y1="82" x2="80" y2="82" stroke="${faint}" stroke-width="0.9"/>
        </svg>`;
      case 'strings':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="60" r="24" stroke="${stroke}" stroke-opacity="0.52" stroke-width="1.1"/>
          <line x1="51" y1="22" x2="51" y2="98" stroke="rgba(255,255,255,0.44)" stroke-width="1.0"/>
          <line x1="57" y1="22" x2="57" y2="98" stroke="${stroke}" stroke-opacity="0.68" stroke-width="1.0"/>
          <line x1="63" y1="22" x2="63" y2="98" stroke="rgba(255,255,255,0.44)" stroke-width="1.0"/>
          <line x1="69" y1="22" x2="69" y2="98" stroke="${faint}" stroke-width="1.0"/>
        </svg>`;
      case 'ripple':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <ellipse cx="60" cy="60" rx="38" ry="14" stroke="${faint}" stroke-width="1.0"/>
          <ellipse cx="60" cy="60" rx="26" ry="9.5" stroke="${stroke}" stroke-opacity="0.64" stroke-width="1.1"/>
          <ellipse cx="60" cy="60" rx="13" ry="4.8" stroke="rgba(255,255,255,0.72)" stroke-width="1.2"/>
        </svg>`;
      case 'bowl':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <path d="M32 58 C32 78 44 86 60 86 C76 86 88 78 88 58" stroke="rgba(255,255,255,0.66)" stroke-width="1.2"/>
          <ellipse cx="60" cy="58" rx="28" ry="7" stroke="${stroke}" stroke-opacity="0.72" stroke-width="1.1"/>
          <circle cx="60" cy="40" r="10" stroke="${stroke}" stroke-opacity="0.38" stroke-width="0.9"/>
        </svg>`;
      case 'grid':
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <rect x="30" y="30" width="60" height="60" stroke="${faint}" stroke-width="1.0"/>
          <line x1="50" y1="30" x2="50" y2="90" stroke="${faint}" stroke-width="0.8"/>
          <line x1="70" y1="30" x2="70" y2="90" stroke="${faint}" stroke-width="0.8"/>
          <line x1="30" y1="50" x2="90" y2="50" stroke="${faint}" stroke-width="0.8"/>
          <line x1="30" y1="70" x2="90" y2="70" stroke="${faint}" stroke-width="0.8"/>
          <circle cx="70" cy="50" r="4.5" stroke="${stroke}" stroke-opacity="0.85" stroke-width="1.3"/>
        </svg>`;
      case 'vinyl':
      default:
        return `<svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="58" r="34" stroke="${faint}" stroke-width="1.0"/>
          <circle cx="60" cy="58" r="24" stroke="${stroke}" stroke-opacity="0.5" stroke-width="1.0"/>
          <circle cx="60" cy="58" r="14" stroke="rgba(255,255,255,0.62)" stroke-width="1.1"/>
          <circle cx="60" cy="58" r="3" fill="${stroke}" fill-opacity="0.85"/>
        </svg>`;
    }
  }

  function renderAtmosphericPlate(track, idx, total, isPlaying, mini = false) {
    const meta = getBuiltinMeta(track);
    if (mini) {
      return renderMotifSvg(meta.motif, meta.accent);
    }
    const idxLabel = `${String(idx + 1).padStart(2, '0')} / ${String(Math.max(1, total)).padStart(2, '0')}`;
    return `
      ${renderMotifSvg(meta.motif, meta.accent)}
      <div class="atm-plate-top">
        <span class="atm-plate-idx tabular">${idxLabel}</span>
        ${renderEqBars(isPlaying)}
      </div>
      <div class="atm-plate-meta">
        <span>${escapeHtml(meta.label)}</span>
        <span>OPUS</span>
      </div>
    `;
  }

  function renderNaturePlateMini(trackId) {
    const stroke = '#8A9AA8';
    const faint = 'rgba(255,255,255,0.22)';
    if (trackId && trackId.includes('ocean')) {
      return `<svg viewBox="0 0 36 36" fill="none"><path d="M5 17 C10 13 14 21 18 17 C22 13 26 21 31 17" stroke="${stroke}" stroke-width="1.2"/><path d="M7 22 C11 19 14 25 18 22 C22 19 25 25 29 22" stroke="${faint}" stroke-width="1"/></svg>`;
    }
    if (trackId && trackId.includes('wind')) {
      return `<svg viewBox="0 0 36 36" fill="none"><path d="M6 15 H22 A3 3 0 1 0 19 12" stroke="${stroke}" stroke-width="1.2" stroke-linecap="round"/><path d="M6 21 H26 A2.5 2.5 0 1 1 23.5 23.5" stroke="${faint}" stroke-width="1.1" stroke-linecap="round"/></svg>`;
    }
    if (trackId && trackId.includes('noise')) {
      return `<svg viewBox="0 0 36 36" fill="none"><line x1="9" y1="13" x2="9" y2="23" stroke="${faint}" stroke-width="1.3"/><line x1="14" y1="9" x2="14" y2="27" stroke="${stroke}" stroke-width="1.3"/><line x1="19" y1="14" x2="19" y2="22" stroke="${faint}" stroke-width="1.3"/><line x1="24" y1="10" x2="24" y2="26" stroke="${stroke}" stroke-width="1.3"/><line x1="28" y1="15" x2="28" y2="21" stroke="${faint}" stroke-width="1.3"/></svg>`;
    }
    return `<svg viewBox="0 0 36 36" fill="none"><line x1="12" y1="11" x2="9" y2="21" stroke="${stroke}" stroke-width="1.2" stroke-linecap="round"/><line x1="20" y1="9" x2="16" y2="25" stroke="${faint}" stroke-width="1.2" stroke-linecap="round"/><line x1="27" y1="13" x2="24" y2="23" stroke="${stroke}" stroke-width="1.2" stroke-linecap="round"/></svg>`;
  }

  function renderMinimalGlyphPlate(kind) {
    const icon = kind === 'stream'
      ? (window.FocusIcons?.UI?.radio || '')
      : (window.FocusIcons?.UI?.musicNote || '');
    return `
      <svg class="atm-plate-svg" viewBox="0 0 120 120" fill="none">
        <circle cx="60" cy="60" r="34" stroke="rgba(255,255,255,0.1)" stroke-width="0.8"/>
        <circle cx="60" cy="60" r="20" stroke="rgba(255,255,255,0.16)" stroke-width="0.8"/>
      </svg>
      <span style="position:absolute;color:rgba(228,228,231,0.52);display:flex;">${icon}</span>
    `;
  }

  const dominantColorCache = new Map();
  let lastGlowKey = '';

  function setAmbientGlowColor(hexOrRgb, opacityVal = 0.068) {
    const glow = $('music-np-glow');
    if (!glow) return;
    glow.style.backgroundColor = hexOrRgb || '#A1A1AA';
    glow.style.opacity = String(opacityVal);
  }

  function extractDominantGlowColor(imgUrl, fallbackHex = '#94A3B8') {
    if (!imgUrl) {
      lastGlowKey = fallbackHex;
      setAmbientGlowColor(fallbackHex, 0.065);
      return;
    }
    if (dominantColorCache.has(imgUrl)) {
      const col = dominantColorCache.get(imgUrl);
      lastGlowKey = imgUrl;
      setAmbientGlowColor(col, 0.072);
      return;
    }
    if (lastGlowKey === imgUrl) return;
    lastGlowKey = imgUrl;
    setAmbientGlowColor(fallbackHex, 0.06);

    try {
      const probe = new Image();
      if (/^https?:\/\//i.test(imgUrl) && !imgUrl.startsWith(window.location.origin)) {
        probe.crossOrigin = 'anonymous';
      }
      probe.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = 16;
          c.height = 16;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(probe, 0, 0, 16, 16);
          const data = g.getImageData(0, 0, 16, 16).data;
          let r = 0, gr = 0, b = 0, count = 0;
          for (let i = 0; i < data.length; i += 4) {
            const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
            if (lum < 22 || lum > 235) continue;
            r += data[i]; gr += data[i + 1]; b += data[i + 2]; count++;
          }
          if (count > 0) {
            const rgb = `rgb(${Math.round(r / count)}, ${Math.round(gr / count)}, ${Math.round(b / count)})`;
            dominantColorCache.set(imgUrl, rgb);
            if (lastGlowKey === imgUrl) setAmbientGlowColor(rgb, 0.075);
          }
        } catch (_) {
          dominantColorCache.set(imgUrl, fallbackHex);
        }
      };
      probe.onerror = () => {
        dominantColorCache.set(imgUrl, fallbackHex);
      };
      probe.src = imgUrl;
    } catch (_) {
      dominantColorCache.set(imgUrl, fallbackHex);
    }
  }

  function syncSliderFill(sliderEl) {
    if (!sliderEl) return;
    const min = Number(sliderEl.min) || 0;
    const max = Number(sliderEl.max) || 100;
    const val = Number(sliderEl.value) || 0;
    const pct = max > min ? Math.min(100, Math.max(0, ((val - min) / (max - min)) * 100)) : 0;
    sliderEl.style.setProperty('--slider-pct', `${pct.toFixed(1)}%`);
  }

  function getStreamThumbUrl(videoId, explicitUrl = '') {
    if (explicitUrl) return explicitUrl;
    if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    }
    return '';
  }

  function isRemovedRadioItem(item) {
    if (!item) return false;
    const removedIds = new Set(window.FocusAudio?.REMOVED_RADIO_IDS || []);
    const removedUrls = new Set(window.FocusAudio?.REMOVED_RADIO_URLS || []);
    if (item.id && removedIds.has(item.id)) return true;
    const u = String(item.url || '').trim();
    if (u && removedUrls.has(u)) return true;
    return false;
  }

  function getUnifiedStreams() {
    const dismissed = new Set(state.settings.dismissedStreamPresets || []);
    const seen = new Set();
    const out = [];

    const addUnique = (entry) => {
      if (!entry || isRemovedRadioItem(entry)) return;
      const key = entry.videoId ? `v:${entry.videoId}` : (entry.url ? `u:${entry.url}` : `id:${entry.id}`);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(entry);
    };

    (FocusAudio.STREAM_PRESETS || [])
      .filter((p) => !dismissed.has(p.id))
      .forEach((p) => addUnique({
        id: p.id,
        kind: 'preset',
        source: 'youtube',
        videoId: p.videoId || null,
        playlistId: p.playlistId || null,
        channelId: p.channelId || null,
        title: p.name,
        artist: p.uploader || 'YouTube',
        sub: p.sub || 'YouTube',
        uploader: p.uploader || 'YouTube',
        artwork: '',
        thumbnailUrl: '',
        durationSec: Number(p.durationSec) || 0,
        url: p.url || (p.videoId ? `https://www.youtube.com/watch?v=${p.videoId}` : ''),
        isLive: Boolean(p.isLive),
        isDirectStream: false
      }));

    (state.settings.savedStreams || []).forEach((s) => {
      if (isRemovedRadioItem(s)) return;
      const urlStr = String(s.url || (s.videoId ? `https://www.youtube.com/watch?v=${s.videoId}` : ''));
      const isAudius = s.source === 'audius' || /audius\.co/i.test(urlStr);
      const isSc = s.source === 'soundcloud' || /soundcloud\.com/i.test(urlStr);
      const isDirect = Boolean(s.isDirectStream || isAudius || (!s.videoId && !s.playlistId && !s.channelId && !isSc && FocusAudio.isDirectAudioUrl && FocusAudio.isDirectAudioUrl(urlStr)));
      const src = s.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
      const artist = s.artist || s.uploader || (isAudius ? 'Audius' : (isSc ? 'SoundCloud' : (isDirect ? 'Direct Audio' : 'YouTube')));
      const dur = Number(s.durationSec || s.duration) || 0;
      const durTxt = dur > 0 ? fmtMinSec(dur) : '';
      const subDefault = isAudius
        ? [artist, durTxt].filter(Boolean).join(' · ')
        : (isSc
          ? [artist, durTxt].filter(Boolean).join(' · ')
          : (isDirect ? [artist, s.isLive ? 'Live' : durTxt || 'Direct audio'].filter(Boolean).join(' · ') : (s.isLive ? 'Live stream · YouTube' : 'Saved stream · YouTube')));
      addUnique({
        id: s.id || `ss_${s.videoId || Date.now()}`,
        kind: 'saved',
        source: src,
        videoId: isDirect || isSc || isAudius ? null : (s.videoId || null),
        playlistId: isDirect || isSc || isAudius ? null : (s.playlistId || null),
        channelId: isDirect || isSc || isAudius ? null : (s.channelId || null),
        title: s.title || s.name || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Direct Audio Stream' : 'YouTube Stream'))),
        artist,
        sub: s.sub || subDefault,
        uploader: artist,
        artwork: s.artwork || s.thumbnailUrl || '',
        thumbnailUrl: s.thumbnailUrl || s.artwork || '',
        durationSec: dur,
        url: urlStr,
        isLive: Boolean(s.isLive && !isAudius && !isSc),
        isDirectStream: isDirect
      });
    });

    (state.settings.streamPlaylists || []).forEach((pl) => {
      (pl.items || []).forEach((it) => {
        if (isRemovedRadioItem(it)) return;
        const urlStr = String(it.url || (it.videoId ? `https://www.youtube.com/watch?v=${it.videoId}` : ''));
        const isAudius = it.source === 'audius' || /audius\.co/i.test(urlStr);
        const isSc = it.source === 'soundcloud' || /soundcloud\.com/i.test(urlStr);
        const isDirect = Boolean(it.isDirectStream || isAudius || (!it.videoId && !it.playlistId && !it.channelId && !isSc && FocusAudio.isDirectAudioUrl && FocusAudio.isDirectAudioUrl(urlStr)));
        const src = it.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
        const artist = it.artist || it.uploader || (isAudius ? 'Audius' : (isSc ? 'SoundCloud' : (isDirect ? 'Direct Audio' : 'YouTube')));
        const dur = Number(it.durationSec || it.duration) || 0;
        addUnique({
          id: it.id,
          kind: 'playlist-item',
          source: src,
          videoId: isDirect || isSc || isAudius ? null : (it.videoId || null),
          playlistId: isDirect || isSc || isAudius ? null : (it.playlistId || null),
          channelId: isDirect || isSc || isAudius ? null : (it.channelId || null),
          title: it.title || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Direct Audio Stream' : 'YouTube Stream'))),
          artist,
          sub: it.sub || [artist, dur > 0 ? fmtMinSec(dur) : ''].filter(Boolean).join(' · '),
          uploader: artist,
          artwork: it.artwork || it.thumbnailUrl || '',
          thumbnailUrl: it.thumbnailUrl || it.artwork || '',
          durationSec: dur,
          url: urlStr,
          isLive: Boolean(it.isLive && !isAudius && !isSc),
          isDirectStream: isDirect
        });
      });
    });

    return out;
  }

  function isStreamSaved(item) {
    if (!item) return false;
    const url = String(item.url || '');
    const vid = item.videoId || null;
    return (state.settings.savedStreams || []).some(
      (s) => (vid && s.videoId === vid) || (url && s.url === url)
    );
  }

  async function toggleSavedStream(item) {
    if (!item || (!item.url && !item.videoId)) return false;
    if (!Array.isArray(state.settings.savedStreams)) state.settings.savedStreams = [];
    const url = String(item.url || '');
    const vid = item.videoId || null;
    const idx = state.settings.savedStreams.findIndex(
      (s) => (vid && s.videoId === vid) || (url && s.url === url)
    );
    if (idx >= 0) {
      state.settings.savedStreams.splice(idx, 1);
      await FocusDB.saveSettings(state.settings);
      return false;
    }
    const isAudius = item.source === 'audius' || /audius\.co/i.test(url);
    const isSc = item.source === 'soundcloud' || /soundcloud\.com/i.test(url);
    const isDirect = Boolean(item.isDirectStream || isAudius);
    const src = item.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
    const artist = item.artist || item.uploader || (isAudius ? 'Audius' : (isSc ? 'SoundCloud' : 'YouTube'));
    const dur = Math.max(0, Number(item.duration || item.durationSec) || 0);
    state.settings.savedStreams.unshift({
      id: item.id || `ss_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source: src,
      videoId: isDirect || isSc || isAudius ? null : vid,
      playlistId: isDirect || isSc || isAudius ? null : (item.playlistId || null),
      channelId: isDirect || isSc || isAudius ? null : (item.channelId || null),
      title: item.title || item.label || 'Untitled Track',
      artist,
      uploader: artist,
      sub: [artist, dur > 0 ? fmtMinSec(dur) : ''].filter(Boolean).join(' · '),
      artwork: item.artwork || item.thumbnailUrl || '',
      thumbnailUrl: item.thumbnailUrl || item.artwork || '',
      durationSec: dur,
      url,
      isLive: Boolean(item.isLive && !isAudius && !isSc),
      isDirectStream: isDirect
    });
    await FocusDB.saveSettings(state.settings);
    return true;
  }

  function rememberSavedStream(info) {
    if (!info || (!info.videoId && !info.url) || isRemovedRadioItem(info)) return;
    const isPreset = (FocusAudio.STREAM_PRESETS || []).some(
      (p) => (info.videoId && p.videoId === info.videoId) || (info.url && p.url === info.url)
    );
    if (isPreset) return;
    if (!Array.isArray(state.settings.savedStreams)) state.settings.savedStreams = [];
    const existing = state.settings.savedStreams.find(
      (s) => (info.videoId && s.videoId === info.videoId) || (info.url && s.url === info.url)
    );
    const urlStr = String(info.url || (info.videoId ? `https://www.youtube.com/watch?v=${info.videoId}` : ''));
    const isAudius = info.source === 'audius' || /audius\.co/i.test(urlStr);
    const isSc = info.source === 'soundcloud' || /soundcloud\.com/i.test(urlStr);
    const isDirect = Boolean(info.isDirectStream || isAudius || (!info.videoId && !info.playlistId && !info.channelId && !isSc && FocusAudio.isDirectAudioUrl && FocusAudio.isDirectAudioUrl(urlStr)));
    const src = info.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
    const artist = info.artist || info.uploader || (isAudius ? 'Audius' : (isSc ? 'SoundCloud' : (isDirect ? 'Direct Audio' : 'YouTube')));
    const dur = Math.max(0, Number(info.duration || info.durationSec) || 0);
    if (existing) {
      if (info.title && (existing.title === 'YouTube Stream' || existing.title === 'Direct Audio Stream' || existing.title === 'Audius Track' || existing.title === 'SoundCloud Track')) {
        existing.title = info.title;
      }
      if (isDirect) existing.isDirectStream = true;
      if (!existing.source) existing.source = src;
      if (!existing.artwork && (info.artwork || info.thumbnailUrl)) {
        existing.artwork = info.artwork || info.thumbnailUrl;
        existing.thumbnailUrl = info.artwork || info.thumbnailUrl;
      }
      return;
    }
    state.settings.savedStreams.push({
      id: `ss_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source: src,
      videoId: isDirect || isSc || isAudius ? null : (info.videoId || null),
      playlistId: isDirect || isSc || isAudius ? null : (info.playlistId || null),
      channelId: isDirect || isSc || isAudius ? null : (info.channelId || null),
      title: info.title || info.label || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Direct Audio Stream' : 'YouTube Stream'))),
      artist,
      sub: [artist, dur > 0 ? fmtMinSec(dur) : ''].filter(Boolean).join(' · '),
      uploader: artist,
      artwork: info.artwork || info.thumbnailUrl || '',
      thumbnailUrl: info.thumbnailUrl || info.artwork || '',
      durationSec: dur,
      url: urlStr,
      isLive: Boolean(info.isLive && !isAudius && !isSc),
      isDirectStream: isDirect
    });
    FocusDB.saveSettings(state.settings).catch(() => {});
  }

  function updateMusicProgress(prog) {
    if (!window.FocusAudio) return;
    const p = prog || FocusAudio.getProgress();
    const slider = $('music-progress-slider');
    const curEl = $('music-time-cur');
    const durEl = $('music-time-dur');
    const liveBadge = $('stream-live-badge');
    if (!curEl || !durEl) return;

    const pct = Math.min(100, Math.max(0, p.pct || 0));
    const isLive = Boolean(p.isLive);
    if (liveBadge) liveBadge.classList.toggle('hidden', !isLive || !FocusAudio.getState().stream.active);

    if (slider) {
      const canSeek = !isLive && Number(p.duration) > 0;
      slider.disabled = !canSeek;
      if (!state.isScrubbingMusic) {
        slider.value = canSeek ? String(Math.round((pct / 100) * 1000)) : '0';
        syncSliderFill(slider);
      }
    }
    if (!state.isScrubbingMusic) {
      curEl.textContent = fmtMinSec(p.currentTime);
    }
    durEl.textContent = isLive ? 'LIVE' : fmtMinSec(p.duration);
  }

  function getActiveChapterIndex(chapters, currentTime) {
    if (!Array.isArray(chapters) || chapters.length === 0) return -1;
    let activeIdx = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (chapters[i].timeSec <= currentTime + 0.5) activeIdx = i;
      else break;
    }
    return activeIdx;
  }

  function updateStreamProgressUi(sp) {
    if (!window.FocusAudio) return;
    const p = sp || FocusAudio.getStreamProgress();
    if (!p.active) return;

    updateMusicProgress({
      currentTime: p.currentTime,
      duration: p.duration,
      pct: p.pct,
      isLive: p.isLive
    });

    // Live-highlight active chapter & update Now Playing subtitle without re-rendering list
    const st = FocusAudio.getState();
    const vid = st.stream && st.stream.videoId;
    const chapters = getEffectiveStreamChapters(vid);
    if (chapters.length > 0) {
      const activeIdx = getActiveChapterIndex(chapters, p.currentTime);
      document.querySelectorAll('#stream-chapters-list .stream-chapter-row').forEach((row, idx) => {
        row.classList.toggle('active', idx === activeIdx);
      });
      const subEl = $('music-np-sub');
      if (subEl && st.stream && st.stream.active && activeIdx >= 0 && chapters[activeIdx]) {
        const chTitle = chapters[activeIdx].title;
        const chan = st.stream.uploader || 'YouTube';
        subEl.textContent = `${chan} · ${chTitle}`;
      }
    }
  }

  function buildAutoMixName(st) {
    const names = [st.musicId, st.amb1Id, st.amb2Id]
      .filter(Boolean)
      .map((id) => FocusAudio.getTrack(id)?.name)
      .filter(Boolean);
    return names.join(' + ') || 'Custom Mix';
  }

  function renderEmbeddedChapters(activeStream) {
    const wrap = $('music-np-chapters-wrap');
    const chSec = $('stream-chapters-section');
    const emptyBar = $('stream-chapters-empty-bar');
    const chResetBtn = $('stream-ch-reset-auto');
    if (!wrap || !chSec || !emptyBar) return;

    if (!activeStream || !activeStream.videoId) {
      wrap.classList.add('hidden');
      chSec.classList.add('hidden');
      emptyBar.classList.add('hidden');
      return;
    }

    const vid = activeStream.videoId;
    const chapters = getEffectiveStreamChapters(vid);
    const hasAuto = Boolean(Array.isArray(state.autoStreamChaptersMap[vid]) && state.autoStreamChaptersMap[vid].length > 0);
    const hasCustom = hasCustomStreamChapters(vid);

    wrap.classList.remove('hidden');
    if (chResetBtn) chResetBtn.classList.toggle('hidden', !(hasCustom && hasAuto));

    if (chapters.length === 0) {
      chSec.classList.add('hidden');
      emptyBar.classList.remove('hidden');
    } else {
      emptyBar.classList.add('hidden');
      chSec.classList.remove('hidden');
      $('stream-chapters-count').textContent = `(${chapters.length})`;
      const activeIdx = getActiveChapterIndex(chapters, activeStream.currentTime || 0);
      $('stream-chapters-list').innerHTML = chapters.map((ch, idx) => `
        <button type="button" class="stream-chapter-row ${idx === activeIdx ? 'active' : ''}" data-seek-chapter="${ch.timeSec}">
          <span class="chapter-active-dot" aria-hidden="true"></span>
          <span class="stream-chapter-time tabular">${fmtMinSec(ch.timeSec)}</span>
          <span class="stream-chapter-title">${escapeHtml(ch.title)}</span>
        </button>
      `).join('');
    }
  }

  function isBotCheckError(errText, streamState) {
    if (streamState && streamState.errorCode === 'BOT_CHECK') return true;
    return /\bbot\b|sign[- ]?in|confirm you'?re not a bot|verify you are not a bot/i.test(String(errText || ''));
  }

  const AUDIUS_CHIPS = ['Lofi Study', 'Piano', 'Dark Ambient', 'Synthwave', 'Instrumental', 'Rain Chill'];
  const SOUNDCLOUD_CHIPS = ['Lofi Study', 'Anime OST', 'Interstellar Piano', 'Dark Academia', 'Study Mix 1h', 'Slowed Ambient'];

  function renderStreamModeTabs() {
    const modeTabsEl = $('stream-mode-tabs');
    if (!modeTabsEl) return;
    const savedCount = getUnifiedStreams().length;
    const mode = state.streamMode || 'audius';
    const tabs = [
      { id: 'audius', label: 'Audius' },
      { id: 'soundcloud', label: 'SoundCloud' },
      { id: 'saved', label: `Saved (${savedCount})` },
      { id: 'url', label: 'URL' }
    ];
    modeTabsEl.innerHTML = tabs.map((t) =>
      `<button type="button" class="playlist-tab-btn ${mode === t.id ? 'active' : ''}" data-stream-mode="${t.id}" role="tab" aria-selected="${mode === t.id}">${escapeHtml(t.label)}</button>`
    ).join('');
    // Also keep top-level Stream tab count synced
    const topStreamBtn = document.querySelector('.audio-genre-tab[data-agenre="stream"]');
    if (topStreamBtn) topStreamBtn.textContent = `Stream (${savedCount})`;
  }

  async function runStreamSearch(source, rawQuery) {
    const mode = source === 'soundcloud' ? 'soundcloud' : 'audius';
    const q = String(rawQuery || '').trim();
    state.streamSearchQuery[mode] = q;
    if (!q) {
      state.streamSearchResults[mode] = [];
      state.streamSearchError[mode] = '';
      state.streamSearchDone[mode] = false;
      state.streamSearchLoading[mode] = false;
      renderStreamPanel();
      return;
    }
    if (mode === 'soundcloud' && !isNativeStreamMode()) {
      state.streamSearchResults.soundcloud = [];
      state.streamSearchError.soundcloud = '';
      state.streamSearchDone.soundcloud = false;
      state.streamSearchLoading.soundcloud = false;
      renderStreamPanel();
      return;
    }

    const seq = (state.streamSearchReqSeq[mode] || 0) + 1;
    state.streamSearchReqSeq[mode] = seq;
    state.streamSearchLoading[mode] = true;
    state.streamSearchError[mode] = '';
    state.streamSearchDone[mode] = true;
    renderStreamPanel();

    try {
      const results = mode === 'soundcloud'
        ? await FocusAudio.searchSoundCloud(q, 15)
        : await FocusAudio.searchAudius(q, 20);
      if (state.streamSearchReqSeq[mode] !== seq) return;
      state.streamSearchResults[mode] = Array.isArray(results) ? results : [];
      state.streamSearchError[mode] = '';
    } catch (err) {
      if (state.streamSearchReqSeq[mode] !== seq) return;
      state.streamSearchResults[mode] = [];
      state.streamSearchError[mode] = (err && err.message) || `Could not search ${mode === 'soundcloud' ? 'SoundCloud' : 'Audius'}.`;
    } finally {
      if (state.streamSearchReqSeq[mode] === seq) {
        state.streamSearchLoading[mode] = false;
        renderStreamPanel();
      }
    }
  }

  function renderStreamSearchResults(mode, activeStream) {
    const noteEl = $('stream-search-note');
    const statusEl = $('stream-search-status');
    const resultsEl = $('stream-search-results');
    const searchInput = $('stream-search-input');
    const searchBtn = $('stream-search-btn');
    const searchClear = $('stream-search-clear');
    const chipsEl = $('stream-search-chips');
    const isSc = mode === 'soundcloud';
    const isNative = isNativeStreamMode();
    const curQuery = state.streamSearchQuery[mode] || '';
    const chips = isSc ? SOUNDCLOUD_CHIPS : AUDIUS_CHIPS;

    if (searchInput) {
      searchInput.placeholder = isSc
        ? 'Search SoundCloud tracks, mixes, OST...'
        : 'Search Audius tracks, lofi, piano, ambient...';
      if (document.activeElement !== searchInput && searchInput.value !== curQuery) {
        searchInput.value = curQuery;
      }
      searchInput.disabled = isSc && !isNative;
    }
    if (searchBtn) {
      searchBtn.disabled = (isSc && !isNative) || Boolean(state.streamSearchLoading[mode]);
      searchBtn.textContent = state.streamSearchLoading[mode] ? '...' : 'Search';
    }
    if (searchClear) {
      searchClear.classList.toggle('hidden', !curQuery.trim());
    }
    if (chipsEl) {
      const qLower = curQuery.trim().toLowerCase();
      chipsEl.innerHTML = chips.map((c) =>
        `<button type="button" class="stream-chip-btn ${qLower === c.toLowerCase() ? 'active' : ''}" data-stream-chip="${escapeHtml(c)}" ${isSc && !isNative ? 'disabled' : ''}>${escapeHtml(c)}</button>`
      ).join('');
    }

    if (isSc && !isNative) {
      if (noteEl) {
        noteEl.textContent = 'SoundCloud search requires the Android APK — use Audius on web';
        noteEl.classList.remove('hidden');
      }
      if (statusEl) statusEl.classList.add('hidden');
      if (resultsEl) resultsEl.innerHTML = '';
      return;
    }
    if (noteEl) noteEl.classList.add('hidden');

    const loading = Boolean(state.streamSearchLoading[mode]);
    const errText = state.streamSearchError[mode] || '';
    const results = state.streamSearchResults[mode] || [];
    const done = Boolean(state.streamSearchDone[mode]);

    if (statusEl) {
      if (loading) {
        statusEl.textContent = `Searching ${isSc ? 'SoundCloud' : 'Audius'} for "${curQuery.trim()}"...`;
        statusEl.className = 'stream-search-status';
        statusEl.classList.remove('hidden');
      } else if (errText) {
        statusEl.textContent = errText;
        statusEl.className = 'stream-search-status error';
        statusEl.classList.remove('hidden');
      } else {
        statusEl.classList.add('hidden');
      }
    }

    if (!resultsEl) return;
    if (loading && results.length === 0) {
      resultsEl.innerHTML = '';
      return;
    }
    if (!done && results.length === 0) {
      resultsEl.innerHTML = `<div class="empty-state" style="padding:26px 10px">Tap a study chip above or search ${isSc ? 'SoundCloud' : 'Audius'} to play instantly.</div>`;
      return;
    }
    if (done && !loading && !errText && results.length === 0) {
      resultsEl.innerHTML = `<div class="empty-state" style="padding:26px 10px">No tracks found for "${escapeHtml(curQuery.trim())}".</div>`;
      return;
    }

    resultsEl.innerHTML = results.map((item, idx) => {
      const isActive = Boolean(activeStream && item.url && activeStream.url === item.url);
      const saved = isStreamSaved(item);
      const artUrl = item.artwork || item.thumbnailUrl || '';
      const durTxt = item.duration > 0 ? fmtMinSec(item.duration) : '';
      const subLine = [item.artist || item.uploader || (isSc ? 'SoundCloud' : 'Audius'), durTxt].filter(Boolean).join(' · ');
      const thumbHtml = artUrl
        ? `<img class="stream-thumb-mini" src="${escapeHtml(artUrl)}" alt="" loading="lazy" decoding="async" onerror="this.classList.add('hidden');if(this.nextElementSibling)this.nextElementSibling.classList.remove('hidden')" /><div class="audio-track-plate-mini stream-fallback-mini hidden" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>`
        : `<div class="audio-track-plate-mini stream-fallback-mini" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>`;
      return `
        <div class="stream-list-row ${isActive ? 'active' : ''}">
          <button type="button" class="stream-list-main" data-play-search-result="${idx}">
            <span class="audio-play-dot" aria-hidden="true"></span>
            ${thumbHtml}
            <div class="audio-track-text">
              <div class="audio-track-title-line">
                <span class="audio-track-name">${escapeHtml(item.title)}</span>
              </div>
              <div class="audio-track-sub tabular">${escapeHtml(subLine)}</div>
            </div>
          </button>
          <div class="stream-list-actions">
            <button type="button" class="stream-save-btn ${saved ? 'is-saved' : ''}" data-toggle-save-result="${idx}" aria-label="${saved ? 'Remove from Saved' : 'Save track'}">${saved ? 'Saved ✓' : '+ Save'}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderStreamPanel() {
    const st = FocusAudio.getState();
    const errorBox = $('audio-stream-error-box');
    const errorEl = $('audio-stream-error');
    const signInFixBtn = $('audio-stream-signin-fix');
    const errText = state.streamError || (st.stream && st.stream.error) || '';
    const isBotCheck = Boolean(errText && isNativeStreamMode() && isBotCheckError(errText, st.stream));
    if (errorEl) errorEl.textContent = errText;
    if (errorBox) {
      errorBox.classList.toggle('hidden', !errText);
      errorBox.classList.toggle('is-bot-check', isBotCheck);
    }
    if (signInFixBtn) {
      signInFixBtn.classList.toggle('hidden', !isBotCheck);
    }

    const activeStream = st.stream && st.stream.active ? st.stream : null;
    const validModes = new Set(['audius', 'soundcloud', 'saved', 'url']);
    if (!validModes.has(state.streamMode)) state.streamMode = 'audius';
    const mode = state.streamMode;

    renderStreamModeTabs();

    const searchSec = $('stream-search-section');
    const urlSec = $('stream-url-section');
    const savedSec = $('stream-saved-section');
    const restoreBtn = $('stream-restore-presets');
    const dismissed = new Set(state.settings.dismissedStreamPresets || []);

    if (searchSec) searchSec.classList.toggle('hidden', mode !== 'audius' && mode !== 'soundcloud');
    if (urlSec) urlSec.classList.toggle('hidden', mode !== 'url');
    if (savedSec) savedSec.classList.toggle('hidden', mode !== 'saved');
    if (restoreBtn) restoreBtn.classList.toggle('hidden', mode !== 'saved' || dismissed.size === 0);

    if (mode === 'audius' || mode === 'soundcloud') {
      renderStreamSearchResults(mode, activeStream);
      requestAnimationFrame(syncYtHostPosition);
      return;
    }

    if (mode === 'url') {
      const urlInput = $('audio-stream-url');
      if (urlInput && document.activeElement !== urlInput && !urlInput.value && state.settings.lastStreamUrl) {
        urlInput.value = state.settings.lastStreamUrl;
      }
      requestAnimationFrame(syncYtHostPosition);
      return;
    }

    // Saved library mode: Saved tracks + presets + custom playlists
    const allStreams = getUnifiedStreams();
    const pls = state.settings.streamPlaylists || [];
    if (
      state.activeStreamPlaylistId !== 'all'
      && !pls.find((p) => p.id === state.activeStreamPlaylistId)
    ) {
      state.activeStreamPlaylistId = 'all';
    }

    const plTabsEl = $('stream-playlist-tabs');
    if (plTabsEl) {
      const pills = [
        `<button type="button" class="playlist-tab-btn ${state.activeStreamPlaylistId === 'all' ? 'active' : ''}" data-select-stream-pl="all">All (${allStreams.length})</button>`,
        ...pls.map((pl) =>
          `<button type="button" class="playlist-tab-btn ${state.activeStreamPlaylistId === pl.id ? 'active' : ''}" data-select-stream-pl="${escapeHtml(pl.id)}">${escapeHtml(pl.name)} (${(pl.items || []).length})</button>`
        )
      ];
      plTabsEl.innerHTML = pills.join('');
    }

    const plManage = $('stream-playlist-manage');
    const streamTools = $('stream-scope-tools');
    const streamPlTools = $('stream-pl-scope-tools');
    const listEl = $('audio-stream-list');
    let shownStreams = [];
    let isPlaylistView = false;
    let scopeKey = 'stream';

    if (state.activeStreamPlaylistId === 'all') {
      scopeKey = 'stream';
      if (plManage) plManage.classList.add('hidden');
      if (streamTools) streamTools.innerHTML = renderScopeToolsHtml(scopeKey, false);
      if (streamPlTools) streamPlTools.innerHTML = '';
      shownStreams = sortStreamsForScope(allStreams, scopeKey);
    } else {
      const curPl = pls.find((x) => x.id === state.activeStreamPlaylistId);
      isPlaylistView = Boolean(curPl);
      scopeKey = curPl ? `stream-playlist:${curPl.id}` : 'stream';
      if (streamTools) streamTools.innerHTML = '';
      if (plManage) plManage.classList.toggle('hidden', !curPl);
      if (curPl) {
        $('stream-playlist-label').textContent = `${curPl.name} (${(curPl.items || []).length})`;
        if (streamPlTools) streamPlTools.innerHTML = renderScopeToolsHtml(scopeKey, false);
        const addCur = $('stream-pl-add-current');
        if (addCur) addCur.classList.toggle('hidden', !activeStream);
        const mapped = (curPl.items || [])
          .filter((it) => !isRemovedRadioItem(it))
          .map((it) => {
            const urlStr = String(it.url || (it.videoId ? `https://www.youtube.com/watch?v=${it.videoId}` : ''));
            const isAudius = it.source === 'audius' || /audius\.co/i.test(urlStr);
            const isSc = it.source === 'soundcloud' || /soundcloud\.com/i.test(urlStr);
            const isDirect = Boolean(it.isDirectStream || isAudius || (!it.videoId && !it.playlistId && !it.channelId && !isSc && FocusAudio.isDirectAudioUrl && FocusAudio.isDirectAudioUrl(urlStr)));
            const src = it.source || (isAudius ? 'audius' : (isSc ? 'soundcloud' : (isDirect ? 'direct' : 'youtube')));
            const artist = it.artist || it.uploader || (isAudius ? 'Audius' : (isSc ? 'SoundCloud' : (isDirect ? 'Direct Audio' : 'YouTube')));
            const dur = Number(it.durationSec || it.duration) || 0;
            return {
              id: it.id,
              kind: 'playlist-item',
              source: src,
              videoId: isDirect || isSc || isAudius ? null : (it.videoId || null),
              playlistId: isDirect || isSc || isAudius ? null : (it.playlistId || null),
              channelId: isDirect || isSc || isAudius ? null : (it.channelId || null),
              title: it.title || (isAudius ? 'Audius Track' : (isSc ? 'SoundCloud Track' : (isDirect ? 'Direct Audio Stream' : 'YouTube Stream'))),
              artist,
              sub: it.sub || [artist, dur > 0 ? fmtMinSec(dur) : ''].filter(Boolean).join(' · '),
              uploader: artist,
              artwork: it.artwork || it.thumbnailUrl || '',
              thumbnailUrl: it.thumbnailUrl || it.artwork || '',
              url: urlStr,
              isLive: Boolean(it.isLive && !isAudius && !isSc),
              isDirectStream: isDirect,
              durationSec: dur,
              addedAt: Number(it.addedAt) || 0
            };
          });
        shownStreams = sortStreamsForScope(mapped, scopeKey);
      }
    }

    const isReordering = isScopeReordering(scopeKey);
    if (listEl) {
      listEl.dataset.scopeKey = scopeKey;
      if (shownStreams.length === 0) {
        listEl.innerHTML = isPlaylistView
          ? `<div class="empty-state" style="padding:28px 10px">No tracks in this playlist yet.<br/>Play a track and tap <strong>+ Current</strong>.</div>`
          : `<div class="empty-state" style="padding:28px 10px">No saved tracks yet.<br/>Search Audius or SoundCloud and tap <strong>+ Save</strong>.</div>`;
      } else {
        listEl.innerHTML = shownStreams.map((item, idx) => {
          const isDirect = Boolean(item.isDirectStream);
          const isYt = item.source === 'youtube' && Boolean(item.videoId);
          const isActive = Boolean(activeStream && ((item.videoId && activeStream.videoId === item.videoId) || (item.url && activeStream.url === item.url)));
          const chCount = isYt ? getEffectiveStreamChapters(item.videoId).length : 0;
          const thumbUrl = item.artwork || item.thumbnailUrl || (isYt ? `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg` : '');
          const thumbHtml = thumbUrl
            ? `<img class="stream-thumb-mini" src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" decoding="async" onerror="this.classList.add('hidden');if(this.nextElementSibling)this.nextElementSibling.classList.remove('hidden')" /><div class="audio-track-plate-mini stream-fallback-mini hidden" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>`
            : `<div class="audio-track-plate-mini stream-fallback-mini" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>`;
          const badgeHtml = item.source === 'audius'
            ? `<span class="stream-source-tag">AUDIUS</span>`
            : (item.source === 'soundcloud'
              ? `<span class="stream-source-tag">SC</span>`
              : (chCount > 0
                ? `<span class="audio-layer-badge tabular">${chCount} CH</span>`
                : (isDirect ? `<span class="stream-source-tag">AUDIO</span>` : '')));
          const dragHandle = isReordering
            ? `<button type="button" class="reorder-handle" data-drag-handle="${escapeHtml(item.id)}" aria-label="Drag to reorder ${escapeHtml(item.title)}">⋮⋮</button>`
            : '';
          const rightActions = isReordering
            ? `<div class="reorder-step-group">
                 <button type="button" class="reorder-step-btn" data-move-scope="${escapeHtml(scopeKey)}" data-move-id="${escapeHtml(item.id)}" data-move-delta="-1" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
                 <button type="button" class="reorder-step-btn" data-move-scope="${escapeHtml(scopeKey)}" data-move-id="${escapeHtml(item.id)}" data-move-delta="1" ${idx === shownStreams.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
               </div>`
            : `${isYt ? `<button type="button" class="obs-btn obs-btn-xs row-ch-btn" data-edit-chapters="${escapeHtml(item.videoId)}" data-ch-title="${escapeHtml(item.title)}" title="Chapters">Ch</button>` : ''}
               <button type="button" class="obs-icon-btn" data-remove-stream-id="${escapeHtml(item.id)}" data-remove-stream-kind="${escapeHtml(isPlaylistView ? 'playlist-item' : item.kind)}" data-remove-stream-vid="${escapeHtml(item.videoId || '')}" data-remove-stream-url="${escapeHtml(item.url || '')}" aria-label="Remove saved stream">×</button>`;
          return `
            <div class="stream-list-row ${isActive ? 'active' : ''}" data-reorder-id="${escapeHtml(item.id)}">
              ${dragHandle}
              <button type="button" class="stream-list-main" data-play-stream-key="${escapeHtml(item.id)}" data-stream-kind="${escapeHtml(item.kind)}">
                <span class="audio-play-dot" aria-hidden="true"></span>
                ${thumbHtml}
                <div class="audio-track-text">
                  <div class="audio-track-title-line">
                    <span class="audio-track-name">${escapeHtml(item.title)}</span>
                    ${badgeHtml}
                  </div>
                  <div class="audio-track-sub tabular">${escapeHtml(item.sub)}</div>
                </div>
              </button>
              <div class="stream-list-actions">${rightActions}</div>
            </div>
          `;
        }).join('');
      }
    }

    requestAnimationFrame(syncYtHostPosition);
  }

  // ---------- EXTERNAL PLAYER COMPANION (SPOTIFY / YT MUSIC / APPLE MUSIC — NATIVE ANDROID ONLY) ----------
  function getMediaCompanionPlugin() {
    if (
      window.Capacitor
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform()
      && window.Capacitor.Plugins
      && window.Capacitor.Plugins.MediaCompanion
    ) {
      return window.Capacitor.Plugins.MediaCompanion;
    }
    return null;
  }

  function renderMediaCompanionCard(cs) {
    const card = $('music-companion-card');
    if (!card) return;
    const plugin = getMediaCompanionPlugin();
    if (!plugin) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    const appEl = $('music-companion-app');
    const permEl = $('music-companion-perm');
    const idleEl = $('music-companion-idle');
    const nowEl = $('music-companion-now');
    const artEl = $('music-companion-art');
    const artFbEl = $('music-companion-art-fallback');
    const trackEl = $('music-companion-track');
    const artistEl = $('music-companion-artist');
    const playBtn = $('music-companion-playpause');

    const granted = Boolean(cs && cs.granted);
    const active = Boolean(granted && cs && cs.active);

    if (permEl) permEl.classList.toggle('hidden', granted);
    if (idleEl) idleEl.classList.toggle('hidden', !granted || active);
    if (nowEl) nowEl.classList.toggle('hidden', !active);
    if (appEl) {
      const appName = active ? String(cs.appName || '').trim() : '';
      appEl.textContent = appName;
      appEl.classList.toggle('hidden', !appName);
    }

    if (!active) return;

    if (trackEl) trackEl.textContent = cs.title || 'Playing';
    if (artistEl) {
      artistEl.textContent = cs.artist || '';
      artistEl.classList.toggle('hidden', !cs.artist);
    }
    if (artEl && artFbEl) {
      const art = cs.artworkDataUrl || '';
      if (art) {
        if (artEl.getAttribute('src') !== art) artEl.src = art;
        artEl.classList.remove('hidden');
        artFbEl.classList.add('hidden');
      } else {
        artEl.removeAttribute('src');
        artEl.classList.add('hidden');
        artFbEl.classList.remove('hidden');
      }
    }
    if (playBtn) {
      const playing = Boolean(cs.isPlaying);
      playBtn.setAttribute('aria-label', playing ? 'Pause external player' : 'Play external player');
      if (window.FocusIcons && FocusIcons.UI) {
        playBtn.innerHTML = playing ? FocusIcons.UI.pause : FocusIcons.UI.play;
      } else {
        playBtn.textContent = playing ? '⏸' : '▶';
      }
    }
  }

  let companionPollInFlight = false;
  async function pollMediaCompanion() {
    const plugin = getMediaCompanionPlugin();
    if (!plugin || companionPollInFlight) return;
    companionPollInFlight = true;
    try {
      const res = await plugin.getState();
      state.companionState = res || { granted: false, active: false };
      renderMediaCompanionCard(state.companionState);
    } catch (_) {
      renderMediaCompanionCard(state.companionState);
    } finally {
      companionPollInFlight = false;
    }
  }

  function stopMediaCompanionPolling() {
    if (state.companionPollTimer) {
      clearInterval(state.companionPollTimer);
      state.companionPollTimer = null;
    }
  }

  function syncMediaCompanionPolling() {
    const plugin = getMediaCompanionPlugin();
    const shouldPoll = Boolean(plugin && state.view === 'music' && document.visibilityState === 'visible');
    if (!plugin) {
      const card = $('music-companion-card');
      if (card) card.classList.add('hidden');
      stopMediaCompanionPolling();
      return;
    }
    renderMediaCompanionCard(state.companionState);
    if (!shouldPoll) {
      stopMediaCompanionPolling();
      return;
    }
    if (!state.companionPollTimer) {
      pollMediaCompanion();
      state.companionPollTimer = setInterval(() => {
        if (state.view === 'music' && document.visibilityState === 'visible') {
          pollMediaCompanion();
        } else {
          stopMediaCompanionPolling();
        }
      }, 2500);
    }
  }

  function renderMixRow(slot, trk, rendering, vol) {
    const row = $(`mix-${slot}-row`);
    const pct = Math.round(vol * 100);
    row.classList.toggle('hidden', !trk);
    if (!trk) return;
    $(`mix-${slot}-name`).textContent = rendering ? 'Loading...' : trk.name;
    const slider = $(`audio-${slot}-vol`);
    slider.value = pct;
    syncSliderFill(slider);
    $(`audio-${slot}-pct`).textContent = `${pct}%`;
  }

  function renderMusicTrackRow(t, st, favs, showBadge, opts = {}) {
    const isSelected = (t.id === st.musicId || t.id === st.amb1Id || t.id === st.amb2Id);
    const isRowPlaying = isSelected && st.isPlaying && !st.paused;
    const isRendering = (t.id === st.musicId && st.musicRendering)
      || (t.id === st.amb1Id && st.amb1Rendering)
      || (t.id === st.amb2Id && st.amb2Rendering);
    const isFav = favs.includes(t.id);
    const badgeLabel = t.local ? 'Local' : (t.layer === 'music' ? 'Opus' : 'Nature');
    const badge = showBadge ? `<span class="audio-layer-badge">${badgeLabel}</span>` : '';

    const isReorder = Boolean(opts.reorderMode && opts.scopeKey);
    const isSelect = Boolean(opts.selectMode && t.local);
    const isBatchChecked = isSelect && state.selectedLocalIds.has(t.id);
    const idx = Number(opts.rowIndex) || 0;
    const total = Number(opts.rowCount) || 0;

    let offlineBtn = '';
    if (!isReorder && !isSelect && t.layer === 'music' && t.src && !t.local) {
      const cached = FocusAudio.isCached(t.id);
      const caching = FocusAudio.isCaching(t.id);
      const cls = caching ? 'caching' : (cached ? 'cached' : '');
      const label = caching ? '...' : (cached ? 'Saved' : 'Offline');
      offlineBtn = `<button type="button" class="audio-offline-btn ${cls}" data-offline-track="${t.id}" title="${cached ? 'Saved offline — tap to remove' : 'Save for offline playback'}">${label}</button>`;
    }

    const loadMsg = t.local ? 'Loading local file...' : (t.layer === 'music' ? 'Loading studio loop...' : 'Preparing nature loop...');
    let subText = t.sub;
    if (t.builtin) {
      const meta = getBuiltinMeta(t);
      const dur = fmtMinSec(t.durationSec);
      subText = [meta.label, dur, 'OPUS'].filter(Boolean).join(' · ');
    }

    let artHtml = '';
    if (t.local) {
      artHtml = t.artworkUrl
        ? `<img class="audio-track-art" src="${escapeHtml(t.artworkUrl)}" alt="" loading="lazy" decoding="async" onerror="this.classList.add('hidden');if(this.nextElementSibling)this.nextElementSibling.classList.remove('hidden')" /><div class="audio-track-plate-mini stream-fallback-mini hidden" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>`
        : `<div class="audio-track-plate-mini stream-fallback-mini" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>`;
    } else if (t.builtin) {
      artHtml = `<div class="audio-track-plate-mini" aria-hidden="true">${renderAtmosphericPlate(t, 0, 1, false, true)}</div>`;
    } else {
      artHtml = `<div class="audio-track-plate-mini" aria-hidden="true">${renderNaturePlateMini(t.id)}</div>`;
    }

    const leftAffordance = isReorder
      ? `<button type="button" class="reorder-handle" data-drag-handle="${escapeHtml(t.id)}" aria-label="Drag to reorder ${escapeHtml(t.name)}">⋮⋮</button>`
      : (isSelect
        ? `<span class="local-select-check" aria-hidden="true">${isBatchChecked ? '✓' : ''}</span>`
        : `<span class="audio-play-dot" aria-hidden="true"></span>`);

    const rightActions = isReorder
      ? `<div class="reorder-step-group">
           <button type="button" class="reorder-step-btn" data-move-scope="${escapeHtml(opts.scopeKey)}" data-move-id="${escapeHtml(t.id)}" data-move-delta="-1" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
           <button type="button" class="reorder-step-btn" data-move-scope="${escapeHtml(opts.scopeKey)}" data-move-id="${escapeHtml(t.id)}" data-move-delta="1" ${idx === total - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
         </div>`
      : (isSelect
        ? ''
        : `${offlineBtn}
           <button type="button" class="audio-star-btn ${isFav ? 'starred' : ''}" data-star-track="${escapeHtml(t.id)}" aria-label="Favorite">${isFav ? '★' : '☆'}</button>
           ${(t.layer === 'music' || t.local) ? `<button type="button" class="row-more-btn" data-row-menu="${escapeHtml(t.id)}" aria-label="Track options" aria-haspopup="menu">⋯</button>` : ''}`);

    const eqHtml = isRowPlaying && !isSelect ? renderEqBars(true) : '';
    const mainAttr = isSelect
      ? `data-toggle-select-local="${escapeHtml(t.id)}"`
      : `data-play-track="${escapeHtml(t.id)}"`;
    return `
      <div class="audio-track-row ${isSelected ? 'is-active' : ''} ${isRowPlaying ? 'playing' : ''} ${isRendering ? 'rendering' : ''} ${isBatchChecked ? 'is-selected-batch' : ''}" data-reorder-id="${escapeHtml(t.id)}">
        ${isReorder ? leftAffordance : ''}
        <button type="button" class="audio-track-main" ${mainAttr}>
          ${isReorder ? `<span class="audio-play-dot" aria-hidden="true"></span>` : leftAffordance}
          ${artHtml}
          <div class="audio-track-text">
            <div class="audio-track-title-line">
              <span class="audio-track-name">${escapeHtml(t.name)}</span>
              ${badge}
              ${eqHtml}
            </div>
            <div class="audio-track-sub">${isRendering ? loadMsg : escapeHtml(subText)}</div>
          </div>
        </button>
        <div class="audio-track-actions">
          ${rightActions}
        </div>
      </div>
    `;
  }

  function renderLocalPlaylistsBar() {
    const localTracks = FocusAudio.localTracks || [];
    const pls = state.settings.localPlaylists || [];
    const tabsEl = $('local-playlist-tabs');
    const manageEl = $('local-playlist-manage');
    const allToolsEl = $('local-scope-tools');
    const plToolsEl = $('local-pl-scope-tools');

    if (state.activeLocalPlaylistId !== 'all' && !pls.find((p) => p.id === state.activeLocalPlaylistId)) {
      state.activeLocalPlaylistId = 'all';
    }

    const tabs = [
      `<button type="button" class="playlist-tab-btn ${state.activeLocalPlaylistId === 'all' ? 'active' : ''}" data-select-local-pl="all">All Local (${localTracks.length})</button>`,
      ...pls.map((pl) => {
        const count = (pl.trackIds || []).filter((id) => localTracks.some((t) => t.id === id)).length;
        return `<button type="button" class="playlist-tab-btn ${state.activeLocalPlaylistId === pl.id ? 'active' : ''}" data-select-local-pl="${escapeHtml(pl.id)}">${escapeHtml(pl.name)} (${count})</button>`;
      }),
      `<button type="button" class="playlist-tab-add" data-create-local-pl="1">+ Playlist</button>`
    ];
    tabsEl.innerHTML = tabs.join('');

    if (state.activeLocalPlaylistId === 'all') {
      manageEl.classList.add('hidden');
      if (allToolsEl) allToolsEl.innerHTML = renderScopeToolsHtml('local', true);
      if (plToolsEl) plToolsEl.innerHTML = '';
    } else {
      const cur = pls.find((p) => p.id === state.activeLocalPlaylistId);
      manageEl.classList.remove('hidden');
      if (allToolsEl) allToolsEl.innerHTML = '';
      if (plToolsEl && cur) plToolsEl.innerHTML = renderScopeToolsHtml(`local-playlist:${cur.id}`, true);
      const q = state.playbackQueue;
      const isThisPlActive = q && q.scope === 'local-playlist' && cur && q.playlistId === cur.id;
      const isLoopOn = Boolean(isThisPlActive && q.loopMode === 'all');
      const isShufOn = Boolean(isThisPlActive && q.shuffle);
      const count = cur ? (cur.trackIds || []).filter((id) => localTracks.some((t) => t.id === id)).length : 0;
      $('local-playlist-label').textContent = cur ? `${cur.name} (${count})` : 'Playlist';
      const shufBtn = $('local-pl-shuffle');
      const loopBtn = $('local-pl-loop');
      if (shufBtn) shufBtn.classList.toggle('active', isShufOn);
      if (loopBtn) {
        loopBtn.classList.toggle('active', isLoopOn);
        loopBtn.setAttribute('aria-pressed', String(isLoopOn));
      }
    }
  }

  function renderMusicView() {
    if (!window.FocusAudio) return;
    const st = FocusAudio.getState();
    const mTrk = st.musicId ? FocusAudio.getTrack(st.musicId) : null;
    const a1Trk = st.amb1Id ? FocusAudio.getTrack(st.amb1Id) : null;
    const a2Trk = st.amb2Id ? FocusAudio.getTrack(st.amb2Id) : null;
    const ambTrks = [a1Trk, a2Trk].filter(Boolean);
    const activeStream = st.stream && st.stream.active ? st.stream : null;
    const favs = state.settings.favoriteSounds || [];
    const savedMixes = state.settings.savedMixes || [];
    const allTracks = FocusAudio.getAllTracks();
    const builtinTracks = FocusAudio.getBuiltinTracks();
    const natureTracks = FocusAudio.TRACKS.filter((t) => t.genre === 'nature');
    const localTracks = FocusAudio.localTracks || [];
    const nativeMode = isNativeStreamMode();

    // Status Indicator Pill
    const statusPill = $('music-np-status-pill');
    const statusTextEl = $('audio-now-playing');
    let statusKind = 'off';
    let statusLabel = 'Off';
    if (st.stream && st.stream.error) {
      statusKind = 'error';
      statusLabel = 'Error';
    } else if (st.error) {
      statusKind = 'error';
      statusLabel = st.error.length > 20 ? 'Error' : st.error;
    } else if (st.anyRendering) {
      statusKind = 'loading';
      statusLabel = 'Loading...';
    } else if (!st.isPlaying && st.anyActive) {
      statusKind = 'paused';
      statusLabel = 'Paused';
    } else if (st.isPlaying) {
      statusKind = 'playing';
      statusLabel = st.activeCount >= 2 ? `Playing · ${st.activeCount}` : 'Playing';
    }
    if (statusPill) statusPill.dataset.status = statusKind;
    if (statusTextEl) statusTextEl.textContent = statusLabel;

    // Stream Open ↗ button beside status pill
    const extBtn = $('audio-stream-open-ext');
    if (extBtn) {
      const showExt = Boolean(activeStream && activeStream.url);
      extBtn.classList.toggle('hidden', !showExt);
      if (showExt) extBtn.href = activeStream.url;
    }

    // Source Badge, Artwork Stage & Typography
    const primaryTrk = mTrk || a1Trk || a2Trk;
    const artStage = $('music-np-art-stage');
    const npArt = $('music-np-art');
    const npLocalFallback = $('music-np-local-fallback');
    const npPlate = $('music-np-plate');
    const npStreamMedia = $('music-np-stream-media');
    const npStreamThumb = $('music-np-stream-thumb');
    const npStreamThumbFallback = $('music-np-stream-thumb-fallback');
    const npStreamLive = $('native-stream-live');
    const ytUiBtn = $('stream-btn-ytui');
    const slotEl = $('audio-stream-slot');

    let badgeLabel = 'STUDY AUDIO';
    let npTitleText = 'Nothing playing';
    let npSubText = 'Select a track, local file, stream, or ambient layer';

    const hideAllArt = () => {
      if (npArt) npArt.classList.add('hidden');
      if (npLocalFallback) npLocalFallback.classList.add('hidden');
      if (npPlate) npPlate.classList.add('hidden');
      if (npStreamMedia) npStreamMedia.classList.add('hidden');
    };
    hideAllArt();

    if (activeStream) {
      const isDirect = Boolean(activeStream.isDirectStream);
      const isYtStream = Boolean(activeStream.videoId || activeStream.playlistId || activeStream.channelId);
      const src = activeStream.source || (
        /audius\.co/i.test(activeStream.url || '') ? 'audius'
          : (/soundcloud\.com/i.test(activeStream.url || '') ? 'soundcloud' : (isDirect ? 'direct' : 'youtube'))
      );
      if (src === 'audius') badgeLabel = 'AUDIUS · 320 KBPS';
      else if (src === 'soundcloud') badgeLabel = 'SOUNDCLOUD';
      else if (isDirect) badgeLabel = 'AUDIO STREAM';
      else badgeLabel = activeStream.nativeEngine ? 'NATIVE AUDIO · AD-FREE' : 'YOUTUBE STREAM';

      npTitleText = activeStream.title || (src === 'audius' ? 'Audius Track' : (src === 'soundcloud' ? 'SoundCloud Track' : (isDirect ? 'Audio Stream' : 'YouTube Stream')));
      const streamChapters = (isDirect || !isYtStream) ? [] : getEffectiveStreamChapters(activeStream.videoId);
      const curChIdx = streamChapters.length > 0 ? getActiveChapterIndex(streamChapters, activeStream.currentTime || 0) : -1;
      if (activeStream.loading) {
        npSubText = src === 'audius'
          ? 'Buffering Audius stream...'
          : (src === 'soundcloud'
            ? 'Loading SoundCloud track...'
            : (isDirect
              ? 'Connecting to audio stream...'
              : (activeStream.nativeEngine ? 'Extracting ad-free audio stream...' : 'Connecting to YouTube player...')));
      } else if (curChIdx >= 0 && streamChapters[curChIdx]) {
        npSubText = `${activeStream.uploader || 'YouTube'} · ${streamChapters[curChIdx].title}`;
      } else if (src === 'audius') {
        npSubText = `${activeStream.uploader || 'Audius'} · Audius`;
      } else if (src === 'soundcloud') {
        npSubText = `${activeStream.uploader || 'SoundCloud'} · SoundCloud`;
      } else if (isDirect) {
        npSubText = `${activeStream.uploader || 'Direct Stream'} · ${activeStream.isLive ? 'Live' : 'Audio Stream'}`;
      } else {
        npSubText = `${activeStream.uploader || 'YouTube'} · ${activeStream.isLive ? 'Live' : 'Audio Stream'}`;
      }

      if (artStage) artStage.dataset.mode = 'stream';
      if (npStreamMedia) npStreamMedia.classList.remove('hidden');
      if (slotEl) slotEl.classList.toggle('hidden', nativeMode || isDirect || !isYtStream);
      if (ytUiBtn) ytUiBtn.classList.toggle('hidden', nativeMode || isDirect || !isYtStream);
      if (npStreamLive) npStreamLive.classList.toggle('hidden', !activeStream.isLive);

      const thumbUrl = getStreamThumbUrl(isYtStream ? activeStream.videoId : null, activeStream.thumbnailUrl || activeStream.artwork);
      if (npStreamThumb && npStreamThumbFallback) {
        if (thumbUrl) {
          if (npStreamThumb.getAttribute('src') !== thumbUrl) {
            npStreamThumb.src = thumbUrl;
          }
          npStreamThumb.onerror = () => {
            npStreamThumb.classList.add('hidden');
            npStreamThumbFallback.classList.remove('hidden');
          };
          npStreamThumb.classList.remove('hidden');
          npStreamThumbFallback.classList.add('hidden');
          extractDominantGlowColor(thumbUrl, '#7D95B2');
        } else {
          npStreamThumb.removeAttribute('src');
          npStreamThumb.classList.add('hidden');
          npStreamThumbFallback.classList.remove('hidden');
          setAmbientGlowColor('#7D95B2', 0.06);
        }
      }
      renderEmbeddedChapters((isDirect || !isYtStream) ? null : activeStream);
    } else if (primaryTrk && primaryTrk.local) {
      badgeLabel = 'LOCAL';
      npTitleText = primaryTrk.name;
      npSubText = st.anyRendering ? 'Loading local audio...' : primaryTrk.sub;
      if (artStage) artStage.dataset.mode = 'local';
      renderEmbeddedChapters(null);

      if (primaryTrk.artworkUrl && npArt) {
        if (npArt.getAttribute('src') !== primaryTrk.artworkUrl) {
          npArt.src = primaryTrk.artworkUrl;
        }
        npArt.onerror = () => {
          npArt.classList.add('hidden');
          npArt.removeAttribute('src');
          if (npLocalFallback) npLocalFallback.classList.remove('hidden');
        };
        npArt.classList.remove('hidden');
        extractDominantGlowColor(primaryTrk.artworkUrl, '#94A3B8');
      } else if (npLocalFallback) {
        npLocalFallback.classList.remove('hidden');
        setAmbientGlowColor('#8A8A93', 0.055);
      }
    } else if (primaryTrk && primaryTrk.builtin) {
      const meta = getBuiltinMeta(primaryTrk);
      const bIdx = Math.max(0, builtinTracks.findIndex((t) => t.id === primaryTrk.id));
      badgeLabel = 'BUILT-IN · OPUS';
      npTitleText = primaryTrk.name;
      const dur = fmtMinSec(primaryTrk.durationSec);
      npSubText = st.anyRendering
        ? 'Loading seamless audio loop...'
        : [meta.label, dur, 'Opus'].filter(Boolean).join(' · ');
      if (artStage) artStage.dataset.mode = 'builtin';
      renderEmbeddedChapters(null);
      if (npPlate) {
        npPlate.innerHTML = renderAtmosphericPlate(primaryTrk, bIdx, builtinTracks.length, st.isPlaying && !st.paused, false);
        npPlate.classList.remove('hidden');
      }
      lastGlowKey = primaryTrk.id;
      setAmbientGlowColor(meta.accent, 0.072);
    } else if (primaryTrk) {
      badgeLabel = 'NATURE & NOISE';
      npTitleText = primaryTrk.name;
      npSubText = st.anyRendering ? 'Preparing ambient loop...' : primaryTrk.sub;
      if (artStage) artStage.dataset.mode = 'nature';
      renderEmbeddedChapters(null);
      if (npPlate) {
        npPlate.innerHTML = renderMotifSvg('ripple', '#7D95B2');
        npPlate.classList.remove('hidden');
      }
      lastGlowKey = primaryTrk.id;
      setAmbientGlowColor('#7D95B2', 0.06);
    } else {
      badgeLabel = 'STUDY AUDIO';
      if (artStage) artStage.dataset.mode = 'idle';
      renderEmbeddedChapters(null);
      if (npPlate) {
        npPlate.innerHTML = renderMinimalGlyphPlate('local');
        npPlate.classList.remove('hidden');
      }
      lastGlowKey = 'idle';
      setAmbientGlowColor('#8A8A93', 0.035);
    }

    $('music-np-genre').textContent = badgeLabel;
    $('music-np-sub').textContent = npSubText;
    setupMarqueeTitle($('music-np-title'), npTitleText);

    // 5-Button Transport Row
    const q = state.playbackQueue;
    const isStreamActive = Boolean(activeStream);
    const shufBtn = $('music-btn-shuffle');
    const prevBtn = $('music-btn-prev');
    const nextBtn = $('music-btn-next');
    const loopBtn = $('music-btn-loop');
    const lm = q.loopMode || 'off';
    const loopLabel = lm === 'one' ? 'Loop: 1' : (lm === 'all' ? 'Loop: All' : 'Loop: Off');

    if (shufBtn) {
      shufBtn.innerHTML = FocusIcons.UI.shuffle;
      shufBtn.disabled = isStreamActive;
      shufBtn.classList.toggle('active', !isStreamActive && Boolean(q.shuffle));
      shufBtn.setAttribute('aria-pressed', String(!isStreamActive && Boolean(q.shuffle)));
    }
    if (prevBtn) prevBtn.innerHTML = FocusIcons.UI.prev;
    if (nextBtn) nextBtn.innerHTML = FocusIcons.UI.next;
    if (loopBtn) {
      loopBtn.innerHTML = FocusIcons.UI.loop + (lm === 'one' ? '<span class="loop-one-badge">1</span>' : '');
      loopBtn.disabled = isStreamActive;
      loopBtn.dataset.loopMode = lm;
      loopBtn.classList.toggle('active', !isStreamActive && lm !== 'off');
      loopBtn.setAttribute('aria-label', loopLabel);
      loopBtn.setAttribute('title', loopLabel);
    }

    const playBtn = $('music-btn-playpause');
    playBtn.innerHTML = st.isPlaying ? FocusIcons.UI.pause : FocusIcons.UI.play;
    playBtn.setAttribute('aria-label', st.isPlaying ? 'Pause' : 'Play');

    // Highlight active multi-scope Shuffle & Loop buttons
    const shufAllBtn = $('music-btn-shuffle-all');
    const shufBuiltinBtn = $('music-btn-shuffle-builtin');
    const loopBuiltinBtn = $('music-btn-loop-builtin');
    const shufLocalBtn = $('local-audio-shuffle-btn');
    if (shufAllBtn) shufAllBtn.classList.toggle('active', Boolean(q.shuffle && q.scope === 'all'));
    if (shufBuiltinBtn) shufBuiltinBtn.classList.toggle('active', Boolean(q.shuffle && q.scope === 'builtin'));
    if (shufLocalBtn) shufLocalBtn.classList.toggle('active', Boolean(q.shuffle && q.scope === 'local'));
    if (loopBuiltinBtn) {
      const bLoopText = lm === 'one' ? 'Loop: 1' : (lm === 'all' ? 'Loop: All' : 'Loop');
      loopBuiltinBtn.textContent = bLoopText;
      loopBuiltinBtn.classList.toggle('active', lm !== 'off');
      loopBuiltinBtn.setAttribute('aria-pressed', String(lm !== 'off'));
    }

    const masterPct = Math.round((st.masterVol ?? 1) * 100);
    const masterSlider = $('music-master-vol');
    masterSlider.value = masterPct;
    syncSliderFill(masterSlider);
    $('music-master-pct').textContent = `${masterPct}%`;
    updateMusicProgress();

    // Separate Active Mix Card
    $('mix-count-label').textContent = st.activeCount > 0 ? `(${st.activeCount}/3)` : '(0/3)';
    $('mix-empty-hint').classList.toggle('hidden', st.activeCount > 0);

    const mixMusicRow = $('mix-music-row');
    const mixStreamPlay = $('mix-stream-playpause');
    const mixStreamMute = $('mix-stream-mute');
    if (activeStream) {
      mixMusicRow.classList.remove('hidden');
      const mSrc = activeStream.source || (
        /audius\.co/i.test(activeStream.url || '') ? 'audius'
          : (/soundcloud\.com/i.test(activeStream.url || '') ? 'soundcloud' : (activeStream.isDirectStream ? 'direct' : 'youtube'))
      );
      $('mix-music-kind').textContent = mSrc === 'audius' ? 'Audius' : (mSrc === 'soundcloud' ? 'SoundCloud' : (mSrc === 'direct' ? 'Audio' : 'Stream'));
      $('mix-music-name').textContent = activeStream.loading ? 'Loading...' : (activeStream.title || (activeStream.isDirectStream ? 'Audio Stream' : 'YouTube Stream'));
      const sVol = Math.round(activeStream.muted ? 0 : (activeStream.volume ?? 75));
      const mSlider = $('audio-music-vol');
      mSlider.value = sVol;
      syncSliderFill(mSlider);
      $('audio-music-pct').textContent = activeStream.muted ? 'Mute' : `${sVol}%`;
      mixStreamPlay.classList.remove('hidden');
      mixStreamPlay.textContent = (activeStream.playerState === 1 || activeStream.loading) && !st.paused ? 'Pause' : 'Play';
      mixStreamMute.classList.remove('hidden');
      mixStreamMute.textContent = activeStream.muted ? 'Unmute' : 'Mute';
      mixStreamMute.classList.toggle('active', Boolean(activeStream.muted));
    } else {
      $('mix-music-kind').textContent = mTrk && mTrk.local ? 'Local' : 'Music';
      mixStreamPlay.classList.add('hidden');
      mixStreamMute.classList.add('hidden');
      renderMixRow('music', mTrk, st.musicRendering, st.musicVol);
    }

    renderMixRow('amb1', a1Trk, st.amb1Rendering, st.amb1Vol);
    renderMixRow('amb2', a2Trk, st.amb2Rendering, st.amb2Vol);

    const canSaveMix = Boolean(mTrk || ambTrks.length > 0) && st.activeCount >= 2 && !activeStream;
    $('audio-btn-save-mix').classList.toggle('hidden', !canSaveMix || state.saveMixOpen);
    $('audio-save-mix-row').classList.toggle('hidden', !canSaveMix || !state.saveMixOpen);
    $('audio-btn-stop').classList.toggle('hidden', !st.anyActive);
    if (!canSaveMix) state.saveMixOpen = false;

    // Search filter state
    const query = (state.musicQuery || '').trim().toLowerCase();
    const searchInput = $('music-search');
    if (document.activeElement !== searchInput && searchInput.value !== state.musicQuery) {
      searchInput.value = state.musicQuery;
    }
    $('music-search-clear').classList.toggle('hidden', !query);

    // Top-level library tabs: ★ Favorites | Built-in | Nature & Noise | Local | Stream
    const favTotal = favs.length + savedMixes.length;
    const unifiedStreamCount = getUnifiedStreams().length;
    const topTabs = [
      { id: 'favorites', label: `★ Favorites (${favTotal})` },
      { id: 'builtin',   label: `Built-in (${builtinTracks.length})` },
      { id: 'nature',    label: `Nature & Noise (${natureTracks.length})` },
      { id: 'local',     label: `Local (${localTracks.length})` },
      { id: 'stream',    label: `Stream (${unifiedStreamCount})` }
    ];
    $('audio-genres').innerHTML = topTabs.map((tab) =>
      `<button type="button" class="audio-genre-tab ${!query && state.audioGenre === tab.id ? 'active' : ''}" data-agenre="${tab.id}" role="tab" aria-selected="${!query && state.audioGenre === tab.id}">${escapeHtml(tab.label)}</button>`
    ).join('');

    const isBuiltinTab = !query && state.audioGenre === 'builtin';
    const isLocalTab = !query && state.audioGenre === 'local';
    const isStreamTab = !query && state.audioGenre === 'stream';
    const isFavoritesTab = !query && state.audioGenre === 'favorites';

    const subfiltersRowEl = $('music-builtin-subfilters-row');
    const subfiltersEl = $('music-builtin-subfilters');
    const builtinToolsEl = $('builtin-scope-tools');
    const favToolsEl = $('favorites-scope-tools');
    const listEl = $('audio-track-list');
    const localEl = $('audio-local-panel');
    const streamEl = $('audio-stream-panel');

    if (subfiltersRowEl) subfiltersRowEl.classList.toggle('hidden', !isBuiltinTab);
    if (favToolsEl) favToolsEl.classList.toggle('hidden', !isFavoritesTab);
    listEl.classList.toggle('hidden', isLocalTab || isStreamTab);
    localEl.classList.toggle('hidden', !isLocalTab);
    streamEl.classList.toggle('hidden', !isStreamTab);

    if (state.localSelectMode && !isLocalTab) {
      state.localSelectMode = false;
      state.selectedLocalIds.clear();
    }
    updateLocalBatchBar();

    if (isStreamTab) {
      renderStreamPanel();
      return;
    }

    if (isLocalTab) {
      renderLocalPlaylistsBar();
      const statusEl = $('local-audio-status');
      statusEl.textContent = state.localAudioStatus || '';
      statusEl.classList.toggle('hidden', !state.localAudioStatus);
      statusEl.classList.toggle('error', Boolean(state.localAudioError));

      const scopeKey = state.activeLocalPlaylistId === 'all' ? 'local' : `local-playlist:${state.activeLocalPlaylistId}`;
      const isReorder = isScopeReordering(scopeKey);
      const isSelect = Boolean(state.localSelectMode);
      const shownLocal = getActiveLocalPlaylistTracks();
      const localListEl = $('local-track-list');
      localListEl.dataset.scopeKey = scopeKey;
      if (localTracks.length === 0) {
        localListEl.innerHTML = `<div class="empty-state" style="padding:28px 8px">No on-device audio yet.<br/>Tap <strong>+ Import Audio</strong> to play MP3, M4A, Opus, or WAV offline.</div>`;
      } else if (shownLocal.length === 0) {
        localListEl.innerHTML = `<div class="empty-state" style="padding:28px 8px">This playlist is empty.<br/>Tap <strong>⋯ → Add to Playlist</strong> on any track in All Local.</div>`;
      } else {
        localListEl.innerHTML = shownLocal.map((t, idx) =>
          renderMusicTrackRow(t, st, favs, false, {
            scopeKey,
            reorderMode: isReorder && !isSelect,
            selectMode: isSelect,
            rowIndex: idx,
            rowCount: shownLocal.length
          })
        ).join('');
      }
      updateLocalBatchBar();
      syncYtHostPosition();
      return;
    }

    if (query) {
      listEl.dataset.scopeKey = '';
      const matches = allTracks.filter((t) => {
        const gName = FocusAudio.getGenre(t.genre)?.name || '';
        const vibeLabel = t.builtin ? getBuiltinMeta(t).label : '';
        const tags = Array.isArray(t.tags) ? t.tags.join(' ') : '';
        return `${t.name} ${t.sub} ${t.artist || ''} ${gName} ${vibeLabel} ${tags}`.toLowerCase().includes(query);
      });
      if (matches.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">No tracks match "${escapeHtml(state.musicQuery)}".</div>`;
      } else {
        listEl.innerHTML = matches.map((t) => renderMusicTrackRow(t, st, favs, true)).join('');
      }
      syncYtHostPosition();
      return;
    }

    if (isBuiltinTab) {
      const validVibes = new Set(['all', ...BUILTIN_VIBES.map((v) => v.id)]);
      if (!validVibes.has(state.builtinFilter)) state.builtinFilter = 'all';

      const subBtns = [
        { id: 'all', name: 'All', count: builtinTracks.length },
        ...BUILTIN_VIBES.map((v) => ({
          id: v.id,
          name: v.label,
          count: builtinTracks.filter((t) => getBuiltinMeta(t).vibe === v.id).length
        }))
      ];
      subfiltersEl.innerHTML = subBtns.map((sb) =>
        `<button type="button" class="music-subfilter-btn ${state.builtinFilter === sb.id ? 'active' : ''}" data-builtin-filter="${sb.id}" role="tab" aria-selected="${state.builtinFilter === sb.id}">${escapeHtml(sb.name)} (${sb.count})</button>`
      ).join('');
      if (builtinToolsEl) builtinToolsEl.innerHTML = renderScopeToolsHtml('builtin', false);

      if (!FocusAudio.isCatalogLoaded()) {
        const catErr = FocusAudio.getCatalogError ? FocusAudio.getCatalogError() : '';
        if (catErr) {
          listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">${escapeHtml(catErr)}<br/><button type="button" class="obs-btn" style="margin-top:12px" data-retry-catalog="1">Retry</button></div>`;
        } else {
          listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">Loading built-in track catalog...</div>`;
        }
        syncYtHostPosition();
        return;
      }

      const filtered = state.builtinFilter === 'all'
        ? builtinTracks
        : builtinTracks.filter((t) => getBuiltinMeta(t).vibe === state.builtinFilter);
      const shown = sortTracksForScope(filtered, 'builtin', false);
      const isReorder = isScopeReordering('builtin');
      listEl.dataset.scopeKey = 'builtin';
      listEl.innerHTML = shown.map((t, idx) =>
        renderMusicTrackRow(t, st, favs, false, {
          scopeKey: 'builtin',
          reorderMode: isReorder,
          rowIndex: idx,
          rowCount: shown.length
        })
      ).join('');
      syncYtHostPosition();
      return;
    }

    if (isFavoritesTab) {
      const rawFavTracks = allTracks.filter((t) => favs.includes(t.id));
      const favTracks = sortTracksForScope(rawFavTracks, 'favorites', false);
      const isReorder = isScopeReordering('favorites');
      if (favToolsEl) {
        favToolsEl.innerHTML = favTracks.length > 0 ? renderScopeToolsHtml('favorites', false) : '';
      }
      listEl.dataset.scopeKey = 'favorites';

      if (savedMixes.length === 0 && favTracks.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">Star any track (☆) or layer 2+ sounds and tap Save Mix.</div>`;
        syncYtHostPosition();
        return;
      }

      let html = '';
      if (savedMixes.length > 0) {
        html += `<div class="audio-fav-section-label">SAVED MIXES (${savedMixes.length})</div>`;
        html += savedMixes.map((mix) => {
          const parts = [mix.musicId, ...(mix.ambIds || [])]
            .filter(Boolean)
            .map((id) => FocusAudio.getTrack(id)?.name)
            .filter(Boolean);
          const isMatch = mix.musicId === (st.musicId || null)
            && JSON.stringify((mix.ambIds || []).slice().sort())
              === JSON.stringify([st.amb1Id, st.amb2Id].filter(Boolean).sort());
          return `
            <div class="audio-track-row audio-mix-saved-row ${isMatch && st.isPlaying ? 'playing is-active' : ''}">
              <button type="button" class="audio-track-main" data-play-mix="${escapeHtml(mix.id)}">
                <span class="audio-play-dot" aria-hidden="true"></span>
                <div class="audio-track-plate-mini stream-fallback-mini" aria-hidden="true">${window.FocusIcons?.UI?.musicNote || ''}</div>
                <div class="audio-track-text">
                  <div class="audio-track-title-line">
                    <span class="audio-track-name">${escapeHtml(mix.name)}</span>
                    <span class="audio-layer-badge">Mix</span>
                  </div>
                  <div class="audio-track-sub">${escapeHtml(parts.join(' · '))}</div>
                </div>
              </button>
              <button type="button" class="obs-icon-btn" data-delete-mix="${escapeHtml(mix.id)}" aria-label="Delete mix">×</button>
            </div>
          `;
        }).join('');
      }
      if (favTracks.length > 0) {
        if (savedMixes.length > 0) {
          html += `<div class="audio-fav-section-label">STARRED TRACKS (${favTracks.length})</div>`;
        }
        html += favTracks.map((t, idx) =>
          renderMusicTrackRow(t, st, favs, true, {
            scopeKey: 'favorites',
            reorderMode: isReorder,
            rowIndex: idx,
            rowCount: favTracks.length
          })
        ).join('');
      }
      listEl.innerHTML = html;
      syncYtHostPosition();
      return;
    }

    listEl.dataset.scopeKey = '';
    listEl.innerHTML = natureTracks.map((t) => renderMusicTrackRow(t, st, favs, false)).join('');
    syncYtHostPosition();
  }

  // ---------- CHAPTERS PASTE MODAL & PLAYLIST MODALS ----------
  function openChaptersModal(videoId, title = '') {
    if (!videoId || !window.FocusAudio) return;
    state.chaptersModalVideoId = videoId;
    state.chaptersModalTitle = title || videoId;
    $('ch-modal-title').textContent = 'Edit Chapters';
    $('ch-modal-sub').textContent = `${state.chaptersModalTitle} · Paste YouTube description or timestamps.`;
    const existing = getEffectiveStreamChapters(videoId);
    $('ch-textarea').value = existing.map((c) => `${fmtMinSec(c.timeSec)} ${c.title}`).join('\n');
    updateChaptersPreview();
    $('modal-chapters').classList.remove('hidden');
  }

  function updateChaptersPreview() {
    if (!window.FocusAudio || !FocusAudio.parseTracklist) return;
    const parsed = FocusAudio.parseTracklist($('ch-textarea').value);
    $('ch-preview-count').textContent = `${parsed.length} chapter${parsed.length === 1 ? '' : 's'} parsed`;
    const list = $('ch-preview-list');
    list.classList.toggle('hidden', parsed.length === 0);
    list.innerHTML = parsed.slice(0, 60).map((c) => `
      <div class="chapters-preview-row">
        <span class="tabular muted-xs">${fmtMinSec(c.timeSec)}</span>
        <span>${escapeHtml(c.title)}</span>
      </div>
    `).join('');
  }

  function openPlaylistNameModal(ctx) {
    state.plModalCtx = ctx;
    const isRename = ctx.mode === 'rename';
    $('pl-modal-title').textContent = isRename ? 'Rename Playlist' : `New ${ctx.kind === 'stream' ? 'Stream' : 'Local'} Playlist`;
    $('pl-modal-input').value = ctx.currentName || '';
    $('modal-playlist-name').classList.remove('hidden');
    setTimeout(() => { $('pl-modal-input').focus(); $('pl-modal-input').select(); }, 20);
  }

  function openPlaylistAssignModal(trackIdOrIds) {
    const ids = Array.isArray(trackIdOrIds)
      ? trackIdOrIds.filter(Boolean)
      : (trackIdOrIds ? [trackIdOrIds] : []);
    if (ids.length === 0) return;
    state.plaAssignTrackIds = ids;
    state.plaAssignTrackId = ids[0];
    const isBatch = ids.length > 1;
    if (isBatch) {
      $('pla-modal-title').textContent = `Add ${ids.length} tracks to Playlist`;
    } else {
      const trk = window.FocusAudio ? FocusAudio.getTrack(ids[0]) : null;
      $('pla-modal-title').textContent = trk ? `Playlists · ${trk.name}` : 'Add to Playlist';
    }
    const pls = state.settings.localPlaylists || [];
    if (pls.length === 0) {
      $('pla-list').innerHTML = `<div class="muted-xs" style="padding:12px 0">No playlists yet. Create one below.</div>`;
    } else {
      $('pla-list').innerHTML = pls.map((pl) => {
        const plIds = Array.isArray(pl.trackIds) ? pl.trackIds : [];
        const hasAll = ids.every((id) => plIds.includes(id));
        const hasSome = !hasAll && ids.some((id) => plIds.includes(id));
        const status = hasAll ? 'Added' : (hasSome ? 'Partial' : '+');
        return `
          <button class="picker-row ${hasAll ? 'selected' : ''}" data-toggle-pla="${escapeHtml(pl.id)}">
            <span>${escapeHtml(pl.name)}</span>
            <span>${status}</span>
          </button>
        `;
      }).join('');
    }
    $('modal-playlist-assign').classList.remove('hidden');
  }

  // ---------- BREAK LOG MODAL ----------
  function openBreakLogModal(brk) {
    $('bl-title').textContent = `Break log ${fmtShortDur(brk.durationMs)}`;
    $('bl-range').textContent = `${fmtClockTime(brk.startTime)} → ${fmtClockTime(brk.endTime)}`;
    const grid = $('bl-tags-grid');
    grid.innerHTML = state.settings.breakTags.map((tag) =>
      `<button class="break-tag-item" data-btag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
    ).join('');
    $('modal-break-log').classList.remove('hidden');
  }

  async function commitBreakLog(tag) {
    if (state.pendingBreak && tag) {
      await FocusDB.put('breaks', {
        id: `brk_${state.pendingBreak.startTime}`,
        tag,
        startTime: state.pendingBreak.startTime,
        endTime: state.pendingBreak.endTime,
        durationMs: state.pendingBreak.durationMs
      });
      await reloadAll();
    }
    state.pendingBreak = null;
    $('modal-break-log').classList.add('hidden');
    if (state.view === 'stats') renderStats();
  }

  // ---------- BACKUP STALENESS CHECK ----------
  function updateBackupReminderBanner() {
    const banner = $('backup-reminder-banner');
    if (!banner) return;
    if (state.backupBannerDismissed || state.sessions.length < 5) {
      banner.classList.add('hidden');
      return;
    }
    const lastTs = state.settings.lastBackupAt;
    const sevenDaysMs = 7 * 86400000;
    if (!lastTs || Date.now() - lastTs >= sevenDaysMs) {
      $('backup-reminder-text').textContent = lastTs
        ? `${fmtBackupAge(lastTs)} · Export a local JSON backup`
        : `${state.sessions.length} sessions logged · Export your first backup`;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  async function triggerJsonExport() {
    state.settings.lastBackupAt = Date.now();
    await FocusDB.saveSettings(state.settings);
    const data = await FocusDB.exportAll();
    const jsonStr = JSON.stringify(data, null, 2);
    const filename = `focus-os-backup-${FocusDB.getStudyDateKey(Date.now(), state.settings.dayResetHour)}.json`;
    const blob = new Blob([jsonStr], { type: 'application/json' });

    let shared = false;
    const fn = getFocusNative();
    if (fn && typeof fn.saveOrShareFile === 'function') {
      try {
        const base64Data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const s = String(reader.result || '');
            const idx = s.indexOf(',');
            resolve(idx >= 0 ? s.slice(idx + 1) : s);
          };
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        await fn.saveOrShareFile({
          filename,
          mimeType: 'application/json',
          base64Data,
          mode: 'share'
        });
        shared = true;
      } catch (_) {}
    }

    if (!shared) {
      try {
        const file = new File([blob], filename, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
          await navigator.share({ files: [file], title: 'Focus OS Backup' });
          shared = true;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') shared = true;
      }
    }

    if (!shared) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    updateBackupReminderBanner();
    if (state.view === 'settings') renderSettings();
  }

  // ---------- STATS ROUTER (ALL 6 TABS LIVE) ----------
  function renderStats() {
    updateBackupReminderBanner();
    const container = $('stats-content');
    const callbacks = {
      onDataChanged: async () => {
        await reloadAll();
        renderAll();
      }
    };
    if (state.statsTab === 'day' && window.FocusStatsDay) {
      window.FocusStatsDay.render(container, state, callbacks);
    } else if (state.statsTab === 'week' && window.FocusStatsMacro) {
      window.FocusStatsMacro.renderWeek(container, state);
    } else if (state.statsTab === 'month' && window.FocusStatsMacro) {
      window.FocusStatsMacro.renderMonth(container, state);
    } else if (state.statsTab === 'period' && window.FocusStatsMacro) {
      window.FocusStatsMacro.renderPeriod(container, state);
    } else if (state.statsTab === 'trend' && window.FocusStatsExtra) {
      window.FocusStatsExtra.renderTrend(container, state);
    } else if (state.statsTab === 'compare' && window.FocusStatsExtra) {
      window.FocusStatsExtra.renderCompare(container, state);
    }
  }

  // ---------- SETTINGS HUB + SUB-PAGES ----------
  const SETTINGS_PAGE_TITLES = {
    appearance: 'Display & Appearance',
    typography: 'Typography & Fonts',
    timer: 'Timer & Focus',
    data: 'Data & Backup',
    about: 'About & Storage'
  };

  function fmtHour12(h) {
    const n = ((parseInt(h, 10) || 0) % 24 + 24) % 24;
    const suffix = n < 12 ? 'AM' : 'PM';
    const hr12 = n % 12 === 0 ? 12 : n % 12;
    return `${hr12}:00 ${suffix}`;
  }

  function syncSettingsSliderFill(el) {
    if (!el) return;
    const min = parseFloat(el.min) || 0;
    const max = parseFloat(el.max) || 100;
    const val = parseFloat(el.value) || 0;
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--slider-pct', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);
  }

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

  async function refreshYouTubeAuthUi() {
    const section = $('set-yt-auth-section');
    const statusEl = $('set-yt-auth-status');
    const signInBtn = $('btn-yt-signin');
    const signOutBtn = $('btn-yt-signout');
    if (!section) return;

    const plugin = getNativeStreamPlugin();
    if (!plugin || typeof plugin.getYouTubeAuthStatus !== 'function') {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    let signedIn = false;
    try {
      const res = await plugin.getYouTubeAuthStatus();
      signedIn = Boolean(res && res.signedIn);
    } catch (_) {}

    if (statusEl) statusEl.textContent = signedIn ? 'Signed in' : 'Not signed in';
    if (signInBtn) signInBtn.classList.toggle('hidden', signedIn);
    if (signOutBtn) signOutBtn.classList.toggle('hidden', !signedIn);
  }

  let ytSignInReturnFocus = null;
  function openYtSignInSuccessModal() {
    const modal = $('yt-signin-success-modal');
    if (!modal) return;
    ytSignInReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal.classList.remove('hidden');
    const doneBtn = $('yt-signin-success-done');
    if (doneBtn) requestAnimationFrame(() => doneBtn.focus());
  }

  function closeYtSignInSuccessModal() {
    const modal = $('yt-signin-success-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    if (ytSignInReturnFocus && typeof ytSignInReturnFocus.focus === 'function' && ytSignInReturnFocus.isConnected) {
      ytSignInReturnFocus.focus();
    }
    ytSignInReturnFocus = null;
  }

  function openSettingsPage(pageId) {
    const valid = pageId && Object.prototype.hasOwnProperty.call(SETTINGS_PAGE_TITLES, pageId);
    state.activeSettingsPage = valid ? pageId : null;
    const hub = $('settings-hub');
    const shell = $('settings-subpage-shell');
    const titleEl = $('settings-subpage-title');

    if (hub) hub.classList.toggle('hidden', valid);
    if (shell) shell.classList.toggle('hidden', !valid);
    if (valid && titleEl) titleEl.textContent = SETTINGS_PAGE_TITLES[pageId];

    document.querySelectorAll('.settings-subpage').forEach((sec) => {
      sec.classList.toggle('hidden', !valid || sec.dataset.page !== pageId);
    });

    if (valid) {
      if (pageId === 'typography') {
        renderTypographySettings();
      } else {
        if (window.FocusFonts && FocusFonts.disconnectPreviewObserver) {
          FocusFonts.disconnectPreviewObserver();
        }
        if (pageId === 'about') {
          if (window.FocusDB && FocusDB.getStorageCounts) {
            FocusDB.getStorageCounts().then((counts) => {
              state.storageCounts = counts;
              renderAboutCounts();
              renderSettingsHubSummaries();
            }).catch(() => {});
          }
          renderAboutCounts();
        } else if (pageId === 'timer') {
          refreshDndStatusUi();
          refreshYouTubeAuthUi();
        }
      }
    } else {
      if (window.FocusFonts && FocusFonts.disconnectPreviewObserver) {
        FocusFonts.disconnectPreviewObserver();
      }
      renderSettingsHubSummaries();
    }
    window.scrollTo(0, 0);
  }

  function renderSettingsHubSummaries() {
    const s = state.settings || {};
    const packObj = (window.FocusIcons && FocusIcons.getPack) ? FocusIcons.getPack(s.studyconPack || 'knight') : null;
    const sumApp = $('set-sum-appearance');
    if (sumApp) {
      sumApp.textContent = `Monochrome ${s.monochrome ? 'On' : 'Off'} · ${packObj ? packObj.name : 'Knight'}`;
    }

    const sumTypo = $('set-sum-typography');
    if (sumTypo) {
      sumTypo.textContent = window.FocusFonts
        ? FocusFonts.getSummaryLabel(s.typography)
        : 'UI: Roboto · Timer: Match UI';
    }

    const sumTimer = $('set-sum-timer');
    if (sumTimer) {
      const chimesOn = s.pomoChimes !== false;
      sumTimer.textContent = `Day Reset ${fmtHour12(s.dayResetHour)} · Chimes ${chimesOn ? 'On' : 'Off'}`;
    }

    const sumData = $('set-sum-data');
    if (sumData) {
      sumData.textContent = s.lastBackupAt
        ? fmtBackupAge(s.lastBackupAt)
        : 'Export & import JSON backups';
    }

    const sumAbout = $('set-sum-about');
    if (sumAbout) {
      const c = state.storageCounts || {};
      const sesCount = typeof c.sessions === 'number' ? c.sessions : state.sessions.length;
      const locCount = typeof c.localTracks === 'number' ? c.localTracks : state.localTracksMeta.length;
      const fontCount = window.FocusFonts ? FocusFonts.getCustomFontsMeta().length : (c.customFonts || 0);
      sumAbout.textContent = `${sesCount} sessions · ${locCount} local tracks · ${fontCount} custom font${fontCount === 1 ? '' : 's'}`;
    }
  }

  function renderAboutCounts() {
    const grid = $('set-about-counts');
    if (!grid) return;
    const c = state.storageCounts || {};
    const sesCount = typeof c.sessions === 'number' ? c.sessions : state.sessions.length;
    const evCount = typeof c.events === 'number' ? c.events : state.events.length;
    const subjCount = typeof c.subjects === 'number' ? c.subjects : state.subjects.length;
    const brCount = typeof c.breaks === 'number' ? c.breaks : state.breaks.length;
    const locCount = typeof c.localTracks === 'number' ? c.localTracks : state.localTracksMeta.length;
    const fontCount = window.FocusFonts ? FocusFonts.getCustomFontsMeta().length : (c.customFonts || 0);
    const items = [
      ['Sessions', sesCount],
      ['Events', evCount],
      ['Subjects', subjCount],
      ['Breaks', brCount],
      ['Local Tracks', locCount],
      ['Custom Fonts', fontCount]
    ];
    grid.innerHTML = items.map(([lbl, val]) => `
      <div class="settings-stat-cell">
        <span class="settings-stat-val tabular">${val}</span>
        <span class="settings-stat-lbl">${escapeHtml(lbl)}</span>
      </div>
    `).join('');
  }

  function fmtPreviewCountdown(secTotal) {
    const sTot = Math.max(0, Math.floor(secTotal));
    const d = Math.floor(sTot / 86400);
    const h = Math.floor((sTot % 86400) / 3600);
    const m = Math.floor((sTot % 3600) / 60);
    const s = sTot % 60;
    return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }

  function renderTypoPreviewTick() {
    if (!window.FocusFonts) return;
    FocusFonts.renderTimerText($('typo-preview-pomo'), '25:00');
    FocusFonts.renderTimerText($('typo-preview-cd'), fmtPreviewCountdown(state.typoPreviewSec));
  }

  function renderTypoBadge(badgeEl, badgeDetailEl, badgeSubEl) {
    const info = FocusFonts.getTimerBadgeInfo();
    const updateOne = (el) => {
      if (!el) return;
      el.textContent = info.label;
      el.classList.toggle('is-guard', info.nonTabular);
    };
    updateOne(badgeEl);
    updateOne(badgeDetailEl);
    if (badgeSubEl) {
      badgeSubEl.textContent = info.nonTabular
        ? `Non-tabular digits (Δ ${info.diff.toFixed(1)}px) · Fixed-width slots active`
        : 'Native OpenType tabular-nums aligned (0.0px jitter)';
    }
  }

  function renderPairingsStrip(typo) {
    const strip = $('typo-pairings-strip');
    if (!strip || !window.FocusFonts) return;
    const pairings = FocusFonts.PAIRINGS || [];
    strip.innerHTML = pairings.map((p) => {
      const uiMeta = FocusFonts.getFontMetaById(p.uiFontId);
      const tMeta = FocusFonts.getFontMetaById(p.timerFontId);
      const uiFam = FocusFonts.previewFamilyName(p.uiFontId);
      const tFam = FocusFonts.previewFamilyName(p.timerFontId);
      const isActive = typo.uiFontId === p.uiFontId && !typo.matchUiForTimer && typo.timerFontId === p.timerFontId;
      const caption = `${uiMeta ? uiMeta.name : p.uiFontId} + ${tMeta ? tMeta.name : p.timerFontId}`;
      return `
        <button type="button" class="typo-pairing-card ${isActive ? 'active' : ''}" data-pairing-id="${escapeHtml(p.id)}" data-lazy-fonts="${escapeHtml(p.uiFontId)},${escapeHtml(p.timerFontId)}">
          <span class="typo-pairing-head">
            <span class="typo-pairing-name" style="font-family:${uiFam}">${escapeHtml(p.name)}</span>
            <span class="typo-pairing-dot" aria-hidden="true"></span>
          </span>
          <span class="typo-pairing-clock" style="font-family:${tFam}">25:00</span>
          <span class="typo-pairing-sub">${escapeHtml(caption)}</span>
        </button>
      `;
    }).join('');
    if (FocusFonts.observePreviews) FocusFonts.observePreviews(strip);
  }

  function renderTypoGenrePills(typo) {
    const pillsEl = $('typo-genre-pills');
    if (!pillsEl || !window.FocusFonts) return;
    const favCount = (typo.favorites || []).length;
    const customCount = FocusFonts.getCustomFontsMeta().length;
    const tabs = [
      ...(FocusFonts.GENRES || []).map((g) => ({ id: g.id, label: g.label })),
      { id: 'favorites', label: favCount > 0 ? `★ Favorites (${favCount})` : '★ Favorites' },
      { id: 'custom', label: customCount > 0 ? `Custom (${customCount})` : 'Custom' }
    ];
    const queryActive = Boolean((state.typoSearch || '').trim());
    pillsEl.innerHTML = tabs.map((t) => {
      const isActive = !queryActive && state.typoGenre === t.id;
      return `<button type="button" class="typo-genre-pill ${isActive ? 'active' : ''}" data-typo-genre="${escapeHtml(t.id)}" role="tab" aria-selected="${isActive ? 'true' : 'false'}">${escapeHtml(t.label)}</button>`;
    }).join('');
  }

  function renderTypoFontGrid(typo) {
    const gridEl = $('typo-font-grid');
    if (!gridEl || !window.FocusFonts) return;
    const target = state.typoTarget === 'timer' ? 'timer' : 'ui';
    const activeId = target === 'timer'
      ? (typo.matchUiForTimer ? typo.uiFontId : typo.timerFontId)
      : typo.uiFontId;
    const favSet = new Set(typo.favorites || []);
    const allFonts = FocusFonts.getAllFonts();
    const q = (state.typoSearch || '').trim().toLowerCase();

    let filtered;
    if (q) {
      filtered = allFonts.filter((f) => {
        const gLbl = FocusFonts.getGenreLabel(f.genre).toLowerCase();
        return (
          f.name.toLowerCase().includes(q) ||
          (f.vibe || '').toLowerCase().includes(q) ||
          gLbl.includes(q) ||
          f.id.toLowerCase().includes(q)
        );
      });
    } else if (state.typoGenre === 'favorites') {
      filtered = allFonts.filter((f) => favSet.has(f.id));
    } else if (state.typoGenre === 'custom') {
      filtered = allFonts.filter((f) => f.isCustom);
    } else {
      filtered = allFonts.filter((f) => f.genre === state.typoGenre);
    }

    if (!filtered.length) {
      const msg = q
        ? `No fonts match "${escapeHtml(q)}".`
        : state.typoGenre === 'favorites'
          ? 'No favorite fonts yet. Tap ★ on any font tile to save it here.'
          : state.typoGenre === 'custom'
            ? 'No custom fonts imported yet. Import a .ttf, .otf, or .woff2 file below.'
            : 'No fonts in this category.';
      gridEl.innerHTML = `<div class="typo-grid-empty">${msg}</div>`;
      return;
    }

    gridEl.innerHTML = filtered.map((f) => {
      const fam = FocusFonts.previewFamilyName(f.id);
      const isActive = f.id === activeId;
      const isFav = favSet.has(f.id);
      return `
        <div class="typo-font-tile ${isActive ? 'active' : ''}" data-lazy-fonts="${escapeHtml(f.id)}">
          <button type="button" class="typo-font-tile-select" data-font-id="${escapeHtml(f.id)}" aria-pressed="${isActive ? 'true' : 'false'}">
            <span class="typo-font-tile-top">
              <span class="typo-font-tile-dot" aria-hidden="true"></span>
              <span class="typo-font-tile-name" style="font-family:${fam}">${escapeHtml(f.name)}</span>
            </span>
            <span class="typo-font-tile-sample" style="font-family:${fam}">25:00 · 128d 23h</span>
            <span class="typo-font-tile-vibe">${escapeHtml(f.vibe || FocusFonts.getGenreLabel(f.genre))}</span>
          </button>
          <button type="button" class="typo-fav-btn ${isFav ? 'is-fav' : ''}" data-fav-font="${escapeHtml(f.id)}" aria-label="${isFav ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${isFav ? 'true' : 'false'}">${isFav ? '★' : '☆'}</button>
        </div>
      `;
    }).join('');

    if (FocusFonts.observePreviews) FocusFonts.observePreviews(gridEl);
  }

  function renderTypographySettings() {
    if (!window.FocusFonts) return;
    const typo = FocusFonts.normalizeTypography(state.settings.typography);
    state.settings.typography = typo;

    // 1. Live preview & stability badges
    renderTypoBadge($('typo-timer-badge'), $('typo-timer-badge-detail'), $('typo-timer-badge-sub'));
    renderTypoPreviewTick();

    // 2. Curated pairings carousel
    renderPairingsStrip(typo);

    // 3. Unified target switcher (UI Font | Timer & Numbers)
    const target = state.typoTarget === 'timer' ? 'timer' : 'ui';
    document.querySelectorAll('#typo-target-switch .typo-seg-btn').forEach((btn) => {
      const active = btn.dataset.typoTarget === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    const matchRow = $('typo-match-row');
    if (matchRow) matchRow.classList.toggle('hidden', target !== 'timer');
    const matchToggle = $('typo-match-toggle');
    if (matchToggle) matchToggle.setAttribute('aria-checked', typo.matchUiForTimer ? 'true' : 'false');
    const matchSub = $('typo-match-sub');
    if (matchSub) {
      const uiMeta = FocusFonts.getFontMetaById(typo.uiFontId);
      matchSub.textContent = typo.matchUiForTimer
        ? `Timer mirrors UI font (${uiMeta ? uiMeta.name : 'Roboto'})`
        : 'Independent typeface for clocks & countdowns';
    }

    const mirrorBanner = $('typo-mirror-banner');
    const gridShell = $('typo-grid-shell');
    const isMirrored = target === 'timer' && typo.matchUiForTimer;
    if (mirrorBanner) mirrorBanner.classList.toggle('hidden', !isMirrored);
    if (gridShell) gridShell.classList.toggle('is-mirrored', isMirrored);

    // 4. Search & genre pills + self-rendered 2-column grid
    const searchInput = $('typo-search-input');
    if (searchInput && searchInput.value !== (state.typoSearch || '')) {
      searchInput.value = state.typoSearch || '';
    }
    const clearBtn = $('typo-search-clear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !(state.typoSearch || '').length);

    renderTypoGenrePills(typo);
    renderTypoFontGrid(typo);

    // 5. Proportions & sliders
    const autoCalToggle = $('typo-autocal-toggle');
    if (autoCalToggle) autoCalToggle.setAttribute('aria-checked', typo.autoCalibrate ? 'true' : 'false');

    const uiScaleEl = $('typo-ui-scale');
    const uiScaleVal = $('typo-ui-scale-val');
    if (uiScaleEl) {
      uiScaleEl.value = String(Math.round(typo.uiScale * 100));
      syncSettingsSliderFill(uiScaleEl);
    }
    if (uiScaleVal) uiScaleVal.textContent = `${Math.round(typo.uiScale * 100)}%`;

    const tScaleEl = $('typo-timer-scale');
    const tScaleVal = $('typo-timer-scale-val');
    if (tScaleEl) {
      tScaleEl.value = String(Math.round(typo.timerScale * 100));
      syncSettingsSliderFill(tScaleEl);
    }
    if (tScaleVal) tScaleVal.textContent = `${Math.round(typo.timerScale * 100)}%`;

    const lsEl = $('typo-letter-spacing');
    const lsVal = $('typo-letter-spacing-val');
    if (lsEl) {
      lsEl.value = String(Math.round(typo.letterSpacing * 100));
      syncSettingsSliderFill(lsEl);
    }
    if (lsVal) {
      const sign = typo.letterSpacing > 0 ? '+' : '';
      lsVal.textContent = `${sign}${typo.letterSpacing.toFixed(2)}em`;
    }

    // 6. Imported custom fonts list
    const listEl = $('typo-custom-list');
    if (listEl) {
      const customs = FocusFonts.getCustomFontsMeta();
      if (!customs.length) {
        listEl.innerHTML = `<div class="typo-custom-empty">No custom fonts imported yet.</div>`;
      } else {
        listEl.innerHTML = customs.map((c) => `
          <div class="typo-custom-row" data-lazy-fonts="${escapeHtml(c.id)}">
            <div class="typo-custom-info">
              <span class="typo-custom-name" style="font-family:${FocusFonts.previewFamilyName(c.id)}">${escapeHtml(c.name)}</span>
              <span class="typo-custom-meta">${escapeHtml((c.ext || '').toUpperCase())} · ${FocusFonts.fmtBytes(c.sizeBytes)}</span>
            </div>
            <button type="button" class="typo-custom-del" data-del-custom-font="${escapeHtml(c.id)}" aria-label="Delete ${escapeHtml(c.name)}">×</button>
          </div>
        `).join('');
        if (FocusFonts.observePreviews) FocusFonts.observePreviews(listEl);
      }
    }
  }

  async function applyAndSaveTypography(nextTypo, opts = {}) {
    if (!window.FocusFonts) return;
    state.settings.typography = FocusFonts.normalizeTypography(nextTypo);
    await FocusDB.saveSettings(state.settings);
    const res = await FocusFonts.applyTypography(state.settings.typography, {
      onAfterApply: () => {
        reflowAfterFontChange();
        if (state.view === 'events') updateEventTicks();
        if (state.view === 'timer') updateTimerTick();
        if (state.focusEventId) updateEventFocusTick();
        if (state.view === 'settings' && state.activeSettingsPage === 'typography') {
          renderTypoBadge($('typo-timer-badge'), $('typo-timer-badge-detail'), $('typo-timer-badge-sub'));
          renderTypoPreviewTick();
        }
      }
    });
    if (state.view === 'events') updateEventTicks();
    if (state.view === 'timer') updateTimerTick();
    if (state.focusEventId) updateEventFocusTick();
    if (!opts.skipRender) {
      renderTypographySettings();
    } else {
      renderTypoBadge($('typo-timer-badge'), $('typo-timer-badge-detail'), $('typo-timer-badge-sub'));
      renderTypoPreviewTick();
    }
    renderSettingsHubSummaries();
    return res;
  }

  function renderSettings() {
    $('set-reset-hour').value = state.settings.dayResetHour;
    $('set-monochrome').textContent = state.settings.monochrome ? 'Pure Monochrome' : 'Subject Colors';
    $('set-keep-awake').textContent = state.settings.keepAwake ? 'On' : 'Off';
    $('set-daily-goal').value = Number(state.settings.dailyGoalHours) || 0;
    $('set-streak-min').value = Number(state.settings.streakMinMin) || 30;
    $('set-pomo-work').value = state.settings.pomoWorkMin;
    $('set-pomo-break').value = state.settings.pomoBreakMin;
    $('set-break-min').value = state.settings.breakMinSec;
    const chimeBtn = $('set-pomo-chimes');
    if (chimeBtn) {
      const chimesOn = state.settings.pomoChimes !== false;
      chimeBtn.textContent = chimesOn ? 'On' : 'Off';
      chimeBtn.classList.toggle('muted', !chimesOn);
    }
    refreshDndStatusUi();
    refreshYouTubeAuthUi();
    $('set-storage-status').textContent = fmtBackupAge(state.settings.lastBackupAt);

    $('set-subjects-list').innerHTML = state.subjects.map((s) => `
      <div class="settings-row">
        <div class="picker-row-left">
          <span class="subject-dot" style="background:${s.color}"></span>
          <span class="settings-key">${escapeHtml(s.name)}</span>
          ${s.targetMin > 0 ? `<span class="muted-xs">(${s.targetMin}m/d)</span>` : ''}
        </div>
        <button type="button" class="set-obs-btn muted" data-edit-subj="${s.id}">Edit</button>
      </div>
    `).join('');

    $('set-tags-preview').innerHTML = state.settings.breakTags
      .map((t) => `<span>${escapeHtml(t)}</span>`).join('');

    const curLineCol = (state.settings.stepLineColor || '#FF6B1A').toUpperCase();
    const stepWrap = $('set-step-colors');
    if (stepWrap) {
      stepWrap.innerHTML = STEP_LINE_COLORS.map((c) => `
        <button type="button" class="line-swatch ${c.toUpperCase() === curLineCol ? 'selected' : ''}" data-step-col="${c}" style="background:${c}" aria-label="Line color ${c}"></button>
      `).join('') + `
        <label class="custom-color-label" title="Custom color">+<input type="color" class="custom-color-input" id="set-step-custom" value="${curLineCol.toLowerCase()}" /></label>
      `;
    }

    const curPack = state.settings.studyconPack || 'knight';
    const scGrid = $('set-studycon-grid');
    if (scGrid && FocusIcons.PACKS) {
      scGrid.innerHTML = FocusIcons.PACKS.map((p) => {
        const previewStage = p.src ? 9 : 5;
        return `
          <button type="button" class="studycon-option ${p.id === curPack ? 'selected' : ''}" data-studycon-pack="${p.id}">
            <div class="studycon-thumb">${FocusIcons.renderStudyIcon(0, p.id, previewStage)}</div>
            <span class="studycon-name">${escapeHtml(p.name)}</span>
          </button>
        `;
      }).join('');
    }

    renderSettingsHubSummaries();
    renderAboutCounts();
    if (state.activeSettingsPage === 'typography') renderTypographySettings();
    openSettingsPage(state.activeSettingsPage);
  }

  function openSubjectPicker() {
    $('subject-picker-list').innerHTML = state.subjects.map((s) => `
      <button class="picker-row ${s.id === state.settings.activeSubjectId ? 'selected' : ''}" data-pick-subj="${s.id}">
        <span class="picker-row-left">
          <span class="subject-dot" style="background:${s.color}"></span>
          <span>${escapeHtml(s.name)}</span>
        </span>
        <span>${s.id === state.settings.activeSubjectId ? 'Active' : ''}</span>
      </button>
    `).join('');
    $('modal-subject-picker').classList.remove('hidden');
  }

  let selectedSwatchColor = SWATCH_COLORS[0];
  function openSubjectEdit(subjId = null) {
    const subj = subjId ? state.subjects.find((s) => s.id === subjId) : null;
    $('se-title').textContent = subj ? 'Edit subject' : 'Add subject';
    $('se-id').value = subj ? subj.id : '';
    $('se-name').value = subj ? subj.name : '';
    $('se-target-min').value = subj && subj.targetMin > 0 ? subj.targetMin : '';
    selectedSwatchColor = subj ? subj.color : SWATCH_COLORS[state.subjects.length % SWATCH_COLORS.length];
    $('se-delete').classList.toggle('hidden', !subj || state.subjects.length <= 1);
    renderSwatches();
    $('modal-subject-edit').classList.remove('hidden');
  }

  function renderSwatches() {
    $('se-swatches').innerHTML = SWATCH_COLORS.map((c) => `
      <button class="swatch ${c === selectedSwatchColor ? 'selected' : ''}" data-swatch="${c}" style="background:${c}"></button>
    `).join('');
  }

  function openTagsEditor() {
    renderTagsEditorList();
    $('te-input').value = '';
    $('modal-tags-edit').classList.remove('hidden');
  }

  function renderTagsEditorList() {
    $('te-list').innerHTML = state.settings.breakTags.map((t, idx) => `
      <div class="picker-row">
        <span>${escapeHtml(t)}</span>
        <button class="text-action muted" data-del-tag="${idx}">Remove</button>
      </div>
    `).join('');
  }

  // ---------- CLOCK LOOP (AUTO-PAUSED WHEN HIDDEN FOR 0% IDLE CPU) ----------
  function stopClockLoop() {
    if (state.tickInterval) {
      clearInterval(state.tickInterval);
      state.tickInterval = null;
    }
  }

  function startClockLoop() {
    stopClockLoop();
    if (document.hidden) return;
    state.tickInterval = setInterval(() => {
      if (document.hidden) return;
      if (state.view === 'events') updateEventTicks();
      if (state.view === 'timer') updateTimerTick();
      if (state.focusEventId && state.focusFormat !== 2) updateEventFocusTick();
      if (state.view === 'settings' && state.activeSettingsPage === 'typography') {
        state.typoPreviewSec = state.typoPreviewSec > 0 ? state.typoPreviewSec - 1 : 128 * 86400 + 23 * 3600 + 56 * 60 + 52;
        renderTypoPreviewTick();
      }
    }, 1000);
  }

  function renderAll() {
    renderEvents();
    renderTimerStatic();
    renderStats();
    renderSettings();
    updateSoundLabel();
    renderMusicView();
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  // ---------- EVENT BINDINGS ----------
  function bindEvents() {
    bindSwipeNavigation();

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    $('btn-settings-back').addEventListener('click', () => {
      if (state.activeSettingsPage !== null) openSettingsPage(null);
      else switchView(state.prevView);
    });
    window.addEventListener('resize', () => {
      reflowAfterFontChange();
    });

    // Events tabs & actions (including Mini-Checklist inline actions)
    $('ev-tab-active').addEventListener('click', () => {
      state.eventTab = 'active';
      $('ev-tab-active').classList.add('active');
      $('ev-tab-past').classList.remove('active');
      renderEvents();
    });
    $('ev-tab-past').addEventListener('click', () => {
      state.eventTab = 'past';
      $('ev-tab-past').classList.add('active');
      $('ev-tab-active').classList.remove('active');
      renderEvents();
    });
    $('btn-new-event').addEventListener('click', () => openEventModal());

    const addChecklistItem = async (evId) => {
      const inp = document.querySelector(`[data-cl-input="${evId}"]`);
      if (!inp) return;
      const text = inp.value.trim();
      if (!text) return;
      const ev = state.events.find((e) => e.id === evId);
      if (!ev) return;
      if (!Array.isArray(ev.checklist)) ev.checklist = [];
      ev.checklist.push({ id: `cl_${Date.now()}`, text, done: false });
      await FocusDB.put('events', ev);
      await reloadAll();
      renderEvents();
    };

    $('events-list').addEventListener('click', async (e) => {
      const clAdd = e.target.closest('[data-cl-add]');
      if (clAdd) { e.stopPropagation(); await addChecklistItem(clAdd.dataset.clAdd); return; }

      const clTog = e.target.closest('[data-cl-toggle]');
      if (clTog) {
        e.stopPropagation();
        const ev = state.events.find((x) => x.id === clTog.dataset.clToggle);
        if (ev && Array.isArray(ev.checklist)) {
          const item = ev.checklist.find((i) => i.id === clTog.dataset.itemId);
          if (item) {
            item.done = !item.done;
            await FocusDB.put('events', ev);
            await reloadAll();
            renderEvents();
          }
        }
        return;
      }

      const clDel = e.target.closest('[data-cl-del]');
      if (clDel) {
        e.stopPropagation();
        const ev = state.events.find((x) => x.id === clDel.dataset.clDel);
        if (ev && Array.isArray(ev.checklist)) {
          ev.checklist = ev.checklist.filter((i) => i.id !== clDel.dataset.itemId);
          await FocusDB.put('events', ev);
          await reloadAll();
          renderEvents();
        }
        return;
      }

      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        e.stopPropagation();
        const id = actionBtn.dataset.id;
        if (actionBtn.dataset.action === 'edit') {
          openEventModal(id);
        } else if (actionBtn.dataset.action === 'pin') {
          for (const ev of state.events) {
            ev.pinned = ev.id === id ? !ev.pinned : false;
            await FocusDB.put('events', ev);
          }
          state.dDayEventId = id;
          await reloadAll();
          renderEvents();
          renderTimerStatic();
        } else if (actionBtn.dataset.action === 'toggle-cl') {
          state.expandedChecklists[id] = !state.expandedChecklists[id];
          renderEvents();
        }
        return;
      }

      if (e.target.closest('[data-cl-stop]')) return;

      const card = e.target.closest('.event-card');
      if (card) openEventFocus(card.dataset.evId);
    });

    $('events-list').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-cl-input]')) {
        e.preventDefault();
        addChecklistItem(e.target.dataset.clInput);
      }
    });

    $('ev-btn-cancel').addEventListener('click', () => $('modal-event').classList.add('hidden'));
    $('ev-btn-save').addEventListener('click', saveEventFromModal);
    $('ev-btn-delete').addEventListener('click', async () => {
      const id = $('ev-input-id').value;
      if (id) {
        await FocusDB.del('events', id);
        await reloadAll();
        $('modal-event').classList.add('hidden');
        renderEvents();
        renderTimerStatic();
      }
    });

    // Event Focus Overlay
    $('ef-btn-exit').addEventListener('click', (e) => { e.stopPropagation(); closeEventFocus(); });
    $('ef-btn-awake').addEventListener('click', (e) => { e.stopPropagation(); setWakeLock(!state.wakeRequested); });
    const cycleFormat = (e) => {
      e.stopPropagation();
      state.focusFormat = (state.focusFormat + 1) % 3;
      updateEventFocusTick();
      if (state.focusFormat === 2) startFocusRaf();
    };
    $('ef-btn-format').addEventListener('click', cycleFormat);
    $('ef-digits').addEventListener('click', cycleFormat);
    $('event-focus-overlay').addEventListener('click', () => {
      $('ef-controls').classList.toggle('faded');
    });

    // Timer controls + Zen tap-to-toggle + Tap-to-Cycle D-Day + Soundscapes
    $('view-timer').addEventListener('click', (e) => {
      if (e.target.closest('button, input, select')) return;
      setZenMode(!state.zenMode);
    });

    $('timer-mode-stopwatch').addEventListener('click', () => {
      if (state.running) return;
      state.timerMode = 'stopwatch';
      state.pomoPhase = 'work';
      renderTimerStatic();
    });
    $('timer-mode-pomo').addEventListener('click', () => {
      if (state.running) return;
      state.timerMode = 'pomodoro';
      state.pomoPhase = 'work';
      renderTimerStatic();
    });
    $('timer-btn-toggle').addEventListener('click', () => {
      if (state.running) stopCurrentSession(true);
      else startSession(false);
    });
    $('timer-btn-awake').addEventListener('click', () => setWakeLock(!state.wakeRequested));
    $('timer-btn-sound').addEventListener('click', () => {
      if (!window.FocusAudio) return switchView('music');
      const st = FocusAudio.getState();
      if (st.isPlaying) {
        FocusAudio.pause();
      } else if (st.anyActive) {
        FocusAudio.resume();
      } else {
        switchView('music');
      }
    });
    $('timer-btn-reset-pomo').addEventListener('click', async () => {
      if (state.running) await stopCurrentSession(true);
      state.pomoPhase = 'work';
      renderTimerStatic();
    });

    // Tap D-Day to cycle through all active events without leaving Timer!
    $('timer-d-day').addEventListener('click', () => {
      const activeEvs = getActiveEventsSorted();
      if (activeEvs.length === 0) {
        switchView('events');
        return;
      }
      if (activeEvs.length === 1) {
        openEventFocus(activeEvs[0].id);
        return;
      }
      const curIdx = activeEvs.findIndex((e) => e.id === state.dDayEventId);
      const next = activeEvs[(curIdx + 1) % activeEvs.length];
      state.dDayEventId = next.id;
      renderTimerStatic();
    });

    $('timer-subject-btn').addEventListener('click', openSubjectPicker);

    // Soundscapes popup modal controls (opened by Sound: Off/On button)
    $('audio-btn-close').addEventListener('click', closeAudioModal);
    $('audio-modal-open-tab').addEventListener('click', () => {
      closeAudioModal();
      switchView('music');
    });
    $('modal-audio').addEventListener('click', (e) => {
      if (e.target === $('modal-audio')) closeAudioModal();
    });
    const ytSuccessModal = $('yt-signin-success-modal');
    if (ytSuccessModal) {
      ytSuccessModal.addEventListener('click', (e) => {
        if (e.target === ytSuccessModal) closeYtSignInSuccessModal();
      });
    }
    const ytSuccessDoneBtn = $('yt-signin-success-done');
    if (ytSuccessDoneBtn) {
      ytSuccessDoneBtn.addEventListener('click', closeYtSignInSuccessModal);
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.isDraggingReorder) return;
        if (isRowMenuOpen()) closeRowMenu();
        else if (ytSuccessModal && !ytSuccessModal.classList.contains('hidden')) closeYtSignInSuccessModal();
        else if (isQueueModalOpen()) closeQueueModal();
        else if (!$('modal-track-rename').classList.contains('hidden')) $('modal-track-rename').classList.add('hidden');
        else if (!$('modal-chapters').classList.contains('hidden')) $('modal-chapters').classList.add('hidden');
        else if (!$('modal-playlist-name').classList.contains('hidden')) $('modal-playlist-name').classList.add('hidden');
        else if (!$('modal-playlist-assign').classList.contains('hidden')) $('modal-playlist-assign').classList.add('hidden');
        else if (isAudioModalOpen()) closeAudioModal();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        saveLastPlayback(true);
      }
      syncMediaCompanionPolling();
    });

    // Keep persistent YT host aligned with #audio-stream-slot on resize, scroll, and tab animation end
    window.addEventListener('resize', syncYtHostPosition);
    document.addEventListener('scroll', syncYtHostPosition, { capture: true, passive: true });
    $('view-music').addEventListener('animationend', syncYtHostPosition);
    ensureYtSlotObserver();

    // Dedicated Music tab Now Playing controls (symmetric 5-button row)
    $('music-btn-shuffle').addEventListener('click', () => toggleNowPlayingShuffle());
    $('music-btn-prev').addEventListener('click', () => skipMusicTrack(-1));
    $('music-btn-next').addEventListener('click', () => skipMusicTrack(1));
    $('music-btn-loop').addEventListener('click', () => cycleNowPlayingLoopMode());
    $('music-btn-shuffle-all').addEventListener('click', () => startScopedQueue('all', { shuffle: true }));
    $('music-btn-shuffle-builtin').addEventListener('click', () => startScopedQueue('builtin', { shuffle: true }));
    const loopBuiltinBtn = $('music-btn-loop-builtin');
    if (loopBuiltinBtn) loopBuiltinBtn.addEventListener('click', () => cycleNowPlayingLoopMode());
    $('local-audio-shuffle-btn').addEventListener('click', () => startScopedQueue('local', { shuffle: true }));
    $('music-btn-playpause').addEventListener('click', async () => {
      if (!window.FocusAudio) return;
      const st = FocusAudio.getState();
      if (!st.anyActive) {
        if (FocusAudio.ensureCatalogLoaded && !FocusAudio.isCatalogLoaded()) {
          await FocusAudio.ensureCatalogLoaded();
        }
        const allMusic = FocusAudio.getAllTracks().filter((t) => t.layer === 'music');
        const favs = state.settings.favoriteSounds || [];
        const firstFavMusic = allMusic.find((t) => favs.includes(t.id));
        const firstLocal = state.audioGenre === 'local' ? getActiveLocalPlaylistTracks()[0] : null;
        const starter = firstLocal || firstFavMusic || allMusic[0];
        if (starter) FocusAudio.toggleTrack(starter.id);
        return;
      }
      if (st.isPlaying) FocusAudio.pause();
      else FocusAudio.resume();
    });

    // Unified native progress scrubber (Built-in, Local, and Stream)
    const musicScrubber = $('music-progress-slider');
    if (musicScrubber) {
      musicScrubber.addEventListener('pointerdown', () => { state.isScrubbingMusic = true; });
      musicScrubber.addEventListener('mousedown', () => { state.isScrubbingMusic = true; });
      musicScrubber.addEventListener('touchstart', () => { state.isScrubbingMusic = true; }, { passive: true });
      musicScrubber.addEventListener('input', (e) => {
        state.isScrubbingMusic = true;
        syncSliderFill(e.target);
        if (window.FocusAudio) {
          const p = FocusAudio.getProgress();
          const ratio = Math.min(1, Math.max(0, Number(e.target.value) / 1000));
          if (p.duration > 0) {
            $('music-time-cur').textContent = fmtMinSec(ratio * p.duration);
          }
        }
      });
      const finishMusicScrub = (val) => {
        state.isScrubbingMusic = false;
        const ratio = Math.min(1, Math.max(0, Number(val) / 1000));
        if (window.FocusAudio) FocusAudio.seekPct(ratio);
      };
      musicScrubber.addEventListener('change', (e) => finishMusicScrub(e.target.value));
      musicScrubber.addEventListener('pointerup', (e) => {
        if (state.isScrubbingMusic) finishMusicScrub(e.target.value);
      });
    }

    // Master volume slider (scales all active sources)
    $('music-master-vol').addEventListener('input', (e) => {
      const v = Number(e.target.value) / 100;
      if (window.FocusAudio) FocusAudio.setMasterVolume(v);
      syncSliderFill(e.target);
      $('music-master-pct').textContent = `${e.target.value}%`;
    });
    $('music-master-vol').addEventListener('change', async (e) => {
      state.settings.masterVolume = Number(e.target.value) / 100;
      await FocusDB.saveSettings(state.settings);
    });

    // Library search / filter
    $('music-search').addEventListener('input', (e) => {
      state.musicQuery = e.target.value || '';
      renderMusicView();
    });
    $('music-search-clear').addEventListener('click', () => {
      state.musicQuery = '';
      $('music-search').value = '';
      renderMusicView();
      $('music-search').focus();
    });

    // Top-level library tabs & Built-in genre sub-filters
    $('audio-genres').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-agenre]');
      if (!btn) return;
      state.musicQuery = '';
      state.audioGenre = btn.dataset.agenre;
      if (state.audioGenre === 'builtin') ensureMusicCatalog();
      if (state.audioGenre === 'local') {
        state.localAudioStatus = '';
        state.localAudioError = false;
        refreshLocalTracksMeta().then(() => renderMusicView());
      }
      renderMusicView();
      if (state.audioGenre === 'stream') startYtSyncLoop(280);
    });

    $('music-builtin-subfilters').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-builtin-filter]');
      if (!btn) return;
      state.builtinFilter = btn.dataset.builtinFilter;
      renderMusicView();
    });

    // Local audio import + Local playlist tabs & actions
    $('local-audio-import-btn').addEventListener('click', () => {
      if (isNativeStreamMode() && window.Capacitor.Plugins.NativeStream.pickLocalAudioFiles) {
        importNativeLocalAudioFiles();
        return;
      }
      const input = $('local-audio-input');
      if (input) input.click();
    });
    $('local-audio-input').addEventListener('change', async (e) => {
      const input = e.target;
      if (input.files && input.files.length > 0) {
        await importLocalAudioFiles(input.files);
      }
      input.value = '';
    });

    $('local-playlist-tabs').addEventListener('click', (e) => {
      if (e.target.closest('[data-create-local-pl]')) {
        openPlaylistNameModal({ kind: 'local', mode: 'create' });
        return;
      }
      const btn = e.target.closest('[data-select-local-pl]');
      if (!btn) return;
      state.activeLocalPlaylistId = btn.dataset.selectLocalPl;
      syncLocalLoopMode();
      renderMusicView();
    });
    $('local-pl-shuffle').addEventListener('click', () => {
      if (state.activeLocalPlaylistId && state.activeLocalPlaylistId !== 'all') {
        startScopedQueue('local-playlist', { playlistId: state.activeLocalPlaylistId, shuffle: true });
      }
    });
    $('local-pl-loop').addEventListener('click', () => {
      if (state.activeLocalPlaylistId && state.activeLocalPlaylistId !== 'all') {
        toggleLocalPlaylistLoop(state.activeLocalPlaylistId);
      }
    });
    $('local-pl-rename').addEventListener('click', () => {
      const cur = (state.settings.localPlaylists || []).find((x) => x.id === state.activeLocalPlaylistId);
      if (cur) openPlaylistNameModal({ kind: 'local', mode: 'rename', id: cur.id, currentName: cur.name });
    });
    $('local-pl-delete').addEventListener('click', async () => {
      const id = state.activeLocalPlaylistId;
      state.settings.localPlaylists = (state.settings.localPlaylists || []).filter((x) => x.id !== id);
      state.activeLocalPlaylistId = 'all';
      await FocusDB.saveSettings(state.settings);
      renderMusicView();
    });

    const handleTrackListClick = async (e) => {
      if (e.target.closest('[data-drag-handle]') || e.target.closest('[data-move-scope]')) return;

      const selRow = e.target.closest('[data-toggle-select-local]');
      if (selRow) {
        const lid = selRow.dataset.toggleSelectLocal;
        if (state.selectedLocalIds.has(lid)) state.selectedLocalIds.delete(lid);
        else state.selectedLocalIds.add(lid);
        renderMusicView();
        return;
      }

      const menuBtn = e.target.closest('[data-row-menu]');
      if (menuBtn) {
        e.stopPropagation();
        openRowMenu(menuBtn, menuBtn.dataset.rowMenu);
        return;
      }

      const retryBtn = e.target.closest('[data-retry-catalog]');
      if (retryBtn && window.FocusAudio) {
        await FocusAudio.ensureCatalogLoaded();
        renderMusicView();
        return;
      }

      const offlineBtn = e.target.closest('[data-offline-track]');
      if (offlineBtn && window.FocusAudio) {
        await FocusAudio.toggleOfflineCache(offlineBtn.dataset.offlineTrack);
        return;
      }

      const assignBtn = e.target.closest('[data-assign-local]');
      if (assignBtn) {
        openPlaylistAssignModal(assignBtn.dataset.assignLocal);
        return;
      }

      const delLocalBtn = e.target.closest('[data-delete-local]');
      if (delLocalBtn) {
        const lid = delLocalBtn.dataset.deleteLocal;
        const meta = (state.localTracksMeta || []).find((x) => x.id === lid)
          || (window.FocusAudio && FocusAudio.getTrack(lid))
          || null;
        if (window.FocusAudio && FocusAudio.getState().musicId === lid) FocusAudio.stopLayer('music');
        if (meta && (meta.filePath || meta.artworkPath) && window.FocusAudio && FocusAudio.deleteNativeLocalFile) {
          await FocusAudio.deleteNativeLocalFile(meta.filePath, meta.artworkPath);
        }
        if (FocusDB.delLocalTrack) await FocusDB.delLocalTrack(lid);
        state.settings.favoriteSounds = (state.settings.favoriteSounds || []).filter((x) => x !== lid);
        (state.settings.localPlaylists || []).forEach((pl) => {
          pl.trackIds = (pl.trackIds || []).filter((x) => x !== lid);
        });
        await FocusDB.saveSettings(state.settings);
        await refreshLocalTracksMeta();
        state.localAudioError = false;
        state.localAudioStatus = 'Removed from device.';
        renderMusicView();
        return;
      }

      const starBtn = e.target.closest('[data-star-track]');
      if (starBtn) {
        const tid = starBtn.dataset.starTrack;
        const favs = state.settings.favoriteSounds || [];
        const idx = favs.indexOf(tid);
        if (idx >= 0) {
          favs.splice(idx, 1);
        } else {
          favs.push(tid);
          if (window.FocusAudio) {
            const trk = FocusAudio.getTrack(tid);
            if (trk && trk.layer === 'music' && trk.src && !trk.local) {
              FocusAudio.cacheTrack(tid, false);
            }
          }
        }
        state.settings.favoriteSounds = favs;
        await FocusDB.saveSettings(state.settings);
        renderMusicView();
        return;
      }

      const delMixBtn = e.target.closest('[data-delete-mix]');
      if (delMixBtn) {
        const mid = delMixBtn.dataset.deleteMix;
        state.settings.savedMixes = (state.settings.savedMixes || []).filter((m) => m.id !== mid);
        await FocusDB.saveSettings(state.settings);
        renderMusicView();
        return;
      }

      const playMixBtn = e.target.closest('[data-play-mix]');
      if (playMixBtn && window.FocusAudio) {
        const mid = playMixBtn.dataset.playMix;
        const mix = (state.settings.savedMixes || []).find((m) => m.id === mid);
        if (mix) await FocusAudio.applyMix(mix);
        return;
      }

      const playBtn = e.target.closest('[data-play-track]');
      if (playBtn && window.FocusAudio) {
        const tid = playBtn.dataset.playTrack;
        const trk = FocusAudio.getTrack(tid);
        if (trk && trk.layer === 'music' && window.FocusQueue) {
          const isLocalTab = !state.musicQuery && state.audioGenre === 'local';
          const scope = isLocalTab
            ? (state.activeLocalPlaylistId !== 'all' ? 'local-playlist' : 'local')
            : (!state.musicQuery && state.audioGenre === 'builtin' ? 'builtin' : (trk.local ? 'local' : 'builtin'));
          const plId = scope === 'local-playlist' ? state.activeLocalPlaylistId : null;
          const tracks = getTracksForScope(scope, plId);
          state.playbackQueue = FocusQueue.buildQueue({
            scope,
            playlistId: plId,
            items: tracksToQueueItems(tracks),
            shuffle: state.playbackQueue.shuffle,
            loopMode: state.playbackQueue.loopMode,
            startTrackId: tid
          });
          syncAudioLoopModeFromQueue();
        }
        FocusAudio.toggleTrack(tid);
      }
    };
    $('audio-track-list').addEventListener('click', handleTrackListClick);
    $('local-track-list').addEventListener('click', handleTrackListClick);

    // Active Mix primary row (handles BOTH Built-in/Local 0..1 AND YouTube Stream 0..100)
    $('audio-music-vol').addEventListener('input', async (e) => {
      if (!window.FocusAudio) return;
      syncSliderFill(e.target);
      const st = FocusAudio.getState();
      if (st.primarySource === 'stream') {
        const v = Number(e.target.value);
        FocusAudio.setStreamVolume(v);
        $('audio-music-pct').textContent = v === 0 ? 'Mute' : `${v}%`;
      } else {
        const v = Number(e.target.value) / 100;
        FocusAudio.setLayerVolume('music', v);
        $('audio-music-pct').textContent = `${e.target.value}%`;
      }
    });
    $('audio-music-vol').addEventListener('change', async (e) => {
      if (!window.FocusAudio) return;
      const st = FocusAudio.getState();
      if (st.primarySource === 'stream') {
        state.settings.streamVolume = Number(e.target.value);
        state.settings.streamMuted = Number(e.target.value) === 0;
      } else {
        state.settings.musicVolume = Number(e.target.value) / 100;
      }
      await FocusDB.saveSettings(state.settings);
    });
    $('mix-music-clear').addEventListener('click', () => {
      if (!window.FocusAudio) return;
      const st = FocusAudio.getState();
      if (st.primarySource === 'stream') FocusAudio.stopStream();
      else FocusAudio.stopLayer('music');
    });
    $('mix-stream-playpause').addEventListener('click', () => {
      if (!window.FocusAudio) return;
      const st = FocusAudio.getState();
      if (st.stream.active && (st.stream.playerState === 1 || st.stream.loading) && !st.paused) {
        FocusAudio.pauseStream();
      } else {
        FocusAudio.resumeStream();
      }
    });
    $('mix-stream-mute').addEventListener('click', async () => {
      if (!window.FocusAudio) return;
      state.settings.streamMuted = FocusAudio.toggleStreamMute();
      await FocusDB.saveSettings(state.settings);
    });

    // Independent Ambient bus sliders & clear buttons
    const bindAmbSlider = (slot, settingKey) => {
      const slider = $(`audio-${slot}-vol`);
      const pctEl = $(`audio-${slot}-pct`);
      const clearBtn = $(`mix-${slot}-clear`);
      slider.addEventListener('input', (e) => {
        const v = Number(e.target.value) / 100;
        if (window.FocusAudio) FocusAudio.setLayerVolume(slot, v);
        syncSliderFill(e.target);
        pctEl.textContent = `${e.target.value}%`;
      });
      slider.addEventListener('change', async (e) => {
        state.settings[settingKey] = Number(e.target.value) / 100;
        await FocusDB.saveSettings(state.settings);
      });
      clearBtn.addEventListener('click', () => {
        if (window.FocusAudio) FocusAudio.stopLayer(slot);
      });
    };
    bindAmbSlider('amb1', 'ambienceVolume');
    bindAmbSlider('amb2', 'ambienceVolume2');

    // Save custom multi-layer blend into Favorites
    $('audio-btn-save-mix').addEventListener('click', () => {
      if (!window.FocusAudio) return;
      const st = FocusAudio.getState();
      if (st.activeCount < 2) return;
      state.saveMixOpen = true;
      renderMusicView();
      const input = $('audio-save-mix-name');
      input.value = buildAutoMixName(st).slice(0, 48);
      input.focus();
      input.select();
    });

    const commitSaveMix = async () => {
      if (!window.FocusAudio) return;
      const st = FocusAudio.getState();
      if (st.activeCount < 2) return;
      const name = ($('audio-save-mix-name').value || '').trim() || buildAutoMixName(st).slice(0, 48);
      const ambIds = [];
      const ambVols = [];
      if (st.amb1Id) { ambIds.push(st.amb1Id); ambVols.push(st.amb1Vol); }
      if (st.amb2Id) { ambIds.push(st.amb2Id); ambVols.push(st.amb2Vol); }

      const mix = {
        id: `mix_${Date.now()}`,
        name,
        musicId: st.musicId || null,
        musicVol: st.musicVol,
        ambIds,
        ambVols
      };
      state.settings.savedMixes = [mix, ...(state.settings.savedMixes || [])];
      await FocusDB.saveSettings(state.settings);
      state.saveMixOpen = false;
      renderMusicView();
    };
    $('audio-save-mix-confirm').addEventListener('click', commitSaveMix);
    $('audio-save-mix-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitSaveMix(); }
      if (e.key === 'Escape') { state.saveMixOpen = false; renderMusicView(); }
    });
    $('audio-save-mix-cancel').addEventListener('click', () => {
      state.saveMixOpen = false;
      renderMusicView();
    });

    // Stream tab bindings: Audius + SoundCloud search, Saved (N) library, URL paste & External Player Companion
    const streamModeTabsEl = $('stream-mode-tabs');
    if (streamModeTabsEl) {
      streamModeTabsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-stream-mode]');
        if (!btn) return;
        const mode = btn.dataset.streamMode;
        if (mode === state.streamMode) return;
        state.streamMode = mode;
        if (mode === 'audius' || mode === 'soundcloud') {
          const inp = $('stream-search-input');
          if (inp) inp.value = state.streamSearchQuery[mode] || '';
        }
        renderStreamPanel();
      });
    }

    const streamSearchForm = $('stream-search-form');
    const streamSearchInput = $('stream-search-input');
    const streamSearchClear = $('stream-search-clear');
    if (streamSearchForm) {
      streamSearchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const mode = state.streamMode === 'soundcloud' ? 'soundcloud' : 'audius';
        const q = (streamSearchInput && streamSearchInput.value) || '';
        runStreamSearch(mode, q);
      });
    }
    if (streamSearchInput) {
      streamSearchInput.addEventListener('input', () => {
        const mode = state.streamMode === 'soundcloud' ? 'soundcloud' : 'audius';
        state.streamSearchQuery[mode] = streamSearchInput.value;
        if (streamSearchClear) streamSearchClear.classList.toggle('hidden', !streamSearchInput.value.trim());
      });
    }
    if (streamSearchClear) {
      streamSearchClear.addEventListener('click', () => {
        const mode = state.streamMode === 'soundcloud' ? 'soundcloud' : 'audius';
        state.streamSearchQuery[mode] = '';
        state.streamSearchResults[mode] = [];
        state.streamSearchError[mode] = '';
        state.streamSearchDone[mode] = false;
        if (streamSearchInput) {
          streamSearchInput.value = '';
          streamSearchInput.focus();
        }
        renderStreamPanel();
      });
    }

    const streamChipsEl = $('stream-search-chips');
    if (streamChipsEl) {
      streamChipsEl.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-stream-chip]');
        if (!chip) return;
        const mode = state.streamMode === 'soundcloud' ? 'soundcloud' : 'audius';
        const q = chip.dataset.streamChip || '';
        state.streamSearchQuery[mode] = q;
        if (streamSearchInput) streamSearchInput.value = q;
        runStreamSearch(mode, q);
      });
    }

    const streamResultsEl = $('stream-search-results');
    if (streamResultsEl) {
      streamResultsEl.addEventListener('click', async (e) => {
        const mode = state.streamMode === 'soundcloud' ? 'soundcloud' : 'audius';
        const list = state.streamSearchResults[mode] || [];
        const saveBtn = e.target.closest('[data-toggle-save-result]');
        if (saveBtn) {
          e.stopPropagation();
          const idx = Number(saveBtn.dataset.toggleSaveResult);
          const item = list[idx];
          if (!item) return;
          const savedNow = await toggleSavedStream(item);
          saveBtn.classList.toggle('is-saved', savedNow);
          saveBtn.textContent = savedNow ? 'Saved ✓' : '+ Save';
          // Update Saved (N) pill count and top Stream tab count cleanly
          renderStreamModeTabs();
          return;
        }
        const playBtn = e.target.closest('[data-play-search-result]');
        if (playBtn && window.FocusAudio) {
          const idx = Number(playBtn.dataset.playSearchResult);
          const item = list[idx];
          if (item) {
            await startStreamFromItem(item, { skipRemember: true });
          }
        }
      });
    }

    // External Player Companion controls (native Android only)
    const compConnectBtn = $('music-companion-connect');
    if (compConnectBtn) {
      compConnectBtn.addEventListener('click', async () => {
        const plugin = getMediaCompanionPlugin();
        if (!plugin || typeof plugin.openPermissionSettings !== 'function') return;
        try { await plugin.openPermissionSettings(); } catch (_) {}
      });
    }
    const sendCompanionAction = async (action) => {
      const plugin = getMediaCompanionPlugin();
      if (!plugin || typeof plugin.control !== 'function') return;
      try {
        await plugin.control({ action });
        setTimeout(() => { pollMediaCompanion(); }, 260);
      } catch (_) {}
    };
    const compPrevBtn = $('music-companion-prev');
    if (compPrevBtn) compPrevBtn.addEventListener('click', () => sendCompanionAction('prev'));
    const compPlayBtn = $('music-companion-playpause');
    if (compPlayBtn) compPlayBtn.addEventListener('click', () => sendCompanionAction('playPause'));
    const compNextBtn = $('music-companion-next');
    if (compNextBtn) compNextBtn.addEventListener('click', () => sendCompanionAction('next'));

    // URL paste bindings (SoundCloud, Audius, direct audio, or legacy YouTube)
    const loadStreamUrl = async (rawUrl) => {
      if (!window.FocusAudio) return;
      const parsed = FocusAudio.parseStreamUrl(rawUrl);
      if (!parsed) {
        state.streamError = 'Enter a valid SoundCloud, Audius, direct audio, or YouTube URL.';
        renderStreamPanel();
        return;
      }
      if (parsed.source === 'audius' && !parsed.isDirectStream && FocusAudio.resolveAudiusUrl) {
        state.streamError = '';
        const loadBtn = $('audio-stream-load');
        if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '...'; }
        try {
          const resolved = await FocusAudio.resolveAudiusUrl(parsed.url);
          if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = 'Load'; }
          await startStreamFromItem(resolved);
        } catch (err) {
          if (loadBtn) { loadBtn.disabled = false; loadBtn.textContent = 'Load'; }
          state.streamError = (err && err.message) || 'Could not resolve Audius URL.';
          renderStreamPanel();
        }
        return;
      }
      await startStreamFromItem(parsed);
    };
    $('audio-stream-load').addEventListener('click', () => loadStreamUrl($('audio-stream-url').value));
    $('audio-stream-url').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadStreamUrl($('audio-stream-url').value);
      }
    });
    const streamRetryBtn = $('audio-stream-retry');
    if (streamRetryBtn) {
      streamRetryBtn.addEventListener('click', async () => {
        if (!window.FocusAudio) return;
        state.streamError = '';
        const rawUrl = ($('audio-stream-url') && $('audio-stream-url').value) || (state.activeStream && state.activeStream.url) || '';
        const parsed = FocusAudio.parseStreamUrl(rawUrl);
        const target = state.activeStream && state.activeStream.url
          ? { ...state.activeStream, forceReload: true }
          : (parsed ? { ...parsed, forceReload: true } : null);
        if (!target) {
          state.streamError = 'Enter a valid SoundCloud, Audius, direct audio, or YouTube URL.';
          renderStreamPanel();
          return;
        }
        await FocusAudio.loadStream(target);
        updateSoundLabel();
        renderMusicView();
        syncYtHostPosition();
      });
    }
    const streamSignInFixBtn = $('audio-stream-signin-fix');
    if (streamSignInFixBtn) {
      streamSignInFixBtn.addEventListener('click', async () => {
        const plugin = getNativeStreamPlugin();
        if (!plugin || typeof plugin.loginYouTube !== 'function' || !window.FocusAudio) return;
        const prevText = streamSignInFixBtn.textContent;
        streamSignInFixBtn.disabled = true;
        streamSignInFixBtn.textContent = 'Signing in...';
        try {
          const res = await plugin.loginYouTube();
          await refreshYouTubeAuthUi();
          if (res && res.signedIn) {
            state.streamError = '';
            openYtSignInSuccessModal();
            const rawUrl = ($('audio-stream-url') && $('audio-stream-url').value) || (state.activeStream && state.activeStream.url) || '';
            const parsed = FocusAudio.parseStreamUrl(rawUrl);
            const target = state.activeStream && state.activeStream.url
              ? { ...state.activeStream, forceReload: true }
              : (parsed ? { ...parsed, forceReload: true } : null);
            if (target) {
              await FocusAudio.loadStream(target);
            }
            updateSoundLabel();
            renderMusicView();
            syncYtHostPosition();
          }
        } catch (_) {
          // Leave existing error banner intact so user can retry manually
        } finally {
          streamSignInFixBtn.disabled = false;
          streamSignInFixBtn.textContent = prevText;
        }
      });
    }

    // Chapters & YT UI / tap-shield HUD buttons
    const handleToggleYtUi = async () => {
      if (!window.FocusAudio || !FocusAudio.toggleYtControls) return;
      await FocusAudio.toggleYtControls();
      syncYtUiButtons();
      syncYtHostPosition();
    };
    const streamYtUiBtn = $('stream-btn-ytui');
    if (streamYtUiBtn) streamYtUiBtn.addEventListener('click', handleToggleYtUi);
    const ytHudYtUi = $('yt-hud-ytui');
    if (ytHudYtUi) {
      ytHudYtUi.addEventListener('click', (e) => {
        e.stopPropagation();
        handleToggleYtUi();
      });
    }
    const ytTapShield = $('yt-tap-shield');
    if (ytTapShield) {
      ytTapShield.addEventListener('click', () => {
        const host = $('yt-persistent-host');
        if (!host || host.classList.contains('native-ui')) return;
        if (host.classList.contains('hud-open')) hideYtHud();
        else showYtHudAutoFade();
      });
    }
    const ytOverlayHud = $('yt-overlay-hud');
    if (ytOverlayHud) {
      ytOverlayHud.addEventListener('click', (e) => {
        if (e.target === ytOverlayHud) hideYtHud();
      });
    }
    const ytHudPlayPause = $('yt-hud-playpause');
    if (ytHudPlayPause) {
      ytHudPlayPause.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!window.FocusAudio) return;
        const st = FocusAudio.getState();
        if (st.stream.active && (st.stream.playerState === 1 || st.stream.loading) && !st.paused) {
          FocusAudio.pauseStream();
        } else {
          FocusAudio.resumeStream();
        }
        showYtHudAutoFade();
      });
    }
    const ytHudFullscreen = $('yt-hud-fullscreen');
    if (ytHudFullscreen) {
      ytHudFullscreen.addEventListener('click', (e) => {
        e.stopPropagation();
        const host = $('yt-persistent-host');
        if (!host) return;
        try {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else if (host.requestFullscreen) {
            host.requestFullscreen().catch(() => {});
          }
        } catch (_) {}
        showYtHudAutoFade();
      });
    }

    $('stream-btn-chapters').addEventListener('click', () => {
      const st = FocusAudio.getState();
      if (st.stream.active && st.stream.videoId) {
        openChaptersModal(st.stream.videoId, st.stream.title);
      }
    });
    $('stream-ch-edit').addEventListener('click', () => {
      const st = FocusAudio.getState();
      if (st.stream.active && st.stream.videoId) {
        openChaptersModal(st.stream.videoId, st.stream.title);
      }
    });
    const jumpChapterDelta = (delta) => {
      const st = FocusAudio.getState();
      const vid = st.stream && st.stream.videoId;
      const chapters = getEffectiveStreamChapters(vid);
      if (chapters.length === 0) return;
      const curIdx = getActiveChapterIndex(chapters, st.stream.currentTime || 0);
      const nextIdx = Math.min(chapters.length - 1, Math.max(0, curIdx + delta));
      FocusAudio.seekStream(chapters[nextIdx].timeSec, true);
    };
    $('stream-ch-prev').addEventListener('click', () => jumpChapterDelta(-1));
    $('stream-ch-next').addEventListener('click', () => jumpChapterDelta(1));
    const chResetAutoBtn = $('stream-ch-reset-auto');
    if (chResetAutoBtn) {
      chResetAutoBtn.addEventListener('click', async () => {
        const st = FocusAudio.getState();
        const vid = st.stream && st.stream.videoId;
        if (!vid) return;
        delete state.streamChaptersMap[vid];
        if (FocusDB.delStreamChapters) await FocusDB.delStreamChapters(vid);
        renderMusicView();
      });
    }
    const chListEl = $('stream-chapters-list');
    if (chListEl) {
      chListEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-seek-chapter]');
        if (!btn || !window.FocusAudio) return;
        FocusAudio.seekStream(Number(btn.dataset.seekChapter), true);
      });
    }

    // Chapters modal
    $('ch-textarea').addEventListener('input', updateChaptersPreview);
    const chFileInput = $('ch-file-input');
    if (chFileInput) {
      chFileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          $('ch-textarea').value = text || '';
          updateChaptersPreview();
        } catch (_) {}
        e.target.value = '';
      });
    }
    $('ch-btn-clear').addEventListener('click', () => {
      $('ch-textarea').value = '';
      updateChaptersPreview();
    });
    $('ch-btn-cancel').addEventListener('click', () => $('modal-chapters').classList.add('hidden'));
    $('modal-chapters').addEventListener('click', (e) => {
      if (e.target === $('modal-chapters')) $('modal-chapters').classList.add('hidden');
    });
    $('ch-btn-save').addEventListener('click', async () => {
      const vid = state.chaptersModalVideoId;
      if (!vid || !window.FocusAudio) return;
      const parsed = FocusAudio.parseTracklist($('ch-textarea').value);
      if (parsed.length === 0) {
        delete state.streamChaptersMap[vid];
        if (FocusDB.delStreamChapters) await FocusDB.delStreamChapters(vid);
      } else {
        state.streamChaptersMap[vid] = parsed;
        if (FocusDB.putStreamChapters) await FocusDB.putStreamChapters(vid, parsed);
      }
      $('modal-chapters').classList.add('hidden');
      renderMusicView();
    });

    // Saved Stream List bindings (play, edit chapters, remove preset/saved/playlist item)
    const streamListEl = $('audio-stream-list');
    if (streamListEl) {
      streamListEl.addEventListener('click', async (e) => {
        if (e.target.closest('[data-drag-handle]') || e.target.closest('[data-move-scope]')) return;
        const chBtn = e.target.closest('[data-edit-chapters]');
        if (chBtn && chBtn.dataset.editChapters) {
          openChaptersModal(chBtn.dataset.editChapters, chBtn.dataset.chTitle || '');
          return;
        }
        const remBtn = e.target.closest('[data-remove-stream-id]');
        if (remBtn) {
          const sid = remBtn.dataset.removeStreamId;
          const kind = remBtn.dataset.removeStreamKind;
          const vid = remBtn.dataset.removeStreamVid;
          const surl = remBtn.dataset.removeStreamUrl || '';
          if (state.activeStreamPlaylistId !== 'all') {
            const pl = getActiveStreamPlaylist();
            if (pl) {
              pl.items = (pl.items || []).filter((it) => it.id !== sid);
            }
          } else if (kind === 'preset') {
            const list = state.settings.dismissedStreamPresets || [];
            if (!list.includes(sid)) list.push(sid);
            state.settings.dismissedStreamPresets = list;
          } else {
            state.settings.savedStreams = (state.settings.savedStreams || []).filter(
              (s) => s.id !== sid && (!vid || s.videoId !== vid) && (!surl || s.url !== surl)
            );
            (state.settings.streamPlaylists || []).forEach((pl) => {
              pl.items = (pl.items || []).filter((it) => it.id !== sid && (!vid || it.videoId !== vid) && (!surl || it.url !== surl));
            });
          }
          await FocusDB.saveSettings(state.settings);
          renderMusicView();
          return;
        }
        const playBtn = e.target.closest('[data-play-stream-key]');
        if (!playBtn || !window.FocusAudio) return;
        const key = playBtn.dataset.playStreamKey;
        const list = state.activeStreamPlaylistId === 'all'
          ? getUnifiedStreams()
          : ((getActiveStreamPlaylist()?.items) || []);
        const found = list.find((it) => it.id === key);
        if (found) await startStreamFromItem(found, { skipRemember: true });
      });
    }

    $('stream-restore-presets').addEventListener('click', async () => {
      state.settings.dismissedStreamPresets = [];
      await FocusDB.saveSettings(state.settings);
      renderMusicView();
    });

    // Custom Stream Playlists bindings
    $('stream-pl-add-btn').addEventListener('click', () => {
      openPlaylistNameModal({ kind: 'stream', mode: 'create' });
    });
    $('stream-playlist-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-stream-pl]');
      if (!btn) return;
      state.activeStreamPlaylistId = btn.dataset.selectStreamPl;
      renderStreamPanel();
    });
    $('stream-pl-rename').addEventListener('click', () => {
      const cur = getActiveStreamPlaylist();
      if (cur) openPlaylistNameModal({ kind: 'stream', mode: 'rename', id: cur.id, currentName: cur.name });
    });
    $('stream-pl-delete').addEventListener('click', async () => {
      const id = state.activeStreamPlaylistId;
      state.settings.streamPlaylists = (state.settings.streamPlaylists || []).filter((x) => x.id !== id);
      state.activeStreamPlaylistId = 'all';
      await FocusDB.saveSettings(state.settings);
      renderMusicView();
    });
    $('stream-pl-add-current').addEventListener('click', async () => {
      const pl = getActiveStreamPlaylist();
      const st = FocusAudio.getState();
      if (!pl || !st.stream.active) return;
      if (!Array.isArray(pl.items)) pl.items = [];
      const exists = pl.items.some((it) => (st.stream.videoId && it.videoId === st.stream.videoId) || (st.stream.url && it.url === st.stream.url));
      if (!exists) {
        const isDirect = Boolean(st.stream.isDirectStream);
        const src = st.stream.source || (isDirect ? 'direct' : 'youtube');
        const srcLabel = src === 'audius' ? 'Audius' : (src === 'soundcloud' ? 'SoundCloud' : (isDirect ? 'Audio Stream' : 'YouTube'));
        pl.items.push({
          id: `si_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          videoId: isDirect ? null : (st.stream.videoId || null),
          playlistId: isDirect ? null : (st.stream.playlistId || null),
          channelId: isDirect ? null : (st.stream.channelId || null),
          title: st.stream.title || (isDirect ? 'Audio Stream' : 'YouTube Stream'),
          artist: st.stream.uploader || srcLabel,
          uploader: st.stream.uploader || srcLabel,
          sub: `${st.stream.uploader || srcLabel}${st.stream.duration > 0 ? ` · ${fmtMinSec(st.stream.duration)}` : ''}`,
          artwork: st.stream.thumbnailUrl || '',
          thumbnailUrl: st.stream.thumbnailUrl || '',
          durationSec: Number(st.stream.duration) || 0,
          source: src,
          url: st.stream.url || '',
          isLive: Boolean(st.stream.isLive),
          isDirectStream: isDirect
        });
        await FocusDB.saveSettings(state.settings);
      }
      renderMusicView();
    });

    // Playlist Create/Rename modal
    $('pl-modal-cancel').addEventListener('click', () => $('modal-playlist-name').classList.add('hidden'));
    $('modal-playlist-name').addEventListener('click', (e) => {
      if (e.target === $('modal-playlist-name')) $('modal-playlist-name').classList.add('hidden');
    });
    const commitPlaylistName = async () => {
      const ctx = state.plModalCtx;
      const name = ($('pl-modal-input').value || '').trim();
      if (!ctx || !name) return;
      if (ctx.kind === 'local') {
        const arr = state.settings.localPlaylists || [];
        if (ctx.mode === 'rename') {
          const pl = arr.find((x) => x.id === ctx.id);
          if (pl) pl.name = name;
        } else {
          const newPl = { id: `lpl_${Date.now()}`, name, trackIds: [] };
          const seedIds = Array.isArray(ctx.afterCreateAssignTrackIds) && ctx.afterCreateAssignTrackIds.length > 0
            ? ctx.afterCreateAssignTrackIds
            : (ctx.afterCreateAssignTrackId ? [ctx.afterCreateAssignTrackId] : []);
          seedIds.forEach((sid) => {
            if (!newPl.trackIds.includes(sid)) newPl.trackIds.push(sid);
          });
          arr.push(newPl);
          state.activeLocalPlaylistId = newPl.id;
        }
        state.settings.localPlaylists = arr;
      } else {
        const arr = state.settings.streamPlaylists || [];
        if (ctx.mode === 'rename') {
          const pl = arr.find((x) => x.id === ctx.id);
          if (pl) pl.name = name;
        } else {
          const newPl = { id: `spl_${Date.now()}`, name, items: [] };
          arr.push(newPl);
          state.activeStreamPlaylistId = newPl.id;
        }
        state.settings.streamPlaylists = arr;
      }
      await FocusDB.saveSettings(state.settings);
      $('modal-playlist-name').classList.add('hidden');
      const resumeIds = Array.isArray(ctx.afterCreateAssignTrackIds) && ctx.afterCreateAssignTrackIds.length > 0
        ? ctx.afterCreateAssignTrackIds
        : (ctx.afterCreateAssignTrackId ? [ctx.afterCreateAssignTrackId] : []);
      if (resumeIds.length > 0 && ctx.kind === 'local') {
        openPlaylistAssignModal(resumeIds);
      }
      renderMusicView();
    };
    $('pl-modal-save').addEventListener('click', commitPlaylistName);
    $('pl-modal-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitPlaylistName(); }
    });

    // Local Track Playlist Assignment modal (supports single track AND batch multi-select)
    $('pla-btn-close').addEventListener('click', () => {
      $('modal-playlist-assign').classList.add('hidden');
      if (state.localSelectMode && state.plaAssignTrackIds.length > 1) {
        exitLocalSelectMode(true);
      }
    });
    $('modal-playlist-assign').addEventListener('click', (e) => {
      if (e.target === $('modal-playlist-assign')) $('modal-playlist-assign').classList.add('hidden');
    });
    $('pla-btn-new').addEventListener('click', () => {
      const ids = Array.isArray(state.plaAssignTrackIds) && state.plaAssignTrackIds.length > 0
        ? state.plaAssignTrackIds.slice()
        : (state.plaAssignTrackId ? [state.plaAssignTrackId] : []);
      $('modal-playlist-assign').classList.add('hidden');
      openPlaylistNameModal({ kind: 'local', mode: 'create', afterCreateAssignTrackIds: ids });
    });
    $('pla-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-toggle-pla]');
      const ids = Array.isArray(state.plaAssignTrackIds) && state.plaAssignTrackIds.length > 0
        ? state.plaAssignTrackIds
        : (state.plaAssignTrackId ? [state.plaAssignTrackId] : []);
      if (!btn || ids.length === 0) return;
      const pl = (state.settings.localPlaylists || []).find((x) => x.id === btn.dataset.togglePla);
      if (!pl) return;
      if (!Array.isArray(pl.trackIds)) pl.trackIds = [];
      if (ids.length === 1) {
        const tid = ids[0];
        const idx = pl.trackIds.indexOf(tid);
        if (idx >= 0) pl.trackIds.splice(idx, 1);
        else pl.trackIds.push(tid);
      } else {
        const hasAll = ids.every((id) => pl.trackIds.includes(id));
        if (hasAll) {
          const idSet = new Set(ids);
          pl.trackIds = pl.trackIds.filter((id) => !idSet.has(id));
        } else {
          ids.forEach((id) => {
            if (!pl.trackIds.includes(id)) pl.trackIds.push(id);
          });
          showToast(`Added ${ids.length} to ${pl.name}`);
        }
      }
      await FocusDB.saveSettings(state.settings);
      openPlaylistAssignModal(ids);
      renderMusicView();
    });

    // Queue Drawer button & overlay controls
    const queueOpenBtn = $('audio-btn-queue');
    if (queueOpenBtn) queueOpenBtn.addEventListener('click', openQueueModal);
    const queueCloseBtn = $('queue-btn-close');
    if (queueCloseBtn) queueCloseBtn.addEventListener('click', closeQueueModal);
    const queueModalEl = $('modal-queue');
    if (queueModalEl) {
      queueModalEl.addEventListener('click', (e) => {
        if (e.target === queueModalEl) closeQueueModal();
      });
    }
    const queueUpcomingList = $('queue-upcoming-list');
    if (queueUpcomingList) {
      queueUpcomingList.addEventListener('click', async (e) => {
        if (e.target.closest('[data-drag-handle]')) return;
        const remBtn = e.target.closest('[data-queue-remove]');
        if (remBtn && window.FocusQueue) {
          const idx = Number(remBtn.dataset.queueRemove);
          FocusQueue.removeAt(state.playbackQueue, idx);
          renderQueueModal();
          return;
        }
        const jumpBtn = e.target.closest('[data-queue-jump]');
        if (jumpBtn && window.FocusAudio && window.FocusQueue) {
          const idx = Number(jumpBtn.dataset.queueJump);
          const q = state.playbackQueue;
          if (idx >= 0 && idx < q.playOrder.length) {
            q.currentIndex = idx;
            const item = q.playOrder[idx];
            if (item) {
              syncAudioLoopModeFromQueue();
              await FocusAudio.play(item.id);
              renderQueueModal();
            }
          }
        }
      });
      bindPointerReorder(queueUpcomingList, {
        onCommit: ({ fromIdx, toIdx, containerEl }) => {
          if (!window.FocusQueue) return;
          const rows = Array.from(containerEl.querySelectorAll('[data-queue-idx]'));
          const qFrom = Number(rows[fromIdx] && rows[fromIdx].dataset.queueIdx);
          const qTo = Number(rows[toIdx] && rows[toIdx].dataset.queueIdx);
          if (Number.isInteger(qFrom) && Number.isInteger(qTo)) {
            FocusQueue.moveUpcoming(state.playbackQueue, qFrom, qTo);
          }
          renderQueueModal();
        }
      });
    }

    // Floating Row Actions Menu (⋯)
    const rowMenuEl = $('obs-row-menu');
    if (rowMenuEl) {
      rowMenuEl.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-rm-action]');
        const ctx = state.rowMenuCtx;
        if (!btn || !ctx) return;
        const action = btn.dataset.rmAction;
        const tid = ctx.trackId;
        closeRowMenu();

        if (action === 'play-next') {
          await queueTrackPlayNext(tid);
        } else if (action === 'add-pl') {
          openPlaylistAssignModal(tid);
        } else if (action === 'rename') {
          openTrackRenameModal(tid);
        } else if (action === 'delete') {
          const meta = (state.localTracksMeta || []).find((x) => x.id === tid)
            || (window.FocusAudio && FocusAudio.getTrack(tid))
            || null;
          if (window.FocusAudio && FocusAudio.getState().musicId === tid) FocusAudio.stopLayer('music');
          if (meta && (meta.filePath || meta.artworkPath) && window.FocusAudio && FocusAudio.deleteNativeLocalFile) {
            await FocusAudio.deleteNativeLocalFile(meta.filePath, meta.artworkPath);
          }
          if (FocusDB.delLocalTrack) await FocusDB.delLocalTrack(tid);
          state.settings.favoriteSounds = (state.settings.favoriteSounds || []).filter((x) => x !== tid);
          (state.settings.localPlaylists || []).forEach((pl) => {
            pl.trackIds = (pl.trackIds || []).filter((x) => x !== tid);
          });
          await FocusDB.saveSettings(state.settings);
          await refreshLocalTracksMeta();
          showToast('Removed from device');
          renderMusicView();
        }
      });
    }
    document.addEventListener('click', (e) => {
      if (!isRowMenuOpen()) return;
      if (e.target.closest('#obs-row-menu') || e.target.closest('[data-row-menu]')) return;
      closeRowMenu();
    });

    // Local Track Quick Rename modal
    const trCancel = $('tr-btn-cancel');
    const trSave = $('tr-btn-save');
    const trModal = $('modal-track-rename');
    if (trCancel) trCancel.addEventListener('click', () => trModal.classList.add('hidden'));
    if (trModal) trModal.addEventListener('click', (e) => { if (e.target === trModal) trModal.classList.add('hidden'); });
    if (trSave) trSave.addEventListener('click', commitTrackRename);
    ['tr-input-title', 'tr-input-artist'].forEach((id) => {
      const inp = $(id);
      if (inp) inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commitTrackRename(); }
      });
    });

    // Local Batch Multi-Select controls
    const localSelBtn = $('local-audio-select-btn');
    if (localSelBtn) localSelBtn.addEventListener('click', toggleLocalSelectMode);
    const batchDoneBtn = $('local-batch-done');
    if (batchDoneBtn) batchDoneBtn.addEventListener('click', () => exitLocalSelectMode(true));
    const batchAddBtn = $('local-batch-add-pl');
    if (batchAddBtn) {
      batchAddBtn.addEventListener('click', () => {
        const ids = Array.from(state.selectedLocalIds);
        if (ids.length > 0) openPlaylistAssignModal(ids);
      });
    }
    const batchDelBtn = $('local-batch-delete');
    if (batchDelBtn) batchDelBtn.addEventListener('click', deleteSelectedLocalTracks);

    // Delegated per-scope Sort dropdown, Reorder toggle & ↑/↓ single-step buttons
    const musicRoot = $('music-layout-root');
    if (musicRoot) {
      musicRoot.addEventListener('change', async (e) => {
        const sel = e.target.closest('[data-scope-sort]');
        if (!sel) return;
        const scopeKey = sel.dataset.scopeSort;
        const allowArtist = sel.dataset.allowArtist === '1';
        await setScopeSortMode(scopeKey, sel.value, allowArtist);
      });
      musicRoot.addEventListener('click', async (e) => {
        const reorderBtn = e.target.closest('[data-scope-reorder]');
        if (reorderBtn) {
          const scopeKey = reorderBtn.dataset.scopeReorder;
          const allowArtist = reorderBtn.dataset.allowArtist === '1';
          const listEl = scopeKey === 'local' || scopeKey.startsWith('local-playlist:')
            ? $('local-track-list')
            : (scopeKey === 'stream' || scopeKey.startsWith('stream-playlist:')
              ? $('audio-stream-list')
              : $('audio-track-list'));
          const visIds = listEl
            ? Array.from(listEl.querySelectorAll('[data-reorder-id]')).map((el) => el.dataset.reorderId)
            : [];
          await toggleScopeReorder(scopeKey, visIds, allowArtist);
          return;
        }
        const moveBtn = e.target.closest('[data-move-scope]');
        if (moveBtn) {
          e.stopPropagation();
          const scopeKey = moveBtn.dataset.moveScope;
          const itemId = moveBtn.dataset.moveId;
          const delta = Number(moveBtn.dataset.moveDelta) || 0;
          const listEl = moveBtn.closest('#local-track-list, #audio-stream-list, #audio-track-list');
          const visIds = listEl
            ? Array.from(listEl.querySelectorAll('[data-reorder-id]')).map((el) => el.dataset.reorderId)
            : [];
          await moveScopeItemByDelta(scopeKey, itemId, delta, visIds);
        }
      });
    }

    // Bind Pointer-Event Drag Reorder on all 3 track/stream lists
    [$('audio-track-list'), $('local-track-list'), $('audio-stream-list')].forEach((listEl) => {
      if (!listEl) return;
      bindPointerReorder(listEl, {
        onCommit: async ({ fromIdx, toIdx, ids, containerEl }) => {
          const scopeKey = containerEl.dataset.scopeKey;
          if (!scopeKey || !Array.isArray(ids) || !window.FocusQueue) return;
          const nextIds = FocusQueue.moveArrayItem(ids, fromIdx, toIdx);
          await saveScopeCustomOrder(scopeKey, nextIds);
          renderMusicView();
        }
      });
    });

    $('audio-btn-stop').addEventListener('click', () => {
      if (window.FocusAudio) FocusAudio.stopAll();
      state.activeStream = null;
      state.saveMixOpen = false;
      state.settings.lastPlayback = null;
      FocusDB.saveSettings(state.settings).catch(() => {});
      updateSoundLabel();
      renderMusicView();
      syncYtHostPosition();
    });

    // Post-Stop Toast & Trim Modal bindings
    $('toast-btn-close').addEventListener('click', hideSessionToast);
    $('toast-btn-trim').addEventListener('click', openTrimModal);
    $('toast-btn-undo').addEventListener('click', async () => {
      if (!state.lastSavedSession) return;
      const { id, prevLastEnd } = state.lastSavedSession;
      await FocusDB.del('sessions', id);
      state.settings.lastSessionEnd = prevLastEnd;
      await FocusDB.saveSettings(state.settings);
      state.lastSavedSession = null;
      hideSessionToast();
      await reloadAll();
      renderAll();
    });

    document.querySelectorAll('.trim-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.trim-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        $('trim-input-min').value = chip.dataset.trimMin;
      });
    });
    $('trim-btn-cancel').addEventListener('click', () => $('modal-trim').classList.add('hidden'));
    $('trim-btn-delete').addEventListener('click', async () => {
      if (!state.lastSavedSession) return;
      const { id, prevLastEnd } = state.lastSavedSession;
      await FocusDB.del('sessions', id);
      state.settings.lastSessionEnd = prevLastEnd;
      await FocusDB.saveSettings(state.settings);
      state.lastSavedSession = null;
      $('modal-trim').classList.add('hidden');
      await reloadAll();
      renderAll();
    });
    $('trim-btn-apply').addEventListener('click', async () => {
      if (!state.lastSavedSession) return;
      const ses = state.sessions.find((s) => s.id === state.lastSavedSession.id);
      if (!ses) { $('modal-trim').classList.add('hidden'); return; }
      const trimMin = Math.max(0, parseFloat($('trim-input-min').value) || 0);
      const noteText = $('trim-input-note').value.trim();
      const newEnd = ses.endTime - Math.round(trimMin * 60000);
      if (newEnd <= ses.startTime + 2000) {
        await FocusDB.del('sessions', ses.id);
        state.settings.lastSessionEnd = state.lastSavedSession.prevLastEnd;
        await FocusDB.saveSettings(state.settings);
      } else {
        ses.endTime = newEnd;
        ses.durationMs = newEnd - ses.startTime;
        ses.note = noteText;
        await FocusDB.put('sessions', ses);
        state.settings.lastSessionEnd = newEnd;
        await FocusDB.saveSettings(state.settings);
      }
      state.lastSavedSession = null;
      $('modal-trim').classList.add('hidden');
      await reloadAll();
      renderAll();
    });

    // Subject Picker
    $('sp-btn-close').addEventListener('click', () => $('modal-subject-picker').classList.add('hidden'));
    $('subject-picker-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-pick-subj]');
      if (!btn) return;
      const newSubjId = btn.dataset.pickSubj;
      const wasRunning = Boolean(state.running);
      if (wasRunning && state.running.subjectId !== newSubjId) {
        await stopCurrentSession(false);
      }
      state.settings.activeSubjectId = newSubjId;
      await FocusDB.saveSettings(state.settings);
      $('modal-subject-picker').classList.add('hidden');
      if (wasRunning) await startSession(true);
      else renderTimerStatic();
    });

    // Break Log Modal
    $('bl-tags-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-btag]');
      if (btn) commitBreakLog(btn.dataset.btag);
    });
    $('bl-btn-skip').addEventListener('click', () => commitBreakLog(null));
    $('bl-btn-edit').addEventListener('click', () => openTagsEditor());

    // Stats subtabs + Backup banner
    document.querySelectorAll('.stats-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.statsTab = btn.dataset.stab;
        document.querySelectorAll('.stats-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderStats();
      });
    });
    $('btn-banner-export').addEventListener('click', triggerJsonExport);
    $('btn-banner-dismiss').addEventListener('click', () => {
      state.backupBannerDismissed = true;
      $('backup-reminder-banner').classList.add('hidden');
    });

    // Settings
    $('set-reset-hour').addEventListener('change', async (e) => {
      state.settings.dayResetHour = parseInt(e.target.value, 10);
      await FocusDB.saveSettings(state.settings);
      renderTimerStatic();
    });
    $('set-monochrome').addEventListener('click', async () => {
      state.settings.monochrome = !state.settings.monochrome;
      await FocusDB.saveSettings(state.settings);
      applyTheme();
      renderSettings();
      renderStats();
    });

    const stepColorWrap = $('set-step-colors');
    if (stepColorWrap) {
      stepColorWrap.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-step-col]');
        if (!btn) return;
        state.settings.stepLineColor = btn.dataset.stepCol;
        await FocusDB.saveSettings(state.settings);
        applyTheme();
        renderSettings();
        renderStats();
      });
      stepColorWrap.addEventListener('input', async (e) => {
        if (e.target.id !== 'set-step-custom') return;
        state.settings.stepLineColor = e.target.value.toUpperCase();
        await FocusDB.saveSettings(state.settings);
        applyTheme();
        renderStats();
      });
      stepColorWrap.addEventListener('change', () => renderSettings());
    }

    const scGrid = $('set-studycon-grid');
    if (scGrid) {
      scGrid.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-studycon-pack]');
        if (!btn) return;
        state.settings.studyconPack = btn.dataset.studyconPack;
        await FocusDB.saveSettings(state.settings);
        $('timer-icon-slot').dataset.level = '';
        renderSettings();
        renderTimerStatic();
        if (state.view === 'stats') renderStats();
      });
    }

    $('set-keep-awake').addEventListener('click', async () => {
      state.settings.keepAwake = !state.settings.keepAwake;
      await FocusDB.saveSettings(state.settings);
      renderSettings();
    });

    $('set-daily-goal').addEventListener('change', async (e) => {
      const val = Math.min(24, Math.max(0, parseFloat(e.target.value) || 0));
      e.target.value = val;
      state.settings.dailyGoalHours = val;
      await FocusDB.saveSettings(state.settings);
      renderTimerStatic();
      if (state.view === 'stats') renderStats();
    });

    const bindNum = (id, key, min, max) => {
      $(id).addEventListener('change', async (e) => {
        const val = Math.min(max, Math.max(min, parseInt(e.target.value, 10) || min));
        e.target.value = val;
        state.settings[key] = val;
        await FocusDB.saveSettings(state.settings);
        renderTimerStatic();
        if (state.view === 'stats') renderStats();
      });
    };
    bindNum('set-streak-min', 'streakMinMin', 1, 720);
    bindNum('set-pomo-work', 'pomoWorkMin', 1, 180);
    bindNum('set-pomo-break', 'pomoBreakMin', 1, 60);
    bindNum('set-break-min', 'breakMinSec', 5, 3600);

    const setChimesBtn = $('set-pomo-chimes');
    if (setChimesBtn) {
      setChimesBtn.addEventListener('click', async () => {
        state.settings.pomoChimes = state.settings.pomoChimes === false;
        await FocusDB.saveSettings(state.settings);
        renderSettings();
      });
    }
    const setDndBtn = $('set-auto-dnd');
    if (setDndBtn) {
      setDndBtn.addEventListener('click', async () => {
        const fn = getFocusNative();
        if (!fn) return;
        state.settings.autoDnd = !state.settings.autoDnd;
        await FocusDB.saveSettings(state.settings);
        if (!state.settings.autoDnd && typeof fn.setDndEnabled === 'function') {
          fn.setDndEnabled({ enabled: false }).catch(() => {});
        }
        await refreshDndStatusUi();
      });
    }
    const openDndBtn = $('btn-open-dnd-settings');
    if (openDndBtn) {
      openDndBtn.addEventListener('click', () => {
        const fn = getFocusNative();
        if (fn && typeof fn.openDndSettings === 'function') {
          fn.openDndSettings().catch(() => {});
        }
      });
    }

    const ytSignInBtn = $('btn-yt-signin');
    if (ytSignInBtn) {
      ytSignInBtn.addEventListener('click', async () => {
        const plugin = getNativeStreamPlugin();
        if (!plugin || typeof plugin.loginYouTube !== 'function') return;
        const prev = ytSignInBtn.textContent;
        ytSignInBtn.disabled = true;
        ytSignInBtn.textContent = 'Signing in...';
        try {
          const res = await plugin.loginYouTube();
          await refreshYouTubeAuthUi();
          if (res && res.signedIn) {
            openYtSignInSuccessModal();
          }
        } catch (_) {
          // Keep current state intact
        } finally {
          ytSignInBtn.disabled = false;
          ytSignInBtn.textContent = prev;
        }
      });
    }
    const ytSignOutBtn = $('btn-yt-signout');
    if (ytSignOutBtn) {
      ytSignOutBtn.addEventListener('click', async () => {
        const plugin = getNativeStreamPlugin();
        if (!plugin || typeof plugin.logoutYouTube !== 'function') return;
        ytSignOutBtn.disabled = true;
        try {
          await plugin.logoutYouTube();
          await refreshYouTubeAuthUi();
        } catch (_) {
          // Keep current state intact
        } finally {
          ytSignOutBtn.disabled = false;
        }
      });
    }

    $('btn-add-subject').addEventListener('click', () => openSubjectEdit(null));
    $('set-subjects-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit-subj]');
      if (btn) openSubjectEdit(btn.dataset.editSubj);
    });
    $('se-swatches').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-swatch]');
      if (!btn) return;
      selectedSwatchColor = btn.dataset.swatch;
      renderSwatches();
    });
    $('se-cancel').addEventListener('click', () => $('modal-subject-edit').classList.add('hidden'));
    $('se-save').addEventListener('click', async () => {
      const name = $('se-name').value.trim();
      if (!name) return;
      const id = $('se-id').value || `subj_${Date.now()}`;
      const targetMin = Math.max(0, parseInt($('se-target-min').value, 10) || 0);
      await FocusDB.put('subjects', { id, name, color: selectedSwatchColor, targetMin });
      await reloadAll();
      $('modal-subject-edit').classList.add('hidden');
      renderSettings();
      renderTimerStatic();
    });
    $('se-delete').addEventListener('click', async () => {
      const id = $('se-id').value;
      if (!id || state.subjects.length <= 1) return;
      await FocusDB.del('subjects', id);
      await reloadAll();
      $('modal-subject-edit').classList.add('hidden');
      renderSettings();
      renderTimerStatic();
    });

    $('btn-edit-tags-settings').addEventListener('click', openTagsEditor);
    $('te-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del-tag]');
      if (!btn) return;
      state.settings.breakTags.splice(parseInt(btn.dataset.delTag, 10), 1);
      await FocusDB.saveSettings(state.settings);
      renderTagsEditorList();
      renderSettings();
    });
    $('te-add').addEventListener('click', async () => {
      let val = $('te-input').value.trim();
      if (!val) return;
      if (!val.startsWith('#')) val = `#${val}`;
      if (!state.settings.breakTags.includes(val)) {
        state.settings.breakTags.push(val);
        await FocusDB.saveSettings(state.settings);
        renderTagsEditorList();
        renderSettings();
      }
      $('te-input').value = '';
    });
    $('te-close').addEventListener('click', () => {
      $('modal-tags-edit').classList.add('hidden');
      if (state.pendingBreak) openBreakLogModal(state.pendingBreak);
    });

    $('btn-export-json').addEventListener('click', triggerJsonExport);
    $('btn-import-json').addEventListener('click', () => $('input-import-file').click());
    $('input-import-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        await FocusDB.importAll(parsed);
        await reloadAll();
        applyTheme();
        if (window.FocusFonts) {
          await FocusFonts.refreshCustomFontsMeta();
          await FocusFonts.applyTypography(state.settings.typography, { onAfterApply: reflowAfterFontChange });
        }
        renderAll();
        alert('Backup restored.');
      } catch (err) {
        alert('Could not import file: ' + err.message);
      }
      e.target.value = '';
    });

    const forceBtn = $('btn-force-refresh');
    if (forceBtn) {
      forceBtn.addEventListener('click', async () => {
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.unregister()));
          }
        } catch (_) {}
        window.location.replace(`./index.html?refresh=${Date.now()}`);
      });
    }

    // Settings Hub card navigation
    const hubList = $('settings-hub-list');
    if (hubList) {
      hubList.addEventListener('click', (e) => {
        const card = e.target.closest('[data-settings-page]');
        if (!card) return;
        openSettingsPage(card.dataset.settingsPage);
      });
    }

    // Typography & Fonts controls
    const pairingsStrip = $('typo-pairings-strip');
    if (pairingsStrip) {
      pairingsStrip.addEventListener('click', async (e) => {
        const card = e.target.closest('[data-pairing-id]');
        if (!card || !window.FocusFonts) return;
        const pairing = (FocusFonts.PAIRINGS || []).find((p) => p.id === card.dataset.pairingId);
        if (!pairing) return;
        const cur = FocusFonts.normalizeTypography(state.settings.typography);
        const next = {
          ...cur,
          uiFontId: pairing.uiFontId,
          timerFontId: pairing.timerFontId,
          matchUiForTimer: false
        };
        await applyAndSaveTypography(next);
        showToast(`Applied ${pairing.name}`);
      });
    }

    const targetSwitch = $('typo-target-switch');
    if (targetSwitch) {
      targetSwitch.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-typo-target]');
        if (!btn) return;
        const nextTarget = btn.dataset.typoTarget === 'timer' ? 'timer' : 'ui';
        if (state.typoTarget === nextTarget) return;
        state.typoTarget = nextTarget;
        renderTypographySettings();
      });
    }

    const searchInput = $('typo-search-input');
    const searchClear = $('typo-search-clear');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        state.typoSearch = searchInput.value || '';
        if (searchClear) searchClear.classList.toggle('hidden', !state.typoSearch.length);
        const typo = FocusFonts.normalizeTypography(state.settings.typography);
        renderTypoGenrePills(typo);
        renderTypoFontGrid(typo);
      });
    }
    if (searchClear && searchInput) {
      searchClear.addEventListener('click', () => {
        state.typoSearch = '';
        searchInput.value = '';
        searchClear.classList.add('hidden');
        const typo = FocusFonts.normalizeTypography(state.settings.typography);
        renderTypoGenrePills(typo);
        renderTypoFontGrid(typo);
        searchInput.focus();
      });
    }

    const genrePills = $('typo-genre-pills');
    if (genrePills) {
      genrePills.addEventListener('click', (e) => {
        const pill = e.target.closest('[data-typo-genre]');
        if (!pill) return;
        state.typoGenre = pill.dataset.typoGenre;
        if (state.typoSearch) {
          state.typoSearch = '';
          if (searchInput) searchInput.value = '';
          if (searchClear) searchClear.classList.add('hidden');
        }
        const typo = FocusFonts.normalizeTypography(state.settings.typography);
        renderTypoGenrePills(typo);
        renderTypoFontGrid(typo);
      });
    }

    const fontGrid = $('typo-font-grid');
    if (fontGrid) {
      fontGrid.addEventListener('click', async (e) => {
        if (!window.FocusFonts) return;
        const favBtn = e.target.closest('[data-fav-font]');
        if (favBtn) {
          e.stopPropagation();
          const fid = favBtn.dataset.favFont;
          const cur = FocusFonts.normalizeTypography(state.settings.typography);
          const favSet = new Set(cur.favorites || []);
          const added = !favSet.has(fid);
          if (added) favSet.add(fid);
          else favSet.delete(fid);
          cur.favorites = Array.from(favSet);
          state.settings.typography = cur;
          await FocusDB.saveSettings(state.settings);
          renderTypoGenrePills(cur);
          renderTypoFontGrid(cur);
          return;
        }
        const selBtn = e.target.closest('[data-font-id]');
        if (!selBtn) return;
        const fontId = selBtn.dataset.fontId;
        const next = { ...FocusFonts.normalizeTypography(state.settings.typography) };
        if (state.typoTarget === 'timer') {
          next.matchUiForTimer = false;
          next.timerFontId = fontId;
        } else {
          next.uiFontId = fontId;
        }
        await applyAndSaveTypography(next);
      });
    }

    const matchToggle = $('typo-match-toggle');
    if (matchToggle) {
      matchToggle.addEventListener('click', async () => {
        if (!window.FocusFonts) return;
        const cur = FocusFonts.normalizeTypography(state.settings.typography);
        const next = { ...cur, matchUiForTimer: !cur.matchUiForTimer };
        await applyAndSaveTypography(next);
      });
    }

    const autoCalToggle = $('typo-autocal-toggle');
    if (autoCalToggle) {
      autoCalToggle.addEventListener('click', async () => {
        if (!window.FocusFonts) return;
        const cur = FocusFonts.normalizeTypography(state.settings.typography);
        const next = { ...cur, autoCalibrate: !cur.autoCalibrate };
        await applyAndSaveTypography(next);
      });
    }

    const bindTypoSlider = (id, key, toValue, formatLabel, valId) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => {
        syncSettingsSliderFill(el);
        const rawVal = toValue(el.value);
        const valEl = $(valId);
        if (valEl) valEl.textContent = formatLabel(rawVal);
        if (window.FocusFonts) {
          const cur = FocusFonts.normalizeTypography(state.settings.typography);
          cur[key] = rawVal;
          state.settings.typography = cur;
          document.documentElement.style.setProperty('--ui-font-scale', String(cur.uiScale));
          document.documentElement.style.setProperty('--timer-font-scale', String(cur.timerScale));
          document.documentElement.style.setProperty('--ui-letter-spacing', `${cur.letterSpacing}em`);
          reflowAfterFontChange();
        }
      });
      el.addEventListener('change', async () => {
        if (!window.FocusFonts) return;
        const cur = FocusFonts.normalizeTypography(state.settings.typography);
        cur[key] = toValue(el.value);
        await applyAndSaveTypography(cur, { skipRender: true });
      });
    };
    bindTypoSlider('typo-ui-scale', 'uiScale', (v) => (parseInt(v, 10) || 100) / 100, (v) => `${Math.round(v * 100)}%`, 'typo-ui-scale-val');
    bindTypoSlider('typo-timer-scale', 'timerScale', (v) => (parseInt(v, 10) || 100) / 100, (v) => `${Math.round(v * 100)}%`, 'typo-timer-scale-val');
    bindTypoSlider('typo-letter-spacing', 'letterSpacing', (v) => (parseInt(v, 10) || 0) / 100, (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}em`, 'typo-letter-spacing-val');

    const importBtn = $('typo-import-btn');
    const importInput = $('typo-import-input');
    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => importInput.click());
      importInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file || !window.FocusFonts) return;
        try {
          const rec = await FocusFonts.importFontFile(file);
          if (window.FocusDB && FocusDB.getStorageCounts) {
            state.storageCounts = await FocusDB.getStorageCounts().catch(() => state.storageCounts);
          }
          const next = { ...FocusFonts.normalizeTypography(state.settings.typography), uiFontId: rec.id };
          await applyAndSaveTypography(next);
          renderAboutCounts();
          showToast(`Imported font: ${rec.name}`);
        } catch (err) {
          showToast(err && err.message ? err.message : 'Invalid or corrupted font file.', 3000);
        }
      });
    }

    const customListEl = $('typo-custom-list');
    if (customListEl) {
      customListEl.addEventListener('click', async (e) => {
        const delBtn = e.target.closest('[data-del-custom-font]');
        if (!delBtn || !window.FocusFonts) return;
        const id = delBtn.dataset.delCustomFont;
        await FocusFonts.deleteCustomFont(id);
        if (window.FocusDB && FocusDB.getStorageCounts) {
          state.storageCounts = await FocusDB.getStorageCounts().catch(() => state.storageCounts);
        }
        const cur = FocusFonts.normalizeTypography(state.settings.typography);
        if (cur.uiFontId === id) cur.uiFontId = 'roboto';
        if (cur.timerFontId === id) cur.timerFontId = 'roboto';
        cur.favorites = (cur.favorites || []).filter((fid) => fid !== id);
        await applyAndSaveTypography(cur);
        renderAboutCounts();
        showToast('Custom font removed');
      });
    }

    const resetTypoBtn = $('typo-reset-btn');
    if (resetTypoBtn) {
      resetTypoBtn.addEventListener('click', async () => {
        if (!window.FocusFonts) return;
        const cur = FocusFonts.normalizeTypography(state.settings.typography);
        await applyAndSaveTypography({ ...FocusFonts.DEFAULT_TYPOGRAPHY, favorites: cur.favorites || [] });
        showToast('Typography reset to Roboto');
      });
    }
  }

  init();
})();

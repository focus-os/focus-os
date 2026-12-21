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

  let state = {
    view: 'events',
    prevView: 'events',
    eventTab: 'active',
    statsTab: 'day',
    settings: null,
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
    builtinFilter: 'all',   // 'all' | 'midnight' | 'chillhop' | 'classical' | 'world' | 'ambient'
    musicQuery: '',
    localTracksMeta: [],
    localAudioStatus: '',
    localAudioError: false,
    activeStream: null,     // { label, url, embedUrl }
    streamError: '',
    saveMixOpen: false,
    lastSavedSession: null, // { id, prevLastEnd }
    toastTimer: null,
    backupBannerDismissed: false,
    rafId: null,
    tickInterval: null
  };

  const $ = (id) => document.getElementById(id);

  // ---------- INIT ----------
  async function init() {
    if ('serviceWorker' in navigator) {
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

    await FocusDB.open();
    await reloadAll();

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
      FocusAudio.setMasterVolume(masterV);
      FocusAudio.setLayerVolume('music', mVol);
      FocusAudio.setLayerVolume('amb1', a1Vol);
      FocusAudio.setLayerVolume('amb2', a2Vol);
      FocusAudio.onChange(() => {
        updateSoundLabel();
        if (state.view === 'music' || isAudioModalOpen()) {
          renderMusicView();
        }
      });
      FocusAudio.onProgress((p) => {
        if (state.view === 'music' || isAudioModalOpen()) {
          updateMusicProgress(p);
        }
      });
      FocusAudio.setSkipHandler((delta) => skipMusicTrack(delta));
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

    initIconsAndControls();
    bindEvents();
    applyTheme();
    renderAll();
    startClockLoop();
  }

  async function reloadAll() {
    const [settings, subjects, events, sessions, breaks, localMeta] = await Promise.all([
      FocusDB.getSettings(),
      FocusDB.getAll('subjects'),
      FocusDB.getAll('events'),
      FocusDB.getAll('sessions'),
      FocusDB.getAll('breaks'),
      FocusDB.getLocalTrackMeta ? FocusDB.getLocalTrackMeta().catch(() => []) : Promise.resolve([])
    ]);
    state.settings = settings;
    state.subjects = subjects;
    state.events = events;
    state.sessions = sessions;
    state.breaks = breaks;
    state.localTracksMeta = Array.isArray(localMeta) ? localMeta : [];
    if (window.FocusAudio && FocusAudio.setLocalTrackMeta) {
      FocusAudio.setLocalTrackMeta(state.localTracksMeta);
    }

    if (!Array.isArray(state.settings.favoriteSounds)) {
      state.settings.favoriteSounds = [];
    }
    if (!Array.isArray(state.settings.savedMixes)) {
      state.settings.savedMixes = [];
    }
    if (!state.subjects.find((s) => s.id === state.settings.activeSubjectId) && state.subjects[0]) {
      state.settings.activeSubjectId = state.subjects[0].id;
    }
  }

  function initIconsAndControls() {
    $('btn-open-settings').innerHTML = FocusIcons.UI.gear;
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

    const oldIdx = MAIN_VIEWS.indexOf(state.view);
    const newIdx = MAIN_VIEWS.indexOf(viewName);
    const dirClass = (oldIdx !== -1 && newIdx !== -1)
      ? (newIdx > oldIdx ? 'slide-from-right' : 'slide-from-left')
      : null;

    if (viewName !== 'settings') state.prevView = viewName;
    if (isAudioModalOpen()) closeAudioModal();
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
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    $('btn-open-settings').classList.toggle('active', viewName === 'settings');

    window.scrollTo(0, 0);

    if (viewName === 'events') renderEvents();
    if (viewName === 'timer') renderTimerStatic();
    if (viewName === 'stats') renderStats();
    if (viewName === 'music') {
      ensureMusicCatalog();
      renderMusicView();
    }
    if (viewName === 'settings') renderSettings();
  }

  function bindSwipeNavigation() {
    let startX = 0, startY = 0, startT = 0, tracking = false;

    const hasOpenModal = () =>
      Boolean(state.focusEventId) ||
      Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));

    const isBlockedTarget = (el) => {
      if (!el) return false;
      if (el.closest('input, select, textarea, option, label')) return true;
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
      if (!MAIN_VIEWS.includes(state.view)) return;
      if (hasOpenModal()) return;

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
      if (e.touches.length !== 1) { tracking = false; return; }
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
      if (state.zenMode || !MAIN_VIEWS.includes(state.view) || hasOpenModal()) return;

      const t = e.changedTouches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const dt = Date.now() - startT;

      if (dt > 650) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.4) return;

      const minDist = dt < 220 ? 36 : 54;
      if (Math.abs(dx) < minDist) return;

      const curIdx = MAIN_VIEWS.indexOf(state.view);
      if (dx < 0 && curIdx < MAIN_VIEWS.length - 1) {
        switchView(MAIN_VIEWS[curIdx + 1]);
      } else if (dx > 0 && curIdx > 0) {
        switchView(MAIN_VIEWS[curIdx - 1]);
      }
    }, { passive: true });
  }

  // ---------- WAKE LOCK ----------
  async function setWakeLock(enable) {
    state.wakeRequested = enable;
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
      const rem = Math.max(0, ev.endTime - now);
      const d = Math.floor(rem / 86400000);
      const h = Math.floor((rem % 86400000) / 3600000);
      const m = Math.floor((rem % 3600000) / 60000);
      const s = Math.floor((rem % 60000) / 1000);

      const cdHtml = state.eventTab === 'active'
        ? `${String(d).padStart(2, '0')}<span class="unit">d</span>${String(h).padStart(2, '0')}<span class="unit">h</span>${String(m).padStart(2, '0')}<span class="unit">m</span>${String(s).padStart(2, '0')}<span class="unit">s</span>`
        : `Completed`;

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
          <div class="event-countdown tabular" data-cd-id="${ev.id}">${cdHtml}</div>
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
        const d = Math.floor(rem / 86400000);
        const h = Math.floor((rem % 86400000) / 3600000);
        const m = Math.floor((rem % 3600000) / 60000);
        const s = Math.floor((rem % 60000) / 1000);
        cdEl.innerHTML = `${String(d).padStart(2, '0')}<span class="unit">d</span>${String(h).padStart(2, '0')}<span class="unit">h</span>${String(m).padStart(2, '0')}<span class="unit">m</span>${String(s).padStart(2, '0')}<span class="unit">s</span>`;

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

    const unitsEl = $('ef-units');
    if (state.focusFormat === 0) {
      $('ef-digits').textContent = `${String(d).padStart(2, '0')} : ${String(h).padStart(2, '0')} : ${String(m).padStart(2, '0')} : ${String(s).padStart(2, '0')}`;
      unitsEl.innerHTML = '<span>DAYS</span><span>HRS</span><span>MIN</span><span>SEC</span>';
      unitsEl.classList.remove('hidden');
      $('ef-btn-format').textContent = 'Format: D:H:M:S';
    } else if (state.focusFormat === 1) {
      const totalH = Math.floor(rem / 3600000);
      $('ef-digits').textContent = `${totalH}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
      unitsEl.classList.add('hidden');
      $('ef-btn-format').textContent = 'Format: Total Hrs';
    } else {
      $('ef-digits').textContent = `${String(d).padStart(2, '0')}:${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
      unitsEl.classList.add('hidden');
      $('ef-btn-format').textContent = 'Format: Centisec';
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
    const isOn = (st.anyActive && !st.paused) || Boolean(state.activeStream);
    btn.textContent = `Sound: ${isOn ? 'On' : 'Off'}`;
    btn.classList.toggle('muted', !isOn);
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

    $('timer-btn-toggle').innerHTML = state.running ? FocusIcons.UI.pause : FocusIcons.UI.play;
    updateAwakeLabels();
    updateSoundLabel();
    updateTimerTick();
  }

  function updateTimerTick() {
    const now = Date.now();
    const { todaySec, subjectSec } = getTodayTotals();

    if (state.running) {
      const elapsedMs = Math.max(0, now - state.running.startTime);
      if (state.running.mode === 'pomodoro') {
        const remMs = state.running.targetMs - elapsedMs;
        if (remMs <= 0) {
          handlePomodoroComplete();
          return;
        }
        $('timer-state-label').textContent = state.running.pomoPhase === 'work' ? 'Focusing · Pomodoro' : 'Break · Pomodoro';
        $('timer-display').textContent = fmtHMS(Math.ceil(remMs / 1000));
      } else {
        $('timer-state-label').textContent = 'Focusing';
        $('timer-display').textContent = fmtHMS(elapsedMs / 1000);
      }
    } else {
      if (state.timerMode === 'pomodoro') {
        const mins = state.pomoPhase === 'work' ? state.settings.pomoWorkMin : state.settings.pomoBreakMin;
        $('timer-state-label').textContent = state.pomoPhase === 'work' ? 'Pomodoro Ready' : 'Break Ready';
        $('timer-display').textContent = fmtHMS(mins * 60);
      } else {
        $('timer-state-label').textContent = 'Ready';
        $('timer-display').textContent = '0:00:00';
      }
    }

    $('timer-subject-total').textContent = fmtHMS(subjectSec);
    $('timer-today-total').textContent = fmtHMS(todaySec);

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
    await stopCurrentSession(false);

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

    if (state.settings.keepAwake) setWakeLock(true);
    renderTimerStatic();
  }

  async function stopCurrentSession(updateLastEnd = true) {
    if (!state.running) return;
    const now = Date.now();
    const active = state.running;
    const durationMs = Math.max(0, now - active.startTime);

    state.running = null;
    localStorage.removeItem(ACTIVE_TIMER_KEY);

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

  // ---------- SOUNDSCAPES POPUP MODAL + DEDICATED MUSIC VIEW (v14 SHARED ROOT) ----------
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
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const durationSec = await probeAudioDuration(f);
        const cleanTitle = (f.name || 'Untitled Audio').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled Audio';
        const rec = {
          id: `local_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          title: cleanTitle.slice(0, 80),
          mimeType: f.type || 'audio/mpeg',
          size: f.size,
          durationSec,
          addedAt: Date.now() + i,
          blob: f
        };
        await FocusDB.putLocalTrack(rec);
        added++;
      } catch (_) {}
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
  }

  function closeAudioModal() {
    const modal = $('modal-audio');
    const viewMusic = $('view-music');
    const root = $('music-layout-root');
    if (modal) modal.classList.add('hidden');
    if (root && viewMusic && root.parentElement !== viewMusic) {
      viewMusic.appendChild(root);
    }
  }

  async function skipMusicTrack(delta) {
    if (!window.FocusAudio) return;
    if (FocusAudio.ensureCatalogLoaded && !FocusAudio.isCatalogLoaded()) {
      await FocusAudio.ensureCatalogLoaded();
    }
    const allMusic = FocusAudio.getAllTracks().filter((t) => t.layer === 'music');
    const favs = state.settings.favoriteSounds || [];
    const favMusic = allMusic.filter((t) => favs.includes(t.id));
    const localOnly = allMusic.filter((t) => t.local);
    let pool = allMusic;
    if (state.audioGenre === 'favorites' && favMusic.length > 0) pool = favMusic;
    else if (state.audioGenre === 'local' && localOnly.length > 0) pool = localOnly;
    else if (state.audioGenre === 'builtin' && state.builtinFilter !== 'all') {
      const filtered = allMusic.filter((t) => t.builtin && t.genre === state.builtinFilter);
      if (filtered.length > 0) pool = filtered;
    }
    if (pool.length === 0) return;
    const st = FocusAudio.getState();
    const idx = pool.findIndex((t) => t.id === st.musicId);
    const next = pool[(idx + delta + pool.length) % pool.length];
    if (next) FocusAudio.toggleTrack(next.id);
  }

  function fmtMinSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function updateMusicProgress(prog) {
    if (!window.FocusAudio) return;
    const p = prog || FocusAudio.getProgress();
    const fill = $('music-progress-fill');
    const track = $('music-progress-track');
    const curEl = $('music-time-cur');
    const durEl = $('music-time-dur');
    if (!fill || !track || !curEl || !durEl) return;
    const pct = Math.min(100, Math.max(0, p.pct || 0));
    fill.style.width = `${pct.toFixed(1)}%`;
    track.setAttribute('aria-valuenow', String(Math.round(pct)));
    curEl.textContent = fmtMinSec(p.currentTime);
    durEl.textContent = fmtMinSec(p.duration);
  }

  function buildAutoMixName(st) {
    const names = [st.musicId, st.amb1Id, st.amb2Id]
      .filter(Boolean)
      .map((id) => FocusAudio.getTrack(id)?.name)
      .filter(Boolean);
    return names.join(' + ') || 'Custom Mix';
  }

  function renderStreamPanel() {
    const errorEl = $('audio-stream-error');
    errorEl.textContent = state.streamError || '';
    errorEl.classList.toggle('hidden', !state.streamError);

    const urlInput = $('audio-stream-url');
    if (document.activeElement !== urlInput && !urlInput.value && state.settings.lastStreamUrl) {
      urlInput.value = state.settings.lastStreamUrl;
    }

    const frameWrap = $('audio-stream-frame-wrap');
    const iframe = $('audio-stream-iframe');
    const extBtn = $('audio-stream-open-ext');
    if (state.activeStream && state.activeStream.embedUrl) {
      frameWrap.classList.remove('hidden');
      $('audio-stream-active-label').textContent = state.activeStream.label || 'Stream active';
      if (extBtn) {
        if (state.activeStream.url) {
          extBtn.href = state.activeStream.url;
          extBtn.classList.remove('hidden');
        } else {
          extBtn.classList.add('hidden');
        }
      }
      if (iframe.dataset.src !== state.activeStream.embedUrl) {
        iframe.src = state.activeStream.embedUrl;
        iframe.dataset.src = state.activeStream.embedUrl;
      }
    } else {
      frameWrap.classList.add('hidden');
      if (extBtn) extBtn.classList.add('hidden');
      if (iframe.dataset.src) {
        iframe.src = 'about:blank';
        iframe.removeAttribute('src');
        delete iframe.dataset.src;
      }
    }

    $('audio-stream-presets').innerHTML = FocusAudio.STREAM_PRESETS.map((p) => {
      const isActive = state.activeStream && state.activeStream.embedUrl === p.embedUrl;
      return `
        <div class="audio-stream-preset-row">
          <button class="audio-stream-preset-btn ${isActive ? 'active' : ''}" data-stream-preset="${p.id}">
            <span class="audio-play-dot"></span>
            <div class="audio-track-text">
              <div class="audio-track-name">${escapeHtml(p.name)}</div>
              <div class="audio-track-sub">${escapeHtml(p.sub)}</div>
            </div>
          </button>
          <a class="audio-stream-ext-link" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">Open ↗</a>
        </div>
      `;
    }).join('');
  }

  function renderMixRow(slot, trk, rendering, vol) {
    const row = $(`mix-${slot}-row`);
    const pct = Math.round(vol * 100);
    row.classList.toggle('hidden', !trk);
    if (!trk) return;
    $(`mix-${slot}-name`).textContent = rendering ? 'Loading...' : trk.name;
    $(`audio-${slot}-vol`).value = pct;
    $(`audio-${slot}-pct`).textContent = `${pct}%`;
  }

  function renderMusicTrackRow(t, st, favs, showBadge) {
    const isRowPlaying = (t.id === st.musicId || t.id === st.amb1Id || t.id === st.amb2Id) && !st.paused;
    const isRendering = (t.id === st.musicId && st.musicRendering)
      || (t.id === st.amb1Id && st.amb1Rendering)
      || (t.id === st.amb2Id && st.amb2Rendering);
    const isFav = favs.includes(t.id);
    const badgeLabel = t.local ? 'Local' : (t.layer === 'music' ? 'Music' : 'Nature');
    const badge = showBadge ? `<span class="audio-layer-badge">${badgeLabel}</span>` : '';

    let offlineBtn = '';
    if (t.layer === 'music' && t.src && !t.local) {
      const cached = FocusAudio.isCached(t.id);
      const caching = FocusAudio.isCaching(t.id);
      const cls = caching ? 'caching' : (cached ? 'cached' : '');
      const label = caching ? '...' : (cached ? 'Saved' : 'Offline');
      offlineBtn = `<button class="audio-offline-btn ${cls}" data-offline-track="${t.id}" title="${cached ? 'Saved offline — tap to remove' : 'Save for offline playback'}">${label}</button>`;
    }

    const delBtn = t.local
      ? `<button class="tiny-icon-btn" data-delete-local="${escapeHtml(t.id)}" aria-label="Remove local track">×</button>`
      : '';

    const loadMsg = t.local ? 'Loading local file...' : (t.layer === 'music' ? 'Loading studio loop...' : 'Preparing nature loop...');
    return `
      <div class="audio-track-row ${isRowPlaying ? 'playing' : ''} ${isRendering ? 'rendering' : ''}">
        <button class="audio-track-main" data-play-track="${escapeHtml(t.id)}">
          <span class="audio-play-dot"></span>
          <div class="audio-track-text">
            <div class="audio-track-name">${escapeHtml(t.name)}${badge}</div>
            <div class="audio-track-sub">${isRendering ? loadMsg : escapeHtml(t.sub)}</div>
          </div>
        </button>
        <div class="audio-track-actions">
          ${offlineBtn}
          <button class="audio-star-btn ${isFav ? 'starred' : ''}" data-star-track="${escapeHtml(t.id)}" aria-label="Favorite">${isFav ? '★' : '☆'}</button>
          ${delBtn}
        </div>
      </div>
    `;
  }

  function renderMusicView() {
    if (!window.FocusAudio) return;
    const st = FocusAudio.getState();
    const mTrk = st.musicId ? FocusAudio.getTrack(st.musicId) : null;
    const a1Trk = st.amb1Id ? FocusAudio.getTrack(st.amb1Id) : null;
    const a2Trk = st.amb2Id ? FocusAudio.getTrack(st.amb2Id) : null;
    const ambTrks = [a1Trk, a2Trk].filter(Boolean);
    const favs = state.settings.favoriteSounds || [];
    const savedMixes = state.settings.savedMixes || [];
    const allTracks = FocusAudio.getAllTracks();
    const builtinTracks = FocusAudio.getBuiltinTracks();
    const natureTracks = FocusAudio.TRACKS.filter((t) => t.genre === 'nature');
    const localTracks = FocusAudio.localTracks || [];

    // Now Playing Header
    if (st.error) {
      $('audio-now-playing').textContent = st.error;
    } else if (st.anyRendering) {
      $('audio-now-playing').textContent = 'Loading...';
    } else if (st.paused && st.anyActive) {
      $('audio-now-playing').textContent = 'Paused';
    } else if (st.anyActive) {
      $('audio-now-playing').textContent = st.activeCount >= 2 ? `Playing · ${st.activeCount} layers` : 'Playing';
    } else if (state.activeStream) {
      $('audio-now-playing').textContent = 'Stream live';
    } else {
      $('audio-now-playing').textContent = 'Off';
    }

    const primaryTrk = mTrk || a1Trk || a2Trk;
    if (primaryTrk) {
      const genreName = primaryTrk.local ? 'Local' : (FocusAudio.getGenre(primaryTrk.genre)?.name || 'Study Audio');
      const ambSuffix = (mTrk && ambTrks.length > 0)
        ? ` · +${ambTrks.map((t) => t.name).join(' + ')}`
        : (!mTrk && ambTrks.length > 1 ? ` · +${ambTrks[1].name}` : '');
      $('music-np-genre').textContent = `${genreName}${ambSuffix}`;
      $('music-np-title').textContent = primaryTrk.name;
      $('music-np-sub').textContent = st.anyRendering ? 'Loading seamless audio loop...' : primaryTrk.sub;
    } else if (state.activeStream) {
      $('music-np-genre').textContent = 'Stream';
      $('music-np-title').textContent = state.activeStream.label || 'Live Study Stream';
      $('music-np-sub').textContent = 'Local Rain & Noise layers can play underneath.';
    } else {
      $('music-np-genre').textContent = 'Study Audio';
      $('music-np-title').textContent = 'Nothing playing';
      $('music-np-sub').textContent = 'Select a track, local file, or ambient layer';
    }

    const playBtn = $('music-btn-playpause');
    const isPlaying = st.anyActive && !st.paused;
    playBtn.innerHTML = isPlaying ? FocusIcons.UI.pause : FocusIcons.UI.play;
    playBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');

    const masterPct = Math.round((st.masterVol ?? 1) * 100);
    $('music-master-vol').value = masterPct;
    $('music-master-pct').textContent = `${masterPct}%`;
    updateMusicProgress();

    // Active Mix strip (1 music + up to 2 ambient layers)
    $('mix-count-label').textContent = st.activeCount > 0 ? `(${st.activeCount}/3)` : '';
    $('mix-empty-hint').classList.toggle('hidden', st.activeCount > 0);
    renderMixRow('music', mTrk, st.musicRendering, st.musicVol);
    renderMixRow('amb1', a1Trk, st.amb1Rendering, st.amb1Vol);
    renderMixRow('amb2', a2Trk, st.amb2Rendering, st.amb2Vol);

    const canSaveMix = st.activeCount >= 2;
    $('audio-btn-save-mix').classList.toggle('hidden', !canSaveMix || state.saveMixOpen);
    $('audio-save-mix-row').classList.toggle('hidden', !canSaveMix || !state.saveMixOpen);
    $('audio-btn-stop').classList.toggle('hidden', !st.anyActive && !state.activeStream);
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
    const topTabs = [
      { id: 'favorites', label: `★ Favorites (${favTotal})` },
      { id: 'builtin',   label: `Built-in (${builtinTracks.length})` },
      { id: 'nature',    label: `Nature & Noise (${natureTracks.length})` },
      { id: 'local',     label: `Local (${localTracks.length})` },
      { id: 'stream',    label: `Stream (${FocusAudio.STREAM_PRESETS.length})` }
    ];
    $('audio-genres').innerHTML = topTabs.map((tab) =>
      `<button class="audio-genre-tab ${!query && state.audioGenre === tab.id ? 'active' : ''}" data-agenre="${tab.id}">${escapeHtml(tab.label)}</button>`
    ).join('');

    const isBuiltinTab = !query && state.audioGenre === 'builtin';
    const isLocalTab = !query && state.audioGenre === 'local';
    const isStreamTab = !query && state.audioGenre === 'stream';

    const subfiltersEl = $('music-builtin-subfilters');
    const listEl = $('audio-track-list');
    const localEl = $('audio-local-panel');
    const streamEl = $('audio-stream-panel');

    subfiltersEl.classList.toggle('hidden', !isBuiltinTab);
    listEl.classList.toggle('hidden', isLocalTab || isStreamTab);
    localEl.classList.toggle('hidden', !isLocalTab);
    streamEl.classList.toggle('hidden', !isStreamTab);

    if (isStreamTab) {
      renderStreamPanel();
      return;
    }

    if (isLocalTab) {
      const statusEl = $('local-audio-status');
      statusEl.textContent = state.localAudioStatus || '';
      statusEl.classList.toggle('hidden', !state.localAudioStatus);
      statusEl.classList.toggle('error', Boolean(state.localAudioError));

      const localListEl = $('local-track-list');
      if (localTracks.length === 0) {
        localListEl.innerHTML = `<div class="empty-state" style="padding:28px 8px">No on-device audio yet.<br/>Tap <strong>+ Import Audio</strong> to play MP3, M4A, Opus, or WAV offline.</div>`;
      } else {
        localListEl.innerHTML = localTracks.map((t) => renderMusicTrackRow(t, st, favs, false)).join('');
      }
      return;
    }

    // Global search across built-in, nature, and local tracks
    if (query) {
      const matches = allTracks.filter((t) => {
        const gName = FocusAudio.getGenre(t.genre)?.name || '';
        const tags = Array.isArray(t.tags) ? t.tags.join(' ') : '';
        return `${t.name} ${t.sub} ${gName} ${tags}`.toLowerCase().includes(query);
      });
      if (matches.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">No tracks match "${escapeHtml(state.musicQuery)}".</div>`;
        return;
      }
      listEl.innerHTML = matches.map((t) => renderMusicTrackRow(t, st, favs, true)).join('');
      return;
    }

    if (isBuiltinTab) {
      const builtinGenres = FocusAudio.GENRES.filter((g) => g.builtin);
      const subBtns = [
        { id: 'all', name: 'All', count: builtinTracks.length },
        ...builtinGenres.map((g) => ({
          id: g.id,
          name: g.name,
          count: builtinTracks.filter((t) => t.genre === g.id).length
        })).filter((g) => g.count > 0 || !FocusAudio.isCatalogLoaded())
      ];
      subfiltersEl.innerHTML = subBtns.map((sb) =>
        `<button class="music-subfilter-btn ${state.builtinFilter === sb.id ? 'active' : ''}" data-builtin-filter="${sb.id}">${escapeHtml(sb.name)} (${sb.count})</button>`
      ).join('');

      if (!FocusAudio.isCatalogLoaded()) {
        const catErr = FocusAudio.getCatalogError ? FocusAudio.getCatalogError() : '';
        if (catErr) {
          listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">${escapeHtml(catErr)}<br/><button class="hairline-btn" style="margin-top:12px" data-retry-catalog="1">Retry</button></div>`;
        } else {
          listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">Loading built-in track catalog...</div>`;
        }
        return;
      }

      const shown = state.builtinFilter === 'all'
        ? builtinTracks
        : builtinTracks.filter((t) => t.genre === state.builtinFilter);
      listEl.innerHTML = shown.map((t) => renderMusicTrackRow(t, st, favs, state.builtinFilter === 'all')).join('');
      return;
    }

    if (state.audioGenre === 'favorites') {
      const favTracks = allTracks.filter((t) => favs.includes(t.id));
      if (savedMixes.length === 0 && favTracks.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:32px 8px">Star any track (☆) or layer 2+ sounds and tap Save Mix.</div>`;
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
            <div class="audio-track-row audio-mix-saved-row ${isMatch && !st.paused ? 'playing' : ''}">
              <button class="audio-track-main" data-play-mix="${escapeHtml(mix.id)}">
                <span class="audio-play-dot"></span>
                <div class="audio-track-text">
                  <div class="audio-track-name">${escapeHtml(mix.name)}<span class="audio-layer-badge">Mix</span></div>
                  <div class="audio-track-sub">${escapeHtml(parts.join(' · '))}</div>
                </div>
              </button>
              <button class="tiny-icon-btn" data-delete-mix="${escapeHtml(mix.id)}" aria-label="Delete mix">×</button>
            </div>
          `;
        }).join('');
      }
      if (favTracks.length > 0) {
        if (savedMixes.length > 0) {
          html += `<div class="audio-fav-section-label">STARRED TRACKS (${favTracks.length})</div>`;
        }
        html += favTracks.map((t) => renderMusicTrackRow(t, st, favs, true)).join('');
      }
      listEl.innerHTML = html;
      return;
    }

    listEl.innerHTML = natureTracks.map((t) => renderMusicTrackRow(t, st, favs, false)).join('');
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
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focus-os-backup-${FocusDB.getStudyDateKey(Date.now(), state.settings.dayResetHour)}.json`;
    a.click();
    URL.revokeObjectURL(url);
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

  // ---------- SETTINGS ----------
  function renderSettings() {
    $('set-reset-hour').value = state.settings.dayResetHour;
    $('set-monochrome').textContent = state.settings.monochrome ? 'Pure Monochrome' : 'Subject Colors';
    $('set-keep-awake').textContent = state.settings.keepAwake ? 'On' : 'Off';
    $('set-daily-goal').value = Number(state.settings.dailyGoalHours) || 0;
    $('set-streak-min').value = Number(state.settings.streakMinMin) || 30;
    $('set-pomo-work').value = state.settings.pomoWorkMin;
    $('set-pomo-break').value = state.settings.pomoBreakMin;
    $('set-break-min').value = state.settings.breakMinSec;
    $('set-storage-status').textContent = fmtBackupAge(state.settings.lastBackupAt);

    $('set-subjects-list').innerHTML = state.subjects.map((s) => `
      <div class="settings-row">
        <div class="picker-row-left">
          <span class="subject-dot" style="background:${s.color}"></span>
          <span class="settings-key">${escapeHtml(s.name)}</span>
          ${s.targetMin > 0 ? `<span class="muted-xs">(${s.targetMin}m/d)</span>` : ''}
        </div>
        <button class="text-action muted" data-edit-subj="${s.id}">Edit</button>
      </div>
    `).join('');

    $('set-tags-preview').innerHTML = state.settings.breakTags
      .map((t) => `<span>${escapeHtml(t)}</span>`).join('');

    const curLineCol = (state.settings.stepLineColor || '#FF6B1A').toUpperCase();
    const stepWrap = $('set-step-colors');
    if (stepWrap) {
      stepWrap.innerHTML = STEP_LINE_COLORS.map((c) => `
        <button class="line-swatch ${c.toUpperCase() === curLineCol ? 'selected' : ''}" data-step-col="${c}" style="background:${c}" aria-label="Line color ${c}"></button>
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
          <button class="studycon-option ${p.id === curPack ? 'selected' : ''}" data-studycon-pack="${p.id}">
            <div class="studycon-thumb">${FocusIcons.renderStudyIcon(0, p.id, previewStage)}</div>
            <span class="studycon-name">${escapeHtml(p.name)}</span>
          </button>
        `;
      }).join('');
    }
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
    }, 1000);
  }

  function renderAll() {
    renderEvents();
    renderTimerStatic();
    renderStats();
    renderSettings();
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
    $('btn-open-settings').addEventListener('click', () => {
      switchView(state.view === 'settings' ? state.prevView : 'settings');
    });
    $('btn-settings-back').addEventListener('click', () => switchView(state.prevView));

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
    $('timer-btn-sound').addEventListener('click', openAudioModal);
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
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isAudioModalOpen()) closeAudioModal();
    });

    // Dedicated Music tab Now Playing controls
    $('music-btn-prev').addEventListener('click', () => skipMusicTrack(-1));
    $('music-btn-next').addEventListener('click', () => skipMusicTrack(1));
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
        const firstLocal = state.audioGenre === 'local' ? allMusic.find((t) => t.local) : null;
        const starter = firstLocal || firstFavMusic || allMusic[0];
        if (starter) FocusAudio.toggleTrack(starter.id);
        return;
      }
      if (st.paused) FocusAudio.resume();
      else FocusAudio.pause();
    });

    // Hairline playback progress seek
    $('music-progress-track').addEventListener('click', (e) => {
      if (!window.FocusAudio) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (e.clientX - rect.left) / rect.width;
      FocusAudio.seekPct(ratio);
    });

    // Master volume slider (scales all 3 layers smoothly)
    $('music-master-vol').addEventListener('input', (e) => {
      const v = Number(e.target.value) / 100;
      if (window.FocusAudio) FocusAudio.setMasterVolume(v);
      $('music-master-pct').textContent = `${e.target.value}%`;
    });
    $('music-master-vol').addEventListener('change', async (e) => {
      state.settings.masterVolume = Number(e.target.value) / 100;
      await FocusDB.saveSettings(state.settings);
    });

    // Library search / filter (100-track ready)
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
    });

    $('music-builtin-subfilters').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-builtin-filter]');
      if (!btn) return;
      state.builtinFilter = btn.dataset.builtinFilter;
      renderMusicView();
    });

    // Private on-device Local audio import
    $('local-audio-import-btn').addEventListener('click', () => {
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

    const handleTrackListClick = async (e) => {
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

      const delLocalBtn = e.target.closest('[data-delete-local]');
      if (delLocalBtn) {
        const lid = delLocalBtn.dataset.deleteLocal;
        if (window.FocusAudio) {
          const st = FocusAudio.getState();
          if (st.musicId === lid) FocusAudio.stopLayer('music');
        }
        if (FocusDB.delLocalTrack) await FocusDB.delLocalTrack(lid);
        const favs = state.settings.favoriteSounds || [];
        const fIdx = favs.indexOf(lid);
        if (fIdx >= 0) {
          favs.splice(fIdx, 1);
          state.settings.favoriteSounds = favs;
          await FocusDB.saveSettings(state.settings);
        }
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
          // Auto-cache starred built-in music tracks into focus-os-audio-v1 for offline study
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
        FocusAudio.toggleTrack(playBtn.dataset.playTrack);
      }
    };
    $('audio-track-list').addEventListener('click', handleTrackListClick);
    $('local-track-list').addEventListener('click', handleTrackListClick);

    // 3-Layer volume sliders & clear buttons
    const bindMixSlider = (slot, settingKey) => {
      const slider = $(`audio-${slot}-vol`);
      const pctEl = $(`audio-${slot}-pct`);
      const clearBtn = $(`mix-${slot}-clear`);
      slider.addEventListener('input', (e) => {
        const v = Number(e.target.value) / 100;
        if (window.FocusAudio) FocusAudio.setLayerVolume(slot, v);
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
    bindMixSlider('music', 'musicVolume');
    bindMixSlider('amb1', 'ambienceVolume');
    bindMixSlider('amb2', 'ambienceVolume2');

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

    // Opt-in Stream tab bindings
    const loadStreamUrl = async (rawUrl) => {
      if (!window.FocusAudio) return;
      const parsed = FocusAudio.parseStreamUrl(rawUrl);
      if (!parsed) {
        state.streamError = 'Enter a valid YouTube or YouTube Music URL.';
        renderStreamPanel();
        return;
      }
      state.streamError = '';
      state.activeStream = parsed;
      state.settings.lastStreamUrl = rawUrl.trim();
      await FocusDB.saveSettings(state.settings);
      updateSoundLabel();
      renderMusicView();
    };
    $('audio-stream-load').addEventListener('click', () => {
      loadStreamUrl($('audio-stream-url').value);
    });
    $('audio-stream-url').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadStreamUrl($('audio-stream-url').value);
      }
    });
    $('audio-stream-presets').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-stream-preset]');
      if (!btn || !window.FocusAudio) return;
      const preset = FocusAudio.STREAM_PRESETS.find((p) => p.id === btn.dataset.streamPreset);
      if (!preset) return;
      state.streamError = '';
      state.activeStream = { label: preset.name, url: preset.url, embedUrl: preset.embedUrl };
      $('audio-stream-url').value = preset.url;
      state.settings.lastStreamUrl = preset.url;
      await FocusDB.saveSettings(state.settings);
      updateSoundLabel();
      renderMusicView();
    });
    $('audio-stream-stop').addEventListener('click', () => {
      state.activeStream = null;
      state.streamError = '';
      updateSoundLabel();
      renderMusicView();
    });

    $('audio-btn-stop').addEventListener('click', () => {
      if (window.FocusAudio) FocusAudio.stopAll();
      state.activeStream = null;
      state.saveMixOpen = false;
      updateSoundLabel();
      renderMusicView();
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
  }

  init();
})();

// Focus OS v20 — Pure Playback Queue & Fisher-Yates Shuffle Engine
// Works in both Browser (window.FocusQueue) and Node (module.exports) for unit testing.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FocusQueue = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, () => {
  const VALID_LOOP_MODES = ['off', 'all', 'one'];

  function normalizeLoopMode(mode) {
    return VALID_LOOP_MODES.includes(mode) ? mode : 'off';
  }

  function sameItem(a, b) {
    if (!a || !b) return false;
    return a.id === b.id && a.source === b.source;
  }

  function normalizeItem(it) {
    if (!it || !it.id) return null;
    const source = it.source === 'local' || it.local ? 'local' : 'builtin';
    return { source, id: String(it.id) };
  }

  function fisherYatesShuffle(arr, rng = Math.random) {
    const out = Array.isArray(arr) ? arr.slice() : [];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  // Ensures the first item of a reshuffled queue does not equal `avoidItem` when 2+ items exist.
  function reshuffleAvoidingFirst(items, avoidItem, rng = Math.random) {
    const shuffled = fisherYatesShuffle(items, rng);
    if (shuffled.length > 1 && avoidItem && sameItem(shuffled[0], avoidItem)) {
      const swapIdx = 1 + Math.floor(rng() * (shuffled.length - 1));
      const tmp = shuffled[0];
      shuffled[0] = shuffled[swapIdx];
      shuffled[swapIdx] = tmp;
    }
    return shuffled;
  }

  function createEmptyQueue(opts = {}) {
    return {
      scope: opts.scope || 'single',
      playlistId: opts.playlistId || null,
      baseOrder: [],
      playOrder: [],
      currentIndex: -1,
      shuffle: Boolean(opts.shuffle),
      loopMode: normalizeLoopMode(opts.loopMode)
    };
  }

  function buildQueue({
    scope = 'single',
    playlistId = null,
    items = [],
    shuffle = false,
    loopMode = 'off',
    startTrackId = null,
    startIndex = -1,
    rng = Math.random
  } = {}) {
    const baseOrder = [];
    const seen = new Set();
    for (const raw of items || []) {
      const norm = normalizeItem(raw);
      if (!norm) continue;
      const key = `${norm.source}:${norm.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      baseOrder.push(norm);
    }

    const q = {
      scope,
      playlistId: playlistId || null,
      baseOrder,
      playOrder: [],
      currentIndex: -1,
      shuffle: Boolean(shuffle),
      loopMode: normalizeLoopMode(loopMode)
    };

    if (baseOrder.length === 0) return q;

    let anchorIdx = -1;
    if (startTrackId) {
      anchorIdx = baseOrder.findIndex((it) => it.id === String(startTrackId));
    }
    if (anchorIdx < 0 && Number.isInteger(startIndex) && startIndex >= 0 && startIndex < baseOrder.length) {
      anchorIdx = startIndex;
    }

    if (q.shuffle) {
      if (anchorIdx >= 0) {
        const anchor = baseOrder[anchorIdx];
        const rest = baseOrder.filter((_, i) => i !== anchorIdx);
        q.playOrder = [anchor, ...fisherYatesShuffle(rest, rng)];
        q.currentIndex = 0;
      } else {
        q.playOrder = fisherYatesShuffle(baseOrder, rng);
        q.currentIndex = 0;
      }
    } else {
      q.playOrder = baseOrder.slice();
      q.currentIndex = anchorIdx >= 0 ? anchorIdx : 0;
    }

    return q;
  }

  function toggleShuffle(queue, nextShuffle, rng = Math.random) {
    if (!queue) return createEmptyQueue({ shuffle: nextShuffle });
    const enable = Boolean(nextShuffle);
    const curItem = (queue.currentIndex >= 0 && queue.currentIndex < queue.playOrder.length)
      ? queue.playOrder[queue.currentIndex]
      : null;

    queue.shuffle = enable;

    if (queue.baseOrder.length === 0) {
      queue.playOrder = [];
      queue.currentIndex = -1;
      return queue;
    }

    if (enable) {
      if (curItem) {
        const rest = queue.baseOrder.filter((it) => !sameItem(it, curItem));
        const anchor = queue.baseOrder.find((it) => sameItem(it, curItem)) || curItem;
        queue.playOrder = [anchor, ...fisherYatesShuffle(rest, rng)];
        queue.currentIndex = 0;
      } else {
        queue.playOrder = fisherYatesShuffle(queue.baseOrder, rng);
        queue.currentIndex = 0;
      }
    } else {
      queue.playOrder = queue.baseOrder.slice();
      if (curItem) {
        const restoredIdx = queue.baseOrder.findIndex((it) => sameItem(it, curItem));
        queue.currentIndex = restoredIdx >= 0 ? restoredIdx : 0;
      } else {
        queue.currentIndex = 0;
      }
    }
    return queue;
  }

  function setLoopMode(queue, mode) {
    if (!queue) return createEmptyQueue({ loopMode: mode });
    queue.loopMode = normalizeLoopMode(mode);
    return queue;
  }

  function cycleLoopMode(currentMode) {
    const m = normalizeLoopMode(currentMode);
    if (m === 'off') return 'all';
    if (m === 'all') return 'one';
    return 'off';
  }

  function getCurrentItem(queue) {
    if (!queue || queue.currentIndex < 0 || queue.currentIndex >= queue.playOrder.length) {
      return null;
    }
    return queue.playOrder[queue.currentIndex];
  }

  function syncCurrentTrack(queue, trackId) {
    if (!queue || !trackId) return -1;
    const idx = queue.playOrder.findIndex((it) => it.id === String(trackId));
    if (idx >= 0) queue.currentIndex = idx;
    return idx;
  }

  /**
   * Advances queue position on manual NEXT (`isAutoEnd: false`) or natural track completion (`isAutoEnd: true`).
   * Mutates `queue.currentIndex` (and `queue.playOrder` when reshuffling on loop-all wraparound) if advancing.
   */
  function advanceNext(queue, { isAutoEnd = false, rng = Math.random } = {}) {
    if (!queue || queue.playOrder.length === 0) {
      return { index: -1, item: null, reshuffled: false, repeat: false, stop: true };
    }

    if (isAutoEnd && queue.loopMode === 'one') {
      const idx = Math.max(0, queue.currentIndex);
      queue.currentIndex = idx;
      return { index: idx, item: queue.playOrder[idx], reshuffled: false, repeat: true, stop: false };
    }

    if (queue.currentIndex < queue.playOrder.length - 1) {
      queue.currentIndex = queue.currentIndex + 1;
      return {
        index: queue.currentIndex,
        item: queue.playOrder[queue.currentIndex],
        reshuffled: false,
        repeat: false,
        stop: false
      };
    }

    // At the last track in playOrder
    if (queue.loopMode === 'all') {
      const lastItem = queue.playOrder[queue.currentIndex];
      let reshuffled = false;
      if (queue.shuffle && queue.playOrder.length > 1) {
        queue.playOrder = reshuffleAvoidingFirst(queue.baseOrder, lastItem, rng);
        reshuffled = true;
      }
      queue.currentIndex = 0;
      return {
        index: 0,
        item: queue.playOrder[0],
        reshuffled,
        repeat: false,
        stop: false
      };
    }

    // Manual NEXT while in loopMode === 'one' must not trap the user at the final track
    if (!isAutoEnd && queue.loopMode === 'one') {
      queue.currentIndex = 0;
      return {
        index: 0,
        item: queue.playOrder[0],
        reshuffled: false,
        repeat: false,
        stop: false
      };
    }

    // loopMode === 'off': stop cleanly after the final track
    return { index: -1, item: null, reshuffled: false, repeat: false, stop: true };
  }

  /**
   * Steps backward on PREV (restarts current track when elapsedSec > 4s).
   */
  function stepPrev(queue, { elapsedSec = 0 } = {}) {
    if (!queue || queue.playOrder.length === 0) {
      return { index: -1, item: null, restart: false };
    }
    if (elapsedSec > 4) {
      const idx = Math.max(0, queue.currentIndex);
      return { index: idx, item: queue.playOrder[idx], restart: true };
    }
    if (queue.currentIndex > 0) {
      queue.currentIndex = queue.currentIndex - 1;
      return { index: queue.currentIndex, item: queue.playOrder[queue.currentIndex], restart: false };
    }
    if (queue.loopMode === 'all') {
      queue.currentIndex = queue.playOrder.length - 1;
      return { index: queue.currentIndex, item: queue.playOrder[queue.currentIndex], restart: false };
    }
    queue.currentIndex = 0;
    return { index: 0, item: queue.playOrder[0], restart: true };
  }

  const VALID_SORT_MODES = ['custom', 'name-asc', 'name-desc', 'duration-asc', 'duration-desc', 'recent', 'artist'];
  const SWIPE_TABS = ['events', 'timer', 'stats', 'music', 'settings'];

  function normalizeSortMode(mode, allowArtist = false) {
    const m = typeof mode === 'string' ? mode : 'custom';
    if (!VALID_SORT_MODES.includes(m)) return 'custom';
    if (m === 'artist' && !allowArtist) return 'custom';
    return m;
  }

  function naturalCompare(a, b) {
    return String(a ?? '').localeCompare(String(b ?? ''), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  }

  function moveArrayItem(arr, fromIndex, toIndex) {
    const out = Array.isArray(arr) ? arr.slice() : [];
    if (out.length < 2) return out;
    const from = Math.max(0, Math.min(out.length - 1, Number(fromIndex)));
    const to = Math.max(0, Math.min(out.length - 1, Number(toIndex)));
    if (from === to) return out;
    const [item] = out.splice(from, 1);
    out.splice(to, 0, item);
    return out;
  }

  function sortItems(items, opts = {}) {
    const list = Array.isArray(items) ? items.slice() : [];
    if (list.length < 2) return list;

    const sortMode = normalizeSortMode(opts.sortMode, true);
    const customOrder = Array.isArray(opts.customOrder) ? opts.customOrder.map(String) : [];
    const getId = opts.getId || ((x) => (x && x.id != null ? String(x.id) : ''));
    const getTitle = opts.getTitle || ((x) => (x && (x.name || x.title)) || '');
    const getDuration = opts.getDuration || ((x) => Number(x && x.durationSec) || 0);
    const getRecent = opts.getRecent || ((x) => Number(x && (x.addedAt || x.updatedAt)) || 0);
    const getArtist = opts.getArtist || ((x) => (x && (x.artist || x.uploader || '')) || '');

    // Preserve original index for stable tie-breaking
    const indexed = list.map((item, idx) => ({ item, idx }));

    if (sortMode === 'custom') {
      if (customOrder.length === 0) return list;
      const rank = new Map();
      customOrder.forEach((id, i) => {
        if (!rank.has(id)) rank.set(id, i);
      });
      indexed.sort((a, b) => {
        const ra = rank.has(getId(a.item)) ? rank.get(getId(a.item)) : Number.MAX_SAFE_INTEGER;
        const rb = rank.has(getId(b.item)) ? rank.get(getId(b.item)) : Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return a.idx - b.idx;
      });
      return indexed.map((x) => x.item);
    }

    indexed.sort((a, b) => {
      if (sortMode === 'name-asc') {
        const c = naturalCompare(getTitle(a.item), getTitle(b.item));
        return c !== 0 ? c : a.idx - b.idx;
      }
      if (sortMode === 'name-desc') {
        const c = naturalCompare(getTitle(b.item), getTitle(a.item));
        return c !== 0 ? c : a.idx - b.idx;
      }
      if (sortMode === 'duration-asc') {
        const da = getDuration(a.item);
        const db = getDuration(b.item);
        const va = da > 0 ? da : Number.POSITIVE_INFINITY;
        const vb = db > 0 ? db : Number.POSITIVE_INFINITY;
        if (va !== vb) return va - vb;
        const c = naturalCompare(getTitle(a.item), getTitle(b.item));
        return c !== 0 ? c : a.idx - b.idx;
      }
      if (sortMode === 'duration-desc') {
        const da = getDuration(a.item);
        const db = getDuration(b.item);
        if (da !== db) return db - da;
        const c = naturalCompare(getTitle(a.item), getTitle(b.item));
        return c !== 0 ? c : a.idx - b.idx;
      }
      if (sortMode === 'recent') {
        const ra = getRecent(a.item);
        const rb = getRecent(b.item);
        if (ra !== rb) return rb - ra;
        return a.idx - b.idx;
      }
      if (sortMode === 'artist') {
        const c = naturalCompare(getArtist(a.item), getArtist(b.item));
        if (c !== 0) return c;
        const t = naturalCompare(getTitle(a.item), getTitle(b.item));
        return t !== 0 ? t : a.idx - b.idx;
      }
      return a.idx - b.idx;
    });

    return indexed.map((x) => x.item);
  }

  /**
   * Inserts a track immediately at `currentIndex + 1`, removing any duplicate further down `playOrder`.
   * Works identically whether shuffle is ON or OFF.
   */
  function insertPlayNext(queue, rawItem) {
    const norm = normalizeItem(rawItem);
    if (!norm) return { queue, insertedIndex: -1, alreadyCurrent: false, added: false };
    if (!queue) {
      queue = createEmptyQueue({ scope: 'single' });
    }
    if (!Array.isArray(queue.baseOrder)) queue.baseOrder = [];
    if (!Array.isArray(queue.playOrder)) queue.playOrder = [];

    if (!queue.baseOrder.some((it) => sameItem(it, norm))) {
      queue.baseOrder.push(norm);
    }

    if (queue.playOrder.length === 0) {
      queue.playOrder = [norm];
      queue.currentIndex = 0;
      return { queue, insertedIndex: 0, alreadyCurrent: false, added: true };
    }

    const curIdx = Math.max(-1, Math.min(queue.playOrder.length - 1, queue.currentIndex));
    const curItem = curIdx >= 0 ? queue.playOrder[curIdx] : null;
    if (curItem && sameItem(curItem, norm)) {
      return { queue, insertedIndex: curIdx, alreadyCurrent: true, added: false };
    }

    // Remove duplicates strictly after currentIndex
    const head = curIdx >= 0 ? queue.playOrder.slice(0, curIdx + 1) : [];
    const tail = queue.playOrder.slice(curIdx + 1).filter((it) => !sameItem(it, norm));
    queue.playOrder = [...head, norm, ...tail];
    queue.currentIndex = curIdx;
    const insertedIndex = curIdx + 1;
    return { queue, insertedIndex, alreadyCurrent: false, added: true };
  }

  /**
   * Removes an item from `playOrder` by index, keeping `currentIndex` consistent.
   */
  function removeAt(queue, index) {
    if (!queue || !Array.isArray(queue.playOrder)) return { queue, removed: null };
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= queue.playOrder.length) {
      return { queue, removed: null };
    }
    const [removed] = queue.playOrder.splice(idx, 1);
    if (queue.playOrder.length === 0) {
      queue.currentIndex = -1;
    } else if (idx < queue.currentIndex) {
      queue.currentIndex -= 1;
    } else if (idx === queue.currentIndex) {
      queue.currentIndex = Math.min(queue.currentIndex, queue.playOrder.length - 1);
    }
    return { queue, removed };
  }

  /**
   * Reorders an upcoming track inside `playOrder` without disturbing `currentIndex` or audio playback.
   */
  function moveUpcoming(queue, fromIndex, toIndex) {
    if (!queue || !Array.isArray(queue.playOrder)) return queue;
    const minIdx = Math.max(0, queue.currentIndex + 1);
    const maxIdx = queue.playOrder.length - 1;
    if (minIdx >= maxIdx) return queue;
    const from = Number(fromIndex);
    const to = Number(toIndex);
    if (!Number.isInteger(from) || !Number.isInteger(to)) return queue;
    if (from < minIdx || from > maxIdx) return queue;
    const clampedTo = Math.max(minIdx, Math.min(maxIdx, to));
    if (from === clampedTo) return queue;
    queue.playOrder = moveArrayItem(queue.playOrder, from, clampedTo);
    return queue;
  }

  /**
   * Updates `queue.baseOrder` and, when unshuffled, updates `queue.playOrder`
   * while keeping `currentTrackId` anchored with zero playback interruption.
   */
  function syncUnshuffledOrder(queue, orderedItems, currentTrackId = null) {
    if (!queue) return createEmptyQueue();
    const seen = new Set();
    const nextBase = [];
    for (const raw of orderedItems || []) {
      const norm = normalizeItem(raw);
      if (!norm) continue;
      const key = `${norm.source}:${norm.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      nextBase.push(norm);
    }
    const prevCur = getCurrentItem(queue);
    const anchorId = currentTrackId != null ? String(currentTrackId) : (prevCur ? prevCur.id : null);
    queue.baseOrder = nextBase;

    if (!queue.shuffle) {
      queue.playOrder = nextBase.slice();
      if (anchorId) {
        const idx = queue.playOrder.findIndex((it) => it.id === anchorId);
        queue.currentIndex = idx >= 0 ? idx : (queue.playOrder.length > 0 ? 0 : -1);
      } else {
        queue.currentIndex = queue.playOrder.length > 0 ? Math.min(Math.max(0, queue.currentIndex), queue.playOrder.length - 1) : -1;
      }
    }
    return queue;
  }

  /**
   * Pure 5-tab swipe navigation target calculator (Events <-> Timer <-> Stats <-> Music <-> Settings).
   */
  function resolveSwipeTarget(currentView, dx, dy, dt, opts = {}) {
    const tabs = Array.isArray(opts.tabs) && opts.tabs.length > 0 ? opts.tabs : SWIPE_TABS;
    if (opts.blocked) return null;
    if (dt > 650) return null;
    if (Math.abs(dx) <= Math.abs(dy) * 1.4) return null;
    const minDist = dt < 220 ? 36 : 54;
    if (Math.abs(dx) < minDist) return null;
    const curIdx = tabs.indexOf(currentView);
    if (curIdx < 0) return null;
    if (dx < 0 && curIdx < tabs.length - 1) return tabs[curIdx + 1];
    if (dx > 0 && curIdx > 0) return tabs[curIdx - 1];
    return null;
  }

  /**
   * Smart Resume serialization & validation helpers.
   */
  function serializeLastPlayback(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const source = raw.source === 'stream' ? 'stream' : (raw.source === 'local' ? 'local' : (raw.source === 'builtin' ? 'builtin' : null));
    const trackId = raw.trackId ? String(raw.trackId) : '';
    if (!source || !trackId) return null;
    const durationSec = Math.max(0, Number(raw.durationSec) || 0);
    const rawPos = Math.max(0, Number(raw.positionSec) || 0);
    const positionSec = durationSec > 0 ? Math.min(durationSec, rawPos) : rawPos;
    const out = {
      source,
      trackId,
      scope: raw.scope ? String(raw.scope) : source,
      playlistId: raw.playlistId ? String(raw.playlistId) : null,
      positionSec: Math.round(positionSec * 10) / 10,
      durationSec: Math.round(durationSec * 10) / 10,
      streamMeta: null,
      updatedAt: Number(raw.updatedAt) || Date.now()
    };
    if (source === 'stream' && raw.streamMeta && typeof raw.streamMeta === 'object') {
      const sm = raw.streamMeta;
      out.streamMeta = {
        videoId: sm.videoId ? String(sm.videoId) : null,
        playlistId: sm.playlistId ? String(sm.playlistId) : null,
        channelId: sm.channelId ? String(sm.channelId) : null,
        title: sm.title ? String(sm.title) : 'YouTube Stream',
        uploader: sm.uploader ? String(sm.uploader) : '',
        thumbnailUrl: sm.thumbnailUrl ? String(sm.thumbnailUrl) : '',
        url: sm.url ? String(sm.url) : '',
        isLive: Boolean(sm.isLive)
      };
    }
    return out;
  }

  function parseLastPlayback(raw) {
    const parsed = serializeLastPlayback(raw);
    if (!parsed) return null;
    if (parsed.source === 'stream' && !parsed.streamMeta) return null;
    return parsed;
  }

  return {
    VALID_LOOP_MODES,
    VALID_SORT_MODES,
    SWIPE_TABS,
    normalizeLoopMode,
    normalizeSortMode,
    naturalCompare,
    moveArrayItem,
    sortItems,
    fisherYatesShuffle,
    reshuffleAvoidingFirst,
    createEmptyQueue,
    buildQueue,
    toggleShuffle,
    setLoopMode,
    cycleLoopMode,
    getCurrentItem,
    syncCurrentTrack,
    advanceNext,
    stepPrev,
    insertPlayNext,
    removeAt,
    moveUpcoming,
    syncUnshuffledOrder,
    resolveSwipeTarget,
    serializeLastPlayback,
    parseLastPlayback
  };
});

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

  return {
    VALID_LOOP_MODES,
    normalizeLoopMode,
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
    stepPrev
  };
});

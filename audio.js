// Focus OS v12 — Studio OfflineAudioContext -> <audio loop> Dual-Layer Engine
// Optimized for Android Chrome: DOM-mounted <audio>, valid 100ms prime WAV, PNG MediaSession artwork, LRU cache, zero background DSP.
window.FocusAudio = (() => {
  const GENRES = [
    { id: 'favorites', name: '★ Favorites',        layer: 'both' },
    { id: 'lofi',      name: 'Lo-Fi & Beats',      layer: 'music' },
    { id: 'acoustic',  name: 'Piano & Acoustic',   layer: 'music' },
    { id: 'ambient',   name: 'Ambient & Binaural', layer: 'music' },
    { id: 'nature',    name: 'Rain & Nature',      layer: 'ambience' },
    { id: 'noise',     name: 'Focus Noise',        layer: 'ambience' }
  ];

  const TRACKS = [
    // MUSIC LAYER — LO-FI & BEATS
    { id: 'lofi_rhodes',   genre: 'lofi',     layer: 'music',    name: 'Rainy FM Rhodes',      sub: '2-op FM electric piano · 8-bar jazz voicings' },
    { id: 'lofi_beats',    genre: 'lofi',     layer: 'music',    name: 'Midnight Lo-Fi Beats', sub: 'Swung soft drums · warm Rhodes & sub bass' },
    { id: 'lofi_guitar',   genre: 'lofi',     layer: 'music',    name: 'Late Night Guitar',    sub: 'Karplus-Strong plucked chords · tape warmth' },
    { id: 'lofi_tape',     genre: 'lofi',     layer: 'music',    name: 'Cassette Chord Drift', sub: 'Detuned analog pads · subtle tape wobble' },
    { id: 'lofi_chillhop', genre: 'lofi',     layer: 'music',    name: 'Study Chillhop',       sub: 'Mellow boom-bap groove · glassy electric keys' },

    // MUSIC LAYER — PIANO & ACOUSTIC
    { id: 'felt_piano',    genre: 'acoustic', layer: 'music',    name: 'Felt Upright Piano',   sub: 'Muted studio piano · sparse breathing melody' },
    { id: 'kalimba_flow',  genre: 'acoustic', layer: 'music',    name: 'Acoustic Kalimba',     sub: 'Physical plucked tines · stereo ping-pong delay' },
    { id: 'harp_mist',     genre: 'acoustic', layer: 'music',    name: 'Gentle Harp Mist',     sub: 'Plucked harp arpeggios · cathedral reverb' },
    { id: 'cello_drift',   genre: 'acoustic', layer: 'music',    name: 'Warm Cello & Keys',    sub: 'Rich bowed harmonics · soft felt chords' },

    // MUSIC LAYER — AMBIENT & BINAURAL
    { id: 'midnight_pad',  genre: 'ambient',  layer: 'music',    name: 'Midnight Synth Pad',   sub: 'Lush stereo unison pad · slow filter drift' },
    { id: 'space_drift',   genre: 'ambient',  layer: 'music',    name: 'Deep Space Harmonic',  sub: 'Breathing celestial fifths · infinite hall' },
    { id: 'gamma_40',      genre: 'ambient',  layer: 'music',    name: '40 Hz Gamma Focus',    sub: 'Peak alertness binaural (use headphones)' },
    { id: 'alpha_10',      genre: 'ambient',  layer: 'music',    name: '10 Hz Alpha Flow',     sub: 'Calm sustained retention (use headphones)' },
    { id: 'theta_6',       genre: 'ambient',  layer: 'music',    name: '6 Hz Theta Deep',      sub: 'Deep slow-wave immersion (use headphones)' },

    // AMBIENCE LAYER — RAIN & NATURE
    { id: 'light_rain',      genre: 'nature', layer: 'ambience', name: 'Light Rain',           sub: 'Gentle steady drizzle outside' },
    { id: 'heavy_monsoon',   genre: 'nature', layer: 'ambience', name: 'Heavy Monsoon',        sub: 'Dense downpour & warm roof resonance' },
    { id: 'rain_window',     genre: 'nature', layer: 'ambience', name: 'Rain on Window',       sub: 'Muffled indoor glass rainfall + drops' },
    { id: 'distant_thunder', genre: 'nature', layer: 'ambience', name: 'Rain & Thunder',       sub: 'Soft rainfall with distant low rumbles' },
    { id: 'forest_wind',     genre: 'nature', layer: 'ambience', name: 'Forest Wind',          sub: 'Slow swaying breeze through tall pines' },
    { id: 'ocean_waves',     genre: 'nature', layer: 'ambience', name: 'Ocean Surf',           sub: 'Slow rhythmic rolling shoreline waves' },
    { id: 'creek_stream',    genre: 'nature', layer: 'ambience', name: 'Mountain Creek',       sub: 'Clear trickling water stream' },

    // AMBIENCE LAYER — FOCUS NOISE
    { id: 'brown_noise',   genre: 'noise',    layer: 'ambience', name: 'Warm Brown Noise',     sub: 'Deep smooth low-frequency focus blanket' },
    { id: 'deep_brown',    genre: 'noise',    layer: 'ambience', name: 'Sub Bass Brown',       sub: 'Ultra-low muffled room hum' },
    { id: 'pink_noise',    genre: 'noise',    layer: 'ambience', name: 'Velvet Pink Noise',    sub: 'Balanced natural acoustic mask' },
    { id: 'fan_hum',       genre: 'noise',    layer: 'ambience', name: 'Desk Fan Hum',         sub: 'Steady airflow & soft motor warmth' },
    { id: 'vinyl_crackle', genre: 'noise',    layer: 'ambience', name: 'Warm Vinyl Crackle',   sub: 'Cozy analog record dust & room tone' }
  ];

  // Valid 100ms silent 16-bit PCM WAV (8000 Hz mono) for reliable Android gesture unlock
  const SILENT_WAV_URI = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

  // Small LRU cache (up to 4 rendered track Blob URLs) for instant replay & zero memory bloat
  const blobCache = new Map();
  const MAX_CACHE = 4;

  let artworkPngUrl = null;
  let paused = false;
  let lastError = '';
  let listeners = [];
  let onSkipCb = null;

  function createAudioEl(layerName) {
    const a = document.createElement('audio');
    a.loop = true;
    a.preload = 'auto';
    a.setAttribute('playsinline', '');
    a.style.display = 'none';
    a.dataset.focusAudio = layerName;
    if (document.body) {
      document.body.appendChild(a);
    } else {
      document.addEventListener('DOMContentLoaded', () => document.body.appendChild(a), { once: true });
    }
    a.addEventListener('play', () => {
      if (layers[layerName].trackId && !layers[layerName].rendering) {
        syncMediaSession();
      }
    });
    a.addEventListener('pause', () => {
      if (layers[layerName].trackId && !layers[layerName].rendering) {
        syncMediaSession();
      }
    });
    return a;
  }

  const layers = {
    music: {
      el: createAudioEl('music'),
      trackId: null,
      blobUrl: null,
      loopSec: 0,
      volume: 0.48,
      rendering: false,
      reqToken: 0
    },
    ambience: {
      el: createAudioEl('ambience'),
      trackId: null,
      blobUrl: null,
      loopSec: 0,
      volume: 0.36,
      rendering: false,
      reqToken: 0
    }
  };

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

  function getTrack(id) {
    return TRACKS.find((t) => t.id === id) || null;
  }

  function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function cachePut(trackId, entry) {
    if (blobCache.has(trackId)) {
      blobCache.delete(trackId);
    }
    blobCache.set(trackId, entry);
    // Evict oldest unused cached Blob URL if cache exceeds MAX_CACHE
    while (blobCache.size > MAX_CACHE) {
      const oldestKey = blobCache.keys().next().value;
      if (oldestKey === layers.music.trackId || oldestKey === layers.ambience.trackId) {
        // Move active key to end and break if all are active
        const val = blobCache.get(oldestKey);
        blobCache.delete(oldestKey);
        blobCache.set(oldestKey, val);
        if (blobCache.size <= MAX_CACHE + 2) break;
      } else {
        const old = blobCache.get(oldestKey);
        blobCache.delete(oldestKey);
        if (old && old.url) URL.revokeObjectURL(old.url);
      }
    }
  }

  // ---------- WAV ENCODER & SEAMLESS TAIL WRAP ----------
  function wrapAndEncodeWav(renderedBuffer, loopSamples, crossfadeSamples = 0) {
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

  // ---------- STUDIO DSP BUILDING BLOCKS (OFFLINE) ----------
  function createReverbIR(ctx, durSec = 2.2, decay = 2.5, seed = 42) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durSec);
    const ir = ctx.createBuffer(2, len, sr);
    const rand = makeRng(seed);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const raw = (rand() * 2 - 1) * env;
        const alpha = 0.08 + 0.55 * Math.pow(1 - t, 1.8);
        lp = lp + alpha * (raw - lp);
        data[i] = lp;
      }
    }
    return ir;
  }

  function createTapeShaper(ctx, amount = 1.45) {
    const ws = ctx.createWaveShaper();
    const n = 512;
    const curve = new Float32Array(n);
    const norm = Math.tanh(amount);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * amount) / norm;
    }
    ws.curve = curve;
    ws.oversample = 'none';
    return ws;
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

  function createPluckBuffer(ctx, freq, durSec, brightness = 0.52, seed = 11) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durSec);
    const delayN = Math.max(2, Math.round(sr / freq));
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const rand = makeRng(seed + Math.round(freq * 10));
    const ring = new Float32Array(delayN);

    let prev = 0;
    for (let i = 0; i < delayN; i++) {
      const w = rand() * 2 - 1;
      prev = prev * (1 - brightness) + w * brightness;
      ring[i] = prev;
    }

    const damping = 0.9955 - Math.min(0.015, (1 - brightness) * 0.012);
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const cur = ring[idx];
      const nxt = ring[(idx + 1) % delayN];
      out[i] = cur;
      ring[idx] = (cur * 0.5 + nxt * 0.5) * damping;
      idx = (idx + 1) % delayN;
    }
    const atk = Math.min(len, Math.floor(sr * 0.004));
    for (let i = 0; i < atk; i++) out[i] *= i / atk;
    const rel = Math.min(len, Math.floor(sr * 0.06));
    for (let i = 0; i < rel; i++) out[len - rel + i] *= 1 - i / rel;
    return buf;
  }

  function buildMasterRack(ctx, opts = {}) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.01;
    comp.release.value = 0.2;

    const shaper = createTapeShaper(ctx, opts.warmth || 1.35);
    const masterOut = ctx.createGain();
    masterOut.gain.value = opts.gain || 0.88;

    const dryBus = ctx.createGain();
    dryBus.gain.value = opts.dry ?? 0.88;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = opts.reverbWet ?? 0.34;
    const conv = ctx.createConvolver();
    conv.buffer = createReverbIR(ctx, Math.min(2.4, opts.reverbSec || 2.2), opts.reverbDecay || 2.5, opts.seed || 99);
    const revHp = ctx.createBiquadFilter();
    revHp.type = 'highpass';
    revHp.frequency.value = 180;
    reverbSend.connect(conv);
    conv.connect(revHp);
    revHp.connect(shaper);

    const delaySend = ctx.createGain();
    delaySend.gain.value = opts.delayWet ?? 0.16;
    const dL = ctx.createDelay(1.5);
    const dR = ctx.createDelay(1.5);
    dL.delayTime.value = opts.delayL || 0.375;
    dR.delayTime.value = opts.delayR || 0.5;
    const fbL = ctx.createGain(); fbL.gain.value = opts.delayFb ?? 0.32;
    const fbR = ctx.createGain(); fbR.gain.value = opts.delayFb ?? 0.32;
    const dFlt = ctx.createBiquadFilter();
    dFlt.type = 'lowpass';
    dFlt.frequency.value = 1200;
    const merger = ctx.createChannelMerger(2);

    delaySend.connect(dL);
    dL.connect(dFlt);
    dFlt.connect(fbL); fbL.connect(dR);
    dR.connect(fbR); fbR.connect(dL);
    dL.connect(merger, 0, 0);
    dR.connect(merger, 0, 1);
    merger.connect(shaper);

    dryBus.connect(shaper);
    shaper.connect(comp);
    comp.connect(masterOut);
    masterOut.connect(ctx.destination);

    const input = ctx.createGain();
    input.connect(dryBus);
    input.connect(reverbSend);
    if ((opts.delayWet ?? 0.16) > 0) input.connect(delaySend);

    return { input, dryBus, reverbSend, delaySend };
  }

  // ---------- STUDIO SYNTH VOICE HELPERS ----------
  function scheduleFmRhodes(ctx, dest, freq, time, dur, vel = 0.16, panVal = 0) {
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();
    const flt = ctx.createBiquadFilter();

    car.type = 'sine';
    car.frequency.setValueAtTime(freq, time);
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2, time);

    modGain.gain.setValueAtTime(Math.max(1, freq * 2.2 * vel), time);
    modGain.gain.exponentialRampToValueAtTime(Math.max(0.5, freq * 0.08 * vel), time + 0.32);

    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(2600, time);
    flt.frequency.exponentialRampToValueAtTime(760, time + dur);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.015);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.55), time + Math.min(0.6, dur * 0.4));
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    mod.connect(modGain);
    modGain.connect(car.frequency);
    car.connect(flt);
    flt.connect(env);

    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(panVal, time);
      env.connect(p);
      p.connect(dest);
    } else {
      env.connect(dest);
    }

    car.start(time); mod.start(time);
    car.stop(time + dur + 0.04); mod.stop(time + dur + 0.04);
  }

  function scheduleFeltPiano(ctx, dest, freq, time, dur, vel = 0.15, panVal = 0) {
    const real = new Float32Array([0, 0, 0, 0, 0, 0, 0]);
    const imag = new Float32Array([0, 1.0, 0.42, 0.18, 0.07, 0.025, 0.01]);
    const wave = ctx.createPeriodicWave(real, imag);

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.setValueAtTime(freq, time);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(1600, time);
    flt.frequency.exponentialRampToValueAtTime(480, time + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.022);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(flt);
    flt.connect(env);

    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(panVal, time);
      env.connect(p);
      p.connect(dest);
    } else {
      env.connect(dest);
    }
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  function schedulePluck(ctx, dest, freq, time, dur, vel = 0.22, brightness = 0.5, panVal = 0, seed = 11) {
    const src = ctx.createBufferSource();
    src.buffer = createPluckBuffer(ctx, freq, dur, brightness, seed);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 3200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, time);

    src.connect(flt);
    flt.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(panVal, time);
      g.connect(p);
      p.connect(dest);
    } else {
      g.connect(dest);
    }
    src.start(time);
  }

  function schedulePadChord(ctx, dest, freqs, time, dur, vel = 0.06, cutoff = 720, wave = 'sawtooth') {
    freqs.forEach((f, idx) => {
      [-5.5, 5.5].forEach((cents, di) => {
        const osc = ctx.createOscillator();
        const flt = ctx.createBiquadFilter();
        const env = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(f * Math.pow(2, cents / 1200), time);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(cutoff * 0.7, time);
        flt.frequency.linearRampToValueAtTime(cutoff * 1.35, time + dur * 0.5);
        flt.frequency.linearRampToValueAtTime(cutoff * 0.75, time + dur);

        const atkEnd = time + Math.min(1.2, dur * 0.32);
        const relStart = Math.max(atkEnd + 0.1, time + dur - 1.1);
        env.gain.setValueAtTime(0.0001, time);
        env.gain.linearRampToValueAtTime(vel * 0.5, atkEnd);
        env.gain.setValueAtTime(vel * 0.5, relStart);
        env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

        osc.connect(flt); flt.connect(env);
        if (ctx.createStereoPanner) {
          const p = ctx.createStereoPanner();
          p.pan.setValueAtTime((di === 0 ? -0.45 : 0.45) + (idx % 2 ? 0.1 : -0.1), time);
          env.connect(p); p.connect(dest);
        } else {
          env.connect(dest);
        }
        osc.start(time);
        osc.stop(time + dur + 0.05);
      });
    });
  }

  function scheduleKick(ctx, dest, time, vel = 0.42) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.14);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);
    osc.connect(env); env.connect(dest);
    osc.start(time); osc.stop(time + 0.26);
  }

  function scheduleSnare(ctx, dest, noiseBuf, time, vel = 0.16) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 1150;
    flt.Q.value = 0.85;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    src.connect(flt); flt.connect(env); env.connect(dest);
    src.start(time, (time * 0.37) % 1.2, 0.16);
  }

  function scheduleHat(ctx, dest, noiseBuf, time, vel = 0.045) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4600;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 8800;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
    src.connect(hp); hp.connect(lp); lp.connect(env); env.connect(dest);
    src.start(time, (time * 0.71) % 1.2, 0.07);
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

  function addOfflineLfo(ctx, rateHz, depth, targetParam, durSec, type = 'sine') {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.type = type;
    lfo.frequency.value = rateHz;
    lg.gain.value = depth;
    lfo.connect(lg);
    lg.connect(targetParam);
    lfo.start(0);
    lfo.stop(durSec);
  }

  // ---------- TRACK COMPOSERS (FAST STUDIO OFFLINE RENDERING) ----------
  async function renderTrack(trackId) {
    const trk = getTrack(trackId);
    const isMusic = trk && trk.layer === 'music';
    // 24 kHz for music (warm lo-fi rolloff, ~2x faster render), 16 kHz for ambience
    const sr = isMusic ? 24000 : 16000;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;

    let loopSec = isMusic ? 28.0 : 16.0;
    let tailSec = isMusic ? 2.6 : 1.4;
    let crossfadeSec = isMusic ? 0 : 1.0;

    if (trackId === 'lofi_beats' || trackId === 'lofi_chillhop') {
      loopSec = 25.6;
      tailSec = 2.6;
    } else if (trackId === 'lofi_rhodes' || trackId === 'lofi_guitar' || trackId === 'felt_piano' || trackId === 'kalimba_flow') {
      loopSec = (60 / 70) * 4 * 8;
      tailSec = 2.8;
    } else if (trackId === 'gamma_40' || trackId === 'alpha_10' || trackId === 'theta_6') {
      loopSec = 16.0;
      tailSec = 1.0;
      crossfadeSec = 0.8;
    }

    const totalSec = loopSec + tailSec;
    const ctx = new OAC(2, Math.ceil(totalSec * sr), sr);
    const rand = makeRng(trackId.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 17));

    const JAZZ_C = [
      [130.81, 246.94, 293.66, 329.63, 392.00],
      [110.00, 196.00, 246.94, 261.63, 329.63],
      [146.83, 220.00, 261.63, 329.63, 349.23],
      [196.00, 246.94, 329.63, 349.23, 440.00],
      [164.81, 246.94, 293.66, 392.00, 440.00],
      [110.00, 196.00, 261.63, 329.63, 392.00],
      [174.61, 220.00, 261.63, 329.63, 392.00],
      [196.00, 261.63, 293.66, 349.23, 440.00]
    ];

    const JAZZ_F = [
      [174.61, 220.00, 261.63, 329.63, 392.00],
      [164.81, 196.00, 246.94, 293.66, 392.00],
      [146.83, 220.00, 261.63, 329.63, 349.23],
      [130.81, 196.00, 246.94, 293.66, 329.63],
      [116.54, 174.61, 220.00, 261.63, 329.63],
      [110.00, 196.00, 246.94, 261.63, 329.63],
      [146.83, 220.00, 261.63, 329.63, 392.00],
      [196.00, 246.94, 293.66, 349.23, 440.00]
    ];

    const PENTA_C = [523.25, 587.33, 659.25, 783.99, 880.00, 987.77, 1046.50];

    switch (trackId) {
      case 'lofi_rhodes': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.38, delayWet: 0.18, warmth: 1.5, reverbSec: 2.2 });
        const bar = loopSec / 8;
        JAZZ_C.forEach((chord, bi) => {
          const t0 = bi * bar;
          chord.forEach((f, ni) => {
            const strum = ni * (0.022 + rand() * 0.012);
            const vel = (ni === 0 ? 0.16 : 0.115) * (0.9 + rand() * 0.18);
            scheduleFmRhodes(ctx, rack.input, f, t0 + strum, bar * 0.96, vel, (ni - 2) * 0.18);
          });
          if (bi % 2 === 1) {
            const gt = t0 + bar * 0.72;
            scheduleFmRhodes(ctx, rack.input, chord[2], gt, bar * 0.32, 0.075, 0.25);
            scheduleFmRhodes(ctx, rack.input, chord[4], gt + 0.025, bar * 0.32, 0.07, -0.25);
          }
          if (rand() > 0.35) {
            const mt = t0 + bar * (0.35 + rand() * 0.35);
            const nf = PENTA_C[Math.floor(rand() * PENTA_C.length)];
            scheduleFmRhodes(ctx, rack.input, nf, mt, 1.8, 0.075, (rand() - 0.5) * 0.6);
          }
        });
        addBgNoise(ctx, rack.dryBus, 'crackle', totalSec, 0.06, { type: 'bandpass', freq: 1900, Q: 0.9 }, 101);
        break;
      }

      case 'lofi_beats':
      case 'lofi_chillhop': {
        const isChill = trackId === 'lofi_chillhop';
        const rack = buildMasterRack(ctx, { reverbWet: 0.30, delayWet: 0.14, warmth: 1.65, reverbSec: 2.0 });
        const bar = loopSec / 8;
        const beat = bar / 4;
        const eighth = beat / 2;
        const swing = beat * 0.085;
        const drumNoise = createNoiseBuf(ctx, 'pink', 1.8, isChill ? 55 : 44);
        const chords = isChill ? JAZZ_F : JAZZ_C;

        chords.forEach((chord, bi) => {
          const t0 = bi * bar;
          chord.forEach((f, ni) => {
            const strum = ni * 0.018;
            const v = (ni === 0 ? 0.15 : 0.105) * (0.92 + rand() * 0.14);
            scheduleFmRhodes(ctx, rack.input, f, t0 + strum, bar * 0.92, v, (ni - 2) * 0.16);
          });
          const bassOsc = ctx.createOscillator();
          const bassG = ctx.createGain();
          bassOsc.type = 'sine';
          bassOsc.frequency.setValueAtTime(chord[0] * 0.5, t0);
          bassG.gain.setValueAtTime(0.0001, t0);
          bassG.gain.linearRampToValueAtTime(0.22, t0 + 0.04);
          bassG.gain.exponentialRampToValueAtTime(0.0001, t0 + bar * 0.95);
          bassOsc.connect(bassG); bassG.connect(rack.dryBus);
          bassOsc.start(t0); bassOsc.stop(t0 + bar);

          scheduleKick(ctx, rack.dryBus, t0, 0.42);
          scheduleKick(ctx, rack.dryBus, t0 + beat * 2.5 + swing * 0.4, 0.34);
          if (bi % 2 === 1) scheduleKick(ctx, rack.dryBus, t0 + beat * 3.75, 0.22);

          scheduleSnare(ctx, rack.input, drumNoise, t0 + beat * 1.0, 0.15);
          scheduleSnare(ctx, rack.input, drumNoise, t0 + beat * 3.0, 0.16);

          for (let e = 0; e < 8; e++) {
            const ht = t0 + e * eighth + (e % 2 === 1 ? swing : 0);
            const hv = e % 2 === 0 ? 0.045 : 0.028;
            scheduleHat(ctx, rack.dryBus, drumNoise, ht, hv);
          }

          if (isChill && rand() > 0.3) {
            const mf = PENTA_C[Math.floor(rand() * 5)];
            scheduleFmRhodes(ctx, rack.input, mf, t0 + beat * 1.5 + swing, 1.4, 0.07, 0.3);
          }
        });
        addBgNoise(ctx, rack.dryBus, 'crackle', totalSec, 0.055, { type: 'highpass', freq: 1100 }, 202);
        break;
      }

      case 'lofi_guitar': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.40, delayWet: 0.22, warmth: 1.45, reverbSec: 2.2 });
        const bar = loopSec / 8;
        const beat = bar / 4;
        JAZZ_F.forEach((chord, bi) => {
          const t0 = bi * bar;
          const pickOrder = [0, 2, 3, 4, 2, 3, 1, 4];
          pickOrder.forEach((ci, step) => {
            const pt = t0 + step * (beat * 0.5) + (step % 2 ? 0.02 : 0);
            const freq = chord[ci % chord.length];
            const vel = (step === 0 ? 0.24 : 0.16) * (0.88 + rand() * 0.2);
            schedulePluck(ctx, rack.input, freq, pt, 2.4, vel, 0.44, (ci - 2) * 0.22, 300 + bi * 10 + step);
          });
        });
        addBgNoise(ctx, rack.dryBus, 'brown', totalSec, 0.045, { type: 'lowpass', freq: 260 }, 303);
        break;
      }

      case 'lofi_tape': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.48, delayWet: 0.2, warmth: 1.7, reverbSec: 2.4 });
        const bar = loopSec / 8;
        JAZZ_C.forEach((chord, bi) => {
          schedulePadChord(ctx, rack.input, chord.slice(0, 4), bi * bar, bar * 1.05, 0.065, 580, 'triangle');
        });
        addBgNoise(ctx, rack.dryBus, 'crackle', totalSec, 0.08, { type: 'bandpass', freq: 1700, Q: 0.8 }, 404);
        addBgNoise(ctx, rack.dryBus, 'pink', totalSec, 0.04, { type: 'lowpass', freq: 900 }, 405);
        break;
      }

      case 'felt_piano': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.46, delayWet: 0.14, warmth: 1.25, reverbSec: 2.4 });
        const bar = loopSec / 8;
        JAZZ_F.forEach((chord, bi) => {
          const t0 = bi * bar;
          chord.slice(0, 4).forEach((f, ni) => {
            scheduleFeltPiano(ctx, rack.input, f, t0 + ni * 0.032, bar * 1.15, (ni === 0 ? 0.18 : 0.125), (ni - 1.5) * 0.22);
          });
          [0.25, 0.5, 0.75].forEach((pos) => {
            if (rand() > 0.48) {
              const nf = PENTA_C[Math.floor(rand() * PENTA_C.length)];
              scheduleFeltPiano(ctx, rack.input, nf, t0 + bar * pos, 2.2, 0.095 * (0.8 + rand() * 0.35), (rand() - 0.5) * 0.45);
            }
          });
        });
        break;
      }

      case 'kalimba_flow': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.42, delayWet: 0.28, delayL: 0.32, delayR: 0.48, delayFb: 0.36, warmth: 1.2 });
        const bar = loopSec / 8;
        const scale = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25];
        const pat = [0, 3, 5, 4, 2, 6, 5, 3, 1, 4, 7, 5, 2, 4, 3, 1];
        const totalSteps = 64;
        const stepDur = loopSec / totalSteps;
        for (let i = 0; i < totalSteps; i++) {
          if (rand() > 0.22) {
            const f = scale[pat[i % pat.length]];
            const t = i * stepDur + (rand() - 0.5) * 0.012;
            schedulePluck(ctx, rack.input, f, Math.max(0, t), 1.6, 0.18 * (0.85 + rand() * 0.25), 0.72, (i % 2 ? 0.32 : -0.32), 600 + i);
          }
          if (i % 8 === 0) {
            scheduleFmRhodes(ctx, rack.input, JAZZ_C[Math.floor(i / 8) % 8][0], i * stepDur, bar * 0.9, 0.10, 0);
          }
        }
        break;
      }

      case 'harp_mist': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.55, delayWet: 0.24, warmth: 1.15, reverbSec: 2.4 });
        const bar = loopSec / 8;
        JAZZ_C.forEach((chord, bi) => {
          const t0 = bi * bar;
          const arp = [chord[0], chord[1], chord[2], chord[3], chord[4], chord[2] * 2, chord[3] * 2, chord[1] * 2];
          arp.forEach((f, idx) => {
            const pt = t0 + idx * (bar / 8);
            schedulePluck(ctx, rack.input, f, pt, 2.4, 0.145, 0.62, ((idx / 7) - 0.5) * 0.75, 700 + bi * 10 + idx);
          });
        });
        break;
      }

      case 'cello_drift': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.52, delayWet: 0.12, warmth: 1.5, reverbSec: 2.4 });
        const bar = loopSec / 8;
        JAZZ_F.forEach((chord, bi) => {
          const t0 = bi * bar;
          schedulePadChord(ctx, rack.input, [chord[0] * 0.5, chord[0], chord[1]], t0, bar * 1.1, 0.06, 460, 'sawtooth');
          chord.slice(2, 5).forEach((f, ni) => {
            scheduleFeltPiano(ctx, rack.input, f, t0 + bar * 0.25 + ni * 0.04, bar * 0.85, 0.10, (ni - 1) * 0.3);
          });
        });
        break;
      }

      case 'midnight_pad': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.56, delayWet: 0.16, warmth: 1.45, reverbSec: 2.4 });
        const bar = loopSec / 4;
        const prog = [
          [110.00, 164.81, 220.00, 261.63, 329.63],
          [87.31,  130.81, 174.61, 220.00, 261.63],
          [130.81, 196.00, 246.94, 329.63, 392.00],
          [98.00,  146.83, 196.00, 246.94, 293.66]
        ];
        prog.forEach((c, i) => {
          schedulePadChord(ctx, rack.input, c, i * bar, bar * 1.15, 0.055, 620, 'sawtooth');
        });
        break;
      }

      case 'space_drift': {
        const rack = buildMasterRack(ctx, { reverbWet: 0.60, delayWet: 0.22, warmth: 1.2, reverbSec: 2.4 });
        const notes = [65.41, 98.00, 130.81, 196.00, 293.66, 392.00];
        notes.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = f;
          const baseG = 0.085 / (1 + i * 0.28);
          g.gain.value = baseG;
          const cycles = 1 + (i % 3);
          addOfflineLfo(ctx, cycles / loopSec, baseG * 0.45, g.gain, totalSec);
          osc.connect(g);
          g.connect(rack.input);
          osc.start(0); osc.stop(totalSec);
        });
        break;
      }

      case 'gamma_40':
      case 'alpha_10':
      case 'theta_6': {
        const cfg = trackId === 'gamma_40' ? { c: 220, b: 40 }
          : trackId === 'alpha_10' ? { c: 192, b: 10 }
          : { c: 160, b: 6 };
        const merger = ctx.createChannelMerger(2);
        const oL = ctx.createOscillator(), oR = ctx.createOscillator();
        const gL = ctx.createGain(), gR = ctx.createGain();
        oL.type = 'sine'; oR.type = 'sine';
        oL.frequency.value = cfg.c;
        oR.frequency.value = cfg.c + cfg.b;
        gL.gain.value = 0.26; gR.gain.value = 0.26;
        oL.connect(gL); oR.connect(gR);
        gL.connect(merger, 0, 0); gR.connect(merger, 0, 1);
        merger.connect(ctx.destination);
        oL.start(0); oR.start(0);
        oL.stop(totalSec); oR.stop(totalSec);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.14, { type: 'lowpass', freq: 320 }, 808);
        break;
      }

      // ---------- AMBIENCE LAYER TRACKS ----------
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
        [3.2, 10.6].forEach((tt, idx) => {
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

      case 'forest_wind': {
        const w = addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.38, { type: 'bandpass', freq: 520, Q: 1.8 }, 61);
        addOfflineLfo(ctx, 2 / loopSec, 240, w.lastFilter.frequency, totalSec);
        addOfflineLfo(ctx, 1 / loopSec, 0.14, w.gain.gain, totalSec);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.24, { type: 'lowpass', freq: 260 }, 62);
        break;
      }

      case 'ocean_waves': {
        const surf = addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.38, { type: 'lowpass', freq: 860 }, 71);
        addOfflineLfo(ctx, 2 / loopSec, 0.25, surf.gain.gain, totalSec);
        addOfflineLfo(ctx, 2 / loopSec, 440, surf.lastFilter.frequency, totalSec);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.30, { type: 'lowpass', freq: 220 }, 72);
        break;
      }

      case 'creek_stream': {
        const c1 = addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.34, { type: 'bandpass', freq: 1450, Q: 1.5 }, 81);
        addOfflineLfo(ctx, 5 / loopSec, 340, c1.lastFilter.frequency, totalSec);
        const c2 = addBgNoise(ctx, ctx.destination, 'white', totalSec, 0.12, { type: 'bandpass', freq: 3000, Q: 2.2 }, 82);
        addOfflineLfo(ctx, 7 / loopSec, 0.05, c2.gain.gain, totalSec);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.20, { type: 'lowpass', freq: 340 }, 83);
        break;
      }

      case 'brown_noise':
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.68, { type: 'lowpass', freq: 580 }, 91);
        break;

      case 'deep_brown':
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.85, { type: 'lowpass', freq: 220 }, 92);
        break;

      case 'pink_noise':
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.55, { type: 'lowpass', freq: 2400 }, 93);
        break;

      case 'fan_hum': {
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.50, { type: 'lowpass', freq: 420 }, 94);
        addBgNoise(ctx, ctx.destination, 'pink', totalSec, 0.18, { type: 'bandpass', freq: 860, Q: 0.9 }, 95);
        const motor = ctx.createOscillator();
        const mg = ctx.createGain();
        motor.type = 'sine'; motor.frequency.value = 112;
        mg.gain.value = 0.04;
        motor.connect(mg); mg.connect(ctx.destination);
        motor.start(0); motor.stop(totalSec);
        break;
      }

      case 'vinyl_crackle':
        addBgNoise(ctx, ctx.destination, 'crackle', totalSec, 0.40, { type: 'bandpass', freq: 2050, Q: 0.85 }, 96);
        addBgNoise(ctx, ctx.destination, 'brown', totalSec, 0.24, { type: 'lowpass', freq: 260 }, 97);
        break;
    }

    const rendered = await ctx.startRendering();
    const blob = wrapAndEncodeWav(rendered, Math.floor(loopSec * sr), Math.floor(crossfadeSec * sr));
    return { blob, loopSec };
  }

  // ---------- MEDIA SESSION (ANDROID LOCK SCREEN CONTROLS) ----------
  function syncMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const mTrk = layers.music.trackId ? getTrack(layers.music.trackId) : null;
    const aTrk = layers.ambience.trackId ? getTrack(layers.ambience.trackId) : null;
    const parts = [];
    if (mTrk) parts.push(mTrk.name);
    if (aTrk) parts.push(aTrk.name);

    const anyAudible = (!layers.music.el.paused && Boolean(layers.music.blobUrl)) ||
      (!layers.ambience.el.paused && Boolean(layers.ambience.blobUrl));

    if (parts.length === 0) {
      navigator.mediaSession.playbackState = 'none';
      try { navigator.mediaSession.metadata = null; } catch (_) {}
      return;
    }

    const art = getArtworkPng();
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: parts.join(' + '),
        artist: 'Focus OS',
        album: 'Offline Study Soundscapes',
        artwork: art ? [{ src: art, sizes: '192x192', type: 'image/png' }] : []
      });
    } catch (_) {}

    navigator.mediaSession.playbackState = anyAudible && !paused ? 'playing' : 'paused';

    const dur = Math.max(layers.music.loopSec || 0, layers.ambience.loopSec || 0);
    if (dur > 0 && navigator.mediaSession.setPositionState) {
      try {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: 1.0,
          position: 0
        });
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

  function clearLayer(layerName) {
    const L = layers[layerName];
    if (!L) return;
    L.reqToken++;
    L.rendering = false;
    L.trackId = null;
    L.blobUrl = null;
    L.loopSec = 0;
    try { L.el.pause(); } catch (_) {}
    L.el.removeAttribute('src');
    try { L.el.load(); } catch (_) {}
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
      setTimeout(finish, 1200);
    });
  }

  async function playRenderedEntry(L, entry) {
    L.blobUrl = entry.url;
    L.loopSec = entry.loopSec;
    L.rendering = false;

    try { L.el.pause(); } catch (_) {}
    L.el.src = entry.url;
    L.el.loop = true;
    L.el.muted = false;
    L.el.volume = L.volume;
    L.el.load();

    await waitForAudioReady(L.el);

    if (!paused) {
      try {
        await L.el.play();
        lastError = '';
      } catch (err) {
        // Never fake playback silently: mark paused so user can 1-tap Resume with fresh gesture
        paused = true;
        lastError = 'Tap Resume to start audio';
      }
    }
    syncMediaSession();
    notify();
  }

  async function toggleTrack(trackId) {
    const trk = getTrack(trackId);
    if (!trk) return null;
    const L = layers[trk.layer];
    lastError = '';

    // Tap active playing track -> stop that layer
    if (L.trackId === trackId && !paused && !L.rendering) {
      clearLayer(trk.layer);
      if (!layers.music.trackId && !layers.ambience.trackId) paused = false;
      syncMediaSession();
      notify();
      return null;
    }

    // Tap active paused track -> resume immediately inside gesture!
    if (L.trackId === trackId && paused && L.blobUrl) {
      resume();
      return trackId;
    }

    // Instant play from LRU cache (zero render delay, 100% inside click gesture!)
    const cached = blobCache.get(trackId);
    if (cached) {
      L.reqToken++;
      L.trackId = trackId;
      paused = false;
      await playRenderedEntry(L, cached);
      return trackId;
    }

    // Synchronously unlock <audio> element with valid 100ms silent WAV inside click gesture
    primeLayer(L);

    const token = ++L.reqToken;
    L.trackId = trackId;
    L.rendering = true;
    paused = false;
    notify();

    try {
      const { blob, loopSec } = await renderTrack(trackId);
      if (token !== L.reqToken) return null;

      const url = URL.createObjectURL(blob);
      const entry = { url, loopSec };
      cachePut(trackId, entry);

      await playRenderedEntry(L, entry);
      return trackId;
    } catch (err) {
      if (token === L.reqToken) {
        clearLayer(trk.layer);
        lastError = 'Audio render error';
        notify();
      }
      return null;
    }
  }

  function pause() {
    paused = true;
    ['music', 'ambience'].forEach((k) => {
      if (layers[k].trackId) {
        try { layers[k].el.pause(); } catch (_) {}
      }
    });
    syncMediaSession();
    notify();
  }

  function resume() {
    paused = false;
    lastError = '';
    ['music', 'ambience'].forEach((k) => {
      const L = layers[k];
      if (L.trackId && L.blobUrl) {
        L.el.muted = false;
        L.el.volume = L.volume;
        L.el.play().then(() => {
          syncMediaSession();
          notify();
        }).catch(() => {
          paused = true;
          lastError = 'Tap Resume to start audio';
          notify();
        });
      }
    });
    syncMediaSession();
    notify();
  }

  function stopLayer(layerName) {
    clearLayer(layerName);
    lastError = '';
    if (!layers.music.trackId && !layers.ambience.trackId) paused = false;
    syncMediaSession();
    notify();
  }

  function stopAll() {
    clearLayer('music');
    clearLayer('ambience');
    paused = false;
    lastError = '';
    syncMediaSession();
    notify();
  }

  function skipTrack(delta) {
    const activeLayer = layers.music.trackId ? 'music' : (layers.ambience.trackId ? 'ambience' : 'music');
    const pool = TRACKS.filter((t) => t.layer === activeLayer);
    if (pool.length === 0) return;
    const curId = layers[activeLayer].trackId;
    const idx = pool.findIndex((t) => t.id === curId);
    const next = pool[(idx + delta + pool.length) % pool.length];
    if (next) toggleTrack(next.id);
  }

  function setLayerVolume(layerName, val) {
    const L = layers[layerName];
    if (!L) return;
    L.volume = Math.min(1, Math.max(0, Number(val)));
    if (L.blobUrl && !L.rendering) {
      L.el.volume = L.volume;
    }
  }

  function getState() {
    return {
      paused,
      error: lastError,
      musicId: layers.music.trackId,
      ambienceId: layers.ambience.trackId,
      musicRendering: layers.music.rendering,
      ambienceRendering: layers.ambience.rendering,
      musicVol: layers.music.volume,
      ambienceVol: layers.ambience.volume,
      anyActive: Boolean(layers.music.trackId || layers.ambience.trackId)
    };
  }

  function onChange(cb) {
    listeners.push(cb);
  }

  function setSkipHandler(cb) {
    onSkipCb = cb;
  }

  return {
    GENRES,
    TRACKS,
    getTrack,
    toggleTrack,
    play: toggleTrack,
    pause,
    resume,
    stopLayer,
    stopAll,
    stop: stopAll,
    skipTrack,
    setLayerVolume,
    getState,
    onChange,
    setSkipHandler
  };
})();

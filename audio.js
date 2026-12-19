// Focus OS v10 — Offline Procedural Study Music & Ambient Soundscapes (0 KB Web Audio Engine)
window.FocusAudio = (() => {
  const GENRES = [
    { id: 'favorites', name: '★ Favorites' },
    { id: 'noise',     name: 'Focus Noise' },
    { id: 'nature',    name: 'Rain & Nature' },
    { id: 'ambient',   name: 'Ambient & Lo-Fi' },
    { id: 'binaural',  name: 'Binaural & Beats' }
  ];

  const TRACKS = [
    // FOCUS NOISE
    { id: 'brown_noise',    genre: 'noise',    name: 'Brown Noise',         sub: 'Deep warm low-frequency rumble' },
    { id: 'deep_brown',     genre: 'noise',    name: 'Sub Bass Brown',      sub: 'Ultra-low muffled focus hum' },
    { id: 'pink_noise',     genre: 'noise',    name: 'Pink Noise',          sub: 'Balanced natural acoustic mask' },
    { id: 'white_soft',     genre: 'noise',    name: 'Soft White Noise',    sub: 'Filtered crisp static blanket' },
    { id: 'fan_hum',        genre: 'noise',    name: 'Desk Fan Hum',        sub: 'Steady airflow & subtle motor' },
    { id: 'cabin_drone',    genre: 'noise',    name: 'Airplane Cabin',      sub: 'Smooth pressurized cabin hush' },

    // RAIN & NATURE
    { id: 'light_rain',     genre: 'nature',   name: 'Light Rain',          sub: 'Gentle steady drizzle outside' },
    { id: 'heavy_monsoon',  genre: 'nature',   name: 'Heavy Monsoon',       sub: 'Dense downpour & roof patter' },
    { id: 'rain_window',    genre: 'nature',   name: 'Rain on Window',      sub: 'Muffled indoor glass rainfall' },
    { id: 'distant_thunder',genre: 'nature',   name: 'Rain & Distant Thunder', sub: 'Soft rain with rolling low rumbles' },
    { id: 'forest_wind',    genre: 'nature',   name: 'Forest Wind',         sub: 'Slow breeze through tall pines' },
    { id: 'ocean_waves',    genre: 'nature',   name: 'Ocean Waves',         sub: 'Rhythmic slow rolling surf' },
    { id: 'creek_stream',   genre: 'nature',   name: 'Mountain Creek',      sub: 'Bright trickling water stream' },
    { id: 'night_crickets', genre: 'nature',   name: 'Quiet Night Air',     sub: 'Soft evening air & distant crickets' },

    // AMBIENT & LO-FI
    { id: 'lofi_rhodes',    genre: 'ambient',  name: 'Lo-Fi Warm Rhodes',   sub: 'Slow jazzy chord drift + soft vinyl' },
    { id: 'midnight_pad',   genre: 'ambient',  name: 'Midnight Synth Pad',  sub: 'Lush dark atmospheric chord wash' },
    { id: 'piano_drift',    genre: 'ambient',  name: 'Minimal Piano Drift', sub: 'Sparse gentle ambient keys' },
    { id: 'space_drift',    genre: 'ambient',  name: 'Deep Space Drift',    sub: 'Harmonic celestial drone' },
    { id: 'singing_bowl',   genre: 'ambient',  name: 'Meditation Bowl',     sub: 'Resonant Tibetan harmonic shimmer' },
    { id: 'vinyl_crackle',  genre: 'ambient',  name: 'Warm Vinyl Crackle',  sub: 'Analog record dust & soft room tone' },

    // BINAURAL & BEATS
    { id: 'gamma_40',       genre: 'binaural', name: '40 Hz Gamma Focus',   sub: 'Peak alertness & analytical recall' },
    { id: 'beta_14',        genre: 'binaural', name: '14 Hz Beta Study',    sub: 'Active problem solving (use headphones)' },
    { id: 'alpha_10',       genre: 'binaural', name: '10 Hz Alpha Flow',    sub: 'Calm sustained reading & retention' },
    { id: 'theta_6',        genre: 'binaural', name: '6 Hz Theta Deep',     sub: 'Deep meditative slow-wave drift' },
    { id: 'isochronic_12',  genre: 'binaural', name: '12 Hz Study Pulse',   sub: 'Gentle rhythmic pulse (no headphones needed)' }
  ];

  let ctx = null;
  let masterGain = null;
  let activeNodes = [];
  let activeTimers = [];
  let currentTrackId = null;
  let volume = 0.45;
  let noiseBufCache = {};

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function getNoiseBuffer(type) {
    if (noiseBufCache[type]) return noiseBufCache[type];
    const sr = ctx.sampleRate;
    const len = sr * 4; // 4-second seamless loop
    const buf = ctx.createBuffer(2, len, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }
      } else if (type === 'brown') {
        let last = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          data[i] = last * 3.5;
        }
      } else if (type === 'crackle') {
        for (let i = 0; i < len; i++) {
          const r = Math.random();
          if (r > 0.9986) data[i] = (Math.random() * 2 - 1) * 0.65;
          else if (r > 0.994) data[i] = (Math.random() * 2 - 1) * 0.14;
          else data[i] = (Math.random() * 2 - 1) * 0.012;
        }
      }
      // Crossfade last 2048 samples into start for seamless loop
      const fade = 2048;
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        data[i] = data[i] * t + data[len - fade + i] * (1 - t);
      }
    }
    noiseBufCache[type] = buf;
    return buf;
  }

  function addNode(n) {
    activeNodes.push(n);
    return n;
  }

  function addTimer(id) {
    activeTimers.push(id);
    return id;
  }

  function makeNoiseLoop(type, gainVal, filterCfg = null) {
    const src = addNode(ctx.createBufferSource());
    src.buffer = getNoiseBuffer(type);
    src.loop = true;

    let head = src;
    if (filterCfg) {
      const flts = Array.isArray(filterCfg) ? filterCfg : [filterCfg];
      for (const cfg of flts) {
        const f = addNode(ctx.createBiquadFilter());
        f.type = cfg.type;
        f.frequency.value = cfg.freq;
        if (cfg.Q) f.Q.value = cfg.Q;
        if (cfg.gain) f.gain.value = cfg.gain;
        head.connect(f);
        head = f;
      }
    }
    const g = addNode(ctx.createGain());
    g.gain.value = gainVal;
    head.connect(g);
    g.connect(masterGain);
    src.start();
    return { src, gain: g, lastNode: head };
  }

  function makeLfo(rateHz, depth, targetParam, type = 'sine') {
    const lfo = addNode(ctx.createOscillator());
    const lfoGain = addNode(ctx.createGain());
    lfo.type = type;
    lfo.frequency.value = rateHz;
    lfoGain.gain.value = depth;
    lfo.connect(lfoGain);
    lfoGain.connect(targetParam);
    lfo.start();
    return lfo;
  }

  function playNote(freq, startOffset, dur, vol, wave = 'sine', cutoff = 1400) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, now);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.18, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(flt);
    flt.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  function buildBinaural(carrierHz, beatHz, padNoise = true) {
    const merger = addNode(ctx.createChannelMerger(2));
    const oscL = addNode(ctx.createOscillator());
    const oscR = addNode(ctx.createOscillator());
    const gL = addNode(ctx.createGain());
    const gR = addNode(ctx.createGain());

    oscL.type = 'sine';
    oscR.type = 'sine';
    oscL.frequency.value = carrierHz;
    oscR.frequency.value = carrierHz + beatHz;
    gL.gain.value = 0.22;
    gR.gain.value = 0.22;

    oscL.connect(gL);
    oscR.connect(gR);
    gL.connect(merger, 0, 0);
    gR.connect(merger, 0, 1);
    merger.connect(masterGain);

    oscL.start();
    oscR.start();

    if (padNoise) {
      makeNoiseLoop('brown', 0.14, { type: 'lowpass', freq: 380 });
    }
  }

  function startTrackEngine(id) {
    switch (id) {
      case 'brown_noise':
        makeNoiseLoop('brown', 0.65, { type: 'lowpass', freq: 620 });
        break;

      case 'deep_brown':
        makeNoiseLoop('brown', 0.85, { type: 'lowpass', freq: 240 });
        break;

      case 'pink_noise':
        makeNoiseLoop('pink', 0.55, { type: 'lowpass', freq: 2600 });
        break;

      case 'white_soft':
        makeNoiseLoop('white', 0.22, [
          { type: 'highpass', freq: 220 },
          { type: 'lowpass', freq: 3400 }
        ]);
        break;

      case 'fan_hum': {
        makeNoiseLoop('brown', 0.5, { type: 'lowpass', freq: 440 });
        makeNoiseLoop('pink', 0.18, { type: 'bandpass', freq: 880, Q: 0.9 });
        const motor = addNode(ctx.createOscillator());
        const mg = addNode(ctx.createGain());
        motor.type = 'sine';
        motor.frequency.value = 116;
        mg.gain.value = 0.045;
        motor.connect(mg);
        mg.connect(masterGain);
        motor.start();
        break;
      }

      case 'cabin_drone': {
        makeNoiseLoop('brown', 0.65, { type: 'lowpass', freq: 320 });
        makeNoiseLoop('pink', 0.14, { type: 'bandpass', freq: 650, Q: 1.2 });
        const hum = addNode(ctx.createOscillator());
        const hg = addNode(ctx.createGain());
        hum.type = 'triangle';
        hum.frequency.value = 82;
        hg.gain.value = 0.035;
        hum.connect(hg);
        hg.connect(masterGain);
        hum.start();
        break;
      }

      case 'light_rain':
        makeNoiseLoop('pink', 0.42, [
          { type: 'highpass', freq: 600 },
          { type: 'lowpass', freq: 4200 }
        ]);
        makeNoiseLoop('brown', 0.22, { type: 'lowpass', freq: 480 });
        break;

      case 'heavy_monsoon': {
        makeNoiseLoop('pink', 0.62, [
          { type: 'highpass', freq: 320 },
          { type: 'lowpass', freq: 5200 }
        ]);
        const sub = makeNoiseLoop('brown', 0.55, { type: 'lowpass', freq: 520 });
        makeLfo(0.11, 0.1, sub.gain.gain);
        break;
      }

      case 'rain_window':
        makeNoiseLoop('pink', 0.45, { type: 'lowpass', freq: 1150 });
        makeNoiseLoop('brown', 0.35, { type: 'lowpass', freq: 360 });
        makeNoiseLoop('crackle', 0.22, { type: 'bandpass', freq: 1800, Q: 1.4 });
        break;

      case 'distant_thunder': {
        makeNoiseLoop('pink', 0.42, [
          { type: 'highpass', freq: 500 },
          { type: 'lowpass', freq: 3200 }
        ]);
        makeNoiseLoop('brown', 0.3, { type: 'lowpass', freq: 420 });
        const triggerThunder = () => {
          if (!ctx || currentTrackId !== 'distant_thunder') return;
          const src = ctx.createBufferSource();
          src.buffer = getNoiseBuffer('brown');
          const flt = ctx.createBiquadFilter();
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(140, ctx.currentTime);
          flt.frequency.exponentialRampToValueAtTime(55, ctx.currentTime + 3.8);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, ctx.currentTime);
          g.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 0.6);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 4.4);
          src.connect(flt);
          flt.connect(g);
          g.connect(masterGain);
          src.start();
          src.stop(ctx.currentTime + 4.5);
          addTimer(setTimeout(triggerThunder, 7000 + Math.random() * 11000));
        };
        addTimer(setTimeout(triggerThunder, 2500));
        break;
      }

      case 'forest_wind': {
        const w1 = makeNoiseLoop('pink', 0.38, { type: 'bandpass', freq: 540, Q: 1.8 });
        makeLfo(0.09, 260, w1.lastNode.frequency);
        makeLfo(0.07, 0.14, w1.gain.gain);
        makeNoiseLoop('brown', 0.24, { type: 'lowpass', freq: 280 });
        break;
      }

      case 'ocean_waves': {
        const surf = makeNoiseLoop('pink', 0.36, { type: 'lowpass', freq: 900 });
        makeLfo(0.125, 0.24, surf.gain.gain);
        makeLfo(0.125, 450, surf.lastNode.frequency);
        makeNoiseLoop('brown', 0.32, { type: 'lowpass', freq: 240 });
        break;
      }

      case 'creek_stream': {
        const c1 = makeNoiseLoop('pink', 0.34, { type: 'bandpass', freq: 1450, Q: 1.5 });
        makeLfo(0.35, 340, c1.lastNode.frequency);
        const c2 = makeNoiseLoop('white', 0.12, { type: 'bandpass', freq: 3100, Q: 2.2 });
        makeLfo(0.52, 0.05, c2.gain.gain);
        makeNoiseLoop('brown', 0.2, { type: 'lowpass', freq: 380 });
        break;
      }

      case 'night_crickets': {
        makeNoiseLoop('brown', 0.22, { type: 'lowpass', freq: 280 });
        const chirp = () => {
          if (!ctx || currentTrackId !== 'night_crickets') return;
          const base = 3900 + Math.random() * 350;
          for (let i = 0; i < 3; i++) {
            playNote(base, i * 0.09, 0.06, 0.032, 'sine', 6000);
          }
          addTimer(setTimeout(chirp, 1600 + Math.random() * 2600));
        };
        addTimer(setTimeout(chirp, 600));
        break;
      }

      case 'lofi_rhodes': {
        // Warm jazzy maj7 / min9 progression + vinyl crackle
        makeNoiseLoop('crackle', 0.18, { type: 'highpass', freq: 900 });
        makeNoiseLoop('brown', 0.12, { type: 'lowpass', freq: 240 });
        const chords = [
          [261.63, 329.63, 392.00, 493.88], // Cmaj7
          [220.00, 261.63, 329.63, 392.00], // Am7
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [196.00, 246.94, 293.66, 392.00]  // G6
        ];
        let step = 0;
        const nextChord = () => {
          if (!ctx || currentTrackId !== 'lofi_rhodes') return;
          const notes = chords[step % chords.length];
          notes.forEach((f, idx) => {
            playNote(f, idx * 0.07, 3.9, 0.068, 'triangle', 920);
            playNote(f * 0.5, idx * 0.07, 3.8, 0.03, 'sine', 420);
          });
          step++;
          addTimer(setTimeout(nextChord, 4200));
        };
        nextChord();
        break;
      }

      case 'midnight_pad': {
        const freqs = [110, 164.81, 220, 261.63, 329.63];
        freqs.forEach((f, i) => {
          const osc = addNode(ctx.createOscillator());
          const flt = addNode(ctx.createBiquadFilter());
          const g = addNode(ctx.createGain());
          osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
          osc.frequency.value = f + (i - 2) * 0.25;
          flt.type = 'lowpass';
          flt.frequency.value = 540;
          g.gain.value = 0.045;
          makeLfo(0.06 + i * 0.015, 160, flt.frequency);
          osc.connect(flt);
          flt.connect(g);
          g.connect(masterGain);
          osc.start();
        });
        break;
      }

      case 'piano_drift': {
        const scale = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25];
        makeNoiseLoop('brown', 0.08, { type: 'lowpass', freq: 220 });
        const playKey = () => {
          if (!ctx || currentTrackId !== 'piano_drift') return;
          const f = scale[Math.floor(Math.random() * scale.length)];
          playNote(f, 0, 3.2, 0.09, 'triangle', 1200);
          if (Math.random() > 0.45) {
            playNote(f * 0.5, 0.05, 3.6, 0.05, 'sine', 600);
          }
          addTimer(setTimeout(playKey, 1500 + Math.random() * 2100));
        };
        playKey();
        break;
      }

      case 'space_drift': {
        const ratios = [65.41, 98.00, 130.81, 196.00, 293.66];
        ratios.forEach((f, i) => {
          const osc = addNode(ctx.createOscillator());
          const g = addNode(ctx.createGain());
          osc.type = 'sine';
          osc.frequency.value = f;
          g.gain.value = 0.06 / (1 + i * 0.25);
          makeLfo(0.04 + i * 0.01, g.gain.value * 0.45, g.gain);
          osc.connect(g);
          g.connect(masterGain);
          osc.start();
        });
        break;
      }

      case 'singing_bowl': {
        const partials = [216, 434.2, 651.5, 868.1];
        const strike = () => {
          if (!ctx || currentTrackId !== 'singing_bowl') return;
          partials.forEach((f, idx) => {
            playNote(f, 0, 7.5 - idx * 0.8, 0.085 / (idx + 1), 'sine', 2400);
          });
          addTimer(setTimeout(strike, 7200));
        };
        strike();
        break;
      }

      case 'vinyl_crackle':
        makeNoiseLoop('crackle', 0.38, { type: 'bandpass', freq: 2100, Q: 0.8 });
        makeNoiseLoop('brown', 0.22, { type: 'lowpass', freq: 260 });
        break;

      case 'gamma_40':
        buildBinaural(240, 40, true);
        break;

      case 'beta_14':
        buildBinaural(210, 14, true);
        break;

      case 'alpha_10':
        buildBinaural(190, 10, true);
        break;

      case 'theta_6':
        buildBinaural(160, 6, true);
        break;

      case 'isochronic_12': {
        const osc = addNode(ctx.createOscillator());
        const g = addNode(ctx.createGain());
        osc.type = 'sine';
        osc.frequency.value = 220;
        g.gain.value = 0.14;
        makeLfo(12, 0.11, g.gain, 'sine');
        osc.connect(g);
        g.connect(masterGain);
        osc.start();
        makeNoiseLoop('brown', 0.18, { type: 'lowpass', freq: 340 });
        break;
      }
    }
  }

  function stop() {
    activeTimers.forEach((t) => clearTimeout(t));
    activeTimers = [];
    activeNodes.forEach((n) => {
      try { if (typeof n.stop === 'function') n.stop(); } catch (_) {}
      try { n.disconnect(); } catch (_) {}
    });
    activeNodes = [];
    currentTrackId = null;
  }

  function play(trackId) {
    if (!trackId) {
      stop();
      return null;
    }
    if (currentTrackId === trackId) {
      stop();
      return null;
    }
    stop();
    ensureContext();
    currentTrackId = trackId;
    startTrackEngine(trackId);
    return currentTrackId;
  }

  function setVolume(val) {
    volume = Math.min(1, Math.max(0, Number(val)));
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.04);
    }
  }

  function getVolume() { return volume; }
  function getCurrentId() { return currentTrackId; }
  function getTrack(id) { return TRACKS.find((t) => t.id === id) || null; }

  return { GENRES, TRACKS, play, stop, setVolume, getVolume, getCurrentId, getTrack };
})();

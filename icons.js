window.FocusIcons = (() => {
  const UI = {
    gear: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.39 1.26 1 1.51.2.09.42.14.65.14H21a2 2 0 1 1 0 4h-.09c-.66 0-1.26.39-1.51 1z"/></svg>`,
    play: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="7,4 20,12 7,20"/></svg>`,
    pause: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`,
    prev: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"><line x1="6" y1="5" x2="6" y2="19"/><polygon points="18,5 8,12 18,19" fill="currentColor" stroke="none"/></svg>`,
    next: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"><polygon points="6,5 16,12 6,19" fill="currentColor" stroke="none"/><line x1="18" y1="5" x2="18" y2="19"/></svg>`,
    shuffle: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>`,
    loop: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`,
    loopOne: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`,
    search: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>`,
    link: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
    speaker: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    musicNote: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
    radio: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>`,
    palette: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".7" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".7" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".7" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".7" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.12-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/></svg>`,
    typeGlyph: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>`,
    clock: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>`,
    database: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/></svg>`,
    info: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    chevronRight: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
    arrowLeft: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="11 18 5 12 11 6"/></svg>`
  };

  const PACKS = [
    { id: 'knight',            name: 'Knight',            src: './studycon-knight.webp?v=8',             frames: 10 },
    { id: 'general',           name: 'General',           src: './studycon-general.webp?v=8',            frames: 10 },
    { id: 'hamster-white',     name: 'White Hamster',     src: './studycon-hamster-white.webp?v=8',      frames: 10 },
    { id: 'dragon',            name: 'Blue Dragon',       src: './studycon-dragon.webp?v=8',             frames: 10 },
    { id: 'hamster-gold',      name: 'Golden Hamster',    src: './studycon-hamster-gold.webp?v=8',       frames: 10 },
    { id: 'murim-swordsman',   name: 'Murim Swordsman',   src: './studycon-murim-swordsman.webp?v=21',   frames: 10 },
    { id: 'joseon-scholar',    name: 'Joseon Scholar',    src: './studycon-joseon-scholar.webp?v=21',    frames: 10 },
    { id: 'greek-philosopher', name: 'Greek Philosopher', src: './studycon-greek-philosopher.webp?v=21', frames: 10 },
    { id: 'onmyoji-mystic',    name: 'Onmyoji Mystic',    src: './studycon-onmyoji-mystic.webp?v=21',    frames: 10 },
    { id: 'med-student',       name: 'Med Student',       src: './studycon-med-student.webp?v=21',       frames: 10, pixelated: true },
    { id: 'aging-sage',        name: 'Aging Sage',        src: './studycon-aging-sage.webp?v=21',        frames: 10 },
    { id: 'line',              name: 'Minimal Line',      src: null,                                     frames: 6  }
  ];

  function getPack(packId) {
    return PACKS.find((p) => p.id === packId) || PACKS[0];
  }

  // Exact 10-stage ladder (0:00–0:59 -> stage 0, 1h -> 1, ..., 8h -> 8, 10h+ -> 9)
  // Minimal Line retains its 6-stage vector desk ladder
  function getStudyTier(totalSeconds, packId = 'knight') {
    const pack = getPack(packId);
    const h = Math.max(0, totalSeconds) / 3600;

    if (pack.src) {
      if (h >= 10) return { level: 9, label: '10h+' };
      if (h >= 8)  return { level: 8, label: '8h+' };
      if (h >= 7)  return { level: 7, label: '7h+' };
      if (h >= 6)  return { level: 6, label: '6h+' };
      if (h >= 5)  return { level: 5, label: '5h+' };
      if (h >= 4)  return { level: 4, label: '4h+' };
      if (h >= 3)  return { level: 3, label: '3h+' };
      if (h >= 2)  return { level: 2, label: '2h+' };
      if (h >= 1)  return { level: 1, label: '1h+' };
      return { level: 0, label: '0h+' };
    }

    if (h >= 12) return { level: 5, label: '12h+ · On Fire' };
    if (h >= 10) return { level: 4, label: '10h+ · Locked In' };
    if (h >= 7)  return { level: 3, label: '7h+ · Deep Work' };
    if (h >= 4)  return { level: 2, label: '4h+ · Focused' };
    if (h >= 1)  return { level: 1, label: '1h+ · Started' };
    return { level: 0, label: '0h · Idle' };
  }

  function renderLineSvg(level) {
    const deskAndLamp = `
      <line x1="12" y1="54" x2="68" y2="54"/>
      <line x1="16" y1="54" x2="16" y2="70"/>
      <line x1="64" y1="54" x2="64" y2="70"/>
      <line x1="16" y1="60" x2="64" y2="60"/>
      <path d="M56 54 L56 42 L51 34 L62 34 L58 42"/>
    `;

    if (level === 0) {
      return `<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${deskAndLamp}</svg>`;
    }

    const personBase = `
      <circle cx="34" cy="31" r="7.5"/>
      <path d="M21 54 C21 44 26 40 34 40 C42 40 47 44 47 54"/>
    `;
    const lampGlow = `
      <line x1="48" y1="44" x2="45" y2="47"/>
      <line x1="53" y1="45" x2="52" y2="49"/>
    `;
    const headband = `
      <line x1="26.5" y1="29" x2="41.5" y2="29"/>
      <path d="M26.5 29 L21 26 M26.5 29 L20 31.5"/>
    `;
    const sparks = `
      <line x1="16" y1="20" x2="19" y2="23"/>
      <line x1="49" y1="20" x2="46" y2="23"/>
      <line x1="34" y1="13" x2="34" y2="17"/>
    `;
    const flameSmall = `<path d="M29 22 C28 17 32 14 34 10 C36 14 40 17 39 22"/>`;
    const flameBlaze = `
      <path d="M24 26 C21 19 25 14 27 16 C28 11 32 7 34 4 C36 8 40 11 40 16 C43 14 46 19 43 26"/>
      <path d="M31 21 C31 17 33 15 34 12 C35 15 37 17 37 21"/>
    `;

    let extra = '';
    if (level >= 1) extra += personBase + lampGlow;
    if (level >= 2) extra += headband;
    if (level === 3) extra += sparks;
    if (level === 4) extra += flameSmall;
    if (level >= 5) extra += flameBlaze;

    return `<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${deskAndLamp}${extra}</svg>`;
  }

  function renderStudyIcon(totalSeconds, packId = 'knight', overrideStage = null) {
    const pack = getPack(packId);
    const tier = getStudyTier(totalSeconds, pack.id);
    const stage = overrideStage !== null ? overrideStage : tier.level;

    if (!pack.src) {
      return renderLineSvg(Math.min(5, Math.max(0, stage)));
    }

    const clamped = Math.min(pack.frames - 1, Math.max(0, stage));
    const posPct = ((clamped / (pack.frames - 1)) * 100).toFixed(4);
    const spriteCls = pack.pixelated ? 'studycon-sprite pixelated' : 'studycon-sprite';
    return `<div class="${spriteCls}" style="background-image:url('${pack.src}');background-position:${posPct}% 0;" role="img" aria-label="${pack.name} stage ${clamped + 1}"></div>`;
  }

  return { UI, PACKS, getPack, getStudyTier, renderStudyIcon };
})();

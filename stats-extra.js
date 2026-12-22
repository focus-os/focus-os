// Focus OS v10 — Trend Analytics, Side-by-Side Compare, and Shareable Daily Card PNG
window.FocusStatsExtra = (() => {
  const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const WEEKDAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const MONO_SHADES = ['#FFFFFF', '#A6A6A6', '#666666', '#3B3B3B', '#D4D4D4', '#858585'];

  let ctx = {
    trendRange: 60,         // 30 | 60 | 90 | 365
    trendSubject: 'all',
    trendInspectIdx: null,
    cmpMode: 'day',         // 'day' | 'week' | 'month'
    cmpA: null,
    cmpB: null
  };

  function pad2(n) { return String(n).padStart(2, '0'); }
  function parseKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return { y, m, d };
  }
  function makeKey(y, m, d) { return `${y}-${pad2(m)}-${pad2(d)}`; }
  function dateFromKey(key) {
    const { y, m, d } = parseKey(key);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }
  function addDaysKey(key, delta) {
    const dt = dateFromKey(key);
    dt.setDate(dt.getDate() + delta);
    return makeKey(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }
  function getMondayKey(key) {
    const dt = dateFromKey(key);
    const dow = (dt.getDay() + 6) % 7;
    dt.setDate(dt.getDate() - dow);
    return makeKey(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }
  function getDayWindow(dateKey, resetHour) {
    const { y, m, d } = parseKey(dateKey);
    const start = new Date(y, m - 1, d, resetHour, 0, 0, 0).getTime();
    return { start, end: start + 86400000 };
  }
  function fmtHMS(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h}:${pad2(m)}:${pad2(sec)}`;
  }
  function fmtHM(ms) {
    const totalMin = Math.floor(Math.max(0, ms) / 60000);
    return `${Math.floor(totalMin / 60)}:${pad2(totalMin % 60)}`;
  }
  function fmtCompact(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  }
  function fmtClock(ms) {
    const d = new Date(ms);
    const h = d.getHours();
    const m = d.getMinutes();
    const ap = h < 12 ? 'AM' : 'PM';
    return `${ap} ${h % 12 || 12}:${pad2(m)}`;
  }
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }
  function subjColor(subjectId, subjects, monochrome) {
    const idx = Math.max(0, subjects.findIndex((s) => s.id === subjectId));
    if (monochrome) return MONO_SHADES[idx % MONO_SHADES.length];
    return subjects[idx]?.color || '#FFFFFF';
  }

  function buildDayMap(appState, subjectFilter = 'all') {
    const resetH = appState.settings.dayResetHour;
    const map = {};
    const ensure = (key) => {
      if (!map[key]) {
        map[key] = { key, totalMs: 0, maxSesMs: 0, bySubj: {}, breakMs: 0, hourlyMs: new Array(24).fill(0) };
      }
      return map[key];
    };

    const allSessions = [...appState.sessions];
    if (appState.running && appState.running.pomoPhase !== 'break') {
      allSessions.push({
        subjectId: appState.running.subjectId,
        startTime: appState.running.startTime,
        endTime: Date.now()
      });
    }

    for (const s of allSessions) {
      if (subjectFilter !== 'all' && s.subjectId !== subjectFilter) continue;
      if (s.endTime <= s.startTime) continue;
      let cursor = s.startTime;
      while (cursor < s.endTime) {
        const key = FocusDB.getStudyDateKey(cursor, resetH);
        const { start: winStart, end: winEnd } = getDayWindow(key, resetH);
        const chunkEnd = Math.min(s.endTime, winEnd);
        const dur = chunkEnd - cursor;
        if (dur > 0) {
          const rec = ensure(key);
          rec.totalMs += dur;
          if (dur > rec.maxSesMs) rec.maxSesMs = dur;
          rec.bySubj[s.subjectId] = (rec.bySubj[s.subjectId] || 0) + dur;
          let hc = cursor;
          while (hc < chunkEnd) {
            const hi = Math.min(23, Math.max(0, Math.floor((hc - winStart) / 3600000)));
            const he = winStart + (hi + 1) * 3600000;
            const hs = Math.min(chunkEnd, he);
            rec.hourlyMs[hi] += hs - hc;
            hc = hs;
          }
        }
        cursor = chunkEnd;
      }
    }

    for (const b of appState.breaks) {
      if (b.endTime <= b.startTime) continue;
      let cursor = b.startTime;
      while (cursor < b.endTime) {
        const key = FocusDB.getStudyDateKey(cursor, resetH);
        const { end: winEnd } = getDayWindow(key, resetH);
        const chunkEnd = Math.min(b.endTime, winEnd);
        const dur = chunkEnd - cursor;
        if (dur > 0) ensure(key).breakMs += dur;
        cursor = chunkEnd;
      }
    }
    return map;
  }

  // ==================== TREND VIEW ====================
  function renderTrend(container, appState) {
    const resetH = appState.settings.dayResetHour;
    const todayKey = FocusDB.getStudyDateKey(Date.now(), resetH);
    const dayMap = buildDayMap(appState, ctx.trendSubject);
    const n = ctx.trendRange;

    // Need 29 extra prior days to compute an accurate 30-day rolling avg from day 0
    const allKeys = [];
    for (let i = n + 29; i >= 0; i--) allKeys.push(addDaysKey(todayKey, -i));
    const vals = allKeys.map((k) => dayMap[k]?.totalMs || 0);

    const series = [];
    for (let i = 30; i < allKeys.length; i++) {
      let sum7 = 0, sum30 = 0;
      for (let j = i - 6; j <= i; j++) sum7 += vals[j];
      for (let j = i - 29; j <= i; j++) sum30 += vals[j];
      series.push({
        key: allKeys[i],
        ms: vals[i],
        avg7: sum7 / 7,
        avg30: sum30 / 30,
        rec: dayMap[allKeys[i]] || null
      });
    }

    const latest = series[series.length - 1] || { avg7: 0, avg30: 0 };
    const prev7Idx = Math.max(0, series.length - 8);
    const prev7Avg = series[prev7Idx]?.avg7 || 0;
    const delta7 = latest.avg7 - prev7Avg;
    const deltaSign = delta7 >= 0 ? '+' : '-';

    const goalMs = (Number(appState.settings.dailyGoalHours) || 0) * 3600000;
    const streakMinMs = (Number(appState.settings.streakMinMin) || 30) * 60000;
    const activeCount = series.filter((s) => s.ms >= streakMinMs).length;
    const consistencyPct = Math.round((activeCount / Math.max(1, series.length)) * 100);
    const goalHitCount = goalMs > 0 ? series.filter((s) => s.ms >= goalMs).length : 0;

    // Build rolling average SVG
    const W = 340, H = 158, padT = 14, padB = 22, padL = 8, padR = 8;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxMs = Math.max(3600000, goalMs, ...series.map((s) => Math.max(s.ms, s.avg7, s.avg30)));
    const slotW = plotW / Math.max(1, series.length);
    const barW = Math.max(1.2, slotW * 0.68);
    const yAt = (ms) => padT + plotH - (ms / maxMs) * plotH;
    const xAt = (idx) => padL + (idx + 0.5) * slotW;

    const lineColor = appState.settings.monochrome ? '#FFFFFF' : (appState.settings.stepLineColor || '#FF6B1A');

    let barsSvg = '';
    let path7 = '', path30 = '';
    series.forEach((s, i) => {
      const cx = xAt(i);
      const bh = (s.ms / maxMs) * plotH;
      const by = padT + plotH - bh;
      const isSel = ctx.trendInspectIdx === i;
      if (s.ms > 0) {
        barsSvg += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${isSel ? '#FFFFFF' : 'rgba(255,255,255,0.22)'}"/>`;
      }
      // Invisible wide hit area for smooth tap-to-inspect
      barsSvg += `<rect x="${(padL + i * slotW).toFixed(1)}" y="${padT}" width="${slotW.toFixed(1)}" height="${plotH}" fill="transparent" class="tap-hit" data-trend-idx="${i}"/>`;
      path7 += `${i === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${yAt(s.avg7).toFixed(1)} `;
      path30 += `${i === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${yAt(s.avg30).toFixed(1)} `;
    });

    let goalLineSvg = '';
    if (goalMs > 0) {
      const gy = yAt(goalMs).toFixed(1);
      goalLineSvg = `
        <line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-dasharray="3,3"/>
        <text x="${W - padR}" y="${(Number(gy) - 3).toFixed(1)}" text-anchor="end" fill="#9E9E9E" font-size="7.5">Goal ${appState.settings.dailyGoalHours}h</text>
      `;
    }

    const tickIdxs = [0, Math.floor((series.length - 1) * 0.33), Math.floor((series.length - 1) * 0.66), series.length - 1];
    const xTicks = tickIdxs.map((idx) => {
      const p = parseKey(series[idx].key);
      const anchor = idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle';
      return `<text x="${xAt(idx).toFixed(1)}" y="${H - 4}" text-anchor="${anchor}" fill="#707070" font-size="8.5">${p.m}/${p.d}</text>`;
    }).join('');

    // Weekly momentum (last 8 calendar weeks)
    const curMon = getMondayKey(todayKey);
    const weeks8 = [];
    for (let w = 7; w >= 0; w--) {
      const mon = addDaysKey(curMon, -w * 7);
      let tot = 0;
      for (let d = 0; d < 7; d++) tot += (dayMap[addDaysKey(mon, d)]?.totalMs || 0);
      const p = parseKey(mon);
      weeks8.push({ label: `${p.m}/${p.d}`, totalMs: tot });
    }
    const maxW = Math.max(3600000, ...weeks8.map((w) => w.totalMs));
    const wSlot = plotW / 8;
    const wBarW = wSlot * 0.62;
    const weekBarsSvg = weeks8.map((w, i) => {
      const cx = padL + (i + 0.5) * wSlot;
      const bh = (w.totalMs / maxW) * (108 - 28);
      const by = 108 - 20 - bh;
      const isCur = i === 7;
      return `
        <rect x="${(cx - wBarW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${wBarW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${isCur ? lineColor : 'rgba(255,255,255,0.75)'}"/>
        <text x="${cx.toFixed(1)}" y="${Math.max(10, by - 4).toFixed(1)}" text-anchor="middle" fill="#9E9E9E" font-size="8">${Math.round(w.totalMs / 3600000)}h</text>
        <text x="${cx.toFixed(1)}" y="104" text-anchor="middle" fill="#707070" font-size="8">${w.label}</text>
      `;
    }).join('');

    let inspectHtml = '<div class="inspect-strip muted-xs">Tap any bar above to inspect daily total &amp; rolling averages.</div>';
    if (ctx.trendInspectIdx !== null && series[ctx.trendInspectIdx]) {
      const it = series[ctx.trendInspectIdx];
      const dt = dateFromKey(it.key);
      const p = parseKey(it.key);
      inspectHtml = `
        <div class="inspect-strip tabular">
          <span><strong>${DAY_NAMES[dt.getDay()]} ${p.m}/${p.d}</strong> · Day ${fmtCompact(it.ms)}</span>
          <span class="muted-xs">7d avg ${fmtCompact(it.avg7)} · 30d avg ${fmtCompact(it.avg30)}</span>
        </div>
      `;
    }

    const subjOptions = [
      `<option value="all" ${ctx.trendSubject === 'all' ? 'selected' : ''}>All subjects</option>`,
      ...appState.subjects.map((s) =>
        `<option value="${s.id}" ${ctx.trendSubject === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
      )
    ].join('');

    container.innerHTML = `
      <div class="trend-wrap">
        <div class="hairline-panel trend-controls-bar">
          <select class="embedded-select" id="sel-trend-range">
            <option value="30" ${ctx.trendRange === 30 ? 'selected' : ''}>Last 30 days</option>
            <option value="60" ${ctx.trendRange === 60 ? 'selected' : ''}>Last 60 days</option>
            <option value="90" ${ctx.trendRange === 90 ? 'selected' : ''}>Last 90 days</option>
            <option value="365" ${ctx.trendRange === 365 ? 'selected' : ''}>Last 12 months</option>
          </select>
          <select class="embedded-select" id="sel-trend-subj">${subjOptions}</select>
        </div>

        <div class="hairline-panel">
          <div class="summary-metrics-grid" style="margin-bottom:0">
            <div class="sum-metric">
              <div class="sum-label">7-day rolling avg</div>
              <div class="sum-val tabular">${fmtHMS(latest.avg7)}</div>
              <div class="muted-xs tabular" style="margin-top:3px">${deltaSign}${fmtCompact(Math.abs(delta7))} vs prior wk</div>
            </div>
            <div class="sum-metric">
              <div class="sum-label">30-day rolling avg</div>
              <div class="sum-val tabular">${fmtHMS(latest.avg30)}</div>
              <div class="muted-xs tabular" style="margin-top:3px">${consistencyPct}% active (${activeCount}/${series.length}d)</div>
            </div>
          </div>
          ${goalMs > 0 ? `<div class="muted-xs" style="text-align:center;margin-top:12px;padding-top:10px;border-top:1px solid var(--line-subtle)">Daily ${appState.settings.dailyGoalHours}h goal met on <strong>${goalHitCount}</strong> of ${series.length} days (${Math.round((goalHitCount / series.length) * 100)}%)</div>` : ''}
        </div>

        <div class="hairline-panel">
          <div class="panel-title-row">
            <span class="panel-title" style="margin:0">Rolling study trend</span>
            <div class="chart-legend-top" style="margin:0">
              <span><i class="sq-sm" style="background:${lineColor}"></i> 7d avg</span>
              <span><i class="sq-sm" style="background:#FFFFFF"></i> 30d avg</span>
            </div>
          </div>
          <svg viewBox="0 0 ${W} ${H}" class="macro-svg">
            <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
            ${goalLineSvg}
            ${barsSvg}
            <path d="${path30}" fill="none" stroke="rgba(255,255,255,0.8)" stroke-width="1.3" stroke-dasharray="3,3"/>
            <path d="${path7}" fill="none" stroke="${lineColor}" stroke-width="2"/>
            ${xTicks}
          </svg>
          ${inspectHtml}
        </div>

        <div class="hairline-panel">
          <div class="panel-title">8-week total momentum</div>
          <svg viewBox="0 0 ${W} 108" class="macro-svg">
            <line x1="${padL}" y1="88" x2="${W - padR}" y2="88" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>
            ${weekBarsSvg}
          </svg>
        </div>
      </div>
    `;

    container.querySelector('#sel-trend-range').addEventListener('change', (e) => {
      ctx.trendRange = parseInt(e.target.value, 10);
      ctx.trendInspectIdx = null;
      renderTrend(container, appState);
    });
    container.querySelector('#sel-trend-subj').addEventListener('change', (e) => {
      ctx.trendSubject = e.target.value;
      ctx.trendInspectIdx = null;
      renderTrend(container, appState);
    });
    container.querySelectorAll('[data-trend-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.trendIdx, 10);
        ctx.trendInspectIdx = ctx.trendInspectIdx === idx ? null : idx;
        renderTrend(container, appState);
      });
    });
  }

  // ==================== COMPARE VIEW ====================
  function getAvailableOptions(mode, appState, todayKey) {
    const resetH = appState.settings.dayResetHour;
    const keys = new Set([todayKey]);
    for (const s of appState.sessions) {
      keys.add(FocusDB.getStudyDateKey(s.startTime, resetH));
    }

    if (mode === 'day') {
      keys.add(addDaysKey(todayKey, -1));
      return [...keys].sort().reverse().map((k) => {
        const p = parseKey(k);
        const dt = dateFromKey(k);
        return { value: k, label: `${DAY_NAMES[dt.getDay()]}, ${MONTH_NAMES[p.m - 1]} ${p.d}, ${p.y}` };
      });
    }
    if (mode === 'week') {
      const wSet = new Set([getMondayKey(todayKey), addDaysKey(getMondayKey(todayKey), -7)]);
      keys.forEach((k) => wSet.add(getMondayKey(k)));
      return [...wSet].sort().reverse().map((mon) => {
        const sun = addDaysKey(mon, 6);
        const ps = parseKey(mon), pe = parseKey(sun);
        return { value: mon, label: `${MONTH_NAMES[ps.m - 1]} ${ps.d} ~ ${MONTH_NAMES[pe.m - 1]} ${pe.d}, ${ps.y}` };
      });
    }
    // month
    const tp = parseKey(todayKey);
    const prevY = tp.m === 1 ? tp.y - 1 : tp.y;
    const prevM = tp.m === 1 ? 12 : tp.m - 1;
    const mSet = new Set([`${tp.y}-${pad2(tp.m)}`, `${prevY}-${pad2(prevM)}`]);
    keys.forEach((k) => { const p = parseKey(k); mSet.add(`${p.y}-${pad2(p.m)}`); });
    return [...mSet].sort().reverse().map((mk) => {
      const [y, m] = mk.split('-').map(Number);
      return { value: mk, label: `${MONTH_NAMES[m - 1]} ${y}` };
    });
  }

  function extractCompareSlice(mode, val, dayMap, resetHour) {
    let cum = [];
    let totalMs = 0, maxSesMs = 0, breakMs = 0, activeDays = 0;
    const bySubj = {};
    let axis = [];

    if (mode === 'day') {
      const rec = dayMap[val] || { totalMs: 0, maxSesMs: 0, bySubj: {}, breakMs: 0, hourlyMs: new Array(24).fill(0) };
      totalMs = rec.totalMs;
      maxSesMs = rec.maxSesMs;
      breakMs = rec.breakMs;
      activeDays = rec.totalMs > 0 ? 1 : 0;
      Object.assign(bySubj, rec.bySubj);
      let acc = 0;
      for (let h = 0; h < 24; h++) { acc += rec.hourlyMs[h]; cum.push(acc); }
      const midH = (resetHour + 12) % 24;
      axis = [`${resetHour}:00`, `${midH}:00`, `${resetHour}:00`];
    } else if (mode === 'week') {
      let acc = 0;
      for (let i = 0; i < 7; i++) {
        const r = dayMap[addDaysKey(val, i)];
        const ms = r?.totalMs || 0;
        if (ms > 0) activeDays++;
        totalMs += ms;
        breakMs += r?.breakMs || 0;
        if ((r?.maxSesMs || 0) > maxSesMs) maxSesMs = r.maxSesMs;
        if (r) {
          for (const [sid, v] of Object.entries(r.bySubj)) bySubj[sid] = (bySubj[sid] || 0) + v;
        }
        acc += ms;
        cum.push(acc);
      }
      axis = WEEKDAYS;
    } else {
      const [y, m] = val.split('-').map(Number);
      const dim = new Date(y, m, 0).getDate();
      let acc = 0;
      for (let d = 1; d <= 31; d++) {
        if (d <= dim) {
          const r = dayMap[makeKey(y, m, d)];
          const ms = r?.totalMs || 0;
          if (ms > 0) activeDays++;
          totalMs += ms;
          breakMs += r?.breakMs || 0;
          if ((r?.maxSesMs || 0) > maxSesMs) maxSesMs = r.maxSesMs;
          if (r) {
            for (const [sid, v] of Object.entries(r.bySubj)) bySubj[sid] = (bySubj[sid] || 0) + v;
          }
          acc += ms;
        }
        cum.push(acc);
      }
      axis = ['1', '15', '31'];
    }

    const avgMs = activeDays > 0 ? totalMs / activeDays : 0;
    return { totalMs, avgMs, maxSesMs, breakMs, activeDays, bySubj, cum, axis };
  }

  function renderCompare(container, appState) {
    const resetH = appState.settings.dayResetHour;
    const todayKey = FocusDB.getStudyDateKey(Date.now(), resetH);
    const dayMap = buildDayMap(appState);
    const opts = getAvailableOptions(ctx.cmpMode, appState, todayKey);

    if (!ctx.cmpA || !opts.find((o) => o.value === ctx.cmpA)) ctx.cmpA = opts[0]?.value;
    if (!ctx.cmpB || !opts.find((o) => o.value === ctx.cmpB)) ctx.cmpB = (opts[1] || opts[0])?.value;

    const a = extractCompareSlice(ctx.cmpMode, ctx.cmpA, dayMap, resetH);
    const b = extractCompareSlice(ctx.cmpMode, ctx.cmpB, dayMap, resetH);
    const mono = Boolean(appState.settings.monochrome);
    const lineColor = mono ? '#FFFFFF' : (appState.settings.stepLineColor || '#FF6B1A');
    const needsHalo = lineColor.toUpperCase() === '#FFFFFF';

    // Overlaid 90-deg staircase: A = white fill, B = colored 90-deg staircase line
    const n = a.cum.length;
    const maxVal = Math.max(3600000, a.cum[n - 1] || 0, b.cum[n - 1] || 0);
    const yPct = (v) => Math.min(96, Math.max(0, (v / maxVal) * 96));
    const stepW = 100 / Math.max(1, n);

    let areaD = 'M 0 100';
    let lineD = '';
    for (let i = 0; i < n; i++) {
      const x1 = (i * stepW).toFixed(3);
      const x2 = ((i + 1) * stepW).toFixed(3);
      const pyA = (100 - yPct(a.cum[i])).toFixed(2);
      const pyB = (100 - yPct(b.cum[i])).toFixed(2);
      areaD += ` L ${x1} ${pyA} L ${x2} ${pyA}`;
      lineD += i === 0 ? `M ${x1} ${pyB} L ${x2} ${pyB}` : ` L ${x1} ${pyB} L ${x2} ${pyB}`;
    }
    areaD += ' L 100 100 Z';

    const deltaTot = a.totalMs - b.totalMs;
    const deltaSign = deltaTot >= 0 ? '+' : '-';

    // Paired subject comparison bars
    const maxSubj = Math.max(60000, ...appState.subjects.map((s) => Math.max(a.bySubj[s.id] || 0, b.bySubj[s.id] || 0)));
    const subjRows = appState.subjects.map((s) => {
      const va = a.bySubj[s.id] || 0;
      const vb = b.bySubj[s.id] || 0;
      const d = va - vb;
      const col = subjColor(s.id, appState.subjects, mono);
      return `
        <div class="cmp-subj-item">
          <div class="cmp-subj-head">
            <span class="inline-leg-item"><i class="sq-sm" style="background:${col}"></i>${escapeHtml(s.name)}</span>
            <span class="muted-xs tabular">A ${fmtCompact(va)} · B ${fmtCompact(vb)} (${d >= 0 ? '+' : '-'}${fmtCompact(Math.abs(d))})</span>
          </div>
          <div class="cmp-bar-pair">
            <div class="cmp-track"><div class="cmp-fill-a" style="width:${((va / maxSubj) * 100).toFixed(1)}%"></div></div>
            <div class="cmp-track"><div class="cmp-fill-b" style="width:${((vb / maxSubj) * 100).toFixed(1)}%;background:${lineColor}"></div></div>
          </div>
        </div>
      `;
    }).join('');

    const optHtml = (sel) => opts.map((o) =>
      `<option value="${o.value}" ${o.value === sel ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
    ).join('');

    container.innerHTML = `
      <div class="trend-wrap">
        <div class="sub-switch" style="margin-bottom:16px">
          <button class="sub-switch-btn ${ctx.cmpMode === 'day' ? 'active' : ''}" data-cmode="day">Day</button>
          <span class="sub-switch-sep">|</span>
          <button class="sub-switch-btn ${ctx.cmpMode === 'week' ? 'active' : ''}" data-cmode="week">Week</button>
          <span class="sub-switch-sep">|</span>
          <button class="sub-switch-btn ${ctx.cmpMode === 'month' ? 'active' : ''}" data-cmode="month">Month</button>
        </div>

        <div class="hairline-panel cmp-pickers">
          <div class="cmp-picker-col">
            <div class="muted-xs"><span class="sq-sm" style="background:#FFFFFF;margin-right:6px"></span>Period A (Fill)</div>
            <select class="embedded-input embedded-select-full" id="sel-cmp-a">${optHtml(ctx.cmpA)}</select>
          </div>
          <div class="cmp-picker-col">
            <div class="muted-xs"><span class="sq-sm" style="background:${lineColor};margin-right:6px"></span>Period B (Line)</div>
            <select class="embedded-input embedded-select-full" id="sel-cmp-b">${optHtml(ctx.cmpB)}</select>
          </div>
        </div>

        <div class="hairline-panel">
          <div class="cmp-table">
            <div class="cmp-row cmp-head">
              <span>Metric</span><span>Period A</span><span>Period B</span><span>A − B</span>
            </div>
            <div class="cmp-row tabular">
              <span class="muted-xs">Total time</span>
              <span>${fmtHMS(a.totalMs)}</span>
              <span>${fmtHMS(b.totalMs)}</span>
              <span>${deltaSign}${fmtCompact(Math.abs(deltaTot))}</span>
            </div>
            <div class="cmp-row tabular">
              <span class="muted-xs">Daily avg</span>
              <span>${fmtHMS(a.avgMs)}</span>
              <span>${fmtHMS(b.avgMs)}</span>
              <span>${a.avgMs - b.avgMs >= 0 ? '+' : '-'}${fmtCompact(Math.abs(a.avgMs - b.avgMs))}</span>
            </div>
            <div class="cmp-row tabular">
              <span class="muted-xs">Max focus</span>
              <span>${fmtHMS(a.maxSesMs)}</span>
              <span>${fmtHMS(b.maxSesMs)}</span>
              <span>${a.maxSesMs - b.maxSesMs >= 0 ? '+' : '-'}${fmtCompact(Math.abs(a.maxSesMs - b.maxSesMs))}</span>
            </div>
            <div class="cmp-row tabular">
              <span class="muted-xs">Active days</span>
              <span>${a.activeDays}d</span>
              <span>${b.activeDays}d</span>
              <span>${a.activeDays - b.activeDays >= 0 ? '+' : ''}${a.activeDays - b.activeDays}d</span>
            </div>
          </div>
        </div>

        <div class="hairline-panel">
          <div class="panel-title-row">
            <span class="panel-title" style="margin:0">Overlaid cumulative step comparison</span>
            <div class="chart-legend-top" style="margin:0">
              <span><i class="sq-sm" style="background:#FFFFFF"></i> A</span>
              <span><i class="sq-sm" style="background:${lineColor}"></i> B</span>
            </div>
          </div>
          <div class="step-plot" style="height:126px">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges" class="step-bars-svg">
              <path d="${areaD}" fill="#FFFFFF"/>
            </svg>
            <div class="step-baseline"></div>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="step-line-svg">
              ${needsHalo ? `<path d="${lineD}" fill="none" stroke="#000000" stroke-width="6.5" stroke-linejoin="miter" vector-effect="non-scaling-stroke"/>` : ''}
              <path d="${lineD}" fill="none" stroke="${lineColor}" stroke-width="3.2" stroke-linejoin="miter" vector-effect="non-scaling-stroke"/>
            </svg>
          </div>
          <div class="step-axis">
            ${a.axis.map((l) => `<span>${l}</span>`).join('')}
          </div>
        </div>

        <div class="hairline-panel">
          <div class="panel-title">Subject breakdown (A vs B)</div>
          <div class="cmp-subj-list">${subjRows}</div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-cmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.cmpMode = btn.dataset.cmode;
        ctx.cmpA = null;
        ctx.cmpB = null;
        renderCompare(container, appState);
      });
    });
    container.querySelector('#sel-cmp-a').addEventListener('change', (e) => {
      ctx.cmpA = e.target.value;
      renderCompare(container, appState);
    });
    container.querySelector('#sel-cmp-b').addEventListener('change', (e) => {
      ctx.cmpB = e.target.value;
      renderCompare(container, appState);
    });
  }

  // ==================== SHAREABLE DAILY CARD PNG EXPORTER ====================
  function loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function exportDailyCardPng(dateKey, appState, daySessions, winStart) {
    const W = 1080, H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');

    const resetH = appState.settings.dayResetHour;
    const mono = Boolean(appState.settings.monochrome);
    const { y, m, d } = parseKey(dateKey);
    const dt = new Date(y, m - 1, d);
    const fullDate = `${DAY_NAMES[dt.getDay()]}, ${MONTH_NAMES[m - 1]} ${d}, ${y}`;

    const totalMs = daySessions.reduce((a, s) => a + s.durationMs, 0);
    const maxFocusMs = daySessions.reduce((mx, s) => Math.max(mx, s.durationMs), 0);
    const startLbl = daySessions.length ? fmtClock(daySessions[0].startTime) : '—';
    const endLbl = daySessions.length ? fmtClock(daySessions[daySessions.length - 1].endTime) : '—';

    // Pure OLED black background + architectural outer hairline frame
    g.fillStyle = '#000000';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = 2;
    g.strokeRect(44, 44, W - 88, H - 88);

    // Header
    g.fillStyle = '#707070';
    g.font = '500 22px Roboto, system-ui, sans-serif';
    g.fillText('FOCUS OS · DAILY LOG', 84, 108);

    g.fillStyle = '#FFFFFF';
    g.font = '500 38px Roboto, system-ui, sans-serif';
    g.fillText(fullDate, 84, 158);

    // Top divider
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.beginPath(); g.moveTo(84, 186); g.lineTo(W - 84, 186); g.stroke();

    // Left Column: Studycon + Big Total + Summary Metrics
    const packId = appState.settings.studyconPack || 'knight';
    const pack = FocusIcons.getPack(packId);
    const tier = FocusIcons.getStudyTier(totalMs / 1000, pack.id);

    if (pack.src) {
      const spriteImg = await loadImage(pack.src);
      if (spriteImg) {
        const fw = spriteImg.width / pack.frames;
        const fh = spriteImg.height;
        const stage = Math.min(pack.frames - 1, Math.max(0, tier.level));
        g.drawImage(spriteImg, stage * fw, 0, fw, fh, 130, 224, 240, 240);
      }
    } else {
      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 3;
      g.strokeRect(170, 260, 160, 160);
      g.fillStyle = '#FFFFFF';
      g.font = '400 26px Roboto, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(tier.label, 250, 348);
      g.textAlign = 'left';
    }

    g.textAlign = 'center';
    g.fillStyle = '#FFFFFF';
    g.font = '500 54px Roboto, system-ui, sans-serif';
    g.fillText(fmtHMS(totalMs), 250, 526);

    g.fillStyle = '#707070';
    g.font = '400 22px Roboto, system-ui, sans-serif';
    g.fillText(`Total study time · ${tier.label}`, 250, 560);

    // Mini metrics hairline box under studycon
    g.strokeStyle = 'rgba(255,255,255,0.2)';
    g.lineWidth = 1.5;
    g.strokeRect(84, 600, 336, 178);

    const drawMetric = (lbl, val, cx, cy) => {
      g.fillStyle = '#707070';
      g.font = '400 18px Roboto, system-ui, sans-serif';
      g.fillText(lbl, cx, cy);
      g.fillStyle = '#FFFFFF';
      g.font = '500 26px Roboto, system-ui, sans-serif';
      g.fillText(val, cx, cy + 32);
    };
    drawMetric('Max focus', fmtHMS(maxFocusMs), 252, 638);
    drawMetric('Start', startLbl, 168, 718);
    drawMetric('End', endLbl, 336, 718);

    // Right Column: 24-Hour × 6-Col 10-Minute Timetable Grid
    const gx = 486, gy = 224, gw = 508, rowH = 23;
    const subjMap = Object.fromEntries(appState.subjects.map((s) => [s.id, s]));
    const cellW = (gw - 38) / 6;

    g.textAlign = 'right';
    for (let hr = 0; hr < 24; hr++) {
      const dispH = ((resetH + hr) % 12) || 12;
      const ry = gy + hr * rowH;
      g.fillStyle = '#707070';
      g.font = '400 15px Roboto, system-ui, sans-serif';
      g.fillText(String(dispH), gx + 28, ry + 16);

      const rowStart = winStart + hr * 3600000;
      for (let col = 0; col < 6; col++) {
        const cx0 = gx + 38 + col * cellW;
        const cs = rowStart + col * 600000;
        const ce = cs + 600000;

        for (const s of daySessions) {
          const ovS = Math.max(s.startTime, cs);
          const ovE = Math.min(s.endTime, ce);
          if (ovE > ovS) {
            const lp = (ovS - cs) / 600000;
            const wp = Math.max((ovE - ovS) / 600000, 0.06);
            g.fillStyle = mono ? '#FFFFFF' : (subjMap[s.subjectId]?.color || '#FFFFFF');
            g.fillRect(cx0 + lp * cellW, ry + 1, wp * cellW, rowH - 2);
          }
        }
        g.strokeStyle = 'rgba(255,255,255,0.14)';
        g.lineWidth = 1;
        g.strokeRect(cx0, ry, cellW, rowH);
      }
    }

    // Bottom Section: Thick Subject Ratio Donut + Legend
    const byY = 830;
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 1.5;
    g.strokeRect(84, byY, W - 168, 410);

    g.textAlign = 'left';
    g.fillStyle = '#CFCFCF';
    g.font = '500 24px Roboto, system-ui, sans-serif';
    g.fillText('Subject Ratio', 124, byY + 52);

    const subjTotals = {};
    for (const s of daySessions) subjTotals[s.subjectId] = (subjTotals[s.subjectId] || 0) + s.durationMs;
    const slices = appState.subjects
      .map((s) => ({ name: s.name, color: s.color, value: subjTotals[s.id] || 0 }))
      .sort((a, b) => b.value - a.value);

    const dcx = 266, dcy = byY + 224, dr = 112, dThick = 58;
    if (totalMs <= 0) {
      g.beginPath();
      g.arc(dcx, dcy, dr, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = dThick;
      g.stroke();
    } else {
      let ang = -Math.PI / 2;
      slices.forEach((sl, idx) => {
        if (sl.value <= 0) return;
        const frac = sl.value / totalMs;
        const sweep = frac * Math.PI * 2;
        const col = mono ? MONO_SHADES[idx % MONO_SHADES.length] : sl.color;
        g.beginPath();
        g.arc(dcx, dcy, dr, ang, ang + sweep);
        g.strokeStyle = col;
        g.lineWidth = dThick;
        g.stroke();

        const pct = Math.round(frac * 100);
        if (pct >= 8) {
          const mid = ang + sweep / 2;
          const lx = dcx + dr * Math.cos(mid);
          const ly = dcy + dr * Math.sin(mid) + 7;
          const isLight = ['#FFFFFF', '#D4D4D4', '#A6A6A6', '#F2C94C'].includes(col.toUpperCase());
          g.fillStyle = isLight ? '#000000' : '#FFFFFF';
          g.font = '500 20px Roboto, system-ui, sans-serif';
          g.textAlign = 'center';
          g.fillText(`${pct}%`, lx, ly);
        }
        ang += sweep;
      });
    }

    // Legend on right side of bottom box
    let ly = byY + 126;
    slices.slice(0, 6).forEach((sl, idx) => {
      const col = mono ? MONO_SHADES[idx % MONO_SHADES.length] : sl.color;
      const pct = totalMs > 0 ? Math.round((sl.value / totalMs) * 100) : 0;
      g.fillStyle = col;
      g.fillRect(468, ly - 18, 10, 24);
      g.textAlign = 'left';
      g.fillStyle = '#FFFFFF';
      g.font = '400 26px Roboto, system-ui, sans-serif';
      g.fillText(sl.name, 496, ly + 2);
      g.textAlign = 'right';
      g.fillStyle = '#9E9E9E';
      g.font = '400 24px Roboto, system-ui, sans-serif';
      g.fillText(`${fmtHM(sl.value)} · ${pct}%`, W - 124, ly + 2);
      ly += 52;
    });

    // Footer watermark
    g.textAlign = 'center';
    g.fillStyle = '#555555';
    g.font = '400 18px Roboto, system-ui, sans-serif';
    g.fillText('focus-os · offline study analytics', W / 2, H - 68);

    // Export PNG (FocusNative FileProvider share on Android APK, navigator.share / anchor download on Web PWA)
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const filename = `focus-os-${dateKey}.png`;
      const nativePlugin = (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.FocusNative) || null;
      if (nativePlugin && typeof nativePlugin.saveOrShareFile === 'function') {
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
          await nativePlugin.saveOrShareFile({
            filename,
            mimeType: 'image/png',
            base64Data,
            mode: 'share'
          });
          return;
        } catch (_) {}
      }
      try {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
          await navigator.share({ files: [file], title: `Focus OS · ${dateKey}` });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  }

  return { renderTrend, renderCompare, exportDailyCardPng };
})();

/* Habits: a small offline habit and goal tracker. All data lives in localStorage on this device. */
(function () {
  'use strict';

  // ---------- Storage ----------
  const KEY = 'habits-app-v1';
  const COLORS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#af52de', '#ff2d55', '#a2845e'];
  const HABIT_EMOJI = ['💧', '🏃', '📚', '🧘', '💪', '🥗', '😴', '🦷', '✍️', '🎸', '🧹', '💊', '🚶', '🙏', '📵', '🍎', '☀️', '🧠', '💻', '🌱'];
  const GOAL_EMOJI = ['🎯', '🏆', '💰', '📖', '🏃', '⚖️', '🚀', '🎓', '🏠', '✈️', '💻', '🎨', '🧗', '🎹', '📝', '❤️'];
  const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const DOW_LONG = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function blank() { return { habits: [], log: {}, goals: [], prefs: {} }; }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.habits)) return Object.assign(blank(), s);
    } catch (e) { /* ignore */ }
    return blank();
  }
  let state = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('Could not save. Storage may be full.'); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- Date helpers (local time) ----------
  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const todayKey = () => keyOf(today());
  const daysBetween = (a, b) => Math.round((b - a) / 86400000);

  // ---------- Utils ----------
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = sel => document.querySelector(sel);
  const fmtNum = n => (Math.round(n * 100) / 100).toLocaleString();
  function haptic() { if (navigator.vibrate) navigator.vibrate(10); }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  // ---------- Habit logic ----------
  const activeHabits = () => state.habits.filter(h => !h.archived);
  const scheduledOn = (h, d) => !h.days || h.days.length === 0 || h.days.includes(d.getDay());
  const createdBy = (h, d) => keyOf(d) >= (h.created || '0000');
  const isDone = (h, k) => (state.log[k] || []).includes(h.id);
  function toggle(h, k) {
    const list = state.log[k] || (state.log[k] = []);
    const i = list.indexOf(h.id);
    if (i >= 0) list.splice(i, 1); else list.push(h.id);
    if (!list.length) delete state.log[k];
    save();
    return i < 0;
  }
  // Streak: consecutive scheduled days done, ending today (or yesterday if today isn't done yet).
  function streak(h) {
    let d = today(), n = 0, first = true;
    for (let i = 0; i < 3650; i++) {
      const k = keyOf(d);
      if (!createdBy(h, d) && !isDone(h, k)) break;
      if (scheduledOn(h, d)) {
        if (isDone(h, k)) n++;
        else if (!first) break;
      }
      first = false;
      d = addDays(d, -1);
    }
    return n;
  }
  function bestStreak(h) {
    let best = 0, cur = 0;
    let d = h.created ? parseKey(h.created) : today();
    const end = today();
    // start from earliest log if earlier than created
    for (const k of Object.keys(state.log)) if (state.log[k].includes(h.id) && parseKey(k) < d) d = parseKey(k);
    for (; d <= end; d = addDays(d, 1)) {
      if (!scheduledOn(h, d)) continue;
      if (isDone(h, keyOf(d))) { cur++; best = Math.max(best, cur); }
      else if (keyOf(d) !== todayKey()) cur = 0;
    }
    return best;
  }
  // Fraction of scheduled habits done on a given day (null if nothing scheduled)
  function dayRatio(d, habitId) {
    const k = keyOf(d);
    const hs = activeHabits().filter(h => (!habitId || h.id === habitId) && scheduledOn(h, d) && (createdBy(h, d) || isDone(h, k)));
    if (!hs.length) return null;
    return hs.filter(h => isDone(h, k)).length / hs.length;
  }
  function rateOver(h, days) {
    let sched = 0, done = 0;
    for (let i = 0; i < days; i++) {
      const d = addDays(today(), -i), k = keyOf(d);
      if (!scheduledOn(h, d) || (!createdBy(h, d) && !isDone(h, k))) continue;
      sched++; if (isDone(h, k)) done++;
    }
    return sched ? done / sched : null;
  }

  // ---------- Routing ----------
  let tab = 'today';
  let selDay = todayKey();
  let progressFilter = '';
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    render(); window.scrollTo(0, 0);
  }));

  function render() {
    // Day may have changed while the app was open in the background
    const view = $('#view');
    if (tab === 'today') view.innerHTML = renderToday();
    else if (tab === 'goals') view.innerHTML = renderGoals();
    else view.innerHTML = renderProgress();
  }

  const SVG_PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
  const SVG_GEAR = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  const SVG_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const SVG_MORE = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

  function ring(pct, size, stroke, color) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return `<svg viewBox="0 0 ${size} ${size}"><circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>` +
      `<circle class="ring-fill" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/></svg>`;
  }

  // ---------- Today ----------
  function isStandalone() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }
  function renderToday() {
    const t = today();
    const sel = parseKey(selDay);
    const isToday = selDay === todayKey();
    const title = isToday ? 'Today' : (daysBetween(sel, t) === 1 ? 'Yesterday' : DOW_LONG[sel.getDay()] + ' ' + sel.getDate());
    const subtitle = DOW_LONG[sel.getDay()] + ', ' + MONTHS[sel.getMonth()] + ' ' + sel.getDate();

    // week strip: last 7 days ending today
    let week = '<div class="week">';
    for (let i = 6; i >= 0; i--) {
      const d = addDays(t, -i), k = keyOf(d), r = dayRatio(d);
      const ringSvg = r ? `<span class="ring">${ring(r, 34, 2.5, r >= 1 ? 'var(--green)' : 'var(--accent)')}</span>` : '';
      week += `<button class="day ${k === selDay ? 'selected' : ''} ${k === todayKey() ? 'today' : ''}" data-act="day" data-k="${k}">` +
        `${DOW[d.getDay()]}<span class="num">${k === selDay ? '' : ringSvg}${d.getDate()}</span></button>`;
    }
    week += '</div>';

    const hs = activeHabits().filter(h => scheduledOn(h, sel) && (createdBy(h, sel) || isDone(h, selDay)));
    const others = activeHabits().filter(h => !hs.includes(h) && createdBy(h, sel));
    const done = hs.filter(h => isDone(h, selDay)).length;
    const pct = hs.length ? done / hs.length : 0;

    let html = `<div class="header"><div><div class="sub">${esc(subtitle)}</div><h1>${title}</h1></div>
      <div class="header-actions"><button class="icon-btn" data-act="settings" aria-label="Settings">${SVG_GEAR}</button>
      <button class="icon-btn" data-act="add-habit" aria-label="Add habit">${SVG_PLUS}</button></div></div>`;

    if (!isStandalone() && !state.prefs.hideInstallTip && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
      html += `<div class="card install-tip"><div style="font-size:26px">📲</div><div><b>Add to Home Screen</b>
        Tap the Share button in Safari, then “Add to Home Screen” to use this like an app.</div>
        <button class="x" data-act="hide-tip" aria-label="Dismiss">×</button></div>`;
    }

    html += week;

    if (!state.habits.length) {
      return html + `<div class="card empty"><div class="big-emoji">🌱</div><h3>Start your first habit</h3>
        <p>Small things you want to do every day, like drinking water or reading 10 pages.</p>
        <button class="btn" data-act="add-habit">Add a habit</button></div>`;
    }

    html += `<div class="card summary"><div class="ring-wrap">${ring(pct, 64, 7, pct >= 1 ? 'var(--green)' : 'var(--accent)')}<div class="pct">${Math.round(pct * 100)}%</div></div>
      <div><div class="big">${hs.length ? (pct >= 1 ? 'All done! 🎉' : `${done} of ${hs.length} done`) : 'Rest day'}</div>
      <div class="small">${hs.length ? (pct >= 1 ? 'Great work, keep the streak alive.' : `${hs.length - done} left ${isToday ? 'today' : 'that day'}`) : 'Nothing scheduled.'}</div></div></div>`;

    if (hs.length) html += `<div class="section-title">Habits</div><div class="card">${hs.map(h => habitRow(h)).join('')}</div>`;
    if (others.length) html += `<div class="section-title">Not scheduled ${isToday ? 'today' : 'this day'}</div><div class="card">${others.map(h => habitRow(h)).join('')}</div>`;
    return html;
  }
  function habitRow(h) {
    const on = isDone(h, selDay), s = streak(h);
    const sched = h.days && h.days.length && h.days.length < 7 ? h.days.slice().sort().map(i => DOW_LONG[i]).join(' ') : 'Every day';
    return `<div class="row ${on ? 'done' : ''}">
      <div class="emoji" style="background:${h.color}22">${esc(h.emoji)}</div>
      <div class="main" data-act="edit-habit" data-id="${h.id}"><div class="name">${esc(h.name)}</div>
      <div class="meta">${s ? `<span class="flame">🔥 ${s}</span>` : ''}<span>${sched}</span></div></div>
      <button class="check ${on ? 'on' : ''}" style="${on ? `background:${h.color}` : ''}" data-act="toggle" data-id="${h.id}" aria-label="Mark ${esc(h.name)} done">${SVG_CHECK}</button>
    </div>`;
  }

  // ---------- Goals ----------
  function renderGoals() {
    let html = `<div class="header"><div><div class="sub">${state.goals.filter(g => g.progress < g.target).length} active</div><h1>Goals</h1></div>
      <button class="icon-btn" data-act="add-goal" aria-label="Add goal">${SVG_PLUS}</button></div>`;
    if (!state.goals.length) {
      return html + `<div class="card empty"><div class="big-emoji">🎯</div><h3>Set a goal</h3>
        <p>Something with a target, like “Read 20 books”, “Save $1,000” or “Run 100 km”.</p>
        <button class="btn" data-act="add-goal">Add a goal</button></div>`;
    }
    const active = state.goals.filter(g => g.progress < g.target);
    const done = state.goals.filter(g => g.progress >= g.target);
    if (active.length) html += `<div class="card">${active.map(goalCard).join('')}</div>`;
    if (done.length) html += `<div class="section-title">Completed</div><div class="card">${done.map(goalCard).join('')}</div>`;
    return html;
  }
  function goalCard(g) {
    const pct = Math.min(1, g.progress / g.target);
    const complete = g.progress >= g.target;
    let meta = '';
    if (complete) meta = '<span class="badge done">Done</span>';
    else if (g.deadline) {
      const left = daysBetween(today(), parseKey(g.deadline));
      if (left < 0) meta = `<span class="badge late">${-left} day${left === -1 ? '' : 's'} overdue</span>`;
      else {
        const need = (g.target - g.progress) / Math.max(1, left);
        const pace = need >= 1 || left < 7 ? `${fmtNum(Math.ceil(need * 10) / 10)} ${esc(g.unit || '')}/day` : `${fmtNum(Math.ceil(need * 70) / 10)} ${esc(g.unit || '')}/week`;
        meta = `${left === 0 ? 'Due today' : left + ' day' + (left === 1 ? '' : 's') + ' left'} · ${pace} to finish`;
      }
    } else meta = 'No deadline';
    const step = g.step || 1;
    return `<div class="goal">
      <div class="goal-top"><div class="emoji" style="background:${g.color}22">${esc(g.emoji)}</div>
        <div class="main" data-act="edit-goal" data-id="${g.id}"><div class="name">${esc(g.name)}</div><div class="meta">${meta}</div></div>
        <button class="more" data-act="edit-goal" data-id="${g.id}" aria-label="Edit goal">${SVG_MORE}</button></div>
      <div class="bar"><div style="width:${pct * 100}%;background:${complete ? 'var(--green)' : g.color}"></div></div>
      <div class="goal-bottom"><div class="amount"><b>${fmtNum(g.progress)}</b> / ${fmtNum(g.target)} ${esc(g.unit || '')} · ${Math.round(pct * 100)}%</div>
        <div class="stepper"><button data-act="goal-step" data-id="${g.id}" data-n="-1" aria-label="Decrease">−</button>
        <button data-act="goal-step" data-id="${g.id}" data-n="1">+${fmtNum(step)}</button>
        <button data-act="goal-log" data-id="${g.id}">Log</button></div></div>
    </div>`;
  }
  function changeGoal(g, amount) {
    const before = g.progress;
    g.progress = Math.max(0, Math.round((g.progress + amount) * 1000) / 1000);
    (g.history || (g.history = [])).push({ d: todayKey(), a: g.progress - before });
    save();
    if (before < g.target && g.progress >= g.target) toast('🏆 Goal complete: ' + g.name);
  }

  // ---------- Progress ----------
  function renderProgress() {
    let html = `<div class="header"><div><div class="sub">Your stats</div><h1>Progress</h1></div></div>`;
    const hs = activeHabits();
    if (!hs.length) {
      return html + `<div class="card empty"><div class="big-emoji">📈</div><h3>Nothing to show yet</h3><p>Add a habit and check it off. Your streaks and charts appear here.</p></div>`;
    }
    const filterH = hs.find(h => h.id === progressFilter);
    if (!filterH) progressFilter = '';
    const pool = filterH ? [filterH] : hs;
    const curStreak = Math.max(0, ...pool.map(streak));
    const best = Math.max(0, ...pool.map(bestStreak));
    // 7 and 30 day rates
    const rate = days => {
      let sum = 0, n = 0;
      for (let i = 0; i < days; i++) { const r = dayRatio(addDays(today(), -i), progressFilter); if (r !== null) { sum += r; n++; } }
      return n ? Math.round(sum / n * 100) : 0;
    };
    let total = 0;
    for (const k in state.log) total += state.log[k].filter(id => pool.some(h => h.id === id)).length;
    const color = filterH ? filterH.color : 'var(--accent)';

    html += `<div class="chips"><button class="chip ${!filterH ? 'active' : ''}" data-act="filter" data-id="">All habits</button>` +
      hs.map(h => `<button class="chip ${filterH === h ? 'active' : ''}" data-act="filter" data-id="${h.id}" ${filterH === h ? `style="background:${h.color}"` : ''}>${esc(h.emoji)} ${esc(h.name)}</button>`).join('') + '</div>';

    html += `<div class="stats">
      <div class="stat"><div class="label">🔥 Current streak</div><div class="value">${curStreak}<small>days</small></div></div>
      <div class="stat"><div class="label">🏅 Best streak</div><div class="value">${best}<small>days</small></div></div>
      <div class="stat"><div class="label">This week</div><div class="value">${rate(7)}<small>%</small></div></div>
      <div class="stat"><div class="label">Total check-ins</div><div class="value">${total}</div></div></div>`;

    // Last 7 days bar chart
    html += `<div class="section-title">Last 7 days</div><div class="card pad"><div class="bars">`;
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today(), -i), r = dayRatio(d, progressFilter);
      const p = r === null ? 0 : Math.round(r * 100);
      html += `<div class="col ${i === 0 ? 'today' : ''}"><div class="val">${r === null ? '–' : p + '%'}</div>
        <div class="barcol"><div class="fill" style="height:${Math.max(p, 2)}%;background:${r === null ? 'var(--card2)' : (p >= 100 ? 'var(--green)' : color)}"></div></div>
        <div class="lbl">${DOW[d.getDay()]}</div></div>`;
    }
    html += `</div></div>`;

    // Heatmap: ~20 weeks
    const weeks = 20;
    const end = today();
    const start = addDays(end, -(end.getDay()) - (weeks - 1) * 7);
    let cells = '', months = '', lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      const wd = addDays(start, w * 7);
      const m = wd.getMonth();
      months += `<span>${m !== lastMonth && wd.getDate() <= 7 ? MONTHS[m] : ''}</span>`;
      if (wd.getDate() <= 7) lastMonth = m;
      for (let i = 0; i < 7; i++) {
        const d = addDays(wd, i);
        if (d > end) { cells += '<div class="c out"></div>'; continue; }
        const r = dayRatio(d, progressFilter);
        const bg = r ? `background:color-mix(in srgb, ${color} ${Math.round(25 + r * 75)}%, var(--heat0))` : '';
        cells += `<div class="c ${keyOf(d) === todayKey() ? 'today' : ''}" style="${bg}" title="${keyOf(d)}"></div>`;
      }
    }
    html += `<div class="section-title">History</div><div class="card pad"><div class="heat-wrap" id="heatwrap">
      <div class="heat-months" style="grid-template-columns:repeat(${weeks},14px)">${months}</div>
      <div class="heat">${cells}</div></div>
      <div class="legend">Less <span class="c" style="background:var(--heat0)"></span>` +
      [0.25, 0.5, 0.75, 1].map(r => `<span class="c" style="background:color-mix(in srgb, ${color} ${Math.round(25 + r * 75)}%, var(--heat0))"></span>`).join('') +
      ` More</div></div>`;

    // Per habit (30 days)
    html += `<div class="section-title">Last 30 days by habit</div><div class="card">` + hs.map(h => {
      const r = rateOver(h, 30), p = r === null ? 0 : Math.round(r * 100);
      return `<div class="row"><div class="emoji" style="background:${h.color}22">${esc(h.emoji)}</div>
        <div class="main"><div class="name">${esc(h.name)}</div><div class="meta"><span class="flame">🔥 ${streak(h)}</span><span>Best ${bestStreak(h)}</span></div></div>
        <div class="mini-bar"><div style="width:${p}%;background:${h.color}"></div></div><div class="pct-text">${p}%</div></div>`;
    }).join('') + '</div>';

    if (state.goals.length) {
      const doneGoals = state.goals.filter(g => g.progress >= g.target).length;
      html += `<div class="section-title">Goals</div><div class="card pad"><div class="muted">${doneGoals} of ${state.goals.length} goals complete</div>` +
        state.goals.map(g => { const p = Math.min(100, Math.round(g.progress / g.target * 100)); return `<div style="display:flex;align-items:center;gap:10px;margin-top:12px"><span>${esc(g.emoji)}</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(g.name)}</span><div class="mini-bar"><div style="width:${p}%;background:${p >= 100 ? 'var(--green)' : g.color}"></div></div><div class="pct-text">${p}%</div></div>`; }).join('') + '</div>';
    }
    setTimeout(() => { const hw = $('#heatwrap'); if (hw) hw.scrollLeft = hw.scrollWidth; }, 0);
    return html;
  }

  // ---------- Sheets (forms) ----------
  function openSheet(html, onMount) {
    // Swap in a fresh sheet element so listeners from an earlier sheet don't pile up
    const oldSheet = $('#sheet'), s = oldSheet.cloneNode(false), b = $('#sheet-backdrop');
    oldSheet.replaceWith(s);
    s.innerHTML = '<div class="grabber"></div>' + html;
    s.hidden = false; b.hidden = false;
    requestAnimationFrame(() => { s.classList.add('show'); b.classList.add('show'); });
    if (onMount) onMount(s);
  }
  function closeSheet() {
    const s = $('#sheet'), b = $('#sheet-backdrop');
    s.classList.remove('show'); b.classList.remove('show');
    setTimeout(() => { s.hidden = true; b.hidden = true; s.innerHTML = ''; }, 280);
  }
  $('#sheet-backdrop').addEventListener('click', closeSheet);

  function pickerHTML(list, sel, name) {
    return `<div class="picker" data-pick="${name}">` + list.map(e => `<button type="button" class="${e === sel ? 'sel' : ''}" data-v="${esc(e)}">${e}</button>`).join('') + '</div>';
  }
  function colorsHTML(sel) {
    return `<div class="picker colors" data-pick="color">` + COLORS.map(c => `<button type="button" class="${c === sel ? 'sel' : ''}" data-v="${c}" style="background:${c}" aria-label="Color"></button>`).join('') + '</div>';
  }
  function wirePickers(s, vals) {
    s.querySelectorAll('[data-pick]').forEach(p => p.addEventListener('click', e => {
      const btn = e.target.closest('button'); if (!btn) return;
      p.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === btn));
      vals[p.dataset.pick] = btn.dataset.v;
    }));
  }

  function habitSheet(h) {
    const isNew = !h;
    const v = { emoji: h ? h.emoji : HABIT_EMOJI[state.habits.length % HABIT_EMOJI.length], color: h ? h.color : COLORS[(state.habits.length * 3 + 5) % COLORS.length], days: h && h.days && h.days.length ? h.days.slice() : [0, 1, 2, 3, 4, 5, 6] };
    const emojis = HABIT_EMOJI.includes(v.emoji) ? HABIT_EMOJI : [v.emoji].concat(HABIT_EMOJI);
    openSheet(`<div class="sheet-head"><button class="cancel" data-x="cancel">Cancel</button><h2>${isNew ? 'New Habit' : 'Edit Habit'}</h2><button class="save" data-x="save">${isNew ? 'Add' : 'Save'}</button></div>
      <div class="field"><label><input class="left" id="f-name" placeholder="Habit name, e.g. Drink 8 glasses" maxlength="60" value="${h ? esc(h.name) : ''}"></label>
      <label><span>Emoji</span><input id="f-emoji" placeholder="Type any emoji" maxlength="4" value=""></label></div>
      <div class="field-label">Icon</div><div class="field">${pickerHTML(emojis, v.emoji, 'emoji')}</div>
      <div class="field-label">Color</div><div class="field">${colorsHTML(v.color)}</div>
      <div class="field-label">Repeat on</div><div class="field"><div class="days-pick">${DOW.map((d, i) => `<button type="button" data-d="${i}" class="${v.days.includes(i) ? 'sel' : ''}">${d}</button>`).join('')}</div></div>
      ${isNew ? '' : `<div class="field"><button class="list-btn" data-x="archive">${h.archived ? 'Restore habit' : 'Archive habit (keeps history)'}</button><button class="list-btn red" data-x="delete">Delete habit and its history</button></div>`}
    `, s => {
      wirePickers(s, v);
      if (isNew) setTimeout(() => s.querySelector('#f-name').focus(), 300);
      s.querySelectorAll('.days-pick button').forEach(b => b.addEventListener('click', () => {
        const d = +b.dataset.d, i = v.days.indexOf(d);
        if (i >= 0) { if (v.days.length > 1) v.days.splice(i, 1); } else v.days.push(d);
        b.classList.toggle('sel', v.days.includes(d));
      }));
      s.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        const act = x.dataset.x;
        if (act === 'cancel') return closeSheet();
        if (act === 'save') {
          const name = s.querySelector('#f-name').value.trim();
          if (!name) { toast('Give your habit a name'); return; }
          const typed = s.querySelector('#f-emoji').value.trim();
          const data = { name, emoji: typed || v.emoji, color: v.color, days: v.days.length === 7 ? [] : v.days.slice().sort() };
          if (isNew) state.habits.push(Object.assign({ id: uid(), created: todayKey() }, data));
          else Object.assign(h, data);
          save(); closeSheet(); render();
          if (isNew) toast('Habit added');
        }
        if (act === 'archive') { h.archived = !h.archived; save(); closeSheet(); render(); toast(h.archived ? 'Habit archived' : 'Habit restored'); }
        if (act === 'delete') {
          if (!confirm('Delete “' + h.name + '” and all of its check-ins? This cannot be undone.')) return;
          state.habits = state.habits.filter(x => x !== h);
          for (const k in state.log) { state.log[k] = state.log[k].filter(id => id !== h.id); if (!state.log[k].length) delete state.log[k]; }
          save(); closeSheet(); render(); toast('Habit deleted');
        }
      });
    });
  }

  function goalSheet(g) {
    const isNew = !g;
    const v = { emoji: g ? g.emoji : GOAL_EMOJI[0], color: g ? g.color : COLORS[(state.goals.length * 3 + 5) % COLORS.length] };
    const emojis = GOAL_EMOJI.includes(v.emoji) ? GOAL_EMOJI : [v.emoji].concat(GOAL_EMOJI);
    openSheet(`<div class="sheet-head"><button class="cancel" data-x="cancel">Cancel</button><h2>${isNew ? 'New Goal' : 'Edit Goal'}</h2><button class="save" data-x="save">${isNew ? 'Add' : 'Save'}</button></div>
      <div class="field"><label><input class="left" id="g-name" placeholder="Goal, e.g. Read 20 books" maxlength="60" value="${g ? esc(g.name) : ''}"></label></div>
      <div class="field">
        <label><span>Target</span><input id="g-target" type="number" inputmode="decimal" placeholder="20" min="0" step="any" value="${g ? g.target : ''}"></label>
        <label><span>Unit</span><input id="g-unit" placeholder="books, km, $" maxlength="12" value="${g ? esc(g.unit || '') : ''}"></label>
        <label><span>Progress</span><input id="g-progress" type="number" inputmode="decimal" placeholder="0" min="0" step="any" value="${g ? g.progress : ''}"></label>
        <label><span>Quick add</span><input id="g-step" type="number" inputmode="decimal" placeholder="1" min="0" step="any" value="${g ? (g.step || 1) : ''}"></label>
        <label><span>Deadline</span><input id="g-deadline" type="date" value="${g && g.deadline ? g.deadline : ''}"></label>
      </div>
      <div class="field-label">Icon</div><div class="field">${pickerHTML(emojis, v.emoji, 'emoji')}</div>
      <div class="field-label">Color</div><div class="field">${colorsHTML(v.color)}</div>
      ${isNew ? '' : `<div class="field"><button class="list-btn red" data-x="delete">Delete goal</button></div>`}
    `, s => {
      wirePickers(s, v);
      if (isNew) setTimeout(() => s.querySelector('#g-name').focus(), 300);
      s.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        const act = x.dataset.x;
        if (act === 'cancel') return closeSheet();
        if (act === 'save') {
          const name = s.querySelector('#g-name').value.trim();
          const target = parseFloat(s.querySelector('#g-target').value);
          if (!name) return toast('Give your goal a name');
          if (!(target > 0)) return toast('Set a target number above 0');
          const data = {
            name, target, emoji: v.emoji, color: v.color,
            unit: s.querySelector('#g-unit').value.trim(),
            progress: Math.max(0, parseFloat(s.querySelector('#g-progress').value) || 0),
            step: parseFloat(s.querySelector('#g-step').value) > 0 ? parseFloat(s.querySelector('#g-step').value) : 1,
            deadline: s.querySelector('#g-deadline').value || ''
          };
          if (isNew) state.goals.push(Object.assign({ id: uid(), created: todayKey(), history: [] }, data));
          else Object.assign(g, data);
          save(); closeSheet(); render();
          if (isNew) toast('Goal added');
        }
        if (act === 'delete') {
          if (!confirm('Delete the goal “' + g.name + '”? This cannot be undone.')) return;
          state.goals = state.goals.filter(x => x !== g); save(); closeSheet(); render(); toast('Goal deleted');
        }
      });
    });
  }

  function logSheet(g) {
    openSheet(`<div class="sheet-head"><button class="cancel" data-x="cancel">Cancel</button><h2>${esc(g.emoji)} Log progress</h2><button class="save" data-x="save">Add</button></div>
      <div class="field"><label><span>Amount</span><input id="l-amt" type="number" inputmode="decimal" step="any" placeholder="${fmtNum(g.step || 1)}"></label></div>
      <p class="muted" style="margin:0 16px">Currently ${fmtNum(g.progress)} of ${fmtNum(g.target)} ${esc(g.unit || '')}. Use a negative number to subtract.</p>`,
    s => {
      setTimeout(() => s.querySelector('#l-amt').focus(), 300);
      s.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        if (x.dataset.x === 'cancel') return closeSheet();
        const a = parseFloat(s.querySelector('#l-amt').value);
        if (!a) return toast('Enter an amount');
        changeGoal(g, a); closeSheet(); render();
      });
    });
  }

  function settingsSheet() {
    const nHabits = state.habits.length, nGoals = state.goals.length;
    const archived = state.habits.filter(h => h.archived);
    openSheet(`<div class="sheet-head"><span style="min-width:60px"></span><h2>Settings</h2><button class="save" data-x="cancel">Done</button></div>
      ${archived.length ? `<div class="field-label">Archived habits</div><div class="field">${archived.map(h => `<button class="list-btn" data-x="restore" data-id="${h.id}">${esc(h.emoji)} ${esc(h.name)} · Restore</button>`).join('')}</div>` : ''}
      <div class="field-label">Backup</div>
      <div class="field"><button class="list-btn" data-x="export">Export backup file</button><button class="list-btn" data-x="import">Import backup file</button></div>
      <p class="muted" style="margin:-10px 16px 20px">Your ${nHabits} habit${nHabits === 1 ? '' : 's'} and ${nGoals} goal${nGoals === 1 ? '' : 's'} are saved only on this phone. Export a backup now and then so you never lose them.</p>
      <div class="field"><button class="list-btn red" data-x="reset">Erase all data</button></div>
      <input type="file" id="imp" accept="application/json,.json" hidden>`,
    s => {
      s.querySelector('#imp').addEventListener('change', e => {
        const f = e.target.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => {
          try {
            const d = JSON.parse(r.result);
            if (!d || !Array.isArray(d.habits) || !Array.isArray(d.goals) || typeof d.log !== 'object') throw 0;
            if (!confirm('Replace everything in the app with this backup?')) return;
            state = Object.assign(blank(), d); save(); closeSheet(); render(); toast('Backup restored');
          } catch (err) { toast('That file is not a Habits backup'); }
        };
        r.readAsText(f);
      });
      s.addEventListener('click', async e => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        const act = x.dataset.x;
        if (act === 'cancel') return closeSheet();
        if (act === 'restore') { const h = state.habits.find(y => y.id === x.dataset.id); if (h) { h.archived = false; save(); closeSheet(); render(); toast('Habit restored'); } }
        if (act === 'export') {
          const json = JSON.stringify(Object.assign({ app: 'habits', exported: new Date().toISOString() }, state), null, 1);
          const name = 'habits-backup-' + todayKey() + '.json';
          const file = new File([json], name, { type: 'application/json' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file], title: name }); } catch (err) { /* cancelled */ }
          } else {
            const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          }
        }
        if (act === 'import') s.querySelector('#imp').click();
        if (act === 'reset') {
          if (!confirm('Erase all habits, goals and history from this phone? This cannot be undone.')) return;
          state = blank(); save(); closeSheet(); selDay = todayKey(); render(); toast('All data erased');
        }
      });
    });
  }

  // ---------- Event delegation for main view ----------
  $('#view').addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act, id = el.dataset.id;
    if (act === 'toggle') {
      const h = state.habits.find(x => x.id === id); if (!h) return;
      const on = toggle(h, selDay); haptic();
      render();
      if (on) {
        const btn = document.querySelector(`[data-act="toggle"][data-id="${id}"]`); if (btn) btn.classList.add('pop');
        const left = activeHabits().filter(x => scheduledOn(x, parseKey(selDay)) && !isDone(x, selDay) && (createdBy(x, parseKey(selDay)))).length;
        if (left === 0) toast('🎉 Everything done!');
      }
    }
    else if (act === 'day') { selDay = el.dataset.k; render(); }
    else if (act === 'add-habit') habitSheet();
    else if (act === 'edit-habit') habitSheet(state.habits.find(x => x.id === id));
    else if (act === 'add-goal') goalSheet();
    else if (act === 'edit-goal') goalSheet(state.goals.find(x => x.id === id));
    else if (act === 'goal-step') { const g = state.goals.find(x => x.id === id); changeGoal(g, (+el.dataset.n) * (g.step || 1)); haptic(); render(); }
    else if (act === 'goal-log') logSheet(state.goals.find(x => x.id === id));
    else if (act === 'filter') { progressFilter = id; render(); }
    else if (act === 'settings') settingsSheet();
    else if (act === 'hide-tip') { state.prefs.hideInstallTip = true; save(); render(); }
  });

  // Refresh when returning to the app (e.g. the next morning)
  let lastDay = todayKey();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (todayKey() !== lastDay) { if (selDay === lastDay) selDay = todayKey(); lastDay = todayKey(); }
    render();
  });

  render();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();

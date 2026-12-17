/* Habits: a small offline habit and goal tracker. All data lives in localStorage on this device. */
(function () {
  'use strict';

  // ---------- Storage ----------
  const KEY = 'habits-app-v1';
  const COLORS = ['#e2574c', '#f0a03c', '#5cc29a', '#4a90e2', '#e8708f', '#9b7be0', '#f2c94c', '#3fc1c9'];
  const HABIT_EMOJI = ['💧', '🏃', '📚', '🧘', '💪', '🥗', '😴', '🦷', '✍️', '🎸', '🧹', '💊', '🚶', '🙏', '📵', '🍎', '☀️', '🧠', '💻', '🌱', '🏋️‍♂️', '📖', '🤲', '🍳', '⚽️', '🏐', '🏅', '🥇', '🎖️', '🏆', '🥈', '🥉', '🕋', '💸', '🚿', '🪥', '🛏️'];
  const GOAL_EMOJI = ['🎯', '🏆', '💰', '📖', '🏃', '⚖️', '🚀', '🎓', '🏠', '✈️', '💻', '🎨', '🧗', '🎹', '📝', '❤️', '🏋️‍♂️', '📚', '😴', '🤲', '🍳', '⚽️', '🏐', '🏅', '🥇', '🎖️', '🥈', '🥉', '🕋', '💸', '🚿', '🪥', '💊', '🛏️'];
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
  let range = 'week';
  const TIMES = [
    { id: 'morning', label: 'Morning', icon: '☀️' },
    { id: 'afternoon', label: 'Afternoon', icon: '⛅' },
    { id: 'evening', label: 'Evening', icon: '🌙' },
    { id: '', label: 'Anytime', icon: '✨' }
  ];
  const UNITS = ['times', 'minutes', 'hours', 'pages', 'glasses', 'liters', 'steps', 'km', 'reps'];

  function setTab(t) {
    tab = t;
    document.querySelectorAll('.tab[data-tab]').forEach(x => x.classList.toggle('active', x.dataset.tab === t));
    render(); window.scrollTo(0, 0);
  }
  document.querySelectorAll('.tab[data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  document.querySelector('[data-tab-add]').addEventListener('click', () => { if (tab === 'goals') goalSheet(); else habitSheet(); });
  document.querySelector('[data-tab-settings]').addEventListener('click', () => settingsSheet());

  function render() {
    const view = $('#view');
    if (tab === 'today') view.innerHTML = renderToday();
    else if (tab === 'goals') view.innerHTML = renderGoals();
    else view.innerHTML = renderProgress();
  }

  const SVG_PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
  const SVG_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const SVG_MORE = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
  const SVG_CAL = '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>';

  function ring(pct, size, stroke, color) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return `<svg viewBox="0 0 ${size} ${size}"><circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>` +
      `<circle class="ring-fill" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/></svg>`;
  }
  const amountText = h => h.amount ? `${fmtNum(h.amount)} ${({ minutes: 'min', hours: 'h' })[h.unit] || h.unit || ''}`.trim() : '';
  const overallStreak = () => Math.max(0, ...activeHabits().map(streak));

  // ---------- Today ----------
  function isStandalone() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }
  function renderToday() {
    const t = today();
    const sel = parseKey(selDay);
    const isToday = selDay === todayKey();
    const label = isToday ? 'Today' : (daysBetween(sel, t) === 1 ? 'Yesterday' : DOW_LONG[sel.getDay()]);
    const dateLine = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][sel.getDay()] + ', ' + MONTHS[sel.getMonth()] + ' ' + sel.getDate();
    const s = overallStreak();

    let html = `<div class="header"><h1>My Habits · ${label}</h1>
      <div class="header-actions"><button class="icon-btn" data-act="goto-progress" aria-label="Analytics">${SVG_CAL}</button></div></div>
      <div class="subrow"><span>${dateLine}</span>${s ? `<span class="pill">🔥 ${s} Day${s === 1 ? '' : 's'}</span>` : ''}</div>`;

    if (!isStandalone() && !state.prefs.hideInstallTip && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
      html += `<div class="card install-tip"><div style="font-size:24px">📲</div><div><b>Add to Home Screen</b>
        Tap Share in Safari, then “Add to Home Screen” to use this like an app.</div>
        <button class="x" data-act="hide-tip" aria-label="Dismiss">×</button></div>`;
    }

    // week strip: last 7 days ending today
    html += '<div class="week">';
    for (let i = 6; i >= 0; i--) {
      const d = addDays(t, -i), k = keyOf(d), r = dayRatio(d);
      const cls = r === 1 ? 'full' : (r ? 'partial' : '');
      const inner = r === 1 ? `<svg class="ck" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`
        : (r ? `<span class="ring">${ring(r, 38, 3, 'var(--accent)')}</span>${d.getDate()}` : d.getDate());
      html += `<button class="day ${cls} ${k === selDay ? 'selected' : ''} ${k === todayKey() ? 'today' : ''}" data-act="day" data-k="${k}">` +
        `${DOW_LONG[d.getDay()]}<span class="num">${inner}</span></button>`;
    }
    html += '</div>';

    if (!state.habits.length) {
      return html + `<div class="card empty" style="margin-top:16px"><div class="big-emoji">🌱</div><h3>Start your first habit</h3>
        <p>Small things you want to do every day, like drinking water or reading 20 pages.</p>
        <button class="btn" data-act="add-habit">Create habit</button></div>`;
    }

    const hs = activeHabits().filter(h => scheduledOn(h, sel) && (createdBy(h, sel) || isDone(h, selDay)));
    const others = activeHabits().filter(h => !hs.includes(h) && createdBy(h, sel));
    const done = hs.filter(h => isDone(h, selDay)).length;
    const pct = hs.length ? done / hs.length : 0;

    const overdue = hs.filter(isOverdue);
    if (overdue.length) html += `<div class="card overdue-banner">⏰ <span><b>${overdue.length} overdue:</b> ${overdue.map(h => esc(h.emoji) + ' ' + esc(h.name) + ' (' + fmtAt(h) + ')').join(', ')}</span></div>`;
    html += `<div class="hero"><div class="ring-wrap">${ring(pct, 178, 14, 'var(--accent)')}
      <div class="center"><div class="pct">${hs.length ? Math.round(pct * 100) + '%' : '—'}</div>
      <div class="lbl">${hs.length ? (pct >= 1 ? 'All done!' : 'Done') : 'Rest day'}</div>
      <div class="sm">${hs.length ? `${done} of ${hs.length} habits completed` : 'Nothing scheduled'}</div></div></div></div>`;

    if (hs.length) {
      html += '<div class="card">';
      for (const tm of TIMES) {
        const list = hs.filter(h => (h.time || '') === tm.id).sort((a, b) => (atMins(a) ?? 9999) - (atMins(b) ?? 9999));
        if (!list.length) continue;
        html += `<div class="group"><div class="group-head"><span>${tm.icon}</span>${tm.label}</div>${list.map(habitRow).join('')}</div>`;
      }
      html += '</div>';
    }
    if (others.length) html += `<div class="section-title">Not scheduled ${isToday ? 'today' : 'this day'}</div><div class="card"><div class="group">${others.map(habitRow).join('')}</div></div>`;

    const notes = hs.filter(h => h.note);
    if (notes.length) {
      const n = notes[(t.getDate()) % notes.length];
      html += `<div class="card note-banner"><span>💬</span><span>“${esc(n.note)}”</span></div>`;
    }
    return html;
  }
  const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const atMins = h => { if (!h.at) return null; const [a, b] = h.at.split(':').map(Number); return a * 60 + b; };
  const fmtAt = h => h.at || '';
  const isOverdue = h => selDay === todayKey() && h.at && !isDone(h, selDay) && nowMins() >= atMins(h);
  function habitRow(h) {
    const on = isDone(h, selDay), s = streak(h), amt = amountText(h), late = isOverdue(h);
    return `<div class="row ${on ? 'done' : ''}">
      <div class="emoji">${esc(h.emoji)}</div>
      <div class="main" data-act="edit-habit" data-id="${h.id}"><div class="name">${esc(h.name)}${amt ? `<span class="amt"> · ${esc(amt)}</span>` : ''}</div>
      ${s || h.at ? `<div class="meta">${h.at ? `<span class="at ${late ? 'late' : ''}">⏰ ${fmtAt(h)}${late ? ' · Overdue' : ''}</span>` : ''}${s ? `<span class="flame">🔥 ${s}</span>` : ''}</div>` : ''}</div>
      <button class="check ${on ? 'on' : ''}" data-act="toggle" data-id="${h.id}" aria-label="Mark ${esc(h.name)} done">${SVG_CHECK}</button>
    </div>`;
  }

  // ---------- Goals ----------
  function renderGoals() {
    let html = `<div class="header"><h1>My Goals</h1>
      <button class="icon-btn" data-act="add-goal" aria-label="Add goal">${SVG_PLUS}</button></div>
      <div class="subrow"><span>${state.goals.filter(g => g.progress < g.target).length} active · ${state.goals.filter(g => g.progress >= g.target).length} completed</span></div>`;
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


  // ---------- Analytics ----------
  function lineChart(points) {
    // points: [{label, v (0..1 or null), show}]
    const W = 320, H = 120, padX = 14, top = 20, bottom = 22;
    const n = points.length;
    const x = i => padX + (n === 1 ? (W - 2 * padX) / 2 : i * (W - 2 * padX) / (n - 1));
    const y = v => top + (1 - v) * (H - top - bottom);
    const pts = points.map((p, i) => ({ x: x(i), y: y(p.v || 0), p }));
    let d = '';
    pts.forEach((q, i) => {
      if (!i) { d = `M${q.x},${q.y}`; return; }
      const a = pts[i - 1], cx = (a.x + q.x) / 2;
      d += ` C${cx},${a.y} ${cx},${q.y} ${q.x},${q.y}`;
    });
    const area = d + ` L${pts[n - 1].x},${H - bottom} L${pts[0].x},${H - bottom} Z`;
    let grid = '';
    for (const g of [0, .5, 1]) grid += `<line x1="${padX}" x2="${W - padX}" y1="${y(g)}" y2="${y(g)}" stroke="var(--sep)" stroke-dasharray="3 4"/>`;
    const dots = n <= 12 ? pts.map(q => `<circle cx="${q.x}" cy="${q.y}" r="3.5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/>`).join('') : '';
    const lbls = pts.map((q, i) => q.p.show ? `<text class="ptlbl" x="${q.x}" y="${q.y - 9}" text-anchor="middle">${q.p.v === null ? '' : Math.round(q.p.v * 100) + '%'}</text>` : '').join('');
    const axis = pts.map(q => q.p.label ? `<text class="axis" x="${q.x}" y="${H - 4}" text-anchor="middle">${q.p.label}</text>` : '').join('');
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}"><defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stop-color="var(--accent)" stop-opacity=".35"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
      ${grid}<path d="${area}" fill="url(#lg)"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>${dots}${lbls}${axis}</svg></div>`;
  }
  function avgRatio(from, days, hid) {
    let sum = 0, n = 0;
    for (let i = 0; i < days; i++) { const d = addDays(from, i); if (d > today()) break; const r = dayRatio(d, hid); if (r !== null) { sum += r; n++; } }
    return n ? sum / n : null;
  }
  function renderProgress() {
    const RANGES = { week: 7, month: 30, year: 365 };
    const days = RANGES[range];
    let html = `<div class="header" style="margin-bottom:14px"><h1>Analytics &amp; Trends</h1></div>
      <div class="seg">${['week', 'month', 'year'].map(r => `<button class="${r === range ? 'sel' : ''}" data-act="range" data-r="${r}">${r === 'week' ? 'Weekly' : r === 'month' ? 'Monthly' : 'Yearly'}</button>`).join('')}</div>`;
    const hs = activeHabits();
    if (!hs.length) {
      return html + `<div class="card empty"><div class="big-emoji">📈</div><h3>Nothing to show yet</h3><p>Create a habit and check it off. Your streaks and charts appear here.</p></div>`;
    }
    const filterH = hs.find(h => h.id === progressFilter);
    if (!filterH) progressFilter = '';
    const pool = filterH ? [filterH] : hs;
    const t = today(), start = addDays(t, -(days - 1));

    html += `<div class="chips"><button class="chip ${!filterH ? 'active' : ''}" data-act="filter" data-id="">All habits</button>` +
      hs.map(h => `<button class="chip ${filterH === h ? 'active' : ''}" data-act="filter" data-id="${h.id}">${esc(h.emoji)} ${esc(h.name)}</button>`).join('') + '</div>';

    // Chart points
    let points = [], title;
    if (range === 'week') {
      title = 'Daily Completion Rate';
      for (let i = 6; i >= 0; i--) { const d = addDays(t, -i); points.push({ label: DOW_LONG[d.getDay()], v: dayRatio(d, progressFilter), show: true }); }
    } else if (range === 'month') {
      title = 'Daily Completion Rate';
      for (let i = 29; i >= 0; i--) { const d = addDays(t, -i); points.push({ label: i % 6 === 5 || i === 0 ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : '', v: dayRatio(d, progressFilter), show: false }); }
    } else {
      title = 'Monthly Completion Rate';
      for (let i = 11; i >= 0; i--) {
        const m = new Date(t.getFullYear(), t.getMonth() - i, 1);
        const len = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
        points.push({ label: MONTHS[m.getMonth()][0], v: avgRatio(m, len, progressFilter), show: i % 3 === 0 });
      }
    }
    html += `<div class="card pad"><div class="card-title">${title}</div>${lineChart(points)}</div>`;

    // Stats
    const rate = avgRatio(start, days, progressFilter);
    let total = 0;
    for (let i = 0; i < days; i++) { const l = state.log[keyOf(addDays(t, -i))] || []; total += l.filter(id => pool.some(h => h.id === id)).length; }
    const active = pool.filter(h => streak(h) > 0).length;
    const best = Math.max(0, ...pool.map(bestStreak));
    html += `<div class="stats" style="margin-top:10px">
      <div class="stat"><div class="label">Completion rate</div><div class="value">${rate === null ? '—' : Math.round(rate * 100) + '%'}</div></div>
      <div class="stat"><div class="label">Active streaks</div><div class="value">${active}<small>habit${active === 1 ? '' : 's'}</small></div></div>
      <div class="stat"><div class="label">Best streak</div><div class="value">${best}<small>days</small></div></div>
      <div class="stat"><div class="label">Check-ins</div><div class="value">${total}<small>this ${range}</small></div></div></div>`;

    // Consistency grid (last 7 days)
    html += `<div class="section-title">Consistency grid · last 7 days</div><div class="card pad"><div class="cgrid"><div></div>`;
    for (let i = 6; i >= 0; i--) html += `<div class="hd">${DOW[addDays(t, -i).getDay()]}</div>`;
    html += '<div></div>';
    for (const h of pool) {
      html += `<div class="nm">${esc(h.emoji)} ${esc(h.name)}</div>`;
      for (let i = 6; i >= 0; i--) {
        const d = addDays(t, -i), k = keyOf(d);
        const sched = scheduledOn(h, d) && (createdBy(h, d) || isDone(h, k));
        html += `<div class="sq ${isDone(h, k) ? 'on' : sched ? 'off' : 'na'}"></div>`;
      }
      const r = rateOver(h, days);
      html += `<div class="pc">${r === null ? '—' : Math.round(r * 100) + '%'}</div>`;
    }
    html += '</div></div>';

    // Heatmap: ~20 weeks
    const weeks = 20;
    const hstart = addDays(t, -(t.getDay()) - (weeks - 1) * 7);
    let cells = '', months = '', lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      const wd = addDays(hstart, w * 7), m = wd.getMonth();
      months += `<span>${m !== lastMonth && wd.getDate() <= 7 ? MONTHS[m] : ''}</span>`;
      if (wd.getDate() <= 7) lastMonth = m;
      for (let i = 0; i < 7; i++) {
        const d = addDays(wd, i);
        if (d > t) { cells += '<div class="c out"></div>'; continue; }
        const r = dayRatio(d, progressFilter);
        const bg = r ? `background:color-mix(in srgb, var(--accent) ${Math.round(25 + r * 75)}%, var(--heat0))` : '';
        cells += `<div class="c ${keyOf(d) === todayKey() ? 'today' : ''}" style="${bg}"></div>`;
      }
    }
    html += `<div class="section-title">History</div><div class="card pad"><div class="heat-wrap" id="heatwrap">
      <div class="heat-months" style="grid-template-columns:repeat(${weeks},14px)">${months}</div>
      <div class="heat">${cells}</div></div>
      <div class="legend">Less <span class="c" style="background:var(--heat0)"></span>` +
      [0.25, 0.5, 0.75, 1].map(r => `<span class="c" style="background:color-mix(in srgb, var(--accent) ${Math.round(25 + r * 75)}%, var(--heat0))"></span>`).join('') +
      ` More</div></div>`;

    // Habit breakdown
    html += `<div class="section-title">Habit breakdown</div><div class="card pad" style="padding-top:6px;padding-bottom:6px">` + pool.map(h => {
      const r = rateOver(h, days), p = r === null ? 0 : Math.round(r * 100);
      return `<div class="brk"><div class="brk-top"><span>${esc(h.emoji)} ${esc(h.name)}</span><b>${p}% done</b></div>
        <div class="mini-bar"><div style="width:${p}%;background:${h.color || 'var(--accent)'}"></div></div></div>`;
    }).join('') + '</div>';

    if (state.goals.length) {
      html += `<div class="section-title">Goals</div><div class="card pad" style="padding-top:6px;padding-bottom:6px">` +
        state.goals.map(g => { const p = Math.min(100, Math.round(g.progress / g.target * 100)); return `<div class="brk"><div class="brk-top"><span>${esc(g.emoji)} ${esc(g.name)}</span><b>${p}%</b></div><div class="mini-bar"><div style="width:${p}%;background:${p >= 100 ? 'var(--accent)' : g.color}"></div></div></div>`; }).join('') + '</div>';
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
    s.hidden = false; b.hidden = false; s.scrollTop = 0;
    requestAnimationFrame(() => { s.classList.add('show'); b.classList.add('show'); });
    if (onMount) onMount(s);
  }
  function closeSheet() {
    const s = $('#sheet'), b = $('#sheet-backdrop');
    s.classList.remove('show'); b.classList.remove('show');
    setTimeout(() => { s.hidden = true; b.hidden = true; s.innerHTML = ''; }, 280);
  }
  $('#sheet-backdrop').addEventListener('click', closeSheet);

  // Full emoji list comes from emoji-data.js: [name, icon, "emoji|name;emoji|name"]
  const EMOJI_CATS = (window.EMOJI_GROUPS || []).map(g => ({ name: g[0], icon: g[1], items: g[2].split(';').map(x => { const i = x.indexOf('|'); return [x.slice(0, i), x.slice(i + 1)]; }) }));
  const ALL_EMOJI = [].concat(...EMOJI_CATS.map(c => c.items));
  function iconColorHTML(emojis, v) {
    return `<div class="icolors"><button type="button" class="icon-pick" data-toggle-emoji aria-label="Choose icon">${esc(v.emoji)}</button>` +
      COLORS.slice(0, 5).map(c => `<button type="button" class="swatch ${c === v.color ? 'sel' : ''}" data-color="${c}" style="background:${c}" aria-label="Color"></button>`).join('') +
      `</div><div class="emoji-box"><input class="f-input emoji-search" id="f-emoji-search" placeholder="Search emoji (dog, book…) or type one" autocomplete="off">
        <div class="emoji-cats"><button type="button" class="sel" data-cat="-1" aria-label="Suggested">⭐</button>${EMOJI_CATS.map((c, i) => `<button type="button" data-cat="${i}" aria-label="${esc(c.name)}">${c.icon}</button>`).join('')}</div>
        <div class="emoji-cat-name">Suggested</div>
        <div class="emoji-grid open" data-suggest="${esc(emojis.join(' '))}"></div></div>`;
  }
  function wireIconColor(s, v) {
    const grid = s.querySelector('.emoji-grid'), search = s.querySelector('#f-emoji-search'), title = s.querySelector('.emoji-cat-name');
    const suggested = grid.dataset.suggest.split(' ');
    const show = (list, label) => {
      title.textContent = label;
      grid.innerHTML = list.length ? list.map(e => `<button type="button" class="${e === v.emoji ? 'sel' : ''}" data-emoji="${esc(e)}">${e}</button>`).join('') : '<div class="muted" style="grid-column:1/-1;padding:8px">No emoji found</div>';
      grid.scrollTop = 0;
    };
    const pick = e => {
      v.emoji = e; s.querySelector('[data-toggle-emoji]').textContent = e;
      grid.querySelectorAll('[data-emoji]').forEach(x => x.classList.toggle('sel', x.dataset.emoji === e));
    };
    show(suggested, 'Suggested');
    s.querySelector('.emoji-cats').addEventListener('click', e => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      s.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('sel', x === b));
      search.value = '';
      const i = +b.dataset.cat;
      if (i < 0) show(suggested, 'Suggested'); else show(EMOJI_CATS[i].items.map(x => x[0]), EMOJI_CATS[i].name);
    });
    grid.addEventListener('click', e => { const b = e.target.closest('[data-emoji]'); if (b) pick(b.dataset.emoji); });
    s.querySelector('[data-toggle-emoji]').addEventListener('click', () => search.focus());
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      if (!q) { s.querySelector('[data-cat="-1"]').click(); return; }
      if (!/[a-z0-9]/.test(q)) { // they typed an emoji with the keyboard
        const first = (window.Intl && Intl.Segmenter) ? [...new Intl.Segmenter().segment(search.value.trim())][0].segment : Array.from(q)[0];
        pick(first); show([first], 'Your emoji'); return;
      }
      const words = q.split(/\s+/);
      show(ALL_EMOJI.filter(x => words.every(w => x[1].includes(w))).slice(0, 200).map(x => x[0]), `Results for “${q}”`);
    });
    s.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
      v.color = b.dataset.color; s.querySelectorAll('[data-color]').forEach(x => x.classList.toggle('sel', x === b));
    }));
  }
  const freqText = days => days.length === 7 ? 'Every day' : (days.length === 5 && !days.includes(0) && !days.includes(6)) ? 'Weekdays' : (days.length === 2 && days.includes(0) && days.includes(6)) ? 'Weekends' : days.length + ' days a week';

  function habitSheet(h) {
    const isNew = !h;
    const v = {
      emoji: h ? h.emoji : HABIT_EMOJI[state.habits.length % HABIT_EMOJI.length],
      color: h ? h.color : COLORS[state.habits.length % 5],
      days: h && h.days && h.days.length ? h.days.slice() : [0, 1, 2, 3, 4, 5, 6],
      time: h ? (h.time || '') : (new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening')
    };
    const emojis = HABIT_EMOJI.includes(v.emoji) ? HABIT_EMOJI : [v.emoji].concat(HABIT_EMOJI);
    const order = [1, 2, 3, 4, 5, 6, 0]; // Monday first, like the design
    const unit = h && h.unit ? h.unit : 'times';
    openSheet(`<div class="sheet-head"><button class="x" data-x="cancel" aria-label="Close">×</button><h2>${isNew ? 'Create New Habit' : 'Edit Habit'}</h2><button class="save" data-x="save">Save</button></div>
      <div class="f-label">Habit Name</div>
      <input class="f-input" id="f-name" placeholder="e.g. Read 20 Pages" maxlength="60" value="${h ? esc(h.name) : ''}">
      <div class="f-label">Icon &amp; Color</div>
      ${iconColorHTML(emojis, v)}
      <div class="f-label">Frequency <span class="hint" id="freq">${freqText(v.days)}</span></div>
      <div class="days-pick">${order.map(i => `<button type="button" data-d="${i}" class="${v.days.includes(i) ? 'sel' : ''}">${DOW[i]}</button>`).join('')}</div>
      <div class="f-label">Time of Day</div>
      <div class="tod">${TIMES.map(tm => `<button type="button" data-t="${tm.id}" class="${tm.id === v.time ? 'sel' : ''}">${tm.icon} ${tm.label}</button>`).join('')}</div>
      <div class="f-label">Exact Time <span class="hint">optional, e.g. 22:00</span></div>
      <div class="inline"><input class="f-input" id="f-at" type="time" value="${h && h.at ? h.at : ''}"><button type="button" class="f-input" id="f-at-clear" style="flex:0 0 auto;width:auto;color:var(--text2)">Clear</button></div>
      <div class="f-label">Goal Setting <span class="hint">optional</span></div>
      <div class="inline"><input class="f-input" id="f-amount" type="number" inputmode="decimal" min="0" step="any" placeholder="20" value="${h && h.amount ? h.amount : ''}" style="max-width:110px">
        <select class="f-input" id="f-unit">${(UNITS.includes(unit) ? UNITS : [unit].concat(UNITS)).map(u => `<option ${u === unit ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></div>
      <div class="f-label">Motivational Note <span class="hint">optional</span></div>
      <textarea class="f-input" id="f-note" maxlength="140" placeholder="Keep growing every day.">${h && h.note ? esc(h.note) : ''}</textarea>
      <div class="form-actions"><button class="btn block" data-x="save">${isNew ? 'Create Habit' : 'Save Changes'}</button>
      ${isNew ? '' : `<button class="link-btn" data-x="archive">${h.archived ? 'Restore habit' : 'Archive habit (keeps history)'}</button><button class="link-btn red" data-x="delete">Delete habit and its history</button>`}</div>
    `, s => {
      wireIconColor(s, v);
      s.querySelectorAll('.days-pick button').forEach(b => b.addEventListener('click', () => {
        const d = +b.dataset.d, i = v.days.indexOf(d);
        if (i >= 0) { if (v.days.length > 1) v.days.splice(i, 1); } else v.days.push(d);
        b.classList.toggle('sel', v.days.includes(d));
        s.querySelector('#freq').textContent = freqText(v.days);
      }));
      const setTod = id => { v.time = id; s.querySelectorAll('.tod button').forEach(x => x.classList.toggle('sel', x.dataset.t === id)); };
      s.querySelector('#f-at').addEventListener('change', e => {
        const val = e.target.value; if (!val) return;
        const hr = +val.split(':')[0]; setTod(hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening');
      });
      s.querySelector('#f-at-clear').addEventListener('click', () => { s.querySelector('#f-at').value = ''; });
      s.querySelectorAll('.tod button').forEach(b => b.addEventListener('click', () => {
        v.time = b.dataset.t; s.querySelectorAll('.tod button').forEach(x => x.classList.toggle('sel', x === b));
      }));
      s.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        const act = x.dataset.x;
        if (act === 'cancel') return closeSheet();
        if (act === 'save') {
          const name = s.querySelector('#f-name').value.trim();
          if (!name) { toast('Give your habit a name'); s.querySelector('#f-name').focus(); return; }
          const amount = parseFloat(s.querySelector('#f-amount').value);
          const data = {
            name, emoji: v.emoji, color: v.color, time: v.time, at: s.querySelector('#f-at').value || '',
            days: v.days.length === 7 ? [] : v.days.slice().sort(),
            amount: amount > 0 ? amount : 0, unit: s.querySelector('#f-unit').value,
            note: s.querySelector('#f-note').value.trim()
          };
          if (isNew) state.habits.push(Object.assign({ id: uid(), created: todayKey() }, data));
          else Object.assign(h, data);
          save(); closeSheet(); if (tab !== 'today') setTab('today'); else render();
          if (isNew) toast('Habit created');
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
    const v = { emoji: g ? g.emoji : GOAL_EMOJI[0], color: g ? g.color : COLORS[(state.goals.length + 2) % 5] };
    const emojis = GOAL_EMOJI.includes(v.emoji) ? GOAL_EMOJI : [v.emoji].concat(GOAL_EMOJI);
    openSheet(`<div class="sheet-head"><button class="x" data-x="cancel" aria-label="Close">×</button><h2>${isNew ? 'Create New Goal' : 'Edit Goal'}</h2><button class="save" data-x="save">Save</button></div>
      <div class="f-label">Goal Name</div>
      <input class="f-input" id="g-name" placeholder="e.g. Read 20 books" maxlength="60" value="${g ? esc(g.name) : ''}">
      <div class="f-label">Icon &amp; Color</div>
      ${iconColorHTML(emojis, v)}
      <div class="f-label">Target</div>
      <div class="inline"><input class="f-input" id="g-target" type="number" inputmode="decimal" placeholder="20" min="0" step="any" value="${g ? g.target : ''}" style="max-width:110px">
        <input class="f-input" id="g-unit" placeholder="books, km, $" maxlength="12" value="${g ? esc(g.unit || '') : ''}"></div>
      <div class="f-label">Progress so far <span class="hint">Quick add</span></div>
      <div class="inline"><input class="f-input" id="g-progress" type="number" inputmode="decimal" placeholder="0" min="0" step="any" value="${g ? g.progress : ''}">
        <input class="f-input" id="g-step" type="number" inputmode="decimal" placeholder="+1" min="0" step="any" value="${g ? (g.step || 1) : ''}"></div>
      <div class="f-label">Deadline <span class="hint">optional</span></div>
      <input class="f-input" id="g-deadline" type="date" value="${g && g.deadline ? g.deadline : ''}">
      <div class="form-actions"><button class="btn block" data-x="save">${isNew ? 'Create Goal' : 'Save Changes'}</button>
      ${isNew ? '' : `<button class="link-btn red" data-x="delete">Delete goal</button>`}</div>
    `, s => {
      wireIconColor(s, v);
      s.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        const act = x.dataset.x;
        if (act === 'cancel') return closeSheet();
        if (act === 'save') {
          const name = s.querySelector('#g-name').value.trim();
          const target = parseFloat(s.querySelector('#g-target').value);
          if (!name) return toast('Give your goal a name');
          if (!(target > 0)) return toast('Set a target number above 0');
          const step = parseFloat(s.querySelector('#g-step').value);
          const data = {
            name, target, emoji: v.emoji, color: v.color,
            unit: s.querySelector('#g-unit').value.trim(),
            progress: Math.max(0, parseFloat(s.querySelector('#g-progress').value) || 0),
            step: step > 0 ? step : 1,
            deadline: s.querySelector('#g-deadline').value || ''
          };
          if (isNew) state.goals.push(Object.assign({ id: uid(), created: todayKey(), history: [] }, data));
          else Object.assign(g, data);
          save(); closeSheet(); render();
          if (isNew) toast('Goal created');
        }
        if (act === 'delete') {
          if (!confirm('Delete the goal “' + g.name + '”? This cannot be undone.')) return;
          state.goals = state.goals.filter(x => x !== g); save(); closeSheet(); render(); toast('Goal deleted');
        }
      });
    });
  }

  function logSheet(g) {
    openSheet(`<div class="sheet-head"><button class="x" data-x="cancel" aria-label="Close">×</button><h2>${esc(g.emoji)} Log progress</h2><button class="save" data-x="save">Add</button></div>
      <div class="f-label">Amount ${g.unit ? `<span class="hint">${esc(g.unit)}</span>` : ''}</div>
      <input class="f-input" id="l-amt" type="number" inputmode="decimal" step="any" placeholder="${fmtNum(g.step || 1)}">
      <p class="muted">Currently ${fmtNum(g.progress)} of ${fmtNum(g.target)} ${esc(g.unit || '')}. Use a negative number to subtract.</p>`,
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
    openSheet(`<div class="sheet-head"><span class="spacer"></span><h2>Settings</h2><button class="save" data-x="cancel">Done</button></div>
      ${archived.length ? `<div class="f-label">Archived habits</div><div class="list">${archived.map(h => `<button class="list-btn" data-x="restore" data-id="${h.id}">${esc(h.emoji)} ${esc(h.name)} · Restore</button>`).join('')}</div>` : ''}
      <div class="f-label">Backup</div>
      <div class="list"><button class="list-btn" data-x="export">Export backup file</button><button class="list-btn" data-x="import">Import backup file</button></div>
      <p class="muted" style="margin:0 2px 16px">Your ${nHabits} habit${nHabits === 1 ? '' : 's'} and ${nGoals} goal${nGoals === 1 ? '' : 's'} are saved only on this phone. Export a backup now and then so you never lose them.</p>
      <div class="list"><button class="list-btn red" data-x="reset">Erase all data</button></div>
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
        const sel = parseKey(selDay);
        const left = activeHabits().filter(x => scheduledOn(x, sel) && !isDone(x, selDay) && createdBy(x, sel)).length;
        if (left === 0) toast('🎉 Everything done!');
        else if (h.note) toast(h.note);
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
    else if (act === 'range') { range = el.dataset.r; render(); }
    else if (act === 'goto-progress') setTab('progress');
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
  setInterval(() => { if (tab === 'today' && document.visibilityState === 'visible' && $('#sheet').hidden) render(); }, 60000);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}));
    // When a new version takes over, reload once so the new screens appear
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  }
})();

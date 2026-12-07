'use strict';
const $ = s => document.querySelector(s);
const view = $('#view');
let S = { members: [], events: [], tasks: [], shopping: [], settings: {}, adminExists: false, isAdmin: false, ha: false };
let tab = localStorage.tab || 'home';
let me = Number(localStorage.me) || null;
const adminToken = () => localStorage.adminToken || '';

// ---- Icons (static inline SVG, no external dependency) ----
const ICONS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  tasks: '<circle cx="12" cy="12" r="9.5"/><path d="m8.5 12.3 2.4 2.4 4.6-4.9"/>',
  cart: '<circle cx="9" cy="20.5" r="1.3"/><circle cx="18" cy="20.5" r="1.3"/><path d="M2 3h2.6l2.4 12.2a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.5L21 8H5.7"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4"/>',
  utensils: '<path d="M3 2v7a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3Zm0 0v7"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="3"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  power: '<path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n[k] = v;
  }
  for (const c of kids.flat()) if (c != null) n.append(c);
  return n;
};
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken() }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.key ? t(j.key) : t('errGeneric')); if (r.status === 403 && j.key === 'errAdmin' && adminToken()) { localStorage.removeItem('adminToken'); load(); } /* session expired or revoked: go back to the sign-in screen */ throw new Error(j.key || 'error'); }
  return j;
}
function toast(t) { const n = el('div', { class: 'toast' }, t); $('#toasts').append(n); setTimeout(() => n.remove(), 2600); }
function ask(title, text, okLabel = t('ok'), danger = false) {
  return new Promise(res => {
    const sh = $('#sheet');
    const done = v => { sh.hidden = true; sh.replaceChildren(); res(v); };
    sh.hidden = false;
    sh.onclick = e => { if (e.target === sh) done(false); };
    sh.replaceChildren(el('div', { class: 'sheet' }, el('h3', {}, title), text ? el('p', {}, text) : null,
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', onclick: () => done(false) }, t('cancel')), el('button', { class: 'btn' + (danger ? ' danger' : ''), onclick: () => done(true) }, okLabel))));
  });
}
const memberById = id => S.members.find(m => m.id === id);
const meObj = () => memberById(me);
const avatar = (m, cls = '') => el('span', { class: 'avatar ' + cls, style: 'background:' + (m ? m.color : '#999') }, m ? [...m.name][0] : '?');
const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const empty = (ic, title, sub) => el('div', { class: 'empty' }, el('div', { class: 'circle' }, icon(ic)), el('b', {}, title), sub);

const TABS = [['home', 'tabHome', 'home'], ['cal', 'tabCal', 'cal'], ['tasks', 'tabTasks', 'tasks'], ['shop', 'tabShop', 'cart'], ['ha', 'tabHA', 'bulb'], ['settings', 'tabSettings', 'settings']];
const fam = () => S.settings.familyName || t('ourFamily');
const loc = () => I18N[LANG]._locale;

let loadSeq = 0;
async function load() {
  const seq = ++loadSeq, used = adminToken(); // the token this request is sent with
  const st = await (await fetch('/api/state', { headers: { 'X-Admin-Token': used } })).json();
  if (seq !== loadSeq) return; // a newer load is already running; never let an older answer overwrite it (or delete a token saved meanwhile)
  S = st;
  if (S.isAdmin && S.adminId !== me) { S.isAdmin = false; S.isOwner = false; } // the saved admin sign-in belongs to one member; someone else on this device is not an admin
  if (!S.isAdmin && used && adminToken() === used) localStorage.removeItem('adminToken');
  if (me && !memberById(me)) { me = null; delete localStorage.me; }
  if (tab === 'ha' && !S.ha) tab = 'home';
  applyTheme(); render();
}
function applyTheme() {
  const s = S.settings, r = document.documentElement.style;
  document.body.className = s.theme || 'light';
  r.setProperty('--accent', s.accent || '#4f6bff');
  const bg = s.background;
  let img = 'none';
  if (bg) { const c = bg.split(','); img = `linear-gradient(160deg, ${c[0]}, ${c[1] || c[0]})`; }
  if (s.wallpaperV) img = `url(/wallpaper?v=${s.wallpaperV}) center / cover no-repeat`;
  document.body.classList.toggle('wp', !!s.wallpaperV);
  r.setProperty('--bgimg', img);
  document.title = fam();
  document.querySelector('meta[name=theme-color]').content = s.accent || '#4f6bff';
}

function renderChrome() {
  const m = meObj(), h = new Date().getHours();
  const greet = t(h < 5 ? 'greetNight' : h < 12 ? 'greetMorning' : h < 18 ? 'greetNoon' : 'greetEve');
  const date = new Date().toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' });
  $('#top').replaceChildren(
    el('div', { class: 'hello' }, el('div', { class: 'sub' }, m ? date : ''), el('h1', {}, m ? `${greet}, ${m.name}` : fam())),
    el('button', { class: 'langbtn', 'aria-label': t('language'), title: t('language'), onclick: () => { setLang(LANGS[(LANGS.indexOf(LANG) + 1) % LANGS.length]); applyTheme(); render(); } }, LANGS.filter(l => l !== LANG).map(l => I18N[l]._short)[0]),
    m ? el('button', { 'aria-label': t('switchUser'), onclick: () => { api('POST', '/api/admin/logout').catch(() => {}); localStorage.removeItem('adminToken'); me = null; delete localStorage.me; load(); } }, avatar(m)) : null);
  const nav = $('#tabs');
  nav.hidden = !m;
  nav.setAttribute('aria-label', t('navLabel'));
  nav.replaceChildren(...TABS.filter(x => x[0] !== 'ha' || S.ha).map(([k, label, ic]) =>
    el('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; localStorage.tab = k; render(); } }, icon(ic), t(label))));
}

function render() {
  renderChrome();
  view.replaceChildren();
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  if (!meObj()) return renderWho();
  ({ home: renderHome, cal: renderCal, tasks: renderTasks, shop: renderShop, ha: renderHA, settings: renderSettings, diag: renderDiag })[tab]();
}

function renderWho() {
  view.append(el('div', { class: 'hero-title' }, t('whoAreYou')), el('p', { class: 'muted', style: 'margin:0 4px 16px' }, S.members.length ? t('pickName') : t('noMembers')));
  if (S.members.length) view.append(el('div', { class: 'who-grid' }, S.members.map(m =>
    el('button', { class: 'who', onclick: () => { me = m.id; localStorage.me = m.id; render(); registerPush(false); } }, avatar(m), m.name))));
  view.append(el('div', { class: 'card' }, addMemberForm(t('addAndEnter'), true)));
}
function addMemberForm(label, enter) {
  const inp = el('input', { placeholder: t('name'), maxLength: 30, required: true });
  return el('form', { class: 'addbar', onsubmit: async e => {
    e.preventDefault();
    const r = await api('POST', '/api/members', { name: inp.value });
    if (enter) { me = r.id; localStorage.me = r.id; }
    await load();
  } }, inp, el('button', { class: 'btn' }, label));
}

// ---- Home ----
function renderHome() {
  const today = localISO();
  const todayEv = S.events.filter(e => e.date === today).length;
  const openTasks = S.tasks.filter(t => !t.done).length, openShop = S.shopping.filter(t => !t.done).length;
  const stat = (n, l, ic, to) => el('button', { class: 'stat', onclick: () => { tab = to; localStorage.tab = to; render(); } }, el('div', { class: 'n' }, String(n)), el('div', { class: 'l' }, icon(ic), l));
  view.append(
    el('button', { class: 'dinner', onclick: callDinner }, el('span', { class: 'ico' }, icon('utensils')), el('span', {}, el('b', {}, t('dinnerBtn')), el('span', { class: 's' }, t('dinnerSub')))),
    notifCard(),
    el('button', { class: 'btn ghost block', style: 'margin-bottom:14px;display:flex;align-items:center;justify-content:center;gap:8px', onclick: () => { tab = 'diag'; render(); } }, icon('bell'), t('diagOpen')),
    el('div', { class: 'stats' }, stat(todayEv, t('statToday'), 'cal', 'cal'), stat(openTasks, t('statTasks'), 'tasks', 'tasks'), stat(openShop, t('statShop'), 'cart', 'shop')),
    el('div', { class: 'card' }, el('h2', {}, icon('cal'), t('upcoming')), upcoming(4)),
    el('div', { class: 'card' }, el('h2', {}, icon('tasks'), t('openTasks')), openList(S.tasks, 'tasks', 4)));
}
async function callDinner() {
  if (!await ask(t('dinnerAsk'), t('dinnerAskText'), t('dinnerSend'))) return;
  const r = await api('POST', '/api/dinner', { member_id: me });
  toast(t('dinnerSent', r.pushed, r.live));
}
function notifCard() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext;
  if (supported && Notification.permission === 'granted') return null;
  if (localStorage['ntfy' + me] === '1') return null; // this person already uses ntfy
  const setup = el('button', { class: 'btn ghost', onclick: () => { tab = 'diag'; render(); } }, t('ntSetup'));
  const row = el('div', { style: 'flex-basis:100%;display:flex;gap:8px;flex-wrap:wrap' }, ...(supported ? [el('button', { class: 'btn', onclick: () => registerPush(true) }, t('enable'))] : []), setup);
  return el('div', { class: 'banner', style: 'flex-wrap:wrap' }, icon('bell'), el('div', { class: 't', style: 'flex:1 1 0;min-width:0' }, t(supported ? 'notifOn' : 'notifNeedsHttps')), row);
}
function relDay(d) {
  const td = localISO(), tm = localISO(new Date(Date.now() + 864e5));
  if (d === td) return t('today'); if (d === tm) return t('tomorrow');
  return new Date(d + 'T12:00:00').toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' });
}
function eventRow(e, deletable) {
  const m = memberById(e.member_id), dt = new Date(e.date + 'T12:00:00');
  return el('div', { class: 'ev' },
    el('div', { class: 'badge' }, el('b', {}, String(dt.getDate())), el('s', {}, dt.toLocaleDateString(loc(), { month: 'short' }))),
    el('div', { class: 't' }, e.title, el('small', {}, e.time || t('allDay'), e.ext ? el('span', { class: 'tag' }, el('i', { style: 'background:var(--muted)' }), e.source) : m ? el('span', { class: 'tag' }, el('i', { style: 'background:' + m.color }), m.name) : null)),
    deletable && !e.ext ? el('button', { class: 'x', 'aria-label': t('delete'), onclick: async () => { if (await ask(t('deleteEvent'), e.title, t('delete'), true)) api('DELETE', '/api/events/' + e.id); } }, icon('trash')) : null);
}
function upcoming(n) {
  const today = localISO(), ev = S.events.filter(e => e.date >= today).slice(0, n);
  return ev.length ? ev.map(e => eventRow(e)) : empty('cal', t('noUpcoming'), t('calFree'));
}

// ---- Calendar ----
function renderCal() {
  const ti = el('input', { placeholder: t('whatsHappening'), maxLength: 100, required: true });
  const d = el('input', { type: 'date', required: true, value: localISO(), style: 'flex:1.4' });
  const tm = el('input', { type: 'time', style: 'flex:1' });
  view.append(el('form', { class: 'card', onsubmit: async e => {
    e.preventDefault();
    await api('POST', '/api/events', { title: ti.value, date: d.value, time: tm.value, member_id: me }); ti.value = ''; tm.value = '';
  } }, el('h2', {}, icon('plus'), t('newEvent')), el('div', { class: 'addbar' }, ti, el('button', { class: 'plus', 'aria-label': t('add') }, icon('plus'))), el('div', { class: 'addbar', style: 'margin:0' }, d, tm)));
  const today = localISO(), groups = {};
  S.events.filter(e => e.date >= today).forEach(e => (groups[e.date] ||= []).push(e));
  const keys = Object.keys(groups);
  if (!keys.length) return view.append(el('div', { class: 'card' }, empty('cal', t('noUpcoming'), t('addFirst'))));
  keys.forEach(k => view.append(el('div', { class: 'date-h' }, relDay(k)), el('div', { class: 'card' }, groups[k].map(e => eventRow(e, true)))));
}

// ---- Lists ----
function checkRow(i, kind) {
  const who = kind === 'tasks' && memberById(i.assignee_id);
  return el('div', { class: 'item' + (i.done ? ' done' : '') },
    el('button', { class: 'chk', 'aria-label': t('mark'), onclick: () => api('PATCH', `/api/${kind}/${i.id}`, { done: !i.done }) }, icon('check')),
    el('div', { class: 't' }, i.title, who ? el('small', {}, who.name) : null),
    el('button', { class: 'x', 'aria-label': t('delete'), onclick: () => api('DELETE', `/api/${kind}/${i.id}`) }, icon('trash')));
}
function openList(items, kind, limit) {
  const l = items.filter(i => !i.done).slice(0, limit);
  return l.length ? l.map(i => checkRow(i, kind)) : empty('tasks', t('allDone'), t('nothingOpen'));
}
function listForm(kind, placeholder, withAssignee) {
  const inp = el('input', { placeholder, maxLength: 120, required: true });
  const sel = withAssignee ? el('select', {}, el('option', { value: '' }, t('everyone')), S.members.map(m => el('option', { value: m.id }, m.name))) : null;
  return el('form', { class: 'addbar', onsubmit: async e => {
    e.preventDefault();
    await api('POST', '/api/' + kind, { title: inp.value, member_id: me, assignee_id: sel ? sel.value : null }); inp.value = '';
  } }, inp, sel, el('button', { class: 'plus', 'aria-label': t('add') }, icon('plus')));
}
function renderTasks() {
  view.append(el('div', { class: 'card' }, listForm('tasks', t('newTask'), true), S.tasks.length ? S.tasks.map(i => checkRow(i, 'tasks')) : empty('tasks', t('noTasks'), t('addTaskHint'))));
}
function renderShop() {
  const hasDone = S.shopping.some(i => i.done);
  view.append(el('div', { class: 'card' }, listForm('shopping', t('whatToBuy'), false), S.shopping.length ? S.shopping.map(i => checkRow(i, 'shopping')) : empty('cart', t('listEmpty'), t('writeMissing'))),
    hasDone ? el('button', { class: 'btn ghost block', onclick: () => api('POST', '/api/shopping/clear-done') }, t('clearBought')) : null);
}

// ---- Home Assistant ----
async function renderHA() {
  const box = el('div', { class: 'card' }, el('h2', {}, icon('bulb'), t('ha')), el('p', { class: 'muted' }, t('loading')));
  view.append(box);
  let r; try { r = await (await fetch('/api/ha')).json(); } catch { r = {}; }
  box.replaceChildren(el('h2', {}, icon('bulb'), t('ha')));
  if (!r.entities || !r.entities.length) return box.append(empty('bulb', t('noEntities'), t(r.enabled ? 'haNoneChosen' : 'setEntities')));
  const label = { on: t('haOn'), off: t('haOff'), unavailable: t('haUnavailable') };
  const rowFor = e => {
    const sw = e.actionable && !['scene', 'script', 'button'].includes(e.domain);
    const stEl = el('small', {}, label[e.state] || e.state);
    const row = el('div', { class: 'item' }, el('div', { class: 't' }, e.name, stEl));
    const fire = () => api('POST', '/api/ha/trigger', { entity_id: e.id });
    if (sw) {
      const b = el('button', { class: 'sw' + (e.state === 'on' ? ' on' : ''), role: 'switch', 'aria-checked': String(e.state === 'on'), 'aria-label': e.name, disabled: e.state === 'unavailable' });
      b.onclick = async () => {
        const next = !b.classList.contains('on'); b.disabled = true;
        b.classList.toggle('on', next); b.setAttribute('aria-checked', String(next)); stEl.textContent = next ? label.on : label.off;
        try { await fire(); } catch { b.classList.toggle('on', !next); b.setAttribute('aria-checked', String(!next)); stEl.textContent = !next ? label.on : label.off; }
        b.disabled = false;
      };
      row.append(b);
    } else if (e.actionable) row.append(el('button', { class: 'btn ghost', onclick: async () => { await fire(); toast(t('haRun')); } }, t('haRun')));
    return row;
  };
  r.entities.forEach(e => box.append(rowFor(e)));
}

// ---- Settings (admin) ----
const THEMES = { light: ['thLight', '#f3f4f8', '#fff'], dark: ['thDark', '#0b0d12', '#2a3142'], sunset: ['thSunset', '#fdf1e8', '#ffc9a3'], ocean: ['thOcean', '#e9f3f9', '#a9d6ea'], forest: ['thForest', '#eaf3ec', '#b4dbbb'] };
const BACKGROUNDS = [['', 'bgNone'], ['#ffd6a5,#ffadad', 'bgSunset'], ['#a0c4ff,#bdb2ff', 'bgViolet'], ['#caffbf,#9bf6ff', 'bgMint'], ['#2c3e50,#4ca1af', 'bgDeep'], ['#fdfcfb,#e2d1c3', 'bgSand']];
const ACCENTS = ['#4f6bff', '#7c5cff', '#e8365d', '#ff7a3d', '#16a870', '#0ea5c6'];
function renderSettings() {
  const mm = meObj();
  if (!S.adminExists) {
    const pin = el('input', { type: 'password', placeholder: t('adminPin'), minLength: 6, required: true, autocomplete: 'new-password' });
    return view.append(el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/setup', { member_id: me, pin: pin.value }); localStorage.adminToken = r.token; await load(); } },
      empty('lock', t('createAdmin'), t('createAdminText')), el('p', { class: 'muted', style: 'margin:0 0 6px' }, t('setupWho', mm ? mm.name : '')), el('div', { class: 'addbar', style: 'margin-top:10px' }, pin, el('button', { class: 'btn' }, t('create')))));
  }
  if (!S.isAdmin) {
    const owner = S.members.find(x => x.role === 'owner');
    if (!mm || !['owner', 'admin'].includes(mm.role)) return view.append(el('div', { class: 'card' }, empty('lock', t('adminArea'), t('notAdmin', owner ? owner.name : ''))));
    const pin = el('input', { type: 'password', placeholder: t('adminCode'), required: true, autocomplete: 'current-password' });
    return view.append(el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/login', { member_id: mm.id, pin: pin.value }); localStorage.adminToken = r.token; await load(); } },
      empty('lock', t('adminArea'), t('signInAs', mm.name)), el('div', { class: 'addbar' }, pin, el('button', { class: 'btn' }, t('signIn')))));
  }
  const set = (k, v) => api('POST', '/api/admin/settings', { [k]: v });
  const nm = el('input', { value: S.settings.familyName, placeholder: t('ourFamily'), maxLength: 40 });
  const np = el('input', { type: 'password', placeholder: t('newPin'), minLength: 6 });
  const cur = S.settings;
  view.append(
    el('div', { class: 'sec' }, t('secGeneral')),
    el('form', { class: 'card', onsubmit: e => { e.preventDefault(); set('familyName', nm.value); toast(t('saved')); } }, el('div', { class: 'addbar', style: 'margin:0' }, nm, el('button', { class: 'btn' }, t('save')))),
    el('div', { class: 'sec' }, t('secLook')),
    el('div', { class: 'card' },
      el('h2', {}, t('theme')),
      el('div', { class: 'themes' }, Object.entries(THEMES).map(([k, [n, bg, c]]) => el('button', { class: 'th' + (cur.theme === k ? ' on' : ''), onclick: () => set('theme', k) }, el('span', { class: 'pv', style: 'background:' + bg }, el('i', { style: 'background:' + c })), t(n)))),
      el('h2', { style: 'margin-top:18px' }, t('background')),
      el('div', { class: 'dots' }, BACKGROUNDS.map(([v, n]) => el('button', { class: 'dotbtn' + ((cur.background || '') === v ? ' on' : ''), title: t(n), 'aria-label': t(n), style: 'background:' + (v ? `linear-gradient(160deg,${v.split(',')[0]},${v.split(',')[1]})` : 'var(--card2)'), onclick: () => set('background', v) }))),
      el('h2', { style: 'margin-top:18px' }, t('accent')),
      el('div', { class: 'dots' }, ACCENTS.map(c => el('button', { class: 'dotbtn' + (cur.accent === c ? ' on' : ''), 'aria-label': c, style: 'background:' + c, onclick: () => set('accent', c) }, cur.accent === c ? icon('check') : null)))),
    el('div', { class: 'sec' }, t('secWall')),
    wallpaperCard(),
    el('div', { class: 'sec' }, t('secRoles')),
    el('div', { class: 'card' }, S.isOwner ? el('p', { class: 'muted', style: 'margin:0 0 8px' }, t('rolesHelp')) : null,
      S.members.map(m => {
        const roleName = { owner: 'roleOwner', admin: 'roleAdmin', member: 'roleMember' }[m.role] || 'roleMember';
        const canDelete = m.role === 'member' || (m.role === 'admin' && S.isOwner);
        const acts = [
          S.isOwner && m.role === 'member' ? el('button', { class: 'btn ghost', onclick: () => setAdmin(m) }, t('makeAdmin')) : null,
          S.isOwner && m.role === 'admin' ? el('button', { class: 'btn ghost', onclick: () => setAdmin(m) }, t('resetCode')) : null,
          S.isOwner && m.role === 'admin' ? el('button', { class: 'btn ghost', onclick: async () => { if (await ask(t('demoteAsk', m.name), t('demoteText'), t('removeAdmin'), true)) { await api('POST', `/api/admin/members/${m.id}/role`, { role: 'member' }); await load(); } } }, t('removeAdmin')) : null].filter(Boolean);
        return el('div', { class: 'item', style: 'flex-wrap:wrap' }, avatar(m, 'sm'), el('div', { class: 't' }, m.name, el('small', {}, t(roleName))),
          canDelete ? el('button', { class: 'x', 'aria-label': t('remove'), onclick: async () => { if (await ask(t('removeAsk', m.name), t('removeText'), t('remove'), true)) api('DELETE', '/api/members/' + m.id); } }, icon('trash')) : null,
          acts.length ? el('div', { style: 'flex-basis:100%;display:flex;gap:8px;flex-wrap:wrap;padding-inline-start:44px' }, acts) : null);
      }),
      el('div', { style: 'margin-top:12px' }, addMemberForm(t('add'), false))),
    el('div', { class: 'sec' }, t('secHA')),
    haCard(),
    el('div', { class: 'sec' }, t('ntTitle')),
    ntfyAdminCard(),
    el('div', { class: 'sec' }, t('secFeeds')),
    feedsCard(),
    el('div', { class: 'sec' }, t('secSecurity')),
    el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/pin', { pin: np.value }); localStorage.adminToken = r.token; np.value = ''; toast(t('pinChanged')); } },
      el('div', { class: 'addbar', style: 'margin:0' }, np, el('button', { class: 'btn' }, t('changePin')))),
    el('button', { class: 'btn ghost block', onclick: async () => { await api('POST', '/api/admin/logout'); localStorage.removeItem('adminToken'); await load(); } }, t('exitAdmin')));
}



// ---- Admin roles ----
function askPin(title, text) {
  return new Promise(res => {
    const sh = $('#sheet'), pin = el('input', { type: 'password', minLength: 6, required: true, autocomplete: 'new-password', placeholder: t('adminPin') });
    const done = v => { sh.hidden = true; sh.replaceChildren(); res(v); };
    sh.hidden = false; sh.onclick = e => { if (e.target === sh) done(null); };
    sh.replaceChildren(el('form', { class: 'sheet', onsubmit: e => { e.preventDefault(); done(pin.value); } }, el('h3', {}, title), el('p', {}, text), pin,
      el('div', { class: 'row', style: 'margin-top:12px' }, el('button', { type: 'button', class: 'btn ghost', onclick: () => done(null) }, t('cancel')), el('button', { class: 'btn' }, t('ok')))));
    pin.focus();
  });
}
async function setAdmin(m) {
  const pin = await askPin(t('promoteTitle', m.name), t('promoteText'));
  if (pin) { await api('POST', `/api/admin/members/${m.id}/role`, { role: 'admin', pin }); toast(t('saved')); await load(); }
}

// ---- Wallpaper (admin) ----
async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('x')), 'image/jpeg', 0.85));
}
function wallpaperCard() {
  const inp = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try {
      const blob = await shrink(f);
      const r = await fetch('/api/admin/wallpaper', { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'X-Admin-Token': adminToken() }, body: blob });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.key || 'errImage'); }
      toast(t('wpDone')); await load();
    } catch (e) { toast(t(/^err/.test(e.message) ? e.message : 'errImage')); }
  };
  return el('div', { class: 'card' }, el('p', { class: 'muted', style: 'margin:0 0 12px' }, t('wpHelp')),
    el('div', { class: 'row', style: 'gap:8px' }, inp, el('button', { class: 'btn', onclick: () => inp.click() }, t('wpChoose')),
      S.settings.wallpaperV ? el('button', { class: 'btn ghost', onclick: async () => { await api('DELETE', '/api/admin/wallpaper'); await load(); } }, t('wpRemove')) : null));
}

// ---- Home Assistant settings (admin) ----
function haCard() {
  const box = el('div', { class: 'card' }, el('p', { class: 'muted', style: 'margin:0 0 12px' }, t('haHelp')));
  const url = el('input', { placeholder: t('haUrl'), maxLength: 300, autocomplete: 'off', inputMode: 'url' });
  const tok = el('input', { type: 'password', placeholder: t('haTok'), maxLength: 600, autocomplete: 'off' });
  const msg = el('p', { class: 'muted', style: 'margin:10px 0 0' }), picker = el('div');
  const chosen = new Set(); let known = [];
  const draw = () => {
    const list = [...known, ...[...chosen].filter(id => !known.some(k => k.id === id)).map(id => ({ id, name: id }))];
    picker.replaceChildren(...(list.length ? [el('h2', { style: 'margin-top:14px' }, t('haPick')), ...list.map(e => el('label', { class: 'item', style: 'cursor:pointer' },
      el('input', { type: 'checkbox', checked: chosen.has(e.id), onchange: ev => { ev.target.checked ? chosen.add(e.id) : chosen.delete(e.id); } }), el('div', { class: 't' }, e.name, el('small', {}, e.id))))] : []));
  };
  const form = () => ({ url: url.value.trim(), token: tok.value.trim() });
  const tokenLink = el('div', { style: 'margin:6px 0 0' });
  const detect = async quiet => {
    if (!quiet) msg.textContent = '…';
    let r; try { r = await api('POST', '/api/admin/ha/detect'); } catch { if (!quiet) msg.textContent = ''; return; }
    if (!r.found.length) { if (!quiet) msg.textContent = t('haNotFound'); return; }
    if (quiet && url.value.trim()) return; // the user already typed something while we were looking
    url.value = r.found[0].url; msg.textContent = t('haFound', r.found[0].url);
    tokenLink.replaceChildren(el('a', { style: 'color:var(--accent)', href: r.found[0].url + '/profile/security', target: '_blank', rel: 'noopener' }, t('haTokenLink')));
  };
  const guard = async (fn) => { msg.textContent = '…'; try { await fn(); } catch { msg.textContent = ''; } };
  api('GET', '/api/admin/ha').then(c => {
    url.value = c.url || ''; if (c.hasToken) tok.placeholder = t('haTokKeep'); c.entities.forEach(id => chosen.add(id)); draw();
    if (c.fromEnv) msg.textContent = t('haEnv');
    if (window.haPick) { window.haPick = false; api('POST', '/api/admin/ha/entities', {}).then(e => { known = e.entities; draw(); }).catch(() => {}); }
    if (!c.url) detect(true); // nothing saved yet: look for Home Assistant by itself
    box.append(c.saved ? el('button', { class: 'btn ghost block', style: 'margin-top:10px', onclick: async () => { if (await ask(t('haDiscAsk'), t('haDiscText'), t('haDisc'), true)) { await api('DELETE', '/api/admin/ha'); await load(); } } }, t('haDisc')) : null);
  }).catch(() => {});
  box.append(el('div', { class: 'stack' }, url, tok,
    el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
      el('button', { class: 'btn ghost', onclick: () => detect(false) }, t('haFind')),
      el('button', { class: 'btn ghost', onclick: () => guard(async () => {
        const r = await api('POST', '/api/admin/ha/test', form());
        msg.textContent = r.ok ? t('haTestOk', r.name, r.version) : (r.error === 'auth' ? t('haTestAuth') : r.error === 'status' ? t('haTestStatus', r.status) : t('haTestDown'));
        if (r.ok) { // a working connection is saved right away, so the Smart home tab appears without a separate Save
          await api('POST', '/api/admin/ha', { ...form(), entities: [...chosen] }); toast(t('haSaved')); window.haPick = true; await load();
        }
      }) }, t('haTest')),
      el('button', { class: 'btn ghost', onclick: () => guard(async () => { const r = await api('POST', '/api/admin/ha/entities', form()); known = r.entities; msg.textContent = ''; draw(); }) }, t('haLoad')),
      el('button', { class: 'btn', onclick: () => guard(async () => { await api('POST', '/api/admin/ha', { ...form(), entities: [...chosen] }); msg.textContent = ''; toast(t('haSaved')); await load(); }) }, t('haSave')))), msg, tokenLink, picker);
  return box;
}

// ---- Calendar feeds (admin) ----
function feedsCard() {
  const box = el('div', { class: 'card' }, el('p', { class: 'muted', style: 'margin:0 0 12px' }, t('feedsHelp')));
  const list = el('div', {}), form = el('form', { class: 'stack' });
  const nm = el('input', { placeholder: t('feedName'), maxLength: 40, required: true });
  const u = el('input', { placeholder: t('feedUrl'), maxLength: 800, required: true, type: 'url', autocomplete: 'off' });
  const zones = (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : []);
  const tz = el('select', {}, el('option', { value: '' }, t('tzAuto')), zones.map(z => el('option', { value: z, selected: S.settings.timezone === z }, z)));
  tz.onchange = () => api('POST', '/api/admin/settings', { timezone: tz.value }).then(() => toast(t('saved')));
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = t('feedSyncing');
    try { const r = await api('POST', '/api/admin/feeds', { name: nm.value, url: u.value }); nm.value = ''; u.value = ''; if (r.status !== 'ok') toast(t('feedErr') + ': ' + r.status); await load(); }
    finally { btn.disabled = false; btn.textContent = t('feedAdd'); }
  };
  form.append(nm, u, el('button', { class: 'btn' }, t('feedAdd')));
  box.append(list, form, el('label', { class: 'muted', style: 'display:block;margin:14px 0 6px' }, t('tzLabel')), tz);
  api('GET', '/api/admin/feeds').then(r => {
    list.replaceChildren(...(r.feeds.length ? r.feeds.map(f => {
      const when = f.last_sync ? new Date(f.last_sync).toLocaleString(loc(), { dateStyle: 'short', timeStyle: 'short' }) : '';
      const ok = f.status === 'ok';
      return el('div', { class: 'item' },
        el('div', { class: 't' }, f.name, el('small', {}, f.host + ' · ' + (!f.last_sync ? t('feedNever') : ok ? t('feedLast', when, f.count) : t('feedErr') + ': ' + (f.status || '')))),
        el('button', { class: 'btn ghost', onclick: async ev => { ev.target.textContent = t('feedSyncing'); await api('POST', `/api/admin/feeds/${f.id}/sync`); await load(); } }, t('feedSync')),
        el('button', { class: 'x', 'aria-label': t('remove'), onclick: async () => { if (await ask(t('feedAsk', f.name), t('feedAskText'), t('remove'), true)) { await api('DELETE', '/api/admin/feeds/' + f.id); await load(); } } }, icon('trash')));
    }) : [el('p', { class: 'muted' }, t('noFeeds'))]));
  }).catch(() => {});
  return box;
}

// ---- ntfy: notifications that do not need a trusted certificate ----
function ntfyCard() {
  const box = el('div', { class: 'card' }), msg = el('p', { class: 'muted', style: 'margin:10px 0 0' });
  const head = () => [el('h2', {}, icon('bell'), t('ntTitle')), el('p', { class: 'muted' }, t('ntWhy'))];
  const val = (label, v) => el('div', { class: 'item' }, el('div', { class: 't' }, el('small', {}, label), el('code', { style: 'font-size:14px;word-break:break-all;user-select:all' }, v)),
    el('button', { class: 'btn ghost', onclick: async () => { try { await navigator.clipboard.writeText(v); toast(t('saved')); } catch {} } }, '⧉'));
  const redraw = async () => {
    let r; try { r = await (await fetch('/api/ntfy/me?member_id=' + me)).json(); } catch { r = {}; }
    box.replaceChildren(...head());
    if (!r.enabled) {
      box.append(el('p', {}, t(S.isAdmin ? 'ntOffAdmin' : 'ntOffUser')));
      if (S.isAdmin) box.append(el('button', { class: 'btn', onclick: async () => { await api('POST', '/api/admin/ntfy', { server: 'https://ntfy.sh' }); redraw(); } }, t('ntTurnOn')));
      return;
    }
    if (r.joined) localStorage['ntfy' + me] = '1'; else localStorage.removeItem('ntfy' + me);
    let link = null;
    try { const u = new URL(r.server); if (u.protocol === 'https:' && (u.pathname === '/' || u.pathname === '')) link = el('a', { class: 'btn ghost block', style: 'display:block;text-align:center;margin:8px 0', href: 'ntfy://' + u.host + '/' + r.topic }, t('ntOpen')); } catch {}
    box.append(el('p', {}, t('ntStep1'), ' ', el('a', { style: 'color:var(--accent)', href: 'https://play.google.com/store/apps/details?id=io.heckel.ntfy', target: '_blank', rel: 'noopener' }, 'Google Play')),
      el('p', {}, t('ntStep2')), val(t('ntServer'), r.server), val(t('ntTopic'), r.topic), ...(link ? [link] : []),
      el('p', {}, t('ntStep3')),
      r.joined ? el('div', { class: 'banner', style: 'flex-wrap:wrap' }, icon('check'), el('div', { class: 't', style: 'flex:1 1 0;min-width:0' }, t('ntOn')), el('button', { class: 'btn ghost', style: 'flex-basis:100%', onclick: async () => { await api('POST', '/api/ntfy/join', { member_id: me, on: false }); redraw(); } }, t('ntOffMe')))
        : el('button', { class: 'btn', onclick: async () => { await api('POST', '/api/ntfy/join', { member_id: me, lang: LANG }); redraw(); } }, t('ntJoined')),
      el('p', {}, t('ntStep4')),
      el('button', { class: 'btn ghost', onclick: async () => {
        msg.textContent = '…';
        const j = await fetch('/api/ntfy/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member_id: me, lang: LANG }) }).then(x => x.json()).catch(() => ({}));
        msg.textContent = j.ok ? t('ntTestOk') : j.key ? t(j.key) : t('ntTestFail', j.detail || '?');
      } }, t('ntTest')), msg,
      el('p', { class: 'muted' }, t('ntBattery')), el('p', { class: 'muted' }, t('ntBoth')));
  };
  box.append(...head()); redraw(); return box;
}
function ntfyAdminCard() {
  const box = el('div', { class: 'card' }, el('p', { class: 'muted', style: 'margin:0 0 12px' }, t('ntAdminHelp')));
  const srv = el('input', { placeholder: 'https://ntfy.sh', maxLength: 200, autocomplete: 'off', inputMode: 'url' });
  const tok = el('input', { type: 'password', placeholder: t('ntToken'), maxLength: 300, autocomplete: 'off' });
  const info = el('p', { class: 'muted', style: 'margin:10px 0 0' });
  api('GET', '/api/admin/ntfy').then(c => {
    srv.value = c.server || ''; if (c.hasToken) tok.placeholder = t('haTokKeep'); if (c.enabled) info.textContent = t('ntPeople', c.joined);
    box.append(el('form', { onsubmit: async e => { e.preventDefault(); await api('POST', '/api/admin/ntfy', { server: srv.value.trim() || 'https://ntfy.sh', token: tok.value }); toast(t('ntSaved')); tok.value = ''; load(); } },
      el('div', { class: 'addbar', style: 'margin:0 0 8px' }, srv), el('div', { class: 'addbar', style: 'margin:0' }, tok, el('button', { class: 'btn' }, t('save')))), info);
    if (c.enabled) box.append(el('button', { class: 'btn ghost block', style: 'margin-top:10px', onclick: async () => { if (await ask(t('ntRemove'), t('ntAdminHelp'), t('ntRemove'), true)) { await api('DELETE', '/api/admin/ntfy'); await load(); } } }, t('ntRemove')));
  }).catch(() => {});
  return box;
}

// ---- Notification diagnostics ----
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const untrusted = e => !!e && (e.name === 'SecurityError' || /certificate|unknown error|ssl/i.test(String(e.message)));
const explain = e => untrusted(e) ? t('hintUntrusted', location.host, location.port ? ':' + location.port : '') : (e && e.name ? e.name + ': ' : '') + (e && e.message || '');
const isTailscale = h => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h);
async function renderDiag() {
  const box = el('div', { class: 'card' }, el('h2', {}, icon('bell'), t('diagTitle')), el('p', { class: 'muted' }, t('loading')));
  view.append(el('button', { class: 'btn ghost', style: 'margin-bottom:12px', onclick: () => { tab = 'home'; render(); } }, t('diagBack')), ntfyCard(), box,
    el('details', { class: 'card' }, el('summary', { style: 'cursor:pointer;font-weight:600' }, t('tsTitle')), el('div', { style: 'white-space:pre-line;margin-top:10px;word-break:break-word' }, t('tsSteps'))));
  const r = { addr: location.origin, https: location.protocol === 'https:', secure: window.isSecureContext, swSupported: 'serviceWorker' in navigator, pushSupported: 'PushManager' in window && 'Notification' in window };
  r.perm = 'Notification' in window ? Notification.permission : 'unsupported';
  let reg = null, sub = null;
  try { if (r.swSupported && r.secure) { reg = await navigator.serviceWorker.getRegistration(); sub = reg && r.pushSupported ? await reg.pushManager.getSubscription() : null; } } catch {}
  if (!reg && r.swSupported && r.secure) { try { reg = await navigator.serviceWorker.register('/sw.js'); } catch (e) { r.swError = e; } } // really try, so the real error is shown
  r.sw = !!(reg && (reg.active || reg.waiting || reg.installing)); r.sub = !!sub;
  let srv = null; try { srv = await (await fetch('/api/diag?endpoint=' + encodeURIComponent(sub ? sub.endpoint : ''))).json(); } catch {}
  const row = (label, state, extra) => el('div', { class: 'item' }, el('i', { 'aria-label': state === true ? t('dgOk') : state === false ? t('dgBad') : t('dgUnknown'), style: 'flex:none;width:14px;height:14px;border-radius:50%;background:' + (state === true ? 'var(--ok)' : state === false ? 'var(--danger)' : 'var(--muted)') }), el('div', { class: 't' }, label, extra ? el('small', { style: 'white-space:normal' }, extra) : null));
  const hints = [];
  const httpsUrl = 'https://' + location.host;
  if (!r.https) hints.push(el('div', {}, t('hintHttp') + ' ', el('a', { href: httpsUrl }, httpsUrl)));
  else if (!r.secure) hints.push(el('div', {}, t('hintCert')));
  if (isTailscale(location.hostname)) hints.push(el('div', {}, t('hintTailscale')));
  if (isIOS && !isStandalone) hints.push(el('div', {}, t('hintIOS')));
  if (r.perm === 'denied') hints.push(el('div', {}, t('hintPerm')));
  if (r.swError) hints.push(el('div', {}, explain(r.swError)), el('code', { style: 'font-size:12px;word-break:break-all;opacity:.8' }, r.swError.name + ': ' + r.swError.message));
  else if (r.https && r.secure && !r.sw && r.pushSupported) hints.push(el('div', {}, t('hintNoSw')));
  if (srv && srv.reach && !srv.reach.ok) hints.push(el('div', {}, t('hintReach') + ' (' + srv.reach.error + ')'));
  const secureOk = r.https && r.secure;
  const out = [el('h2', {}, icon('bell'), t('diagTitle')), el('p', { class: 'muted' }, t('diagIntro')),
    row(t('dgAddr'), isTailscale(location.hostname) ? false : null, r.addr),
    row(t('dgSecure'), secureOk), row(t('dgPush'), r.pushSupported && r.swSupported), row(t('dgSw'), secureOk ? r.sw : false),
    row(t('dgPerm'), r.perm === 'granted' ? true : r.perm === 'denied' ? false : null, r.perm),
    row(t('dgSub'), r.sub), row(t('dgKnown'), srv ? srv.known : null, srv ? t('diagSubs', srv.subs) : null),
    row(t('dgReach'), srv && srv.reach ? srv.reach.ok : null, srv && srv.reach && srv.reach.ok ? srv.reach.ms + ' ms' : null)];
  if (hints.length) out.push(el('div', { class: 'banner', style: 'flex-direction:column;align-items:stretch;gap:8px;margin-top:14px' }, hints));
  const msg = el('p', { class: 'muted', style: 'margin-top:10px' });
  out.push(el('div', { class: 'row', style: 'margin-top:14px;gap:8px;flex-wrap:wrap' },
    el('button', { class: 'btn', onclick: async () => { msg.textContent = ''; const ok = await registerPush(true); if (ok === false && window.lastPushError) msg.textContent = window.lastPushError; else render(); } }, t('diagEnable')),
    sub ? el('button', { class: 'btn ghost', onclick: async () => {
      msg.textContent = '…';
      const j = await fetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).then(x => x.json()).catch(() => ({}));
      msg.textContent = j.ok ? t('diagTestOk') : t('diagTestFail', (j.status || '') + ' ' + (j.detail || (j.key ? t(j.key) : '')));
    } }, t('diagTest')) : null,
    el('button', { class: 'btn ghost', onclick: () => render() }, t('diagRecheck'))), msg);
  box.replaceChildren(...out);
}

// ---- Push + SSE ----
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
async function registerPush(ask) {
  window.lastPushError = '';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.isSecureContext) { window.lastPushError = t('hintCert'); return false; }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    if (Notification.permission === 'default' && ask) await Notification.requestPermission();
    if (Notification.permission !== 'granted') { window.lastPushError = t('hintPerm'); return false; }
    const { publicKey } = await (await fetch('/api/vapid')).json();
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey) {
      const cur = new Uint8Array(sub.options.applicationServerKey), want = b64(publicKey);
      if (cur.length !== want.length || cur.some((v, i) => v !== want[i])) { await sub.unsubscribe(); sub = null; }
    }
    sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
    await api('POST', '/api/subscribe', { subscription: sub.toJSON(), member_id: me, lang: LANG });
    if (ask) { toast(t('notifEnabled')); if (tab !== 'diag') render(); }
    return true;
  } catch (e) { console.warn('push', e); window.lastPushError = explain(e); if (ask) toast(untrusted(e) ? t('errUntrustedShort') : t('notifFailed')); return false; }
}
function beep() {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach(t => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; o.connect(g); g.connect(c.destination); g.gain.setValueAtTime(0.3, c.currentTime + t); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.25); });
  } catch {}
}
function showDinner(p) {
  const o = $('#overlay');
  o.hidden = false;
  o.replaceChildren(el('div', { class: 'ring' }, icon('utensils')), el('h2', {}, t('dinnerOverlay')), el('p', {}, (p.name ? p.name + ': ' : '') + t('dinnerBody')), el('button', { onclick: () => { o.hidden = true; } }, t('onMyWay')));
  navigator.vibrate && navigator.vibrate([300, 150, 300, 150, 600]);
  beep();
}
function connect() {
  const es = new EventSource('/api/stream');
  es.addEventListener('change', load);
  es.addEventListener('ha', () => tab === 'ha' && render());
  es.addEventListener('dinner', e => { const p = JSON.parse(e.data); if (!p.from || p.from !== me) showDinner(p); });
  es.onopen = load;
}
// Fallback if the live connection is blocked or buffered by a proxy: when the phone wakes up, and every 30 s, check whether Home Assistant
// was connected or disconnected, so the Smart home tab appears without reloading (only that is re-checked, so forms are never redrawn under you).
async function checkHA() {
  try { const st = await (await fetch('/api/state', { headers: { 'X-Admin-Token': adminToken() } })).json(); if (st.ha !== S.ha) load(); } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkHA(); });
setInterval(() => { if (!document.hidden) checkHA(); }, 30000);

load().then(() => { connect(); if (me) registerPush(false); });

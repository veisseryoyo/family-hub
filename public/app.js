'use strict';
const $ = s => document.querySelector(s);
const view = $('#view');
let S = { members: [], events: [], tasks: [], shopping: [], settings: {}, adminExists: false, isAdmin: false, ha: false };
let tab = localStorage.tab || 'home';
let me = Number(localStorage.me) || null;
const adminToken = () => localStorage.adminToken || '';

// ---- אייקונים (SVG סטטי, בלי תלות חיצונית) ----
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
  if (!r.ok) { toast(j.error || 'שגיאה'); throw new Error(j.error); }
  return j;
}
function toast(t) { const n = el('div', { class: 'toast' }, t); $('#toasts').append(n); setTimeout(() => n.remove(), 2600); }
function ask(title, text, okLabel = 'אישור', danger = false) {
  return new Promise(res => {
    const sh = $('#sheet');
    const done = v => { sh.hidden = true; sh.replaceChildren(); res(v); };
    sh.hidden = false;
    sh.onclick = e => { if (e.target === sh) done(false); };
    sh.replaceChildren(el('div', { class: 'sheet' }, el('h3', {}, title), text ? el('p', {}, text) : null,
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', onclick: () => done(false) }, 'ביטול'), el('button', { class: 'btn' + (danger ? ' danger' : ''), onclick: () => done(true) }, okLabel))));
  });
}
const memberById = id => S.members.find(m => m.id === id);
const meObj = () => memberById(me);
const avatar = (m, cls = '') => el('span', { class: 'avatar ' + cls, style: 'background:' + (m ? m.color : '#999') }, m ? [...m.name][0] : '?');
const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const empty = (ic, title, sub) => el('div', { class: 'empty' }, el('div', { class: 'circle' }, icon(ic)), el('b', {}, title), sub);

const TABS = [['home', 'בית', 'home'], ['cal', 'יומן', 'cal'], ['tasks', 'משימות', 'tasks'], ['shop', 'קניות', 'cart'], ['ha', 'בית חכם', 'bulb'], ['settings', 'הגדרות', 'settings']];

async function load() {
  S = await (await fetch('/api/state', { headers: { 'X-Admin-Token': adminToken() } })).json();
  if (!S.isAdmin && adminToken()) localStorage.removeItem('adminToken');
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
  r.setProperty('--bgimg', img);
  document.title = s.familyName || 'Family Hub';
  document.querySelector('meta[name=theme-color]').content = s.accent || '#4f6bff';
}

function renderChrome() {
  const m = meObj(), h = new Date().getHours();
  const greet = h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 18 ? 'צהריים טובים' : 'ערב טוב';
  const date = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#top').replaceChildren(
    el('div', { class: 'hello' }, el('div', { class: 'sub' }, m ? date : (S.settings.familyName || '')), el('h1', {}, m ? `${greet}, ${m.name}` : (S.settings.familyName || 'Family Hub'))),
    m ? el('button', { 'aria-label': 'החלפת משתמש', onclick: () => { me = null; delete localStorage.me; render(); } }, avatar(m)) : null);
  const nav = $('#tabs');
  nav.hidden = !m;
  nav.replaceChildren(...TABS.filter(t => t[0] !== 'ha' || S.ha).map(([k, label, ic]) =>
    el('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; localStorage.tab = k; render(); } }, icon(ic), label)));
}

function render() {
  renderChrome();
  view.replaceChildren();
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  if (!meObj()) return renderWho();
  ({ home: renderHome, cal: renderCal, tasks: renderTasks, shop: renderShop, ha: renderHA, settings: renderSettings })[tab]();
}

function renderWho() {
  view.append(el('div', { class: 'hero-title' }, 'מי אתם?'), el('p', { class: 'muted', style: 'margin:0 4px 16px' }, S.members.length ? 'בחרו את השם שלכם כדי להמשיך.' : 'עוד אין בני משפחה. הוסיפו את עצמכם כדי להתחיל.'));
  if (S.members.length) view.append(el('div', { class: 'who-grid' }, S.members.map(m =>
    el('button', { class: 'who', onclick: () => { me = m.id; localStorage.me = m.id; render(); registerPush(false); } }, avatar(m), m.name))));
  view.append(el('div', { class: 'card' }, addMemberForm('הוסף והיכנס', true)));
}
function addMemberForm(label, enter) {
  const inp = el('input', { placeholder: 'שם', maxLength: 30, required: true });
  return el('form', { class: 'addbar', onsubmit: async e => {
    e.preventDefault();
    const r = await api('POST', '/api/members', { name: inp.value });
    if (enter) { me = r.id; localStorage.me = r.id; }
    await load();
  } }, inp, el('button', { class: 'btn' }, label));
}

// ---- בית ----
function renderHome() {
  const today = localISO();
  const todayEv = S.events.filter(e => e.date === today).length;
  const openTasks = S.tasks.filter(t => !t.done).length, openShop = S.shopping.filter(t => !t.done).length;
  const stat = (n, l, ic, to) => el('button', { class: 'stat', onclick: () => { tab = to; localStorage.tab = to; render(); } }, el('div', { class: 'n' }, String(n)), el('div', { class: 'l' }, icon(ic), l));
  view.append(
    el('button', { class: 'dinner', onclick: callDinner }, el('span', { class: 'ico' }, icon('utensils')), el('span', {}, el('b', {}, 'בואו לאכול, האוכל מוכן!'), el('span', { class: 's' }, 'לחיצה אחת ושולחים לכל המשפחה'))),
    notifCard(),
    el('div', { class: 'stats' }, stat(todayEv, 'אירועים היום', 'cal', 'cal'), stat(openTasks, 'משימות פתוחות', 'tasks', 'tasks'), stat(openShop, 'לקנות', 'cart', 'shop')),
    el('div', { class: 'card' }, el('h2', {}, icon('cal'), 'הקרוב ביומן'), upcoming(4)),
    el('div', { class: 'card' }, el('h2', {}, icon('tasks'), 'משימות פתוחות'), openList(S.tasks, 'tasks', 4)));
}
async function callDinner() {
  if (!await ask('לקרוא לכולם לאכול?', 'כל בני המשפחה יקבלו התראה "האוכל מוכן".', 'שלח לכולם')) return;
  const r = await api('POST', '/api/dinner', { member_id: me });
  toast(`נשלח! ${r.pushed} התראות, ${r.live} מכשירים פתוחים`);
}
function notifCard() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext;
  if (supported && Notification.permission === 'granted') return null;
  if (supported) return el('div', { class: 'banner' }, icon('bell'), el('div', { class: 't' }, 'קבלו "האוכל מוכן" גם כשהאפליקציה סגורה'), el('button', { class: 'btn', onclick: () => registerPush(true) }, 'הפעלה'));
  return el('div', { class: 'banner' }, icon('bell'), el('div', { class: 't' }, 'התראות ברקע דורשות HTTPS. כרגע ההתראה תופיע רק כשהאפליקציה פתוחה.'));
}
function relDay(d) {
  const t = localISO(), tm = localISO(new Date(Date.now() + 864e5));
  if (d === t) return 'היום'; if (d === tm) return 'מחר';
  return new Date(d + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
}
function eventRow(e, deletable) {
  const m = memberById(e.member_id), dt = new Date(e.date + 'T12:00:00');
  return el('div', { class: 'ev' },
    el('div', { class: 'badge' }, el('b', {}, String(dt.getDate())), el('s', {}, dt.toLocaleDateString('he-IL', { month: 'short' }))),
    el('div', { class: 't' }, e.title, el('small', {}, e.time || 'כל היום', m ? el('span', { class: 'tag' }, el('i', { style: 'background:' + m.color }), m.name) : null)),
    deletable ? el('button', { class: 'x', 'aria-label': 'מחק', onclick: async () => { if (await ask('למחוק את האירוע?', e.title, 'מחק', true)) api('DELETE', '/api/events/' + e.id); } }, icon('trash')) : null);
}
function upcoming(n) {
  const today = localISO(), ev = S.events.filter(e => e.date >= today).slice(0, n);
  return ev.length ? ev.map(e => eventRow(e)) : empty('cal', 'אין אירועים קרובים', 'היומן פנוי');
}

// ---- יומן ----
function renderCal() {
  const t = el('input', { placeholder: 'מה קורה?', maxLength: 100, required: true });
  const d = el('input', { type: 'date', required: true, value: localISO(), style: 'flex:1.4' });
  const tm = el('input', { type: 'time', style: 'flex:1' });
  view.append(el('form', { class: 'card', onsubmit: async e => {
    e.preventDefault();
    await api('POST', '/api/events', { title: t.value, date: d.value, time: tm.value, member_id: me }); t.value = ''; tm.value = '';
  } }, el('h2', {}, icon('plus'), 'אירוע חדש'), el('div', { class: 'addbar' }, t, el('button', { class: 'plus', 'aria-label': 'הוסף' }, icon('plus'))), el('div', { class: 'addbar', style: 'margin:0' }, d, tm)));
  const today = localISO(), groups = {};
  S.events.filter(e => e.date >= today).forEach(e => (groups[e.date] ||= []).push(e));
  const keys = Object.keys(groups);
  if (!keys.length) return view.append(el('div', { class: 'card' }, empty('cal', 'אין אירועים קרובים', 'הוסיפו את הראשון למעלה')));
  keys.forEach(k => view.append(el('div', { class: 'date-h' }, relDay(k)), el('div', { class: 'card' }, groups[k].map(e => eventRow(e, true)))));
}

// ---- רשימות ----
function checkRow(i, kind) {
  const who = kind === 'tasks' && memberById(i.assignee_id);
  return el('div', { class: 'item' + (i.done ? ' done' : '') },
    el('button', { class: 'chk', 'aria-label': 'סמן', onclick: () => api('PATCH', `/api/${kind}/${i.id}`, { done: !i.done }) }, icon('check')),
    el('div', { class: 't' }, i.title, who ? el('small', {}, who.name) : null),
    el('button', { class: 'x', 'aria-label': 'מחק', onclick: () => api('DELETE', `/api/${kind}/${i.id}`) }, icon('trash')));
}
function openList(items, kind, limit) {
  const l = items.filter(i => !i.done).slice(0, limit);
  return l.length ? l.map(i => checkRow(i, kind)) : empty('tasks', 'הכל בוצע', 'אין כלום פתוח כרגע');
}
function listForm(kind, placeholder, withAssignee) {
  const inp = el('input', { placeholder, maxLength: 120, required: true });
  const sel = withAssignee ? el('select', {}, el('option', { value: '' }, 'לכולם'), S.members.map(m => el('option', { value: m.id }, m.name))) : null;
  return el('form', { class: 'addbar', onsubmit: async e => {
    e.preventDefault();
    await api('POST', '/api/' + kind, { title: inp.value, member_id: me, assignee_id: sel ? sel.value : null }); inp.value = '';
  } }, inp, sel, el('button', { class: 'plus', 'aria-label': 'הוסף' }, icon('plus')));
}
function renderTasks() {
  view.append(el('div', { class: 'card' }, listForm('tasks', 'משימה חדשה', true), S.tasks.length ? S.tasks.map(i => checkRow(i, 'tasks')) : empty('tasks', 'אין משימות', 'הוסיפו משימה למשפחה')));
}
function renderShop() {
  const hasDone = S.shopping.some(i => i.done);
  view.append(el('div', { class: 'card' }, listForm('shopping', 'מה צריך לקנות?', false), S.shopping.length ? S.shopping.map(i => checkRow(i, 'shopping')) : empty('cart', 'הרשימה ריקה', 'כתבו מה חסר בבית')),
    hasDone ? el('button', { class: 'btn ghost block', onclick: () => api('POST', '/api/shopping/clear-done') }, 'נקה פריטים שנקנו') : null);
}

// ---- Home Assistant ----
async function renderHA() {
  const box = el('div', { class: 'card' }, el('h2', {}, icon('bulb'), 'בית חכם'), el('p', { class: 'muted' }, 'טוען...'));
  view.append(box);
  let r; try { r = await (await fetch('/api/ha')).json(); } catch { r = {}; }
  box.replaceChildren(el('h2', {}, icon('bulb'), 'בית חכם'));
  if (!r.entities || !r.entities.length) return box.append(empty('bulb', 'אין ישויות', 'הגדירו HA_ENTITIES'));
  const label = { on: 'דלוק', off: 'כבוי', unavailable: 'לא זמין' };
  r.entities.forEach(e => box.append(el('div', { class: 'item' },
    el('div', { class: 't' }, e.name, el('small', {}, label[e.state] || e.state)),
    e.actionable ? el('button', { class: 'btn' + (e.state === 'on' ? '' : ' ghost'), onclick: async () => { await api('POST', '/api/ha/trigger', { entity_id: e.id }); setTimeout(() => tab === 'ha' && render(), 600); } }, e.domain === 'scene' || e.domain === 'script' || e.domain === 'button' ? 'הפעל' : 'החלף') : null)));
}

// ---- הגדרות (מנהל) ----
const THEMES = { light: ['בהיר', '#f3f4f8', '#fff'], dark: ['כהה', '#0b0d12', '#2a3142'], sunset: ['שקיעה', '#fdf1e8', '#ffc9a3'], ocean: ['ים', '#e9f3f9', '#a9d6ea'], forest: ['יער', '#eaf3ec', '#b4dbbb'] };
const BACKGROUNDS = [['', 'ללא'], ['#ffd6a5,#ffadad', 'שקיעה'], ['#a0c4ff,#bdb2ff', 'סגלגל'], ['#caffbf,#9bf6ff', 'מנטה'], ['#2c3e50,#4ca1af', 'ים עמוק'], ['#fdfcfb,#e2d1c3', 'חול']];
const ACCENTS = ['#4f6bff', '#7c5cff', '#e8365d', '#ff7a3d', '#16a870', '#0ea5c6'];
function renderSettings() {
  if (!S.adminExists) {
    const pin = el('input', { type: 'password', placeholder: 'קוד מנהל (4 תווים ומעלה)', minLength: 4, required: true });
    return view.append(el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/setup', { pin: pin.value }); localStorage.adminToken = r.token; await load(); } },
      empty('lock', 'יצירת מנהל', 'מי שבוחר את הקוד הראשון הופך למנהל: רק הוא משנה עיצוב, מסיר בני משפחה ומחליף קוד.'), el('div', { class: 'addbar' }, pin, el('button', { class: 'btn' }, 'צור'))));
  }
  if (!S.isAdmin) {
    const pin = el('input', { type: 'password', placeholder: 'קוד מנהל', required: true });
    return view.append(el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/login', { pin: pin.value }); localStorage.adminToken = r.token; await load(); } },
      empty('lock', 'אזור מנהל', 'ההגדרות זמינות רק למנהל המשפחה.'), el('div', { class: 'addbar' }, pin, el('button', { class: 'btn' }, 'כניסה'))));
  }
  const set = (k, v) => api('POST', '/api/admin/settings', { [k]: v });
  const nm = el('input', { value: S.settings.familyName, maxLength: 40 });
  const np = el('input', { type: 'password', placeholder: 'קוד חדש', minLength: 4 });
  const cur = S.settings;
  view.append(
    el('div', { class: 'sec' }, 'כללי'),
    el('form', { class: 'card', onsubmit: e => { e.preventDefault(); set('familyName', nm.value); toast('נשמר'); } }, el('div', { class: 'addbar', style: 'margin:0' }, nm, el('button', { class: 'btn' }, 'שמור'))),
    el('div', { class: 'sec' }, 'מראה'),
    el('div', { class: 'card' },
      el('h2', {}, 'ערכת נושא'),
      el('div', { class: 'themes' }, Object.entries(THEMES).map(([k, [n, bg, c]]) => el('button', { class: 'th' + (cur.theme === k ? ' on' : ''), onclick: () => set('theme', k) }, el('span', { class: 'pv', style: 'background:' + bg }, el('i', { style: 'background:' + c })), n))),
      el('h2', { style: 'margin-top:18px' }, 'רקע'),
      el('div', { class: 'dots' }, BACKGROUNDS.map(([v, n]) => el('button', { class: 'dotbtn' + ((cur.background || '') === v ? ' on' : ''), title: n, 'aria-label': n, style: 'background:' + (v ? `linear-gradient(160deg,${v.split(',')[0]},${v.split(',')[1]})` : 'var(--card2)'), onclick: () => set('background', v) }))),
      el('h2', { style: 'margin-top:18px' }, 'צבע ראשי'),
      el('div', { class: 'dots' }, ACCENTS.map(c => el('button', { class: 'dotbtn' + (cur.accent === c ? ' on' : ''), 'aria-label': c, style: 'background:' + c, onclick: () => set('accent', c) }, cur.accent === c ? icon('check') : null)))),
    el('div', { class: 'sec' }, 'משפחה'),
    el('div', { class: 'card' }, S.members.map(m => el('div', { class: 'item' }, avatar(m, 'sm'), el('div', { class: 't' }, m.name),
      el('button', { class: 'x', 'aria-label': 'הסר', onclick: async () => { if (await ask('להסיר את ' + m.name + '?', 'האירועים והמשימות יישארו.', 'הסר', true)) api('DELETE', '/api/members/' + m.id); } }, icon('trash')))),
      el('div', { style: 'margin-top:12px' }, addMemberForm('הוסף', false))),
    el('div', { class: 'sec' }, 'אבטחה'),
    el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/pin', { pin: np.value }); localStorage.adminToken = r.token; np.value = ''; toast('הקוד הוחלף'); } },
      el('div', { class: 'addbar', style: 'margin:0' }, np, el('button', { class: 'btn' }, 'החלף קוד'))),
    el('button', { class: 'btn ghost block', onclick: async () => { await api('POST', '/api/admin/logout'); localStorage.removeItem('adminToken'); await load(); } }, 'יציאה ממצב מנהל'));
}

// ---- Push + SSE ----
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
async function registerPush(ask) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.isSecureContext) return;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    if (Notification.permission === 'default' && ask) await Notification.requestPermission();
    if (Notification.permission !== 'granted') return;
    const { publicKey } = await (await fetch('/api/vapid')).json();
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
    await api('POST', '/api/subscribe', { subscription: sub.toJSON(), member_id: me });
    if (ask) { toast('התראות הופעלו'); render(); }
  } catch (e) { console.warn('push', e); if (ask) toast('לא הצלחנו להפעיל התראות'); }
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
  o.replaceChildren(el('div', { class: 'ring' }, icon('utensils')), el('h2', {}, 'בואו לאכול!'), el('p', {}, p.body), el('button', { onclick: () => { o.hidden = true; } }, 'בדרך!'));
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

load().then(() => { connect(); if (me) registerPush(false); });

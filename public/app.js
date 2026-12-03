'use strict';
const $ = s => document.querySelector(s);
const view = $('#view');
let S = { members: [], events: [], tasks: [], shopping: [], settings: {}, adminExists: false, isAdmin: false };
let tab = localStorage.tab || 'home';
let me = Number(localStorage.me) || null;
const adminToken = () => localStorage.adminToken || '';

const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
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
function toast(t) { const n = el('div', { class: 'toast' }, t); document.body.append(n); setTimeout(() => n.remove(), 2500); }
const memberById = id => S.members.find(m => m.id === id);
const meObj = () => memberById(me);

async function load() {
  S = await (await fetch('/api/state', { headers: { 'X-Admin-Token': adminToken() } })).json();
  if (!S.isAdmin && adminToken()) localStorage.removeItem('adminToken');
  if (me && !memberById(me)) { me = null; delete localStorage.me; }
  $('#haTab').hidden = !S.ha;
  if (tab === 'ha' && !S.ha) tab = 'home';
  applyTheme(); render();
}
function applyTheme() {
  const s = S.settings;
  document.body.className = s.theme || 'light';
  document.documentElement.style.setProperty('--accent', s.accent || '#3498db');
  const bg = s.background;
  let img = 'none';
  if (bg) { const c = bg.split(','); img = c.length === 2 ? `linear-gradient(160deg, ${c[0]}, ${c[1]})` : `linear-gradient(${c[0]}, ${c[0]})`; }
  document.documentElement.style.setProperty('--bgimg', img);
  $('#title').textContent = s.familyName || 'המשפחה שלנו';
  document.title = s.familyName || 'Family Hub';
}

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#who').textContent = meObj() ? '👤 ' + meObj().name : 'מי אני?';
  view.replaceChildren();
  if (!meObj()) return renderWho();
  ({ home: renderHome, cal: renderCal, tasks: renderTasks, shop: renderShop, ha: renderHA, settings: renderSettings })[tab]();
}

function renderWho() {
  view.append(el('div', { class: 'card' },
    el('h2', {}, 'מי אתם?'),
    S.members.length ? el('div', {}, S.members.map(m => el('div', { class: 'item' },
      el('span', { class: 'dot', style: 'background:' + m.color }),
      el('button', { class: 'btn t', onclick: () => { me = m.id; localStorage.me = m.id; render(); registerPush(false); } }, m.name)))) : el('p', { class: 'muted' }, 'עוד אין בני משפחה. הוסיפו את עצמכם:'),
    addMemberForm()));
}
function addMemberForm() {
  const inp = el('input', { placeholder: 'שם חדש', maxLength: 30 });
  return el('form', { class: 'row', onsubmit: async e => {
    e.preventDefault();
    const r = await api('POST', '/api/members', { name: inp.value });
    me = r.id; localStorage.me = r.id; await load();
  } }, inp, el('button', { class: 'btn' }, 'הוסף והיכנס'));
}

// ---- בית ----
function renderHome() {
  view.append(
    el('button', { class: 'dinner', onclick: callDinner }, '🍽️ בואו לאכול, האוכל מוכן!', el('small', {}, 'שולח התראה לכל המשפחה')),
    notifCard(),
    el('div', { class: 'card' }, el('h2', {}, 'הקרוב ביומן'), upcoming(5)),
    el('div', { class: 'card' }, el('h2', {}, 'משימות פתוחות'), openList(S.tasks, 'tasks', 5)),
  );
}
async function callDinner() {
  if (!confirm('לשלוח "האוכל מוכן" לכולם?')) return;
  const r = await api('POST', '/api/dinner', { member_id: me });
  toast(`נשלח! (${r.pushed} התראות, ${r.live} מכשירים פתוחים)`);
}
function notifCard() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext;
  if (supported && Notification.permission === 'granted') return el('p', { class: 'muted' }, '🔔 התראות פעילות במכשיר הזה');
  const msg = supported ? 'כדי לקבל "האוכל מוכן" גם כשהאפליקציה סגורה, צריך לאשר התראות.'
    : 'במצב HTTP לא ניתן לקבל התראות כשהאפליקציה סגורה (אנדרואיד דורש HTTPS). ההתראה תופיע רק כשהאפליקציה פתוחה. ראו הוראות ב-README.';
  return el('div', { class: 'card' }, el('p', { class: 'muted' }, msg),
    supported ? el('button', { class: 'btn', onclick: () => registerPush(true) }, 'אשר התראות') : null);
}
function upcoming(n) {
  const today = new Date().toISOString().slice(0, 10);
  const ev = S.events.filter(e => e.date >= today).slice(0, n);
  return ev.length ? ev.map(eventRow) : el('p', { class: 'muted' }, 'אין אירועים קרובים');
}
function eventRow(e) {
  const m = memberById(e.member_id);
  return el('div', { class: 'item' },
    el('span', { class: 'dot', style: 'background:' + (m ? m.color : '#999') }),
    el('span', { class: 't' }, fmtDate(e.date) + (e.time ? ' ' + e.time : '') + ' · ' + e.title + (e.notes ? ' (' + e.notes + ')' : '')));
}
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function fmtDate(d) { const x = new Date(d + 'T12:00:00'); return `יום ${DAYS[x.getDay()]} ${x.getDate()}/${x.getMonth() + 1}`; }

// ---- יומן ----
function renderCal() {
  const t = el('input', { placeholder: 'מה קורה?', maxLength: 100, required: true });
  const d = el('input', { type: 'date', required: true, value: new Date().toISOString().slice(0, 10) });
  const tm = el('input', { type: 'time' });
  view.append(el('form', { class: 'card row', onsubmit: async e => {
    e.preventDefault();
    await api('POST', '/api/events', { title: t.value, date: d.value, time: tm.value, member_id: me }); t.value = '';
  } }, t, d, tm, el('button', { class: 'btn' }, 'הוסף אירוע')));
  const today = new Date().toISOString().slice(0, 10);
  const groups = {};
  S.events.filter(e => e.date >= today).forEach(e => (groups[e.date] ||= []).push(e));
  const keys = Object.keys(groups);
  if (!keys.length) view.append(el('p', { class: 'muted' }, 'אין אירועים קרובים'));
  for (const k of keys) {
    view.append(el('div', { class: 'date' }, fmtDate(k)),
      el('div', { class: 'card' }, groups[k].map(e => el('div', { class: 'item' },
        el('span', { class: 'dot', style: 'background:' + ((memberById(e.member_id) || {}).color || '#999') }),
        el('span', { class: 't' }, (e.time ? e.time + ' · ' : '') + e.title),
        el('button', { class: 'x', title: 'מחק', onclick: () => confirm('למחוק?') && api('DELETE', '/api/events/' + e.id) }, '✕')))));
  }
}

// ---- רשימות (משימות/קניות) ----
function openList(items, kind, limit) {
  const list = items.filter(i => !i.done).slice(0, limit);
  return list.length ? list.map(i => itemRow(i, kind)) : el('p', { class: 'muted' }, 'אין כלום פתוח 🎉');
}
function itemRow(i, kind) {
  const who = kind === 'tasks' && memberById(i.assignee_id);
  return el('div', { class: 'item' + (i.done ? ' done' : '') },
    el('input', { type: 'checkbox', checked: !!i.done, onchange: e => api('PATCH', `/api/${kind}/${i.id}`, { done: e.target.checked }) }),
    el('span', { class: 't' }, i.title, who ? el('span', { class: 'muted' }, ' · ' + who.name) : null),
    el('button', { class: 'x', title: 'מחק', onclick: () => api('DELETE', `/api/${kind}/${i.id}`) }, '✕'));
}
function listForm(kind, placeholder, withAssignee) {
  const inp = el('input', { placeholder, maxLength: 120, required: true });
  const sel = withAssignee ? el('select', {}, el('option', { value: '' }, 'לכולם'), S.members.map(m => el('option', { value: m.id }, m.name))) : null;
  return el('form', { class: 'row', onsubmit: async e => {
    e.preventDefault();
    await api('POST', '/api/' + kind, { title: inp.value, member_id: me, assignee_id: sel ? sel.value : null }); inp.value = '';
  } }, inp, sel, el('button', { class: 'btn' }, 'הוסף'));
}
function renderTasks() {
  view.append(el('div', { class: 'card' }, listForm('tasks', 'משימה חדשה', true), S.tasks.length ? S.tasks.map(i => itemRow(i, 'tasks')) : el('p', { class: 'muted' }, 'אין משימות')));
}
function renderShop() {
  const hasDone = S.shopping.some(i => i.done);
  view.append(el('div', { class: 'card' }, listForm('shopping', 'מה צריך לקנות?', false),
    S.shopping.length ? S.shopping.map(i => itemRow(i, 'shopping')) : el('p', { class: 'muted' }, 'הרשימה ריקה'),
    hasDone ? el('button', { class: 'btn ghost', onclick: () => api('POST', '/api/shopping/clear-done') }, 'נקה פריטים שנקנו') : null));
}

// ---- Home Assistant ----
async function renderHA() {
  const box = el('div', { class: 'card' }, el('h2', {}, 'בית חכם'), el('p', { class: 'muted' }, 'טוען...'));
  view.append(box);
  const r = await (await fetch('/api/ha')).json();
  box.replaceChildren(el('h2', {}, 'בית חכם'));
  if (!r.entities || !r.entities.length) return box.append(el('p', { class: 'muted' }, 'לא הוגדרו ישויות (HA_ENTITIES).'));
  const label = { on: 'דלוק', off: 'כבוי', unavailable: 'לא זמין' };
  r.entities.forEach(e => box.append(el('div', { class: 'item' },
    el('span', { class: 't' }, e.name, el('span', { class: 'muted' }, ' · ' + (label[e.state] || e.state))),
    e.actionable ? el('button', { class: 'btn', onclick: async () => { await api('POST', '/api/ha/trigger', { entity_id: e.id }); setTimeout(() => tab === 'ha' && render(), 600); } }, e.domain === 'scene' || e.domain === 'script' ? 'הפעל' : 'החלף') : null)));
}

// ---- הגדרות (מנהל) ----
const THEME_NAMES = { light: 'בהיר', dark: 'כהה', sunset: 'שקיעה', ocean: 'אוקיינוס', forest: 'יער' };
const BACKGROUNDS = [['', 'ללא'], ['#ffd6a5,#ffadad', 'שקיעה'], ['#a0c4ff,#bdb2ff', 'סגלגל'], ['#caffbf,#9bf6ff', 'מנטה'], ['#2c3e50,#4ca1af', 'ים עמוק'], ['#fdfcfb,#e2d1c3', 'חול']];
function renderSettings() {
  if (!S.adminExists) {
    const pin = el('input', { type: 'password', placeholder: 'בחרו קוד מנהל (4 תווים ומעלה)', minLength: 4, required: true });
    return view.append(el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/setup', { pin: pin.value }); localStorage.adminToken = r.token; await load(); } },
      el('h2', {}, 'יצירת מנהל'), el('p', { class: 'muted' }, 'מי שמגדיר את הקוד הראשון הופך למנהל: הוא היחיד שיכול לשנות עיצוב, להסיר בני משפחה ולהחליף קוד.'), el('div', { class: 'row' }, pin, el('button', { class: 'btn' }, 'צור מנהל'))));
  }
  if (!S.isAdmin) {
    const pin = el('input', { type: 'password', placeholder: 'קוד מנהל', required: true });
    return view.append(el('form', { class: 'card', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/login', { pin: pin.value }); localStorage.adminToken = r.token; await load(); } },
      el('h2', {}, 'אזור מנהל'), el('p', { class: 'muted' }, 'ההגדרות זמינות רק למנהל.'), el('div', { class: 'row' }, pin, el('button', { class: 'btn' }, 'כניסה'))));
  }
  const set = (k, v) => api('POST', '/api/admin/settings', { [k]: v });
  const nm = el('input', { value: S.settings.familyName, maxLength: 40 });
  const ac = el('input', { type: 'color', value: S.settings.accent, onchange: e => set('accent', e.target.value) });
  const np = el('input', { type: 'password', placeholder: 'קוד מנהל חדש', minLength: 4 });
  view.append(
    el('div', { class: 'card' }, el('h2', {}, 'שם המשפחה'), el('form', { class: 'row', onsubmit: e => { e.preventDefault(); set('familyName', nm.value); } }, nm, el('button', { class: 'btn' }, 'שמור'))),
    el('div', { class: 'card' }, el('h2', {}, 'ערכת נושא'), el('div', { class: 'row' }, Object.entries(THEME_NAMES).map(([k, v]) => el('button', { class: 'btn' + (S.settings.theme === k ? '' : ' ghost'), onclick: () => set('theme', k) }, v)))),
    el('div', { class: 'card' }, el('h2', {}, 'רקע'), el('div', { class: 'swatches' }, BACKGROUNDS.map(([v, n]) => el('button', { class: 'sw' + ((S.settings.background || '') === v ? ' on' : ''), title: n, style: 'background:' + (v ? `linear-gradient(160deg,${v.split(',')[0]},${v.split(',')[1] || v.split(',')[0]})` : 'var(--card)'), onclick: () => set('background', v) })))),
    el('div', { class: 'card' }, el('h2', {}, 'צבע ראשי'), ac),
    el('div', { class: 'card' }, el('h2', {}, 'בני משפחה'), S.members.map(m => el('div', { class: 'item' }, el('span', { class: 'dot', style: 'background:' + m.color }), el('span', { class: 't' }, m.name),
      el('button', { class: 'x', title: 'הסר', onclick: () => confirm('להסיר את ' + m.name + '?') && api('DELETE', '/api/members/' + m.id) }, '✕'))), addMemberFormPlain()),
    el('div', { class: 'card' }, el('h2', {}, 'החלפת קוד מנהל'), el('form', { class: 'row', onsubmit: async e => { e.preventDefault(); const r = await api('POST', '/api/admin/pin', { pin: np.value }); localStorage.adminToken = r.token; np.value = ''; toast('הקוד הוחלף'); } }, np, el('button', { class: 'btn' }, 'החלף'))),
    el('button', { class: 'btn ghost', onclick: async () => { await api('POST', '/api/admin/logout'); localStorage.removeItem('adminToken'); await load(); } }, 'יציאה ממצב מנהל'));
}
function addMemberFormPlain() {
  const inp = el('input', { placeholder: 'הוספת בן משפחה', maxLength: 30 });
  return el('form', { class: 'row', onsubmit: async e => { e.preventDefault(); await api('POST', '/api/members', { name: inp.value }); } }, inp, el('button', { class: 'btn' }, 'הוסף'));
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
  o.replaceChildren(el('div', {}, '🍽️'), el('div', {}, p.body), el('button', { onclick: () => { o.hidden = true; } }, 'בדרך!'));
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

document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; localStorage.tab = tab; render(); });
$('#who').onclick = () => { me = null; delete localStorage.me; render(); };
load().then(() => { connect(); if (me) registerPush(false); });

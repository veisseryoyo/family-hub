'use strict';
// Family Hub: one small server. Node 22 + built-in SQLite + web-push. One household per install.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const webpush = require('web-push');

const PORT = Number(process.env.PORT || 8080);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const HOST_NAMES = (process.env.HOST_NAMES || '').split(',').map(s => s.trim()).filter(Boolean);
const PUBLIC_DIR = path.join(__dirname, 'public');
try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.accessSync(DATA_DIR, fs.constants.W_OK); }
catch (e) { console.error(`FATAL: data folder ${DATA_DIR} is not writable (${e.code}). Check the folder owner (the app runs as uid ${process.getuid && process.getuid()}).`); process.exit(1); }

// ---------- Limits ----------
const LIMITS = { members: 20, events: 5000, tasks: 2000, shopping: 1000, subs: 100, sse: 100 };
const TRUST_PROXY = process.env.TRUST_PROXY === 'true'; // only behind a reverse proxy you control

// ---------- DB ----------
const db = new DatabaseSync(path.join(DATA_DIR, 'family.db'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, color TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL, time TEXT, notes TEXT, member_id INTEGER);
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, assignee_id INTEGER, member_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS shopping (id INTEGER PRIMARY KEY, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, member_id INTEGER);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, member_id INTEGER, data TEXT NOT NULL);
`);
try { db.exec("ALTER TABLE subs ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'"); } catch {} // column exists already
const COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c', '#e67e22', '#34495e'];

// ---------- VAPID (generated once, stored in data/, never in git) ----------
const vapidFile = path.join(DATA_DIR, 'vapid.json');
if (!fs.existsSync(vapidFile)) fs.writeFileSync(vapidFile, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600 });
const vapid = JSON.parse(fs.readFileSync(vapidFile, 'utf8'));
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:family@example.com', vapid.publicKey, vapid.privateKey);

// ---------- Optional built-in HTTPS with a local certificate authority (plain Docker installs) ----------
function ensureCerts() {
  const dir = path.join(DATA_DIR, 'certs');
  fs.mkdirSync(dir, { recursive: true });
  const f = n => path.join(dir, n);
  const sig = f('hosts.txt');
  const want = HOST_NAMES.join(',');
  const ssl = (...a) => execFileSync('openssl', a, { stdio: 'pipe' });
  if (!fs.existsSync(f('ca.crt'))) {
    ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.crt'),
      '-days', '3650', '-subj', '/CN=Family Hub Local CA', '-addext', 'basicConstraints=critical,CA:TRUE',
      '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
    fs.chmodSync(f('ca.key'), 0o600);
  }
  if (!fs.existsSync(f('server.crt')) || !fs.existsSync(sig) || fs.readFileSync(sig, 'utf8') !== want) {
    const san = HOST_NAMES.map(h => (/^[\d.]+$/.test(h) || h.includes(':') ? 'IP:' : 'DNS:') + h).join(',');
    fs.writeFileSync(f('san.cnf'), `[v3]\nsubjectAltName=${san}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`);
    ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', f('server.key'), '-out', f('server.csr'), '-subj', '/CN=family-hub');
    ssl('x509', '-req', '-in', f('server.csr'), '-CA', f('ca.crt'), '-CAkey', f('ca.key'), '-CAcreateserial',
      '-out', f('server.crt'), '-days', '800', '-extfile', f('san.cnf'), '-extensions', 'v3');
    fs.writeFileSync(sig, want);
  }
  return { key: fs.readFileSync(f('server.key')), cert: fs.readFileSync(f('server.crt')), ca: f('ca.crt') };
}

// ---------- SSE ----------
const clients = new Set();
function broadcast(type, payload) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(payload || {})}\n\n`;
  for (const res of clients) res.write(msg);
}

// ---------- Settings and admin ----------
const THEMES = ['light', 'dark', 'sunset', 'ocean', 'forest'];
const DEFAULTS = { familyName: '', theme: 'light', background: '', accent: '#4f6bff' };
const getSettings = () => {
  const out = { ...DEFAULTS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
};
const setSetting = (k, v) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
const hashPin = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');
function setAdminPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  setSetting('_adminSalt', salt); setSetting('_adminHash', hashPin(pin, salt));
  db.prepare('DELETE FROM sessions').run(); // signs out every device
}
if (process.env.ADMIN_PIN && !getSettings()._adminHash) setAdminPin(process.env.ADMIN_PIN);
const adminExists = () => !!getSettings()._adminHash;
const SESSION_MS = 30 * 24 * 3600 * 1000;
function isAdmin(req) {
  const t = req.headers['x-admin-token'];
  if (!t) return false;
  const row = db.prepare('SELECT created_at FROM sessions WHERE token = ?').get(String(t));
  return !!row && Date.now() - row.created_at < SESSION_MS;
}
const needAdmin = req => { if (!isAdmin(req)) throw fail(403, 'errAdmin'); };
const publicSettings = () => { const x = getSettings(); delete x._adminSalt; delete x._adminHash; return x; };
const loginFails = new Map();

// ---------- Home Assistant (optional) ----------
const HA_URL = (process.env.HA_URL || '').replace(/\/+$/, '');
let HA_TOKEN = process.env.HA_TOKEN || '';
if (!HA_TOKEN && process.env.HA_TOKEN_FILE) { try { HA_TOKEN = fs.readFileSync(process.env.HA_TOKEN_FILE, 'utf8').trim(); } catch {} }
const HA_ENTITIES = (process.env.HA_ENTITIES || '').split(',').map(x => x.trim()).filter(x => /^[a-z_]+\.[a-z0-9_]+$/.test(x));
const HA_ON = !!(HA_URL && HA_TOKEN);
const HA_ACTIONS = { light: 'toggle', switch: 'toggle', input_boolean: 'toggle', fan: 'toggle', cover: 'toggle', scene: 'turn_on', script: 'turn_on', button: 'press', lock: null };
async function haFetch(p, opts = {}) {
  const r = await fetch(HA_URL + p, { ...opts, headers: { Authorization: 'Bearer ' + HA_TOKEN, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error('HA ' + r.status);
  return r.json();
}
async function haEntities() {
  return Promise.all(HA_ENTITIES.map(async id => {
    try {
      const st = await haFetch('/api/states/' + id);
      return { id, name: (st.attributes && st.attributes.friendly_name) || id, state: st.state, domain: id.split('.')[0], actionable: !!HA_ACTIONS[id.split('.')[0]] };
    } catch { return { id, name: id, state: 'unavailable', domain: id.split('.')[0], actionable: false }; }
  }));
}

// ---------- API ----------
const q = {
  members: () => db.prepare('SELECT id, name, color FROM members ORDER BY id').all(),
  events: () => db.prepare('SELECT * FROM events ORDER BY date, COALESCE(time, \'\'), id').all(),
  tasks: () => db.prepare('SELECT * FROM tasks ORDER BY done, id DESC').all(),
};
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
function fail(code, key) { return Object.assign(new Error(key), { code, key }); }
const count = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
const full = (t, k) => { if (count(t) >= LIMITS[k]) throw fail(409, 'errLimit'); };
let lastDinner = 0;
// Push services we are willing to contact. Stops a client from making the server call arbitrary URLs.
const PUSH_HOSTS = ['googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
function pushHostOk(ep) {
  try { const u = new URL(ep); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h)); }
  catch { return false; }
}
// Server-side texts (only what goes into push notifications).
const LANG_TEXT = {
  en: { title: 'Come eat! 🍽️', body: 'Dinner is ready', dir: 'ltr' },
  he: { title: 'בואו לאכול! 🍽️', body: 'האוכל מוכן', dir: 'rtl' },
};
const pushPayload = (lang, p) => { const L = LANG_TEXT[lang] || LANG_TEXT.en; return { title: L.title, body: (p.name ? p.name + ': ' : '') + L.body, lang: LANG_TEXT[lang] ? lang : 'en', dir: L.dir }; };

async function api(req, body, url) {
  const m = req.method, p = url.pathname;
  let r;
  if (m === 'GET' && p === '/api/state') return { members: q.members(), events: q.events(), tasks: q.tasks(),
    shopping: db.prepare('SELECT * FROM shopping ORDER BY done, id DESC').all(),
    settings: publicSettings(), ha: HA_ON, adminExists: adminExists(), isAdmin: isAdmin(req) };
  if (m === 'GET' && p === '/api/ha') {
    if (!HA_ON) return { enabled: false };
    return { enabled: true, entities: await haEntities() };
  }
  if (m === 'POST' && p === '/api/ha/trigger') {
    if (!HA_ON) throw fail(404, 'errHaOff');
    const id = String(body.entity_id || ''), dom = id.split('.')[0], svc = HA_ACTIONS[dom];
    if (!HA_ENTITIES.includes(id) || !svc) throw fail(400, 'errHaEntity'); // only what is listed in HA_ENTITIES
    const service = svc === 'toggle' ? ['homeassistant', 'toggle'] : [dom, svc];
    try { await haFetch(`/api/services/${service[0]}/${service[1]}`, { method: 'POST', body: JSON.stringify({ entity_id: id }) }); }
    catch (e) { throw fail(502, 'errHaDown'); }
    broadcast('ha'); return { ok: true };
  }
  if (m === 'GET' && p === '/api/vapid') return { publicKey: vapid.publicKey };
  if (m === 'GET' && p === '/api/health') return { ok: true };
  if (m === 'POST' && p === '/api/members') {
    full('members', 'members');
    const name = clean(body.name, 30);
    if (!name) throw fail(400, 'errName');
    const color = COLORS[q.members().length % COLORS.length];
    try { r = db.prepare('INSERT INTO members (name, color) VALUES (?, ?)').run(name, color); }
    catch { throw fail(409, 'errNameTaken'); }
    broadcast('change'); return { id: Number(r.lastInsertRowid) };
  }
  if (m === 'DELETE' && (r = p.match(/^\/api\/members\/(\d+)$/))) {
    needAdmin(req);
    db.prepare('DELETE FROM members WHERE id = ?').run(r[1]);
    db.prepare('DELETE FROM subs WHERE member_id = ?').run(r[1]);
    broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && p === '/api/events') {
    full('events', 'events');
    const title = clean(body.title, 100), date = clean(body.date, 10), time = clean(body.time, 5);
    if (!title || !isDate(date) || (time && !isTime(time))) throw fail(400, 'errEvent');
    r = db.prepare('INSERT INTO events (title, date, time, notes, member_id) VALUES (?, ?, ?, ?, ?)')
      .run(title, date, time || null, clean(body.notes, 300) || null, Number(body.member_id) || null);
    broadcast('change'); return { id: Number(r.lastInsertRowid) };
  }
  if (m === 'DELETE' && (r = p.match(/^\/api\/events\/(\d+)$/))) {
    db.prepare('DELETE FROM events WHERE id = ?').run(r[1]); broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && p === '/api/tasks') {
    full('tasks', 'tasks');
    const title = clean(body.title, 120);
    if (!title) throw fail(400, 'errTask');
    r = db.prepare('INSERT INTO tasks (title, assignee_id, member_id) VALUES (?, ?, ?)')
      .run(title, Number(body.assignee_id) || null, Number(body.member_id) || null);
    broadcast('change'); return { id: Number(r.lastInsertRowid) };
  }
  if (m === 'PATCH' && (r = p.match(/^\/api\/tasks\/(\d+)$/))) {
    db.prepare('UPDATE tasks SET done = ? WHERE id = ?').run(body.done ? 1 : 0, r[1]);
    broadcast('change'); return { ok: true };
  }
  if (m === 'DELETE' && (r = p.match(/^\/api\/tasks\/(\d+)$/))) {
    db.prepare('DELETE FROM tasks WHERE id = ?').run(r[1]); broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && p === '/api/shopping') {
    full('shopping', 'shopping');
    const title = clean(body.title, 80);
    if (!title) throw fail(400, 'errItem');
    r = db.prepare('INSERT INTO shopping (title, member_id) VALUES (?, ?)').run(title, Number(body.member_id) || null);
    broadcast('change'); return { id: Number(r.lastInsertRowid) };
  }
  if (m === 'PATCH' && (r = p.match(/^\/api\/shopping\/(\d+)$/))) {
    db.prepare('UPDATE shopping SET done = ? WHERE id = ?').run(body.done ? 1 : 0, r[1]); broadcast('change'); return { ok: true };
  }
  if (m === 'DELETE' && (r = p.match(/^\/api\/shopping\/(\d+)$/))) {
    db.prepare('DELETE FROM shopping WHERE id = ?').run(r[1]); broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && p === '/api/shopping/clear-done') {
    db.prepare('DELETE FROM shopping WHERE done = 1').run(); broadcast('change'); return { ok: true };
  }
  // --- admin ---
  if (m === 'POST' && p === '/api/admin/setup') {
    if (adminExists()) throw fail(409, 'errAdminExists');
    const pin = clean(body.pin, 64);
    if (pin.length < 6) throw fail(400, 'errPinShort');
    setAdminPin(pin);
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions VALUES (?, ?)').run(token, Date.now());
    broadcast('change'); return { token };
  }
  if (m === 'POST' && p === '/api/admin/login') {
    const ip = clientIp(req), f = loginFails.get(ip) || { n: 0, until: 0 };
    if (Date.now() < f.until) throw fail(429, 'errTries');
    const st = getSettings();
    const ok = st._adminHash && crypto.timingSafeEqual(Buffer.from(hashPin(String(body.pin || ''), st._adminSalt)), Buffer.from(st._adminHash));
    if (!ok) { f.n++; if (f.n >= 5) { f.n = 0; f.until = Date.now() + 60000; } loginFails.set(ip, f); throw fail(401, 'errPinWrong'); }
    loginFails.delete(ip);
    db.prepare('DELETE FROM sessions WHERE created_at < ?').run(Date.now() - SESSION_MS);
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions VALUES (?, ?)').run(token, Date.now());
    return { token };
  }
  if (m === 'POST' && p === '/api/admin/logout') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(String(req.headers['x-admin-token'] || '')); return { ok: true };
  }
  if (m === 'POST' && p === '/api/admin/pin') {
    needAdmin(req);
    const pin = clean(body.pin, 64);
    if (pin.length < 6) throw fail(400, 'errPinShort');
    setAdminPin(pin);
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions VALUES (?, ?)').run(token, Date.now());
    return { token };
  }
  if (m === 'POST' && p === '/api/admin/settings') {
    needAdmin(req);
    if ('theme' in body) { if (!THEMES.includes(body.theme)) throw fail(400, 'errTheme'); setSetting('theme', body.theme); }
    if ('familyName' in body) setSetting('familyName', clean(body.familyName, 40) || DEFAULTS.familyName);
    if ('accent' in body) { if (!/^#[0-9a-fA-F]{6}$/.test(body.accent)) throw fail(400, 'errColor'); setSetting('accent', body.accent); }
    if ('background' in body) {
      const b = clean(body.background, 500);
      // only one color (#rrggbb) or two for a gradient "#aaa,#bbb"; no external URLs
      if (b && !/^#[0-9a-fA-F]{6}(,#[0-9a-fA-F]{6})?$/.test(b)) throw fail(400, 'errBg');
      setSetting('background', b);
    }
    broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && p === '/api/subscribe') {
    const sub = body.subscription;
    if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 600 || !sub.keys
      || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string' || !pushHostOk(sub.endpoint)) throw fail(400, 'errSub');
    if (!db.prepare('SELECT 1 FROM subs WHERE endpoint = ?').get(sub.endpoint)) full('subs', 'subs');
    const lang = LANG_TEXT[body.lang] ? body.lang : 'en';
    db.prepare('INSERT OR REPLACE INTO subs (endpoint, member_id, data, lang) VALUES (?, ?, ?, ?)')
      .run(sub.endpoint, Number(body.member_id) || null, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }), lang);
    return { ok: true };
  }
  if (m === 'POST' && p === '/api/dinner') {
    const now = Date.now();
    if (now - lastDinner < 5000) throw fail(429, 'errSent');
    lastDinner = now;
    const who = db.prepare('SELECT name FROM members WHERE id = ?').get(Number(body.member_id));
    const payload = { from: Number(body.member_id) || null, name: who ? who.name : '', at: now };
    broadcast('dinner', payload);
    const subs = db.prepare('SELECT endpoint, member_id, data, lang FROM subs').all();
    let sent = 0;
    await Promise.all(subs.map(async s => {
      if (s.member_id && s.member_id === Number(body.member_id)) return; // not to the sender
      try {
        await webpush.sendNotification(JSON.parse(s.data), JSON.stringify(pushPayload(s.lang, payload)), { TTL: 600, urgency: 'high' });
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM subs WHERE endpoint = ?').run(s.endpoint);
        else console.error('push failed', e.statusCode || e.message);
      }
    }));
    return { ok: true, pushed: sent, live: clients.size };
  }
  throw fail(404, 'errNotFound');
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let caPath = null;

// umbrelOS shows apps inside its own window (an iframe on another origin), so framing must be allowed there.
// Set ALLOW_FRAMING=true for that. Default: no framing at all.
const ALLOW_FRAMING = process.env.ALLOW_FRAMING === 'true';
const SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors " + (ALLOW_FRAMING ? 'http: https:' : "'none'"),
  'X-Content-Type-Options': 'nosniff',
  ...(ALLOW_FRAMING ? {} : { 'X-Frame-Options': 'DENY' }),
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
// Simple per-client rate limit: a fixed window counter. Reads are cheap; writes are limited harder.
const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
function clientIp(req) {
  if (TRUST_PROXY) { const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (x) return x; }
  return req.socket.remoteAddress;
}
function limited(req, kind, max) {
  const k = kind + ':' + clientIp(req), n = (hits.get(k) || 0) + 1;
  hits.set(k, n);
  return n > max;
}

function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const head = (code, h) => res.writeHead(code, { ...SEC_HEADERS, ...h });
  const send = (code, obj) => { head(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && url.pathname === '/api/stream') {
    if (clients.size >= LIMITS.sse) return send(429, { key: 'errTooMany' });
    head(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    clients.add(res);
    const ka = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clients.delete(res); clearInterval(ka); });
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    const write = req.method !== 'GET';
    if (limited(req, write ? 'w' : 'r', write ? 120 : 600)) return send(429, { key: 'errTooMany' });
    if (write && !String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, { key: 'errGeneric' }); // forces a CORS preflight: blocks cross-site form posts (CSRF)
    let raw = '', big = false;
    req.on('data', c => { raw += c; if (raw.length > 20000 && !big) { big = true; send(413, { key: 'errTooBig' }); req.destroy(); } });
    req.on('end', async () => {
      if (big) return;
      try {
        const body = raw ? JSON.parse(raw) : {};
        if (body === null || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'errGeneric');
        send(200, await api(req, body, url));
      } catch (e) {
        const known = Number.isInteger(e.code) && e.key;
        if (!known && !(e instanceof SyntaxError)) console.error(e);
        send(known ? e.code : e instanceof SyntaxError ? 400 : 500, { key: known ? e.key : 'errGeneric' });
      }
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/ca.crt' && caPath) {
    head(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="family-hub-ca.crt"' });
    return fs.createReadStream(caPath).pipe(res);
  }
  if (req.method !== 'GET') return send(405, { key: 'errNotFound' });
  let rel = url.pathname === '/' ? '/index.html' : url.pathname;
  let file;
  try { file = path.join(PUBLIC_DIR, path.normalize(decodeURIComponent(rel)).replace(/^(\.\.[/\\])+/, '')); } catch { head(400, {}); return res.end('400'); }
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { head(404, {}); return res.end('404'); }
  head(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

http.createServer(handler).listen(PORT, '0.0.0.0', () => console.log(`Family Hub listening on http://0.0.0.0:${PORT} (data: ${DATA_DIR}, framing ${ALLOW_FRAMING ? 'allowed' : 'blocked'})`));
if (HOST_NAMES.length) {
  try {
    const c = ensureCerts();
    caPath = c.ca;
    https.createServer({ key: c.key, cert: c.cert }, handler).listen(HTTPS_PORT, () => console.log(`HTTPS https://0.0.0.0:${HTTPS_PORT}  (CA: /ca.crt)`));
  } catch (e) { console.error('HTTPS disabled:', e.message); }
} else console.log('HOST_NAMES not set: built-in HTTPS disabled (use a reverse proxy or umbrelOS for HTTPS; push needs HTTPS)');

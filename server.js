'use strict';
// Family Hub: one small server. Node 22 + built-in SQLite + web-push. One household per install.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const webpush = require('web-push');
const { parseICS } = require('./lib/ics');
const { fetchText, normalizeUrl } = require('./lib/safefetch');

const PORT = Number(process.env.PORT || 8080);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const HOST_NAMES = (process.env.HOST_NAMES || '').split(',').map(s => s.trim()).filter(Boolean);
const PUBLIC_DIR = path.join(__dirname, 'public');
try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.accessSync(DATA_DIR, fs.constants.W_OK); }
catch (e) { console.error(`FATAL: data folder ${DATA_DIR} is not writable (${e.code}). Check the folder owner (the app runs as uid ${process.getuid && process.getuid()}).`); process.exit(1); }

// ---------- Limits ----------
const LIMITS = { members: 20, events: 5000, tasks: 2000, shopping: 1000, subs: 100, sse: 100, feeds: 5 };
const WALLPAPER_MAX = 6 * 1024 * 1024;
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
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created_at INTEGER NOT NULL, member_id INTEGER);
CREATE TABLE IF NOT EXISTS feeds (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, last_sync INTEGER, last_status TEXT, last_count INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ext_events (feed_id INTEGER NOT NULL, uid TEXT, title TEXT NOT NULL, date TEXT NOT NULL, time TEXT);
CREATE INDEX IF NOT EXISTS ext_date ON ext_events (date);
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

// ---------- Migration (older versions had one shared admin code and no roles) ----------
const colsOf = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
if (!colsOf('members').includes('role')) db.exec("ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'member'; ALTER TABLE members ADD COLUMN pin_salt TEXT; ALTER TABLE members ADD COLUMN pin_hash TEXT;");
if (!colsOf('sessions').includes('member_id')) db.exec('DELETE FROM sessions; ALTER TABLE sessions ADD COLUMN member_id INTEGER;');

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
const ADMIN_ROLES = ['owner', 'admin'];
const ownerRow = () => db.prepare("SELECT id FROM members WHERE role = 'owner'").get();
const adminExists = () => !!ownerRow();
function setMemberPin(id, pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE members SET pin_salt = ?, pin_hash = ? WHERE id = ?').run(salt, hashPin(pin, salt), id);
  db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id); // signs that person out everywhere
}
const pinMatches = (salt, hash, pin) => !!(salt && hash) && crypto.timingSafeEqual(Buffer.from(hashPin(String(pin || ''), salt)), Buffer.from(hash));
const SESSION_MS = 30 * 24 * 3600 * 1000;
function newSession(memberId) {
  db.prepare('DELETE FROM sessions WHERE created_at < ?').run(Date.now() - SESSION_MS);
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, created_at, member_id) VALUES (?, ?, ?)').run(token, Date.now(), memberId);
  return token;
}
// The signed-in admin (owner or promoted admin), decided server-side from the session token, never from anything the client claims.
function adminMember(req) {
  const t = req.headers['x-admin-token'];
  if (!t) return null;
  const row = db.prepare('SELECT m.id, m.role, s.created_at FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token = ?').get(String(t));
  return row && ADMIN_ROLES.includes(row.role) && Date.now() - row.created_at < SESSION_MS ? row : null;
}
const isAdmin = req => !!adminMember(req);
const isOwner = req => { const m = adminMember(req); return !!m && m.role === 'owner'; };
const needAdmin = req => { const m = adminMember(req); if (!m) throw fail(403, 'errAdmin'); return m; };
const needOwner = req => { const m = adminMember(req); if (!m) throw fail(403, 'errAdmin'); if (m.role !== 'owner') throw fail(403, 'errOwnerOnly'); return m; };
const publicSettings = () => { const x = getSettings(); for (const k of Object.keys(x)) if (k.startsWith('_')) delete x[k]; return x; };
function pinGate(req) { // 5 wrong tries per client, then a 1 minute pause
  const ip = clientIp(req), f = loginFails.get(ip) || { n: 0, until: 0 };
  if (Date.now() < f.until) throw fail(429, 'errTries');
  return { ok: () => loginFails.delete(ip), bad: () => { f.n++; if (f.n >= 5) { f.n = 0; f.until = Date.now() + 60000; } loginFails.set(ip, f); throw fail(401, 'errPinWrong'); } };
}
const loginFails = new Map();
if (process.env.ADMIN_PIN && !adminExists() && !getSettings()._adminHash) {
  const nm = (process.env.ADMIN_NAME || 'Admin').slice(0, 30);
  db.prepare("INSERT OR IGNORE INTO members (name, color, role) VALUES (?, ?, 'owner')").run(nm, '#4f6bff');
  const row = db.prepare('SELECT id FROM members WHERE name = ?').get(nm);
  db.prepare("UPDATE members SET role = 'owner' WHERE id = ?").run(row.id); setMemberPin(row.id, process.env.ADMIN_PIN);
}

// ---------- Home Assistant (optional) ----------
const parseEntities = v => String(v || '').split(',').map(x => x.trim()).filter(x => /^[a-z_]+\.[a-z0-9_]+$/.test(x)).slice(0, 30);
function haCfg() { // settings saved in the app win; environment variables are the fallback
  const st = getSettings();
  if (st._haUrl) return { url: st._haUrl, token: st._haToken || '', entities: parseEntities(st._haEntities), saved: true };
  let token = process.env.HA_TOKEN || '';
  if (!token && process.env.HA_TOKEN_FILE) { try { token = fs.readFileSync(process.env.HA_TOKEN_FILE, 'utf8').trim(); } catch {} }
  return { url: (process.env.HA_URL || '').replace(/\/+$/, ''), token, entities: parseEntities(process.env.HA_ENTITIES), saved: false };
}
const haOn = () => { const c = haCfg(); return !!(c.url && c.token); };
const normHaUrl = u => { const x = new URL(String(u || '').trim()); if (!/^https?:$/.test(x.protocol) || x.username || x.password) throw new Error('bad'); return (x.origin + x.pathname).replace(/\/+$/, ''); };
const HA_ACTIONS = { light: 'toggle', switch: 'toggle', input_boolean: 'toggle', fan: 'toggle', cover: 'toggle', scene: 'turn_on', script: 'turn_on', button: 'press', lock: null };
async function haFetch(p, opts = {}, cfg = haCfg()) {
  const r = await fetch(cfg.url + p, { ...opts, redirect: 'manual', headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) { const e = new Error('HA ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
async function haEntities() {
  const cfg = haCfg();
  return Promise.all(cfg.entities.map(async id => {
    try {
      const st = await haFetch('/api/states/' + id, {}, cfg);
      return { id, name: (st.attributes && st.attributes.friendly_name) || id, state: st.state, domain: id.split('.')[0], actionable: !!HA_ACTIONS[id.split('.')[0]] };
    } catch { return { id, name: id, state: 'unavailable', domain: id.split('.')[0], actionable: false }; }
  }));
}
// Find Home Assistant on the same machine/network. umbrelOS runs its Home Assistant app on the host network (port 8123),
// so from this container it is reachable through the address you opened the app with, the Docker host gateway, or host.docker.internal.
function dockerGateway() {
  try { for (const l of fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1)) { const f = l.split(/\s+/); if (f[1] === '00000000' && f[2]) return f[2].match(/../g).reverse().map(h => parseInt(h, 16)).join('.'); } } catch {}
  return null;
}
async function haProbe(base) {
  try {
    const r = await fetch(base + '/manifest.json', { redirect: 'manual', signal: AbortSignal.timeout(1500) });
    if (r.ok) { const j = await r.json().catch(() => null); if (j && /home assistant/i.test(String(j.name || j.short_name || ''))) return { url: base, name: j.name || 'Home Assistant' }; }
    const a = await fetch(base + '/api/', { redirect: 'manual', signal: AbortSignal.timeout(1500) });
    if (a.status === 401) { const j = await a.json().catch(() => null); if (j && /unauthorized/i.test(String(j.message || ''))) return { url: base, name: 'Home Assistant' }; }
  } catch {}
  return null;
}
async function haDetect(req) {
  const port = Number(process.env.HA_DETECT_PORT) || 8123, hosts = [];
  // Only names that resolve instantly: IP addresses, the Docker host aliases and container names. Names like umbrel.local need mDNS, which a container cannot do
  // and which can stall name lookups for everything else, so they are not tried.
  const add = h => { h = String(h || '').split(',')[0].trim().replace(/:\d+$/, ''); if (/^[A-Za-z0-9.-]{1,100}$/.test(h) && !hosts.includes(h)) hosts.push(h); };
  const addIp = h => { h = String(h || '').split(',')[0].trim().replace(/:\d+$/, ''); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) add(h); };
  addIp(req.headers['x-forwarded-host']); addIp(req.headers.host); // the IP address the family used to open this app (often the Umbrel's LAN IP)
  add(dockerGateway()); ['host.docker.internal', 'home-assistant_server_1', 'home-assistant_web_1'].forEach(add);
  const found = (await Promise.all(hosts.map(h => haProbe(`http://${h}:${port}`)))).filter(Boolean);
  return { found, tried: hosts.length };
}
async function haTest(cfg) {
  try { const c = await haFetch('/api/config', {}, cfg); return { ok: true, name: c.location_name || '', version: c.version || '' }; }
  catch (e) { return { ok: false, error: e.status === 401 || e.status === 403 ? 'auth' : e.status ? 'status' : 'unreachable', status: e.status || 0 }; }
}

// ---------- Calendar feeds (read-only iCal import, e.g. Google Calendar secret address) ----------
const tzOk = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
async function syncFeed(f) {
  let status = 'ok', n = 0;
  try {
    const text = await fetchText(f.url);
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('not an iCal feed');
    const now = Date.now(), tz = getSettings().timezone || '';
    const rows = parseICS(text, { from: new Date(now - 2 * 864e5), to: new Date(now + 400 * 864e5), forceTz: tz && tzOk(tz) ? tz : null, defaultTz: 'UTC', max: 3000 });
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM ext_events WHERE feed_id = ?').run(f.id);
      const ins = db.prepare('INSERT INTO ext_events (feed_id, uid, title, date, time) VALUES (?, ?, ?, ?, ?)');
      for (const r of rows) ins.run(f.id, r.uid || null, r.title, r.date, r.time);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    n = rows.length;
  } catch (e) { status = 'error: ' + String(e.message || e).replace(/https?:\/\/\S+/g, '').slice(0, 120); }
  db.prepare('UPDATE feeds SET last_sync = ?, last_status = ?, last_count = ? WHERE id = ?').run(Date.now(), status, n, f.id);
  broadcast('change');
  return { status, count: n };
}
async function syncAllFeeds() { for (const f of db.prepare('SELECT * FROM feeds').all()) await syncFeed(f); }
setTimeout(() => syncAllFeeds().catch(() => {}), 5000).unref();
setInterval(() => syncAllFeeds().catch(() => {}), 20 * 60 * 1000).unref();
const feedView = f => { let host = ''; try { host = new URL(f.url).hostname; } catch {} return { id: f.id, name: f.name, host, last_sync: f.last_sync, status: f.last_status, count: f.last_count }; };

// ---------- Push diagnostics ----------
let reachCache = { at: 0, v: null };
async function pushReach() {
  if (Date.now() - reachCache.at < 60000 && reachCache.v) return reachCache.v;
  const t0 = Date.now(); let v;
  try { const r = await fetch('https://fcm.googleapis.com/', { method: 'HEAD', signal: AbortSignal.timeout(5000) }); v = { ok: true, ms: Date.now() - t0, status: r.status }; }
  catch (e) { v = { ok: false, error: String((e.cause && e.cause.code) || e.name || 'error') }; }
  reachCache = { at: Date.now(), v }; return v;
}
const lastTest = new Map();

// ---------- ntfy (notifications that do not need a trusted certificate) ----------
// The phone runs the ntfy app and subscribes to a private topic; the server publishes to it over plain HTTPS/HTTP.
// The ntfy server can be the public ntfy.sh or one you host. Each member has their own secret topic.
const normNtfyUrl = u => { const x = new URL(String(u || '').trim()); if (!/^https?:$/.test(x.protocol) || x.username || x.password || x.search || x.hash) throw new Error('bad'); return (x.origin + x.pathname).replace(/\/+$/, ''); };
const ntfyServer = () => getSettings()._ntfyServer || '';
function ntfySecret() { let k = getSettings()._ntfySecret; if (!k) { k = crypto.randomBytes(24).toString('hex'); setSetting('_ntfySecret', k); } return k; }
const ntfyTopic = id => 'fh-' + crypto.createHmac('sha256', ntfySecret()).update('member:' + Number(id)).digest('hex').slice(0, 24);
const ntfyJoined = () => { try { return new Map(Object.entries(JSON.parse(getSettings()._ntfyJoined || '{}')).map(([k, v]) => [Number(k), v === 'he' ? 'he' : 'en'])); } catch { return new Map(); } }; // member id -> language
const setNtfyJoined = map => setSetting('_ntfyJoined', JSON.stringify(Object.fromEntries(map)));
async function ntfySend(topic, { title, message, priority = 5, tags = [] }) {
  const server = ntfyServer(); if (!server) throw new Error('off');
  const headers = { 'Content-Type': 'application/json' }; const tok = getSettings()._ntfyToken; if (tok) headers.Authorization = 'Bearer ' + tok;
  const r = await fetch(server, { method: 'POST', headers, body: JSON.stringify({ topic, title, message, priority, tags }), signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
}
const ntfyErr = e => String((e.cause && e.cause.code) || e.status && 'HTTP ' + e.status || e.name || 'error').slice(0, 60);

// ---------- API ----------
const q = {
  members: () => db.prepare('SELECT id, name, color, role FROM members ORDER BY id').all(),
  events: () => {
    const own = db.prepare('SELECT * FROM events').all();
    const ext = db.prepare('SELECT e.rowid AS id, e.title, e.date, e.time, f.name AS source FROM ext_events e JOIN feeds f ON f.id = e.feed_id').all()
      .map(x => ({ ...x, id: null, ext: 1, notes: null, member_id: null }));
    return own.concat(ext).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')) || (a.id || 0) - (b.id || 0));
  },
  tasks: () => db.prepare('SELECT * FROM tasks ORDER BY done, id DESC').all(),
};
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
function fail(code, key) { return Object.assign(new Error(key), { code, key }); }
const count = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
const full = (t, k) => { if (count(t) >= LIMITS[k]) throw fail(409, 'errLimit'); };
// Push services we are willing to contact. Stops a client from making the server call arbitrary URLs.
const PUSH_HOSTS = ['googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
function pushHostOk(ep) {
  try { const u = new URL(ep); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h)); }
  catch { return false; }
}
// Server-side texts (only what goes into notifications).
const LANG_TEXT = { en: { dir: 'ltr', taskTitle: 'New task for you' }, he: { dir: 'rtl', taskTitle: 'משימה חדשה בשבילך' } };
// Tell one family member about something: web push to their phones and ntfy if they use it. Never blocks the request that caused it.
async function notifyMember(memberId, kind, text) {
  const id = Number(memberId); if (!id) return 0;
  let sent = 0;
  const subs = db.prepare('SELECT endpoint, data, lang FROM subs WHERE member_id = ?').all(id);
  await Promise.all(subs.map(async s => {
    const L = LANG_TEXT[s.lang] || LANG_TEXT.en;
    try { await webpush.sendNotification(JSON.parse(s.data), JSON.stringify({ title: L[kind], body: text, lang: LANG_TEXT[s.lang] ? s.lang : 'en', dir: L.dir, tag: kind }), { TTL: 3600, urgency: 'normal' }); sent++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM subs WHERE endpoint = ?').run(s.endpoint); else console.error('push failed', e.statusCode || e.message); }
  }));
  const lang = ntfyServer() && ntfyJoined().get(id);
  if (lang) { try { await ntfySend(ntfyTopic(id), { title: (LANG_TEXT[lang] || LANG_TEXT.en)[kind], message: text, priority: 4, tags: ['memo'] }); sent++; } catch (e) { console.error('ntfy failed', ntfyErr(e)); } }
  return sent;
}

async function api(req, body, url) {
  const m = req.method, p = url.pathname;
  let r;
  if (m === 'GET' && p === '/api/state') return { members: q.members(), events: q.events(), tasks: q.tasks(),
    shopping: db.prepare('SELECT * FROM shopping ORDER BY done, id DESC').all(),
    settings: publicSettings(), ha: haOn(), ntfy: !!ntfyServer(), adminExists: adminExists(), isAdmin: isAdmin(req), isOwner: isOwner(req), adminId: (adminMember(req) || {}).id || null };
  if (m === 'GET' && p === '/api/ha') {
    if (!haOn()) return { enabled: false };
    return { enabled: true, entities: await haEntities() };
  }
  if (m === 'POST' && p === '/api/ha/trigger') {
    if (!haOn()) throw fail(404, 'errHaOff');
    const cfg = haCfg(), id = String(body.entity_id || ''), dom = id.split('.')[0], svc = HA_ACTIONS[dom];
    if (!cfg.entities.includes(id) || !svc) throw fail(400, 'errHaEntity'); // only what is listed in HA_ENTITIES
    const service = svc === 'toggle' ? ['homeassistant', 'toggle'] : [dom, svc];
    try { await haFetch(`/api/services/${service[0]}/${service[1]}`, { method: 'POST', body: JSON.stringify({ entity_id: id }) }); }
    catch (e) { throw fail(502, 'errHaDown'); }
    broadcast('ha'); return { ok: true };
  }
  if (m === 'GET' && p === '/api/vapid') return { publicKey: vapid.publicKey };
  if (m === 'GET' && p === '/api/diag') {
    const ep = clean(url.searchParams.get('endpoint'), 600);
    return { subs: count('subs'), known: !!(ep && db.prepare('SELECT 1 FROM subs WHERE endpoint = ?').get(ep)), reach: await pushReach(), vapidSubject: process.env.VAPID_SUBJECT || 'mailto:family@example.com' };
  }
  if (m === 'POST' && p === '/api/push/test') {
    const ep = clean(body.endpoint, 600), s = db.prepare('SELECT data, lang FROM subs WHERE endpoint = ?').get(ep);
    if (!s) throw fail(404, 'errSub');
    if (Date.now() - (lastTest.get(ep) || 0) < 3000) throw fail(429, 'errSent');
    lastTest.set(ep, Date.now());
    const L = LANG_TEXT[s.lang] || LANG_TEXT.en;
    try {
      await webpush.sendNotification(JSON.parse(s.data), JSON.stringify({ title: 'Family Hub', body: s.lang === 'he' ? 'בדיקת התראות: זה עובד!' : 'Notification test: it works!', lang: s.lang, dir: L.dir, test: true }), { TTL: 60, urgency: 'high' });
      return { ok: true };
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM subs WHERE endpoint = ?').run(ep);
      return { ok: false, status: e.statusCode || 0, detail: String(e.body || e.message || '').slice(0, 200) };
    }
  }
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
    const who = needAdmin(req), target = db.prepare('SELECT role FROM members WHERE id = ?').get(r[1]);
    if (target && target.role === 'owner') throw fail(403, 'errOwner');
    if (target && target.role === 'admin' && who.role !== 'owner') throw fail(403, 'errOwnerOnly');
    db.prepare('DELETE FROM sessions WHERE member_id = ?').run(r[1]);
    db.prepare('DELETE FROM members WHERE id = ?').run(r[1]);
    db.prepare('DELETE FROM subs WHERE member_id = ?').run(r[1]);
    { const j = ntfyJoined(); if (j.delete(Number(r[1]))) setNtfyJoined(j); }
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
    const assignee = Number(body.assignee_id) || null, by = Number(body.member_id) || null;
    r = db.prepare('INSERT INTO tasks (title, assignee_id, member_id) VALUES (?, ?, ?)').run(title, assignee, by);
    broadcast('change');
    if (assignee && assignee !== by && db.prepare('SELECT 1 FROM members WHERE id = ?').get(assignee)) { // tell the person it was given to
      const who = by && db.prepare('SELECT name FROM members WHERE id = ?').get(by);
      notifyMember(assignee, 'taskTitle', (who ? who.name + ': ' : '') + title).catch(() => {});
    }
    return { id: Number(r.lastInsertRowid) };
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
  if (m === 'POST' && p === '/api/admin/setup') { // creates the one owner; only possible while there is none
    if (adminExists()) throw fail(409, 'errAdminExists');
    const pin = clean(body.pin, 64);
    if (pin.length < 6) throw fail(400, 'errPinShort');
    const gate = pinGate(req), st = getSettings();
    if (st._adminHash && !pinMatches(st._adminSalt, st._adminHash, pin)) gate.bad(); // upgrade from the old shared code: prove you know it
    let id = Number(body.member_id) || 0;
    if (id) { if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(id)) throw fail(404, 'errNotFound'); }
    else {
      full('members', 'members');
      const name = clean(body.name, 30); if (!name) throw fail(400, 'errName');
      try { id = Number(db.prepare('INSERT INTO members (name, color) VALUES (?, ?)').run(name, COLORS[q.members().length % COLORS.length]).lastInsertRowid); }
      catch { throw fail(409, 'errNameTaken'); }
    }
    db.prepare("UPDATE members SET role = 'owner' WHERE id = ?").run(id); setMemberPin(id, pin);
    db.prepare("DELETE FROM settings WHERE key IN ('_adminSalt', '_adminHash')").run(); gate.ok();
    broadcast('change'); return { token: newSession(id) };
  }
  if (m === 'POST' && p === '/api/admin/login') { // a specific member plus their own code; only owner/admin members can ever succeed
    const gate = pinGate(req), row = db.prepare('SELECT id, role, pin_salt, pin_hash FROM members WHERE id = ?').get(Number(body.member_id) || 0);
    if (!row || !ADMIN_ROLES.includes(row.role) || !pinMatches(row.pin_salt, row.pin_hash, body.pin)) gate.bad();
    gate.ok(); return { token: newSession(row.id) };
  }
  if (m === 'POST' && p === '/api/admin/logout') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(String(req.headers['x-admin-token'] || '')); return { ok: true };
  }
  if (m === 'POST' && p === '/api/admin/pin') { // changes the signed-in admin's own code
    const who = needAdmin(req), pin = clean(body.pin, 64);
    if (pin.length < 6) throw fail(400, 'errPinShort');
    setMemberPin(who.id, pin); return { token: newSession(who.id) };
  }
  if (m === 'POST' && (r = p.match(/^\/api\/admin\/members\/(\d+)\/role$/))) { // owner only: promote, demote, or reset an admin's code
    needOwner(req);
    const target = db.prepare('SELECT id, role FROM members WHERE id = ?').get(r[1]);
    if (!target) throw fail(404, 'errNotFound');
    if (target.role === 'owner') throw fail(403, 'errOwner');
    if (body.role === 'admin') {
      const pin = clean(body.pin, 64);
      if (pin.length < 6) throw fail(400, 'errPinShort');
      db.prepare("UPDATE members SET role = 'admin' WHERE id = ?").run(target.id); setMemberPin(target.id, pin);
    } else if (body.role === 'member') {
      db.prepare("UPDATE members SET role = 'member', pin_salt = NULL, pin_hash = NULL WHERE id = ?").run(target.id);
      db.prepare('DELETE FROM sessions WHERE member_id = ?').run(target.id);
    } else throw fail(400, 'errGeneric');
    broadcast('change'); return { ok: true };
  }
  if (m === 'DELETE' && p === '/api/admin/wallpaper') {
    needAdmin(req); try { fs.unlinkSync(path.join(DATA_DIR, 'wallpaper.bin')); } catch {}
    db.prepare("DELETE FROM settings WHERE key IN ('wallpaperV', '_wpType')").run(); broadcast('change'); return { ok: true };
  }
  // --- Home Assistant settings (URL and token are entered in the app and stay on the server) ---
  if (m === 'GET' && p === '/api/admin/ha') {
    needAdmin(req); const c = haCfg();
    return { url: c.url, hasToken: !!c.token, entities: c.entities, saved: c.saved, fromEnv: !c.saved && !!c.url };
  }
  if (m === 'POST' && p === '/api/admin/ha') {
    needAdmin(req); const st = getSettings();
    let url; try { url = normHaUrl(body.url); } catch { throw fail(400, 'errHaUrl'); }
    const token = clean(body.token, 600) || st._haToken || haCfg().token;
    if (!token) throw fail(400, 'errHaToken');
    const ents = Array.isArray(body.entities) ? parseEntities(body.entities.join(',')) : parseEntities(st._haEntities);
    setSetting('_haUrl', url); setSetting('_haToken', token); setSetting('_haEntities', ents.join(','));
    broadcast('change'); return { ok: true };
  }
  if (m === 'DELETE' && p === '/api/admin/ha') {
    needAdmin(req); db.prepare("DELETE FROM settings WHERE key IN ('_haUrl', '_haToken', '_haEntities')").run(); broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && p === '/api/admin/ha/detect') { needAdmin(req); return haDetect(req); }
  if (m === 'POST' && p === '/api/admin/ha/test') {
    needAdmin(req); const c = haCfg();
    let url; try { url = body.url ? normHaUrl(body.url) : c.url; } catch { throw fail(400, 'errHaUrl'); }
    const token = clean(body.token, 600) || c.token;
    if (!url) throw fail(400, 'errHaUrl'); if (!token) throw fail(400, 'errHaToken');
    return haTest({ url, token });
  }
  if (m === 'POST' && p === '/api/admin/ha/entities') { // lists what can be picked, using the form values or what is saved
    needAdmin(req); const c = haCfg();
    let url; try { url = body.url ? normHaUrl(body.url) : c.url; } catch { throw fail(400, 'errHaUrl'); }
    const token = clean(body.token, 600) || c.token;
    if (!url || !token) throw fail(400, 'errHaToken');
    try {
      const all = await haFetch('/api/states', {}, { url, token });
      const ok = new Set([...Object.keys(HA_ACTIONS), 'sensor', 'binary_sensor', 'climate']);
      return { entities: all.filter(x => ok.has(String(x.entity_id).split('.')[0])).slice(0, 400).map(x => ({ id: x.entity_id, name: (x.attributes && x.attributes.friendly_name) || x.entity_id, domain: x.entity_id.split('.')[0] })) };
    } catch { throw fail(502, 'errHaDown'); }
  }
  if (m === 'GET' && p === '/api/admin/feeds') { needAdmin(req); return { feeds: db.prepare('SELECT * FROM feeds ORDER BY id').all().map(feedView) }; }
  if (m === 'POST' && p === '/api/admin/feeds') {
    needAdmin(req); full('feeds', 'feeds');
    const name = clean(body.name, 40); let u;
    try { u = normalizeUrl(body.url); } catch { throw fail(400, 'errFeed'); }
    if (!name) throw fail(400, 'errName');
    r = db.prepare('INSERT INTO feeds (name, url) VALUES (?, ?)').run(name, u);
    const f = db.prepare('SELECT * FROM feeds WHERE id = ?').get(Number(r.lastInsertRowid));
    const res = await syncFeed(f);
    return { id: f.id, ...res };
  }
  if (m === 'DELETE' && (r = p.match(/^\/api\/admin\/feeds\/(\d+)$/))) {
    needAdmin(req); db.prepare('DELETE FROM ext_events WHERE feed_id = ?').run(r[1]); db.prepare('DELETE FROM feeds WHERE id = ?').run(r[1]);
    broadcast('change'); return { ok: true };
  }
  if (m === 'POST' && (r = p.match(/^\/api\/admin\/feeds\/(\d+)\/sync$/))) {
    needAdmin(req); const f = db.prepare('SELECT * FROM feeds WHERE id = ?').get(r[1]);
    if (!f) throw fail(404, 'errNotFound');
    return syncFeed(f);
  }
  if (m === 'POST' && p === '/api/admin/settings') {
    needAdmin(req);
    if ('timezone' in body) { const z = clean(body.timezone, 60); if (z && !tzOk(z)) throw fail(400, 'errGeneric'); setSetting('timezone', z); syncAllFeeds().catch(() => {}); }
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
  if (m === 'GET' && p === '/api/ntfy/me') { // the phone's own topic and whether it is switched on
    const id = Number(url.searchParams.get('member_id'));
    if (!ntfyServer()) return { enabled: false };
    if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(id)) throw fail(404, 'errNotFound');
    return { enabled: true, server: ntfyServer(), topic: ntfyTopic(id), joined: ntfyJoined().has(id) };
  }
  if (m === 'POST' && p === '/api/ntfy/join') { // "I subscribed on my phone" / "turn off for me"
    const id = Number(body.member_id);
    if (!ntfyServer()) throw fail(404, 'errNtfyOff');
    if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(id)) throw fail(404, 'errNotFound');
    const set = ntfyJoined(); body.on === false ? set.delete(id) : set.set(id, body.lang === 'he' ? 'he' : 'en'); setNtfyJoined(set); return { ok: true, joined: set.has(id) };
  }
  if (m === 'POST' && p === '/api/ntfy/test') {
    const id = Number(body.member_id);
    if (!ntfyServer()) throw fail(404, 'errNtfyOff');
    if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(id)) throw fail(404, 'errNotFound');
    if (Date.now() - (lastTest.get('ntfy' + id) || 0) < 3000) throw fail(429, 'errSent');
    lastTest.set('ntfy' + id, Date.now());
    const he = body.lang === 'he';
    try { await ntfySend(ntfyTopic(id), { title: 'Family Hub', message: he ? 'בדיקת התראות: זה עובד!' : 'Notification test: it works!', priority: 4, tags: ['white_check_mark'] }); return { ok: true }; }
    catch (e) { return { ok: false, detail: ntfyErr(e) }; }
  }
  if (m === 'GET' && p === '/api/admin/ntfy') { needAdmin(req); const st = getSettings(); return { enabled: !!st._ntfyServer, server: st._ntfyServer || '', hasToken: !!st._ntfyToken, joined: ntfyJoined().size }; }
  if (m === 'POST' && p === '/api/admin/ntfy') {
    needAdmin(req); const st = getSettings();
    let server; try { server = normNtfyUrl(body.server || 'https://ntfy.sh'); } catch { throw fail(400, 'errNtfyUrl'); }
    if (server !== st._ntfyServer) setNtfyJoined(new Map()); // another server: everyone subscribes again
    setSetting('_ntfyServer', server); if (typeof body.token === 'string' && body.token.trim()) setSetting('_ntfyToken', clean(body.token, 300));
    ntfySecret(); broadcast('change'); return { ok: true };
  }
  if (m === 'DELETE' && p === '/api/admin/ntfy') {
    needAdmin(req); db.prepare("DELETE FROM settings WHERE key IN ('_ntfyServer', '_ntfyToken', '_ntfyJoined')").run(); broadcast('change'); return { ok: true };
  }
  throw fail(404, 'errNotFound');
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let caPath = null;
const gzCache = new Map();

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
    head(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    clients.add(res);
    const ka = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clients.delete(res); clearInterval(ka); });
    return;
  }
  if (req.method === 'PUT' && url.pathname === '/api/admin/wallpaper') { // raw image bytes; type is checked from the file itself, not from the header
    if (limited(req, 'w', 120)) return send(429, { key: 'errTooMany' });
    if (!isAdmin(req)) return send(403, { key: 'errAdmin' });
    const chunks = []; let size = 0, big = false;
    req.on('data', c => { size += c.length; if (size > WALLPAPER_MAX) { if (!big) { big = true; send(413, { key: 'errTooBig' }); req.destroy(); } } else chunks.push(c); });
    req.on('end', () => {
      if (big) return;
      const b = Buffer.concat(chunks);
      const type = b.length > 12 && b[0] === 0x89 && b.slice(1, 4).toString() === 'PNG' ? 'image/png'
        : b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
        : b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
      if (!type) return send(400, { key: 'errImage' });
      fs.writeFileSync(path.join(DATA_DIR, 'wallpaper.tmp'), b); fs.renameSync(path.join(DATA_DIR, 'wallpaper.tmp'), path.join(DATA_DIR, 'wallpaper.bin'));
      setSetting('_wpType', type); setSetting('wallpaperV', String(Date.now())); broadcast('change'); send(200, { ok: true });
    });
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
  if (req.method === 'GET' && url.pathname === '/wallpaper') {
    const st = getSettings(), f = path.join(DATA_DIR, 'wallpaper.bin');
    if (!st._wpType || !fs.existsSync(f)) { head(404, {}); return res.end('404'); }
    head(200, { 'Content-Type': st._wpType, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    return fs.createReadStream(f).pipe(res);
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
  const ext = path.extname(file), mt = fs.statSync(file).mtimeMs;
  const etag = '"' + mt.toString(36) + '-' + fs.statSync(file).size.toString(36) + '"';
  if (req.headers['if-none-match'] === etag) { head(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }
  const base = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' };
  if (['.html', '.js', '.css', '.svg', '.webmanifest'].includes(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { // compress text files once, keep in memory
    let c = gzCache.get(file); if (!c || c.etag !== etag) { c = { etag, buf: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) }; gzCache.set(file, c); }
    head(200, { ...base, 'Content-Encoding': 'gzip', 'Content-Length': c.buf.length }); return res.end(c.buf);
  }
  head(200, base);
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

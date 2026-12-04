// Basic flow tests: node test.js (starts a temporary server and a fake Home Assistant)
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-'));
let haLight = 'off', haCalls = [];
const ha = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer testtoken') { res.writeHead(401); return res.end(); }
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/states/light.salon') return res.end(JSON.stringify({ state: haLight, attributes: { friendly_name: 'Living room' } }));
    if (req.url === '/api/services/homeassistant/toggle') { haCalls.push(JSON.parse(b)); haLight = haLight === 'on' ? 'off' : 'on'; return res.end('[]'); }
    res.writeHead(404); res.end('{}');
  });
}).listen(18123);
const srv = spawn('node', ['--no-warnings', 'server.js'], { env: { ...process.env, PORT: '18080', DATA_DIR: dir, HA_URL: 'http://127.0.0.1:18123', HA_TOKEN: 'testtoken', HA_ENTITIES: 'light.salon,sensor.x' }, stdio: 'inherit' });
const call = async (m, u, b, h = {}) => { const r = await fetch('http://127.0.0.1:18080' + u, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json() }; };
(async () => {
  await new Promise(r => setTimeout(r, 1500));
  const mem = (await call('POST', '/api/members', { name: 'Dad' })).j.id;
  assert.equal((await call('POST', '/api/members', { name: 'Dad' })).s, 409);
  await call('POST', '/api/members', { name: 'Sam' });
  assert.equal((await call('POST', '/api/events', { title: 'Friday dinner', date: '2030-01-05', time: '19:30', member_id: mem })).s, 200);
  assert.equal((await call('POST', '/api/events', { title: 'x', date: 'bad' })).s, 400);
  const t = (await call('POST', '/api/tasks', { title: 'Wash dishes' })).j.id;
  await call('PATCH', '/api/tasks/' + t, { done: true });
  const sh = (await call('POST', '/api/shopping', { title: 'Milk' })).j.id;
  await call('PATCH', '/api/shopping/' + sh, { done: true });
  let st = (await call('GET', '/api/state')).j;
  assert.equal(st.events.length, 1); assert.equal(st.tasks[0].done, 1); assert.equal(st.shopping[0].done, 1);
  await call('POST', '/api/shopping/clear-done'); assert.equal((await call('GET', '/api/state')).j.shopping.length, 0);
  // admin
  assert.equal((await call('POST', '/api/admin/settings', { theme: 'dark' })).s, 403);
  assert.equal((await call('DELETE', '/api/members/' + mem)).s, 403);
  assert.equal((await call('POST', '/api/admin/setup', { pin: '12345' })).s, 400);
  const tok = (await call('POST', '/api/admin/setup', { pin: '123456' })).j.token;
  assert.equal((await call('POST', '/api/admin/setup', { pin: '9999' })).s, 409);
  assert.equal((await call('POST', '/api/admin/login', { pin: 'nope' })).s, 401);
  assert.equal((await call('POST', '/api/admin/settings', { theme: 'dark', background: '#ffd6a5,#ffadad' }, { 'X-Admin-Token': tok })).s, 200);
  assert.equal((await call('POST', '/api/admin/settings', { background: 'url(http://evil)' }, { 'X-Admin-Token': tok })).s, 400);
  st = (await call('GET', '/api/state', null, { 'X-Admin-Token': tok })).j;
  assert.equal(st.settings.theme, 'dark'); assert.equal(st.isAdmin, true); assert.equal(st.settings._adminHash, undefined);
  // Home Assistant
  const h = (await call('GET', '/api/ha')).j;
  assert.equal(h.enabled, true); assert.equal(h.entities[0].state, 'off');
  assert.equal((await call('POST', '/api/ha/trigger', { entity_id: 'light.other' })).s, 400);
  assert.equal((await call('POST', '/api/ha/trigger', { entity_id: 'light.salon' })).s, 200);
  assert.equal((await call('GET', '/api/ha')).j.entities[0].state, 'on');
  // dinner
  const d = await call('POST', '/api/dinner', { member_id: mem }); assert.equal(d.s, 200);
  assert.equal((await call('POST', '/api/dinner', { member_id: mem })).s, 429);
  // security and i18n
  const raw = await fetch('http://127.0.0.1:18080/api/members', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"name":"x"}' });
  assert.equal(raw.status, 415);
  const idx = await fetch('http://127.0.0.1:18080/');
  assert.match(idx.headers.get('content-security-policy'), /default-src 'self'/); assert.equal(idx.headers.get('x-content-type-options'), 'nosniff'); assert.equal(idx.headers.get('x-frame-options'), 'DENY');
  const bad = await call('POST', '/api/subscribe', { subscription: { endpoint: 'http://127.0.0.1:1/x', keys: { p256dh: 'a', auth: 'b' } } });
  assert.equal(bad.s, 400); assert.equal(bad.j.key, 'errSub');
  const good = await call('POST', '/api/subscribe', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'a', auth: 'b' } }, lang: 'he' });
  assert.equal(good.s, 200);
  assert.equal((await call('GET', '/api/nothing')).j.key, 'errNotFound');
  assert.equal((await fetch('http://127.0.0.1:18080/%2e%2e/server.js')).status, 404);
  const big = await fetch('http://127.0.0.1:18080/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'x'.repeat(30000) }) }).catch(() => ({ status: 413 }));
  assert.equal(big.status, 413);
  // every translation key exists in every language, and the app only uses defined keys
  const src = fs.readFileSync(path.join(__dirname, 'public/i18n.js'), 'utf8');
  const I18N = new Function(src.replace(/let LANG[\s\S]*$/, '') + '; return I18N;')();
  const keys = l => Object.keys(I18N[l]).sort().join();
  assert.equal(keys('en'), keys('he'));
  const used = [...fs.readFileSync(path.join(__dirname, 'public/app.js'), 'utf8').matchAll(/\bt\('(\w+)'/g)].map(m => m[1]);
  for (const k of used) assert.ok(k in I18N.en, 'missing key ' + k);
  const serverKeys = [...fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8').matchAll(/'(err[A-Za-z]+)'/g)].map(m => m[1]);
  for (const k of serverKeys) assert.ok(k in I18N.en && k in I18N.he, 'missing error key ' + k);
  console.log('All tests passed');
})().catch(e => { console.error('FAILED', e); process.exitCode = 1; }).finally(() => { srv.kill(); ha.close(); });

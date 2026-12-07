// Basic flow tests: node test.js (starts a temporary server and a fake Home Assistant)
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-'));
let haLight = 'off', haCalls = [], ntfyGot = [];
const ntfy = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { if (req.headers.authorization !== 'Bearer nt-secret') { res.writeHead(401); return res.end('{}'); } ntfyGot.push(JSON.parse(b)); res.end('{}'); }); }).listen(18124);
const ha = http.createServer((req, res) => {
  if (req.url === '/manifest.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ name: 'Home Assistant' })); }
  if (req.headers.authorization !== 'Bearer testtoken') { res.writeHead(401); return res.end(); }
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/config') return res.end(JSON.stringify({ location_name: 'Test Home', version: '2026.1' }));
    if (req.url === '/api/states') return res.end(JSON.stringify([{ entity_id: 'light.kitchen', state: 'off', attributes: { friendly_name: 'Kitchen' } }, { entity_id: 'person.x', state: 'home', attributes: {} }]));
    if (req.url === '/api/states/light.kitchen') return res.end(JSON.stringify({ state: haLight, attributes: { friendly_name: 'Kitchen' } }));
    if (req.url === '/api/states/light.salon') return res.end(JSON.stringify({ state: haLight, attributes: { friendly_name: 'Living room' } }));
    if (req.url === '/api/services/homeassistant/toggle') { haCalls.push(JSON.parse(b)); haLight = haLight === 'on' ? 'off' : 'on'; return res.end('[]'); }
    res.writeHead(404); res.end('{}');
  });
}).listen(18123);
const srv = spawn('node', ['--no-warnings', 'server.js'], { env: { ...process.env, PORT: '18080', DATA_DIR: dir, HA_DETECT_PORT: '18123', HA_URL: 'http://127.0.0.1:18123', HA_TOKEN: 'testtoken', HA_ENTITIES: 'light.salon,sensor.x' }, stdio: 'inherit' });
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
  // iCal parser and the safe fetcher
  const { parseICS } = require('./lib/ics'), { fetchText } = require('./lib/safefetch');
  const ics = 'BEGIN:VCALENDAR\nX-WR-TIMEZONE:Asia/Jerusalem\nBEGIN:VEVENT\nUID:a\nSUMMARY:Standup\nDTSTART:20300107T070000Z\nDTEND:20300107T073000Z\nRRULE:FREQ=WEEKLY;COUNT=3\nEND:VEVENT\nBEGIN:VEVENT\nUID:b\nSUMMARY:Trip\nDTSTART;VALUE=DATE:20300110\nDTEND;VALUE=DATE:20300112\nEND:VEVENT\nEND:VCALENDAR\n';
  const ev = parseICS(ics, {});
  assert.equal(ev.filter(x => x.title === 'Standup').map(x => x.date + ' ' + x.time).join(), '2030-01-07 09:00,2030-01-14 09:00,2030-01-21 09:00');
  assert.equal(ev.filter(x => x.title === 'Trip').length, 2);
  for (const u of ['http://example.com/a', 'https://127.0.0.1/a', 'https://10.0.0.3/a', 'https://100.95.68.116/a', 'https://localhost/a']) await assert.rejects(fetchText(u), u);
  // admin and roles
  assert.equal((await call('POST', '/api/admin/settings', { theme: 'dark' })).s, 403);
  assert.equal((await call('DELETE', '/api/members/' + mem)).s, 403);
  assert.equal((await call('POST', '/api/admin/setup', { member_id: mem, pin: '12345' })).s, 400);
  assert.equal((await call('POST', '/api/admin/login', { member_id: mem, pin: '123456' })).s, 401); // nobody is admin yet
  const tok = (await call('POST', '/api/admin/setup', { member_id: mem, pin: '123456' })).j.token;
  assert.equal((await call('POST', '/api/admin/setup', { member_id: 2, pin: '999999' })).s, 409);
  const sam = (await call('GET', '/api/state')).j.members.find(x => x.name === 'Sam').id;
  const A = { 'X-Admin-Token': tok };
  assert.equal((await call('POST', '/api/admin/login', { member_id: sam, pin: '123456' })).s, 401); // a regular member can never sign in, even with the owner's code
  assert.equal((await call('POST', '/api/admin/login', { member_id: mem, pin: 'nope' })).s, 401);
  assert.equal((await call('POST', '/api/admin/settings', { theme: 'dark', background: '#ffd6a5,#ffadad' }, A)).s, 200);
  assert.equal((await call('POST', '/api/admin/settings', { background: 'url(http://evil)' }, A)).s, 400);
  st = (await call('GET', '/api/state', null, A)).j;
  assert.equal(st.settings.theme, 'dark'); assert.equal(st.isAdmin, true); assert.equal(st.isOwner, true); assert.equal(JSON.stringify(st).includes('pin_hash'), false);
  assert.equal(st.members.find(x => x.id === mem).role, 'owner');
  // promote Sam: owner only
  assert.equal((await call('POST', `/api/admin/members/${sam}/role`, { role: 'admin', pin: '654321' })).s, 403);
  assert.equal((await call('POST', `/api/admin/members/${sam}/role`, { role: 'admin', pin: '1' }, A)).s, 400);
  assert.equal((await call('POST', `/api/admin/members/${sam}/role`, { role: 'admin', pin: '654321' }, A)).s, 200);
  const stok = (await call('POST', '/api/admin/login', { member_id: sam, pin: '654321' })).j.token, SA = { 'X-Admin-Token': stok };
  assert.equal((await call('POST', '/api/admin/settings', { accent: '#112233' }, SA)).s, 200);
  assert.equal((await call('POST', `/api/admin/members/${sam}/role`, { role: 'member' }, SA)).s, 403); // an admin cannot manage roles
  assert.equal((await call('DELETE', '/api/members/' + mem, null, SA)).s, 403); // nobody can remove the owner
  assert.equal((await call('POST', `/api/admin/members/${mem}/role`, { role: 'member' }, A)).s, 403);
  assert.equal((await call('POST', `/api/admin/members/${sam}/role`, { role: 'member' }, A)).s, 200);
  assert.equal((await call('POST', '/api/admin/settings', { accent: '#112233' }, SA)).s, 403); // demoted: session is dead
  assert.equal((await call('POST', '/api/admin/login', { member_id: sam, pin: '654321' })).s, 401);
  // wallpaper
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const put = (body, h) => fetch('http://127.0.0.1:18080/api/admin/wallpaper', { method: 'PUT', headers: { 'Content-Type': 'image/png', ...h }, body });
  assert.equal((await put(png, {})).status, 403);
  assert.equal((await put(Buffer.from('<svg onload=alert(1)>'.repeat(5)), A)).status, 400);
  assert.equal((await put(png, A)).status, 200);
  const wp = await fetch('http://127.0.0.1:18080/wallpaper'); assert.equal(wp.status, 200); assert.equal(wp.headers.get('content-type'), 'image/png');
  assert.ok((await call('GET', '/api/state')).j.settings.wallpaperV);
  assert.equal((await call('DELETE', '/api/admin/wallpaper', null, A)).s, 200); assert.equal((await fetch('http://127.0.0.1:18080/wallpaper')).status, 404);
  // Calendar import: validation and permissions
  assert.equal((await call('GET', '/api/admin/feeds')).s, 403);
  assert.equal((await call('POST', '/api/admin/feeds', { name: 'x', url: 'https://example.com/a.ics' })).s, 403);
  assert.equal((await call('POST', '/api/admin/feeds', { name: 'x', url: 'http://example.com/a.ics' }, A)).j.key, 'errFeed');
  assert.equal((await call('POST', '/api/admin/feeds', { name: 'x', url: 'https://127.0.0.1/a.ics' }, A)).j.status !== 'ok', true);
  // notification diagnostics
  const dg = (await call('GET', '/api/diag?endpoint=')).j; assert.equal(dg.known, false); assert.ok('reach' in dg);
  assert.equal((await call('POST', '/api/push/test', { endpoint: 'https://nope.example/x' })).j.key, 'errSub');
  // Home Assistant settings from the app (not only env vars)
  assert.equal((await call('GET', '/api/admin/ha')).s, 403);
  assert.equal((await call('POST', '/api/admin/ha/test', { url: 'http://127.0.0.1:18123', token: 'testtoken' })).s, 403);
  assert.equal((await call('POST', '/api/admin/ha', { url: 'ftp://x', token: 't' }, A)).j.key, 'errHaUrl');
  assert.equal((await call('POST', '/api/admin/ha/detect')).s, 403);
  const det = (await call('POST', '/api/admin/ha/detect', {}, A)).j; assert.ok(det.found.some(f => f.url === 'http://127.0.0.1:18123'), 'detect finds HA'); 
  assert.equal((await call('POST', '/api/admin/ha/test', { url: 'http://127.0.0.1:18123', token: 'wrong' }, A)).j.error, 'auth');
  assert.equal((await call('POST', '/api/admin/ha/test', { url: 'http://127.0.0.1:1', token: 'x' }, A)).j.error, 'unreachable');
  const tr = (await call('POST', '/api/admin/ha/test', { url: 'http://127.0.0.1:18123', token: 'testtoken' }, A)).j; assert.equal(tr.ok, true); assert.equal(tr.name, 'Test Home');
  const ents = (await call('POST', '/api/admin/ha/entities', { url: 'http://127.0.0.1:18123', token: 'testtoken' }, A)).j.entities; assert.ok(ents.some(e => e.id === 'light.kitchen'));
  assert.equal((await call('POST', '/api/admin/ha', { url: 'http://127.0.0.1:18123', token: 'testtoken', entities: ['light.kitchen', 'bad entity'] }, A)).s, 200);
  const hs = (await call('GET', '/api/admin/ha', null, A)).j; assert.equal(hs.hasToken, true); assert.equal(hs.token, undefined); assert.deepEqual(hs.entities, ['light.kitchen']);
  assert.equal(JSON.stringify((await call('GET', '/api/state', null, A)).j).includes('testtoken'), false);
  assert.equal((await call('POST', '/api/ha/trigger', { entity_id: 'light.salon' })).s, 400); // not in the saved list
  assert.equal((await call('POST', '/api/ha/trigger', { entity_id: 'light.kitchen' })).s, 200);
  assert.equal((await call('DELETE', '/api/admin/ha', null, A)).s, 200);
  haLight = 'off';
  // Home Assistant
  const h = (await call('GET', '/api/ha')).j;
  assert.equal(h.enabled, true); assert.equal(h.entities[0].state, 'off');
  assert.equal((await call('POST', '/api/ha/trigger', { entity_id: 'light.other' })).s, 400);
  assert.equal((await call('POST', '/api/ha/trigger', { entity_id: 'light.salon' })).s, 200);
  assert.equal((await call('GET', '/api/ha')).j.entities[0].state, 'on');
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
  // ntfy fallback notifications
  assert.equal((await call('GET', '/api/ntfy/me?member_id=' + mem)).j.enabled, false);
  assert.equal((await call('POST', '/api/admin/ntfy', { server: 'http://127.0.0.1:18124' })).s, 403);
  assert.equal((await call('POST', '/api/admin/ntfy', { server: 'ftp://x' }, A)).j.key, 'errNtfyUrl');
  assert.equal((await call('POST', '/api/admin/ntfy', { server: 'http://127.0.0.1:18124', token: 'nt-secret' }, A)).s, 200);
  const nsr = (await call('GET', '/api/admin/ntfy', null, A)).j; assert.equal(nsr.enabled, true); assert.equal(nsr.hasToken, true); assert.equal(JSON.stringify(nsr).includes('nt-secret'), false);
  assert.equal(JSON.stringify((await call('GET', '/api/state')).j).includes('nt-secret'), false);
  const nme = (await call('GET', '/api/ntfy/me?member_id=' + mem)).j; assert.equal(nme.enabled, true); assert.match(nme.topic, /^fh-[0-9a-f]{24}$/); assert.equal(nme.joined, false);
  const nme2 = (await call('GET', '/api/ntfy/me?member_id=' + (mem + 1))).j; assert.notEqual(nme2.topic, nme.topic);
  assert.equal((await call('GET', '/api/ntfy/me?member_id=' + nme.topic.length + '99')).s, 404);
  const ntt = (await call('POST', '/api/ntfy/test', { member_id: mem, lang: 'he' })).j; assert.equal(ntt.ok, true);
  assert.equal(ntfyGot.at(-1).topic, nme.topic); assert.equal(ntfyGot.at(-1).message.includes('בדיקת'), true);
  await call('POST', '/api/ntfy/join', { member_id: mem, lang: 'he' }); await call('POST', '/api/ntfy/join', { member_id: mem + 1, lang: 'en' });
  ntfyGot.length = 0;
  assert.equal((await call('POST', '/api/dinner', { member_id: mem })).s, 404, 'dinner button is gone');
  // a task given to someone else notifies only that person; a task for yourself or nobody does not
  await call('POST', '/api/tasks', { title: 'Own task', member_id: mem, assignee_id: mem });
  await call('POST', '/api/tasks', { title: 'Nobody task', member_id: mem });
  await call('POST', '/api/tasks', { title: 'Buy milk', member_id: mem, assignee_id: mem + 1 }); await new Promise(r => setTimeout(r, 600));
  assert.equal(ntfyGot.length, 1, 'exactly one alert'); assert.equal(ntfyGot[0].topic, nme2.topic); assert.equal(ntfyGot[0].priority, 4);
  assert.equal(ntfyGot[0].message, 'Dad: Buy milk'); assert.equal(ntfyGot[0].title, 'New task for you');
  // static files: compressed and cacheable
  const gz = await fetch('http://127.0.0.1:18080/app.js', { headers: { 'Accept-Encoding': 'gzip' } }); assert.equal(gz.headers.get('content-encoding'), 'gzip');
  const plain = await (await fetch('http://127.0.0.1:18080/app.js', { headers: { 'Accept-Encoding': 'identity' } })).text(); assert.ok(plain.includes('function renderHome'));
  assert.equal((await fetch('http://127.0.0.1:18080/app.js', { headers: { 'If-None-Match': gz.headers.get('etag') } })).status, 304);
  await call('POST', '/api/admin/ntfy', { server: 'http://127.0.0.1:1' }, A); // wrong server: test reports the failure, does not crash
  await new Promise(r => setTimeout(r, 3100));
  assert.equal((await call('POST', '/api/ntfy/test', { member_id: mem })).j.ok, false);
  assert.equal((await call('DELETE', '/api/admin/ntfy', null, A)).s, 200); assert.equal((await call('GET', '/api/state')).j.ntfy, false);
  // every translation key exists in every language, and the app only uses defined keys
  const src = fs.readFileSync(path.join(__dirname, 'public/i18n.js'), 'utf8');
  const I18N = new Function(src.replace(/let LANG[\s\S]*$/, '') + '; return I18N;')();
  const keys = l => Object.keys(I18N[l]).sort().join();
  assert.equal(keys('en'), keys('he'));
  const used = [...fs.readFileSync(path.join(__dirname, 'public/app.js'), 'utf8').matchAll(/\bt\('(\w+)'/g)].map(m => m[1]);
  for (const k of used) assert.ok(k in I18N.en, 'missing key ' + k);
  const serverKeys = [...fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8').matchAll(/'(err[A-Za-z]+)'/g)].map(m => m[1]);
  for (const k of serverKeys.filter(x => x !== 'error')) assert.ok(k in I18N.en && k in I18N.he, 'missing error key ' + k);
  console.log('All tests passed');
})().catch(e => { console.error('FAILED', e); process.exitCode = 1; }).finally(() => { srv.kill(); ha.close(); ntfy.close(); });

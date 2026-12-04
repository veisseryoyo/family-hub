'use strict';
// Download a calendar feed over HTTPS without letting a URL reach private/internal addresses (SSRF protection).
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');

function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::1' || l === '::') return true;
    const m = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (m) return isPrivate(m[1]);
    return /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith('ff');
  }
  return true;
}
function safeLookup(host, opts, cb) {
  dns.lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some(a => isPrivate(a.address))) return cb(Object.assign(new Error('address not allowed'), { code: 'EBLOCKED' }));
    if (opts && opts.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}
function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
  if (s.length > 800) throw new Error('url too long');
  const u = new URL(s);
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw new Error('only plain https urls are allowed');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && isPrivate(u.hostname.replace(/^\[|\]$/g, ''))) throw new Error('address not allowed');
  return u.toString();
}
function fetchText(urlStr, { maxBytes = 3 * 1024 * 1024, timeoutMs = 12000, hops = 3 } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(normalizeUrl(urlStr)); } catch (e) { return reject(e); }
    const req = https.get(u, { lookup: safeLookup, timeout: timeoutMs, headers: { 'User-Agent': 'family-hub-calendar-sync', Accept: 'text/calendar, text/plain, */*' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (hops <= 0) return reject(new Error('too many redirects'));
        return fetchText(new URL(res.headers.location, u).toString(), { maxBytes, timeoutMs, hops: hops - 1 }).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let size = 0; const chunks = [];
      res.on('data', c => { size += c.length; if (size > maxBytes) { req.destroy(new Error('feed too large')); } else chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
module.exports = { fetchText, normalizeUrl, isPrivate };

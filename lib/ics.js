'use strict';
// Minimal iCalendar (RFC 5545) reader for read-only calendar feeds (e.g. Google Calendar "secret address in iCal format").
// Handles: all-day and timed events, UTC / TZID / floating times, RRULE (DAILY, WEEKLY, MONTHLY, YEARLY with
// INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH), EXDATE, RECURRENCE-ID overrides, CANCELLED.
// Times are kept as the wall-clock time of the calendar's time zone; UTC times are converted to a display time zone.

const DAY = 864e5;
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const hm = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}
function unescapeText(s) { return String(s).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }
function parseLine(line) {
  const i = line.indexOf(':');
  if (i < 0) return null;
  const left = line.slice(0, i), value = line.slice(i + 1);
  const parts = left.split(';'), name = parts[0].toUpperCase(), params = {};
  for (const p of parts.slice(1)) { const j = p.indexOf('='); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ''); }
  return { name, params, value };
}
function validTz(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } }

// Parse a DATE or DATE-TIME value. Returns { dt: naive Date (UTC fields = wall clock), allDay }.
function parseDT(value, params, targetTz) {
  const v = String(value).trim();
  let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return { dt: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])), allDay: true };
  m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7] && targetTz && validTz(targetTz)) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: targetTz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(utc)).map(p => [p.type, p.value]));
    return { dt: new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute)), allDay: false };
  }
  return { dt: new Date(utc), allDay: false };
}

const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function parseRule(s) {
  const r = {};
  for (const kv of String(s).split(';')) { const [k, v] = kv.split('='); if (k && v) r[k.toUpperCase()] = v; }
  r.interval = Math.max(1, parseInt(r.INTERVAL || '1', 10) || 1);
  r.count = r.COUNT ? parseInt(r.COUNT, 10) : null;
  r.until = null;
  if (r.UNTIL) { const u = parseDT(r.UNTIL, {}, null); if (u) r.until = new Date(Date.UTC(u.dt.getUTCFullYear(), u.dt.getUTCMonth(), u.dt.getUTCDate(), 23, 59, 59)); }
  r.byday = r.BYDAY ? r.BYDAY.split(',').map(x => { const m = x.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/); return m ? { n: m[1] ? parseInt(m[1], 10) : 0, wd: WD[m[2]] } : null; }).filter(Boolean) : [];
  r.bymonthday = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number).filter(Boolean) : [];
  r.bymonth = r.BYMONTH ? r.BYMONTH.split(',').map(Number).filter(Boolean) : [];
  return r;
}
const daysInMonth = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
function nthWeekday(y, m, wd, n) {
  if (n > 0) { const first = new Date(Date.UTC(y, m, 1)).getUTCDay(); const d = 1 + ((wd - first + 7) % 7) + (n - 1) * 7; return d <= daysInMonth(y, m) ? d : null; }
  const dim = daysInMonth(y, m), last = new Date(Date.UTC(y, m, dim)).getUTCDay(); const d = dim - ((last - wd + 7) % 7) + (n + 1) * 7;
  return d >= 1 ? d : null;
}

// Yields naive Dates (date + time of start) of each occurrence between winStart and winEnd.
function expand(start, rule, winStart, winEnd) {
  const out = [], tms = ((start.getUTCHours() * 60 + start.getUTCMinutes()) * 60) * 1000;
  const base = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const mk = (y, m, d) => new Date(Date.UTC(y, m, d) + tms);
  let count = 0;
  const FREQ = rule.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(FREQ)) return [start];
  for (let k = 0; k < 6000; k++) {
    let cands = [];
    if (FREQ === 'DAILY') {
      const d = new Date(base + k * rule.interval * DAY);
      if (!rule.byday.length || rule.byday.some(b => b.wd === d.getUTCDay())) cands = [mk(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())];
    } else if (FREQ === 'WEEKLY') {
      const sd = new Date(base), mon = base - ((sd.getUTCDay() + 6) % 7) * DAY + k * rule.interval * 7 * DAY;
      const wds = rule.byday.length ? rule.byday.map(b => b.wd) : [sd.getUTCDay()];
      cands = wds.map(wd => new Date(mon + ((wd + 6) % 7) * DAY + tms)).sort((a, b) => a - b);
    } else if (FREQ === 'MONTHLY') {
      const mi = start.getUTCMonth() + k * rule.interval, y = start.getUTCFullYear() + Math.floor(mi / 12), m = ((mi % 12) + 12) % 12, dim = daysInMonth(y, m);
      let days = [];
      if (rule.bymonthday.length) days = rule.bymonthday.map(d => d > 0 ? d : dim + d + 1);
      else if (rule.byday.length) days = rule.byday.map(b => b.n ? nthWeekday(y, m, b.wd, b.n) : null).filter(Boolean);
      else days = [start.getUTCDate()];
      cands = days.filter(d => d >= 1 && d <= dim).sort((a, b) => a - b).map(d => mk(y, m, d));
    } else {
      const y = start.getUTCFullYear() + k * rule.interval;
      const months = rule.bymonth.length ? rule.bymonth.map(x => x - 1) : [start.getUTCMonth()];
      for (const m of months) { const dim = daysInMonth(y, m); const days = rule.bymonthday.length ? rule.bymonthday.map(d => d > 0 ? d : dim + d + 1) : [start.getUTCDate()]; for (const d of days) if (d >= 1 && d <= dim) cands.push(mk(y, m, d)); }
      cands.sort((a, b) => a - b);
    }
    for (const c of cands) {
      if (c < start) continue;
      if (rule.until && c > rule.until) return out;
      count++;
      if (rule.count && count > rule.count) return out;
      if (c > winEnd) return out;
      if (c >= winStart) out.push(c);
    }
    // stop when the period itself is far past the window
    const probe = FREQ === 'DAILY' ? base + k * rule.interval * DAY : FREQ === 'WEEKLY' ? base + k * rule.interval * 7 * DAY : FREQ === 'MONTHLY' ? Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + k * rule.interval, 1) : Date.UTC(start.getUTCFullYear() + k * rule.interval, 0, 1);
    if (probe > winEnd.getTime() + 366 * DAY) break;
  }
  return out;
}

function parseICS(text, opts = {}) {
  const lines = unfold(text);
  let calTz = opts.forceTz || opts.defaultTz || null;
  const events = [];
  let cur = null, depth = 0;
  for (const line of lines) {
    if (!line) continue;
    const up = line.toUpperCase();
    if (up === 'BEGIN:VEVENT') { cur = { ex: [] }; depth = 0; continue; }
    if (!cur) { const p = parseLine(line); if (p && p.name === 'X-WR-TIMEZONE' && !opts.forceTz && validTz(p.value)) calTz = p.value; continue; }
    if (up.startsWith('BEGIN:')) { depth++; continue; }
    if (up.startsWith('END:')) { if (depth > 0) { depth--; continue; } if (up === 'END:VEVENT') { events.push(cur); cur = null; } continue; }
    if (depth > 0) continue;
    const p = parseLine(line); if (!p) continue;
    if (p.name === 'UID') cur.uid = p.value;
    else if (p.name === 'SUMMARY') cur.title = unescapeText(p.value);
    else if (p.name === 'STATUS') cur.status = p.value.toUpperCase();
    else if (p.name === 'DTSTART') cur.start = p;
    else if (p.name === 'DTEND') cur.end = p;
    else if (p.name === 'RRULE') cur.rrule = p.value;
    else if (p.name === 'EXDATE') cur.ex.push(...p.value.split(',').map(x => ({ name: 'EXDATE', params: p.params, value: x })));
    else if (p.name === 'RECURRENCE-ID') cur.recId = p;
  }
  const tz = calTz;
  const winStart = opts.from || new Date(Date.UTC(1970, 0, 1)), winEnd = opts.to || new Date(Date.UTC(2100, 0, 1));
  const out = [];
  const push = (uid, title, d, allDay) => out.push({ uid, title, date: ymd(d), time: allDay ? null : hm(d) });
  const overrides = new Set();
  for (const e of events) if (e.recId) { const r = parseDT(e.recId.value, e.recId.params, tz); if (r) overrides.add((e.uid || '') + '|' + ymd(r.dt)); }
  for (const e of events) {
    if (!e.start || e.status === 'CANCELLED') continue;
    const s = parseDT(e.start.value, e.start.params, tz); if (!s) continue;
    const en = e.end ? parseDT(e.end.value, e.end.params, tz) : null;
    const title = (e.title || '').trim().slice(0, 100) || '(no title)';
    const spanDays = s.allDay && en ? Math.max(1, Math.min(14, Math.round((en.dt - s.dt) / DAY))) : 1;
    const emit = (d) => { for (let i = 0; i < spanDays; i++) { const dd = new Date(d.getTime() + i * DAY); if (dd >= winStart && dd <= winEnd) push(e.uid, title, dd, s.allDay); } };
    if (e.rrule && !e.recId) {
      const ex = new Set(e.ex.map(x => { const r = parseDT(x.value, x.params, tz); return r ? ymd(r.dt) : null; }).filter(Boolean));
      const from = new Date(winStart.getTime() - spanDays * DAY);
      for (const o of expand(s.dt, parseRule(e.rrule), from, winEnd)) {
        const key = ymd(o);
        if (ex.has(key) || overrides.has((e.uid || '') + '|' + key)) continue;
        emit(o);
      }
    } else emit(s.dt);
  }
  out.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return out.slice(0, opts.max || 3000);
}

module.exports = { parseICS };

// Excel → PDF (2.36), on the device. An .xlsx (or .csv) is read — every visible sheet, its column widths and row
// heights, merged cells, fonts, fills, borders, alignment and wrapping, number / date / percent formats, the print
// area, title rows, page breaks, orientation, paper, margins, fit-to-page and the header / footer — and laid out
// into PDF pages with real, searchable text in the bundled fonts that match Excel's (Calibri → Carlito …).
// Pictures stand where they are in the sheet, and colours by a plain rule (a cell above, below, between, equal to a
// value, or with a word in it) are shown (3.13.0). What is not drawn (charts, shapes, colours by formula, scales, data bars) is said.
import { PL, fontkit } from './lib.js?v=3.12.0';
import { identifyFont } from './fontid.js?v=3.12.0';
import { textRunsFor } from './save.js?v=3.12.0';
import { readZip, rasterEmbed, tidy } from './word.js?v=3.12.0';

// ---------- number formats ----------
const BUILTIN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@' };
const COLORS = { black: '#000000', red: '#ff0000', green: '#00ff00', blue: '#0000ff', yellow: '#ffff00', magenta: '#ff00ff', cyan: '#00ffff', white: '#ffffff' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function splitSections(code) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"') q = !q;
    if (!q && c === '\\') { cur += c + (code[i + 1] ?? ''); i++; continue; }
    if (!q && c === ';') { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
// Excel's "General": up to 11 characters, then fewer decimals, then scientific
export function general(v) {
  if (!isFinite(v)) return String(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e11 || a < 1e-9) { let s = v.toExponential(5).replace(/\.?0+e/, 'e'); return s.replace('e', 'E').replace(/E([+-])(\d)$/, 'E$10$2'); }
  for (let d = 10; d >= 0; d--) { const s = (+v.toFixed(d)).toString(); if (s.length <= 11 && !/e/.test(s)) return s; }
  return String(Math.round(v));
}
const serialDate = (v, d1904) => {
  // Excel's day 60 is 29 Feb 1900, which never was; days before it are one day off from the 1899-12-30 count
  const days = Math.floor(v), ms = Math.round((v - days) * 86400000);
  const base = d1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const t = base + (d1904 || days >= 61 ? days : days + 1) * 86400000 + ms;
  return new Date(t);
};
// half away from zero on the decimal digits shown (25.0125 → 25.013, as Excel), not on the binary value
const roundTo = (x, d) => { const r = Number(Math.round(Number(Math.abs(x) + 'e' + d)) + 'e-' + d); return isFinite(r) ? Math.sign(x) * r : x; };
function fraction(x, maxDen, fixedDen) {
  if (fixedDen) return [Math.round(x * fixedDen), fixedDen];
  let best = [Math.round(x), 1], be = Math.abs(x - best[0]);
  for (let d = 1; d <= maxDen; d++) { const n = Math.round(x * d), e = Math.abs(x - n / d); if (e < be - 1e-12) { be = e; best = [n, d]; } }
  return best;
}
// fill the digits into a pattern of 0 # ? (and literals), right to left
function fillInt(digits, pat) {
  let out = '', k = digits.length - 1;
  const ph = [...pat].map((c, i) => /[0#?]/.test(c) ? i : -1).filter(i => i >= 0), firstPh = ph[0];
  for (let i = pat.length - 1; i >= 0; i--) {
    const c = pat[i];
    if (/[0#?]/.test(c)) {
      if (i === firstPh) { out = (k >= 0 ? digits.slice(0, k + 1) : c === '0' ? '0' : c === '?' ? ' ' : '') + out; k = -1; }
      else if (k >= 0) out = digits[k--] + out;
      else out = (c === '0' ? '0' : c === '?' ? ' ' : '') + out;
    } else out = c + out;
  }
  return out;
}
function fmtNumberSection(v, sec, neg) {
  // literal pieces kept in order; the number part is between the first and the last digit placeholder
  let s = sec;
  const lit = []; // placeholders for literals: \x01k
  s = s.replace(/"([^"]*)"|\\(.)|_(.)|\*(.)/g, (m, q, e, u, st) => { if (st != null) return ''; lit.push(q ?? e ?? ' '); return String.fromCharCode(0xE000 + lit.length - 1); });
  const pct = (s.match(/%/g) || []).length; let x = Math.abs(v) * Math.pow(100, pct);
  const back = (t) => t.replace(/[\uE000-\uE0FF]/g, (m) => lit[m.charCodeAt(0) - 0xE000]);
  if (/General/i.test(s)) return back(s.replace(/General/i, general(Math.abs(v)))); // (the minus sign is put in front by formatValue)
  const first = s.search(/[0#?]/); if (first < 0) return back(s);
  let last = -1; for (let i = s.length - 1; i >= 0; i--) if (/[0#?]/.test(s[i])) { last = i; break; }
  { const m = /^\s*\/\s*\d+/.exec(s.slice(last + 1)) || /\/\s*[1-9]\d*$/.exec(s.slice(0, last + 1)) && /^\d+/.exec(s.slice(last + 1)); if (m) last += m[0].length; } // ("# ??/16", "# ?/8": the 16 is part of it – 1.375 came out as " 1/16")
  const lead = first > 0 && s[first - 1] === '.' ? 1 : 0; // (".000": the point too – 0.375 came out as ".000")
  let pre = s.slice(0, first - lead), num = s.slice(first - lead, last + 1), post = s.slice(last + 1);
  // a decimal point right after the last placeholder ("0." or "#,##0.") belongs to the number
  // scientific
  const ei = num.search(/[eE][+-]/);
  if (ei >= 0) {
    const mant = num.slice(0, ei), exp = num.slice(ei + 2), sign = num[ei + 1];
    const md = (mant.split('.')[1] || '').replace(/[^0#?]/g, '').length, intN = (mant.split('.')[0] || '').replace(/[^0#?]/g, '').length || 1;
    let e = x === 0 ? 0 : Math.floor(Math.log10(x)); if (intN > 1) e = Math.floor(e / intN) * intN; // engineering ("##0.0E+0")
    let m = x / Math.pow(10, e); m = roundTo(m, md); if (m >= Math.pow(10, intN)) { m /= 10; e += 1; }
    const es = String(Math.abs(e)).padStart(exp.replace(/[^0]/g, '').length || 1, '0');
    return back(pre + m.toFixed(md) + 'E' + (e < 0 ? '-' : sign === '+' ? '+' : '') + es + post);
  }
  // fractions
  const sl = num.indexOf('/');
  if (sl >= 0) {
    const den = num.slice(sl + 1), fixed = /^\d+$/.test(den.trim()) ? +den.trim() : 0, maxDen = fixed || Math.pow(10, den.replace(/[^0#?]/g, '').length) - 1;
    const left = num.slice(0, sl), parts = left.trim().split(/\s+/), hasInt = parts.length > 1;
    let ip = hasInt ? Math.floor(x) : 0, fr = hasInt ? x - ip : x;
    let [n, d] = fraction(fr, maxDen, fixed); if (d && n === d && hasInt) { ip += 1; n = 0; }
    const intS = hasInt ? (ip ? String(ip) : '') : '';
    const fracS = n === 0 && hasInt ? '' : `${n}/${d}`;
    return back(pre + [intS, fracS].filter(Boolean).join(' ') + (!intS && !fracS ? '0' : '') + post);
  }
  // commas right after the last digit place scale by 1000 each ("#,##0,," → millions)
  const sc = /^,+/.exec(post); if (sc) { x /= Math.pow(1000, sc[0].length); post = post.slice(sc[0].length); }
  const [ipat0, fpat = null] = num.split('.');
  let ipat = ipat0;
  const group = /[0#?],[0#?]/.test(ipat); if (group) ipat = ipat.replace(/,/g, '');
  const fd = fpat == null ? 0 : fpat.replace(/[^0#?]/g, '').length;
  let str = roundTo(x, fd).toFixed(fd); if (+str === 0) str = (0).toFixed(fd);
  let [is, fs = ''] = str.split('.');
  if (is === '0') is = '';
  let intOut;
  if (group) { const minZ = (ipat.match(/0/g) || []).length; let d = is.padStart(minZ, '0'); d = d.replace(/\B(?=(\d{3})+(?!\d))/g, ','); intOut = ipat.replace(/[0#?]+/, '\u0003').replace(/[0#?]/g, '').replace('\u0003', d); }
  else intOut = /[0#?]/.test(ipat) ? fillInt(is, ipat) : ipat + is; // (".000" with 1.375: Excel still shows the 1)
  let fracOut = '';
  if (fpat != null) {
    let k = 0, digs = '';
    const fp = [...fpat], lastReq = Math.max(-1, ...fp.map((c, i) => c === '0' || c === '?' ? i : -1));
    // drop trailing zeros that only '#' asked for
    let trimmed = fs; while (trimmed.length && trimmed.endsWith('0') && fp.filter(c => /[0#?]/.test(c))[trimmed.length - 1] === '#') trimmed = trimmed.slice(0, -1);
    for (let i = 0; i < fp.length; i++) { const c = fp[i]; if (/[0#?]/.test(c)) { const dch = trimmed[k++]; digs += dch ?? (c === '0' ? '0' : c === '?' ? ' ' : ''); } else digs += c; }
    void lastReq;
    fracOut = '.' + digs;
  }
  return back(pre + intOut + fracOut + post);
}
function fmtDate(v, sec, d1904) {
  const lit = [];
  let s = sec.replace(/"([^"]*)"|\\(.)|_(.)|\*(.)/g, (m, q, e, u, st) => { if (st != null) return ''; lit.push(q ?? e ?? ' '); return String.fromCharCode(0xE000 + lit.length - 1); });
  const d = serialDate(v, d1904);
  let Y = d.getUTCFullYear(), Mo = d.getUTCMonth(), D = d.getUTCDate(), W = d.getUTCDay();
  if (!d1904 && Math.floor(v) === 60) { Y = 1900; Mo = 1; D = 29; W = 3; } // Excel's 29 Feb 1900
  let h = d.getUTCHours(), mi = d.getUTCMinutes(), sc = d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;
  const ampm = /AM\/PM|A\/P/i.test(s);
  const totalSec = v * 86400;
  const toks = s.match(/\[h+\]|\[m+\]|\[s+\]|yyyy|yy|y|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|am\/pm|A\/P|a\/p|\.0+|./gi) || [];
  // m after h or before s is minutes
  const isMin = (i) => { for (let j = i - 1; j >= 0; j--) { const t = toks[j].toLowerCase(); if (/^h|^\[h/.test(t)) return true; if (/^[ymd]/.test(t) || /^s/.test(t)) break; } for (let j = i + 1; j < toks.length; j++) { const t = toks[j].toLowerCase(); if (/^s|^\[s/.test(t)) return true; if (/^[ymdh]/.test(t)) break; } return false; };
  const fracDigits = (toks.find(t => /^\.0+$/.test(t)) || '').length - 1;
  if (fracDigits > 0) sc = Math.round(sc * Math.pow(10, fracDigits)) / Math.pow(10, fracDigits); else sc = Math.round(sc);
  if (sc >= 60) { sc -= 60; mi += 1; if (mi >= 60) { mi -= 60; h += 1; } }
  const p2 = (n) => String(n).padStart(2, '0');
  let out = '';
  toks.forEach((t, i) => {
    const l = t.toLowerCase();
    if (/^\[h+\]$/.test(l)) out += String(Math.floor(totalSec / 3600 + 1e-9)).padStart(l.length - 2, '0');
    else if (/^\[m+\]$/.test(l)) out += String(Math.floor(totalSec / 60 + 1e-9)).padStart(l.length - 2, '0');
    else if (/^\[s+\]$/.test(l)) out += String(Math.round(totalSec)).padStart(l.length - 2, '0');
    else if (l === 'yyyy' || l === 'yyy') out += Y; else if (l === 'yy' || l === 'y') out += p2(Y % 100);
    else if (/^m+$/.test(l)) {
      if (l.length <= 2 && isMin(i)) out += l.length === 2 ? p2(mi) : mi;
      else out += l === 'mmmmm' ? MONTHS[Mo][0] : l === 'mmmm' ? MONTHS[Mo] : l === 'mmm' ? MONTHS[Mo].slice(0, 3) : l === 'mm' ? p2(Mo + 1) : Mo + 1;
    } else if (/^d+$/.test(l)) out += l.length >= 4 ? DAYS[W] : l === 'ddd' ? DAYS[W].slice(0, 3) : l === 'dd' ? p2(D) : D;
    else if (/^h+$/.test(l)) { const hh = ampm ? (h % 12 || 12) : h; out += l.length >= 2 ? p2(hh) : hh; }
    else if (/^s+$/.test(l)) out += l.length >= 2 ? p2(Math.floor(sc)) : Math.floor(sc);
    else if (/^\.0+$/.test(l)) out += (sc % 1).toFixed(l.length - 1).slice(1);
    else if (l === 'am/pm') out += h < 12 ? 'AM' : 'PM'; else if (l === 'a/p') out += h < 12 ? 'A' : 'P';
    else out += t;
  });
  return out.replace(/[\uE000-\uE0FF]/g, (m) => lit[m.charCodeAt(0) - 0xE000]);
}
const isDateFmt = (sec) => { const s = sec.replace(/"[^"]*"|\\.|\[(?!h\]|hh\]|m\]|mm\]|s\]|ss\])[^\]]*\]/gi, ''); return /[ydhs]|AM\/PM|A\/P/i.test(s) || (/m/i.test(s) && !/[0#?]/.test(s)); };
// value + format code → { text, color }
export function formatValue(v, code, d1904 = false) {
  code = code || 'General';
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE' };
  if (typeof v === 'string') {
    const secs = splitSections(code), t = secs[3] ?? (secs.length === 1 && /@/.test(secs[0]) ? secs[0] : null);
    if (t == null) return { text: v };
    const color = /\[(Black|Red|Green|Blue|Yellow|Magenta|Cyan|White)\]/i.exec(t)?.[1];
    const body = t.replace(/\[[^\]]*\]/g, '').replace(/"([^"]*)"|\\(.)|_(.)|\*(.)/g, (m, q, e, u, st) => st != null ? '' : (q ?? e ?? ' '));
    return { text: body.includes('@') ? body.replace(/@/g, v) : v, color: color && COLORS[color.toLowerCase()] };
  }
  if (typeof v !== 'number' || !isFinite(v)) return { text: v == null ? '' : String(v) };
  if (/^general$/i.test(code.trim())) return { text: general(v) };
  let secs = splitSections(code);
  // conditions ([>=100]) pick the section; otherwise positive / negative / zero
  const cond = (sec) => /\[(<=|>=|<>|<|>|=)\s*(-?[\d.]+)\]/.exec(sec);
  let sec, neg = false;
  if (secs.some(cond)) {
    const test = (sec) => { const c = cond(sec); if (!c) return null; const n = +c[2]; return { '<': v < n, '>': v > n, '=': v === n, '<=': v <= n, '>=': v >= n, '<>': v !== n }[c[1]]; };
    sec = secs.find(s => test(s) === true) ?? secs.find(s => test(s) === null && !/@/.test(s)) ?? secs[0];
    neg = v < 0 && !cond(sec) ? false : false;
  } else if (secs.length === 1 || (secs.length >= 2 && v > 0) || (secs.length === 2 && v === 0)) sec = secs[0];
  else if (v < 0) { sec = secs[1] ?? secs[0]; neg = true; }
  else sec = secs[2] ?? secs[0];
  if (sec === undefined || /^\s*$/.test(sec) && secs.length > 1) return { text: '' };
  const color = /\[(Black|Red|Green|Blue|Yellow|Magenta|Cyan|White)\]/i.exec(sec)?.[1];
  let body = sec.replace(/\[\$([^\]-]*)(-[^\]]*)?\]/g, (m, sym) => sym ? `"${sym}"` : '').replace(/\[(Black|Red|Green|Blue|Yellow|Magenta|Cyan|White|Color\s*\d+)\]/gi, '').replace(/\[(<=|>=|<>|<|>|=)[^\]]*\]/g, '');
  let text;
  if (isDateFmt(body)) text = (v < 0 ? '' : fmtDate(v, body.replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, ''), d1904)) || '#######';
  else {
    body = body.replace(/\[[^\]]*\]/g, '');
    text = fmtNumberSection(v, body, neg);
    // one section for everything: a negative number gets its minus sign
    if (v < 0 && !neg && (secs.length === 1 || secs.some(cond) && !/^<=?0(\.0*)?$/.test((cond(sec) || []).slice(1).join(''))) && /[0-9]/.test(text) && +text.replace(/[^0-9.]/g, '') !== 0) text = '-' + text;
  }
  return { text, color: color && COLORS[color.toLowerCase()] };
}

// ---------- colours ----------
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
function tint(hex, t) {
  if (!t) return hex;
  let [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0, l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  l = t < 0 ? l * (1 + t) : l * (1 - t) + t;
  const f = (p, q, x) => { if (x < 0) x += 1; if (x > 1) x -= 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  if (!s) r = g = b = l; else { const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
  return [r, g, b].map(x => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const hexRgb = (h) => PL.rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);

// ---------- reading the workbook ----------
const unX = (t) => t.replace(/_x([0-9A-F]{4})_/gi, (_, h) => { const c = parseInt(h, 16); return c === 13 ? '' : String.fromCharCode(c); }); // (Excel writes a control sign in a text as _x000D_)
const kids = (n, name) => n ? [...n.children].filter(c => !name || c.localName === name) : [];
const kid = (n, name) => n ? [...n.children].find(c => c.localName === name) || null : null;
const colIdx = (s) => s.replace(/[^A-Z]/gi, '').toUpperCase().split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const refRC = (ref) => { const m = /\$?([A-Z]+)\$?(\d+)/i.exec(ref); return m ? [+m[2] - 1, colIdx(m[1])] : null; };
const rangeOf = (s) => { const [a, b] = s.replace(/\$/g, '').split(':'); const p = refRC(a), q = refRC(b || a); return p && q ? { r0: Math.min(p[0], q[0]), c0: Math.min(p[1], q[1]), r1: Math.max(p[0], q[0]), c1: Math.max(p[1], q[1]) } : null; };

// the print area: one range, several (each on pages of its own, as Excel prints them), whole columns ($A:$F) or whole rows
const areasOf = (ref, maxR, maxC) => {
  const list = [...String(ref || '').matchAll(/!\$?([A-Z]{1,3})?\$?(\d+)?(?::\$?([A-Z]{1,3})?\$?(\d+)?)?(?=,|$)/gi)].map(m => { const c0 = m[1] ? colIdx(m[1]) : 0, r0 = m[2] ? +m[2] - 1 : 0, c1 = m[3] ? colIdx(m[3]) : m[1] ? c0 : maxC, r1 = m[4] ? +m[4] - 1 : m[2] ? r0 : maxR; return m[1] || m[2] ? { r0, c0, r1, c1 } : null; }).filter(Boolean);
  return { area: list[0] || null, areas: list };
};
export async function readWorkbook(bytes) {
  let z;
  try { z = await readZip(bytes); } catch (e) { throw /password/.test(e?.message) ? e : new Error('this is not an Excel (.xlsx) file'); }
  const dp = new DOMParser(), dec = new TextDecoder();
  const xml = async (n) => { const g = z.get(n); return g ? dp.parseFromString(dec.decode(await g()), 'application/xml') : null; };
  const rels = async (part) => { const i = part.lastIndexOf('/'), p = part.slice(0, i) + '/_rels/' + part.slice(i + 1) + '.rels'; const x = await xml(p); const m = new Map(); if (x) for (const r of x.getElementsByTagName('Relationship')) m.set(r.getAttribute('Id'), { target: r.getAttribute('Target'), type: r.getAttribute('Type') || '' }); return m; };
  const wb = await xml('xl/workbook.xml'); if (!wb) throw new Error('this is not an Excel (.xlsx) file');
  const d1904 = /^(1|true)$/.test(wb.getElementsByTagNameNS('*', 'workbookPr')[0]?.getAttribute('date1904') || '');
  // theme colours
  const theme = []; const th = await xml('xl/theme/theme1.xml');
  if (th) { const cs = th.getElementsByTagNameNS('*', 'clrScheme')[0]; for (const c of kids(cs)) { const s = kid(c, 'srgbClr')?.getAttribute('val') || kid(c, 'sysClr')?.getAttribute('lastClr'); theme.push(s || '000000'); } }
  const TH = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11]; // Excel's theme index → clrScheme order (lt1, dk1, lt2, dk2 …)
  const color = (n, def) => {
    if (!n) return def;
    if (n.getAttribute('auto') === '1') return def;
    let h = n.getAttribute('rgb'); if (h) h = h.slice(-6);
    else if (n.hasAttribute('theme')) h = theme[TH[+n.getAttribute('theme')]] || null;
    else if (n.hasAttribute('indexed')) { const i = +n.getAttribute('indexed'); h = i === 64 ? def : i === 65 ? 'FFFFFF' : INDEXED[i] || null; }
    if (!h) return def;
    return tint(h.toUpperCase(), +(n.getAttribute('tint') || 0));
  };
  // shared strings (rich text joined)
  const shared = []; const ss = await xml('xl/sharedStrings.xml');
  if (ss) for (const si of kids(ss.documentElement, 'si')) shared.push([...si.getElementsByTagNameNS('*', 't')].filter(t => t.parentNode.localName !== 'rPh').map(t => unX(t.textContent)).join(''));
  // styles
  const st = await xml('xl/styles.xml'), sx = st?.documentElement;
  const numFmts = new Map(); for (const f of kids(kid(sx, 'numFmts'), 'numFmt')) numFmts.set(+f.getAttribute('numFmtId'), f.getAttribute('formatCode'));
  const fonts = kids(kid(sx, 'fonts'), 'font').map(f => ({ name: kid(f, 'name')?.getAttribute('val') || 'Calibri', size: +(kid(f, 'sz')?.getAttribute('val') || 11), bold: !!kid(f, 'b') && kid(f, 'b').getAttribute('val') !== '0', italic: !!kid(f, 'i') && kid(f, 'i').getAttribute('val') !== '0', underline: !!kid(f, 'u') && kid(f, 'u').getAttribute('val') !== 'none', strike: !!kid(f, 'strike') && kid(f, 'strike').getAttribute('val') !== '0', color: color(kid(f, 'color'), '000000') }));
  const fills = kids(kid(sx, 'fills'), 'fill').map(f => { const p = kid(f, 'patternFill'); if (p && p.getAttribute('patternType') && p.getAttribute('patternType') !== 'none') return color(kid(p, 'fgColor'), p.getAttribute('patternType') === 'solid' ? null : 'C0C0C0'); const g = kid(f, 'gradientFill'); if (g) return color(kid(kids(g, 'stop')[0], 'color'), null); return null; });
  const borders = kids(kid(sx, 'borders'), 'border').map(b => Object.fromEntries(['left', 'right', 'top', 'bottom'].map(s => { const e = kid(b, s) || kid(b, s === 'left' ? 'start' : s === 'right' ? 'end' : ''); const style = e?.getAttribute('style'); return [s, style ? { style, color: color(kid(e, 'color'), '000000') } : null]; })));
  const xfs = kids(kid(sx, 'cellXfs'), 'xf').map(x => { const a = kid(x, 'alignment'); const id = +(x.getAttribute('numFmtId') || 0); return { fmt: numFmts.get(id) ?? BUILTIN[id] ?? 'General', font: fonts[+(x.getAttribute('fontId') || 0)] || fonts[0], fill: fills[+(x.getAttribute('fillId') || 0)] || null, border: borders[+(x.getAttribute('borderId') || 0)] || {}, h: a?.getAttribute('horizontal') || 'general', v: a?.getAttribute('vertical') || 'bottom', wrap: a?.getAttribute('wrapText') === '1' || a?.getAttribute('wrapText') === 'true', indent: +(a?.getAttribute('indent') || 0), rot: +(a?.getAttribute('textRotation') || 0), shrink: a?.getAttribute('shrinkToFit') === '1' }; });
  if (!xfs.length) xfs.push({ fmt: 'General', font: fonts[0] || { name: 'Calibri', size: 11, color: '000000' }, fill: null, border: {}, h: 'general', v: 'bottom', wrap: false, indent: 0, rot: 0 });
  const dxfs = kids(kid(sx, 'dxfs'), 'dxf').map(d => { const f = kid(d, 'font'), p = kid(kid(d, 'fill'), 'patternFill'), is = (n) => { const e = kid(f, n); return e ? e.getAttribute('val') !== '0' : undefined; }; return { fill: p ? color(kid(p, 'bgColor') || kid(p, 'fgColor'), null) : null, color: kid(f, 'color') ? color(kid(f, 'color'), '000000') : null, bold: is('b'), italic: is('i'), strike: is('strike') }; });
  const defFont = fonts[0] || { name: 'Calibri', size: 11, color: '000000' };
  // defined names: print areas and title rows
  const names = [...wb.getElementsByTagNameNS('*', 'definedName')].map(n => ({ name: n.getAttribute('name'), sheet: n.hasAttribute('localSheetId') ? +n.getAttribute('localSheetId') : null, ref: n.textContent }));
  const wbRels = await rels('xl/workbook.xml');
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', path = (from, to) => new URL(to, 'http://x/' + from).pathname.slice(1);
  // a sheet's pictures: where each begins (column and row, and how far into them, in points) and its size; the rest of the drawing is counted
  const drawingOf = async (part) => {
    const x = await xml(part), pics = [], left = { chart: 0, shape: 0, pic: 0 }; if (!x) return { pics, left }; const dr = await rels(part), pt = (v) => (+v || 0) / 12700;
    for (const a of kids(x.documentElement)) {
      const pic = kid(a, 'pic'); if (!pic) { if (/Anchor$/.test(a.localName)) kid(a, 'graphicFrame') ? left.chart++ : left.shape++; else if (a.localName === 'AlternateContent') left.shape++; continue; }
      const blip = pic.getElementsByTagNameNS('*', 'blip')[0], r = dr.get(blip?.getAttribute('r:embed') || blip?.getAttributeNS(REL, 'embed')), get = r && z.get(path(part, r.target)), f = kid(a, 'from'), at = (n) => ({ c: +kid(n, 'col')?.textContent, x: pt(kid(n, 'colOff')?.textContent), r: +kid(n, 'row')?.textContent, y: pt(kid(n, 'rowOff')?.textContent) });
      const xf = pic.getElementsByTagNameNS('*', 'xfrm')[0], e = kid(xf, 'ext') || kid(a, 'ext'), w = pt(e?.getAttribute('cx')), h = pt(e?.getAttribute('cy')), pos = kid(a, 'pos'), sr = pic.getElementsByTagNameNS('*', 'srcRect')[0], cut = ['l', 't', 'r', 'b'].map(k => (+sr?.getAttribute(k) || 0) / 1e5);
      if (!get || !(w > 1 && h > 1) || +(xf?.getAttribute('rot') || 0) % 21600000 || cut.some(v => v < 0) || /\.(emf|wmf|svg)$/i.test(r.target)) { left.pic++; continue; }
      pics.push({ get, name: path(part, r.target), from: f ? at(f) : { c: 0, x: pt(pos?.getAttribute('x')), r: 0, y: pt(pos?.getAttribute('y')) }, w, h, cut });
    }
    return { pics, left };
  };
  // colours by a plain rule: [{ ranges, test(value), look }] in the order they win; anything with a formula, a scale, bars or icons is only noted
  const rulesOf = (root) => {
    const list = []; let other = false; const lit = (t) => { t = (t ?? '').trim(); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? +t : /^"([^"]|"")*"$/.test(t) ? t.slice(1, -1).replace(/""/g, '"') : undefined; };
    const val = (v) => typeof v === 'string' ? v.toLowerCase() : v ?? 0, rank = (v) => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2, cmp = (a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0); // (Excel: a word is more than any number, an empty cell counts as 0)
    for (const cf of kids(root, 'conditionalFormatting')) for (const q of kids(cf, 'cfRule')) {
      const type = q.getAttribute('type'), op = q.getAttribute('operator'), look = dxfs[+q.getAttribute('dxfId')], F = kids(q, 'formula').map(n => lit(n.textContent)), word = q.getAttribute('text')?.toLowerCase(); let test = null;
      if (type === 'cellIs' && F.length && F.every(v => v !== undefined)) { const [a, b] = F.map(val), c = (v) => cmp(val(v), a); test = { lessThan: v => c(v) < 0, lessThanOrEqual: v => c(v) <= 0, greaterThan: v => c(v) > 0, greaterThanOrEqual: v => c(v) >= 0, equal: v => c(v) === 0, notEqual: v => c(v) !== 0, between: v => c(v) >= 0 && cmp(val(v), b) <= 0, notBetween: v => c(v) < 0 || cmp(val(v), b) > 0 }[op]; }
      else if (word) test = { containsText: v => String(v ?? '').toLowerCase().includes(word), notContainsText: v => !String(v ?? '').toLowerCase().includes(word), beginsWith: v => String(v ?? '').toLowerCase().startsWith(word), endsWith: v => String(v ?? '').toLowerCase().endsWith(word) }[type];
      if (!test || !q.hasAttribute('dxfId') || !look) { other = true; continue; }
      list.push({ ranges: (cf.getAttribute('sqref') || '').split(/\s+/).map(rangeOf).filter(Boolean), test, look, stop: /^(1|true)$/.test(q.getAttribute('stopIfTrue') || ''), order: +q.getAttribute('priority') || 0 });
    }
    return { list: list.sort((a, b) => a.order - b.order), other };
  };
  const sheets = [];
  const sheetEls = [...wb.getElementsByTagNameNS('*', 'sheet')];
  for (const [si, s] of sheetEls.entries()) {
    const name = s.getAttribute('name'), state = s.getAttribute('state') || 'visible';
    const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = wbRels.get(rid); if (!rel || !/worksheet/.test(rel.type)) { sheets.push({ name, hidden: state !== 'visible', kind: /chartsheet/.test(rel?.type || '') ? 'chart' : 'other' }); continue; }
    const part = 'xl/' + rel.target.replace(/^\/?xl\//, '');
    const x = await xml(part); if (!x) continue;
    const root = x.documentElement;
    const cells = new Map(); let maxR = -1, maxC = -1;
    const sfp = kid(root, 'sheetFormatPr');
    const defH = +(sfp?.getAttribute('defaultRowHeight') || 15);
    const baseW = +(sfp?.getAttribute('baseColWidth') || 8), defW = +(sfp?.getAttribute('defaultColWidth') || 0) || (Math.ceil((baseW * 7 + 5) / 8) * 8 - 5) / 7 + 0.71; // Excel: base characters + 5 px, rounded up to 8 px (8 → 64 px)
    const cols = []; for (const c of kids(kid(root, 'cols'), 'col')) cols.push({ min: +c.getAttribute('min') - 1, max: +c.getAttribute('max') - 1, width: +(c.getAttribute('width') || defW), hidden: c.getAttribute('hidden') === '1' || c.getAttribute('hidden') === 'true', style: +(c.getAttribute('style') || 0) });
    const rows = new Map(); let noValue = 0;
    for (const row of kids(kid(root, 'sheetData'), 'row')) {
      const r = +row.getAttribute('r') - 1;
      rows.set(r, { ht: row.hasAttribute('ht') ? +row.getAttribute('ht') : null, custom: row.getAttribute('customHeight') === '1', hidden: row.getAttribute('hidden') === '1' || row.getAttribute('hidden') === 'true', style: row.getAttribute('customFormat') === '1' ? +(row.getAttribute('s') || 0) : null });
      let auto = 0;
      for (const c of kids(row, 'c')) {
        const ref = c.getAttribute('r'); const rc = ref ? refRC(ref) : [r, auto]; auto = rc[1] + 1;
        const t = c.getAttribute('t'), vn = kid(c, 'v'), v = vn?.textContent;
        let val = null;
        if (t === 's') val = v != null ? shared[+v] ?? '' : null;
        else if (t === 'inlineStr') val = [...(kid(c, 'is')?.getElementsByTagNameNS('*', 't') || [])].map(x => unX(x.textContent)).join('');
        else if (t === 'str') val = v ?? null;
        else if (t === 'e') val = v ?? '#VALUE!';
        else if (t === 'b') val = v === '1';
        else if (t === 'd') { const dt = Date.parse(v); val = isFinite(dt) ? (dt - Date.UTC(1899, 11, 30)) / 86400000 : v; }
        else if (v != null && v !== '') val = +v;
        if (val == null && kid(c, 'f')) noValue++;
        const xf = +(c.getAttribute('s') || 0);
        cells.set(rc[0] * 16384 + rc[1], { v: val, s: xf, err: t === 'e' });
        const sty = xfs[xf];
        if (val != null && val !== '' || sty?.fill || Object.values(sty?.border || {}).some(Boolean)) { maxR = Math.max(maxR, rc[0]); maxC = Math.max(maxC, rc[1]); }
      }
    }
    const merges = kids(kid(root, 'mergeCells'), 'mergeCell').map(m => rangeOf(m.getAttribute('ref'))).filter(Boolean);
    for (const m of merges) { if (cells.has(m.r0 * 16384 + m.c0)) { maxR = Math.max(maxR, m.r1); maxC = Math.max(maxC, m.c1); } }
    const ps = kid(root, 'pageSetup'), pm = kid(root, 'pageMargins'), po = kid(root, 'printOptions'), spr = kid(root, 'sheetPr');
    const hf = kid(root, 'headerFooter');
    const loc = names.filter(n => n.sheet === si);
    const area = loc.find(n => /_xlnm\.Print_Area/i.test(n.name))?.ref;
    const titles = loc.find(n => /_xlnm\.Print_Titles/i.test(n.name))?.ref;
    let titleRows = null; if (titles) { const m = /\$(\d+):\$(\d+)/.exec(titles); if (m) titleRows = [+m[1] - 1, +m[2] - 1]; }
    const sheetRels = await rels(part);
    const dRel = sheetRels.get(kid(root, 'drawing')?.getAttribute('r:id') || kid(root, 'drawing')?.getAttributeNS(REL, 'id')), drawing = dRel ? await drawingOf(path(part, dRel.target)) : null, dataR = maxR, dataC = maxC;
    for (const p of drawing?.pics || []) { const upTo = (n, rest, size) => { while (n < 16383) { rest -= size(n); if (rest <= 0.5) break; n++; } return n; }; maxC = Math.max(maxC, upTo(p.from.c, p.from.x + p.w, c => { const k = cols.find(q => c >= q.min && c <= q.max); return k?.hidden ? 0 : colPt(k?.width ?? defW); })); maxR = Math.max(maxR, upTo(p.from.r, p.from.y + p.h, r => rows.get(r)?.hidden ? 0 : rows.get(r)?.ht ?? defH)); } // (a picture beside or under the table belongs to the page)
    sheets.push({
      name, hidden: state !== 'visible', kind: 'sheet', cells, rows, cols, merges, maxR, maxC, defH, defW, noValue,
      ...areasOf(area, maxR, maxC), titleRows,
      breaks: kids(kid(root, 'rowBreaks'), 'brk').map(b => +b.getAttribute('id')),
      setup: { orientation: ps?.getAttribute('orientation') || null, paper: +(ps?.getAttribute('paperSize') || 0), scale: +(ps?.getAttribute('scale') || 100), fitW: ps?.hasAttribute('fitToWidth') ? +ps.getAttribute('fitToWidth') : 1, fitH: ps?.hasAttribute('fitToHeight') ? +ps.getAttribute('fitToHeight') : 1, fit: kid(spr, 'pageSetUpPr')?.getAttribute('fitToPage') === '1' || kid(spr, 'pageSetUpPr')?.getAttribute('fitToPage') === 'true', grid: po?.getAttribute('gridLines') === '1' || po?.getAttribute('gridLines') === 'true', hCenter: po?.getAttribute('horizontalCentered') === '1' },
      margins: pm ? { l: +pm.getAttribute('left') * 72, r: +pm.getAttribute('right') * 72, t: +pm.getAttribute('top') * 72, b: +pm.getAttribute('bottom') * 72, h: +pm.getAttribute('header') * 72, f: +pm.getAttribute('footer') * 72 } : { l: 50.4, r: 50.4, t: 54, b: 54, h: 21.6, f: 21.6 },
      header: kid(hf, 'oddHeader')?.textContent || '', footer: kid(hf, 'oddFooter')?.textContent || '', first: /^(1|true)$/.test(hf?.getAttribute('differentFirst') || '') ? [kid(hf, 'firstHeader')?.textContent || '', kid(hf, 'firstFooter')?.textContent || ''] : null, startNo: /^(1|true)$/.test(ps?.getAttribute('useFirstPageNumber') || '') ? +ps.getAttribute('firstPageNumber') : null,
      rules: rulesOf(root), drawing, dataR, dataC,
    });
  }
  return { sheets, xfs, defFont, d1904 };
}
export function csvWorkbook(rows, name) {
  const cells = new Map(); let maxR = -1, maxC = -1;
  rows.forEach((r, i) => r.forEach((v, j) => { if (v === '' || v == null) return; cells.set(i * 16384 + j, { v: String(v), s: 0, num: /^[-+(]?[$€£]?\s?[\d.,]+\)?\s?%?$/.test(String(v).trim()) }); maxR = Math.max(maxR, i); maxC = Math.max(maxC, j); }));
  const font = { name: 'Calibri', size: 11, color: '000000' };
  return { sheets: [{ name, kind: 'sheet', cells, rows: new Map(), cols: [], merges: [], maxR, maxC, defH: 15, defW: 9.14, area: null, titleRows: null, breaks: [], setup: { orientation: null, paper: 0, scale: 100, fitW: 1, fitH: 1, fit: false, grid: true }, margins: { l: 50.4, r: 50.4, t: 54, b: 54, h: 21.6, f: 21.6 }, header: '', footer: '', csv: true }], xfs: [{ fmt: 'General', font, fill: null, border: {}, h: 'general', v: 'bottom', wrap: false, indent: 0 }], defFont: font, d1904: false };
}

// ---------- layout + drawing ----------
const PAPER = { 1: [612, 792], 5: [612, 1008], 8: [842, 1191], 9: [595, 842], 11: [420, 595], 3: [792, 1224] };
const colPt = (w) => Math.trunc(((256 * w + Math.trunc(128 / 7)) / 256) * 7) * 0.75; // Excel: characters → pixels (Calibri 11) → points
const BW = { hair: 0.25, thin: 0.6, medium: 1.2, thick: 1.8, double: 1.6, dashed: 0.6, dotted: 0.6, mediumDashed: 1.2, dashDot: 0.6, mediumDashDot: 1.2, dashDotDot: 0.6, mediumDashDotDot: 1.2, slantDashDot: 1.2 };
const DASH = { dashed: [3, 2], mediumDashed: [4, 2], dotted: [0.8, 1.2], dashDot: [3, 1.5, 1, 1.5], mediumDashDot: [4, 2, 1.2, 2], dashDotDot: [3, 1.2, 1, 1.2, 1, 1.2], mediumDashDotDot: [4, 1.5, 1.2, 1.5, 1.2, 1.5], slantDashDot: [4, 1.5, 1.2, 1.5], hair: [0.6, 0.9] };

function hfText(code, ctx) {
  // &L &C &R parts; &P page, &N pages, &A sheet, &F file, &D date, &T time; font / size codes dropped
  const parts = { L: '', C: '', R: '' }; let cur = 'C';
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c !== '&') { parts[cur] += c; continue; }
    const n = code[i + 1]; i++;
    if (n === 'L' || n === 'C' || n === 'R') cur = n;
    else if (n === 'P') parts[cur] += ctx.page; else if (n === 'N') parts[cur] += ctx.pages;
    else if (n === 'A') parts[cur] += ctx.sheet; else if (n === 'F') parts[cur] += ctx.file; else if (n === 'Z') { /* path */ }
    else if (n === 'D') parts[cur] += ctx.date; else if (n === 'T') parts[cur] += ctx.time;
    else if (n === '&') parts[cur] += '&';
    else if (n === '"') { const e = code.indexOf('"', i + 1); i = e < 0 ? code.length : e; }
    else if (/\d/.test(n)) { while (/\d/.test(code[i + 1])) i++; }
    else if (n === 'K') i += 6; // colour
    // &B &I &U &S &E &X &Y &G: styles / picture, dropped
  }
  return parts;
}

export async function xlsxToPdf(bytes, { name = 'Workbook', csv = null, onProgress, grid = 'auto', fit = 'width', titleFirst = 'auto', autofit = true } = {}) {
  const warnings = []; const warn = (m) => { if (!warnings.includes(m)) warnings.push(m); };
  const W = csv ? csvWorkbook(csv, name) : await readWorkbook(bytes);
  const doc = await PL.PDFDocument.create(); doc.registerFontkit(await fontkit());
  const cache = new Map(); cache.warn = warn;
  const famCache = new Map();
  const styleOf = (f, scale) => { if (!famCache.has(f.name)) famCache.set(f.name, identifyFont(f.name, {}, '').family); return { family: famCache.get(f.name), bold: !!f.bold, italic: !!f.italic, size: f.size * scale }; };
  const runsCache = new Map();
  const runs = async (f, text) => { const k = f.name + '|' + (f.bold ? 1 : 0) + (f.italic ? 1 : 0) + '|' + text; if (!runsCache.has(k)) { const rr = await textRunsFor(doc, cache, styleOf(f, 1), text); runsCache.set(k, rr.map(r => ({ text: r.text, font: r.font, w1: r.font.widthOfTextAtSize(r.text, 1) }))); } return runsCache.get(k); };
  const widthOf = async (f, text, size) => { let w = 0; for (const r of await runs(f, text)) w += r.w1 * size; return w; };
  const now = new Date(), dateS = now.toLocaleDateString(), timeS = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const report = [];
  const visible = W.sheets.filter(s => !s.hidden);
  for (const s of W.sheets) if (!s.hidden && s.kind === 'chart') warn(`“${s.name}” is a chart sheet; charts are not drawn.`);
  const sheets = visible.filter(s => s.kind === 'sheet').flatMap(s => s.areas?.length > 1 ? s.areas.map(area => ({ ...s, area })) : [s]);
  if (!sheets.length) throw new Error('the workbook has no visible worksheets');
  let total = 0; const later = [], pictures = new Map();
  for (const [sIdx, sh] of sheets.entries()) {
    onProgress?.(`Laying out “${sh.name}” (${sIdx + 1} of ${sheets.length})…`);
    { const l = sh.drawing?.left, some = (n, w) => n ? `${n} ${w}${n > 1 ? 's' : ''}` : '', t = l ? [some(l.chart, 'chart'), some(l.shape, 'shape'), some(l.pic, 'picture')].filter(Boolean) : []; if (t.length) warn(`On “${sh.name}”, ${t.join(' and ')} ${l.chart + l.shape + l.pic > 1 ? 'are' : 'is'} not drawn.`); }
    if (sh.rules?.other) warn(`On “${sh.name}”, colours set by a formula, a colour scale, data bars or icons are left out.`);
    if (sh.noValue) warn(`${sh.noValue} formula${sh.noValue > 1 ? 's' : ''} on “${sh.name}” had no saved result and show${sh.noValue > 1 ? '' : 's'} empty (open and save the file in Excel to fill them in).`);
    if (sh.maxR < 0) { report.push({ name: sh.name, pages: 0, empty: true }); continue; }
    const rg = sh.area || { r0: 0, c0: 0, r1: sh.maxR, c1: sh.maxC };
    if (rg.r1 - rg.r0 > 60000) throw new Error(`“${sh.name}” has more than 60,000 rows — too many to lay out on a phone`);
    const cell = (r, c) => sh.cells.get(r * 16384 + c);
    const xfOf = (r, c) => { const x = cell(r, c); if (x) return W.xfs[x.s] || W.xfs[0]; const rr = sh.rows.get(r); if (rr?.style != null) return W.xfs[rr.style] || W.xfs[0]; const col = sh.cols.find(k => c >= k.min && c <= k.max); return col?.style ? W.xfs[col.style] || W.xfs[0] : W.xfs[0]; };
    // a cell's look with the rules' colours on it (a rule that comes first wins, detail by detail)
    const lookOf = (r, c) => {
      const xf = xfOf(r, c), hits = []; if (sh.rules?.list.length) for (const q of sh.rules.list) if (q.ranges.some(g => r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1) && q.test(cell(r, c)?.v)) { hits.push(q.look); if (q.stop) break; }
      if (!hits.length) return xf; const of = (k) => hits.find(h => h[k] != null)?.[k]; return { ...xf, fill: of('fill') || xf.fill, font: { ...xf.font, color: of('color') || xf.font.color, bold: of('bold') ?? xf.font.bold, italic: of('italic') ?? xf.font.italic, strike: of('strike') ?? xf.font.strike } };
    };
    // columns and rows actually printed
    const colsUsed = [], colW = [];
    for (let c = rg.c0; c <= rg.c1; c++) { const k = sh.cols.find(x => c >= x.min && c <= x.max); if (k?.hidden) continue; colsUsed.push(c); colW.push(k ? colPt(k.width) : colPt(sh.defW)); }
    const rowsUsed = [], rowH = [];
    // merged areas: top-left → area; covered cells → owner
    const mergeAt = new Map(), covered = new Map();
    for (const m of sh.merges) { mergeAt.set(m.r0 * 16384 + m.c0, m); for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) if (r !== m.r0 || c !== m.c0) covered.set(r * 16384 + c, m); }
    // columns fitted to what is in them (2.44.7): a column narrower than its words or numbers is widened (a header cut to
    // "Characteri", a number losing its decimals or turned to ####) – text that may run on into an empty cell beside it
    // is left as Excel shows it; a widening stops at about a third of a page; the page then scales to fit as before
    let widened = 0;
    if (autofit) {
      const need = colW.map(() => 0);
      for (let r = rg.r0; r <= rg.r1; r++) {
        if (sh.rows.get(r)?.hidden) continue;
        for (let ci = 0; ci < colsUsed.length; ci++) {
          const c = colsUsed[ci], x = cell(r, c); if (!x || x.v == null || x.v === '') continue;
          if (covered.has(r * 16384 + c) || mergeAt.has(r * 16384 + c)) continue;
          const xf = W.xfs[x.s] || W.xfs[0]; if (xf.wrap) continue; if (xf.rot && xf.rot !== 255) { need[ci] = Math.max(need[ci], xf.font.size * 1.3 + 2); continue; }
          let { text } = x.err ? { text: String(x.v) } : formatValue(x.v, xf.fmt, W.d1904); text = String(text ?? '').replace(/\s*\r?\n/g, ' '); if (!text) continue;
          const isNum = (typeof x.v === 'number' || x.num) && !x.err;
          if (!isNum) { // (text with an empty cell to run on into needs no room of its own)
            const h = xf.h === 'general' ? 'left' : xf.h, nb = h === 'right' ? colsUsed[ci - 1] : colsUsed[ci + 1], y = nb != null ? cell(r, nb) : null;
            if ((h === 'left' || h === 'right') && nb != null && (!y || y.v == null || y.v === '')) continue;
            if (ci === colsUsed.length - 1 && h !== 'right' && !xf.border.right) continue; // (the last column runs on past the table, unless a line closes it)
          }
          const w = await widthOf(xf.font, text, xf.font.size) + 2 * (1.5 + xf.indent * 9 * 0.75) + 3;
          if (w > need[ci]) need[ci] = w;
        }
      }
      for (let ci = 0; ci < colW.length; ci++) if (need[ci] > colW[ci] * 1.07 + 0.5) { colW[ci] = Math.min(Math.max(colW[ci], 260), need[ci]); widened++; }
    }
    for (let r = rg.r0; r <= rg.r1; r++) {
      const ri = sh.rows.get(r); if (ri?.hidden) continue;
      let h = ri?.ht ?? sh.defH;
      if (ri?.ht == null) {
        // no stored height: grow for bigger fonts and wrapped text
        for (let ci = 0; ci < colsUsed.length; ci++) {
          const c = colsUsed[ci], x = cell(r, c); if (!x || x.v == null || x.v === '') continue; if (covered.has(r * 16384 + c)) continue;
          const xf = W.xfs[x.s] || W.xfs[0];
          h = Math.max(h, xf.font.size * 1.33); if (xf.rot && xf.rot !== 255) h = Math.max(h, Math.abs(Math.sin((xf.rot > 90 ? 90 - xf.rot : xf.rot) * Math.PI / 180)) * await widthOf(xf.font, String(formatValue(x.v, xf.fmt, W.d1904).text), xf.font.size) + 6);
          if (xf.wrap && typeof x.v === 'string') { const lines = await wrapLines(widthOf, xf.font, String(x.v), xf.font.size, colW[ci] - 4); h = Math.max(h, lines.length * xf.font.size * 1.22 + 3); }
        }
      }
      rowsUsed.push(r); rowH.push(h);
    }
    if (!rowsUsed.length || !colsUsed.length) { report.push({ name: sh.name, pages: 0, empty: true }); continue; }
    // gridlines: as the file says; a sheet with no borders and no fills at all gets them (a bare list is unreadable without)
    let anyBorder = false;
    for (const [, x] of sh.cells) { const xf = W.xfs[x.s]; if (xf && (xf.fill || Object.values(xf.border).some(Boolean))) { anyBorder = true; break; } }
    const showGrid = grid === 'on' ? true : grid === 'off' ? false : (sh.setup.grid || !anyBorder);
    // the page
    let [PW, PH] = PAPER[sh.setup.paper] || [612, 792];
    const M = sh.margins;
    // text that runs on past the last column (a title over a narrow table, a long remark at the end of a row): its room belongs to the page (it was cut off at the table's edge)
    let runOn = 0;
    if (!sh.area) {
      const at = [0]; for (const w of colW) at.push(at.at(-1) + w);
      for (const r of rowsUsed) {
        let ci = colsUsed.length - 1; while (ci >= 0) { const x = cell(r, colsUsed[ci]); if (x && x.v != null && x.v !== '' || covered.has(r * 16384 + colsUsed[ci])) break; ci--; }
        const x = ci >= 0 ? cell(r, colsUsed[ci]) : null; if (!x || typeof x.v !== 'string' || x.num || covered.has(r * 16384 + colsUsed[ci]) || mergeAt.has(r * 16384 + colsUsed[ci])) continue;
        const xf = W.xfs[x.s] || W.xfs[0]; if (xf.wrap || !/^(general|left)$/.test(xf.h)) continue;
        runOn = Math.max(runOn, at[ci] + await widthOf(xf.font, String(formatValue(x.v, xf.fmt).text).replace(/\s*\r?\n/g, ' '), xf.font.size) + 6 + xf.indent * 7 - at.at(-1));
      }
    }
    const tabW = colW.reduce((a, b) => a + b, 0); { const most = Math.max(0, 1.6 * ((PAPER[sh.setup.paper] || [612, 792])[1] - sh.margins.l - sh.margins.r) - tabW); if (runOn > most) { runOn = most; warn(`A text on “${sh.name}” is longer than the page is wide; its end is cut off (turn on Wrap text for that cell).`); } }
    const natW = tabW + runOn, natH = rowH.reduce((a, b) => a + b, 0);
    let land = sh.setup.orientation === 'landscape';
    if (!sh.setup.orientation && natW > PW - M.l - M.r + 1) land = true; // wide, no orientation set: turn the page
    if (land) [PW, PH] = [PH, PW];
    const hfH = (sh.header ? M.h : 0);
    const availW = PW - M.l - M.r, availH = PH - M.t - M.b;
    let scale = sh.setup.fit ? 1 : (sh.setup.scale || 100) / 100;
    if (sh.setup.fit) {
      if (sh.setup.fitW >= 1) scale = Math.min(1, availW * sh.setup.fitW / natW);
      if (sh.setup.fitH >= 1) scale = Math.min(scale, availH * sh.setup.fitH / natH);
    } else if (fit === 'width' && natW * scale > availW) scale = Math.max(0.4, availW / natW);
    scale = Math.max(0.1, scale);
    void hfH;
    // column bands (only when even 40% does not fit)
    const bands = []; { let start = 0, w = 0; for (let i = 0; i < colW.length; i++) { if (w + colW[i] * scale > availW + 0.5 && i > start) { bands.push([start, i - 1]); start = i; w = 0; } w += colW[i] * scale; } bands.push([start, colW.length - 1]); }
    // title rows repeated at the top of every page
    let titleIdx = [];
    if (sh.titleRows) titleIdx = rowsUsed.map((r, i) => r >= sh.titleRows[0] && r <= sh.titleRows[1] ? i : -1).filter(i => i >= 0);
    else if (titleFirst === 'on') titleIdx = [0];
    const titleH = titleIdx.reduce((a, i) => a + rowH[i] * scale, 0);
    // row pages: the title rows sit in place on the first page and are repeated above the rest
    const pagesRows = []; { let cur = [], h = 0; const brk = new Set(sh.breaks);
      for (let i = 0; i < rowsUsed.length; i++) {
        const rh = rowH[i] * scale, room = pagesRows.length ? availH - titleH : availH;
        if (cur.length && h + rh > room + 0.01) { pagesRows.push(cur); cur = []; h = 0; }
        cur.push(i); h += rh;
        if (brk.has(rowsUsed[i] + 1) && i < rowsUsed.length - 1) { pagesRows.push(cur); cur = []; h = 0; }
      }
      if (cur.length) pagesRows.push(cur);
    }
    const nPages = pagesRows.length * bands.length;
    if (total + nPages > 2000) throw new Error('the workbook would make more than 2,000 pages');
    const sheetPages = [];
    for (const band of bands) for (const [k, pr] of pagesRows.entries()) sheetPages.push({ band, rows: k > 0 && titleIdx.length ? [...titleIdx.filter(i => !pr.includes(i)), ...pr] : pr, own: pr });
    for (const [pi, P] of sheetPages.entries()) {
      onProgress?.(`Drawing “${sh.name}”: page ${pi + 1} of ${sheetPages.length}…`);
      const page = doc.addPage([PW, PH]);
      const cIdx = []; for (let i = P.band[0]; i <= P.band[1]; i++) cIdx.push(i);
      const xs = [0]; for (const i of cIdx) xs.push(xs[xs.length - 1] + colW[i] * scale);
      const ys = [0]; for (const i of P.rows) ys.push(ys[ys.length - 1] + rowH[i] * scale);
      const left = M.l + (sh.setup.hCenter ? (availW - xs[xs.length - 1]) / 2 : 0), top = PH - M.t;
      const X = (k) => left + xs[k], Y = (k) => top - ys[k];
      const colPos = new Map(cIdx.map((ci, k) => [colsUsed[ci], k])), rowPos = new Map(P.rows.map((ri, k) => [rowsUsed[ri], k]));
      // extent of a cell or of its merged area, within this page
      const boxOf = (r, c) => {
        const m = mergeAt.get(r * 16384 + c);
        const k0 = colPos.get(c), j0 = rowPos.get(r);
        if (!m) return { x0: X(k0), x1: X(k0 + 1), y1: Y(j0), y0: Y(j0 + 1) };
        let k1 = k0, j1 = j0; for (const [cc, k] of colPos) if (cc <= m.c1 && cc >= m.c0) k1 = Math.max(k1, k); for (const [rr, j] of rowPos) if (rr <= m.r1 && rr >= m.r0) j1 = Math.max(j1, j);
        return { x0: X(k0), x1: X(k1 + 1), y1: Y(j0), y0: Y(j1 + 1) };
      };
      // 1) fills
      for (const [j, ri] of P.rows.entries()) for (const [k, ci] of cIdx.entries()) {
        const r = rowsUsed[ri], c = colsUsed[ci]; if (covered.has(r * 16384 + c)) continue;
        const xf = lookOf(r, c); if (!xf.fill) continue;
        const b = mergeAt.has(r * 16384 + c) ? boxOf(r, c) : { x0: X(k), x1: X(k + 1), y1: Y(j), y0: Y(j + 1) };
        page.drawRectangle({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0, color: hexRgb(xf.fill) });
      }
      // 2) gridlines (not inside merged areas)
      if (showGrid) {
        const g = PL.rgb(0.62, 0.62, 0.62), tk = Math.max(0.25, 0.4 * scale);
        const mOf = (r, c) => mergeAt.get(r * 16384 + c) || covered.get(r * 16384 + c) || null;
        for (let j = 0; j <= P.rows.length; j++) for (let k = 0; k < cIdx.length; k++) {
          const c = colsUsed[cIdx[k]]; if (c > (sh.dataC ?? Infinity) || rowsUsed[P.rows[Math.max(0, j - 1)]] > (sh.dataR ?? Infinity)) continue;
          if (j > 0 && j < P.rows.length) { const ma = mOf(rowsUsed[P.rows[j - 1]], c); if (ma && ma === mOf(rowsUsed[P.rows[j]], c)) continue; }
          page.drawLine({ start: { x: X(k), y: Y(j) }, end: { x: X(k + 1), y: Y(j) }, thickness: tk, color: g });
        }
        for (let k = 0; k <= cIdx.length; k++) for (let j = 0; j < P.rows.length; j++) {
          const r = rowsUsed[P.rows[j]]; if (r > (sh.dataR ?? Infinity) || colsUsed[cIdx[Math.max(0, k - 1)]] > (sh.dataC ?? Infinity)) continue;
          if (k > 0 && k < cIdx.length) { const ma = mOf(r, colsUsed[cIdx[k - 1]]); if (ma && ma === mOf(r, colsUsed[cIdx[k]])) continue; }
          page.drawLine({ start: { x: X(k), y: Y(j) }, end: { x: X(k), y: Y(j + 1) }, thickness: tk, color: g });
        }
      }
      // 3) borders
      const edge = (b, x0, y0, x1, y1) => {
        if (!b) return; const w = Math.max(0.25, (BW[b.style] ?? 0.6) * Math.max(scale, 0.6)), col = hexRgb(b.color || '000000');
        if (b.style === 'double') { const dx = y0 === y1 ? 0 : w * 0.6, dy = y0 === y1 ? w * 0.6 : 0; page.drawLine({ start: { x: x0 - dx, y: y0 - dy }, end: { x: x1 - dx, y: y1 - dy }, thickness: w / 3, color: col }); page.drawLine({ start: { x: x0 + dx, y: y0 + dy }, end: { x: x1 + dx, y: y1 + dy }, thickness: w / 3, color: col }); return; }
        page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: w, color: col, ...(DASH[b.style] ? { dashArray: DASH[b.style].map(d => d * Math.max(scale, 0.6)) } : {}) });
      };
      for (const [j, ri] of P.rows.entries()) for (const [k, ci] of cIdx.entries()) {
        const r = rowsUsed[ri], c = colsUsed[ci];
        const own = covered.get(r * 16384 + c);
        const bd = xfOf(r, c).border; if (!bd) continue;
        const x0 = X(k), x1 = X(k + 1), y1 = Y(j), y0 = Y(j + 1);
        // inside a merged area only its outer edges show
        const inM = own || mergeAt.get(r * 16384 + c);
        if (!inM || c === inM.c0) edge(bd.left, x0, y0, x0, y1);
        if (!inM || c === inM.c1) edge(bd.right, x1, y0, x1, y1);
        if (!inM || r === inM.r0) edge(bd.top, x0, y1, x1, y1);
        if (!inM || r === inM.r1) edge(bd.bottom, x0, y0, x1, y0);
      }
      // 4) text
      for (const [j, ri] of P.rows.entries()) for (const [k, ci] of cIdx.entries()) {
        const r = rowsUsed[ri], c = colsUsed[ci];
        if (covered.has(r * 16384 + c)) continue;
        const x = cell(r, c); if (!x || x.v == null || x.v === '') continue;
        const xf = lookOf(r, c), f = xf.font;
        let { text, color } = x.err ? { text: String(x.v) } : formatValue(x.v, xf.fmt, W.d1904);
        text = String(text ?? ''); if (!text) continue;
        const ang = xf.rot === 255 ? 0 : xf.rot > 90 ? 90 - xf.rot : xf.rot;
        if (ang) { // turned words (the heads of narrow columns): along their own line, clipped to nothing – Excel lets them stand over the edge too
          const bb = mergeAt.has(r * 16384 + c) ? boxOf(r, c) : { x0: X(k), x1: X(k + 1), y1: Y(j), y0: Y(j + 1) }, sz = f.size * scale, line = text.replace(/\s*\r?\n/g, ' '), lw = await widthOf(f, line, sz), A = ang * Math.PI / 180, up = Math.abs(ang) === 90, dy = Math.abs(Math.sin(A)) * lw, p2 = 2 * scale;
          let yy = xf.v === 'top' ? bb.y1 - p2 - dy : xf.v === 'center' ? (bb.y0 + bb.y1 - dy) / 2 : bb.y0 + p2; if (ang < 0) yy += dy;
          let xx = up ? (bb.x0 + bb.x1) / 2 + Math.sign(ang) * sz * 0.35 : bb.x0 + p2 + (ang > 0 ? sz * 0.7 * Math.sin(A) : 0);
          for (const rr of await runs(f, line)) { if (rr.text.trim()) page.drawText(rr.text, { x: xx, y: yy, size: sz, font: rr.font, rotate: PL.degrees(ang), color: hexRgb((color || '#' + f.color).replace('#', '').toUpperCase().padStart(6, '0')) }); xx += Math.cos(A) * rr.w1 * sz; yy += Math.sin(A) * rr.w1 * sz; }
          continue;
        }
        const size = f.size * scale, pad = 1.5 * scale + xf.indent * 9 * 0.75 * scale;
        const b = mergeAt.has(r * 16384 + c) ? boxOf(r, c) : { x0: X(k), x1: X(k + 1), y1: Y(j), y0: Y(j + 1) };
        const isNum = (typeof x.v === 'number' || x.num) && !x.err;
        let h = xf.h === 'general' ? (isNum ? 'right' : typeof x.v === 'boolean' || x.err ? 'center' : 'left') : xf.h;
        if (h === 'centerContinuous') h = 'center'; if (h === 'fill' || h === 'distributed') h = h === 'fill' ? 'left' : 'center';
        const cw = b.x1 - b.x0 - 2 * pad;
        let lines = xf.wrap || h === 'justify' ? await wrapLines(widthOf, f, text, size, cw) : [text.replace(/\s*\r?\n/g, ' ')]; // (no wrapping: one line, as in Excel – what stood after the line break was left out)
        let wide = await widthOf(f, lines[0], size);
        // numbers that do not fit: General shows fewer decimals, others ####
        // (Excel's on-screen fonts are hinted a little narrower than the true widths: allow that much)
        const fitW = cw * 1.07 + 0.5;
        if (isNum && !xf.wrap && wide > fitW) {
          if (/^general$/i.test(xf.fmt) && typeof x.v === 'number') { for (let d = 9; d >= 0 && wide > fitW; d--) { const t2 = (+(+x.v).toFixed(d)).toString(); if (/e/.test(t2)) break; lines = [t2]; wide = await widthOf(f, t2, size); } }
          if (wide > fitW) { const hw = await widthOf(f, '#', size); lines = ['#'.repeat(Math.max(1, Math.floor(cw / hw)))]; wide = hw * lines[0].length; }
        }
        // text that does not fit runs on into empty neighbours (left-aligned to the right, right-aligned to the left)
        let cx0 = b.x0, cx1 = b.x1;
        if (!xf.wrap && !isNum && wide > cw && !mergeAt.has(r * 16384 + c)) {
          const empty = (kk) => { if (kk < 0 || kk >= cIdx.length) return false; const cc = colsUsed[cIdx[kk]], y = cell(r, cc); return !(y && y.v != null && y.v !== '') && !covered.has(r * 16384 + cc) && !mergeAt.has(r * 16384 + cc); };
          if (h === 'left' || h === 'center') { let kk = k + 1; for (; empty(kk) && cx1 - cx0 - 2 * pad < wide; kk++) cx1 = X(kk + 1); if (h === 'left' && kk >= cIdx.length && P.band[1] === colW.length - 1) cx1 = Math.min(PW - 6, Math.max(cx1, X(cIdx.length) + runOn * scale)); }
          if (h === 'right' || h === 'center') for (let kk = k - 1; empty(kk) && cx1 - cx0 - 2 * pad < wide; kk--) cx0 = X(kk);
        }
        const lh = size * 1.22, blockH = lines.length * lh;
        const cellH = b.y1 - b.y0;
        let yTop;
        if (xf.v === 'top') yTop = b.y1 - 1.5 * scale;
        else if (xf.v === 'center' || xf.v === 'distributed' || xf.v === 'justify') yTop = b.y0 + (cellH + blockH) / 2;
        else yTop = b.y0 + blockH + 1.5 * scale;
        const col = hexRgb((color || '#' + f.color).replace('#', '').toUpperCase().padStart(6, '0'));
        const clip = wide > cx1 - cx0 - 2 * pad + 0.5 || blockH > cellH + 0.5;
        if (clip) page.pushOperators(PL.pushGraphicsState(), PL.rectangle(cx0, b.y0, cx1 - cx0, cellH), PL.clip(), PL.endPath());
        for (const [li, ln] of lines.entries()) {
          const lw = li === 0 ? wide : await widthOf(f, ln, size);
          const tx = h === 'right' ? cx1 - pad - lw : h === 'center' ? (cx0 + cx1) / 2 - lw / 2 : cx0 + pad;
          const base = yTop - (li + 1) * lh + size * 0.28;
          let xx = tx;
          for (const rr of await runs(f, ln)) { if (rr.text.trim()) page.drawText(rr.text, { x: xx, y: base, size, font: rr.font, color: col }); xx += rr.w1 * size; }
          if (f.underline) page.drawLine({ start: { x: tx, y: base - size * 0.12 }, end: { x: tx + lw, y: base - size * 0.12 }, thickness: Math.max(0.3, size * 0.06), color: col });
          if (f.strike) page.drawLine({ start: { x: tx, y: base + size * 0.3 }, end: { x: tx + lw, y: base + size * 0.3 }, thickness: Math.max(0.3, size * 0.06), color: col });
        }
        if (clip) page.pushOperators(PL.popGraphicsState());
      }
      // 5) pictures: from the corner they hang on, cut at the edge of the printed part; one that runs over a page break goes on on the next page
      for (const p of sh.drawing?.pics || []) {
        const ci = colsUsed.findIndex(c => c >= p.from.c), ri = rowsUsed.findIndex(r => r >= p.from.r); if (ci < 0 || ri < 0) continue;
        const sum = (a, n) => a.slice(0, n).reduce((q, v) => q + v, 0), px = sum(colW, ci) + (colsUsed[ci] === p.from.c ? Math.min(p.from.x, colW[ci]) : 0), py = sum(rowH, ri) + (rowsUsed[ri] === p.from.r ? Math.min(p.from.y, rowH[ri]) : 0);
        const own = P.own, j0 = own[0], x1 = sum(colW, P.band[0]), y1 = sum(rowH, j0), yTop = Y(P.rows.indexOf(j0)), wide = xs[xs.length - 1] / scale + (P.band[1] === colW.length - 1 ? runOn : 0), tall = own.reduce((q, i) => q + rowH[i], 0);
        if (px >= x1 + wide || px + p.w <= x1 || py >= y1 + tall || py + p.h <= y1) continue;
        let im = pictures.get(p.name); if (im === undefined) { const b = await p.get(); im = await (b[0] === 0x89 && b[1] === 0x50 ? doc.embedPng(b) : b[0] === 0xFF && b[1] === 0xD8 ? doc.embedJpg(b) : rasterEmbed(doc, { bytes: b })).catch(() => null); pictures.set(p.name, im); if (!im) warn(`A picture on “${sh.name}” could not be drawn.`); }
        if (!im) continue; const [l, t, r, b] = p.cut, W1 = p.w / (1 - l - r), H1 = p.h / (1 - t - b), at = (x, y) => [left + (x - x1) * scale, yTop - (y - y1) * scale], [ax, ay] = at(Math.max(px, x1), Math.max(py, y1)), [bx, by] = at(Math.min(px + p.w, x1 + wide), Math.min(py + p.h, y1 + tall)), [ix, iy] = at(px - l * W1, py - t * H1);
        page.pushOperators(PL.pushGraphicsState(), PL.rectangle(ax, by, bx - ax, ay - by), PL.clip(), PL.endPath()); page.drawImage(im, { x: ix, y: iy - H1 * scale, width: W1 * scale, height: H1 * scale }); page.pushOperators(PL.popGraphicsState());
      }
      // header / footer
      const base = sh.startNo != null ? sh.startNo - 1 : total, [headT, footT] = sh.first && pi === 0 ? sh.first : [sh.header, sh.footer];
      later.push(async (all) => { // (the count runs on over the sheets, as when Excel prints the whole workbook: the number of all pages is known at the end)
      const ctx = { page: base + pi + 1, pages: all, sheet: sh.name, file: name, date: dateS, time: timeS };
      for (const [code, y] of [[headT, PH - M.h - 8], [footT, M.f]]) {
        if (!code) continue;
        const parts = hfText(code, ctx), f = W.defFont, size = 10;
        for (const [side, t] of Object.entries(parts)) {
          if (!t.trim()) continue;
          const tlines = t.split(/\r?\n/);
          for (const [li, ln] of tlines.entries()) {
            const w = await widthOf(f, ln, size); const x0 = side === 'L' ? M.l : side === 'R' ? PW - M.r - w : PW / 2 - w / 2;
            let xx = x0; const yy = y === M.f ? y + (tlines.length - 1 - li) * size * 1.2 : y - li * size * 1.2;
            for (const rr of await runs(f, ln)) { if (rr.text.trim()) page.drawText(rr.text, { x: xx, y: yy, size, font: rr.font, color: PL.rgb(0, 0, 0) }); xx += rr.w1 * size; }
          }
        }
      }
      });
    }
    total += sheetPages.length;
    report.push({ name: sh.name, pages: sheetPages.length, scale: Math.round(scale * 100), landscape: land, grid: showGrid && !sh.setup.grid, bands: bands.length, widened });
  }
  for (const f of later) await f(total);
  if (!total) throw new Error('the workbook has nothing to print (every sheet is empty)');
  doc.setProducer('PDF Studio (Excel → PDF)'); doc.setTitle(name);
  return { bytes: await doc.save({ useObjectStreams: true }), pages: total, warnings: tidy(warnings), sheets: report };
}
async function wrapLines(widthOf, f, text, size, width) {
  const out = [];
  for (const para of String(text).split(/\r?\n/)) {
    const words = para.split(/(\s+)/); let line = '';
    for (const w of words) {
      const t = line + w;
      if (line && w.trim() && await widthOf(f, t.trimEnd(), size) > width) { out.push(line.trimEnd()); line = w.trimStart(); }
      else line = t;
      // a single word longer than the cell breaks by letters
      while (line && await widthOf(f, line, size) > width && line.length > 1 && !/\s/.test(line)) { let k = line.length - 1; while (k > 1 && await widthOf(f, line.slice(0, k), size) > width) k--; out.push(line.slice(0, k)); line = line.slice(k); }
    }
    out.push(line.trimEnd());
  }
  return out.length ? out : [''];
}

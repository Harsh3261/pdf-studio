// Forms that work something out by themselves (3.13.0). A form's own scripts are never run: the usual ones – sum, product, average, smallest, largest of
// other fields, and how a number, a percentage or a date is written – are read as text and done here. A field with any other script is named, so its
// value is checked by hand (it stayed as it was without a word before).
import { S, srcById } from './state.js?v=3.13.1';

// ---------- reading a script: one call of a known function with plain values ----------
export function parseCall(js) {
  const s = String(js || '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ').trim(), m = /^(AF\w+)\s*\(([\s\S]*)\)\s*;?$/.exec(s); if (!m) return null;
  const t = m[2]; let i = 0; const ws = () => { while (/\s/.test(t[i] || '')) i++; };
  const str = (q) => { let o = ''; for (i++; i < t.length && t[i] !== q; i++) { if (t[i] !== '\\') { o += t[i]; continue; } const c = t[++i]; if (c === 'u') { o += String.fromCharCode(parseInt(t.slice(i + 1, i + 5), 16)); i += 4; } else if (c === 'x') { o += String.fromCharCode(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; } else o += { n: '\n', t: '\t', r: '\r' }[c] ?? c; } if (t[i] !== q) throw 0; i++; return o; };
  const list = (end) => { const out = []; ws(); if (t[i] === end) { i++; return out; } for (;;) { out.push(value()); ws(); if (t[i] === ',') { i++; continue; } if (t[i] === end) { i++; return out; } throw 0; } };
  const value = () => { ws(); if (t[i] === '"' || t[i] === "'") return str(t[i]); if (t[i] === '[') { i++; return list(']'); } const k = /^(?:new\s+)?Array\s*\(/.exec(t.slice(i)); if (k) { i += k[0].length; return list(')'); }
    const w = /^(?:true|false|null|undefined|-?\d+(?:\.\d+)?)(?![\w.])/.exec(t.slice(i)); if (!w) throw 0; i += w[0].length; return /\d/.test(w[0]) ? +w[0] : w[0] === 'true' ? true : w[0] === 'false' ? false : null; };
  try { const args = []; ws(); while (i < t.length) { args.push(value()); ws(); if (i >= t.length) break; if (t[i++] !== ',') return null; } return { fn: m[1], args }; } catch { return null; }
}

// ---------- numbers and dates ----------
// (sep, as the form's own setting: 0 1,234.56 · 1 1234.56 · 2 1.234,56 · 3 1234,56 · 4 1'234.56; none: worked out from what is typed)
export function toNumber(v, sep) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v ?? '').trim(); const neg = /^\(.*\)$/.test(s) || /^[^\d]*-/.test(s); s = s.replace(/[^\d.,]/g, ''); if (!/\d/.test(s)) return null;
  const us = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s), comma = sep === 2 || sep === 3 ? !/^\d+\.\d{1,2}$/.test(s) : /,/.test(s) && !us && (!/\./.test(s) || s.lastIndexOf(',') > s.lastIndexOf('.'));
  s = comma ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = parseFloat(s); return isFinite(n) ? (neg ? -n : n) : null;
}
function digits(n, dec, sep) { const [a, b] = Math.abs(n).toFixed(Math.min(10, Math.max(0, dec | 0))).split('.'), T = { 0: ',', 2: '.', 4: "'" }[sep] || ''; return (T ? a.replace(/\B(?=(\d{3})+$)/g, T) : a) + (b ? (sep === 2 || sep === 3 ? ',' : '.') + b : ''); }
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DATES = ['m/d', 'm/d/yy', 'mm/dd/yy', 'mm/yy', 'd-mmm', 'd-mmm-yy', 'dd-mmm-yy', 'yy-mm-dd', 'mmm-yy', 'mmmm-yy', 'mmm d, yyyy', 'mmmm d, yyyy'];
function toDate(v, f) { // the day typed, read in the order the field writes it; null: not sure, left as typed
  const s = String(v).trim(); let y, m, d; const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else {
    const order = [...f.replace(/[^dmy]/g, ' ').matchAll(/([dmy])\1*/g)].map(x => x[1]), P = s.match(/\d+|\p{L}+/gu) || [], word = P.find(p => /\p{L}/u.test(p)), k = word ? MON.findIndex(n => word.length > 2 && n.toLowerCase().startsWith(word.toLowerCase())) : -1; if (word && k < 0) return null;
    const got = {}; let nums = P.filter(p => /^\d+$/.test(p)).map(Number), want = order.filter(o => !(word && o === 'm')); if (word) got.m = k + 1; if (nums.length !== want.length || new Set(order).size !== order.length) return null; want.forEach((o, i) => got[o] = nums[i]);
    ({ y = new Date().getFullYear(), m, d = 1 } = got); if (y < 100) y += y < 50 ? 2000 : 1900;
  }
  const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? t : null;
}
const dateText = (t, f) => f.replace(/mmmm|mmm|mm|m|dd|d|yyyy|yy/g, (k) => ({ mmmm: MON[t.getMonth()], mmm: MON[t.getMonth()].slice(0, 3), mm: String(t.getMonth() + 1).padStart(2, '0'), m: t.getMonth() + 1, dd: String(t.getDate()).padStart(2, '0'), d: t.getDate(), yyyy: t.getFullYear(), yy: String(t.getFullYear()).slice(-2) })[k]);
// a value as the form writes it (→ null: as it is)
export function format(call, v) {
  if (!call || v == null || String(v).trim() === '') return null; const A = call.args;
  if (call.fn === 'AFNumber_Format') { const [dec = 2, sep = 0, neg = 0, , cur = '', first = false] = A, n = toNumber(v, sep); if (n == null) return null; const minus = n < 0 && +digits(n, dec, 1) !== 0, par = minus && neg >= 2; return (minus && !par && neg !== 1 ? '-' : '') + (par ? '(' : '') + (first ? cur : '') + digits(n, dec, sep) + (first ? '' : cur) + (par ? ')' : ''); }
  if (call.fn === 'AFPercent_Format') { const [dec = 2, sep = 0] = A, n = toNumber(v, sep); return n == null ? null : (n < 0 ? '-' : '') + digits(n * 100, dec, sep) + '%'; }
  if (call.fn === 'AFDate_FormatEx' || call.fn === 'AFDate_Format') { const f = call.fn === 'AFDate_Format' ? DATES[+A[0]] : A[0]; if (typeof f !== 'string' || /[Hhst]|MM/.test(f)) return null; const t = toDate(v, f); return t && dateText(t, f); }
  return null;
}
const DO = { SUM: (a) => a.reduce((x, y) => x + y, 0), PRD: (a) => a.reduce((x, y) => x * y, 1), AVG: (a) => a.reduce((x, y) => x + y, 0) / a.length, MIN: (a) => Math.min(...a), MAX: (a) => Math.max(...a) };

// ---------- one file's form ----------
const forms = new WeakMap(); let going = Promise.resolve();
export const formOf = (src) => { if (!forms.has(src)) forms.set(src, read(src).catch(() => null)); return forms.get(src); };
async function read(src) {
  const all = await src.pdf.getFieldObjects(); if (!all) return null;
  const fields = new Map(), one = (a, k) => { const l = a?.[k]; return l?.length === 1 ? parseCall(l[0]) : null; };
  for (const [name, list] of Object.entries(all)) { const w = list.find(x => x.type); if (!w) continue; const A = list.find(x => x.type && x.actions && Object.keys(x.actions).length)?.actions || list.find(x => x.actions)?.actions; // (the first can be the field above its boxes, without a value)
    const c = A?.Calculate, call = one(A, 'Calculate'); fields.set(name, { name, ids: list.map(x => x.id), value: w.value, sep: null, fmt: one(A, 'Format'), calc: c?.length ? (call?.fn === 'AFSimple_Calculate' && DO[String(call.args[0]).toUpperCase()] && call.args[1] != null ? { op: String(call.args[0]).toUpperCase(), from: [].concat(typeof call.args[1] === 'string' ? call.args[1].split(',') : call.args[1]).map(x => String(x).trim()) } : { other: true }) : null }); }
  for (const f of fields.values()) if (/^AF(Number|Percent)_Format$/.test(f.fmt?.fn)) f.sep = +f.fmt.args[1] || 0;
  const ids = (await src.pdf.getCalculationOrderIds().catch(() => null)) || [], at = (f) => { const k = ids.findIndex(i => f.ids.includes(i)); return k < 0 ? 1e6 : k; };
  const calc = [...fields.values()].filter(f => f.calc).sort((a, b) => at(a) - at(b)); if (!calc.length && ![...fields.values()].some(f => f.fmt)) return null;
  // named: those with another script, and those that count on one of them
  const parts = (n) => [...fields.keys()].filter(k => k === n || k.startsWith(n + '.')), hand = new Set(calc.filter(f => f.calc.other).map(f => f.name)); for (let k = 0; k < calc.length; k++) for (const f of calc) if (!hand.has(f.name) && f.calc.from.some(n => parts(n).some(q => hand.has(q)))) hand.add(f.name);
  return { fields, calc, parts, hand: [...hand] };
}
const keyOf = (src, n) => src.id + '|' + n, valueOf = (src, f) => { const k = keyOf(src, f.name); return k in S.formValues ? S.formValues[k] : f.value; };
// after a value changed: the fields that follow from it (typing: the field being typed in is left alone) → the names that changed
export function follow(srcId, typing) {
  const src = srcById(srcId); if (!src) return going = Promise.resolve([]);
  return going = formOf(src).then((F) => {
    if (!F?.calc.length) return []; const did = [];
    for (const f of F.calc) { if (f.calc.other || f.name === typing) continue; const v = f.calc.from.flatMap(F.parts).map(n => { const q = F.fields.get(n); return toNumber(valueOf(src, q), q.sep) ?? 0; });
      const r = v.length ? DO[f.calc.op](v) : f.calc.op === 'PRD' ? 1 : 0, t = String(Math.round(r * 1e6) / 1e6), out = f.sep === 2 || f.sep === 3 ? t.replace('.', ',') : t; if (toNumber(valueOf(src, f), f.sep) !== toNumber(out, f.sep)) { S.formValues[keyOf(src, f.name)] = out; did.push(f.name); } }
    return did;
  }).catch((e) => { console.warn('form', e); return []; });
}
export const settled = () => going;
// how a value is shown (the file keeps the value itself, as other programs do)
export function shown(F, name, v) { return typeof v === 'string' ? format(F?.fields.get(name)?.fmt, v) ?? v : v; }
export const byHand = (F) => F?.hand || [];
export const handNote = (names) => `This form works out some fields by itself (${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}) in a way PDF Studio cannot. Check ${names.length > 1 ? 'them' : 'it'} before you send the file.`;

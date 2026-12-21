// The PDF's own fonts, for Edit text. A font embedded in the PDF (usually a subset: only the letters the document
// uses) is taken from pdf.js – already converted to OpenType – and given a normal Unicode character map built from
// the PDF's own code → Unicode table. The result is a font family for this session ("Your PDF's fonts"): on screen
// through a FontFace, in the saved file embedded like any other font. Letters the subset never contained fall back
// to the matched look-alike (the save says so).
import { fontkit } from './lib.js?v=3.11.0';
import { FAMILIES } from './state.js?v=3.11.0';

const recs = new Map();      // id → { data, cff, cps:Set }
const byFont = new Map();    // pdf.js loadedName + source → Promise<family key | null>
const done = new Map();      // … → family key, once built (Edit text needs it at once, inside the tap)
export const ready = (fi, srcKey) => fi ? done.get(srcKey + '|' + fi.loadedName) || null : null;
export const fileBytes = (id) => { const r = recs.get(id); if (!r) throw new Error('That PDF font is no longer loaded – reopen the file.'); return r.data; };
export const isCff = (id) => !!recs.get(id)?.cff;
export const has = (key) => !!FAMILIES[key]?.doc;
// the characters a PDF font can write (so the font menu / notes can say what is missing)
export const covers = (key, text) => { const F = FAMILIES[key]; if (!F?.doc) return false; const r = recs.get(F.docId); return [...text].every(ch => /\s/.test(ch) || r.cps.has(ch.codePointAt(0))); };

// code → Unicode from pdf.js' exported map (a plain object after cloning: _map array, or an identity range)
function uniOf(tu, code) {
  if (!tu) return null;
  if (Array.isArray(tu._map)) return tu._map[code] ?? null;
  if (typeof tu.firstChar === 'number') return code >= tu.firstChar && code <= tu.lastChar ? String.fromCharCode(code) : null;
  return null;
}
const cleanName = (n) => String(n || 'PDF font').replace(/^[A-Z]{6}\+/, '').replace(/[-_](?:\d{3,}|Identity-H)$/i, '').replace(/[,]/g, ' ');

// ---------- an SFNT with its cmap replaced ----------
function u32(v, o, x) { v.setUint32(o, x >>> 0); }
function checksum(bytes) { const n = Math.ceil(bytes.length / 4) * 4, b = new Uint8Array(n); b.set(bytes); const v = new DataView(b.buffer); let s = 0; for (let i = 0; i < n; i += 4) s = (s + v.getUint32(i)) >>> 0; return s; }
// cmap with (3,1) format 4 for the BMP and (3,10) format 12 for everything
function buildCmap(map) { // map: Map<codepoint, gid>
  const cps = [...map.keys()].sort((a, b) => a - b);
  const bmp = cps.filter(c => c < 0xFFFF);
  // format 4: one segment per run of consecutive code points with consecutive glyphs
  const segs = [];
  for (const c of bmp) { const g = map.get(c), s = segs[segs.length - 1]; if (s && c === s.end + 1 && g - c === s.delta) s.end = c; else segs.push({ start: c, end: c, delta: g - c }); }
  segs.push({ start: 0xFFFF, end: 0xFFFF, delta: 1 });
  const n = segs.length, len4 = 16 + n * 8;
  const f4 = new DataView(new ArrayBuffer(len4));
  const sr = 2 * 2 ** Math.floor(Math.log2(n));
  f4.setUint16(0, 4); f4.setUint16(2, len4); f4.setUint16(4, 0); f4.setUint16(6, n * 2); f4.setUint16(8, sr); f4.setUint16(10, Math.log2(sr / 2)); f4.setUint16(12, n * 2 - sr);
  segs.forEach((s, i) => { f4.setUint16(14 + i * 2, s.end); f4.setUint16(16 + n * 2 + i * 2, s.start); f4.setUint16(16 + n * 4 + i * 2, (s.delta + 65536) % 65536); f4.setUint16(16 + n * 6 + i * 2, 0); });
  f4.setUint16(14 + n * 2, 0); // reservedPad
  // format 12
  const groups = [];
  for (const c of cps) { const g = map.get(c), s = groups[groups.length - 1]; if (s && c === s.end + 1 && g === s.g + (c - s.start)) s.end = c; else groups.push({ start: c, end: c, g }); }
  const len12 = 16 + groups.length * 12, f12 = new DataView(new ArrayBuffer(len12));
  f12.setUint16(0, 12); u32(f12, 4, len12); u32(f12, 12, groups.length);
  groups.forEach((s, i) => { u32(f12, 16 + i * 12, s.start); u32(f12, 20 + i * 12, s.end); u32(f12, 24 + i * 12, s.g); });
  const head = 4 + 2 * 8, out = new Uint8Array(head + len4 + len12), v = new DataView(out.buffer);
  v.setUint16(0, 0); v.setUint16(2, 2);
  v.setUint16(4, 3); v.setUint16(6, 1); u32(v, 8, head);
  v.setUint16(12, 3); v.setUint16(14, 10); u32(v, 16, head + len4);
  out.set(new Uint8Array(f4.buffer), head); out.set(new Uint8Array(f12.buffer), head + len4);
  return out;
}
// the letters' widths as the PDF gives them (3.9.0), where the font file says otherwise: a reader goes by the PDF's, and so must typed words – with the file's own they ran into each other
function widen(tables, wide) {
  const T = (t) => tables.find(x => x.tag === t), H = T('hhea'), M = T('hmtx'), hd = T('head'), mx = T('maxp'); if (!H || !M || !hd || !mx || !wide?.size) return;
  const dv = (t) => new DataView(t.bytes.buffer, t.bytes.byteOffset, t.bytes.byteLength), em = dv(hd).getUint16(18), num = dv(mx).getUint16(4), nH = dv(H).getUint16(34), m = dv(M); if (!em || !nH || M.bytes.length < nH * 4 + Math.max(0, num - nH) * 2) return;
  const adv = (g) => m.getUint16(Math.min(g, nH - 1) * 4), lsb = (g) => g < nH ? m.getInt16(g * 4 + 2) : m.getInt16(nH * 4 + (g - nH) * 2); let off = 0; for (const [g, w] of wide) if (g < num && Math.abs(adv(g) / em - w) > 0.015) off++; if (!off) return;
  const out = new DataView(new ArrayBuffer(num * 4)); for (let g = 0; g < num; g++) { out.setUint16(g * 4, wide.has(g) ? Math.max(0, Math.min(65535, Math.round(wide.get(g) * em))) : adv(g)); out.setInt16(g * 4 + 2, lsb(g)); }
  M.bytes = new Uint8Array(out.buffer); H.bytes = H.bytes.slice(); dv(H).setUint16(34, num);
}
export function withCmap(data, map, wide) {
  const src = new DataView(data.buffer, data.byteOffset, data.byteLength), num = src.getUint16(4);
  const tables = [];
  for (let i = 0; i < num; i++) {
    const o = 12 + i * 16, tag = String.fromCharCode(...data.subarray(o, o + 4)), off = src.getUint32(o + 8), len = src.getUint32(o + 12);
    if (tag !== 'cmap') tables.push({ tag, bytes: data.slice(off, off + len) });
  }
  try { widen(tables, wide); } catch { }
  tables.push({ tag: 'cmap', bytes: buildCmap(map) });
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  const n = tables.length, dirLen = 12 + n * 16;
  let total = dirLen; for (const t of tables) total += Math.ceil(t.bytes.length / 4) * 4;
  const out = new Uint8Array(total), v = new DataView(out.buffer);
  v.setUint32(0, src.getUint32(0)); v.setUint16(4, n);
  const es = Math.floor(Math.log2(n)), sr = 16 * 2 ** es; v.setUint16(6, sr); v.setUint16(8, es); v.setUint16(10, n * 16 - sr);
  let off = dirLen, headOff = -1;
  tables.forEach((t, i) => {
    const o = 12 + i * 16;
    if (t.tag === 'head') { t.bytes = t.bytes.slice(); new DataView(t.bytes.buffer).setUint32(8, 0); headOff = off; }
    for (let k = 0; k < 4; k++) out[o + k] = t.tag.charCodeAt(k);
    u32(v, o + 4, checksum(t.bytes)); u32(v, o + 8, off); u32(v, o + 12, t.bytes.length);
    out.set(t.bytes, off); off += Math.ceil(t.bytes.length / 4) * 4;
  });
  if (headOff >= 0) u32(v, headOff + 8, (0xB1B0AFBA - checksum(out)) >>> 0);
  return out;
}

// ---------- a pdf.js font → a family for this session ----------
let n = 0;
export const _test = { delay: 0, reset() { byFont.clear(); done.clear(); } }; // the tests: a slow device
export function familyFor(fi, srcKey, look) {
  if (!fi?.data || fi.isType3Font || fi.missingFile || !fi.toFontChar) return Promise.resolve(null);
  const k = srcKey + '|' + fi.loadedName;
  if (!byFont.has(k)) byFont.set(k, build(fi, look, srcKey).then(key => { if (key) done.set(k, key); return key; }).catch((e) => { console.warn('PDF font not usable:', e); return null; }));
  return byFont.get(k);
}
// is the letter really there (3.10.2 / 1.17.2)? A subset may list letters it was cut without: they lead to the "no such letter" box (pdf.js gives that a glyph number of its own)
// or to nothing at all. Typed, an F came out as a box – and so could a space, where a PDF only moves on between its words. Not counted here, they come from the look-alike.
// (3.10.3 / 1.17.3: the box was looked for at glyph 0 alone. A Type 1 font, as TeX embeds them, has nothing there and the box further on. So: by its shape – a rectangle in a
// rectangle – and by three letters or signs looking the same. Not by its name: those are one off in such a font, and a real full stop went with it)
function drawn(font, used) { // used: [[glyph, code point]] – all the font lists
  let cs = null; try { cs = font['CFF ']?.topDict?.CharStrings || null; } catch { }
  const num = (b, i) => b[i] === 28 ? 3 : b[i] === 255 ? 5 : b[i] > 246 ? 2 : b[i] > 31 ? 1 : 0; // how long a number in a CFF letter is (0: not a number)
  const raw = (g) => { // a CFF letter as it is written: '' when it only moves, or ends at once
    const q = cs[g.id], b = font.stream.buffer.subarray(q.offset, q.offset + q.length); let i = 0;
    while (i < b.length) { const k = num(b, i); if (k) i += k; else if (b[i] === 4 || b[i] === 21 || b[i] === 22) i++; else break; }
    return i >= b.length || b[i] === 14 ? '' : b.join();
  };
  const frame = (cmds) => { // straight, upright rectangles only, one inside another
    const R = []; let c = null; for (const { command: k, args: a } of cmds) { if (k === 'moveTo') R.push(c = [a]); else if (k === 'lineTo') c?.push(a); else if (k !== 'closePath') return false; }
    const B = R.filter(r => r.length > 1).map(r => { const X = r.map(v => v[0]), Y = r.map(v => v[1]), q = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; return r.length < 6 && r.length > 3 && q[2] > q[0] && q[3] > q[1] && r.every(v => (v[0] === q[0] || v[0] === q[2]) && (v[1] === q[1] || v[1] === q[3])) ? q : null; });
    return B.length > 1 && B.every(Boolean) && B.some(o => B.some(i => i !== o && i[0] > o[0] && i[1] > o[1] && i[2] < o[2] && i[3] < o[3]));
  };
  const memo = new Map(), look = (g) => { // { s: its outline ('' nothing drawn, null not known), frame }
    if (!memo.has(g.id)) {
      const r = { s: null, frame: false };
      try { const c = g.path.commands; r.s = c.some(x => x.command !== 'moveTo' && x.command !== 'closePath') ? c.map(x => x.command[0] + x.args.map(Math.round)).join() : ''; r.frame = !!r.s && frame(c); } catch { try { if (cs) r.s = raw(g); } catch { } }
      memo.set(g.id, r);
    }
    return memo.get(g.id);
  };
  const boxes = new Set(), alike = new Map(); try { boxes.add(look(font.getGlyph(0)).s); } catch { }
  for (const [g, cp] of used) { const l = look(g), c = String.fromCodePoint(cp).toLowerCase(); if (!l.s) continue; if (/^[a-hjkmnp-z2-9#$%&*+/<=>?@[\\\]^{}~()!]$/.test(c)) { if (!alike.has(l.s)) alike.set(l.s, new Set()); if (alike.get(l.s).add(c).size > 2) boxes.add(l.s); } }
  return (g, cp) => {
    const l = look(g); if (l.s === null) return true; if (/[\s\p{Z}\p{C}]/u.test(String.fromCodePoint(cp))) return !l.s;
    return !!l.s && !boxes.has(l.s) && !(l.frame && cp < 0x2000);
  };
}
async function build(fi, look = { family: 'sans', bold: false, italic: false }, srcKey = null) {
  if (_test.delay) await new Promise(r => setTimeout(r, _test.delay));
  const data = fi.data instanceof Uint8Array ? fi.data : new Uint8Array(fi.data);
  const FK = await fontkit(), font = FK.create(data);
  const map = new Map(), wide = new Map();
  const unit = fi.fontMatrix?.[0] > 0 ? fi.fontMatrix[0] : 0.001; // (pdf.js gives the widths in the font's own units: taken as thousandths, the letters of a CFF font drawn on 2048 stood apart, 1.16.0)
  const used = []; fi.toFontChar.forEach((fc, code) => {
    if (fc == null) return;
    const u = uniOf(fi.toUnicode, code); if (!u) return;
    const cps = [...u]; if (cps.length !== 1) return; // ligatures (ﬁ → "fi") can't be typed as one letter
    const cp = cps[0].codePointAt(0), g = cp < 32 ? null : font.glyphForCodePoint(fc); if (g?.id) used.push([g, cp, code]);
  });
  const real = drawn(font, used);
  for (const [g, cp, code] of used) {
    if (map.has(cp) || !real(g, cp)) continue; // (the next code for the same letter may have it)
    map.set(cp, g.id); const w = fi.widths?.[code]; if (w > 0 && !wide.has(g.id)) wide.set(g.id, w * unit);
  }
  if (map.size < 1) return null;
  if (!map.has(32)) { const sp = font.glyphForCodePoint(32); if (sp?.id && real(sp, 32)) map.set(32, sp.id); }
  const out = withCmap(data, map, wide);
  const check = FK.create(out); if (![...map.keys()].slice(0, 5).every(cp => check.hasGlyphForCodePoint(cp))) return null;
  const id = 'pdf' + (++n), key = 'doc-' + id, name = cleanName(fi.name);
  const css = 'PSD-' + id, cff = !!check.directory?.tables?.['CFF '] || !!check['CFF '];
  const ff = new FontFace(css, out.slice(0).buffer, { weight: '400', style: 'normal' }); // its one face, whatever it looks like
  await ff.load(); document.fonts.add(ff);
  recs.set(id, { data: out, cff, cps: new Set(map.keys()) });
  // one face only (a bold or italic is another font of the PDF). Letters it lacks: the look-alike, same style –
  // on screen through the CSS font list, in the file through the save's fallback chain (needs a family with .ttf)
  let fb = FAMILIES[look.family] ? look.family : 'sans'; while (!FAMILIES[fb].ttf && FAMILIES[fb].fallback) fb = FAMILIES[fb].fallback; if (!FAMILIES[fb].ttf) fb = 'sans';
  const fbIdx = (look.bold ? 1 : 0) + (look.italic ? 2 : 0), fbCss = FAMILIES[look.family]?.css || FAMILIES[fb].css;
  FAMILIES[key] = { label: name, name, css: `${css}", "${fbCss}`, face: css, fallback: fb, ...(FAMILIES[look.family]?.woff && !FAMILIES[look.family].doc && !FAMILIES[look.family].user ? { near: look.family } : {}), fbIdx, group: 'doc', woff: ['doc:' + id, null, null, null], has: [true, false, false, false], doc: true, docId: id, src: srcKey, match: [], look: { bold: !!look.bold, italic: !!look.italic } };
  return key;
}

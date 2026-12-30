// What a redaction must also clean besides the page itself (1.18.0 / 3.11.0). Black boxes and cut letters are not enough: the same
// words can live in a comment's pop-up window, in the accessibility tags (ActualText, Alt), in a drawing the page only shares, in
// another program's private data, in a form's value list, in the document's title or its bookmarks. Everything here works on the
// pdf-lib document; the text helpers read pages with pdf.js, a second reader that knows nothing of how the letters were cut.
import { PL } from './lib.js?v=3.14.0';

const { PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFRawStream, PDFNumber, PDFString, PDFHexString } = PL;
const N = (k) => PDFName.of(k);
const SPOKEN = ['ActualText', 'Alt', 'E', 'T', 'AF', 'Summary'];
const isText = (v) => v instanceof PDFString || v instanceof PDFHexString;
const latin = (b) => { let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return t; };
// (a stream written in this session gives its contents packed: getUnencodedContents is the text of it)
const streamBytes = (st) => st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getUnencodedContents?.() ?? st.getContents();
const streamText = (st) => latin(streamBytes(st));

// every page gets its own list of what it draws with, and no list stands on the page tree any more: a drawing named only there was
// neither looked through nor taken out
export function ownResources(doc) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  for (const page of doc.getPages()) {
    const r = look(page.node.get(N('Resources')) || page.node.getInheritableAttribute?.(N('Resources')));
    page.node.set(N('Resources'), r instanceof PDFDict ? r.clone(ctx) : ctx.obj({}));
  }
  const walk = (ref, d = 0) => { const n = look(ref); if (!(n instanceof PDFDict) || d > 60) return; const k = look(n.get(N('Kids'))); if (!(k instanceof PDFArray)) return; n.delete(N('Resources')); for (const c of k.asArray()) walk(c, d + 1); };
  walk(doc.catalog.get(N('Pages')));
}
const namesIn = (t, into) => { for (const m of t.matchAll(/\/([^\s()<>[\]{}/%]+)/g)) into.add(m[1].replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))); return into; };
// what a page lists but does not draw is taken off its list (a page sharing the list of a redacted page kept its drawings in the file)
export function pruneResources(doc) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  for (const page of doc.getPages()) {
    try {
      const res = look(page.node.get(N('Resources'))); if (!(res instanceof PDFDict)) continue;
      const groups = ['XObject', 'Pattern', 'Properties'].filter(k => look(res.get(N(k))) instanceof PDFDict); if (!groups.length) continue;
      const fonts = look(res.get(N('Font'))); if (fonts instanceof PDFDict && fonts.values().some(f => { f = look(f); return f?.get?.(N('Subtype'))?.toString() === '/Type3' && !f.get(N('Resources')); })) continue;
      const c = look(page.node.get(N('Contents'))), used = new Set();
      for (const r of c instanceof PDFArray ? c.asArray() : c ? [c] : []) namesIn(streamText(look(r)), used);
      const xo = look(res.get(N('XObject'))), seen = new Set();
      for (let more = true; more && xo instanceof PDFDict;) { more = false; // (a drawing group without a list of its own uses the page's)
        for (const [k, v] of xo.entries()) { const f = look(v), n = k.decodeText(); if (seen.has(n) || !used.has(n) || !(f instanceof PDFStream) || f.dict.get(N('Subtype'))?.toString() !== '/Form' || f.dict.get(N('Resources'))) continue; seen.add(n); namesIn(streamText(f), used); more = true; } }
      for (const g of groups) { const d = look(res.get(N(g))).clone(ctx); for (const k of d.keys()) if (!used.has(k.decodeText())) d.delete(k); if (d.keys().length) res.set(N(g), d); else res.delete(N(g)); }
    } catch (e) { console.warn('resources not pruned', e); }
  }
}
// comments and fields under a mark, with all that hangs on them: pop-up windows, and the answers in their thread
export function dropAnnots(doc, marks) { // marks: page index → rects; → refs taken out
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, gone = new Set(), pages = doc.getPages();
  const listOf = (p) => { const a = look(p.node.get(N('Annots'))); return a instanceof PDFArray ? a.asArray() : []; };
  const box = (d) => { const v = look(d?.get?.(N('Rect')))?.asArray?.().map(x => look(x)?.asNumber?.() ?? 0); return v?.length >= 4 ? [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])] : null; };
  const dead = new Set(); // (a comment written straight into the page's list has no ref: told by itself)
  for (const [i, rects] of marks) for (const r of listOf(pages[i])) { const d = look(r), b = box(d); if (b && rects.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) { dead.add(d); if (r instanceof PDFRef) gone.add(r.tag); } }
  for (let more = dead.size > 0; more;) { more = false;
    for (const p of pages) for (const r of listOf(p)) { const d = look(r); if (!d?.get || dead.has(d)) continue; const pop = d.get(N('Subtype'))?.toString() === '/Popup';
      if (dead.has(look(d.get(N('IRT')))) || (pop && dead.has(look(d.get(N('Parent')))))) { dead.add(d); if (r instanceof PDFRef) gone.add(r.tag); more = true; } } }
  if (dead.size) for (const p of pages) { const L = listOf(p), keep = L.filter(r => !dead.has(look(r))); if (keep.length !== L.length) { if (keep.length) p.node.set(N('Annots'), ctx.obj(keep)); else p.node.delete(N('Annots')); } }
  return gone;
}
// the accessibility tags: on what belongs to a redacted page the spoken words go (they repeat what was printed), and so do the ties to
// comments taken out. pages: refs (tags) of the redacted pages
export function cleanTags(doc, pages, goneAnnots) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, root = look(doc.catalog.get(N('StructTreeRoot'))); if (!(root instanceof PDFDict)) return;
  const on = (v) => v instanceof PDFRef && pages.has(v.tag), seen = new Map();
  const strip = (d) => { for (const k of SPOKEN) d.delete(N(k)); let a = look(d.get(N('A'))); for (const x of a instanceof PDFArray ? a.asArray().map(look) : [a]) if (x instanceof PDFDict) x.delete(N('Summary')); };
  const visit = (d, pg, top) => {
    if (!(d instanceof PDFDict)) return false; if (seen.has(d)) return seen.get(d); seen.set(d, false);
    const own = d.get(N('Pg')) || pg, raw = d.get(N('K')), kv = look(raw), kids = kv instanceof PDFArray ? kv.asArray() : raw ? [raw] : []; let hit = !!d.get(N('Pg')) && on(own); const keep = [];
    for (const k of kids) {
      const v = look(k);
      if (v instanceof PDFNumber) { if (on(own)) hit = true; keep.push(k); continue; }
      if (!(v instanceof PDFDict)) continue;
      const ty = v.get(N('Type'))?.toString();
      if (ty === '/OBJR') { const o = v.get(N('Obj')); if (o instanceof PDFRef && goneAnnots.has(o.tag)) { hit = true; continue; } if (on(v.get(N('Pg')) || own)) hit = true; keep.push(k); continue; }
      if (ty === '/MCR') { if (on(v.get(N('Pg')) || own)) hit = true; keep.push(k); continue; }
      if (visit(v, own, false)) hit = true; keep.push(k);
    }
    if (keep.length !== kids.length) { if (keep.length) d.set(N('K'), ctx.obj(keep)); else d.delete(N('K')); }
    if (hit && !top) strip(d); seen.set(d, hit); return hit;
  };
  visit(root, null, true);
}
// other programs' private copies of the page (Illustrator, InDesign), small previews, and a form's second copy of its values (XFA)
export function dropPrivate(doc, pageIdx) {
  for (const [, o] of doc.context.enumerateIndirectObjects()) { const d = o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null; if (d) d.delete(N('PieceInfo')); }
  doc.catalog.delete(N('PieceInfo'));
  const P = doc.getPages(); for (const i of pageIdx) for (const k of ['Thumb', 'Metadata', 'LastModified', 'AF']) P[i].node.delete(N(k));
  const af = doc.catalog.lookup(N('AcroForm')); if (af instanceof PDFDict) af.delete(N('XFA'));
}
// the order in which a form works out its sums still named fields taken out
export function cleanFieldOrder(doc) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, af = look(doc.catalog.get(N('AcroForm'))); if (!(af instanceof PDFDict)) return;
  const live = new Set(), walk = (a, d = 0) => { a = look(a); if (a instanceof PDFArray && d < 20) for (const r of a.asArray()) { if (r instanceof PDFRef) live.add(r.tag); walk(look(r)?.get?.(N('Kids')), d + 1); } }; walk(af.get(N('Fields')));
  const co = look(af.get(N('CO'))); if (co instanceof PDFArray) { const keep = co.asArray().filter(r => r instanceof PDFRef && live.has(r.tag)); if (keep.length) af.set(N('CO'), ctx.obj(keep)); else af.delete(N('CO')); }
}

// ---------- the words under the marks, as another reader sees them ----------
let pen = null;
const wide = (t) => { pen ??= document.createElement('canvas').getContext('2d'); pen.font = '20px sans-serif'; return pen.measureText(t).width; };
// the text of a page → its pieces, each with its box; and what lies under each mark
export async function pageItems(pdf, i) {
  const p = await pdf.getPage(i + 1), tc = await p.getTextContent(); p.cleanup?.();
  return tc.items.filter(t => t.str && t.str.trim()).map(t => { const m = t.transform, h = Math.hypot(m[2], m[3]) || t.height || 1, k = Math.hypot(m[0], m[1]) || 1, ux = m[0] / k, uy = m[1] / k; return { s: t.str, x: m[4], y: m[5], w: t.width, h, ux, uy }; });
}
const hitsItem = (t, r) => { const xs = [t.x, t.x + t.w * t.ux, t.x - t.h * t.uy, t.x + t.w * t.ux - t.h * t.uy], ys = [t.y, t.y + t.w * t.uy, t.y + t.h * t.ux, t.y + t.w * t.uy + t.h * t.ux]; return Math.min(...xs) < r[2] && Math.max(...xs) > r[0] && Math.min(...ys) < r[3] && Math.max(...ys) > r[1]; };
const LETTER = /[\p{L}\p{N}]/u;
// → runs { s, a, z }: the letters under the mark; a / z: the run starts / ends where a word does (words in two pieces are put together)
export function under(items, r) {
  const out = []; let was = null; // (the piece before: its end, and whether a run went on to it)
  for (const t of items) {
    const L = [...t.s], end = [t.x + t.w * t.ux, t.y + t.w * t.uy], glued = was && Math.hypot(t.x - was.end[0], t.y - was.end[1]) < t.h * 0.12 && LETTER.test(was.last) && LETTER.test(L[0]); if (glued && was.run) was.run.z = false; const before = was; was = { end, last: L[L.length - 1], run: null };
    if (!hitsItem(t, r)) continue; const all = wide(t.s) || 1; let run = null, at = 0;
    L.forEach((ch, k) => { const to = wide(L.slice(0, k + 1).join('')), mid = (at + to) / 2 / all * t.w, up = t.h * 0.35, X = t.x + mid * t.ux - up * t.uy, Y = t.y + mid * t.uy + up * t.ux; at = to;
      if (!(X > r[0] && X < r[2] && Y > r[1] && Y < r[3])) { if (run) { run.z = !(LETTER.test(run.s.slice(-1)) && LETTER.test(ch)); run = null; } return; }
      if (!run) { if (!k && glued && before.run) run = before.run; else out.push(run = { s: '', a: !(k ? LETTER.test(L[k - 1]) && LETTER.test(ch) : glued) }); run.z = true; }
      run.s += ch; });
    was.run = run;
  }
  return out.map(q => ({ ...q, s: q.s.replace(/\s+/g, ' ').trim() })).filter(q => q.s);
}
// the words of `find` on a page → their places (pieces that touch are one word)
export function placesOf(items, find) {
  let str = ''; const at = []; items.forEach((t, k) => { const p = items[k - 1]; if (p && !(Math.hypot(t.x - p.x - p.w * p.ux, t.y - p.y - p.w * p.uy) < t.h * 0.12)) str += ' '; at.push(str.length); str += t.s; });
  return find(str).map(([a, b]) => { const B = [Infinity, Infinity, -Infinity, -Infinity]; items.forEach((t, k) => { const x = Math.max(a, at[k]) - at[k], y = Math.min(b, at[k] + t.s.length) - at[k]; if (y <= x) return; const all = wide(t.s) || 1, f = wide(t.s.slice(0, x)) / all * t.w, g = wide(t.s.slice(0, y)) / all * t.w; for (const u of [f, g]) for (const v of [-0.2, 0.85]) { const X = t.x + u * t.ux - v * t.h * t.uy, Y = t.y + u * t.uy + v * t.h * t.ux; B[0] = Math.min(B[0], X); B[1] = Math.min(B[1], Y); B[2] = Math.max(B[2], X); B[3] = Math.max(B[3], Y); } }); return B; });
}
const flat = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const count = (s, w) => { let n = 0; for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) n++; return n; };
// is something that lay under a mark still there? before / after: the page's pieces; each run is trimmed by a letter at both ends (where a
// mark cuts through a word, the reader's guess of the letter's place may be one off) and must have become rarer among the pieces there
export function survives(before, after, rects) {
  for (const r of rects) {
    const A = flat(before.filter(t => hitsItem(t, r)).map(t => t.s).join('\n')), B = flat(after.filter(t => hitsItem(t, r)).map(t => t.s).join('\n')); if (!B) continue;
    for (const run of under(before, r)) { let w = [...flat(run.s)]; if (w.length > 5) w = w.slice(1, -1); w = w.join(''); if (w.length >= 3 && count(B, w) >= Math.max(1, count(A, w))) return true; }
  }
  return false;
}
const COMMON = new Set('this that these those with from when where which your have will shall page pages section table figure date total name title number note notes item items rev revision drawing sheet scale approved description quantity january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday'.split(' '));
// the words to look for elsewhere in the file: each run as it stood, and in it names, numbers and addresses. → { t, a, z } (see under)
export function terms(runs) {
  const T = new Map(), add = (t, a, z) => { const o = T.get(t); T.set(t, { t, a: a && (o?.a ?? true), z: z && (o?.z ?? true) }); };
  for (const { s: run, a, z } of runs) {
    const w = run.split(/\s+/).map((x, i, all) => { const t = x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return { t, a: a || i > 0 || !x.startsWith(t), z: z || i < all.length - 1 || !x.endsWith(t) }; }).filter(x => x.t), many = w.length > 12;
    if (!many && run.length >= 4 && run.length <= 80 && !COMMON.has(run.toLowerCase())) add(run, a, z);
    for (const x of w) if (x.t.length >= 4 && !COMMON.has(x.t.toLowerCase()) && (/\d/.test(x.t) || x.t.includes('@') || (!many && /^\p{Lu}/u.test(x.t)))) add(x.t, x.a, x.z);
  }
  return [...T.values()].sort((a, b) => b.t.length - a.t.length).slice(0, 400);
}
// a word is looked for as a word: “Reed” is not in “agreed” (3.13.0). (No look-behind: iPhones before iOS 16.4 do not know it)
export function finder(list) {
  if (!list.length) return null;
  const src = [true, false].map(a => { const L = list.filter(x => x.a === a && LETTER.test(x.t[0]) || !a && !LETTER.test(x.t[0])).map(x => x.t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + (x.z && LETTER.test(x.t.slice(-1)) ? '(?![\\p{L}\\p{N}])' : '')).join('|'); return L && (a ? `(^|[^\\p{L}\\p{N}])(?:${L})` : `(?:${L})`); }).filter(Boolean).join('|');
  return { has: (s) => new RegExp(src, 'iu').test(s || ''), mask: (s) => s.replace(new RegExp(src, 'giu'), (m, p) => (typeof p === 'string' ? p : '') + '███'), find: (s) => { const re = new RegExp(src, 'giu'), out = []; let m; while ((m = re.exec(s))) { const p = typeof m[1] === 'string' ? m[1].length : 0; out.push([m.index + p, m.index + m[0].length, 'redacted']); if (!m[0].length) re.lastIndex++; } return out; } };
}
// title, author, keywords, bookmarks: the same words are blacked out there; XMP that holds them is left out. → what was changed
export function maskElsewhere(doc, F) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, did = { info: 0, marks: 0 }; if (!F) return did;
  const info = look(ctx.trailerInfo.Info); if (info instanceof PDFDict) for (const [k, v0] of info.entries()) { const v = look(v0); if (!isText(v)) continue; const t = v.decodeText(); if (F.has(t)) { info.set(k, PDFHexString.fromText(F.mask(t))); did.info++; } }
  const un = (t) => t.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e.toLowerCase()] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
  const holds = (ref) => { const st = look(ref); if (!(st instanceof PDFStream)) return false; try { const b = streamBytes(st); const t = b[0] === 0xfe || b[0] === 0xff ? new TextDecoder(b[0] === 0xfe ? 'utf-16be' : 'utf-16le').decode(b) : new TextDecoder().decode(b); return F.has(un(t)); } catch { return true; } };
  for (const d of [doc.catalog, ...ctx.enumerateIndirectObjects().map(([, o]) => o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null)]) if (d?.get(N('Metadata')) && holds(d.get(N('Metadata')))) { d.delete(N('Metadata')); if (d === doc.catalog && !did.info) did.info++; }
  const seen = new Set(), stack = [look(look(doc.catalog.get(N('Outlines')))?.get?.(N('First')))];
  while (stack.length) { const o = stack.pop(); if (!(o instanceof PDFDict) || seen.has(o)) continue; seen.add(o); const t = look(o.get(N('Title'))); if (isText(t) && F.has(t.decodeText())) { o.set(N('Title'), PDFHexString.fromText(F.mask(t.decodeText()))); did.marks++; } stack.push(look(o.get(N('Next'))), look(o.get(N('First')))); }
  return did;
}
// what repeats the page's words where nobody looks (3.13.0): layer names, page labels, article titles, tags, tips of form fields, notes a camera
// or program left in a picture – blacked out; named places are taken out and what led to them leads to the page itself
export function maskHidden(doc, F) { // → what was changed, in words
  const did = new Set(); if (!F) return did; const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, cat = doc.catalog, dict = (v) => { v = look(v); return v instanceof PDFDict ? v : null; }, arr = (v) => { v = look(v); return v instanceof PDFArray ? v.asArray() : []; };
  const black = (what, d, ...keys) => { for (const k of keys) { const v = look(d.get(N(k))); if (isText(v) && F.has(v.decodeText())) { d.set(N(k), PDFHexString.fromText(F.mask(v.decodeText()))); did.add(what); } } };
  const order = (A, d = 0) => { A = look(A); if (A instanceof PDFArray && d < 20) A.asArray().forEach((x, i) => { const v = look(x); if (isText(v) && F.has(v.decodeText())) { A.set(i, PDFHexString.fromText(F.mask(v.decodeText()))); did.add('layer names'); } else if (v instanceof PDFArray) order(v, d + 1); }); };
  const oc = dict(cat.get(N('OCProperties'))); if (oc) for (const c of [oc.get(N('D')), ...arr(oc.get(N('Configs')))]) if (dict(c)) { black('layer names', dict(c), 'Name', 'Creator'); order(dict(c).get(N('Order'))); }
  const labels = (n, d = 0) => { n = dict(n); if (!n || d > 20) return; for (const x of arr(n.get(N('Nums')))) if (dict(x)) black('page labels', dict(x), 'P'); for (const k of arr(n.get(N('Kids')))) labels(k, d + 1); }; labels(cat.get(N('PageLabels')));
  for (const t of arr(cat.get(N('Threads')))) { const i = dict(dict(t)?.get(N('I'))); if (i) black('article titles', i, 'Title', 'Author', 'Subject', 'Keywords'); }
  let ids = false; const visit = (d) => { const ty = d.get(N('Type'))?.toString(); if (ty === '/OCG' || ty === '/OCMD') black('layer names', d, 'Name'); if (d.get(N('TU'))) black('the tips of form fields', d, 'TU', 'TM'); if (ty === '/StructElem' || d.get(N('S')) && d.get(N('P')) && d.get(N('K'))) { black('the accessibility tags', d, ...SPOKEN.filter(k => k !== 'AF')); const id = look(d.get(N('ID'))); if (isText(id) && F.has(id.decodeText())) { d.delete(N('ID')); ids = true; did.add('the accessibility tags'); } } };
  for (const [, o] of ctx.enumerateIndirectObjects()) { if (o instanceof PDFDict) { visit(o); for (const v of o.values()) if (v instanceof PDFDict) visit(v); } else if (o instanceof PDFRawStream && /DCTDecode/.test(o.dict.get(N('Filter'))?.toString() || '')) { const t = notesIn(o.contents); if (t && F.has(t)) { const bare = bareJpeg(o.contents); o.contents = bare; o.dict.set(N('Length'), PDFNumber.of(bare.length)); did.add('notes a camera left in a picture'); } } }
  if (ids) dict(cat.get(N('StructTreeRoot')))?.delete(N('IDTree'));
  // named places
  const names = dict(cat.get(N('Names'))), old = dict(cat.get(N('Dests'))), keep = [], gone = new Map(), key = (v) => { v = look(v); return isText(v) || v instanceof PDFName ? v.decodeText() : null; };
  const read = (n, d = 0) => { n = dict(n); if (!n || d > 30) return; const L = arr(n.get(N('Names'))); for (let i = 0; i + 1 < L.length; i += 2) { const k = key(L[i]); if (k != null && F.has(k)) gone.set(k, L[i + 1]); else keep.push([k, L[i], L[i + 1]]); } for (const k of arr(n.get(N('Kids')))) read(k, d + 1); }; if (names) read(names.get(N('Dests')));
  if (old) for (const [k, v] of old.entries()) if (F.has(k.decodeText())) { gone.set(k.decodeText(), v); old.delete(k); }
  if (!gone.size) return did; did.add('the names of link targets'); if (keep.length || names?.get(N('Dests'))) names.set(N('Dests'), ctx.obj({ Names: keep.flatMap(x => [x[1], x[2]]) }));
  const place = (v) => { const t = look(v), d = t instanceof PDFDict ? look(t.get(N('D'))) : t; return d instanceof PDFArray ? d.clone(ctx) : null; }, fix = (d) => { for (const k of ['Dest', 'D']) { const n = key(d.get(N(k))); if (n == null || !gone.has(n)) continue; const p = place(gone.get(n)); if (p) d.set(N(k), p); else d.delete(N(k)); } };
  const deep = (v, n = 0) => { if (n > 12) return; if (v instanceof PDFDict) { fix(v); for (const x of v.values()) deep(x, n + 1); } else if (v instanceof PDFArray) for (const x of v.asArray()) deep(x, n + 1); }; for (const [, o] of ctx.enumerateIndirectObjects()) deep(o instanceof PDFStream ? o.dict : o);
  return did;
}
// what a camera or a program wrote beside a JPEG's picture (EXIF, comments), as text; and the picture without it, not touched otherwise
const segments = (u, fn) => { let i = 2; while (i + 4 < u.length && u[i] === 0xff && u[i + 1] !== 0xda && u[i + 1] !== 0xd9) { const n = 2 + (u[i + 2] << 8 | u[i + 3]); fn(u[i + 1], i, i + n); i += n; } return i; };
export function notesIn(u) { if (u[0] !== 0xff || u[1] !== 0xd8) return ''; let t = ''; segments(u, (k, a, b) => { if (k === 0xe1 || k === 0xed || k === 0xfe) { const x = u.subarray(a + 4, b); t += latin(x) + '\n' + latin(x).replace(/\0/g, '') + '\n'; } }); return t; }
export function bareJpeg(u, drop = [0xe1, 0xed, 0xfe]) { if (u[0] !== 0xff || u[1] !== 0xd8) return u; const P = [u.subarray(0, 2)], at = segments(u, (k, a, b) => { if (!drop.includes(k)) P.push(u.subarray(a, b)); }); P.push(u.subarray(at)); const out = new Uint8Array(P.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of P) { out.set(p, i); i += p.length; } return out; }
// PDF Vista keeps the balloons' texts and values beside the page: those of a place that was redacted are emptied, a balloon under a mark goes
// with it, the words are blacked out in the others. → how many balloons were changed
export function maskBalloons(doc, marks, F) {
  const ctx = doc.context, k = N('PDFStudioData'), ref = doc.catalog.get(k), st = ref instanceof PDFRef ? ctx.lookup(ref) : ref; if (!(st instanceof PDFStream)) return 0;
  let d = null, n = 0; try { d = JSON.parse(new TextDecoder().decode(streamBytes(st))); } catch { } if (!d?.pages) { doc.catalog.delete(k); return 1; }
  const on = (b, r) => b?.length >= 4 && Math.min(b[0], b[2]) < r[2] && Math.max(b[0], b[2]) > r[0] && Math.min(b[1], b[3]) < r[3] && Math.max(b[1], b[3]) > r[1];
  const mask = (v) => typeof v === 'string' ? (F?.has(v) ? F.mask(v) : v) : Array.isArray(v) ? v.map(mask) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, mask(b)])) : v;
  for (const pg of d.pages) { const R = marks.get(pg.i) || [];
    pg.objs = (pg.objs || []).filter(o => { const c = o.rect && [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2]; if (c && R.some(r => c[0] > r[0] && c[0] < r[2] && c[1] > r[1] && c[1] < r[3])) { n++; return false; } return true; })
      .map(o => { if (R.some(r => on(o.readAt, r))) { n++; const { fromDrawing, fitNote, readAt, ...rest } = o; return { ...rest, spec: { desc: '', kind: 'tol', nom: '', plus: '', minus: '', unit: o.spec?.unit || 'mm' }, actual: [] }; } const m = mask(o); if (JSON.stringify(m) !== JSON.stringify(o)) n++; return m; }); }
  d.isir = mask(d.isir ?? null); doc.catalog.set(k, ctx.register(ctx.flateStream(new TextEncoder().encode(JSON.stringify(d)), { Type: 'PDFStudioData' }))); return n;
}
// the drawings of comments and fields, each on a page of a small file of its own, so that the reader can tell their words. → { bytes, of: [page, annotation] } or null
export async function looksOfAnnots(doc, PDFDocument, max = 1500) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, L = [];
  doc.getPages().forEach((p, i) => { const A = look(p.node.get(N('Annots'))); if (A instanceof PDFArray) for (const r of A.asArray()) { const d = look(r); if (!(d instanceof PDFDict) || L.length >= max) continue; let n = look(look(d.get(N('AP')))?.get?.(N('N'))); if (n instanceof PDFDict) n = look(n.get(d.get(N('AS')) || N('Off'))); if (n instanceof PDFStream) L.push([i, d, n]); } });
  if (!L.length) return null; const tmp = await PDFDocument.create({ updateMetadata: false }), cp = PL.PDFObjectCopier.for(ctx, tmp.context), of = [];
  for (const [i, d, n] of L) { try { const f = cp.copy(n); f.dict.set(N('Type'), N('XObject')); f.dict.set(N('Subtype'), N('Form')); const pg = tmp.addPage([28800, 28800]); pg.node.set(N('MediaBox'), tmp.context.obj([-14400, -14400, 14400, 14400])); const x = pg.node.newXObject('A', tmp.context.register(f)); pg.pushOperators(PL.drawObject(x)); of.push([i, d]); } catch (e) { console.warn('a comment’s drawing was not looked at', e); } }
  return of.length ? { bytes: await tmp.save({ updateFieldAppearances: false }), of } : null;
}
// what is only told, not changed: the same words in comments and form fields the marks do not touch, in links, scripts, attached files and
// anywhere else. drawn: comments whose drawing holds them. → { places: [{ kind, page, rect }], notes, fields, links, scripts, files, fileNames, other }
export function mentions(doc, F, drawn = new Set()) {
  const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, out = { places: [], notes: 0, fields: 0, links: 0, scripts: 0, files: false, fileNames: 0, other: 0 }, seen = new Set(), told = new Set(), names = new Set(), at = new Map(); // at: comment or field → its page and place
  doc.getPages().forEach((p, i) => { const A = look(p.node.get(N('Annots'))); if (A instanceof PDFArray) for (const r of A.asArray()) { const d = look(r); if (d instanceof PDFDict) at.set(d, { page: i + 1, rect: look(d.get(N('Rect')))?.asArray?.().map(x => look(x)?.asNumber?.() ?? 0) }); } });
  { const walk = (n, d = 0) => { n = look(n); if (!(n instanceof PDFDict) || names.has(n) || d > 30) return; names.add(n); for (const k of look(n.get(N('Kids')))?.asArray?.() || []) walk(k, d + 1); }; walk(look(doc.catalog.get(N('Names')))?.get?.(N('EmbeddedFiles'))); } // (the list of attached files)
  const has = (v) => { v = look(v); if (isText(v)) return F.has(v.decodeText()); if (v instanceof PDFArray) return v.asArray().some(has); return false; };
  const script = (v) => { v = look(v); if (v instanceof PDFStream) { try { return F.has(streamText(v)); } catch { return false; } } return has(v); };
  const visit = (d, owner, depth) => {
    if (seen.has(d) || depth > 12) return; seen.add(d); if (at.has(d)) owner = d; const g = (k) => d.get(N(k)), ty = g('Type')?.toString(), sub = g('Subtype')?.toString();
    if (ty === '/Filespec' || g('EF')) out.files = true;
    if (F) {
      const field = g('FT') || sub === '/Widget' || g('T') && (g('V') || g('Kids')), note = !field && sub && g('Rect'); let mine = names.has(d);
      if (field ? ['V', 'DV', 'T', 'Opt', 'RV'].some(k => has(g(k))) || g('MK') && ['CA', 'AC', 'RC'].some(k => has(look(g('MK'))?.get?.(N(k)))) || drawn.has(d) : note && (['Contents', 'T', 'Subj', 'RC'].some(k => has(g(k))) || drawn.has(d))) { mine = true; let top = d; for (let n = 0; field && n < 30; n++) { const up = look(top.get(N('Parent'))); if (!(up instanceof PDFDict)) break; top = up; }
        if (!told.has(top)) { told.add(top); if (field) out.fields++; else out.notes++; } for (const x of [d, ...(field && look(g('Kids'))?.asArray?.().map(look) || [])]) { const w = at.get(x); if (w && !told.has(w)) { told.add(w); out.places.push({ kind: field ? 'field' : 'comment', ...w }); } } }
      if (has(g('URI'))) { out.links++; mine = true; } if (g('JS') && script(g('JS'))) { out.scripts++; mine = true; } if ((ty === '/Filespec' || g('EF')) && ['F', 'UF', 'Desc'].some(k => has(g(k)))) { out.fileNames++; mine = true; }
      if (!mine) for (const [k, v] of d.entries()) if (!['Contents', 'Parent', 'P'].includes(k.decodeText()) && !(v instanceof PDFRef) && (has(v) || v instanceof PDFName && F.has(v.decodeText()) || F.has(k.decodeText()))) { out.other++; break; }
    }
    for (const v of d.values()) { if (v instanceof PDFDict) visit(v, owner, depth + 1); else if (v instanceof PDFArray) for (const x of v.asArray()) if (x instanceof PDFDict) visit(x, owner, depth + 1); }
  };
  for (const [, o] of ctx.enumerateIndirectObjects()) if (o instanceof PDFDict) visit(o, null, 0); else if (o instanceof PDFStream) visit(o.dict, null, 0);
  return out;
}

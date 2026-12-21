// What a redaction must also clean besides the page itself (1.18.0 / 3.11.0). Black boxes and cut letters are not enough: the same
// words can live in a comment's pop-up window, in the accessibility tags (ActualText, Alt), in a drawing the page only shares, in
// another program's private data, in a form's value list, in the document's title or its bookmarks. Everything here works on the
// pdf-lib document; the text helpers read pages with pdf.js, a second reader that knows nothing of how the letters were cut.
import { PL } from './lib.js?v=3.11.0';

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
export function under(items, r) {
  const out = [];
  for (const t of items) {
    if (!hitsItem(t, r)) continue; const L = [...t.s], all = wide(t.s) || 1; let run = '', at = 0;
    L.forEach((ch, k) => { const to = wide(L.slice(0, k + 1).join('')), mid = (at + to) / 2 / all * t.w, up = t.h * 0.35, X = t.x + mid * t.ux - up * t.uy, Y = t.y + mid * t.uy + up * t.ux; at = to; if (X > r[0] && X < r[2] && Y > r[1] && Y < r[3]) run += ch; else if (run) { out.push(run); run = ''; } });
    if (run) out.push(run);
  }
  return out.map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const flat = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const count = (s, w) => { let n = 0; for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) n++; return n; };
// is something that lay under a mark still there? before / after: the page's pieces; each run is trimmed by a letter at both ends (where a
// mark cuts through a word, the reader's guess of the letter's place may be one off) and must have become rarer among the pieces there
export function survives(before, after, rects) {
  for (const r of rects) {
    const A = flat(before.filter(t => hitsItem(t, r)).map(t => t.s).join('\n')), B = flat(after.filter(t => hitsItem(t, r)).map(t => t.s).join('\n')); if (!B) continue;
    for (const run of under(before, r)) { let w = [...flat(run)]; if (w.length > 5) w = w.slice(1, -1); w = w.join(''); if (w.length >= 3 && count(B, w) >= Math.max(1, count(A, w))) return true; }
  }
  return false;
}
const COMMON = new Set('this that these those with from when where which your have will shall page pages section table figure date total name title number note notes item items rev revision drawing sheet scale approved description quantity january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday'.split(' '));
// the words to look for elsewhere in the file: each run as it stood, and in it names, numbers and addresses
export function terms(runs) {
  const T = new Set();
  for (const run of runs) {
    const w = run.split(/\s+/).map(x => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean), many = w.length > 12;
    if (!many && run.length >= 4 && run.length <= 80 && !COMMON.has(run.toLowerCase())) T.add(run);
    for (const x of w) if (x.length >= 4 && !COMMON.has(x.toLowerCase()) && (/\d/.test(x) || x.includes('@') || (!many && /^\p{Lu}/u.test(x)))) T.add(x);
  }
  return [...T].sort((a, b) => b.length - a.length).slice(0, 400);
}
export function finder(list) {
  if (!list.length) return null; const src = list.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|');
  return { has: (s) => new RegExp(src, 'iu').test(s || ''), mask: (s) => s.replace(new RegExp(src, 'giu'), '███') };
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
// what is only told, not changed: the same words in comments and form fields the marks do not touch, and attached files
export function mentions(doc, F) {
  const ctx = doc.context, out = { notes: 0, fields: 0, files: false }, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  for (const [, o] of ctx.enumerateIndirectObjects()) { const d = o instanceof PDFDict ? o : null; if (!d) continue; const ty = d.get(N('Type'))?.toString();
    if (ty === '/Filespec' || d.get(N('EF'))) out.files = true;
    if (!F) continue; const s = (k) => { const v = look(d.get(N(k))); return isText(v) ? v.decodeText() : ''; };
    if (d.get(N('FT')) || d.get(N('T')) && d.get(N('V'))) { if (F.has(s('V')) || F.has(s('DV'))) out.fields++; } else if (d.get(N('Subtype')) && d.get(N('Rect')) && F.has(s('Contents'))) out.notes++; }
  return out;
}

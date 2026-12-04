// Text that flows (2.40). A PDF has no flow: every line sits at a fixed place. When an edit makes a text grow or shrink
// (Enter, a longer sentence that wraps onto another line, a deleted line), the lines below it in the same column are
// moved down or up by the same amount, so the page still reads in order:
// - an edited line or paragraph (a 'textedit') whose number of lines changed is a SOURCE: it moves what is below it in
//   its column by the change (Δ lines × its line spacing);
// - a PDF line below a source becomes a MOVED line: covered where it was, retyped (matched font) where it now goes; when
//   nothing pushes it any more it goes back to being the PDF's own line (the moved copy is removed);
// - an edited line or paragraph below a source moves with it (unless it was moved by hand: pinned);
// - drawings and pictures do not move: a rule, a table or a picture below in the column stops the flow there, and the
//   footer zone at the bottom of the page is never pushed. Text pushed into them is reported (it does not fit).
// Everything here is recomputed from the page as it is (no hidden state but the amounts already applied: flowDy).
import { S, ASC, lineH, lookOf, layoutLines, textLines, pageMeta, effView } from './state.js?v=2.40.3';
import { padRect } from './lib.js?v=2.40.3';

export const hooks = {}; // lineObject(pv, L) → { o } (panels.js), redraw(key), toast(msg, err)
const ctxs = new Map(); // page key → Promise<{ lines, obst, floor }>
export const forget = (key) => { if (key == null) ctxs.clear(); else ctxs.delete(key); };

// ---------- the page: its lines, what does not move, where the footer starts ----------
export function pageCtx(entry) {
  if (!entry.src) return Promise.resolve(null);
  if (!ctxs.has(entry.key)) ctxs.set(entry.key, (async () => {
    const lines = (await textLines(entry)).filter(L => L.angle === 0);
    const meta = await pageMeta(entry), page = meta.page;
    const obst = [];
    try {
      const { pageShapes } = await import('./formdetect.js?v=2.40.3');
      const sh = await pageShapes(page);
      for (const h of sh.H) obst.push([h.x0, h.y - 0.4, h.x1, h.y + 0.4]);
      for (const v of sh.V) obst.push([v.x - 0.4, v.y0, v.x + 0.4, v.y1]);
      for (const r of sh.rects) obst.push([r[0], r[3] - 0.4, r[2], r[3] + 0.4], [r[0], r[1] - 0.4, r[2], r[1] + 0.4]); // a box: its top and bottom edges
      obst.push(...await pictures(page));
    } catch { }
    let v = null; try { v = effView(entry, meta); } catch { }
    const bottom = v ? v[1] : 0, h = v ? v[3] - v[1] : 792;
    // the footer zone: the lowest 7 % of the page (page numbers, revision lines) is never pushed
    const floor = bottom + h * 0.07;
    return { lines, obst, floor };
  })());
  return ctxs.get(entry.key);
}
async function pictures(page) {
  const { OPS } = await import('../vendor/pdf.min.mjs?v=2.40.3');
  const ol = await page.getOperatorList(), out = [];
  let m = [1, 0, 0, 1, 0, 0]; const st = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const IMG = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat].filter(x => x != null));
  let inAnnot = 0;
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.beginAnnotation) { inAnnot++; continue; } if (fn === OPS.endAnnotation) { inAnnot--; continue; }
    if (inAnnot) continue;
    if (fn === OPS.save) st.push(m); else if (fn === OPS.restore) m = st.pop() || m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(m); if (a?.[0]) m = mul(m, a[0]); } else if (fn === OPS.paintFormXObjectEnd) m = st.pop() || m;
    else if (IMG.has(fn)) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      out.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
  }
  return out;
}

// ---------- paragraphs ----------
const styleOf = (L) => [...new Set((L.items || []).filter(it => it.str && it.str.trim()).map(it => it.fontName || L.fontName))].join('|') || L.fontName;
const right = (L) => L.x + L.w;
// The paragraph a line belongs to: the lines above and below it in the same style, evenly spaced, lined up on the left
// (the first may be indented), ending at a short line. → { lines, text, lead, left, width, indent, align } or null
// when the line stands alone (a heading, a table cell, a line with mixed bold/plain words: edited as a line).
export function paragraphOf(all, L) {
  if (L.angle !== 0 || L.ocr) return null;
  const st = styleOf(L); if (st.includes('|')) return null; // bold or italic words inside: kept as a line edit (their look would be lost)
  const like = (a) => a !== L && a.angle === 0 && !a.ocr && Math.abs(a.size - L.size) < L.size * 0.06 && styleOf(a) === st;
  const xo = (a, b) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const near = (a, b) => xo(a, b) > Math.min(a.w, b.w) * 0.5; // same column
  const cand = all.filter(a => a === L || (like(a) && near(a, L)));
  cand.sort((a, b) => b.y - a.y);
  const i0 = cand.indexOf(L);
  const P = [L]; let lead = null;
  const gapOk = (g) => g > L.size * 0.9 && g < L.size * 2.2 && (lead == null || Math.abs(g - lead) < lead * 0.12);
  // downwards: the next line belongs while the line before it was full (a short line ends the paragraph)
  let maxW = L.w;
  for (let k = i0 + 1; k < cand.length; k++) {
    const prev = P[P.length - 1], nx = cand[k], g = prev.y - nx.y;
    if (g < L.size * 0.3) continue; // (a piece on the same baseline)
    if (!gapOk(g) || !near(prev, nx)) break;
    if (prev.w < Math.max(maxW, nx.w) * 0.8 && P.length >= 1 && right(prev) < Math.max(...P.map(right), right(nx)) - L.size * 2) break; // prev was a paragraph's last line
    if (Math.abs(nx.x - Math.min(...P.slice(P.length > 1 ? 1 : 0).map(a => a.x))) > L.size * 0.6 && P.length > 1) break; // not lined up on the left
    lead ??= g; P.push(nx); maxW = Math.max(maxW, nx.w);
  }
  // upwards: the line above belongs if it was full (else it ended the paragraph before) and lines up
  for (let k = i0 - 1; k >= 0; k--) {
    const first = P[0], pv = cand[k], g = pv.y - first.y;
    if (g < L.size * 0.3) continue;
    if (!gapOk(g) || !near(pv, first)) break;
    const maxR = Math.max(...P.map(right), right(pv));
    if (right(pv) < maxR - L.size * 2 && pv.w < maxW * 0.8) break; // a short line: the end of the paragraph above
    // the line we are at was indented (a paragraph's first line): the one above belongs to another paragraph
    const rest = P.slice(1).map(a => a.x); if (rest.length && first.x - Math.min(...rest) > L.size * 0.6) break;
    lead ??= g; P.unshift(pv); maxW = Math.max(maxW, pv.w);
  }
  if (P.length < 2) return null;
  const rest = P.slice(1), left = Math.min(...rest.map(a => a.x));
  const indent = P[0].x - left > P[0].size * 0.5 && P[0].x - left < P[0].size * 8 ? P[0].x - left : 0;
  const lefts = rest.map(a => a.x), rights = P.slice(0, -1).map(right);
  const spread = (v) => Math.max(...v) - Math.min(...v);
  const centers = P.map(a => a.x + a.w / 2);
  let align = 'left';
  if (spread(centers) < L.size * 0.5 && spread(P.map(a => a.x)) > L.size) align = 'center';
  else if (P.length >= 3 && spread(rights) < L.size * 0.4 && spread(lefts) < L.size * 0.4) align = 'justify';
  const x0 = Math.min(...P.map(a => a.x)), width = Math.max(...P.map(right)) - (align === 'center' ? x0 : left) + 0.5;
  // the words: lines joined by a space; a word broken with a hyphen at a line's end is joined again
  let text = '';
  P.forEach((a, k) => {
    const s = a.str.trim();
    if (!k) { text = s; return; }
    if (/[a-z]-$/.test(text) && /^[a-z]/.test(s)) text = text.slice(0, -1) + s; else text += ' ' + s;
  });
  const leads = P.slice(1).map((a, k) => P[k].y - a.y);
  return { lines: P, text, lead: leads.reduce((s2, v) => s2 + v, 0) / leads.length, left: align === 'center' ? x0 : left, width, indent: align === 'center' ? 0 : indent, align };
}
// sync, for the tap (the iPhone keyboard only opens inside it): uses the lines the page view already has
export function paragraphFor(pv, L) {
  const all = pv.lines; if (!all?.length || !pv.entry.src) return null;
  try { return paragraphOf(all, L); } catch { return null; }
}
// the cover of a set of lines: each line's box, padded as a single-line edit pads it
export function coverOf(lines) {
  let r = null;
  for (const L of lines) { const p0 = padRect(L.rect, Math.max(0.6, L.size * 0.06)), h = Math.max(0.8, L.size * 0.12), q = [p0[0] - h, p0[1], p0[2] + h, p0[3] + L.size * 0.06]; r = r ? [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[2]), Math.max(r[3], q[3])] : q; }
  return r;
}

// ---------- the flow ----------
// how much a text grew (+) or shrank (−) against what it replaced, in points
export function deltaOf(o) {
  if (o.type !== 'textedit' || o.moved || o.flow === false || (o.rot || 0) || !o.cover) return 0;
  const n0 = o.para?.n || 1;
  if (o.text === o.orig && !o.para) return 0;
  if (o.para && o.look0 === lookOf(o)) return 0; // (as it was: nothing moves, whatever a font still loading measures)
  const n = Math.max(1, layoutLines(o).length);
  return (n - n0) * lineH(o);
}
const xover = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1;
// What moves where. targets: { key, box (its place before any flow), size }; sources: textedits with Δ ≠ 0.
// A target below a source in its column moves by −Δ (down for growth), unless a drawing or picture lies between them
// in the column (it stops the flow), or the target is in the footer zone. Sums over every source above it.
export function plan(ctx, sources, targets) {
  const dy = new Map(), over = [];
  for (const t of targets) {
    let d = 0;
    for (const s of sources) {
      if (s.id === t.key) continue;
      const sb = s.cover; // where the source was
      const cy = (t.box[1] + t.box[3]) / 2;
      if (!(cy < sb[1]) || !xover(sb, t.box)) continue;
      if (t.box[3] < ctx.floor) continue; // the footer zone does not move
      const col = [Math.max(sb[0], t.box[0]), 0, Math.min(sb[2], t.box[2]), 0];
      const blocked = ctx.obst.some(b => b[3] <= sb[1] + 0.5 && b[1] >= t.box[3] - 0.5 && xover(b, col) && !(b[1] >= sb[1] - 3 && b[3] <= sb[1] + 0.5 && b[0] >= sb[0] - 2 && b[2] <= sb[2] + 2));
      if (blocked) continue;
      d -= s.delta;
    }
    if (d) dy.set(t.key, d);
  }
  return dy;
}
// Apply the flow on a page: make, move and remove the moved lines, shift the edits below. Called after every change
// to a page's objects (cheap when nothing flows). → { overflow } (lines pushed into a drawing, the footer or off the page)
let busy = 0;
export async function reconcile(pv) {
  const e = pv?.entry; if (!e?.src) return null;
  const anyFlow = e.objs.some(o => o.type === 'textedit' && (o.moved || o.flowDy || deltaOf(o)));
  if (!anyFlow) return null;
  const ctx = await pageCtx(e); if (!ctx) return null;
  if (busy) return null; busy++;
  try {
    const edits = e.objs.filter(o => o.type === 'textedit' && !o.moved);
    const sources = edits.map(o => ({ id: o.id, cover: o.cover, delta: deltaOf(o) })).filter(s => s.delta);
    const owned = new Set(); for (const o of edits) for (const id of (o.lineIds || [o.lineId])) owned.add(id);
    const lineT = ctx.lines.filter(L => !owned.has(L.id)).map(L => ({ key: 'L:' + L.id, box: L.rect, L }));
    const objT = edits.filter(o => !o.pinned).map(o => ({ key: o.id, box: o.cover, o }));
    const dy = plan(ctx, sources, [...lineT, ...objT]);
    let changed = false, overflow = 0;
    // moved lines
    const movedBy = new Map(e.objs.filter(o => o.moved).map(o => [o.lineId, o]));
    for (const t of lineT) {
      const d = dy.get(t.key) || 0, had = movedBy.get(t.L.id);
      if (!d) { if (had) { e.objs = e.objs.filter(o => o !== had); changed = true; } continue; }
      let o = had;
      if (!o) {
        const made = hooks.lineObject?.(pv, t.L); if (!made) continue;
        o = made.o; o.moved = true; o.flowDy = 0; o.place = null; delete o.line; e.objs.push(o); changed = true;
      }
      if (o.flowDy !== d) { shift(o, d - (o.flowDy || 0)); o.flowDy = d; changed = true; }
      const nr = [t.L.rect[0], t.L.rect[1] + d, t.L.rect[2], t.L.rect[3] + d];
      const hits = (b) => b[0] < nr[2] && b[2] > nr[0] && b[1] < nr[3] - 0.5 && b[3] > nr[1] + 0.5;
      const bad = nr[1] < ctx.floor || ctx.obst.some(b => hits(b) && !(b[1] > t.L.rect[1] - 0.5 && b[3] < t.L.rect[3] + 0.5)) || lineT.some(u => !dy.get(u.key) && u !== t && hits(u.L.rect));
      if (bad) overflow++;
      if (!!o.over !== bad) { if (bad) o.over = true; else delete o.over; changed = true; } // (marked red on the page until it fits again)
    }
    // edits below a source move with the text around them
    for (const t of objT) {
      const d = dy.get(t.key) || 0, o = t.o;
      if ((o.flowDy || 0) !== d) { shift(o, d - (o.flowDy || 0)); o.flowDy = d || undefined; changed = true; }
    }
    if (changed) hooks.redraw?.(e.key);
    const was = e.flowOver || 0; e.flowOver = overflow;
    if (overflow !== was) hooks.props?.();
    if (overflow > was) hooks.toast?.(`${overflow} line${overflow > 1 ? 's' : ''} pushed down no longer fit${overflow > 1 ? '' : 's'} – into a drawing, the footer or past the page end. They are marked red: shorten the text, or choose “Text below: stays”.`, true);
    return { overflow, changed };
  } finally { busy--; }
}
function shift(o, d) {
  if (!d) return;
  o.rect = [o.rect[0], o.rect[1] + d, o.rect[2], o.rect[3] + d];
  if (o.moved) o.cover = o.cover; // (a moved line's cover stays on the old place: it hides the line there)
}
// run reconcile after the current change has been drawn (coalesced per page)
const pending = new Map();
export function schedule(pv) {
  if (!pv?.entry) return;
  const k = pv.entry.key; if (pending.has(k)) return;
  pending.set(k, Promise.resolve().then(() => reconcile(pv)).catch(err => console.warn('flow', err)).finally(() => pending.delete(k)));
}
export const settled = () => Promise.all([...pending.values()]);

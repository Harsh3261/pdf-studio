// Text that flows (2.40). A PDF has no flow: every line sits at a fixed place. When an edit makes a text grow or shrink
// (Enter, a longer sentence that wraps onto another line, a deleted line), the lines below it in the same column are
// moved down or up by the same amount, so the page still reads in order:
// - an edited line or paragraph (a 'textedit') whose number of lines changed is a SOURCE: it moves what is below it in
//   its column by the change (Δ lines × its line spacing);
// - a PDF line below a source becomes a MOVED line: covered where it was, retyped (matched font) where it now goes; when
//   nothing pushes it any more it goes back to being the PDF's own line (the moved copy is removed);
// - an edited line or paragraph below a source moves with it (unless it was moved by hand: pinned);
// - drawings and pictures move too (2.41): touching drawings make one block (a table: its rules and boxes, with the
//   text inside it), and a block below a source in its column moves as a whole; a drawing that reaches above the
//   source (a page frame, a sidebar rule) and the footer zone stay. Moved content that runs into something that stays,
//   or into the footer, is marked red. On screen a moved block is shown as the page's own picture of it, moved; when
//   saved, the page's own drawing operators and letters are moved (exactly: nothing is redrawn).
// Everything here is recomputed from the page as it is (no hidden state but the amounts already applied: flowDy).
import { S, ASC, lineH, lookOf, isInert, layoutLines, textLines, pageMeta, effView } from './state.js?v=2.41.5';
import { padRect, uid } from './lib.js?v=2.41.5';

export const hooks = {}; // lineObject(pv, L) → { o } (panels.js), redraw(key), toast(msg, err)
const ctxs = new Map(), ready = new Map(); // page key → Promise<context> / the context once known
export const forget = (key) => { if (key == null) { ctxs.clear(); ready.clear(); } else { ctxs.delete(key); ready.delete(key); } };

// ---------- the page: its lines, what does not move, where the footer starts ----------
export function pageCtx(entry) {
  if (!entry.src) return Promise.resolve(null);
  if (!ctxs.has(entry.key)) ctxs.set(entry.key, (async () => {
    const lines = (await textLines(entry)).filter(L => L.angle === 0);
    const meta = await pageMeta(entry), page = meta.page;
    let items = [];
    try { items = await graphics(page); } catch { }
    let v = null; try { v = effView(entry, meta); } catch { }
    const pageArea = v ? (v[2] - v[0]) * (v[3] - v[1]) : 612 * 792;
    items = items.filter(r => (r[2] - r[0]) * (r[3] - r[1]) < pageArea * 0.6); // a page-sized background is not a block
    // rules: thin lines, and the top and bottom edges of boxes (a table's rows) – text on the two sides of one is never
    // one paragraph
    const rules = []; for (const r of items) { const w = r[2] - r[0], hh = r[3] - r[1]; if (w < 3) continue; if (hh <= 2.6) rules.push(r); else rules.push([r[0], r[1] - 0.5, r[2], r[1] + 0.5], [r[0], r[3] - 0.5, r[2], r[3] + 0.5]); }
    const blocks = blocksOf(items);
    const inBlock = new Map(); // line id → block index (a line inside a block moves with it)
    for (const L of lines) { const cx = (L.rect[0] + L.rect[2]) / 2, cy = (L.rect[1] + L.rect[3]) / 2; const k = blocks.findIndex(b => cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3]); if (k >= 0) inBlock.set(L.id, k); }
    const bottom = v ? v[1] : 0, h = v ? v[3] - v[1] : 792;
    // the footer zone: the lowest 7 % of the page (page numbers, revision lines) is never pushed
    const floor = bottom + h * 0.07;
    const out = { lines, blocks, inBlock, floor, rules };
    ready.set(entry.key, out); return out;
  })());
  return ctxs.get(entry.key);
}
// every drawing on the page as a box: painted paths (rules, boxes, shapes), pictures, embedded drawings (forms)
export async function graphics(page) {
  const { OPS } = await import('../vendor/pdf.min.mjs?v=2.41.5');
  const ol = await page.getOperatorList(), out = [];
  let m = [1, 0, 0, 1, 0, 0]; const st = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const box = (x0, y0, x1, y1) => { const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]); const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const IMG = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat].filter(x => x != null));
  const PAINT = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  let inAnnot = 0, form = 0;
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.beginAnnotation) { inAnnot++; continue; } if (fn === OPS.endAnnotation) { inAnnot--; continue; }
    if (inAnnot) continue;
    if (fn === OPS.save) st.push(m); else if (fn === OPS.restore) m = st.pop() || m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(m); if (a?.[0]) m = mul(m, a[0]); if (!form && a?.[1]) out.push(box(...a[1])); form++; }
    else if (fn === OPS.paintFormXObjectEnd) { m = st.pop() || m; form--; }
    else if (form) continue; // (inside an embedded drawing: its box counts)
    else if (IMG.has(fn)) out.push(box(0, 0, 1, 1));
    else if (fn === OPS.constructPath && PAINT.has(ol.fnArray[i + 1])) {
      let mm = a?.[2];
      if (!(mm && mm.length === 4 && isFinite(mm[0]))) { const c = a?.[1] || []; const xs = [], ys = []; for (let k = 0; k + 1 < c.length; k += 2) { xs.push(c[k]); ys.push(c[k + 1]); } if (!xs.length) continue; mm = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
      out.push(box(mm[0], mm[1], mm[2], mm[3]));
    }
  }
  return out;
}
// drawings that touch (within 1.5 pt) are one block: a table's rules and boxes, a framed picture
export function blocksOf(items) {
  const n = items.length, par = items.map((_, i) => i), find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const T = 1.5, touch = (a, b) => a[0] <= b[2] + T && b[0] <= a[2] + T && a[1] <= b[3] + T && b[1] <= a[3] + T;
  const idx = items.map((r, i) => i).sort((i, j) => items[i][0] - items[j][0]);
  for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) { const a = items[idx[x]], b = items[idx[y]]; if (b[0] > a[2] + T) break; if (touch(a, b)) par[find(idx[x])] = find(idx[y]); }
  const by = new Map(); items.forEach((r, i) => { const k = find(i), b = by.get(k); by.set(k, b ? [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])] : r.slice()); });
  return [...by.values()];
}

// ---------- paragraphs ----------
export const mainFont = (L) => { const n = new Map(); for (const it of L.items || []) if (it.str?.trim()) n.set(it.fontName || L.fontName, (n.get(it.fontName || L.fontName) || 0) + it.str.trim().length); let best = L.fontName, m = -1; for (const [k, v] of n) if (v > m) { best = k; m = v; } return best; };
const styleOf = (L) => [...new Set((L.items || []).filter(it => it.str && it.str.trim()).map(it => it.fontName || L.fontName))].join('|') || L.fontName;
const right = (L) => L.x + L.w;
// The paragraph a line belongs to: the lines above and below it in the same style, evenly spaced, lined up on the left
// (the first may be indented), ending at a short line. → { lines, text, lead, left, width, indent, align } or null
// when the line stands alone (a heading, a table cell, a line with mixed bold/plain words: edited as a line).
export function paragraphOf(all, L, rules = []) {
  if (L.angle !== 0 || L.ocr) return null;
  // lines of one paragraph share their main font (a bold or italic word inside keeps its look when edited: 2.41.2)
  const main = mainFont(L);
  const like = (a) => a !== L && a.angle === 0 && !a.ocr && Math.abs(a.size - L.size) < L.size * 0.06 && mainFont(a) === main;
  const xo = (a, b) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const near = (a, b) => xo(a, b) > Math.min(a.w, b.w) * 0.5; // same column
  const ruled = (a, b) => { const hi = Math.max(a.y, b.y), lo = Math.min(a.y, b.y); return rules.some(r => (r[1] + r[3]) / 2 < hi && (r[1] + r[3]) / 2 > lo && r[0] < Math.min(right(a), right(b)) && r[2] > Math.max(a.x, b.x)); }; // a rule between them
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
    if (!gapOk(g) || !near(prev, nx) || ruled(prev, nx)) break;
    if (prev.w < Math.max(maxW, nx.w) * 0.8 && P.length >= 1 && right(prev) < Math.max(...P.map(right), right(nx)) - L.size * 2) break; // prev was a paragraph's last line
    if (Math.abs(nx.x - Math.min(...P.slice(P.length > 1 ? 1 : 0).map(a => a.x))) > L.size * 0.6 && P.length > 1) break; // not lined up on the left
    lead ??= g; P.push(nx); maxW = Math.max(maxW, nx.w);
  }
  // upwards: the line above belongs if it was full (else it ended the paragraph before) and lines up
  for (let k = i0 - 1; k >= 0; k--) {
    const first = P[0], pv = cand[k], g = pv.y - first.y;
    if (g < L.size * 0.3) continue;
    if (!gapOk(g) || !near(pv, first) || ruled(pv, first)) break;
    const maxR = Math.max(...P.map(right), right(pv));
    if (right(pv) < maxR - L.size * 2 && pv.w < maxW * 0.8) break; // a short line: the end of the paragraph above
    // the line we are at was indented (a paragraph's first line): the one above belongs to another paragraph
    const rest = P.slice(1).map(a => a.x); if (rest.length && first.x - Math.min(...rest) > L.size * 0.6) break;
    lead ??= g; P.unshift(pv); maxW = Math.max(maxW, pv.w);
  }
  if (P.length < 2) return null;
  // running text: the lines before the last carry several words across some width (not a column of figures or units)
  if (P.slice(0, -1).some(a => a.str.trim().split(/\s+/).length < 3 || a.w < a.size * 8) || P.some(a => /\S {3,}\S/.test(a.str) || (a.items || []).some(it => !it.str.trim() && it.w > a.size * 1.2))) return null;
  // columns: cells after a wide gap starting at the same x on most of the lines (a table with no rules between rows)
  const starts = P.map(a => { const r = []; (a.items || []).forEach((it, k) => { if (!it.str.trim() && it.w > a.size * 0.5 && a.items[k + 1]) r.push(a.items[k + 1].x); }); return r; });
  const need = Math.max(2, Math.ceil(P.length * 0.6));
  if (starts.flat().some(x => starts.filter(r => r.some(v => Math.abs(v - x) < 0.8)).length >= need)) return null;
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
// Edit by paragraph ('para', the default) or line by line ('line'): kept on this device
let by = (() => { try { return localStorage.getItem('pdfstudio.editBy') === 'line' ? 'line' : 'para'; } catch { return 'para'; } })();
export function editBy(v) { if (v === 'line' || v === 'para') { by = v; try { localStorage.setItem('pdfstudio.editBy', v); } catch { } } return by; }
export function paragraphFor(pv, L) {
  if (by === 'line') return null;
  const all = pv.lines; if (!all?.length || !pv.entry.src) return null;
  try { return paragraphOf(all, L, ready.get(pv.entry.key)?.rules || []); } catch { return null; }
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
const center = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
const inside = (p, r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3];
// the place an edit replaced (before any flow moved it)
export const home = (o) => o.cover0 || o.cover;
// Where everything goes. A target (a line, a block, an edit) below a source in the source's column moves by −Δ of
// that source (down when it grew); the moves of every source above it add up. A line is below when its middle is;
// a block only when all of it is (a drawing reaching above the edit – a page frame – stays). The footer zone stays.
export function layout(ctx, objs) {
  const edits = objs.filter(o => o.type === 'textedit' && !o.moved);
  const sources = edits.map(o => ({ id: o.id, cover: home(o), delta: deltaOf(o) })).filter(s => s.delta);
  const owned = new Set(); for (const o of edits) for (const id of (o.lineIds || [o.lineId])) owned.add(id);
  const below = (t, sb, whole) => (whole ? t.box[3] <= sb[1] + 1 : center(t.box)[1] < sb[1]) && xover(sb, t.box) && (whole ? t.box[1] >= ctx.floor : t.box[3] >= ctx.floor); // a block reaching into the footer zone stays
  const dyOf = (t, whole, self) => { let d = 0; for (const s of sources) if (s.id !== self && below(t, s.cover, whole)) d -= s.delta; return d; };
  const blockDy = ctx.blocks.map((box) => dyOf({ box }, true));
  // an edit inside a block goes with the block; else by its own place
  const blockOf = (r) => ctx.blocks.findIndex(b => inside(center(r), b));
  const objDy = new Map(), objBlock = new Map();
  for (const o of edits) { if (o.pinned) continue; const k = blockOf(home(o)); objBlock.set(o.id, k); objDy.set(o.id, k >= 0 ? blockDy[k] : dyOf({ box: home(o) }, false, o.id)); }
  const lineDy = new Map();
  for (const L of ctx.lines) { if (owned.has(L.id)) continue; const k = ctx.inBlock.get(L.id); lineDy.set(L.id, k != null ? blockDy[k] : dyOf({ box: L.rect }, false)); }
  // what no longer fits: a moved line or block running into something that stays, or into the footer zone
  const still = [...ctx.lines.filter(L => !owned.has(L.id) && !lineDy.get(L.id) && !ctx.inBlock.has(L.id)).map(L => L.rect), ...ctx.blocks.filter((b, k) => !blockDy[k])];
  const hits = (r, b) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] - 0.5 && b[3] > r[1] + 0.5;
  const contains = (b, r) => b[0] <= r[0] + 0.5 && b[1] <= r[1] + 0.5 && b[2] >= r[2] - 0.5 && b[3] >= r[3] - 0.5;
  const bad = (r0, d) => { if (!d) return false; const r = [r0[0], r0[1] + d, r0[2], r0[3] + d]; return r[1] < ctx.floor || still.some(b => b !== r0 && hits(r, b) && !contains(b, r0)); };
  const overLines = new Set(ctx.lines.filter(L => !ctx.inBlock.has(L.id) && bad(L.rect, lineDy.get(L.id))).map(L => L.id));
  const overBlocks = new Set(ctx.blocks.map((b, k) => bad(b, blockDy[k]) ? k : -1).filter(k => k >= 0));
  return { sources, owned, lineDy, blockDy, objDy, objBlock, overLines, overBlocks };
}
// Apply the flow on a page: make, move and remove the moved lines, shift the edits below, list the moved blocks
// (shown moved by the page view). Called after every change to a page's objects (cheap when nothing flows).
let busy = 0;
// An edit whose text now runs over other text of the page (a cell grown into the next one, a line into a label): marked
// (o.clash), so it is never silent (2.41.3). Only text that stays (not covered by an edit, not moved) counts.
async function clashes(e) {
  const eds = e.objs.filter(o => o.type === 'textedit' && !o.moved && !(o.rot || 0) && !isInert(o));
  let changed = false;
  if (eds.length) {
    const ctx = await pageCtx(e); if (!ctx) return false;
    const P = layout(ctx, e.objs);
    const still = ctx.lines.filter(L => !P.owned.has(L.id) && !P.lineDy.get(L.id) && !L.ocr);
    for (const o of eds) {
      const r = o.rect, hit = still.some(L => { const q = L.rect, w = Math.min(r[2], q[2]) - Math.max(r[0], q[0]), h = Math.min(r[3], q[3]) - Math.max(r[1], q[1]); return w > Math.min(L.size, 4) && h > (q[3] - q[1]) * 0.4; });
      if (!!o.clash !== hit) { if (hit) o.clash = true; else delete o.clash; changed = true; }
    }
  }
  for (const o of e.objs) if (o.clash && !eds.includes(o)) { delete o.clash; changed = true; }
  const n = e.objs.filter(o => o.clash).length; if (n !== (e.clashes || 0)) { e.clashes = n; changed = true; }
  return changed;
}
export async function reconcile(pv) {
  const e = pv?.entry; if (!e?.src) return null;
  if (await clashes(e).catch(() => false)) { hooks.redraw?.(e.key); hooks.props?.(); }
  const anyFlow = e.objs.some(o => o.type === 'textedit' && (o.moved || o.flowDy || deltaOf(o))) || e.flowBlocks?.length;
  if (!anyFlow) return null;
  const ctx = await pageCtx(e); if (!ctx) return null;
  if (busy) return null; busy++;
  try {
    const P = layout(ctx, e.objs);
    let changed = false;
    // moved lines (outside blocks): retyped where they now go (on screen; the saved file moves the page's own letters)
    const movedBy = new Map(e.objs.filter(o => o.moved).map(o => [o.lineId, o]));
    for (const L of ctx.lines) {
      if (P.owned.has(L.id)) continue;
      const d = ctx.inBlock.has(L.id) ? 0 : (P.lineDy.get(L.id) || 0), had = movedBy.get(L.id);
      if (!d) { if (had) { e.objs = e.objs.filter(o => o !== had); changed = true; } continue; }
      let o = had;
      if (!o) {
        const made = hooks.lineObject?.(pv, L); if (!made) continue;
        o = made.o; o.id = o.id || uid(); o.moved = true; o.flowDy = 0; o.place = null; delete o.line; e.objs.push(o); changed = true;
      }
      if (o.flowDy !== d) { shift(o, d - (o.flowDy || 0), false); o.flowDy = d; changed = true; }
      const bad = P.overLines.has(L.id);
      if (!!o.over !== bad) { if (bad) o.over = true; else delete o.over; changed = true; } // (marked red on the page until it fits again)
    }
    // edits move with the text around them (inside a block: their cover too, over the block's moved picture)
    for (const o of e.objs) {
      if (o.type !== 'textedit' || o.moved || o.pinned) continue;
      const d = P.objDy.get(o.id) || 0, inB = (P.objBlock.get(o.id) ?? -1) >= 0;
      if ((o.flowDy || 0) !== d || !!o.cover0 !== (inB && !!d)) {
        const was = o.flowDy || 0;
        if (o.cover0) { o.cover = o.cover0; delete o.cover0; }
        shift(o, d - was, false); o.flowDy = d || undefined;
        if (inB && d) { o.cover0 = o.cover; o.cover = [o.cover[0], o.cover[1] + d, o.cover[2], o.cover[3] + d]; }
        changed = true;
      }
    }
    // moved blocks (tables, pictures, rules): the page view shows them moved
    const blocks = ctx.blocks.map((box, k) => ({ box: padRect(box, 1.2), dy: P.blockDy[k], over: P.overBlocks.has(k) })).filter(b => b.dy); // (padded: a rule's own width reaches past its line)
    // moved lines too are shown as the page's own picture of them (exact look: bold words, its own font)
    for (const L of ctx.lines) { if (P.owned.has(L.id) || ctx.inBlock.has(L.id)) continue; const d = P.lineDy.get(L.id); if (d) blocks.push({ box: padRect(L.rect, 0.6), dy: d, over: P.overLines.has(L.id), line: 1 }); }
    e.flowLineDy = new Map(ctx.lines.filter(L => ctx.inBlock.has(L.id) && P.lineDy.get(L.id)).map(L => [L.id, P.lineDy.get(L.id)]));
    if (JSON.stringify(blocks) !== JSON.stringify(e.flowBlocks || [])) { e.flowBlocks = blocks; changed = true; }
    if (changed) hooks.redraw?.(e.key);
    const overflow = P.overLines.size + P.overBlocks.size, was = e.flowOver || 0; e.flowOver = overflow;
    if (overflow !== was) hooks.props?.();
    if (overflow > was) hooks.toast?.(`${overflow} ${overflow > 1 ? 'things' : 'thing'} pushed down no longer fit${overflow > 1 ? '' : 's'} – into text or a drawing that stays, or the footer. Marked red: shorten the text, or choose “Text below: stays”.`, true);
    return { overflow, changed };
  } finally { busy--; }
}
function shift(o, d) {
  if (!d) return;
  o.rect = [o.rect[0], o.rect[1] + d, o.rect[2], o.rect[3] + d];
}
// The whole plan for a page, for saving: the same as on screen, from the page itself
export async function planFor(entry) {
  const ctx = await pageCtx(entry); if (!ctx) return null;
  const P = layout(ctx, entry.objs);
  if (![...P.lineDy.values()].some(Boolean) && !P.blockDy.some(Boolean)) return null;
  return { ctx, ...P };
}
// run reconcile after the current change has been drawn (coalesced per page)
const pending = new Map();
export function schedule(pv) {
  if (!pv?.entry) return;
  const k = pv.entry.key; if (pending.has(k)) return;
  pending.set(k, Promise.resolve().then(() => reconcile(pv)).catch(err => console.warn('flow', err)).finally(() => pending.delete(k)));
}
export const settled = () => Promise.all([...pending.values()]);

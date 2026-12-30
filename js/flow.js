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
import { S, ASC, lineH, lookOf, isInert, layoutLines, layoutRich, lineDrops, textLines, pageMeta, effView, srcById } from './state.js?v=3.13.0';
import { padRect, uid, PL, pagePic } from './lib.js?v=3.13.0';

export const hooks = {}; // lineObject(pv, L) → { o } (panels.js), redraw(key), toast(msg, err)
const ctxs = new Map(), ready = new Map(); // page key → Promise<context> / the context once known
export const forget = (key) => { if (key == null) { ctxs.clear(); ready.clear(); } else { ctxs.delete(key); ready.delete(key); } };

// ---------- the page: its lines, what does not move, where the footer starts ----------
// a line whose words all stand far apart (a table's header written as one line over its columns: "Loops   Trees
// Traces") is taken as one line per word group, so each can go with its column (2.43.6) – never ordinary text, where
// words sit a space apart
function splitWide(L) {
  const toks = []; // words and gaps along the line
  for (const it of L.items || []) {
    if (!it.str) continue;
    if (!it.str.trim()) { toks.push({ gap: it.w, x: it.x }); continue; }
    const per = it.w / Math.max(1, it.str.length); let x = it.x;
    for (const part of it.str.split(/( {2,})/)) { if (!part) continue; if (/^ +$/.test(part)) toks.push({ gap: part.length * per, x, inner: part.length }); else toks.push({ w: part, x, x1: x + part.length * per, fontName: it.fontName, size: it.size }); x += part.length * per; }
  }
  const words = toks.filter(t => t.w != null), gaps = toks.filter(t => t.gap != null && t !== toks[0] && t !== toks.at(-1));
  if (words.length < 3) return [L];
  const wide = (g) => g.gap >= L.size * 1.0 || (g.inner || 0) >= 3;
  // groups: words joined by ordinary spaces (a single space inside "Trees/Loop" or "Lab No") stay together
  const groups = []; let cur = null;
  for (const t of toks) { if (t.w != null) { if (!cur) groups.push(cur = { words: [t] }); else cur.words.push(t); } else if (t.gap != null && cur && wide(t)) cur = null; }
  if (groups.length < 3 || gaps.filter(wide).length < groups.length - 1) return [L];
  // every space in the line between groups is wide, and there are few ordinary spaces (not a paragraph's line)
  const narrow = gaps.filter(g => !wide(g)).length; if (narrow > groups.length) return [L];
  return groups.map((g, n) => { const x0 = g.words[0].x, x1 = g.words.at(-1).x1, str = g.words.map(w => w.w).join(' ');
    return { ...L, id: `${L.id}~${n}`, split: L.id, str, x: x0, w: x1 - x0, rect: [x0, L.rect[1], x1, L.rect[3]], items: [{ str, x: x0, w: x1 - x0, fontName: g.words[0].fontName, size: g.words[0].size }] }; });
}
export function pageCtx(entry) {
  if (!entry.src) return Promise.resolve(null);
  if (!ctxs.has(entry.key)) ctxs.set(entry.key, (async () => {
    const lines = (await textLines(entry)).filter(L => L.angle === 0).flatMap(splitWide);
    const meta = await pageMeta(entry), page = meta.page;
    let items = [];
    try { items = await graphics(page); } catch { }
    let v = null; try { v = effView(entry, meta); } catch { }
    const pageArea = v ? (v[2] - v[0]) * (v[3] - v[1]) : 612 * 792;
    items = items.filter(r => (r[2] - r[0]) * (r[3] - r[1]) < pageArea * 0.6); // a page-sized background is not a block
    // what lies wholly outside the page as shown (its crop box) is not on the page: printer's crop and registration marks,
    // a print-shop slug line (2.45.8: a mark at mid-height was taken for the next page's header and one at the bottom
    // for its first content – text carried on to that page went to its bottom, over what was there)
    const shown = (r) => !v || (Math.min(r[2], v[2]) - Math.max(r[0], v[0]) > -0.01 && Math.min(r[3], v[3]) - Math.max(r[1], v[1]) > -0.01 && !(r[2] <= v[0] + 0.01 || r[0] >= v[2] - 0.01 || r[3] <= v[1] + 0.01 || r[1] >= v[3] - 0.01));
    items = items.filter(shown);
    if (v) for (let k = lines.length - 1; k >= 0; k--) if (!shown(lines[k].rect)) lines.splice(k, 1);
    // rules: thin lines, and the top and bottom edges of boxes (a table's rows) – text on the two sides of one is never
    // one paragraph
    const rules = []; for (const r of items) { const w = r[2] - r[0], hh = r[3] - r[1]; if (w < 3) continue; if (hh <= 2.6) rules.push(r); else rules.push([r[0], r[1] - 0.5, r[2], r[1] + 0.5], [r[0], r[3] - 0.5, r[2], r[3] + 0.5]); }
    const vrules = items.filter(r => r[2] - r[0] <= 2.6 && r[3] - r[1] > 5); // (column lines of a table)
    const blocks = blocksOf(items);
    // a line with a marker or a box behind some of its words is one thing with it (3.14.0): moved, only the marked words were shown, the rest of the line was gone from the screen
    for (const L of lines) {
      const mine = blocks.filter(b => b[3] - b[1] > 2.6 && b[3] - b[1] < L.size * 2.2 && Math.min(b[2], L.rect[2]) - Math.max(b[0], L.rect[0]) > 2 && Math.min(b[3], L.rect[3]) - Math.max(b[1], L.rect[1]) > L.size * 0.5 && !(b[0] < L.rect[0] + 1.5 && b[2] > L.rect[2] - 1.5)); if (!mine.length) continue;
      const u = [L.rect, ...mine].reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]); for (const b of mine) blocks.splice(blocks.indexOf(b), 1); blocks.push(u);
    }
    const inBlock = new Map(); // line id → block index (a line inside a block moves with it)
    for (const L of lines) { const cx = (L.rect[0] + L.rect[2]) / 2, cy = (L.rect[1] + L.rect[3]) / 2; const k = blocks.findIndex(b => cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3]); if (k >= 0) inBlock.set(L.id, k); }
    const bottom = v ? v[1] : 0, h = v ? v[3] - v[1] : 792;
    // the footer zone: the lowest 7 % of the page (page numbers, revision lines) is never pushed;
    // also protect stacked small footer lines (e.g. 6 pt legal/URL footers even when pushed body text sits close above)
    // and isolated running footers / page numbers within the bottom 18 % (e.g. book footers like "CREATIVITY 37")
    let floor = bottom + h * 0.07;
    const nonOcr = lines.filter(L => !L.ocr);
    const szList = nonOcr.map(L => L.size).sort((a, b) => a - b);
    const bodySize = szList.length ? szList[Math.floor(szList.length * 0.5)] : 10;
    const lowBand = bottom + h * 0.18;
    const sortedY = nonOcr.filter(L => L.rect[1] < lowBand + 80).sort((a, b) => a.rect[1] - b.rect[1]);
    // Pass 1: any line partially/fully inside the 7% floor zone, plus tightly stacked same-size small footer lines directly above it
    for (const L of sortedY) {
      if (L.rect[3] > bottom + h * 0.14) continue;
      if (L.rect[1] < floor + 1.5) {
        floor = Math.max(floor, L.rect[3] + 2);
      } else if (L.size <= Math.min(8.5, bodySize * 0.85) && L.rect[1] - floor < L.size * 1.6) {
        floor = Math.max(floor, L.rect[3] + 2);
      }
    }
    const same = (x) => x.trim().replace(/\d+/g, '#').toLowerCase(), near = (await Promise.all(S.pages.filter(p => p.src === entry.src && p !== entry && Math.abs(p.idx - entry.idx) <= 2).map(p => textLines(p).catch(() => [])))).flat().filter(M => M.angle === 0);
    // Pass 2: isolated small footers (<= 7.5 pt & smaller than body) or standalone running footers / page numbers in the bottom 18%
    for (const L of sortedY) {
      if (L.rect[3] > lowBand || L.rect[3] + 2 <= floor) continue;
      const t = L.str.trim();
      const isSmallFooter = L.size <= 7.5 && L.size < bodySize * 0.85;
      // (a short line of body text standing alone low on the page is not a footer, 1.7.1: text pushed past it was no
      //  longer carried on to the next page. A footer has the page's number, is small, or stands there on other pages too)
      const isRunningFooter = (L.size <= 8.5 && L.size < bodySize * 0.95) || /^\d+$/.test(t) || (t.length <= 42 && /^\d+\b|\b\d+$/.test(t)) || near.some(M => Math.abs(M.y - L.y) < 4 && same(M.str) === same(t));
      if (!isSmallFooter && !isRunningFooter) continue;
      const above = sortedY.find(M => M.rect[1] > L.rect[3] + 2);
      const gap = above ? above.rect[1] - L.rect[3] : Infinity;
      if ((isSmallFooter && (!above || gap > 6 || above.size > L.size + 1)) || (isRunningFooter && (!above || gap > 14))) {
        floor = Math.max(floor, L.rect[3] + 2);
      }
    }
    // the header zone: the top 8 % (running titles, document numbers) – what continues from the page before goes under it
    const ceil = (v ? v[3] : 792) - h * 0.08;
    const out = { key: entry.key, lines, blocks, inBlock, floor, ceil, rules, vrules, items, left: v ? v[0] : 0, right: v ? v[2] : 612 };
    try { out.spacing = await spacings(page); } catch { out.spacing = []; }
    ready.set(entry.key, out); return out;
  })());
  return ctxs.get(entry.key);
}
// the spacing between letters and between words that the page sets for its text (3.9.0): [{ x, y, tc, tw, size }] where each piece of text starts, in points
export async function spacings(page) {
  const { OPS: O } = await import('../vendor/pdf.min.mjs?v=3.13.0'), ol = await page.getOperatorList(), out = [], mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  let s = { m: [1, 0, 0, 1, 0, 0], tc: 0, tw: 0, fs: 1, h: 1, ld: 0 }, tm = [1, 0, 0, 1, 0, 0], lm = tm, any = false; const st = [], move = (x, y) => { lm = mul(lm, [1, 0, 0, 1, x, y]); tm = lm; }, flat = (a) => Array.isArray(a?.[0]) || ArrayBuffer.isView(a?.[0]) ? a[0] : a;
  for (let i = 0; i < ol.fnArray.length; i++) { const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === O.save) st.push({ ...s }); else if (fn === O.restore) s = st.pop() || s; else if (fn === O.transform) s.m = mul(s.m, a);
    else if (fn === O.paintFormXObjectBegin) { st.push({ ...s }); if (a?.[0]) s.m = mul(s.m, a[0]); } else if (fn === O.paintFormXObjectEnd) s = st.pop() || s;
    else if (fn === O.setCharSpacing) s.tc = a[0]; else if (fn === O.setWordSpacing) s.tw = a[0]; else if (fn === O.setHScale) s.h = a[0] / 100; else if (fn === O.setLeading) s.ld = -a[0]; else if (fn === O.setFont) s.fs = a[1];
    else if (fn === O.beginText) tm = lm = [1, 0, 0, 1, 0, 0]; else if (fn === O.setTextMatrix) tm = lm = [...flat(a)]; else if (fn === O.moveText) move(a[0], a[1]); else if (fn === O.setLeadingMoveText) { s.ld = a[1]; move(a[0], a[1]); } else if (fn === O.nextLine) move(0, s.ld);
    else if (fn === O.showText || fn === O.showSpacedText) { const g = flat(a) || [], M = mul(s.m, tm), kx = Math.hypot(M[0], M[1]); if (s.tc || s.tw) any = true; out.push({ x: M[4], y: M[5], tc: s.tc * s.h * kx, tw: s.tw * s.h * kx, size: Math.abs(s.fs) * Math.hypot(M[2], M[3]) });
      let w = 0; for (const c of g) w += typeof c === 'number' ? -c * s.fs / 1000 : c ? (c.width || 0) * s.fs / 1000 + s.tc + (c.isSpace || c.unicode === ' ' ? s.tw : 0) : 0; tm = mul(tm, [1, 0, 0, 1, w * s.h, 0]); } }
  out.any = any; return out;
}
// the spacing set where a piece of text starts; null when not known
export function spacingAt(entry, x, y, size) { const S = ready.get(entry.key)?.spacing; if (!S) return null; let b = null, bd = size * 1.2; for (const q of S) { if (Math.abs(q.y - y) > size * 0.12) continue; const d = x - q.x; if (d > -size * 0.15 && (Math.abs(d) < bd || d >= 0 && (!b || q.x > b.x))) { b = q; bd = Math.abs(d); } } return b; }
// every drawing on the page as a box: painted paths (rules, boxes, shapes), pictures, embedded drawings (forms)
export async function graphics(page) {
  const { OPS } = await import('../vendor/pdf.min.mjs?v=3.13.0');
  const ol = await page.getOperatorList(), out = [];
  let m = [1, 0, 0, 1, 0, 0]; const st = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const box = (x0, y0, x1, y1) => { const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]); const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const IMG = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat].filter(x => x != null));
  const PAINT = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  let inAnnot = 0, form = 0; const v = page.view || [0, 0, 612, 792], whole = (v[2] - v[0]) * (v[3] - v[1]) * 0.6, open = []; // (a drawing as large as the page is the page: what is in it counts, 3.14.0)
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.beginAnnotation) { inAnnot++; continue; } if (fn === OPS.endAnnotation) { inAnnot--; continue; }
    if (inAnnot) continue;
    if (fn === OPS.save) st.push(m); else if (fn === OPS.restore) m = st.pop() || m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(m); if (a?.[0]) m = mul(m, a[0]); const b = a?.[1] && box(...a[1]), page = !form && !!b && (b[2] - b[0]) * (b[3] - b[1]) >= whole; open.push(page); if (!form && b && !page) out.push(b); if (!page) form++; }
    else if (fn === OPS.paintFormXObjectEnd) { m = st.pop() || m; if (!open.pop()) form--; }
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
  const near = (a, b) => {
    const ov = xo(a, b);
    if (ov <= Math.min(a.w, b.w) * 0.5) return false;
    // reject a full-width heading/line spanning across a narrow column line
    if (Math.max(a.w, b.w) > Math.min(a.w, b.w) * 2.2 && Math.abs(a.x - b.x) > L.size * 2.5 && Math.abs((a.x + a.w / 2) - (b.x + b.w / 2)) > L.size * 2) return false;
    return true;
  }; // same column
  const ruled = (a, b) => { const hi = Math.max(a.y, b.y), lo = Math.min(a.y, b.y); return rules.some(r => (r[1] + r[3]) / 2 < hi && (r[1] + r[3]) / 2 > lo && r[0] < Math.min(right(a), right(b)) && r[2] > Math.max(a.x, b.x)); }; // a rule between them
  const cand = all.filter(a => a === L || (like(a) && (near(a, L) || (a.x <= L.x + L.size * 0.6 && L.x - a.x <= L.size * 3.5 && a.x + a.w <= L.x + L.w + L.size * 2))));
  cand.sort((a, b) => b.y - a.y);
  const i0 = cand.indexOf(L);
  const P = [L]; let lead = null;
  const gapOk = (g) => g > L.size * 0.9 && g < L.size * 2.2 && (lead == null || Math.abs(g - lead) < lead * 0.12);
  // the line spacing from the nearer neighbour (2.45.7: tapped on a paragraph's last line, the wider gap to the next
  // paragraph was taken for it, and the real lines above were left out while the next paragraph's first line came in)
  { const nb = (d) => { for (let k = i0 + d; k >= 0 && k < cand.length; k += d) { const g = Math.abs(cand[k].y - L.y); if (g >= L.size * 0.3) return near(cand[k], L) && !ruled(cand[k], L) ? g : null; } return null; };
    const gu = nb(-1), gd = nb(1);
    if (gu != null && gd != null && gapOk(gu) && gapOk(gd) && Math.abs(gu - gd) >= Math.min(gu, gd) * 0.12) lead = Math.min(gu, gd); }
  // a line with its own label just left of it on the same baseline ("Intel® is a registered …", a bullet) starts an
  // item: the rows below it with labels of their own are other items, not more of its lines
  //  (a label is short – a word or a mark: the line across a narrow gutter in the next column is not one, 2.46.0)
  const labelled = (a) => all.some(b => b !== a && Math.abs(b.y - a.y) < a.size * 0.3 && right(b) <= a.x + 1 && a.x - right(b) < a.size * 3 && b.str.trim() && b.str.trim().length <= 14 && b.w < a.size * 7);
  // a line that was ended on purpose (1.7.1): the next one starts with a label or a list mark, or its first word would
  // have fitted at the end of this one – lines typed one under the other stay lines, they are not run together
  const full = (arr) => Math.max(...arr.map(right));
  const ended = (a, b, edge) => {
    const t = b.str.trim(), s = a.str.trim(); if (/[a-z]-$/.test(s)) return false;
    if (/^([•▪◦‣·–—*]|\(?(\d{1,2}|[a-z])[.)])\s/.test(t) || /^\p{Lu}[\p{L} ./-]{0,24}:(\s|$)/u.test(t)) return true;
    if (Math.abs((a.x + a.w / 2) - (b.x + b.w / 2)) < L.size * 0.5 && Math.abs(a.x - b.x) > L.size * 0.5) return false; // (centred)
    const first = (t.match(/^\S+/) || [''])[0], w = b.w * first.length / Math.max(1, t.length) * 1.1 + L.size * 0.3;
    if (right(a) + w < edge - L.size * 0.5) return true;
    return a.y - b.y > L.size * 1.75 && /[.!?:]["”’)]?$/.test(s) && /^["“‘(]?\p{Lu}/u.test(t); // (sentences set far apart)
  };
  // downwards: the next line belongs while the line before it was full (a short line ends the paragraph)
  let maxW = L.w;
  for (let k = i0 + 1; k < cand.length; k++) {
    const prev = P[P.length - 1], nx = cand[k], g = prev.y - nx.y;
    if (g < L.size * 0.3) continue; // (a piece on the same baseline)
    if (!gapOk(g) || !near(prev, nx) || ruled(prev, nx) || labelled(nx) || ended(prev, nx, full([...P, nx]))) break;
    if (prev.w < Math.max(maxW, nx.w) * 0.8 && P.length >= 1 && right(prev) < Math.max(...P.map(right), right(nx)) - L.size * 2) break; // prev was a paragraph's last line
    const refX = Math.min(...P.slice(P.length > 1 ? 1 : 0).map(a => a.x));
    const centered = Math.abs((prev.x + prev.w / 2) - (nx.x + nx.w / 2)) < L.size * 0.5;
    if (!centered && P.length > 1 && Math.abs(nx.x - refX) > L.size * 0.6) break; // not lined up on the left
    if (!centered && P.length === 1 && (nx.x - prev.x > L.size * 0.6 || prev.x - nx.x > L.size * 6)) break; // next line cannot be indented right of first line, or wildly left of it
    lead ??= g; P.push(nx); maxW = Math.max(maxW, nx.w);
  }
  // upwards: the line above belongs if it was full (else it ended the paragraph before) and lines up
  for (let k = i0 - 1; k >= 0; k--) {
    const first = P[0], pv = cand[k], g = pv.y - first.y;
    if (g < L.size * 0.3) continue;
    if (!gapOk(g) || !near(pv, first) || ruled(pv, first) || labelled(first) || ended(pv, first, full([...P, pv]))) break;
    const maxR = Math.max(...P.map(right), right(pv));
    if (right(pv) < maxR - L.size * 2 && pv.w < maxW * 0.8) break; // a short line: the end of the paragraph above
    // the line we are at was indented (a paragraph's first line): the one above belongs to another paragraph
    const rest = P.slice(1).map(a => a.x);
    const centered = Math.abs((pv.x + pv.w / 2) - (first.x + first.w / 2)) < L.size * 0.5;
    if (!centered && rest.length && first.x - Math.min(...rest) > L.size * 0.6) break;
    if (!centered && !rest.length && (first.x - pv.x > L.size * 0.6 || pv.x - first.x > L.size * 6)) break;
    lead ??= g; P.unshift(pv); maxW = Math.max(maxW, pv.w);
  }
  if (P.length < 2) return null;
  // three lines or more that each start with a capital (and are not all capitals): an address, a list, a block of details (1.7.1)
  if (P.length > 2 && P.every(x => /^["“‘(]?\p{Lu}/u.test(x.str.trim())) && P.some(x => /\p{Ll}{2}/u.test(x.str))) return null;
  // running text: the lines before the last carry several words across some width (not a column of figures or units)
  // (2.46.9: and no dot leaders – a contents page or price list, “A-12 ……… Gauge set ……… P9”, is rows, not a paragraph:
  // edited as one row, it no longer rewraps the whole table)
  if (P.some(a => /\.{4,}|…{2,}|(\. ){4,}|_{4,}/.test(a.str))) return null;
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
  if (o.type !== 'textedit' || o.moved || o.onScan || o.flow === false || (o.rot || 0) || !o.cover) return 0;
  const n0 = o.para?.n || 1;
  if (o.text === o.orig && !o.para) return 0;
  if (o.para && o.look0 === lookOf(o)) return 0; // (as it was: nothing moves, whatever a font still loading measures)
  const n = (o.pulledCover && !o.text) ? 0 : Math.max(1, layoutLines(o).length);
  if (n && o.spans?.some(z => z.z > 1)) return lineDrops(o).at(-1) - (n0 - 1) * lineH(o); // (a line with larger words in it takes more room)
  return (n - n0) * lineH(o);
}
const xover = (a, b) => {
  const ov = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  return ov > Math.min(6, Math.max(1.5, Math.min(a[2] - a[0], b[2] - b[0]) * 0.25));
};
const center = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
const inside = (p, r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3];
// the place an edit replaced (before any flow moved it)
export const home = (o) => o.cover0 || o.cover;

// ---------- tables (2.42.0) ----------
// The table a cell (a line's or an edit's place) is in → { box, kind: 'ruled' | 'free', block?, rows: [baselines], cells }
// Ruled: a block (lines and boxes touching) holding the cell, with rules across it and text in more than one row.
// Free (no rules, as a lab report's results): rows of cells on one baseline whose cells start at the same x in
// row after row. A cell that grows (wraps in its column, or a line typed under it) makes its row taller: every row
// below moves down, in every column, and the table's lines are stretched, not cut (stretchOf).
export function tableAt(ctx, r) {
  if (!ctx) return null;
  ctx.tcache ??= new Map();
  const key = r.map(v => v.toFixed(1)).join(','); if (ctx.tcache.has(key)) return ctx.tcache.get(key);
  const c = center(r); let out = null;
  const k = ctx.blocks.findIndex(b => inside(c, b));
  if (k >= 0) {
    const B = ctx.blocks[k];
    const hs = [...new Set(ctx.rules.filter(q => q[0] >= B[0] - 2 && q[2] <= B[2] + 2 && q[1] >= B[1] - 2 && q[3] <= B[3] + 2 && q[2] - q[0] > (B[2] - B[0]) * 0.3).map(q => +((q[1] + q[3]) / 2).toFixed(1)))].sort((a, b) => b - a);
    const ins = ctx.lines.filter(L => ctx.inBlock.get(L.id) === k);
    const ys = [...new Set(ins.map(L => Math.round(L.y)))];
    if (hs.length >= 2 && ys.length >= 2) out = { box: B, kind: 'ruled', block: k, hs, cells: ins };
  }
  if (!out) {
    const L0 = ctx.lines.find(L => inside(center(L.rect), padRect(r, 1)) || inside(c, L.rect)); if (L0) {
      const rowAt = (y) => ctx.lines.filter(L => Math.abs(L.y - y) < 1).sort((a, b) => a.x - b.x);
      const starts = (row) => row.map(L => L.x);
      const fits = (a, b) => a.filter(x => b.some(v => Math.abs(v - x) < 2.5)).length;
      const r0 = rowAt(L0.y);
      if (r0.length >= 2) {
        const rows = [r0], cols = starts(r0), seen = new Set(r0.map(L => L.id)); let head = null;
        for (const dir of [-1, 1]) { // down (y smaller), then up
          let cur = r0;
          // (2.43.2: a row's lines can sit a fraction of a point apart – two columns of a paper – so the walk goes on
          //  from the row's far edge and never takes a line twice; before, it could step back onto the same row for ever)
          for (let n = 0; n < 400; n++) {
            const ys = cur.map(L => L.y), y = dir < 0 ? Math.min(...ys) : Math.max(...ys), sz = cur[0].size;
            const cand = ctx.lines.filter(L => !seen.has(L.id) && (dir < 0 ? L.y < y - 0.5 && L.y > y - sz * 3 : L.y > y + 0.5 && L.y < y + sz * 3));
            if (!cand.length) break;
            const ny = dir < 0 ? Math.max(...cand.map(L => L.y)) : Math.min(...cand.map(L => L.y));
            const nr = rowAt(ny).filter(L => !seen.has(L.id)); if (nr.length < 2 || fits(starts(nr), cols) < 2) break;
            for (const L of nr) seen.add(L.id);
            rows.push(nr); cur = nr;
          }
        }
        // a header row just above (its words over the columns, not lined up with them: numbers set right-aligned) goes
        // with the table (2.43.2)
        if (rows.length >= 2) { const top = rows.reduce((a, r) => Math.max(a, ...r.map(L => L.y)), -1e9), sz = r0[0].size, all0 = rows.flat();
          const x0 = Math.min(...all0.map(L => L.rect[0])) - 6, x1 = Math.max(...all0.map(L => L.rect[2])) + 6;
          const cand = ctx.lines.filter(L => !seen.has(L.id) && L.y > top + 0.5 && L.y < top + sz * 3);
          if (cand.length) { const hr = rowAt(Math.min(...cand.map(L => L.y))).filter(L => !seen.has(L.id)); if (hr.length >= 3 && hr.every(L => L.rect[0] >= x0 && L.rect[2] <= x1)) { rows.push(hr); head = new Set(hr.map(L => L.id)); } } }
        // columns of running text whose lines stand level are no table (3.14.0): one paragraph shortened pulled the columns beside it over their own text
        const words = (L) => L.w > L.size * 9 && L.str.trim().split(/\s+/).length > 3, long = rows.map(r => r.filter(words)).filter(r => r.length > 1), prose = long.length > rows.length / 2 && long.flat().filter(L => /^\p{Ll}/u.test(L.str.trim())).length > long.flat().length / 3;
        if (rows.length >= 2 && !prose) { const all = rows.flat(); out = { box: padRect([Math.min(...all.map(L => L.rect[0])), Math.min(...all.map(L => L.rect[1])), Math.max(...all.map(L => L.rect[2])), Math.max(...all.map(L => L.rect[3]))], 1), kind: 'free', cells: all, head }; }
      }
    }
  }
  ctx.tcache.set(key, out); return out;
}
// the line under a cell's row: a ruled table's rule below the cell, else just under the cell's own text
export function rowBottom(t, r) {
  if (t.kind === 'ruled') { const below = t.hs.filter(y => y < r[1] + 0.8); if (below.length) return Math.max(...below); return t.box[1]; }
  return r[1] - 0.3;
}
// the cell after (dir 1) or before (−1) a cell, row by row, left to right → its line, or null (2.42.0: Tab / Shift+Tab)
export function nextCell(entry, lineId, dir) {
  const ctx = ready.get(entry?.key); if (!ctx) return null;
  const L = ctx.lines.find(l => l.id === lineId); if (!L) return null;
  const t = tableAt(ctx, L.rect); if (!t) return null;
  const cells = [...t.cells].sort((a, b) => (Math.abs(a.y - b.y) < 1 ? a.x - b.x : b.y - a.y));
  const i = cells.indexOf(L); return i < 0 ? null : cells[i + dir] || null;
}
// Widened columns are kept on the page (entry.widen: [{ box, bx, dx }], the table by its box): → with their tables
export function widenOf(ctx, objs, entry) {
  const ws = (entry || S.pages.find(p => p.key === ctx.key))?.widen || []; // (the page as it is now: undo brings back an older copy)
  return ws.map(w => ({ ...w, table: ctx.lines.length ? tableAtBox(ctx, w.box) : null })).filter(w => w.table && w.dx);
}
function tableAtBox(ctx, box) { for (const L of ctx.lines) { const c0 = center(L.rect); if (!inside(c0, box)) continue; const t = tableAt(ctx, L.rect); if (t && Math.abs(t.box[0] - box[0]) < 1 && Math.abs(t.box[2] - box[2]) < 1 && Math.abs(t.box[1] - box[1]) < 1) return t; } return null; }
// the edge (x) to the right of a cell's column: the next column line, else halfway to the next column
export function columnEdge(ctx, L) {
  const t = tableAt(ctx, L.rect); if (!t) return null;
  const vr = (ctx.vrules || []).filter(v => v[0] > L.x + 2 && v[1] < L.y + L.size && v[3] > L.y && v[0] < t.box[2] - 1).map(v => (v[0] + v[2]) / 2);
  if (vr.length) return { table: t, bx: Math.min(...vr) };
  // a table drawn as a box per cell: the right end of the cell's own box edge (its top or bottom line)
  const be = ctx.rules.filter(q => q[0] <= L.x + 1 && q[2] > L.rect[2] - 0.5 && Math.abs((q[1] + q[3]) / 2 - L.y) < L.size * 2.5 && q[2] < t.box[2] - 1 && q[2] - q[0] < (t.box[2] - t.box[0]) * 0.9).map(q => q[2]);
  if (be.length) return { table: t, bx: Math.min(...be) };
  const nx = t.cells.filter(M => M.x > L.rect[2] - 0.5 && !(t.head?.has(M.id) && !t.head.has(L.id))).map(M => M.x); if (!nx.length) return { table: t, bx: +(t.box[2] - 0.5).toFixed(2), last: true }; // (the last column: its cells take more room; 2.43.2)
  const n = Math.min(...nx), own = Math.max(...t.cells.filter(M => Math.abs(M.x - L.x) < 2.5 && !(t.head?.has(M.id) && !t.head.has(L.id))).map(M => M.rect[2]));
  return { table: t, bx: (Math.max(own, L.rect[2]) + n) / 2 };
}
export const lineOf = (entry, id) => ready.get(entry?.key)?.lines.find(l => l.id === id) || null;
// make a cell's column wider (dx > 0) or narrower: kept on the page; the column's edited cells re-fit
export function widen(entry, L, step) {
  const ctx = ready.get(entry?.key); if (!ctx) return null;
  const ed = columnEdge(ctx, L); if (!ed) return null;
  entry.widen ??= [];
  let w = entry.widen.find(x => Math.abs(x.bx - ed.bx) < 0.6 && x.box.join() === ed.table.box.join());
  if (!w) { w = { box: ed.table.box.slice(), bx: +ed.bx.toFixed(2), dx: 0 }; entry.widen.push(w); }
  const min = -(cellWidth(ctx, L) - L.w - 1); // (never narrower than the column's own text)
  w.dx = Math.max(min, +(w.dx + step).toFixed(2));
  if (!w.dx) entry.widen = entry.widen.filter(x => x !== w);
  { const tot = entry.widen.filter(x => x.box.join() === ed.table.box.join()).reduce((d, x) => d + x.dx, 0); entry.widenPast = Math.max(0, +(ed.table.box[2] + tot - ((ctx.right ?? 612) - 2)).toFixed(0)); }
  // the column's edited cells: their wrap width follows
  for (const o of entry.objs) if (o.cell && o.wrapW0 == null) o.wrapW0 = o.wrapW;
  for (const o of entry.objs) if (o.cell) { const M = ctx.lines.find(l => l.id === o.lineId); if (M) o.wrapW = +((o.wrapW0) + colDx(entry, ctx, M)).toFixed(2); }
  return w.dx;
}
// how much wider a cell's column is now
export function colDx(entry, ctx, L) { const ed = columnEdge(ctx, L); if (!ed) return 0; return (entry?.widen || []).filter(x => Math.abs(x.bx - ed.bx) < 0.6 && x.box.join() === ed.table.box.join()).reduce((d, x) => d + x.dx, 0); }
// a line that is a table's cell → the width it may take (0: not a cell); from the page's context when it is known
export function cellOf(entry, L) { const ctx = ready.get(entry?.key); return ctx && L.angle === 0 && tableAt(ctx, L.rect) ? cellWidth(ctx, L) + colDx(entry, ctx, L) : 0; }
// the width a cell may take before it wraps: to the next cell of its row or the next column line, else the table's edge
export function cellWidth(ctx, L) {
  const t = tableAt(ctx, L.rect); if (!t) return 0;
  const gap = L.size * 0.6;
  // the cell's own column: the cells lined up with it on the left or on the right (numbers set right-aligned start a
  // little further right in each row – 2.43.2: before, those were taken for the next column, and a cell wrapped at the
  // width of its own number, two letters a line)
  const hd = t.head, same = (M) => !hd || hd.has(M.id) === hd.has(L.id); // (a header over the columns lines up with them only roughly)
  const mates = t.cells.filter(M => same(M) && (Math.abs(M.x - L.x) < 2.5 || Math.abs(M.rect[2] - L.rect[2]) < 2.5));
  const colR = Math.max(L.rect[2], ...mates.map(M => M.rect[2]));
  const next = t.cells.filter(M => Math.abs(M.y - L.y) < 1 && M.x > L.x + 2 && M.x > colR - 0.5).map(M => M.x - gap);
  const col = t.cells.filter(M => same(M) && M.x > colR - 0.5 && Math.abs(M.y - L.y) > 0.5).map(M => M.x - gap); // (the next column in other rows)
  const vr = (ctx.vrules || []).filter(v => v[0] > L.x + 2 && v[1] < L.y + L.size && v[3] > L.y && v[0] < t.box[2] + 1).map(v => v[0] - 1.5);
  const edge = t.kind === 'ruled' ? t.box[2] - 2 : Math.max(...t.cells.filter(M => Math.abs(M.x - L.x) < 2.5).map(M => M.rect[2])); // (the last column: the table's edge, or its widest cell)
  let right = Math.min(...next, ...col, ...vr); if (!isFinite(right)) right = edge; else if (t.kind === 'ruled') right = Math.min(right, edge);
  if (!isFinite(right)) return 0;
  return Math.max(L.w + 0.5, right - L.x);
}
// Where everything goes. A target (a line, a block, an edit) below a source in the source's column moves by −Δ of
// that source (down when it grew); the moves of every source above it add up. A line is below when its middle is;
// a block only when all of it is (a drawing reaching above the edit – a page frame – stays). The footer zone stays.
export function layout(ctx, objs, opts = {}) {
  const edits = objs.filter(o => o.type === 'textedit' && !o.moved);
  const sources = edits.map(o => ({ id: o.id, cover: home(o), delta: deltaOf(o) })).filter(s => s.delta);
  // text carried in from the page before (2.43.0): it takes the room it needs under the header; what is below moves down
  { const ci = objs.find(o => o.carried && o.type === 'text'); if (ci) sources.push({ id: 'carry', cover: [ctx.left, ci.carried.y, ctx.right, ci.carried.y + 0.4], delta: ci.carried.h }); }
  // a cell of a table: its row grows – the rows below move in every column, what is under the table moves as under it
  for (const s of sources) { const t = tableAt(ctx, s.cover); if (t) { s.table = t; s.by = rowBottom(t, s.cover); } }
  const owned = new Set(); for (const o of edits) for (const id of (o.lineIds || [o.lineId])) owned.add(id);
  for (const L of ctx.lines) if (L.split && owned.has(L.split)) owned.add(L.id); // (a header split by its columns: its parts, when the line was edited)
  const below = (t, sb, whole) => (whole ? t.box[3] <= sb[1] + 1 : center(t.box)[1] < sb[1]) && xover(sb, t.box) && t.box[1] >= ctx.floor - 0.5; // lines and blocks in the footer zone never move
  // a line between two columns of a table that has none between its rows (3.10.4 / 1.17.4: it slid down whole, or stayed and ended too early): stretched like a ruled table's
  const colLine = (s, b) => { if (s.table?.kind !== 'free' || b[2] - b[0] > 3) return false; const T = s.table.box; return b[0] > T[0] && b[2] < T[2] && b[3] > s.by + 1 && b[1] < s.by + 4 && b[1] < T[3] && b[3] > T[1]; };
  const dyOf = (t, whole, self) => {
    let d = 0;
    for (const s of sources) {
      if (s.id === self || whole && colLine(s, t.box)) continue;
      if (s.table) {
        const T = s.table.box, cc = center(t.box);
        if (t.box[0] <= T[0] + 0.5 && t.box[1] <= T[1] + 0.5 && t.box[2] >= T[2] - 0.5 && t.box[3] >= T[3] - 0.5) continue; // (the table's own box: stretched, not moved)
        if (inside(cc, T)) { if (cc[1] < s.by) d -= s.delta; continue; } // a cell or line of a row below
        if (below(t, T, whole)) d -= s.delta; // under the table
        continue;
      }
      if (below(t, s.cover, whole)) d -= s.delta;
    }
    return d;
  };
  const blockDy = ctx.blocks.map((box) => dyOf({ box }, true));
  // the ruled tables that stretch: the line under the growing row moves down, with all below it (→ stretches)
  const stretch = [], warpBlock = new Set();
  for (const s of sources) if (s.table?.kind === 'ruled') {
    stretch.push({ box: s.table.box, by: s.by, dy: -s.delta, block: s.table.block }); warpBlock.add(s.table.block);
  }
  for (const s of sources) if (s.table?.kind === 'free') ctx.blocks.forEach((b, k) => { if (colLine(s, b)) { stretch.push({ box: b, by: Math.max(s.by, b[1] - 0.6), dy: -s.delta, block: k }); warpBlock.add(k); } });
  // widened columns (2.42.0): what is right of the column's edge moves right, in the whole table; a ruled table's
  // lines across that edge stretch
  const lineDx = new Map(), objDx = new Map();
  for (const w of widenOf(ctx, objs)) {
    const T = w.table;
    if (T.kind === 'ruled') { stretch.push({ box: T.box, bx: w.bx, dx: w.dx, block: T.block }); warpBlock.add(T.block); }
    else ctx.blocks.forEach((b, k) => { if (b[2] - b[0] <= 3 && b[3] - b[1] > 5 && b[0] > w.bx - 0.5 && b[2] < T.box[2] && b[1] < T.box[3] && b[3] > T.box[1]) { stretch.push({ box: b, bx: w.bx, dx: w.dx, block: k }); warpBlock.add(k); } });
    for (const L of ctx.lines) { const c0 = center(L.rect); if (inside(c0, padRect(T.box, 0.5)) && L.rect[0] > w.bx - 0.5) lineDx.set(L.id, (lineDx.get(L.id) || 0) + w.dx); }
    for (const o of edits) { const h = home(o); if (inside(center(h), padRect(T.box, 0.5)) && h[0] > w.bx - 0.5) objDx.set(o.id, (objDx.get(o.id) || 0) + w.dx); }
  }
  // an edit inside a block goes with the block; else by its own place
  const blockOf = (r) => ctx.blocks.findIndex(b => inside(center(r), b));
  const objDy = new Map(), objBlock = new Map();
  // (in a stretching table, each line and edit goes by its own row; in any other block, with the block)
  for (const o of edits) { if (o.pinned) continue; const k = blockOf(home(o)); objBlock.set(o.id, k); objDy.set(o.id, k >= 0 && !warpBlock.has(k) ? blockDy[k] : dyOf({ box: home(o) }, false, o.id)); }
  const lineDy = new Map();
  for (const L of ctx.lines) { if (owned.has(L.id)) continue; const k = ctx.inBlock.get(L.id); lineDy.set(L.id, k != null && !warpBlock.has(k) ? blockDy[k] : dyOf({ box: L.rect }, false)); }
  // a table's row moves as one: a cell beyond the edge of what pushed it (a units column past a table above) goes with
  // the rest of its row, so rows never come apart (2.42.0)
  { const seen = new Set();
    for (const L of ctx.lines) {
      if (!lineDy.get(L.id)) continue;
      const t = tableAt(ctx, L.rect); if (!t || seen.has(t)) continue; seen.add(t);
      const rows = new Map(); for (const M of t.cells) { const k = Math.round(M.y); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(M); }
      for (const row of rows.values()) {
        const ds = row.map(M => owned.has(M.id) ? (objDy.get(edits.find(o => o.lineId === M.id)?.id) ?? 0) : (lineDy.get(M.id) || 0));
        const m = Math.min(...ds); if (!m) continue;
        for (const M of row) { if (owned.has(M.id)) { const o = edits.find(x => x.lineId === M.id); if (o && !o.pinned && !ctx.inBlock.has(M.id)) objDy.set(o.id, m); } else if (!ctx.inBlock.has(M.id)) lineDy.set(M.id, m); }
      }
    }
  }
  // the rest of a paragraph goes with its moved line, and so does what a line pushed down would run into (3.14.0): beyond the edge of what pushed it, it stayed and was printed over
  const run = (d, a, b) => d < 0 && a[1] + d < b[3] - 0.5 && a[1] > b[1] && a[0] < b[2] && a[2] > b[0], next = (M, L) => M.y > L.y + L.size * 0.3 && M.y - L.y < L.size * 1.7 && Math.abs(M.size - L.size) < L.size * 0.06 && xover(M.rect, L.rect) && !ctx.rules.some(r => r[1] > L.y && r[3] < M.y && r[0] < L.rect[2] && r[2] > L.rect[0]);
  for (let n = 0, more = lineDy.size > 0 && [...lineDy.values()].some(Boolean); more && n < 60; n++) {
    more = false; const free = ctx.lines.filter(L => !ctx.inBlock.has(L.id)), went = free.filter(L => lineDy.get(L.id)), blk = ctx.blocks.map((b, k) => [b, blockDy[k]]).filter(q => q[1] < 0);
    const with_ = (r, L) => { const M = went.find(M => run(lineDy.get(M.id), M.rect, r) || L && next(M, L)); return M ? lineDy.get(M.id) : blk.find(([b, d]) => run(d, b, r))?.[1] || 0; };
    for (const L of free) { if (owned.has(L.id) || lineDy.get(L.id) || L.rect[1] < ctx.floor - 0.5 || L.angle) continue; const d = with_(L.rect, L); if (d) { lineDy.set(L.id, d); more = true; } }
    for (const o of edits) { if (o.pinned || objDy.get(o.id) || objBlock.get(o.id) >= 0 || home(o)[1] < ctx.floor - 0.5) continue; const d = with_(home(o), null); if (d) { objDy.set(o.id, d); more = true; } }
  }
  // what no longer fits: a moved line or block running into something that stays, or into the footer zone
  const still = [...ctx.lines.filter(L => !owned.has(L.id) && !lineDy.get(L.id) && !ctx.inBlock.has(L.id)).map(L => L.rect), ...ctx.blocks.filter((b, k) => !blockDy[k])];
  const hits = (r, b) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] - 0.5 && b[3] > r[1] + 0.5;
  const contains = (b, r) => b[0] <= r[0] + 0.5 && b[1] <= r[1] + 0.5 && b[2] >= r[2] - 0.5 && b[3] >= r[3] - 0.5;
  const bad = (r0, d) => { if (!d) return false; const r = [r0[0], r0[1] + d, r0[2], r0[3] + d]; return r[1] < ctx.floor || still.some(b => b !== r0 && hits(r, b) && !contains(b, r0)); };
  // with a page after it (opts.carry): lines originally ABOVE the footer zone whose bottom edge is pushed into the footer go on to the next page (matches bad()'s bottom-edge check so lines never strand red at the bottom)
  const offLines = new Set(opts.carry ? ctx.lines.filter(L => !owned.has(L.id) && !ctx.inBlock.has(L.id) && L.rect[1] >= ctx.floor - 0.5 && (lineDy.get(L.id) || 0) < 0 && L.rect[1] + lineDy.get(L.id) < ctx.floor).map(L => L.id) : []);
  const overLines = new Set(ctx.lines.filter(L => !ctx.inBlock.has(L.id) && !offLines.has(L.id) && bad(L.rect, lineDy.get(L.id))).map(L => L.id));
  // a table or picture pushed past the footer zone, with a page after it (2.43.6): it goes on to that page whole – not
  // one that stretches (a row grown inside it stays, marked), not one too tall for a page's body
  const offBlocks = new Set(opts.carry ? ctx.blocks.map((b, k) => { const d = blockDy[k] || 0; return d < 0 && !warpBlock.has(k) && b[1] >= ctx.floor - 0.5 && b[1] + d < ctx.floor && b[3] - b[1] < (ctx.ceil - ctx.floor) * 0.8 ? k : -1; }).filter(k => k >= 0) : []);
  const overBlocks = new Set(ctx.blocks.map((b, k) => !offBlocks.has(k) && bad(b, blockDy[k]) ? k : -1).filter(k => k >= 0));
  // a stretched table's bottom pushed into the footer zone or onto what stays: marked as its block
  for (const w of stretch) { const B = w.box, low = [B[0], B[1] + w.dy, B[2], w.by + w.dy]; if (low[1] < ctx.floor || still.some(b => b !== B && hits(low, b) && !contains(B, b))) overBlocks.add(w.block); }
  // a widened table running past the page's edge: marked
  for (const w of widenOf(ctx, objs)) if (w.table.box[2] + w.dx > (ctx.right ?? 612) - 2) { if (w.table.kind === 'ruled') overBlocks.add(w.table.block); else for (const L of w.table.cells) if (L.rect[0] > w.bx - 0.5) overLines.add(L.id); }
  return { sources, owned, lineDy, blockDy, objDy, objBlock, overLines, overBlocks, stretch, lineDx, objDx, offLines, offBlocks };
}
// Apply the flow on a page: make, move and remove the moved lines, shift the edits below, list the moved blocks
// (shown moved by the page view). Called after every change to a page's objects (cheap when nothing flows).
let busy = 0;
// Text that now runs over something (2.41.3, widened 2.42.1): an edit, or a text box added, over the page's text (any
// direction), its drawings (lines, boxes, pictures – not the box or frame it sits in, nor what its own line already
// touched), or the items added on it (numbers, stamps, notes, pictures, other text boxes). Marked red with words that
// say what it runs over (o.clash: 'text' | 'drawing' | 'a stamp' …) – never silent. Where things now are counts:
// moved down or sideways by an edit.
const OWN = { marker: (o) => 'a marker', stamp: () => 'a stamp', note: () => 'a note', image: () => 'a picture', field: () => 'a form field', mark: () => 'a mark', text: () => 'a text box' };
async function clashes(e) {
  const cands = e.objs.filter(o => (o.type === 'textedit' && !o.moved && !isInert(o)) || (o.type === 'text' && !o.carried && (o.text || '').trim() && !o.description));
  let changed = false;
  if (cands.length) {
    const ctx = await pageCtx(e); if (!ctx) return false;
    const P = layout(ctx, e.objs);
    const all = (await textLines(e)).filter(L => !L.ocr);
    const ids = new Set(ctx.lines.map(L => L.id));
    const at = (L) => { const d = ids.has(L.id) ? (P.lineDy.get(L.id) || 0) : 0, dx = ids.has(L.id) ? (P.lineDx?.get(L.id) || 0) : 0; return d || dx ? [L.rect[0] + dx, L.rect[1] + d, L.rect[2] + dx, L.rect[3] + d] : L.rect; };
    const lines = all.filter(L => !P.owned.has(L.id) && L.rect).map(L => ({ size: L.size, rect: at(L), up: Math.abs(L.angle % 180) === 90 })); // (up: written sideways – its thickness is across x)
    // the page's drawings where they now are (in a moved block: moved; in a stretched table: by its corners)
    const ws = P.stretch || [];
    const drawn = (ctx.items || []).map(b => {
      const k = ctx.blocks.findIndex(B => b[0] >= B[0] - 0.5 && b[1] >= B[1] - 0.5 && b[2] <= B[2] + 0.5 && b[3] <= B[3] + 0.5);
      const mv = k >= 0 ? (P.blockDy[k] || 0) : 0;
      const W = (x, y) => ws.filter(w => w.block === k).reduce((d, w) => [d[0] + (w.bx != null && x > w.bx - 0.5 ? w.dx : 0), d[1] + (w.by != null && y < w.by + 0.5 ? w.dy : 0)], [0, mv]);
      const a = W(b[0], b[1]), z = W(b[2], b[3]);
      const t = 0.6, B2 = [b[0] - t, b[1] - t, b[2] + t, b[3] + t]; // (a drawn line has its stroke's width: a box of no width is never met)
      return { home: B2, now: [B2[0] + a[0], B2[1] + a[1], B2[2] + z[0], B2[3] + z[1]] };
    });
    const ov = (r, q) => [Math.min(r[2], q[2]) - Math.max(r[0], q[0]), Math.min(r[3], q[3]) - Math.max(r[1], q[1])];
    const holds = (q, r) => q[0] <= r[0] + 0.6 && q[1] <= r[1] + 0.6 && q[2] >= r[2] - 0.6 && q[3] >= r[3] - 0.6;
    for (const o of cands) {
      const r = o.fit != null ? [o.rect[0], o.rect[3] - Math.max(1, o.fit) * lineH(o), o.rect[2], o.rect[3]] : o.rect, home0 = o.type === 'textedit' ? home(o) : null, size = o.size || 10; // (what goes on to the next page runs over nothing here)
      let hit = null;
      // the page's text
      if (lines.some(L => { const [w, h] = ov(r, L.rect); return L.up ? h > Math.min(L.size, 4) && w > (L.rect[2] - L.rect[0]) * 0.4 : w > Math.min(L.size, 4) && h > (L.rect[3] - L.rect[1]) * 0.4; })) hit = 'text';
      // its drawings: one that holds the text (a cell's box, a frame) or that its own line already touched is not new
      // (an added text box sits on a form's lines and boxes by design: only text and items count for it; an edit's
      // underline – a thin rule across its bottom – is no overlap either)
      if (!hit && o.type === 'textedit' && drawn.some(d => { const [w, h] = ov(r, d.now); if (w <= 0.8 || h <= 0.8) return false; if (d.now[3] - d.now[1] <= 2.6 && (d.now[1] + d.now[3]) / 2 < r[1] + (r[3] - r[1]) * 0.3) return false; if (holds(d.now, r) || holds(d.home, r)) return false; if (home0) { const [w0, h0] = ov(home0, d.home); if (w0 > 0 && h0 > 0) return false; } const area = (d.now[2] - d.now[0]) * (d.now[3] - d.now[1]); return area < 4 || w * h > Math.min(area, size * size) * 0.15; })) hit = 'drawing';
      // past the page's side (2.43.2: a line edited line by line grows sideways – it was cut off with no word said)
      if (!hit && !(o.rot || 0) && (r[2] > ctx.right + 1 || r[0] < ctx.left - 1)) hit = 'the page edge';
      // the items added on the page
      if (!hit) for (const x of e.objs) { if (x === o || !OWN[x.type] || x.moved || (x.type === 'text' && !(x.text || '').trim())) continue; const [w, h] = ov(r, x.rect); if (w > 2 && h > 2) { hit = OWN[x.type](x); break; } }
      if ((o.clash || null) !== hit) { if (hit) o.clash = hit; else delete o.clash; changed = true; }
    }
  }
  for (const o of e.objs) if (o.clash && !cands.includes(o)) { delete o.clash; changed = true; }
  const n = e.objs.filter(o => o.clash).length; if (n !== (e.clashes || 0)) { e.clashes = n; changed = true; }
  return changed;
}
export async function reconcile(pv) {
  const e = pv?.entry; if (!e?.src) return null;
  if (await clashes(e).catch(() => false)) { hooks.redraw?.(e.key); hooks.props?.(); }
  const anyFlow = e.objs.some(o => (o.type === 'textedit' && (o.moved || o.flowDy || deltaOf(o) || o.fit != null)) || o.carried) || e.flowBlocks?.length || e.widen?.length; // (2.43.2: a column widened on its own moves things too)
  const next = nextOf(e);
  if (!anyFlow) { if (next && clearCarried(next, e.key)) hooks.changed?.(next.key); return null; }
  const ctx = await pageCtx(e); if (!ctx) return null;
  if (busy) return null; busy++;
  let nextChanged = false;
  try {
    const carry = !!next && S.flowNext !== false;
    const P = layout(ctx, e.objs, { carry });
    let changed = false;
    // moved lines (outside blocks): retyped where they now go (on screen; the saved file moves the page's own letters)
    const movedBy = new Map(e.objs.filter(o => o.moved).map(o => [o.lineId, o]));
    // a line split by its columns with a part moving: the page's own words of the line cannot move apart in the file, so
    // all its parts are retyped there (o.retype) – the parts that stay too
    const splitMoving = new Set(ctx.lines.filter(L => L.split && !ctx.inBlock.has(L.id) && ((P.lineDy.get(L.id) || 0) || (P.lineDx.get(L.id) || 0))).map(L => L.split));
    for (const L of ctx.lines) {
      if (P.owned.has(L.id)) continue;
      const inB = ctx.inBlock.has(L.id), d = inB ? 0 : (P.lineDy.get(L.id) || 0), dx = inB ? 0 : (P.lineDx.get(L.id) || 0), had = movedBy.get(L.id), keep = L.split && splitMoving.has(L.split);
      if (!d && !dx && !keep) { if (had) { e.objs = e.objs.filter(o => o !== had); changed = true; } continue; }
      let o = had;
      if (!o) {
        const made = hooks.lineObject?.(pv, L); if (!made) continue;
        o = made.o; o.id = o.id || uid(); o.moved = true; o.flowDy = 0; o.place = null; delete o.line; e.objs.push(o); changed = true;
      }
      if (!!o.retype !== !!keep) { if (keep) { o.retype = true; o.splitOf = L.split; o.home0 = L.rect.slice(); } else { delete o.retype; delete o.splitOf; } changed = true; }
      if ((o.flowDy || 0) !== d || (o.flowDx || 0) !== dx) { shift(o, d - (o.flowDy || 0), dx - (o.flowDx || 0)); o.flowDy = d; o.flowDx = dx || undefined; changed = true; }
      const bad = P.overLines.has(L.id);
      if (!!o.over !== bad) { if (bad) o.over = true; else delete o.over; changed = true; } // (marked red on the page until it fits again)
      const gone = P.offLines.has(L.id); if (!!o.gone !== gone) { if (gone) o.gone = true; else delete o.gone; changed = true; } // (carried on to the next page)
    }
    // edits move with the text around them (inside a block: their cover too, over the block's moved picture)
    for (const o of e.objs) {
      if (o.type !== 'textedit' || o.moved || o.pinned) continue;
      const d = P.objDy.get(o.id) || 0, dx = P.objDx.get(o.id) || 0, inB = (P.objBlock.get(o.id) ?? -1) >= 0;
      if ((o.flowDy || 0) !== d || (o.flowDx || 0) !== dx || !!o.cover0 !== (inB && !!(d || dx))) {
        if (o.cover0) { o.cover = o.cover0; delete o.cover0; }
        shift(o, d - (o.flowDy || 0), dx - (o.flowDx || 0)); o.flowDy = d || undefined; o.flowDx = dx || undefined;
        if (inB && (d || dx)) { o.cover0 = o.cover; o.cover = [o.cover[0] + dx, o.cover[1] + d, o.cover[2] + dx, o.cover[3] + d]; }
        changed = true;
      }
    }
    // moved blocks (tables, pictures, rules): the page view shows them moved
    // (with their drawn lines' own width, but without the tops of the words just under them, 3.14.0)
    const around = (box, k) => { const r = padRect(box, 1.2); for (const L of ctx.lines) { if (ctx.inBlock.get(L.id) === k || L.rect[0] > r[2] || L.rect[2] < r[0]) continue; const m = (L.rect[1] + L.rect[3]) / 2; if (m < box[1] && L.rect[3] > r[1]) r[1] = Math.max(r[1], Math.min(box[1] - 0.4, L.rect[3])); else if (m > box[3] && L.rect[1] < r[3]) r[3] = Math.min(r[3], Math.max(box[3] + 0.4, L.rect[1])); } return r; };
    const blocks = ctx.blocks.map((box, k) => P.offBlocks.has(k) ? { box: padRect(box, 1.2), paper: 1, off: 1 } : ({ box: around(box, k), dy: P.blockDy[k], over: P.overBlocks.has(k) })).filter((b, k) => (b.dy || b.off) && !(P.stretch || []).some(w => w.block === k)); // (gone on to the next page: only its place papered over)
    // a ruled table that stretches (a row grown, a column widened): redrawn in pieces around each row's and column's
    // line – what is below a grown row moves down, what is right of a widened column moves right, and the thin bands
    // just beside those lines (column lines, side borders) are drawn stretched over the gaps
    const byBlock = new Map(); for (const w of P.stretch || []) { if (!byBlock.has(w.block)) byBlock.set(w.block, []); byBlock.get(w.block).push(w); }
    for (const [k, ws] of byBlock) {
      const B = padRect(ctx.blocks[k], 1.2), mv = P.blockDy[k] || 0;
      blocks.push({ box: B, paper: 1 });
      for (const pc of pieces(B, ws.filter(w => w.bx != null).map(w => ({ x: w.bx, d: w.dx })), ws.filter(w => w.by != null).map(w => ({ y: w.by, d: w.dy }))))
        blocks.push({ box: pc.src, to: [pc.dst[0], pc.dst[1] + mv, pc.dst[2], pc.dst[3] + mv], over: P.overBlocks.has(k), piece: 1 });
    }
    // moved lines too are shown as the page's own picture of them (exact look: bold words, its own font)
    for (const L of ctx.lines) { if (P.owned.has(L.id) || ctx.inBlock.has(L.id)) continue; const d = P.lineDy.get(L.id) || 0, dx = P.lineDx.get(L.id) || 0; if (P.offLines.has(L.id)) blocks.push({ box: padRect(L.rect, 0.6), paper: 1 }); else if (d || dx) blocks.push({ box: padRect(L.rect, 0.6), dy: d, dx: dx || undefined, over: P.overLines.has(L.id), line: 1 }); }
    // an edit grown past the footer zone, with a page after it: what does not fit continues there (o.fit: lines kept)
    const tails = []; let refit = false;
    for (const o of e.objs) {
      if (o.type !== 'textedit' || o.moved || o.pinned || (o.rot || 0)) continue;
      let fit = null;
      if (carry && o.rect[1] < ctx.floor - 0.5) {
        const dr = o.spans ? lineDrops(o) : null, n = dr ? dr.length : layoutLines(o).length, lh = lineH(o), room = o.rect[3] - ctx.floor;
        const k = dr ? (j => j < 0 ? n : j)(dr.findIndex(d => d + lh > room + lh * 0.05)) : Math.max(0, Math.min(n, Math.floor(room / lh + 0.05)));
        if (k < n) { fit = k; tails.push({ o, k, top: o.rect[3] - (dr ? (k ? dr[k - 1] + lh : 0) : k * lh) }); }
      }
      if ((o.fit ?? null) !== fit) { if (fit == null) delete o.fit; else o.fit = fit; changed = refit = true; }
    }
    if (refit) await clashes(e).catch(() => false);
    if (next) {
      nextChanged = await carryTo(pv, e, next, ctx, carry ? [...tails, ...ctx.lines.filter(L => P.offLines.has(L.id)).map(L => ({ L, top: L.rect[3] + (P.lineDy.get(L.id) || 0) })), ...[...P.offBlocks].map(k => ({ B: ctx.blocks[k], top: ctx.blocks[k][3] + (P.blockDy[k] || 0) }))] : []);
      const shrinkDelta = P.sources.reduce((s, x) => s + (x.delta < 0 ? -x.delta : 0), 0);
      if (shrinkDelta > 8 && !tails.length && !P.offLines.size) {
        const pulled = await pullBackSavedCarry(e, next, ctx, P);
        if (pulled) { changed = true; nextChanged = true; }
      }
    }
    e.flowLineDy = new Map(ctx.lines.filter(L => ctx.inBlock.has(L.id) && (P.lineDy.get(L.id) || P.lineDx.get(L.id))).map(L => [L.id, P.lineDy.get(L.id) || 0]));
    e.flowLineDx = new Map(ctx.lines.filter(L => ctx.inBlock.has(L.id) && P.lineDx.get(L.id)).map(L => [L.id, P.lineDx.get(L.id)]));
    if (JSON.stringify(blocks) !== JSON.stringify(e.flowBlocks || [])) { e.flowBlocks = blocks; changed = true; }
    if (changed) hooks.redraw?.(e.key);
    const overflow = P.overLines.size + P.overBlocks.size, was = e.flowOver || 0; e.flowOver = overflow;
    if (overflow !== was) hooks.props?.();
    if (nextChanged) { const cs = next.objs.filter(o => o.carried?.from === e.key && (o.block || (o.text || '').trim())), nb = cs.filter(o => o.block).length, n = cs.filter(o => !o.block).reduce((t, o) => t + (o.carried.lines || 1), 0); /* (a paragraph's tail: its lines counted, 2.45.9) */ if (cs.length) hooks.toast?.(`${[n ? `${n} ${n > 1 ? 'lines' : 'line'}` : '', nb ? `${nb} ${nb > 1 ? 'tables or pictures' : 'table or picture'}` : ''].filter(Boolean).join(' and ')} ${n + nb > 1 ? 'continue' : 'continues'} on page ${S.pages.indexOf(next) + 1}.`); }
    if (overflow > was) hooks.toast?.(`${overflow} ${overflow > 1 ? 'things' : 'thing'} pushed down no longer fit${overflow > 1 ? '' : 's'} – into text or a drawing that stays, or the footer. Marked red: shorten the text, or choose “Text below: stays”.`, true);
    return { overflow, changed };
  } finally { busy--; if (nextChanged) hooks.changed?.(next.key); }
}
// ---------- saved /VistaCarry pull-back across save & reopen ----------
const savedCarryCache = new WeakMap();
async function savedCarryFor(src) {
  if (!src?.bytes) return null;
  if (savedCarryCache.has(src)) return savedCarryCache.get(src);
  try {
    const meta = await src.pdf?.getMetadata?.().catch(() => null);
    if (!String(meta?.info?.Producer || '').includes('PDF Studio')) { savedCarryCache.set(src, null); return null; }
    const doc = await PL.PDFDocument.load(src.bytes, { ignoreEncryption: true, updateMetadata: false });
    const raw = doc.catalog.get(PL.PDFName.of('VistaCarry'));
    const txt = raw?.decodeText ? raw.decodeText() : null;
    const parsed = txt ? JSON.parse(txt) : null;
    savedCarryCache.set(src, Array.isArray(parsed) ? parsed : null);
    return savedCarryCache.get(src);
  } catch { savedCarryCache.set(src, null); return null; }
}
async function pullBackSavedCarry(e, next, ctx, P) {
  if (!e.src || e.src !== next.src) return false;
  const src = srcById(e.src);
  const meta = await savedCarryFor(src);
  if (!meta?.length) return false;
  const rec = meta.find(m => m.from === e.idx && m.to === next.idx && !m._pulled);
  if (!rec || !rec.items?.length) return false;
  // Compute post-shrink footer floor (combining ctx.floor, saved rec.floor, and any remaining small footer lines)
  let effFloor = Math.max(ctx.floor, rec.floor || 0);
  const remaining = ctx.lines.filter(L => !L.ocr && !P.owned.has(L.id)).map(L => {
    const dy = P.lineDy.get(L.id) || 0;
    return { y0: L.rect[1] + dy, y1: L.rect[3] + dy, size: L.size, str: L.str };
  }).sort((a, b) => a.y0 - b.y0);
  const lowCut = ctx.floor + (ctx.ceil - ctx.floor) * 0.14;
  for (const L of remaining) {
    if (L.y1 > lowCut) continue;
    if (L.size > 8.5 && L.str.trim().length > 32) continue;
    const above = remaining.find(M => M.y0 > L.y1 + 2);
    if (!above || above.y0 - L.y1 > 20) effFloor = Math.max(effFloor, L.y1 + 2);
  }
  // Measure strictly below body lines ABOVE effFloor (never below the footer, never stale o.moved rects)
  const bodyEntries = [
    ...e.objs.filter(o => o.type === 'textedit' && !o.moved && !o.gone && !o.pulledBack && !o.pulledCover && (o.text || '').trim() && o.rect[1] >= effFloor - 1).map(o => ({ y0: o.rect[1], size: o.size || 10 })),
    ...remaining.filter(L => L.y0 >= effFloor - 0.5).map(L => ({ y0: L.y0, size: L.size || 10 })),
  ];
  let lowest = null;
  for (const b of bodyEntries) if (!lowest || b.y0 < lowest.y0) lowest = b;
  const firstPullSz = rec.items[0]?.size || 10;
  // Same font size as the lowest remaining line (e.g. continuation of the same paragraph): use tight intra-paragraph line gap so the first line is never orphaned
  const joinGap = lowest && Math.abs(lowest.size - firstPullSz) < 0.8 ? Math.max(1.2, firstPullSz * 0.18) : 5;
  const startY = (lowest ? lowest.y0 : ctx.ceil) - joinGap;
  const availH = Math.max(0, startY - effFloor);
  if (availH < 12) return false;
  let curY = startY;
  const pulledItems = [];
  let prevTop = null;
  // Expand any multi-line carried text block into per-line slices so partial pull-back works cleanly on dense book pages
  const flatItems = [];
  for (const it of rec.items) {
    const rawLines = (it.wrapW ? layoutLines(it) : (it.text || '').split('\n')).filter(s => s.trim());
    if (rawLines.length > 1 && !it.spans?.length) {
      const totalH = Math.max(rawLines.length * (it.size || 10) * 1.1, it.rect[3] - it.rect[1]);
      const lh = totalH / rawLines.length;
      for (let k = 0; k < rawLines.length; k++) {
        const top = it.rect[3] - k * lh;
        flatItems.push({ ...it, text: rawLines[k], wrapW: undefined, rect: [it.rect[0], top - lh, it.rect[2], top] });
      }
    } else {
      flatItems.push(it);
    }
  }
  for (const it of flatItems) {
    const ih = Math.max(8, it.rect[3] - it.rect[1]);
    const gap = prevTop != null ? Math.max(0, prevTop - it.rect[3]) : 0;
    if (curY - gap - ih < effFloor + 1) break; // strictly above footer zone
    curY -= gap;
    const nr = [it.rect[0], curY - ih, it.rect[2], curY];
    pulledItems.push({ ...it, rect: nr });
    prevTop = it.rect[1];
    curY -= ih;
  }
  if (!pulledItems.length) return false;
  const srcSlice = flatItems.slice(0, pulledItems.length);
  const coveredRect = [
    Math.min(...srcSlice.map(it => it.rect[0])) - 2,
    Math.min(...srcSlice.map(it => it.rect[1])) - 2,
    Math.max(...srcSlice.map(it => it.rect[2])) + 2,
    Math.max(...srcSlice.map(it => it.rect[3])) + 2,
  ];
  // Remove the pulled-back lines from next using a real empty textedit (with full lineIds) so textstrip removes ALL
  // pulled PDF text operators on save AND next's flow shifts remaining content up + cascades pull-back from next+1!
  const ctx2 = await pageCtx(next);
  const coveredLines = ctx2 ? ctx2.lines.filter(L => {
    const cy = (L.rect[1] + L.rect[3]) / 2, cx = (L.rect[0] + L.rect[2]) / 2;
    return cx >= coveredRect[0] - 4 && cx <= coveredRect[2] + 4 && cy >= coveredRect[1] - 2 && cy <= coveredRect[3] + 2;
  }) : [];
  next.objs = next.objs.filter(o => !o.pulledCover || o.pulledCover !== e.key);
  if (coveredLines.length) {
    const avgSz = coveredLines.reduce((s, L) => s + (L.size || 10), 0) / coveredLines.length;
    const lead = coveredLines.length > 1 ? Math.abs(coveredLines[0].y - coveredLines[coveredLines.length - 1].y) / (coveredLines.length - 1) : avgSz * 1.2;
    const covIds = coveredLines.map(L => L.id);
    next.objs.push({
      id: uid(), type: 'textedit',
      lineId: covIds[0],
      lineIds: covIds,
      para: { n: coveredLines.length, ids: covIds },
      orig: coveredLines.map(L => L.str).join('\n'),
      text: '',
      family: 'sans', size: +avgSz.toFixed(2), lead: +Math.max(avgSz * 1.05, lead).toFixed(2),
      color: '#000000', coverColor: '#ffffff', rot: 0,
      cover: coveredRect,
      rect: [coveredRect[0], coveredRect[3], coveredRect[0] + 1, coveredRect[3]],
      pulledCover: e.key,
    });
  } else {
    next.objs.push({ id: uid(), type: 'whiteout', rect: coveredRect, color: '#ffffff', pulledCover: e.key });
  }
  e.objs = e.objs.filter(o => !o.pulledBack);
  for (const it of pulledItems) e.objs.push({ id: uid(), type: 'text', ...it, rot: 0, pulledBack: true });
  rec._pulled = true;
  hooks.toast?.(`Pulled ${pulledItems.length} carried line${pulledItems.length > 1 ? 's' : ''} back from page ${S.pages.indexOf(next) + 1}.`);
  return true;
}
// ---------- carried to the next page (2.43.0) ----------
// the page after this one, if it is one of a PDF (text can go there)
function nextOf(e) { const i = S.pages.indexOf(e); const n = i >= 0 ? S.pages[i + 1] : null; return n?.src ? n : null; }
// the page's own picture of a box, as now drawn (for a table or picture carried to the next page: its look on screen)
const SNAP = new Map();
function snapOf(pv, B) {
  const cv = pagePic(pv), key = (pv?.key ?? '') + '|' + B.map(v => v.toFixed(1)).join() + '|' + (cv?.width || 0) + '|' + (pv?.renderCount || 0);
  if (SNAP.has(key)) return SNAP.get(key);
  let url = '';
  try { const k = cv.width / pv.vp.width, r = pv.vpRect(B).map(v => v * k), w = Math.max(1, Math.round(r[2] - r[0])), h = Math.max(1, Math.round(r[3] - r[1])), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(cv, Math.round(r[0]), Math.round(r[1]), w, h, 0, 0, w, h); url = c.toDataURL('image/png'); c.width = c.height = 0; } catch { }
  if (SNAP.size > 50) SNAP.clear(); if (url) SNAP.set(key, url); return url;
}
function clearCarried(next, from) { const n0 = next.objs.length; next.objs = next.objs.filter(o => o.carried?.from !== from); return next.objs.length !== n0; }
// Put what goes on to the next page there: under its header, top to bottom as it was, the same look (the PDF's font);
// the next page's own text and drawings below that place move down to make room (layout: the 'carry' source).
async function carryTo(pv, e, next, c1, items) {
  const was = JSON.stringify(next.objs.filter(o => o.carried?.from === e.key).map(o => [o.text ?? o.block?.box, o.rect.map(v => +v.toFixed(1)), o.spans || null]));
  const made = [];
  if (items.length) {
    const c2 = await pageCtx(next); if (!c2) return false;
    // the next page's header: what it repeats of this page in the same place (a report's patient block, its logo, a
    // table's title row), in its upper part – else its top 8 % (2.43.1: a tall header was taken for the body)
    const same = (a, b) => Math.abs(a[0] - b[0]) < 2 && Math.abs(a[1] - b[1]) < 2 && Math.abs(a[2] - b[2]) < 2 && Math.abs(a[3] - b[3]) < 2;
    const upper = c2.floor + (c2.ceil - c2.floor) * 0.45;
    const rep = [...c2.lines.filter(L => L.rect[1] > upper && c1.lines.some(M => M.str.trim() === L.str.trim() && same(M.rect, L.rect))).map(L => L.rect[1]),
      ...c2.blocks.filter(b => b[1] > upper && c1.blocks.some(B => same(B, b))).map(b => b[1])];
    const headBottom = Math.min(c2.ceil, ...rep);
    // the next page's first content under its header: the carried text goes just above it
    // (not its footer, on a page with hardly anything on it: the text ran over the footer and off the page, 3.14.0; there it goes under the header's own lines)
    const tops = [...c2.lines.filter(L => !L.ocr).map(L => L.rect[3]), ...c2.blocks.map(b => b[3])].filter(t => t < headBottom - 0.3 && t > c2.floor);
    const y = (tops.length ? Math.max(...tops) : Math.min(headBottom, ...c2.lines.filter(L => !L.ocr && L.rect[1] < headBottom && L.rect[3] >= headBottom - 0.3).map(L => L.rect[1] - L.size * 0.4))) + 0.5;
    items.sort((a, b) => b.top - a.top);
    let cur = y, prevBottom = null;
    for (const it of items) {
      if (prevBottom != null) cur -= Math.max(0, prevBottom - it.top); // (the room between them, as it was)
      let o;
      if (it.B) { // a table or picture: shown as the page's own picture of it; saved as the page's own drawing of it
        const B = padRect(it.B, 1.2), h = B[3] - B[1], snap = snapOf(pv, B);
        o = { type: 'image', block: { src: e.src, idx: e.idx, box: B.map(v => +v.toFixed(2)), snap }, rot: 0, rect: [B[0], cur - h, B[2], cur] };
        prevBottom = it.top - (it.B[3] - it.B[1]);
      } else if (it.L) {
        const m = hooks.lineObject?.(pv, it.L)?.o; if (!m || !(m.text || '').trim()) continue;
        const h = it.L.rect[3] - it.L.rect[1];
        o = { type: 'text', text: m.text, family: m.family, size: m.size, color: m.color, bold: !!m.bold, italic: !!m.italic, ...(m.spans?.length ? { spans: m.spans } : {}), rot: 0, rect: [it.L.rect[0], cur - h, it.L.rect[2] + 2, cur] };
        prevBottom = it.top - h;
      } else {
        const t = it.o, lh = lineH(t), rich = t.spans?.length ? layoutRich(t) : null, lines = rich ? rich.map(l => l.segs.map(z => z.t).join('')) : layoutLines(t), rest = lines.slice(it.k);
        const nonEmpty = rest.filter(l => l.trim()).length;
        if (!nonEmpty) continue;
        // its bold, italic and coloured words go with it (2.43.6: they came over in the main style)
        let tailSpans = null;
        if (rich) { tailSpans = []; rich.slice(it.k).forEach((l, n, all) => { for (const z of l.segs) tailSpans.push({ t: z.t, ...(z.b ? { b: true } : {}), ...(z.i ? { i: true } : {}), ...(z.c ? { c: z.c } : {}), ...(z.sup ? { sup: true } : z.sub ? { sub: true } : {}), ...(z.f ? { f: z.f } : {}), ...(z.z ? { z: z.z } : {}) }); if (n < all.length - 1) { const z = l.segs.at(-1) || {}; tailSpans.push({ t: t.wrapW && !l.end ? ' ' : '\n', ...(z.b ? { b: true } : {}), ...(z.i ? { i: true } : {}), ...(z.c ? { c: z.c } : {}) }); } }); }
        const dr = rich ? lineDrops(t, rich) : null, high = dr ? dr.at(-1) - dr[it.k] + lh : rest.length * lh, h = high + 2;
        o = { type: 'text', text: tailSpans ? tailSpans.map(z => z.t).join('') : rest.join(t.wrapW ? ' ' : '\n'), ...(tailSpans ? { spans: tailSpans } : {}), family: t.family, size: t.size, color: t.color, bold: !!t.bold, italic: !!t.italic, rot: 0, ...(t.wrapW ? { wrapW: t.wrapW } : {}), ...(t.lead ? { lead: t.lead } : {}), align: t.align, rect: [t.rect[0], cur - h, t.rect[2], cur] };
        prevBottom = it.top - high; if (t.z0) o.z0 = t.z0; o.nLines = nonEmpty;
      }
      cur = o.rect[1];
      o.id = uid(); made.push(o);
    }
    const h = y - cur + (made.length ? (made[0].size || 10) * 0.6 : 0);
    for (const o of made) { o.carried = { from: e.key, y, h: +h.toFixed(2), floor: +c1.floor.toFixed(2), ...(o.nLines > 1 ? { lines: o.nLines } : {}) }; delete o.nLines; }
  }
  const now = JSON.stringify(made.map(o => [o.text ?? o.block?.box, o.rect.map(v => +v.toFixed(1)), o.spans || null]));
  if (now === was) return false;
  next.objs = [...next.objs.filter(o => o.carried?.from !== e.key), ...made];
  return true;
}
function shift(o, d, dx = 0) {
  if (!d && !dx) return;
  o.rect = [o.rect[0] + dx, o.rect[1] + d, o.rect[2] + dx, o.rect[3] + d];
}
// A box cut around row lines (y: points below move by d < 0) and column lines (x: points right move by d > 0), each
// with a thin band beside the line that is stretched over the gap: → [{ src, dst }] covering the whole box
export function pieces(B, xs, ys) {
  const segs = (lo, hi, cuts, band, after, ownEnd) => { // (ownEnd: the end of a band that its own line's move takes)
    const edges = [lo, hi]; for (const c of cuts) { const [a, b] = band(c); if (a > lo && a < hi) edges.push(a); if (b > lo && b < hi) edges.push(b); }
    const E = [...new Set(edges.map(v => +v.toFixed(3)))].sort((p, q) => p - q), out = [];
    for (let i = 0; i + 1 < E.length; i++) {
      const a = E[i], b = E[i + 1]; if (b - a < 0.05) continue;
      const own = cuts.find(c => { const [p, q] = band(c); return Math.abs(p - a) < 0.01 && Math.abs(q - b) < 0.01; });
      const sh = cuts.filter(c => c !== own && after(c, a, b)).reduce((t, c) => t + c.d, 0);
      out.push({ a, b, da: sh + (own && ownEnd === 'a' ? own.d : 0), db: sh + (own && ownEnd === 'b' ? own.d : 0) });
    }
    return out;
  };
  // x: the band just left of the column line [x − 1.4, x − 0.8]; a piece right of a band's end moves right
  const X = segs(B[0], B[2], xs, c => [c.x - 1.4, c.x - 0.8], (c, a) => a >= c.x - 0.8 - 0.01, 'b');
  // y: the band just above the row line [y + 0.8, y + 1.4]; a piece under a band's bottom moves down
  const Y = segs(B[1], B[3], ys, c => [c.y + 0.8, c.y + 1.4], (c, a, b) => b <= c.y + 0.8 + 0.01, 'a');
  const out = [];
  for (const x of X) for (const y of Y) out.push({ src: [x.a, y.a, x.b, y.b], dst: [x.a + x.da, y.a + y.da, x.b + x.db, y.b + y.db] });
  return out;
}
// The whole plan for a page, for saving: the same as on screen, from the page itself
export async function planFor(entry) {
  // (3.7.0: nothing on the page can push anything – saving a 200-page scan unpacked every page's picture to find that out, a minute and 3 GB)
  if (!entry.widen?.length && !entry.objs.some(o => o.type === 'textedit' || o.carried)) return null;
  const ctx = await pageCtx(entry); if (!ctx) return null;
  const P = layout(ctx, entry.objs, { carry: !!nextOf(entry) && S.flowNext !== false });
  if (![...P.lineDy.values()].some(Boolean) && !P.blockDy.some(Boolean) && !P.stretch?.length && !P.lineDx?.size && !P.offLines?.size && !P.offBlocks?.size) return null;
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

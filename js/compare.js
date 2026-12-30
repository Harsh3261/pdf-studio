// Compare two versions of a PDF, on the device – what Acrobat Pro calls "Compare Files" and Bluebeam "Overlay Pages".
// Every added, deleted and changed word is listed (word by word, across page breaks, re-flowed lines and hyphenation),
// pages are paired even when pages were added or removed, and each pair is overlaid: only in the older version red,
// only in the newer one blue, unchanged grey. A comparison report (PDF) can be saved, and the changes can be added to
// this document as comments. Nothing leaves the phone.
import { el, $, pdfjsLib, PDFJS_OPTS, PL, fontkit, freeCanvas, capScale, CANVAS_MAX, uid, baseName, rectFromAnchor, isIOS } from './lib.js?v=3.12.0';
import { S, linesFromContent, lineSpans, checkpoint, emit } from './state.js?v=3.12.0';
import { toast, modal, deliverFile } from './ui.js?v=3.12.0';
import { icon } from './icons.js?v=3.12.0';
import * as Remote from './remote.js?v=3.12.0';

export const RED = [214, 40, 40], BLUE = [31, 95, 214];
const MAX_PAGES = 400;

// ---------- text: words with boxes ----------
const norm = (s) => s.normalize('NFKC').replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐‑‒–−]/g, '-').replace(/­/g, '');
// one page's words: {t: compare key, s: shown, p: page, boxes: [[x0, y0, x1, y1]] in PDF user space, line: index}
export function wordsOf(lines, p, lineBase = 0) {
  const out = [];
  lines.forEach((L, li) => {
    const off = L.angle === 0;
    for (const m of L.str.matchAll(/\S+/g)) {
      const a = m.index, b = a + m[0].length;
      const sp = off && lineSpans(L, a, b), box = sp?.length ? [sp[0][0], L.rect[1], sp.at(-1)[1], L.rect[3]] : L.rect.slice();
      out.push({ t: norm(m[0]), s: m[0], p, boxes: [box], line: lineBase + li });
    }
  });
  return out;
}
// words of a whole document; a word broken by a line-end hyphen is joined back ("compa-" + "rison")
export const docWords = async (pdf, onPage) => wordsFrom(await docLines(pdf, onPage));
async function docLines(pdf, onPage) {
  const pages = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    const lines = linesFromContent(await page.getTextContent());
    // (what is typed into form fields and text comments is not in the page's own text: a value changed there went unseen, 3.13.0)
    for (const a of await page.getAnnotations().catch(() => [])) {
      const t = a.hidden || a.password ? '' : a.subtype === 'Widget' ? (/^(Tx|Ch)$/.test(a.fieldType) ? [].concat(a.fieldValue ?? '').join(' ') : '') : a.subtype === 'FreeText' ? a.contentsObj?.str || '' : '';
      const r = a.rect; if (t.trim() && r) t.split(/\r\n?|\n/).forEach((str, k) => { if (str.trim()) lines.push({ str, x: r[0], y: r[3] - 12 * (k + 1), w: r[2] - r[0], size: 10, angle: 1, rect: r.slice(), items: [] }); });
    }
    const vp = page.getViewport({ scale: 1 });
    pages.push({ w: vp.width, h: vp.height, lines, view: page.view.slice(), rotate: page.rotate || 0 });
    page.cleanup();
    onPage?.(i);
  }
  return pages;
}
function wordsFrom(pages) {
  const words = []; let lineBase = 0;
  for (const [i, pg] of pages.entries()) {
    const ws = wordsOf(pg.lines, i, lineBase); lineBase += pg.lines.length; pg.words = ws.length;
    for (const w of ws) {
      const prev = words[words.length - 1];
      if (prev && prev.line !== w.line && /[A-Za-z]-$/.test(prev.t) && /^[a-z]/.test(w.t) && prev.line === w.line - 1) {
        prev.t = prev.t.slice(0, -1) + w.t; prev.s = prev.s + w.s; prev.boxes.push(...w.boxes); prev.pages = [prev.p, w.p]; continue;
      }
      words.push(w);
    }
  }
  return { words, pages };
}
// A line retyped in an editor is written at the end of its page (3.3.1): the same page then read in another order, and one changed word was
// told as a whole line gone, another added and the page number moved. The newer page's lines take the older one's order: each goes
// where the same line was, or the line at the same place; lines that are new stay behind the one they follow.
function orderLike(a, b) {
  if (!a.length || !b.length || a.length > 3000 || b.length > 3000) return null;
  const key = (L) => norm(L.str).replace(/\s+/g, ' ').trim(), taken = new Set(), rank = new Array(b.length).fill(-1);
  const at = (L, M) => Math.abs(L.rect[0] - M.rect[0]) < 3 && Math.abs(L.y - M.y) < 2.5 && (L.angle || 0) === (M.angle || 0), by = new Map(), nb = new Map();
  a.forEach((L, i) => { const k = key(L); by.has(k) ? by.get(k).push(i) : by.set(k, [i]); }); for (const L of b) nb.set(key(L), (nb.get(key(L)) || 0) + 1);
  const take = (j, i) => { rank[j] = i; taken.add(i); };
  b.forEach((L, j) => { const i = (by.get(key(L)) || []).find(x => !taken.has(x) && at(a[x], L)); if (i !== undefined) take(j, i); });
  // (a line found elsewhere on the page: only when it kept its place among the others – two values that changed places in a table are a change, not another reading order, 3.13.0)
  const cand = []; b.forEach((L, j) => { if (rank[j] >= 0) return; const k = key(L), c = by.get(k); if (c?.length === 1 && nb.get(k) === 1 && !taken.has(c[0])) cand.push([j, c[0]]); });
  if (cand.length) {
    const kept = []; rank.forEach((i, j) => { if (i >= 0) kept.push([j, i]); });
    const turned = ([j, i], [m, n]) => { const L = b[j], M = b[m], P = a[i], Q = a[n], dy = L.y - M.y, ey = P.y - Q.y, dx = L.rect[0] - M.rect[0], ex = P.rect[0] - Q.rect[0]; return Math.abs(dy) > 2.5 && Math.abs(ey) > 2.5 && dy * ey < 0 || Math.abs(dy) <= 2.5 && Math.abs(ey) <= 2.5 && dx * ex < 0; };
    const out = new Set(); cand.forEach((c, x) => { if (kept.some(q => turned(c, q)) || cand.some((q, y) => y !== x && turned(c, q))) out.add(x); });
    cand.forEach((c, x) => { if (!out.has(x)) take(c[0], c[1]); });
  }
  b.forEach((L, j) => { if (rank[j] >= 0) return; const i = a.findIndex((M, x) => !taken.has(x) && at(M, L)); if (i >= 0) take(j, i); });
  let last = -1, right = true; for (const r of rank) if (r >= 0) { if (r < last) { right = false; break; } last = r; } if (right) return null; // (already the same order)
  const runs = []; b.forEach((L, j) => { if (rank[j] >= 0 || !runs.length) runs.push({ r: rank[j], ls: [L] }); else runs.at(-1).ls.push(L); });
  return runs.map((x, n) => ({ ...x, n })).sort((p, q) => p.r - q.r || p.n - q.n).flatMap(x => x.ls);
}

// ---------- diff ----------
// Changed regions between two token sequences: [[a0, a1, b0, b1], …] (a[a0..a1) became b[b0..b1)).
// Common ends are trimmed; small regions are solved exactly (LCS); large ones are split at words that occur once in
// each side (patience diff) so long documents stay fast.
export function diff(a, b) {
  const out = [];
  const lcs = (a0, a1, b0, b1) => {
    const n = a1 - a0, m = b1 - b0, W = m + 1, T = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * W + j] = a[a0 + i] === b[b0 + j] ? T[(i + 1) * W + j + 1] + 1 : Math.max(T[(i + 1) * W + j], T[i * W + j + 1]);
    let i = 0, j = 0, ca = -1, cb = -1;
    const flush = () => { if (ca >= 0) { out.push([a0 + ca, a0 + i, b0 + cb, b0 + j]); ca = cb = -1; } };
    while (i < n || j < m) {
      if (i < n && j < m && a[a0 + i] === b[b0 + j]) { flush(); i++; j++; continue; }
      if (ca < 0) { ca = i; cb = j; }
      if (j >= m || (i < n && T[(i + 1) * W + j] >= T[i * W + j + 1])) i++; else j++;
    }
    flush();
  };
  const rec = (a0, a1, b0, b1, depth) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) { a0++; b0++; }
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) { a1--; b1--; }
    if (a0 === a1 && b0 === b1) return;
    if (a0 === a1 || b0 === b1 || depth > 60) { out.push([a0, a1, b0, b1]); return; }
    if ((a1 - a0) * (b1 - b0) <= 3e6 && Math.min(a1 - a0, b1 - b0) < 65000) { lcs(a0, a1, b0, b1); return; }
    // anchors: tokens found exactly once on each side, kept in order (longest increasing run)
    const ca = new Map(), cb = new Map();
    for (let i = a0; i < a1; i++) { const v = ca.get(a[i]); ca.set(a[i], v === undefined ? i : -1); }
    for (let j = b0; j < b1; j++) { const v = cb.get(b[j]); cb.set(b[j], v === undefined ? j : -1); }
    const pairs = [];
    for (const [t, i] of ca) { if (i < 0) continue; const j = cb.get(t); if (j !== undefined && j >= 0) pairs.push([i, j]); }
    pairs.sort((x, y) => x[0] - y[0]);
    const tails = [], prev = new Int32Array(pairs.length), idx = [];
    pairs.forEach(([, j], k) => {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < j) lo = mid + 1; else hi = mid; }
      tails[lo] = j; idx[lo] = k; prev[k] = lo ? idx[lo - 1] : -1;
    });
    if (!tails.length) { out.push([a0, a1, b0, b1]); return; }
    const chain = []; for (let k = idx[tails.length - 1]; k >= 0; k = prev[k]) chain.push(pairs[k]);
    chain.reverse();
    let pa = a0, pb = b0;
    for (const [i, j] of chain) { rec(pa, i, pb, j, depth + 1); pa = i + 1; pb = j + 1; }
    rec(pa, a1, pb, b1, depth + 1);
  };
  rec(0, a.length, 0, b.length, 0);
  out.sort((x, y) => x[0] - y[0] || x[2] - y[2]);
  const merged = [];
  for (const r of out) { const l = merged[merged.length - 1]; if (l && l[1] === r[0] && l[3] === r[2]) { l[1] = r[1]; l[3] = r[3]; } else merged.push(r.slice()); }
  return merged;
}
// A pure insertion or deletion can often sit in several places ("Section 1A … times. Section" vs "… Section 1A …
// times."); move it to where it starts and ends on line (or page) boundaries, as a person would read it.
export function slide(regions, A, B, ta, tb) {
  const startsLine = (W, i) => i <= 0 || i >= W.length || W[i].line !== W[i - 1].line;
  regions.forEach((r, k) => {
    const ins = r[0] === r[1], del = r[2] === r[3]; if (!ins && !del) return;
    const [W, t, x0, x1] = ins ? [B, tb, 2, 3] : [A, ta, 0, 1], [O, o0, o1] = ins ? [ta, 0, 1] : [tb, 2, 3];
    const lo = k ? regions[k - 1][x1] : 0, oLo = k ? regions[k - 1][o1] : 0, hi = k + 1 < regions.length ? regions[k + 1][x0] : t.length, oHi = k + 1 < regions.length ? regions[k + 1][o0] : O.length;
    const score = (a, b) => (startsLine(W, a) ? 2 : 0) + (startsLine(W, b) ? 1 : 0);
    let a = r[x0], b = r[x1], o = r[o0], best = [a, b, o, score(a, b)];
    // left while the token before equals the run's last one
    while (a - 1 >= lo && o - 1 >= oLo && t[a - 1] === t[b - 1]) { a--; b--; o--; const sc = score(a, b); if (sc > best[3]) best = [a, b, o, sc]; }
    a = r[x0]; b = r[x1]; o = r[o0];
    while (b < hi && o < oHi && t[a] === t[b]) { a++; b++; o++; const sc = score(a, b); if (sc > best[3]) best = [a, b, o, sc]; }
    r[x0] = best[0]; r[x1] = best[1]; r[o0] = r[o1] = best[2];
  });
  return regions;
}
const ids = (words, dict) => Int32Array.from(words, w => { let v = dict.get(w.t); if (v === undefined) { v = dict.size; dict.set(w.t, v); } return v; });

const clip = (s, n = 140) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const join = (ws) => ws.map(w => w.s).join(' ');
// text changes with where they are on each side
export function textChanges(A, B, regions) {
  return regions.map(([a0, a1, b0, b1]) => {
    const oldW = A.slice(a0, a1), newW = B.slice(b0, b1);
    const kind = !oldW.length ? 'added' : !newW.length ? 'deleted' : 'changed';
    // the place in the other version (for a deletion: where it was, in the new one; for an insertion: in the old one)
    const near = (W, i) => W[i] || W[i - 1] || null;
    return {
      kind, old: join(oldW), new: join(newW), oldW, newW,
      pa: oldW.length ? oldW[0].p : near(A, a0)?.p ?? 0, pb: newW.length ? newW[0].p : near(B, b0)?.p ?? 0,
      atOld: oldW.length ? null : anchorOf(A, a0), atNew: newW.length ? null : anchorOf(B, b0),
    };
  });
}
function anchorOf(W, i) { // a caret position: just before word i, or after the last one
  if (W[i]) { const b = W[i].boxes[0]; return { p: W[i].p, x: b[0], y0: b[1], y1: b[3] }; }
  if (W[i - 1]) { const w = W[i - 1], b = w.boxes[w.boxes.length - 1]; return { p: w.pages ? w.pages[1] : w.p, x: b[2], y0: b[1], y1: b[3] }; }
  return null;
}
export function describe(c) {
  if (c.kind === 'added') return `Added “${clip(c.new)}”`;
  if (c.kind === 'deleted') return `Deleted “${clip(c.old)}”`;
  return `Changed “${clip(c.old, 70)}” to “${clip(c.new, 70)}”`;
}

// ---------- pairing pages ----------
// Pages are paired in order, by the words they share (so an inserted or removed page shifts the pairing correctly);
// pages without text pair by position.
export function pairPages(A, B, nA, nB, regions, pagesA, pagesB) {
  const share = new Map(), key = (i, j) => i * 100000 + j;
  let ai = 0, bj = 0;
  const eq = (x0, x1, y0) => { for (let k = 0; k < x1 - x0; k++) { const kk = key(A[x0 + k].p, B[y0 + k].p); share.set(kk, (share.get(kk) || 0) + 1); } };
  for (const [a0, a1, b0, b1] of regions) { eq(ai, a0, bj); ai = a1; bj = b1; }
  eq(ai, A.length, bj);
  const score = (i, j) => {
    const wa = pagesA[i].words, wb = pagesB[j].words;
    if (!wa && !wb) return 0.3;
    if (!wa || !wb) return -0.1;
    return (share.get(key(i, j)) || 0) / Math.max(1, Math.min(wa, wb)) - 0.1;
  };
  const GAP = -0.35, W = nB + 1, D = new Float64Array((nA + 1) * W), M = new Uint8Array((nA + 1) * W);
  for (let i = 1; i <= nA; i++) { D[i * W] = i * GAP; M[i * W] = 1; }
  for (let j = 1; j <= nB; j++) { D[j] = j * GAP; M[j] = 2; }
  for (let i = 1; i <= nA; i++) for (let j = 1; j <= nB; j++) {
    const d = D[(i - 1) * W + j - 1] + score(i - 1, j - 1), u = D[(i - 1) * W + j] + GAP, l = D[i * W + j - 1] + GAP;
    if (d >= u && d >= l) { D[i * W + j] = d; M[i * W + j] = 0; } else if (u >= l) { D[i * W + j] = u; M[i * W + j] = 1; } else { D[i * W + j] = l; M[i * W + j] = 2; }
  }
  const pairs = []; let i = nA, j = nB;
  while (i > 0 || j > 0) {
    const m = i && j ? M[i * W + j] : i ? 1 : 2;
    if (m === 0) { pairs.push({ a: i - 1, b: j - 1 }); i--; j--; } else if (m === 1) { pairs.push({ a: i - 1, b: null }); i--; } else { pairs.push({ a: null, b: j - 1 }); j--; }
  }
  return pairs.reverse();
}

// ---------- pictures: render, overlay, visual differences ----------
async function renderTo(pdf, i, scale, W, H, x = 0, y = 0) { // (x, y: where the part begins, in points from the page's top left)
  const page = await pdf.getPage(i + 1), vp = page.getViewport({ scale, offsetX: -x * scale, offsetY: -y * scale });
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  await page.render({ canvasContext: g, viewport: vp, intent: 'print', annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
  page.cleanup();
  return { c, vp };
}
// both pages at the same scale, top-left aligned: ink only in old, only in new, in both
export async function overlayPair(pa, pb, ia, ib, targetW) {
  const da = pa && (await pa.getPage(ia + 1)).getViewport({ scale: 1 }), db = pb && (await pb.getPage(ib + 1)).getViewport({ scale: 1 });
  const wPt = Math.max(da?.width || 0, db?.width || 0), hPt = Math.max(da?.height || 0, db?.height || 0);
  let scale = targetW / wPt; scale = capScale(wPt, hPt, scale, Math.min(CANVAS_MAX, isIOS ? 6e6 : 12e6));
  const W = Math.round(wPt * scale), H = Math.round(hPt * scale);
  const ra = pa ? await renderTo(pa, ia, scale, W, H) : null, rb = pb ? await renderTo(pb, ib, scale, W, H) : null;
  return { W, H, scale, ra, rb };
}
// a page that holds more than words and rules (drawn letters, a drawing, a scan) looked at closely, 3.2 px to a point: at the coarse look's 1 px a 5 made an 8 is
// two pixels or none. A large sheet goes in parts, each no larger than a phone can hold (3.13.0).
async function closeLook(pa, pb, ia, ib, boxes, tick) {
  const da = (await pa.getPage(ia + 1)).getViewport({ scale: 1 }), db = (await pb.getPage(ib + 1)).getViewport({ scale: 1 }), wPt = Math.max(da.width, db.width), hPt = Math.max(da.height, db.height), s = 3.2, cap = isIOS ? 5e6 : 1.1e7, out = [];
  let nx = 1, ny = 1; while ((wPt / nx + 8) * (hPt / ny + 8) * s * s > cap) wPt / nx > hPt / ny ? nx++ : ny++;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!await tick(j * nx + i + 1, nx * ny)) return null;
    const x = Math.max(0, i * wPt / nx - 4), y = Math.max(0, j * hPt / ny - 4), w = Math.min(wPt, (i + 1) * wPt / nx + 4) - x, h = Math.min(hPt, (j + 1) * hPt / ny + 4) - y, W = Math.round(w * s), H = Math.round(h * s);
    const ra = await renderTo(pa, ia, s, W, H, x, y), rb = await renderTo(pb, ib, s, W, H, x, y), vd = visualDiff(ra, rb, W, H, boxes(ra.vp, rb.vp), 'close'); freeCanvas(ra.c); freeCanvas(rb.c);
    for (const r of vd.regions) out.push([(x + r[0] * w) / wPt, (y + r[1] * h) / hPt, (x + r[2] * w) / wPt, (y + r[3] * h) / hPt]);
  }
  return out;
}
// areas that touch are one
function joined(list) {
  const out = []; for (let r of list) { for (let k = out.length - 1; k >= 0; k--) { const q = out[k]; if (r[0] <= q[2] && r[2] >= q[0] && r[1] <= q[3] && r[3] >= q[1]) { r = [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[2]), Math.max(r[3], q[3])]; out.splice(k, 1); k = out.length; } } out.push(r); }
  return out;
}
const lum = (d, k) => 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
// masks of ink (darker than paper), a 1-pixel tolerance so anti-aliasing is not a "change", and changed regions
export function visualDiff(ra, rb, W, H, ignore = [], look = '') { // look: 'whole' – colours too, and is there more than words and rules; 'close' – small print
  const colour = look === 'whole', least = look === 'close' ? 3 : 4, few = look === 'close' ? 5 : 12;
  const da = ra ? ra.c.getContext('2d').getImageData(0, 0, W, H).data : null, db = rb ? rb.c.getContext('2d').getImageData(0, 0, W, H).data : null;
  const N = W * H, ia = new Uint8Array(N), ib = new Uint8Array(N);
  for (let p = 0, k = 0; p < N; p++, k += 4) { if (da && lum(da, k) < 200) ia[p] = 1; if (db && lum(db, k) < 200) ib[p] = 1; }
  const dil = (m) => { const o = new Uint8Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; if (!m[p]) continue; for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) o[yy * W + xx] = 1; } } } return o; };
  const xa = dil(ia), xb = dil(ib);
  // 0 nothing, 1 both, 2 only old, 3 only new
  const kind = new Uint8Array(N); let onlyA = 0, onlyB = 0;
  for (let p = 0; p < N; p++) {
    if (ia[p] && !xb[p]) { kind[p] = 2; onlyA++; } else if (ib[p] && !xa[p]) { kind[p] = 3; onlyB++; } else if (ia[p] || ib[p]) kind[p] = 1;
  }
  // a colour alone: a highlight or a shaded box (paler than ink, so not seen above) away from any ink; words in another colour (red, green, blue ink that has none of its kind near it in the other version)
  const tinted = new Uint8Array(N);
  if (colour && da && db) {
    for (let p = 0, k = 0; p < N; p++, k += 4) if (!xa[p] && !xb[p] && Math.max(Math.abs(da[k] - db[k]), Math.abs(da[k + 1] - db[k + 1]), Math.abs(da[k + 2] - db[k + 2])) > 60) tinted[p] = 1;
    const kindOf = (d, m) => { const o = new Uint8Array(N); let n = 0; for (let p = 0, k = 0; p < N; p++, k += 4) if (m[p]) { const r = d[k], g = d[k + 1], b = d[k + 2], mx = Math.max(r, g, b); if (mx - Math.min(r, g, b) > 90) { o[p] = mx === r ? 1 : mx === g ? 2 : 3; n++; } } o.n = n; return o; };
    const ca = kindOf(da, ia), cb = kindOf(db, ib), near = (o, p, c) => { const x = p % W; for (let dy = -W; dy <= W; dy += W) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < W && o[p + dy + dx] === c) return true; return false; };
    if (ca.n || cb.n) for (let p = 0; p < N; p++) if (ca[p] && xb[p] && !near(cb, p, ca[p]) || cb[p] && xa[p] && !near(ca, p, cb[p])) tinted[p] = 1;
  }
  // changed regions: 12-px cells with enough changed pixels, joined with their neighbours
  // (text is compared word by word, so pixels inside words – changed, moved or not – don't make a "changed area")
  const skip = new Uint8Array(N);
  for (const [x0, y0, x1, y1] of ignore) for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) skip.fill(1, y * W + Math.max(0, Math.floor(x0)), y * W + Math.min(W, Math.ceil(x1)));
  // is there anything besides the words and straight rules? (ink outside the words' boxes that is no part of a long level or upright line)
  let loose = 0; if (colour) {
    const ink = new Uint8Array(N); for (let p = 0; p < N; p++) if ((ia[p] || ib[p]) && !skip[p]) ink[p] = 1;
    const strike = (n, m, at) => { for (let a = 0; a < n; a++) for (let b = 0, from = -1; b <= m; b++) { const on = b < m && ink[at(a, b)]; if (on && from < 0) from = b; else if (!on && from >= 0) { if (b - from >= 24) for (let c = from; c < b; c++) ink[at(a, c)] |= 2; from = -1; } } };
    strike(H, W, (y, x) => y * W + x); strike(W, H, (x, y) => y * W + x); for (let p = 0; p < N; p++) if (ink[p] === 1) loose++;
  }
  const C = 12, cw = Math.ceil(W / C), ch = Math.ceil(H / C), cell = new Uint16Array(cw * ch);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (kind[y * W + x] >= 2 && !skip[y * W + x] || tinted[y * W + x]) cell[((y / C) | 0) * cw + ((x / C) | 0)]++;
  const on = new Uint8Array(cw * ch); for (let k = 0; k < on.length; k++) on[k] = cell[k] >= least ? 1 : 0;
  const seen = new Uint8Array(cw * ch), regions = [];
  for (let k = 0; k < on.length; k++) {
    if (!on[k] || seen[k]) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, px = 0; const st = [k]; seen[k] = 1;
    while (st.length) {
      const q = st.pop(), cx = q % cw, cy = (q / cw) | 0; px += cell[q];
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue; const nk = ny * cw + nx; if (on[nk] && !seen[nk]) { seen[nk] = 1; st.push(nk); } }
    }
    if (px >= few) regions.push([x0 * C / W, y0 * C / H, Math.min(W, (x1 + 1) * C) / W, Math.min(H, (y1 + 1) * C) / H]);
  }
  return { kind, onlyA, onlyB, regions, da, db, loose };
}
// paint the overlay: grey where both have ink, red only-old, blue only-new (darkness kept, so text stays readable)
export function paintOverlay(ctx, ra, rb, W, H, vd) {
  const out = ctx.createImageData(W, H), o = out.data;
  const da = vd.da, db = vd.db; // (read once, by visualDiff)
  for (let p = 0, k = 0; p < W * H; p++, k += 4) {
    const la = da ? lum(da, k) : 255, lb = db ? lum(db, k) : 255, t = vd.kind[p];
    let r = 255, g = 255, b = 255;
    if (t === 2) { const s = Math.min(1, (255 - la) / 150); r = 255 - s * (255 - RED[0]); g = 255 - s * (255 - RED[1]); b = 255 - s * (255 - RED[2]); }
    else if (t === 3) { const s = Math.min(1, (255 - lb) / 150); r = 255 - s * (255 - BLUE[0]); g = 255 - s * (255 - BLUE[1]); b = 255 - s * (255 - BLUE[2]); }
    else { const v = Math.min(la, lb); const gv = 255 - (255 - v) * 0.62; r = g = b = gv; }
    o[k] = r; o[k + 1] = g; o[k + 2] = b; o[k + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
}

// ---------- the whole comparison ----------
export async function compareDocs(oldBytes, newBytes, { progress = () => { }, stop = () => false, analysisW = 640 } = {}) {
  const load = async (bytes, which) => {
    try { return await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice() }).promise; }
    catch (e) {
      if (e?.name === 'PasswordException') throw new Error(`The ${which} version is password-protected. Open it here, unlock it (Export → Unlock), save a copy and compare with that.`);
      throw new Error(`The ${which} version could not be read as a PDF (${e?.message || e}).`);
    }
  };
  const pa = await load(oldBytes, 'older'), pb = await load(newBytes, 'newer');
  if (pa.numPages > MAX_PAGES || pb.numPages > MAX_PAGES) throw new Error(`Compare handles up to ${MAX_PAGES} pages per version.`);
  const A = await docWords(pa, (i) => progress(`Reading the older version… page ${i + 1} of ${pa.numPages}`));
  if (stop()) return null;
  const B = await docWords(pb, (i) => progress(`Reading the newer version… page ${i + 1} of ${pb.numPages}`));
  if (stop()) return null;
  for (const D of [A, B]) { D.byPage = []; for (const w of D.words) for (const pg of w.pages || [w.p]) (D.byPage[pg] ??= []).push(w); }
  progress('Comparing the text…'); await new Promise(r => setTimeout(r, 0));
  const look = () => { const dict = new Map(), ta = ids(A.words, dict), tb = ids(B.words, dict); return slide(diff(ta, tb), A.words, B.words, ta, tb); };
  let regions = look();
  if (regions.length) { // (pages that go together, read in the same order)
    let moved = false; for (const { a, b } of pairPages(A.words, B.words, pa.numPages, pb.numPages, regions, A.pages, B.pages)) { if (a === null || b === null) continue; const ls = orderLike(A.pages[a].lines, B.pages[b].lines); if (ls) { B.pages[b].lines = ls; moved = true; } }
    if (moved) { Object.assign(B, wordsFrom(B.pages)); B.byPage = []; for (const w of B.words) for (const pg of w.pages || [w.p]) (B.byPage[pg] ??= []).push(w); regions = look(); }
  }
  const changes = textChanges(A.words, B.words, regions);
  const pairs = pairPages(A.words, B.words, pa.numPages, pb.numPages, regions, A.pages, B.pages);
  for (let k = 0; k < pairs.length; k++) {
    if (stop()) return null;
    const pr = pairs[k];
    progress(`Comparing the pictures… page ${k + 1} of ${pairs.length}`);
    if (pr.a === null || pr.b === null) { pr.visual = []; continue; }
    const r = await overlayPair(pa, pb, pr.a, pr.b, analysisW);
    const boxesOf = (ign, words, pg, vp) => { for (const w of words) w.boxes.forEach((bx, bi) => { if ((w.pages ? w.pages[bi > 0 ? 1 : 0] : w.p) !== pg) return; const q = vp.convertToViewportRectangle(bx); ign.push([Math.min(q[0], q[2]) - 3, Math.min(q[1], q[3]) - 3, Math.max(q[0], q[2]) + 3, Math.max(q[1], q[3]) + 3]); }); };
    const boxes = (va, vb) => { const ign = []; boxesOf(ign, A.byPage[pr.a] || [], pr.a, va); boxesOf(ign, B.byPage[pr.b] || [], pr.b, vb); return ign; };
    const vd = visualDiff(r.ra, r.rb, r.W, r.H, boxes(r.ra.vp, r.rb.vp), 'whole');
    pr.visual = vd.regions; pr.ink = [vd.onlyA, vd.onlyB]; pr.shift = vd.onlyA + vd.onlyB > 40;
    freeCanvas(r.ra.c); freeCanvas(r.rb.c);
    if (vd.loose > 12) {
      const more = await closeLook(pa, pb, pr.a, pr.b, boxes, async (n, of) => { progress(`Comparing the pictures closely… page ${k + 1} of ${pairs.length}${of > 1 ? `, part ${n} of ${of}` : ''}`); await new Promise(f => setTimeout(f, 0)); return !stop(); });
      if (!more) return null; pr.visual = joined([...vd.regions, ...more]);
    }
  }
  // each change is shown with its page pair: a deletion with the older page it came from, others with the newer page
  for (const c of changes) {
    c.pair = c.kind === 'deleted' ? pairs.findIndex(p => p.a === c.pa) : pairs.findIndex(p => p.b === c.pb);
    if (c.pair < 0) c.pair = pairs.findIndex(p => p.a === c.pa || p.b === c.pb);
  }
  pairs.forEach((p, k) => { p.text = changes.filter(c => c.pair === k).length; p.changed = p.a === null || p.b === null || p.text > 0 || p.visual.length > 0; });
  return { pa, pb, A, B, changes, pairs };
}

// ---------- UI ----------
let st = null; // the open comparison
const counts = (R) => ({ text: R.changes.length, added: R.changes.filter(c => c.kind === 'added').length, deleted: R.changes.filter(c => c.kind === 'deleted').length, changed: R.changes.filter(c => c.kind === 'changed').length, pagesAdded: R.pairs.filter(p => p.a === null).length, pagesRemoved: R.pairs.filter(p => p.b === null).length, visual: R.pairs.filter(p => p.a !== null && p.b !== null && p.visual.length && !p.text).length, pages: R.pairs.filter(p => p.changed).length });
export function summaryText(R) {
  const n = counts(R), parts = [];
  if (n.text) parts.push(`${n.text} text change${n.text > 1 ? 's' : ''} (${[n.changed && n.changed + ' changed', n.added && n.added + ' added', n.deleted && n.deleted + ' deleted'].filter(Boolean).join(', ')})`);
  if (n.pagesAdded) parts.push(`${n.pagesAdded} page${n.pagesAdded > 1 ? 's' : ''} added`);
  if (n.pagesRemoved) parts.push(`${n.pagesRemoved} page${n.pagesRemoved > 1 ? 's' : ''} removed`);
  if (n.visual) parts.push(`${n.visual} page${n.visual > 1 ? 's' : ''} with drawing or picture changes only`);
  if (parts.length) return parts.join(' · ');
  const shifted = R.pairs.filter(p => p.shift).length;
  return shifted ? `No changed words or drawings. On ${shifted} page${shifted > 1 ? 's' : ''} the same text stands in another place.` : 'No differences found.';
}
// what the result stands on – a clean one is relied upon
export function comparedText(R) {
  const both = R.pairs.filter(p => p.a !== null && p.b !== null), bare = both.filter(p => !R.A.pages[p.a].words || !R.B.pages[p.b].words).map(p => p.b + 1), n = R.B.words.length;
  const list = (l) => l.length > 8 ? `${l.length} pages have` : l.length > 1 ? `Pages ${l.slice(0, -1).join(', ')} and ${l.at(-1)} have` : `Page ${l[0]} has`;
  return `Compared: ${both.length} page${both.length === 1 ? '' : 's'}, ${n ? `every word (${n.toLocaleString()}, with form fields and text comments) and ` : ''}the picture of each page.${bare.length ? ` ${list(bare)} no text (a scan, a picture or drawn letters): only the picture was compared there.` : ''} Notes, attachments and hidden layers are not compared.`;
}

// "Compare" (View tab): pick the other version, then the results screen
export async function openCompare(build) {
  if (!S.pages.length) { toast('Open one version of the PDF first, then choose the other one to compare with.', true); return; }
  let role = 'old', file = null;
  const input = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: '', 'aria-hidden': 'true', tabindex: '-1' });
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'The file you choose is' }, ...[['old', 'The older version'], ['new', 'The newer version']].map(([v, l]) =>
    el('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === role), text: l, onclick: (e) => { role = v; seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === role))); } })));
  const body = el('div', { class: 'cmp-pick' },
    el('p', { class: 'hint', text: 'Compare this PDF with another version of it: every added, deleted and changed word is listed, and the pages are laid over each other – only in the older version in red, only in the newer one in blue, unchanged in gray. It all happens on this device.' }),
    el('div', { class: 'lbl', text: 'The file you choose is' }), seg,
    el('button', { type: 'button', class: 'btn primary wide', 'data-act': 'cmp-choose', html: icon('compare') + '<span>Choose the other PDF</span>', onclick: () => input.click() }),
    el('button', { type: 'button', class: 'btn wide', 'data-act': 'cmp-link', html: icon('link') + '<span>Or open from a link or Drive</span>', onclick: () => {
      $('#modalActions button')?.click(); // (this window away first: the Link or Drive sheet opened behind it, out of reach)
      Remote.openRemoteSheet({ title: 'Compare with a PDF from a link or Google Drive', accept: 'pdf', multiple: false, onFiles: (fs) => { if (fs[0]) compareWith(fs[0], role, build); }, onBack: () => openCompare(build) });
    } }), input);
  input.addEventListener('change', () => { file = input.files[0] || null; input.value = ''; if (file) $('#modalActions .primary')?.click(); });
  const r = await modal('Compare versions', body, [{ label: 'Cancel', value: null }, { label: 'Compare', primary: true, value: 'go' }]);
  if (r !== 'go') return;
  if (!file) { toast('Choose the other PDF first (Compare → Choose the other PDF).', true); return; }
  await compareWith(file, role, build);
}
async function compareWith(file, role, build) {
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast(`${file.name} isn’t a PDF.`, true); return; }
  const mine = await build({ skipRedactConfirm: false, compress: null }); if (!mine) return;
  const other = new Uint8Array(await file.arrayBuffer());
  const myName = S.fileName || 'this document', otherName = file.name;
  const ui = openScreen();
  let stopped = false;
  ui.stopBtn.onclick = () => { stopped = true; ui.status('Stopping…'); };
  try {
    const R = await compareDocs(role === 'old' ? other : mine.bytes, role === 'old' ? mine.bytes : other, { progress: ui.status, stop: () => stopped });
    if (!R) { closeScreen(); toast('Comparison stopped.'); return; }
    st = { ...R, names: role === 'old' ? [otherName, myName] : [myName, otherName], mineIs: role === 'old' ? 'new' : 'old', at: new Date(), mode: 'overlay', only: true, zoom: 1, cur: 0 };
    showResults(ui);
  } catch (e) { closeScreen(); toast(e.message || String(e), true); }
}

function openScreen() {
  closeScreen();
  const status = el('div', { class: 'cmp-status', role: 'status', text: 'Reading both versions…' });
  const stopBtn = el('button', { type: 'button', class: 'btn', 'data-act': 'cmp-stop', text: 'Stop' });
  const root = el('div', { id: 'cmp', class: 'cmp', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Compare versions' },
    el('div', { class: 'cmp-top' },
      el('button', { type: 'button', class: 'ib', 'data-act': 'cmp-close', 'aria-label': 'Close compare', html: icon('close'), onclick: () => closeScreen() }),
      el('div', { class: 'cmp-title', text: 'Compare versions' })),
    el('div', { class: 'cmp-work' }, status, stopBtn));
  document.body.append(root);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeScreen(); });
  return { root, status: (m) => { status.textContent = m; }, stopBtn };
}
export function closeScreen() {
  const r = $('#cmp'); if (!r) return;
  r.querySelectorAll('canvas').forEach(freeCanvas);
  r.remove();
  if (st) { try { st.pa.destroy(); st.pb.destroy(); } catch { } st = null; }
}

function showResults(ui) {
  const R = st, n = counts(R);
  const view = el('div', { class: 'cmp-view', 'aria-label': 'Page comparison' });
  const canvas = el('canvas', { class: 'cmp-canvas' }), marks = el('div', { class: 'cmp-marks' }), stage = el('div', { class: 'cmp-stage' }, canvas, marks);
  view.append(stage);
  const label = el('div', { class: 'cmp-page', 'aria-live': 'polite' });
  const prev = el('button', { type: 'button', class: 'ib', 'data-act': 'cmp-prev', 'aria-label': 'Previous page', html: icon('left') });
  const next = el('button', { type: 'button', class: 'ib', 'data-act': 'cmp-next', 'aria-label': 'Next page', html: icon('right') });
  const modes = el('div', { class: 'seg', role: 'group', 'aria-label': 'Show' }, ...[['overlay', 'Overlay'], ['old', 'Older'], ['new', 'Newer']].map(([v, l]) =>
    el('button', { type: 'button', 'data-mode': v, 'aria-pressed': String(R.mode === v), text: l, onclick: () => { R.mode = v; modes.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === v))); draw(); } })));
  const zoomBtn = el('button', { type: 'button', class: 'btn small', 'data-act': 'cmp-zoom', 'aria-label': 'Zoom 1×, tap for 2×', text: '1×', onclick: () => { R.zoom = R.zoom >= 3 ? 1 : R.zoom === 1 ? 2 : 3; zoomBtn.textContent = `${R.zoom}×`; zoomBtn.setAttribute('aria-label', `Zoom ${R.zoom}×, tap for ${R.zoom >= 3 ? 1 : R.zoom + 1}×`); draw(); } });
  const onlyBox = el('input', { type: 'checkbox', checked: R.only ? '' : null, onchange: () => { R.only = onlyBox.checked; if (R.only && !R.pairs[R.cur].changed) go(1, true); else draw(); } });
  const legend = el('div', { class: 'cmp-legend' }, el('span', { class: 'sw old' }), el('span', { text: 'only in older' }), el('span', { class: 'sw new' }), el('span', { text: 'only in newer' }), el('span', { class: 'sw both' }), el('span', { text: 'in both' }));
  const list = el('div', { class: 'cmp-list', role: 'list' });
  const reportBtn = el('button', { type: 'button', class: 'btn primary', 'data-act': 'cmp-report', html: icon('save') + '<span>Save report</span>', onclick: () => saveReport() });
  const markBtn = el('button', { type: 'button', class: 'btn', 'data-act': 'cmp-mark', 'aria-label': `Add the changes to this (${R.mineIs === 'new' ? 'newer' : 'older'}) PDF as comments`, title: `Add the changes to this (${R.mineIs === 'new' ? 'newer' : 'older'}) PDF as comments`, html: icon('comment') + '<span>Add as comments</span>', onclick: () => addComments() });
  const work = ui.root.querySelector('.cmp-work');
  work.replaceWith(el('div', { class: 'cmp-body' },
    el('div', { class: 'cmp-sum' }, el('div', { class: 'cmp-files', text: `Older: ${R.names[0]} (${R.pa.numPages} p) → Newer: ${R.names[1]} (${R.pb.numPages} p)` }), el('div', { class: 'cmp-count', 'data-cmp': 'summary', text: summaryText(R) }), el('div', { class: 'cmp-files', 'data-cmp': 'what', text: comparedText(R) })),
    el('div', { class: 'cmp-bar' }, prev, label, next, modes, zoomBtn, el('label', { class: 'chk' }, onlyBox, el('span', { text: 'Changed only' }))),
    legend, view,
    el('div', { class: 'cmp-side' }, el('div', { class: 'lbl', text: n.text ? `Text changes (${n.text})` : 'Text changes' }), list),
    el('div', { class: 'cmp-actions' }, reportBtn, markBtn)));
  // the change list (all pages), grouped by page
  const fill = () => {
    list.replaceChildren();
    if (!R.changes.length && !R.pairs.some(p => p.a === null || p.b === null || p.visual.length)) { list.append(el('p', { class: 'hint', text: 'No differences.' })); return; }
    R.pairs.forEach((p, k) => {
      const cs = R.changes.filter(c => c.pair === k);
      const extra = p.a === null ? 'Page added in the newer version' : p.b === null ? 'Page removed (only in the older version)' : !cs.length && p.visual.length ? `Drawing or picture changed (${p.visual.length} area${p.visual.length > 1 ? 's' : ''})` : '';
      if (!cs.length && !extra) return;
      list.append(el('div', { class: 'cmp-grp', text: pageName(p) }));
      if (extra) list.append(el('button', { type: 'button', class: 'cmp-item vis', role: 'listitem', 'data-pair': k, text: extra, onclick: () => { R.cur = k; draw(); } }));
      for (const c of cs) list.append(el('button', { type: 'button', class: 'cmp-item ' + c.kind, role: 'listitem', 'data-pair': k, 'data-ci': R.changes.indexOf(c), text: describe(c), onclick: () => { R.cur = k; draw(R.changes.indexOf(c)); } }));
    });
  };
  const visible = () => R.pairs.map((p, k) => k).filter(k => !R.only || R.pairs[k].changed);
  const go = (d, fromToggle) => {
    const ks = visible(); if (!ks.length) { if (fromToggle) { R.only = false; onlyBox.checked = false; } draw(); return; }
    let pos = ks.indexOf(R.cur);
    if (pos < 0) pos = d > 0 ? ks.findIndex(k => k > R.cur) : ks.length - 1 - [...ks].reverse().findIndex(k => k < R.cur);
    else pos += d;
    R.cur = ks[Math.max(0, Math.min(ks.length - 1, pos < 0 ? 0 : pos))]; draw();
  };
  prev.onclick = () => go(-1); next.onclick = () => go(1);
  let drawing = 0;
  const draw = (...a) => drawNow(...a).catch(e => { if (st === R) throw e; }); // (closed while a page was being drawn: nothing to say)
  const drawNow = async (flash = -1) => {
    const my = ++drawing, p = R.pairs[R.cur];
    const ks = visible(), pos = ks.indexOf(R.cur);
    label.textContent = pageName(p) + (ks.length ? `  ·  ${pos + 1} of ${ks.length}` : '');
    prev.disabled = pos <= 0; next.disabled = pos < 0 || pos >= ks.length - 1;
    list.querySelectorAll('.cmp-item').forEach(b => b.classList.toggle('cur', +b.dataset.pair === R.cur));
    const targetW = Math.min(2400, Math.max(320, view.clientWidth - 16) * Math.min(2, devicePixelRatio || 1) * R.zoom);
    const r = await overlayPair(p.a === null ? null : R.pa, p.b === null ? null : R.pb, p.a, p.b, targetW);
    if (my !== drawing) { freeCanvas(r.ra?.c); freeCanvas(r.rb?.c); return; }
    canvas.width = r.W; canvas.height = r.H;
    const cssW = r.W / Math.min(2, devicePixelRatio || 1); canvas.style.width = cssW + 'px'; stage.style.width = cssW + 'px';
    const g = canvas.getContext('2d');
    if (R.mode === 'overlay' || !(R.mode === 'old' ? r.ra : r.rb)) paintOverlay(g, r.ra, r.rb, r.W, r.H, visualDiff(r.ra, r.rb, r.W, r.H));
    else g.drawImage((R.mode === 'old' ? r.ra : r.rb).c, 0, 0);
    // boxes round the changed words (and carets where words were removed)
    marks.replaceChildren();
    const k = cssW / r.W;
    const put = (vp, box, cls, ci) => {
      const [x0, y0, x1, y1] = vp.convertToViewportRectangle(box), m = el('div', { class: 'cmp-mark ' + cls, 'data-ci': ci });
      Object.assign(m.style, { left: Math.min(x0, x1) * k - 1.5 + 'px', top: Math.min(y0, y1) * k - 1.5 + 'px', width: Math.abs(x1 - x0) * k + 3 + 'px', height: Math.abs(y1 - y0) * k + 3 + 'px' });
      marks.append(m); return m;
    };
    R.changes.forEach((c, ci) => {
      if (c.pair !== R.cur) return;
      const boxes = (ws, pg, vp, cls) => { for (const w of ws) w.boxes.forEach((b, bi) => { if ((w.pages ? w.pages[bi > 0 ? 1 : 0] : w.p) === pg) put(vp, b, cls, ci); }); };
      if (R.mode !== 'new' && r.ra) boxes(c.oldW, p.a, r.ra.vp, 'old');
      if (R.mode !== 'old' && r.rb) boxes(c.newW, p.b, r.rb.vp, 'new');
      if (R.mode !== 'old' && r.rb && c.atNew && c.atNew.p === p.b) put(r.rb.vp, [c.atNew.x - 1, c.atNew.y0, c.atNew.x + 1, c.atNew.y1], 'caret old', ci);
      if (R.mode !== 'new' && r.ra && c.atOld && c.atOld.p === p.a) put(r.ra.vp, [c.atOld.x - 1, c.atOld.y0, c.atOld.x + 1, c.atOld.y1], 'caret new', ci);
    });
    for (const v of p.visual || []) { const m = el('div', { class: 'cmp-mark vis' }); Object.assign(m.style, { left: v[0] * cssW + 'px', top: v[1] * r.H * k + 'px', width: (v[2] - v[0]) * cssW + 'px', height: (v[3] - v[1]) * r.H * k + 'px' }); marks.append(m); }
    freeCanvas(r.ra?.c); freeCanvas(r.rb?.c);
    if (flash >= 0) { const m = marks.querySelector(`[data-ci="${flash}"]`); if (m) { m.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); m.classList.add('flash'); setTimeout(() => m.classList.remove('flash'), 1600); } }
    else view.scrollTop = 0;
  };
  fill();
  R.cur = R.pairs.findIndex(p => p.changed); if (R.cur < 0) { R.cur = 0; R.only = false; onlyBox.checked = false; }
  draw();
}
function pageName(p) {
  if (p.a === null) return `Newer page ${p.b + 1} (added)`;
  if (p.b === null) return `Older page ${p.a + 1} (removed)`;
  return p.a === p.b ? `Page ${p.b + 1}` : `Page ${p.b + 1} (older page ${p.a + 1})`;
}

// ---------- add the changes to this document as comments ----------
function quadsOf(words, page) { // one quad per run of words on the same line
  const out = []; let cur = null;
  for (const w of words) w.boxes.forEach((b, bi) => {
    const p = w.pages ? w.pages[bi > 0 ? 1 : 0] : w.p; if (p !== page) return;
    if (cur && Math.abs(cur[1] - b[1]) < 0.5 && Math.abs(cur[3] - b[3]) < 0.5 && b[0] - cur[2] < (b[3] - b[1]) * 1.5 && b[0] >= cur[0]) cur[2] = Math.max(cur[2], b[2]);
    else { cur = b.slice(); out.push(cur); }
  });
  return out.map(r => [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]);
}
export function addComments(R = st) {
  if (!R) return 0;
  const mineNew = R.mineIs === 'new', side = (c) => (mineNew ? c.newW : c.oldW), at = (c) => (mineNew ? c.atNew : c.atOld);
  const targets = S.pages; let n = 0;
  checkpoint();
  const touched = new Set();
  for (const c of R.changes) {
    const words = side(c), txt = mineNew
      ? (c.kind === 'changed' ? `Changed – was “${clip(c.old, 400)}”` : c.kind === 'added' ? 'Added (not in the older version)' : `Deleted here: “${clip(c.old, 400)}”`)
      : (c.kind === 'changed' ? `Changed – now “${clip(c.new, 400)}”` : c.kind === 'deleted' ? 'Deleted in the newer version' : `Added here in the newer version: “${clip(c.new, 400)}”`);
    if (words.length) {
      const pages = [...new Set(words.flatMap(w => w.pages || [w.p]))];
      for (const pg of pages) {
        const e = targets[pg]; if (!e) continue;
        const quads = quadsOf(words, pg); if (!quads.length) continue;
        e.objs.push({ id: uid(), type: 'markup', sub: 'highlight', quads, color: mineNew ? '#8fbaff' : '#ff9b9b', opacity: 0.45, selText: txt, compare: true });
        touched.add(e.key); n++;
      }
    } else {
      const a = at(c), e = a && targets[a.p]; if (!e) continue;
      e.objs.push({ id: uid(), type: 'note', rect: rectFromAnchor(a.x - 10, a.y1 + 20, 20, 20, 0), rot: 0, text: txt, color: mineNew ? '#ff6b6b' : '#5b8def', compare: true });
      touched.add(e.key); n++;
    }
  }
  for (const k of touched) emit('objs', k);
  toast(n ? `Added ${n} comment${n > 1 ? 's' : ''} to this PDF (highlights on changed words, notes where words were removed). Save to keep them; Undo takes them off.` : 'There were no text changes to add.');
  return n;
}

// ---------- the comparison report ----------
export async function reportBytes(R = st, onPage = () => { }) {
  const doc = await PL.PDFDocument.create();
  doc.registerFontkit(await fontkit());
  const ttf = async (n) => new Uint8Array(await (await fetch(`fonts/${n}.ttf`)).arrayBuffer());
  const F = await doc.embedFont(await ttf('LiberationSans-Regular'), { subset: true }), FB = await doc.embedFont(await ttf('LiberationSans-Bold'), { subset: true });
  const PW = 612, PH = 792, M = 42;
  const ink = PL.rgb(0.1, 0.11, 0.14), dim = PL.rgb(0.35, 0.37, 0.42), red = PL.rgb(...RED.map(v => v / 255)), blue = PL.rgb(...BLUE.map(v => v / 255));
  const safe = (s) => [...s].map(ch => (F.getCharacterSet().includes(ch.codePointAt(0)) ? ch : '?')).join('');
  const wrap = (s, f, size, w) => { const out = []; for (const para of safe(s).split('\n')) { let line = ''; for (const word of para.split(/\s+/)) { const t = line ? line + ' ' + word : word; if (f.widthOfTextAtSize(t, size) <= w || !line) line = t; else { out.push(line); line = word; } } out.push(line); } return out; };
  let page = null, y = 0;
  const newPage = () => { page = doc.addPage([PW, PH]); y = PH - M; };
  const text = (s, { f = F, size = 10, color = ink, x = M, w = PW - 2 * M, gap = 3 } = {}) => {
    for (const line of wrap(s, f, size, w)) { if (y - size < M) newPage(); page.drawText(line, { x, y: y - size, size, font: f, color }); y -= size + gap; }
  };
  const n = counts(R);
  newPage();
  text('Comparison report', { f: FB, size: 20, gap: 8 });
  text(`Older version: ${R.names[0]} (${R.pa.numPages} page${R.pa.numPages > 1 ? 's' : ''})`, { size: 11 });
  text(`Newer version: ${R.names[1]} (${R.pb.numPages} page${R.pb.numPages > 1 ? 's' : ''})`, { size: 11 });
  text(`Compared ${R.at.toLocaleString()} with PDF Studio, on the device.`, { size: 9, color: dim, gap: 10 });
  text(summaryText(R), { f: FB, size: 12, gap: 6 }); text(comparedText(R), { size: 9, color: dim, gap: 4 });
  // legend
  y -= 4; for (const [c, l] of [[red, 'only in the older version'], [blue, 'only in the newer version'], [PL.rgb(0.55, 0.55, 0.55), 'in both']]) { page.drawRectangle({ x: M, y: y - 10, width: 14, height: 10, color: c }); page.drawText(l, { x: M + 20, y: y - 9.5, size: 10, font: F, color: ink }); y -= 16; }
  y -= 8;
  text('Pages', { f: FB, size: 13, gap: 6 });
  R.pairs.forEach((p) => { const t = p.a === null ? 'added' : p.b === null ? 'removed' : p.changed ? [p.text && `${p.text} text change${p.text > 1 ? 's' : ''}`, p.visual.length && `${p.visual.length} changed area${p.visual.length > 1 ? 's' : ''}`].filter(Boolean).join(', ') : 'no differences'; text(`${pageName(p)}: ${t}`, { size: 10, color: p.changed ? ink : dim }); });
  // one page per changed pair: the overlay, then its text changes
  const changed = R.pairs.map((p, k) => [p, k]).filter(([p]) => p.changed);
  for (let i = 0; i < changed.length; i++) {
    const [p, k] = changed[i]; onPage(i, changed.length);
    newPage();
    text(pageName(p), { f: FB, size: 14, gap: 6 });
    const r = await overlayPair(p.a === null ? null : R.pa, p.b === null ? null : R.pb, p.a, p.b, 1300);
    const cv = document.createElement('canvas'); cv.width = r.W; cv.height = r.H;
    paintOverlay(cv.getContext('2d'), r.ra, r.rb, r.W, r.H, visualDiff(r.ra, r.rb, r.W, r.H));
    const jpg = await new Promise(res => cv.toBlob(b => res(b), 'image/jpeg', 0.82)).then(b => b.arrayBuffer());
    freeCanvas(cv); freeCanvas(r.ra?.c); freeCanvas(r.rb?.c);
    const img = await doc.embedJpg(jpg);
    const cs = R.changes.filter(c => c.pair === k);
    const maxH = cs.length ? (PH - 2 * M) * 0.62 : PH - 2 * M - 30, s = Math.min((PW - 2 * M) / img.width, maxH / img.height);
    page.drawImage(img, { x: M, y: y - img.height * s, width: img.width * s, height: img.height * s });
    page.drawRectangle({ x: M, y: y - img.height * s, width: img.width * s, height: img.height * s, borderColor: PL.rgb(0.75, 0.75, 0.78), borderWidth: 0.5 });
    y -= img.height * s + 12;
    for (const c of cs) text('• ' + describe(c), { size: 10, color: c.kind === 'added' ? blue : c.kind === 'deleted' ? red : ink });
  }
  doc.setTitle(`Comparison: ${R.names[0]} → ${R.names[1]}`); doc.setProducer('PDF Studio'); doc.setCreator('PDF Studio');
  return doc.save();
}
async function saveReport() {
  const R = st; if (!R) return;
  const btn = $('#cmp [data-act="cmp-report"]'); if (btn) btn.disabled = true;
  const say = $('#cmp [data-cmp="summary"]'), was = say?.textContent;
  try {
    const bytes = await reportBytes(R, (i, n) => { if (say) say.textContent = `Making the report… page ${i + 1} of ${n}`; });
    if (say) say.textContent = was;
    (await import('./panels.js?v=3.12.0')).offerFile(bytes, `${baseName(R.names[1])} - comparison.pdf`, 'application/pdf', '', 'Save the comparison report');
  } catch (e) { if (say) say.textContent = was; toast('The report could not be made: ' + (e.message || e), true); }
  finally { if (btn) btn.disabled = false; }
}
export const current = () => st;

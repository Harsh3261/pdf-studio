// Scan look (3.0.0): text edited on a scan is set like the scan's own print. From the scanned line itself: the font it
// is nearest to (each word compared with the bundled fonts), the size, the stroke weight, how soft the edges are, how
// dark and how grainy the ink is. Words that were not changed are not retyped at all: they stay the scan's own pixels
// (moved along when a word before them got longer). The new words are drawn in that ink. The result is a picture over the
// cover, with the text itself written invisibly under it when saved – searchable, as on the rest of the scan.
import { textLines, ocrLines, effView, S, cssFont, layoutLines, lineH, measure, ASC, FAMILIES, charOffsets, pageMeta } from './state.js?v=3.11.0';
import { frame, CANVAS_MAX, pagePic, solid, inked, easeMemory, freeCanvas, hexToRgb } from './lib.js?v=3.11.0';

const CANDIDATES = ['sans', 'serif', 'mono', 'roboto', 'roboto-condensed', 'carlito', 'caladea', 'gelasio', 'open-sans', 'lato', 'source-sans-3', 'noto-sans', 'libre-franklin', 'pt-sans', 'eb-garamond', 'pagella', 'schola', 'bonum', 'adventor', 'montserrat', 'merriweather', 'dejavu-sans', 'inconsolata'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// ---- the page's picture under a box (page units), about 300 dpi, unturned ----
async function crop(e, r, less = 1) {
  let p = await crop0(e, r, less); if (e.src && e.hiddenText) for (let i = 0; i < 3 && p && solid(p.c) && !inked(p.c); i++) { freeCanvas(p.c); await new Promise(q => setTimeout(q, 100 + 200 * i)); p = await crop0(e, r, less); } // (words, and no ink under them: drawn without its picture, see inked)
  if (!p || solid(p.c)) return p; freeCanvas(p.c); await easeMemory(); // (an empty canvas: tried again with more room, and smaller)
  if (less > 0.4) return crop(e, r, less * 0.7); throw new Error('not enough memory to read the page’s picture');
}
async function crop0(e, r, less) {
  const base = !e.src && (e.objs || []).find(o => o.base && o.type === 'image' && !(o.rot || 0)), w = r[2] - r[0], h = r[3] - r[1];
  if (w < 1 || h < 1) return null;
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  if (base) {
    const a = S.assets.get(base.asset); if (!a?.url) return null;
    const img = new Image(); img.src = a.url; await img.decode();
    const R = base.rect, k = clamp(img.naturalWidth / (R[2] - R[0]), 1.5, 400 / 72) * less;
    c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    g.drawImage(img, (R[0] - r[0]) * k, (r[3] - R[3]) * k, (R[2] - R[0]) * k, (R[3] - R[1]) * k); img.src = '';
    return { c, g, k, r };
  }
  if (!e.src) return null;
  const m = await pageMeta(e), k = Math.min(300 / 72, Math.sqrt(Math.min(CANVAS_MAX, 8e6) / (w * h))) * less, vp = m.page.getViewport({ scale: k, rotation: 0 }), [x1, y1] = vp.convertToViewportPoint(r[0], r[3]), low = (v) => Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : Math.floor(v), x = low(x1), y = low(y1); r = [r[0] + (x - x1) / k, r[1], r[2], r[3] + (y1 - y) / k]; // (cut on whole dots: a picture laid between two was drawn up to one aside, 3.4.0 – r: the place it really has)
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await m.page.render({ canvasContext: g, viewport: vp, transform: [1, 0, 0, 1, -x, -y], annotationMode: 0 }).promise;
  return { c, g, k, r };
}
// how much ink each pixel holds (0 paper … 1 full ink): the paper's brightness followed along the line
function inkMap(p) {
  const W = p.c.width, H = p.c.height, d = p.g.getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
  for (let i = 0; i < L.length; i++) L[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  const pct = (a, q) => { const s = Float32Array.from(a).sort(); return s[clamp(Math.floor(s.length * q), 0, s.length - 1)]; };
  const some = L.filter((_, i) => i % 3 === 0), mid = pct(some, 0.5), lo = pct(some, 0.01), hi = pct(some, 0.99), dark = mid - lo >= hi - mid; // (dark letters on light paper, or light on dark)
  const B = Math.max(24, Math.round(H * 0.8)), n = Math.max(1, Math.ceil(W / B)), pap = [];
  for (let b = 0; b < n; b++) { const v = []; for (let y = 0; y < H; y += 2) for (let x = b * B; x < Math.min(W, b * B + B); x += 2) v.push(L[y * W + x]); pap.push(v.length ? pct(v, dark ? 0.7 : 0.3) : mid); }
  const ink = dark ? lo : hi, D = new Float32Array(W * H);
  for (let x = 0; x < W; x++) { const f = clamp(x / B - 0.5, 0, n - 1), a = Math.floor(f), P = pap[a] + (pap[Math.min(n - 1, a + 1)] - pap[a]) * (f - a), den = P - ink; if (Math.abs(den) < 24) continue; for (let y = 0; y < H; y++) { const i = y * W + x; D[i] = clamp((P - L[i]) / den, -0.2, 1.2); } }
  let mids = 0, inks = 0; for (const v of D) { if (v > 0.12) inks++; if (v > 0.15 && v < 0.85) mids++; }
  return { D, W, H, d, paper: [0, 1, 2].map(h => { const v = []; for (let i = 0; i < D.length; i += 5) if (D[i] < 0.06) v.push(d[4 * i + h]); return v.length ? med(v) : 255; }), bilevel: inks > 50 && mids / inks < 0.06, contrast: Math.abs(mid - ink) };
}
function blur(A, W, H, s) {
  if (s < 0.2) return A;
  const R = Math.max(1, Math.ceil(s * 2.5)), K = []; let sum = 0; for (let i = -R; i <= R; i++) { const v = Math.exp(-i * i / (2 * s * s)); K.push(v); sum += v; } for (let i = 0; i < K.length; i++) K[i] /= sum;
  const T = new Float32Array(W * H), O = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let j = -R; j <= R; j++) { const q = x + j; if (q >= 0 && q < W) v += A[y * W + q] * K[j + R]; } T[y * W + x] = v; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let j = -R; j <= R; j++) { const q = y + j; if (q >= 0 && q < H) v += T[q * W + x] * K[j + R]; } O[y * W + x] = v; }
  return O;
}
// text drawn as an ink map. put: [{ t, x, y (baseline, px), sx }]; d: stroke weight added (+) or taken off (−), in em
function drawInk(W, H, put, face, px, d = 0, tilt = 0) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
  g.font = `${face.style} ${face.weight} ${px}px "${face.family}"`; g.lineJoin = 'round'; g.lineWidth = Math.abs(d) * px; try { g.fontKerning = 'normal'; } catch { }
  for (const p of put) {
    g.setTransform(1, 0, 0, 1, p.x, p.y); if (tilt) g.rotate(-tilt * Math.PI / 180); g.scale(p.sx || 1, 1);
    g.globalCompositeOperation = 'source-over'; g.fillText(p.t, 0, 0);
    if (d > 0.002) g.strokeText(p.t, 0, 0); else if (d < -0.002) { g.globalCompositeOperation = 'destination-out'; g.strokeText(p.t, 0, 0); }
  }
  const q = g.getImageData(0, 0, W, H).data, A = new Float32Array(W * H); for (let i = 0; i < A.length; i++) A[i] = q[4 * i + 3] / 255;
  freeCanvas(c); return A;
}
const mctx = document.createElement('canvas').getContext('2d');
// (3.4.1: Safari gives a word's advance as its inked box – the space beside its letters counted in – so every comparison was a little off and upright
// words were taken for slanted ones: there the ink itself is measured, once for each word)
let honest = null; const inkBoxes = new Map();
function inkBox(t, font, w) {
  const k = font + '|' + t; if (inkBoxes.has(k)) return inkBoxes.get(k);
  const c = document.createElement('canvas'), W = Math.ceil(w) + 120, H = 220; c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.font = font; g.fillText(t, 60, 140);
  const d = g.getImageData(0, 0, W, H).data; freeCanvas(c); let l = W, r = -1; const col = new Float32Array(W); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = d[4 * (y * W + x) + 3]; if (a > col[x]) col[x] = a; } for (let x = 0; x < W; x++) if (col[x] > 24) { if (x < l) l = x; r = x; }
  const out = r < 0 ? null : { l: l + 1 - col[l] / 255 - 60, r: r + col[r] / 255 - 60 }; if (inkBoxes.size > 3000) inkBoxes.clear(); inkBoxes.set(k, out); return out;
}
const boxAt = (t, face) => {
  mctx.font = `${face.style} ${face.weight} 100px "${face.family}"`; const m = mctx.measureText(t);
  if (honest === null) { const was = mctx.font; mctx.font = '100px "Arimo", Arial, sans-serif'; honest = mctx.measureText('H').actualBoundingBoxLeft < -3; mctx.font = was; }
  if (!honest) { const q = inkBox(t, mctx.font, m.width); if (q) return { ...q, up: m.actualBoundingBoxAscent, dn: m.actualBoundingBoxDescent, w: m.width }; }
  return { l: -m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, up: m.actualBoundingBoxAscent, dn: m.actualBoundingBoxDescent, w: m.width };
};
const load = (f) => document.fonts.load(`${f.style} ${f.weight} 24px "${f.family}"`, 'Ag1').catch(() => { });
const faceOf = (family, bold, italic) => cssFont({ family, bold, italic });

// ---- the words of the scanned lines, with their places ----
function wordsOf(e, L) {
  const toks = L.str.trim().split(/\s+/).filter(Boolean); if (!toks.length) return null;
  if (L.ocr) {
    const all = (e.ocr?.words || []).filter(w => 'O' + w.l === L.id).sort((a, b) => a.a[0] - b.a[0]);
    for (let s = 0; s + toks.length <= all.length; s++) if (toks.every((t, i) => all[s + i].t === t)) return all.slice(s, s + toks.length).map(w => ({ t: w.t, x0: w.a[0], x1: w.b[0], y: w.a[1], h: w.h, c: w.c ?? 80 }));
    return null;
  }
  const off = charOffsets(L), out = []; let i = 0;
  for (const m of L.str.matchAll(/\S+/g)) { i = m.index; out.push({ t: m[0], x0: off[i], x1: off[i + m[0].length] ?? L.x + L.w, y: L.y, h: L.size * 0.75, c: 80 }); }
  return out;
}
// the real gaps between words in the picture: each boundary put in the widest blank run near it; each word's inked box
function settle(m, k, r, ws, size) {
  const top = (w) => clamp(Math.floor((r[3] - w.y - size * 0.95) * k), 0, m.H - 1), bot = (w) => clamp(Math.ceil((r[3] - w.y + size * 0.28) * k), 1, m.H);
  const col = (x, w) => { let s = 0; for (let y = top(w); y < bot(w); y++) if (m.D[y * m.W + x] > 0.3) s++; return s; };
  const px = (x) => clamp(Math.round((x - r[0]) * k), 0, m.W - 1), cuts = [];
  // (3.4.0) the invisible layer spreads the letters of a piece evenly: its word ends can be half a word off. All the blank runs of the line are
  // found, and the gaps are the ones in order that lie nearest to where they should and are wide
  const runs = []; if (ws.length > 1) { const w0 = ws[0]; let run = null; for (let x = px(ws[0].x0); x <= px(ws[ws.length - 1].x1); x++) { if (!col(x, w0)) run ??= x; else { if (run != null && x - run >= size * 0.1 * k) runs.push([run, x - 1]); run = null; } } }
  const N1 = ws.length - 1, M1 = runs.length; let done = false;
  if (N1 > 0 && M1 >= N1) {
    const want = ws.slice(0, -1).map((a, i) => (px(a.x1) + px(ws[i + 1].x0)) / 2), em = size * k, cost = (i, j) => { const c = (runs[j][0] + runs[j][1]) / 2, off = Math.abs(c - want[i]) / em; return off > 2.2 ? Infinity : off * 0.5 - 1.6 * Math.min(0.45, (runs[j][1] - runs[j][0] + 1) / em); };
    const T = Array.from({ length: N1 }, () => new Float64Array(M1).fill(Infinity)), B = Array.from({ length: N1 }, () => new Int32Array(M1).fill(-1));
    for (let i = 0; i < N1; i++) { let best = i ? Infinity : 0, at = -1; for (let j = i; j < M1; j++) { if (i && T[i - 1][j - 1] < best) { best = T[i - 1][j - 1]; at = j - 1; } const c = cost(i, j); if (best < Infinity && c < Infinity) { T[i][j] = best + c; B[i][j] = at; } } }
    let e1 = -1, v = Infinity; for (let j = 0; j < M1; j++) if (T[N1 - 1][j] < v) { v = T[N1 - 1][j]; e1 = j; }
    if (e1 >= 0) { const pick = []; for (let i = N1 - 1, j = e1; i >= 0; i--) { pick[i] = j; j = B[i][j]; } for (const j of pick) cuts.push([r[0] + runs[j][0] / k, r[0] + (runs[j][1] + 1) / k]); done = true; }
  }
  if (!done)
  for (let i = 0; i + 1 < ws.length; i++) {
    const a = ws[i], b = ws[i + 1], slack = size * 0.25, x0 = px(Math.min(a.x1, b.x0) - slack), x1 = px(Math.max(a.x1, b.x0) + slack); let best = null, run = null;
    for (let x = x0; x <= x1; x++) { if (!col(x, a)) { run ??= x; if (!best || x - run > best[1] - best[0]) best = [run, x]; } else run = null; }
    cuts.push(best ? [r[0] + best[0] / k, r[0] + (best[1] + 1) / k] : [a.x1, b.x0]);
  }
  ws.forEach((w, i) => {
    w.x0 = i ? cuts[i - 1][1] : w.x0; w.x1 = i < ws.length - 1 ? cuts[i][0] : w.x1;
    let a = px(w.x0 - (i ? 0 : size * 0.15)), b = px(w.x1 + (i < ws.length - 1 ? 0 : size * 0.15)); let y0 = top(w), y1 = bot(w) - 1; const row = (y) => { for (let x = a; x <= b; x++) if (m.D[y * m.W + x] > 0.46) return true; return false; }, colIn = (x) => { for (let y = top(w); y < bot(w); y++) if (m.D[y * m.W + x] > 0.46) return true; return false; };
    // (3.4.0) lines set close: the tails of the line above or the tops of the line below reach into the window – what comes in over its edge and ends before the word is not the word's
    { const top0 = y0, bot0 = y1, hh = y1 - y0; if (row(y0)) { let t = y0; while (t < top0 + hh * 0.4 && row(t)) t++; if (t < top0 + hh * 0.4) y0 = t; } if (row(y1)) { let t = y1; while (t > bot0 - hh * 0.3 && row(t)) t--; if (t > bot0 - hh * 0.3) y1 = t; } w.win = [y0, y1]; }
    while (a < b && !colIn(a)) a++; while (b > a && !colIn(b)) b--;
    while (y0 < y1 && !row(y0)) y0++; while (y1 > y0 && !row(y1)) y1--;
    w.box = [a, y0, b + 1, y1 + 1]; w.x0 = r[0] + a / k; w.x1 = r[0] + (b + 1) / k;
  });
  return ws;
}
// how like a font's word the scanned word is (−1 … 1), the font's word stretched into the same inked box
function likeness(m, w, face) {
  const [a, y0, b, y1] = w.box, W = b - a + 6, H = y1 - y0 + 6, B = boxAt(w.t, face), sw = (b - a) / Math.max(1, B.r - B.l), sh = (y1 - y0) / Math.max(1, B.up + B.dn);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
  g.setTransform(sw, 0, 0, sh, 3 - B.l * sw, 3 + B.up * sh); g.font = `${face.style} ${face.weight} 100px "${face.family}"`; g.fillText(w.t, 0, 0);
  const q = g.getImageData(0, 0, W, H).data; freeCanvas(c); let A = new Float32Array(W * H); for (let i = 0; i < A.length; i++) A[i] = q[4 * i + 3] / 255; A = blur(A, W, H, Math.max(0.6, H / 45));
  let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = a - 3 + x, Y = y0 - 3 + y, u = X >= 0 && Y >= 0 && X < m.W && Y < m.H ? clamp(m.D[Y * m.W + X], 0, 1) : 0, v = A[y * W + x]; sa += u; sb += v; aa += u * u; bb += v * v; ab += u * v; n++; }
  const cov = ab - sa * sb / n, den = Math.sqrt(Math.max(1e-9, (aa - sa * sa / n) * (bb - sb * sb / n)));
  return { r: cov / den, sw, sh };
}
function scoreFace(m, ws, face) {
  const R = ws.map(w => ({ ...likeness(m, w, face), n: w.t.length })), N = R.reduce((s, x) => s + x.n, 0), asp = med(R.map(x => Math.log(x.sw / x.sh)));
  return { s: R.reduce((s, x) => s + x.r * x.n, 0) / N - 0.5 * Math.abs(asp), sh: med(R.map(x => x.sh)), sw: med(R.map(x => x.sw)) };
}
const prior = new Map(); // (the font found on this page before: a tie goes to it, so the lines of a page agree)

// how far a line can reach on either side before the next ink in its row: a word, a rule, the edge of a band (3.4.0) → [left, right]
async function roomBeside(e, L) {
  const meta = await pageMeta(e), v = effView(e, meta), s = L.size, p = await crop(e, [v[0] + 6, L.y - s * 0.22, v[2] - 6, L.y + s * 0.78]); if (!p) return null;
  try {
    const { width: W, height: H } = p.c, d = p.c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, g = (x, y) => { const i = 4 * (y * W + x); return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; };
    const at = (x) => Math.round((x - v[0] - 6) * p.k), x0 = clamp(at(L.x), 0, W - 1), x1 = clamp(at(L.x + L.w), 1, W), paper = (() => { const a = []; for (let x = x0; x < x1; x += 2) for (let y = 0; y < H; y += 2) a.push(g(x, y)); a.sort((p, q) => p - q); const lo = a[Math.floor(a.length * 0.08)], hi = a[Math.floor(a.length * 0.92)], mid = a[a.length >> 1]; return hi - mid < mid - lo ? hi : lo; })();
    const ink = (x) => { let n = 0; for (let y = 0; y < H; y++) if (Math.abs(g(x, y) - paper) > 70) n++; return n > Math.max(2, H * 0.1); }, go = (x, dir) => { x += dir * Math.round(s * 0.3 * p.k); while (x > 0 && x < W && !ink(x)) x += dir; return x; };
    const l = go(x0, -1), r = go(x1, 1), back = (x) => v[0] + 6 + x / p.k; return [Math.min(L.x, back(l) + s * 0.45), Math.max(L.x + L.w, back(r) - s * 0.45)];
  } finally { freeCanvas(p.c); }
}
// ---- what the scanned lines look like ----
// lines: textLines()-shaped lines (one, or a paragraph's) → { family, bold, italic, size, scan } or null
// (a label of a word or two says little of its font: the longest lines near it are looked at first, 3.4.0)
async function pageFont(e, L) { try { const all = (e.src ? await textLines(e) : ocrLines(e)).filter(l => !(l.angle || 0) && l.str.length > 24 && l.id !== L.id && Math.abs(l.size - L.size) < L.size * 0.4).sort((a, b) => Math.abs(a.y - L.y) - Math.abs(b.y - L.y)).slice(0, 2); for (const l of all) { await analyse(e, [l], true); if (prior.has(e.key)) return; } } catch { } }
export async function analyse(e, lines, lone = false) {
  const r0 = lines.map(l => l.rect), sz = lines[0].size; let r = [Math.min(...r0.map(x => x[0])) - sz * 0.6, Math.min(...r0.map(x => x[1])) - sz * 0.3, Math.max(...r0.map(x => x[2])) + sz * 0.6, Math.max(...r0.map(x => x[3])) + sz * 0.3];
  if (lines.some(l => (l.angle || 0) % 360)) return null;
  const p = await crop(e, r); if (!p) return null; r = p.r;
  const room = lines.length === 1 ? await roomBeside(e, lines[0]).catch(() => null) : null;
  try {
    const m = inkMap(p); if (m.contrast < 30) return null;
    const LL = []; for (const l of lines) { const ws = wordsOf(e, l); if (!ws) return null; settle(m, p.k, r, ws, l.size); LL.push({ str: ws.map(w => w.t).join(' '), x: ws[0].x0, y: l.y, tilt: l.tilt || 0, ws }); }
    // the clearest words, longest first
    const pool = LL.flatMap(l => l.ws).filter(w => /[A-Za-z0-9]{2}/.test(w.t) && w.c >= 50 && w.box[2] - w.box[0] > 6 && w.box[3] - w.box[1] > 5).sort((a, b) => b.t.length * b.c - a.t.length * a.c).slice(0, 6);
    const test = pool.length ? pool : LL.flatMap(l => l.ws).filter(w => /[A-Za-z0-9]/.test(w.t) && w.box[2] - w.box[0] > 2).slice(0, 3); if (!test.length) return null;
    const fams = CANDIDATES.filter(f => FAMILIES[f]); await Promise.all(fams.flatMap(f => [load(faceOf(f, false, false)), load(faceOf(f, true, false))]));
    const few = test.reduce((s, w) => s + w.t.length, 0) < 14; if (few && !prior.has(e.key) && !lone) await pageFont(e, lines[0]);
    const had = prior.get(e.key); let best = null;
    const tryIt = (f, bo, it) => { if ((bo && !FAMILIES[f].has[1]) || (it && !FAMILIES[f].has[2])) return; const z = scoreFace(m, test, faceOf(f, bo, it)); z.s += (f === 'sans' || f === 'serif' || f === 'mono' ? 0.006 : 0) + (had === f ? (few ? 0.14 : 0.03) : 0) - (it ? 0.015 : 0); if (!best || z.s > best.s) best = { ...z, f, bo, it }; };
    for (const f of fams) { tryIt(f, false, false); tryIt(f, true, false); }
    const top = best.f; await Promise.all([load(faceOf(top, false, true)), load(faceOf(top, true, true))]); tryIt(top, false, true); tryIt(top, true, true);
    const sure = best.s > 0.55; if (!sure) best = { ...scoreFace(m, test, faceOf('sans', false, false)), f: had || 'sans', bo: false, it: false }; else if (!few) prior.set(e.key, best.f);
    // the size from the letters' height; their width kept as a slight stretch
    const size = (() => { const z = best.sh * 100 / p.k, told = !lines[0].ocr && med(lines.map(l => l.size)); return told ? clamp(z, told * 0.8, told * 1.04) : z; })(), // (the invisible layer names a size: not far from it, 3.4.0)
      sx = clamp(best.sw / best.sh, 0.85, 1.15), px = size * p.k;
    // stroke weight: as much ink as the scan has (not touched by how blurred it is); then how soft its edges are
    const parts = test.slice(0, 4).map(w => { const [a, y0, b, y1] = w.box, f = 5, W = b - a + 2 * f, H = y1 - y0 + 2 * f, T = new Float32Array(W * H); let mass = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = a - f + x, Y = y0 - f + y, v = X >= 0 && Y >= 0 && X < m.W && Y < m.H ? clamp(m.D[Y * m.W + X], 0, 1.1) : 0; T[y * W + x] = v; if (v > 0.08) mass += v; } return { w, W, H, T, mass, f }; });
    const draw = (face, d) => parts.map(q => { const B = boxAt(q.w.t, face), [a, y0, b, y1] = q.w.box; const s = (b - a) / Math.max(1, (B.r - B.l) * px / 100); return drawInk(q.W, q.H, [{ t: q.w.t, x: q.f - B.l * px / 100 * s, y: q.f + (y1 - y0) * B.up / Math.max(1, B.up + B.dn), sx: s }], face, px, d); });
    const core = []; for (const q of parts) for (const v of q.T) if (v > 0.6) core.push(v); const tone = core.length > 20 ? clamp(med(core), 0.6, 1) : 0.95;
    const massT = parts.reduce((s, q) => s + q.mass, 0) / tone, massAt = (face, d) => draw(face, d).reduce((s, A) => s + A.reduce((x, y) => x + y, 0), 0);
    const weigh = (face) => { let lo = -0.05, hi = 0.12; for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (massAt(face, mid) < massT) lo = mid; else hi = mid; } return (lo + hi) / 2; };
    // a word bolder or more slanted than its line (3.4.0): the words that replace it are set like it
    { const all = LL.flatMap(l => l.ws).filter(w => /[A-Za-z0-9]{2}/.test(w.t) && w.box[2] - w.box[0] > 8 && w.box[3] - w.box[1] > 5); if (sure && all.length <= 60) {
      const st = [[false, false], [true, false], [false, true], [true, true]].filter(([b, i]) => (!b || FAMILIES[best.f].has[1]) && (!i || FAMILIES[best.f].has[2])); await Promise.all(st.map(([b, i]) => load(faceOf(best.f, b, i))));
      // (bold is told by how much ink its letters hold against the line's other words, slanted by its shape)
      const dens = (w) => { const [a, y0, b, y1] = w.box; let n = 0, v = 0; for (let y = y0; y < y1; y++) { let run = 0; for (let x = a; x <= b; x++) { if (x < b && m.D[y * m.W + x] > 0.5) run++; else if (run) { n++; v += run; run = 0; } } } return n ? v / n : 0; }, D0 = med(all.map(dens));
      for (const w of all) { const dn = dens(w) / (D0 || 1), bo = FAMILIES[best.f].has[1] && (best.bo ? !(dn < 0.78) : dn > 1.3), it = st.filter(([b]) => b === bo).map(([b, i]) => ({ i, s: likeness(m, w, faceOf(best.f, b, i)).r - (i !== best.it ? 0.02 : 0) })).sort((p, q) => q.s - p.s)[0]; if (it && (bo !== best.bo || it.i !== best.it) && it.s > 0.45) w.st = [bo ? 1 : 0, it.i ? 1 : 0]; }
    } }
    let face = faceOf(best.f, best.bo, best.it), d = weigh(face);
    if (!best.bo && d > 0.055 && FAMILIES[best.f].has[1]) { best.bo = true; face = faceOf(best.f, true, best.it); d = weigh(face); } else if (best.bo && d < -0.035) { best.bo = false; face = faceOf(best.f, false, best.it); d = weigh(face); }
    d = clamp(d, -0.04, 0.09);
    // how soft the edges are: the steepness of the scan's own edges, met by the drawn letters' (1.7.1 – laid over each other
    // and compared pixel by pixel, a font that is only near made every letter look softer than the scan is)
    const raw = draw(face, d), steep = (A, W, H, kk) => { const v = []; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, q = Math.hypot(A[i + 1] - A[i - 1], A[i + W] - A[i - W]) * kk; if (q > 0.2) v.push(q); } if (v.length < 20) return 0; v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.85)]; };
    const want = med(parts.map(q => steep(blur(q.T, q.W, q.H, 0.5), q.W, q.H, 1 / tone))); let sig = 0.4, err = Infinity;
    if (want) for (const s of [0, 0.3, 0.45, 0.6, 0.75, 0.9, 1.1, 1.35, 1.65, 2, 2.5]) { if (s > Math.max(0.6, px * 0.07)) break; const E = Math.abs(med(raw.map((A, j) => steep(blur(A, parts[j].W, parts[j].H, Math.hypot(s, 0.5)), parts[j].W, parts[j].H, 1))) - want); if (E < err) { err = E; sig = s; } }
    sig = Math.max(0.25, sig * 1.15);
    // grain: how uneven the ink is inside the letters, and how far one speck reaches
    let n = 0, s1 = 0, s2 = 0, lag = 0, nl = 0; const col = [[], [], []];
    raw.forEach((A, j) => { const q = parts[j], Z = blur(A, q.W, q.H, sig), [a, y0] = q.w.box; for (let y = 0; y < q.H; y++) for (let x = 0; x < q.W - 1; x++) { const i = y * q.W + x; if (Z[i] < 0.93) continue; const v = q.T[i] - tone; n++; s1 += v; s2 += v * v; if (Z[i + 1] >= 0.93) { lag += v * (q.T[i + 1] - tone); nl++; } if (q.T[i] > 0.7) { const X = a - q.f + x, Y = y0 - q.f + y, o = 4 * (Y * m.W + X); if (X >= 0 && Y >= 0 && X < m.W && Y < m.H) for (let h = 0; h < 3; h++) col[h].push(m.d[o + h]); } } });
    // (the strokes are only a few pixels wide, so the paper's own grain beside the letters says how fine it is and bounds it)
    let pn = 0, p2 = 0, pl = 0; raw.forEach((A, j) => { const q = parts[j], Z = blur(A, q.W, q.H, sig + 1); for (let y = 0; y < q.H; y++) for (let x = 0; x < q.W - 1; x++) { const i = y * q.W + x, [a, y0] = q.w.box, X = a - q.f + x, Y = y0 - q.f + y; if (Z[i] > 0.004 || Z[i + 1] > 0.004 || X < 0 || Y < 0 || X + 1 >= m.W || Y >= m.H) continue; const u = m.D[Y * m.W + X], v = m.D[Y * m.W + X + 1]; if (u > 0.3 || v > 0.3) continue; pn++; p2 += u * u; pl += u * v; } });
    const psd = pn > 60 ? Math.sqrt(p2 / pn) : 0.02, isd = n > 30 ? Math.sqrt(Math.max(0, s2 / n - (s1 / n) ** 2)) : psd, sd = clamp(Math.min(isd, psd * 2 + 0.015), 0, 0.16), rho = pn > 60 && p2 > 0 ? clamp(pl / p2, 0, 1) : 0.3;
    const color = col[0].length > 12 ? '#' + col.map(c => Math.round(med(c)).toString(16).padStart(2, '0')).join('') : null;
    const full = color ? '#' + [0, 1, 2].map(h => clamp(Math.round(m.paper[h] - (m.paper[h] - med(col[h])) / tone), 0, 255).toString(16).padStart(2, '0')).join('') : null; // (the colour of a pixel all ink: new words)
    const mix = color ? '#' + [0, 1, 2].map(h => { let a = 0, b = 0; for (let i = 0; i < m.D.length; i++) { const v = m.D[i]; if (v < 0.3) continue; a += (m.paper[h] - m.d[4 * i + h]) * v; b += v * v; } return clamp(Math.round(m.paper[h] - (b ? a / b : 0)), 0, 255).toString(16).padStart(2, '0'); }).join('') : null; // (the same, fitted over the line's own pixels: its words moved along)
    const f3 = (v) => +v.toFixed(3);
    return { room, family: best.f, bold: best.bo, italic: best.it, size: +size.toFixed(2), color, sure,
      scan: { on: true, full, mix, d: f3(d), sig: f3(sig / p.k), tone: f3(tone), sd: f3(sd), rho: f3(rho), bilevel: m.bilevel, sx: f3(sx), k: f3(p.k), box: r.map(f3), like: f3(best.s), lines: LL.map(l => ({ str: l.str, x: f3(l.x), y: f3(l.y), tilt: l.tilt, ws: l.ws.map(w => ({ t: w.t, x0: f3(w.x0), x1: f3(w.x1), y: f3(w.y), ...(w.st ? { st: w.st } : {}) })) })) } };
  } finally { freeCanvas(p.c); }
}

// ---- the picture of an edited text ----
const cache = new Map(), busy = new Map(), LIMIT = 60; let notify = null;
export const onReady = (fn) => { notify = fn; };
export const active = (o) => o.type === 'textedit' && !!o.scan?.on && !o.spans?.length && !(o.rot || 0) && (!!(o.text || '').trim() || !!o.comb);
const keyOf = (o) => { const f = frame(o.rect, 0), h = o.scan.home || [f.ax, f.ay]; return JSON.stringify([o.text, o.family, !!o.bold, !!o.italic, o.size, o.color, o.align || '', o.wrapW || 0, o.indent || 0, o.lead || 0, !!o.underline, o.fit ?? null, o.q || 0, o.room || 0, o.place || '', o.inkW || 0, o.crispW || 0, o.scan.d, o.scan.sig, o.scan.box, +(f.ax - h[0]).toFixed(2), +(f.ay - h[1]).toFixed(2), document.fonts?.size ?? 0]); };
// the picture when it is ready; else asked for, and the page drawn again once it is
export function picture(o, e) {
  if (!active(o)) return null;
  const c = cache.get(o.id), k = keyOf(o); if (c?.k === k) return c.v;
  build(o, e).then((v) => { if (v) notify?.(e.key); }).catch((err) => console.warn('scan look', err));
  return null;
}
export async function build(o, e) {
  if (!active(o) || !e) return null;
  const k = keyOf(o), id = o.id; if (cache.get(id)?.k === k) return cache.get(id).v;
  const was = busy.get(id); if (was?.k === k) return was.p;
  const p = render(o, e).then((v) => { if (busy.get(id)?.p === p) { busy.delete(id); cache.delete(id); cache.set(id, { k, v }); while (cache.size > LIMIT) cache.delete(cache.keys().next().value); } return v; }, (err) => { if (busy.get(id)?.p === p) busy.delete(id); throw err; });
  busy.set(id, { k, p }); return p;
}
// ink in a moved word's strip that belongs to the lines above and below: it reaches in over the strip's edge and is not tied to the word (3.4.0)
function ownInk(m, P, box, q, s) {
  const x0 = clamp(Math.floor((q.x0 - 1.5 - box[0]) * P), 0, m.W - 1), x1 = clamp(Math.ceil((q.x1 + 1.5 - box[0]) * P), 1, m.W), y0 = clamp(Math.floor((box[3] - q.y - s * 1.02) * P), 0, m.H - 1), y1 = clamp(Math.ceil((box[3] - q.y + s * 0.34) * P), 1, m.H), out = new Set(), seen = new Set(), on = (j) => m.D[j] > 0.12;
  for (const [yy, way] of [[y0, 1], [y1 - 1, -1]]) for (let x = x0; x < x1; x++) {
    const j0 = yy * m.W + x; if (seen.has(j0) || !on(j0)) continue; const st = [j0], comp = []; seen.add(j0); let far = 0;
    while (st.length) { const j = st.pop(), X = j % m.W, Y = (j - X) / m.W; comp.push(j); far = Math.max(far, (Y - yy) * way); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const A = X + a, B = Y + b, n = B * m.W + A; if (A < x0 || A >= x1 || B < y0 || B >= y1 || seen.has(n) || !on(n)) continue; seen.add(n); st.push(n); } }
    if (far < (y1 - y0) * 0.42) for (const j of comp) out.add(j);
  }
  return out;
}
// the same specks each time for the same text (a page redrawn or saved looks the same)
const random = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// ---- letters in boxes (3.4.0) ----
// which boxes hold a letter, from the page as it is on the screen
export function boxesFilled(pv, B) {
  try { const cv = pagePic(pv), k = cv.width / pv.vp.width; if (!pv.entry.src) return null; return B.slice(0, -1).map((b, i) => { const c = B[i + 1], r = pv.vpRect([b[0] + 1.8, Math.max(b[1], c[1]) + 2.2, c[0] - 1.8, Math.min(b[2], c[2]) - 2.2]).map(v => Math.round(v * k)), d = cv.getContext('2d', { willReadFrequently: true }).getImageData(r[0], r[1], Math.max(1, r[2] - r[0]), Math.max(1, r[3] - r[1])).data; let lo = 255, hi = 0; for (let j = 0; j < d.length; j += 4) { const v = 0.3 * d[j] + 0.59 * d[j + 1] + 0.11 * d[j + 2]; lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo > 75; }); } catch { return null; }
}
// the ink in each box as a small picture of its own, black on white, its box lines left out (null: an empty box)
export function boxPics(pv, B, full) {
  const cv = pagePic(pv), k = cv.width / pv.vp.width, g = cv.getContext('2d', { willReadFrequently: true }), hs = B.map(b => b[2] - b[1]).sort((a, b) => a - b), all = [];
  for (let i = 0; i + 1 < B.length; i++) { if (full && !full[i]) { all.push(null); continue; } const b = B[i], c = B[i + 1], r = pv.vpRect([b[0] + 1.7, Math.max(b[1], c[1]) + 1.8, c[0] - 1.7, Math.min(b[2], c[2]) - 1.8]).map(v => Math.round(v * k)), w = r[2] - r[0], h = r[3] - r[1]; if (w < 5 || h < 8) { all.push(null); continue; }
    const im = g.getImageData(r[0], r[1], w, h), d = im.data, G = []; for (let q = 0; q < d.length; q += 4) G.push(0.3 * d[q] + 0.59 * d[q + 1] + 0.11 * d[q + 2]); const s = [...G].sort((a, b) => a - b), paper = s[Math.floor(s.length * 0.8)], ink = s[Math.floor(s.length * 0.01)], span = Math.max(40, paper - ink);
    G.forEach((v, q) => { const t = Math.max(0, Math.min(255, 255 - (paper - v - span * 0.12) / (span * 0.75) * 255)); d[4 * q] = d[4 * q + 1] = d[4 * q + 2] = t; d[4 * q + 3] = 255; }); const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; c2.getContext('2d').putImageData(im, 0, 0); all.push(c2); }
  void hs; return all;
}
const boxOf = (o) => [o.rect[0] - 3, o.rect[1] - 3, o.rect[2] + 3, o.rect[3] + 3];
// each box's inside on the scan's picture, its paper, and the ink in it
async function boxesOf(o, e) {
  let R = boxOf(o); const p = await crop(e, R); if (!p) return null; R = p.r; const W = p.c.width, H = p.c.height, im = p.c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H), d = im.data, k = p.k; freeCanvas(p.c);
  const g = (x, y) => { const i = 4 * (y * W + x); return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; }, B = o.comb.bars, cells = [];
  for (let i = 0; i + 1 < B.length; i++) {
    const b = B[i], c = B[i + 1]; let x0 = Math.round((b[0] - R[0]) * k), x1 = Math.round((c[0] - R[0]) * k), y0 = Math.round((R[3] - Math.max(b[2], c[2])) * k), y1 = Math.round((R[3] - Math.min(b[1], c[1])) * k); x0 = clamp(x0, 0, W - 1); x1 = clamp(x1, 0, W - 1); y0 = clamp(y0, 0, H - 1); y1 = clamp(y1, 0, H - 1);
    const mx = (x0 + x1) >> 1, my = (y0 + y1) >> 1, all = []; for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) all.push(g(x, y)); all.sort((a, b) => a - b); const paper = all[Math.floor(all.length * 0.75)], th = paper - Math.max(30, paper * 0.16);
    const colD = (x) => { let n = 0; for (let y = y0 + 2; y < y1 - 2; y++) if (g(x, y) < th) n++; return n / Math.max(1, y1 - y0 - 4); }, rowD = (y) => { let n = 0; for (let x = x0 + 2; x < x1 - 2; x++) if (g(x, y) < th) n++; return n / Math.max(1, x1 - x0 - 4); };
    // in from each side, past the box's own lines
    const lim = Math.round((x1 - x0) * 0.22), limY = Math.round((y1 - y0) * 0.24); let l = x0, r = x1, t = y0, u = y1; for (let x = x0; x < x0 + lim; x++) if (colD(x) > 0.6) l = x + 1; for (let x = x1; x > x1 - lim; x--) if (colD(x) > 0.6) r = x - 1; for (let y = y0; y < y0 + limY; y++) if (rowD(y) > 0.55) t = y + 1; for (let y = y1; y > y1 - limY; y--) if (rowD(y) > 0.55) u = y - 1;
    l += 2; r -= 2; t += 2; u -= 2; let a = Infinity, z = -1, q0 = Infinity, q1 = -1, n = 0; for (let y = t; y <= u; y++) for (let x = l; x <= r; x++) if (g(x, y) < th - 10) { n++; a = Math.min(a, y); z = Math.max(z, y); q0 = Math.min(q0, x); q1 = Math.max(q1, x); }
    cells.push({ l, r, t, u, paper, th, mx, my, ink: n > 6 ? [q0, a, q1 + 1, z + 1] : null });
  }
  return { R, k, W, H, d, g, cells };
}
// the size, the base line and the colour of the letters that are there
export async function measureBoxes(e, o) {
  const q = await boxesOf(o, e); if (!q) return null; const ink = q.cells.filter(c => c.ink && c.ink[3] - c.ink[1] > (c.u - c.t) * 0.2); if (!ink.length) return null;
  const hs = ink.map(c => c.ink[3] - c.ink[1]).sort((a, b) => a - b), tall = (/[·()]/.test(o.orig) ? hs[hs.length >> 1] : hs.at(-1)) / q.k, // (brackets stand taller than letters)
    low = med(ink.map(c => (c.ink[3] - (c.t + c.u) / 2) / q.k)), tallish = hs.length > 2 && hs.at(-1) > hs[0] * 1.2;
  const col = [[], [], []]; for (const c of ink) for (let y = c.ink[1]; y < c.ink[3]; y++) for (let x = c.ink[0]; x < c.ink[2]; x++) if (q.g(x, y) < c.paper - 110) { const i = 4 * (y * q.W + x); for (let h = 0; h < 3; h++) col[h].push(q.d[i + h]); }
  const full = col[0].length > 20 ? '#' + col.map(v => Math.round(v.sort((a, b) => a - b)[Math.floor(v.length * 0.14)]).toString(16).padStart(2, '0')).join('') : null;
  return { size: +clamp(tall / (tallish || /[A-Zbdfhklt0-9]/.test(o.orig) ? 0.725 : 0.53), 5, (o.rect[3] - o.rect[1]) * 0.85).toFixed(2), base: +low.toFixed(2), color: full, full };
}
async function renderBoxes(o, e) {
  const q = await boxesOf(o, e); if (!q) return null; const { R, k, W, H, d, g, cells } = q, n = cells.length, was = [...(o.orig || '')], now = [...(o.text || '')], face = cssFont(o); await load(face);
  const out = document.createElement('canvas'); out.width = W; out.height = H; const im = out.getContext('2d').createImageData(W, H), put = []; let seed = 11; const rnd = random(seed), s = o.size;
  im.data.set(d); // (the row itself, solid: a see-through edge showed as a hairline in some readers)
  for (let i = 0; i < n; i++) {
    const a = (was[i] || ' ').trim(), b = (now[i] || ' ').trim(); if (a === b) continue; const c = cells[i];
    // the old letter taken out: its ink, and a little round it, covered with the paper's own specks from the same box
    const inkAt = (x, y) => g(x, y) < c.paper - 9, clean = []; for (let y = c.t; y <= c.u; y++) for (let x = c.l; x <= c.r; x++) { if (c.ink && x >= c.ink[0] - 6 && x < c.ink[2] + 6 && y >= c.ink[1] - 6 && y < c.ink[3] + 6) continue; if (!inkAt(x, y)) clean.push(4 * (y * W + x)); }
    if (c.ink) for (let y = Math.max(c.t, c.ink[1] - 6); y <= Math.min(c.u, c.ink[3] + 5); y++) for (let x = Math.max(c.l, c.ink[0] - 6); x <= Math.min(c.r, c.ink[2] + 5); x++) { const j = 4 * (y * W + x), f = clean.length ? clean[Math.floor(rnd() * clean.length)] : -1; for (let h = 0; h < 3; h++) im.data[j + h] = f < 0 ? c.paper : d[f + h]; im.data[j + 3] = 255; }
    if (b) { const B = boxAt(b, face), w = (B.r - B.l) * s / 100 * k, cx = (c.l + c.r) / 2, by = (c.t + c.u) / 2 + (o.scan.base ?? s * 0.36) * k; put.push({ t: b, x: cx - w / 2 - B.l * s / 100 * k, y: by, sx: 1 }); }
  }
  if (put.length) { let A = drawInk(W, H, put, face, s * k, 0.008 + (o.inkW || 0) * 0.014); A = blur(A, W, H, Math.max(0.5, 0.11 * k)); const [cr, cg, cb] = hexToRgb(o.color).map(v => Math.round(v * 255)); for (let i = 0; i < A.length; i++) { const v = clamp(A[i] * (0.96 + (rnd() - 0.5) * 0.08), 0, 1); if (v < 0.01) continue; const j = 4 * i, b0 = im.data[j + 3] / 255, al = v + b0 * (1 - v); [cr, cg, cb].forEach((c, h) => { im.data[j + h] = Math.round((c * v + im.data[j + h] * b0 * (1 - v)) / al); }); im.data[j + 3] = Math.round(al * 255); } }
  // (the insides of the boxes only: readers place a small picture on their own dots, and the box lines redrawn stood a hair beside themselves)
  const pics = []; out.getContext('2d').putImageData(im, 0, 0);
  for (let i = 0; i < n; i++) { if ((was[i] || ' ').trim() === (now[i] || ' ').trim()) continue; const c = cells[i], w = c.r - c.l + 1, h = c.u - c.t + 1; if (w < 3 || h < 3) continue; const t2 = document.createElement('canvas'); t2.width = w; t2.height = h; t2.getContext('2d').drawImage(out, -c.l, -c.t); pics.push({ url: t2.toDataURL('image/jpeg', 0.93), r: [R[0] + c.l / k, R[3] - (c.u + 1) / k, R[0] + (c.r + 1) / k, R[3] - c.t / k] }); freeCanvas(t2); }
  freeCanvas(out);
  return { pics, kept: n - put.length, set: put.length };
}
async function render(o, e) {
  if (o.comb) return renderBoxes(o, e);
  const sc = o.scan, f = frame(o.rect, 0), home = sc.home || [f.ax, f.ay], dy = f.ay - home[1], lh = lineH(o), face = cssFont(o); await load(face);
  const styled = new Map(); for (const st of new Set((sc.lines || []).flatMap(l => l.ws.map(w => w.st && w.st.join('')).filter(Boolean)))) { const f2 = faceOf(o.family, st[0] === '1', st[1] === '1'); await load(f2); styled.set(st, f2); }
  const own = sc.own || {}, asWas = !own.family || (o.family === own.family && !!o.bold === !!own.bold && !!o.italic === !!own.italic && Math.abs(o.size - own.size) < 0.02), sameInk = asWas && o.color === own.color && !o.inkW && !o.underline;
  const lines = layoutLines(o).slice(0, o.fit ?? Infinity), sx = asWas ? sc.sx : 1, put = [], keep = []; // put: new words (page units); keep: the scan's own words { x0, x1, line, dx, dy }
  const wide = (t) => measure(t, o) * sx;
  lines.forEach((ln, i) => {
    const p0 = put.length, k0 = keep.length;
    const old = sc.lines[i], nl = sc.lines.length, y = (old ? old.y : sc.lines[nl - 1].y - (i - nl + 1) * lh) + dy, tilt = old?.tilt || sc.lines[0].tilt || 0, toks = ln.trim().split(/\s+/).filter(Boolean); if (!toks.length) return;
    const left = f.ax + (!i && o.indent && o.align !== 'center' ? o.indent : 0);
    const gaps = old ? old.ws.slice(1).map((w, j) => w.x0 - old.ws[j].x1).filter(g => g > 0 && g < o.size) : [], sp = gaps.length ? med(gaps) : wide(' ');
    const ow = old?.ws || [], n = toks.length, m0 = ow.length, inkL = (t, fc = face) => { const b = boxAt(t, fc); return [b.l, b.r].map(v => v * o.size / 100 * sx); }; // (a word's inked ends, from its start)
    // which words are the scan's own (3.4.0: all that are the same, not only those before the first and after the last change)
    const from = new Array(n).fill(-1); if (sameInk && old) { const T = Array.from({ length: n + 1 }, () => new Uint16Array(m0 + 1)); for (let i = n - 1; i >= 0; i--) for (let j = m0 - 1; j >= 0; j--) T[i][j] = toks[i] === ow[j].t ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]); for (let i = 0, j = 0; i < n && j < m0;) { if (toks[i] === ow[j].t && T[i][j] === T[i + 1][j + 1] + 1) { from[i] = j; i++; j++; } else if (T[i + 1][j] >= T[i][j + 1]) i++; else j++; } }
    const shift = old ? f.ax - home[0] : 0; // (moved by hand, or lined up on the centre or the end)
    // the look of a new word: the word's it stands for
    const faces = toks.map((t, i) => { if (from[i] >= 0) return face; let a = i, b = i; while (a > 0 && from[a - 1] < 0) a--; while (b < n - 1 && from[b + 1] < 0) b++; const lo = a ? from[a - 1] + 1 : 0, hi = b < n - 1 ? from[b + 1] - 1 : m0 - 1, st = sameInk && hi >= lo ? ow[Math.min(hi, lo + i - a)]?.st : null; return st && styled.get(st.join('')) || face; });
    let x = old ? ow[0].x0 + shift : left; if (o.align === 'center' && !old) x = f.ax + Math.max(0, (f.W - toks.reduce((w, t, i) => { const [p, q] = inkL(t, faces[i]); return w + q - p + (i ? sp : 0); }, 0)) / 2);
    const x00 = x;
    for (let i = 0; i < n;) {
      const p = i - 1, jp = p >= 0 ? from[p] : -1;
      if (from[i] >= 0) {
        let e2 = i; while (e2 + 1 < n && from[e2 + 1] === from[e2] + 1) e2++; const j0 = from[i], j1 = from[e2], gap = j0 > 0 ? ow[j0].x0 - ow[j0 - 1].x1 : sp, xs = p >= 0 ? x + gap : x, stay = ow[j0].x0 + shift, wideGap = gap > o.size * 1.2;
        const at = p >= 0 && wideGap && stay >= x + sp * 0.8 ? stay : Math.abs(xs - stay) < 0.4 ? stay : xs; // (set far apart, as in a table: it stays in its column)
        keep.push({ x0: ow[j0].x0, x1: ow[j1].x1, y: old.y, dx: at - ow[j0].x0, dy }); x = at + ow[j1].x1 - ow[j0].x0; i = e2 + 1; continue;
      }
      if (p >= 0) x += jp >= 0 && jp + 1 < m0 ? Math.max(sp * 0.7, ow[jp + 1].x0 - ow[jp].x1) : sp; // (the gap that was there: a column's gap stays)
      const [l, q] = inkL(toks[i], faces[i]), cx = x - l; put.push({ t: toks[i], face: faces[i], x: cx, y: y + (tilt ? Math.tan(tilt * Math.PI / 180) * (cx - (old ? old.x + shift : x00)) : 0), tilt }); x += q - l; i++;
    }
    const same = !!old && n === m0 && from.every((v, i) => v === i);
    // set narrower, or against its right end or middle (3.4.0): the whole line by one measure, its kept words too
    if (o.onScan && !same && put.length + keep.length > p0 + k0) {
      const ks = keep.slice(k0), ps = put.slice(p0), X0 = Math.min(...ks.map(q => q.x0 + q.dx), ...ps.map(q => q.x + inkL(q.t, q.face)[0])), X1 = Math.max(...ks.map(q => q.x1 + q.dx), ...ps.map(q => q.x + inkL(q.t, q.face)[1])), S = X1 - X0;
      const one = !o.para && o.room && o.line, have = !one ? Infinity : o.place === 'end' ? o.line[1] - o.room[0] : o.place === 'center' ? Math.min(o.room[1] - o.room[0], 1e9) : o.room[1] - X0, qq = o.para ? o.q || 1 : clamp(have / S, 0.72, 1);
      const R1 = f.ax + f.W - 1, to = !o.para && o.place === 'end' ? R1 - S * qq : !o.para && o.place === 'center' ? clamp((f.ax + R1) / 2 - S * qq / 2, o.room ? o.room[0] : -1e9, Math.max(-1e9, (o.room ? o.room[1] : 1e9) - S * qq)) : X0;
      if (qq < 0.999 || Math.abs(to - X0) > 0.4) { for (const q of ps) { q.x = to + (q.x - X0) * qq; q.q = qq; } for (const q of ks) { q.dx = to + (q.x0 + q.dx - X0) * qq - q.x0; q.q = qq; } }
    }
  });
  if (!put.length && !keep.length) return null;
  // the area the picture covers
  const s = o.size, ext = [...put.map(p => [p.x - s * 0.3, p.y - s * 0.4, p.x + wide(p.t) * (p.q || 1) * 1.08 + s * 0.4, p.y + s * 1.05]), ...keep.map(q => [q.x0 + q.dx - s * 0.2, q.y + q.dy - s * 0.4, q.x0 + q.dx + (q.x1 - q.x0) * (q.q || 1) + s * 0.2, q.y + q.dy + s * 1.05])];
  if (o.cover && !o.para) for (const q of keep) if (!q.dx && !q.dy) ext.push([q.x0, Math.min(o.cover[1], q.y), q.x1, Math.max(o.cover[3], q.y)]);
  const R = [Math.min(...ext.map(q => q[0])), Math.min(...ext.map(q => q[1])), Math.max(...ext.map(q => q[2])), Math.max(...ext.map(q => q[3]))], k = Math.min(sc.k, Math.sqrt(6e6 / ((R[2] - R[0]) * (R[3] - R[1])))), grid = (v) => Math.round(v * k) / k; R[0] = sc.box[0] + grid(R[0] - sc.box[0]); R[3] = sc.box[3] + grid(R[3] - sc.box[3]); // (on the scan's own pixels: its words moved along are not smeared, 1.7.1)
  for (const q of keep) { q.q ||= 1; if (q.q === 1) q.dx = grid(q.dx); q.dy = grid(q.dy); }
  const W = Math.ceil((R[2] - R[0]) * k), H = Math.ceil((R[3] - R[1]) * k);
  let A = new Float32Array(W * H);
  for (const fc of new Set(put.map(p => p.face))) for (const tilt of new Set(put.filter(p => p.face === fc).map(p => p.tilt))) { const B = drawInk(W, H, put.filter(p => p.tilt === tilt && p.face === fc).map(p => ({ t: p.t, x: (p.x - R[0]) * k, y: (R[3] - p.y) * k, sx: sx * (p.q || 1) })), fc, s * k, clamp(sc.d + (o.inkW || 0) * 0.014, -0.07, 0.16), tilt); for (let i = 0; i < A.length; i++) if (B[i] > A[i]) A[i] = B[i]; }
  if (o.underline) for (const p of put) { const y0 = Math.round((R[3] - p.y + s * 0.11) * k), t = Math.max(1, Math.round(s * 0.065 * k)); for (let y = y0; y < Math.min(H, y0 + t); y++) for (let x = Math.max(0, Math.round((p.x - R[0]) * k)); x < Math.min(W, (p.x + wide(p.t) - R[0]) * k); x++) A[y * W + x] = 1; }
  const sg = sc.sig * k * 0.72 ** (o.crispW || 0); A = blur(A, W, H, sg);
  // the ink's own unevenness
  let seed = 7; for (const ch of o.text) seed = Math.imul(seed ^ ch.codePointAt(0), 16777619);
  const rnd = random(seed); let N = new Float32Array(W * H); for (let i = 0; i < N.length; i++) N[i] = (rnd() + rnd() + rnd() - 1.5) * 2; // (about normal, spread 1)
  const ns = sc.rho > 0.75 ? 1.5 : sc.rho > 0.5 ? 1 : sc.rho > 0.25 ? 0.6 : 0; if (ns) { N = blur(N, W, H, ns); let q = 0; for (let i = 0; i < N.length; i += 7) q += N[i] * N[i]; q = Math.sqrt(q / Math.ceil(N.length / 7)) || 1; for (let i = 0; i < N.length; i++) N[i] /= q; }
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }), im = g.createImageData(W, H), [cr, cg, cb] = hexToRgb(o.color === own.color && sc.full || o.color).map(v => Math.round(v * 255)), [mr, mg, mb] = hexToRgb(sc.mix || o.color).map(v => Math.round(v * 255));
  for (let i = 0; i < A.length; i++) { let v = A[i]; if (v < 0.01) continue; v = sc.bilevel ? (v + N[i] * 0.06 > 0.5 ? 1 : 0) : clamp(v * (sc.tone + N[i] * sc.sd) + N[i] * Math.min(0.06, sc.sd) * 4 * v * (1 - v), 0, 1); im.data[4 * i] = cr; im.data[4 * i + 1] = cg; im.data[4 * i + 2] = cb; im.data[4 * i + 3] = Math.round(v * 255); }
  // the words kept: the scan's own pixels – as they are where they stay, their ink alone where they moved
  const under = []; // (the words that stay: solid pieces of the scan, their edges blended into the cover)
  if (keep.length) {
    let cv = null; if (o.coverImg && keep.some(q => !q.dx && !q.dy || Math.abs(q.dx) < 0.05 && Math.abs(q.dy) < 0.05)) try { const im2 = new Image(); im2.src = o.coverImg.url; await im2.decode(); const cr2 = o.coverImg.r, t = document.createElement('canvas'); t.width = W; t.height = H; const tg = t.getContext('2d', { willReadFrequently: true }); tg.imageSmoothingQuality = 'high'; tg.drawImage(im2, (cr2[0] - R[0]) * k, (R[3] - cr2[3]) * k, (cr2[2] - cr2[0]) * k, (cr2[3] - cr2[1]) * k); cv = tg.getImageData(0, 0, W, H).data; freeCanvas(t); } catch { }
    const p = await crop(e, sc.box); if (!p) return null; const m = inkMap(p), P = p.k;
    for (const q of keep) {
      const still = q.q === 1 && Math.abs(q.dx) < 0.05 && Math.abs(q.dy) < 0.05, mine = still ? null : ownInk(m, P, sc.box, q, s), pad = Math.min(s * 0.12, 1.5), soft = 3, X0 = Math.max(0, Math.floor((q.x0 + q.dx - pad - R[0]) * k)), X1 = Math.min(W, Math.ceil((q.x0 + q.dx + (q.x1 - q.x0) * q.q + pad - R[0]) * k)), solo = still && !o.para && o.cover && !o.cover0, Y0 = Math.max(0, Math.floor((R[3] - (solo ? Math.max(o.cover[3], q.y + s) : q.y + q.dy + s * 1.0)) * k)), Y1 = Math.min(H, Math.ceil((R[3] - (solo ? Math.min(o.cover[1], q.y - s * 0.32) : q.y + q.dy - s * 0.32)) * k)); // (as it is: as high as the cover, or the tails of the line above stayed cut off)
      const pc = still && X1 > X0 && Y1 > Y0 ? document.createElement('canvas') : null; let pg, pi; if (pc) { pc.width = X1 - X0; pc.height = Y1 - Y0; pg = pc.getContext('2d'); pi = pg.createImageData(pc.width, pc.height); }
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
        const u = (q.x0 + ((x + 0.5) / k + R[0] - q.x0 - q.dx) / q.q - sc.box[0]) * P - 0.5, v = (sc.box[3] - (R[3] - (y + 0.5) / k - q.dy)) * P - 0.5, x0 = Math.floor(u), y0 = Math.floor(v); if (x0 < 0 || y0 < 0 || x0 + 1 >= m.W || y0 + 1 >= m.H) { if (pi) { const o2 = 4 * ((y - Y0) * pc.width + x - X0); for (let h = 0; h < 3; h++) pi.data[o2 + h] = m.paper[h]; pi.data[o2 + 3] = 255; } continue; }
        const fx = u - x0, fy = v - y0, w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], at = [y0 * m.W + x0, y0 * m.W + x0 + 1, (y0 + 1) * m.W + x0, (y0 + 1) * m.W + x0 + 1], i = 4 * (y * W + x);
        if (still) { const ed = Math.min(1, (Math.min(x - X0, X1 - 1 - x, solo ? 1e9 : y - Y0, solo ? 1e9 : Y1 - 1 - y) + 0.5) / soft), o2 = 4 * ((y - Y0) * pc.width + x - X0), f2 = cv && cv[i + 3] > 250 ? ed : 1; for (let h = 0; h < 3; h++) { const v = at.reduce((z, j, n) => z + m.d[4 * j + h] * w[n], 0); pi.data[o2 + h] = f2 < 1 ? v * f2 + cv[i + h] * (1 - f2) : v; } pi.data[o2 + 3] = 255; continue; }
        let a = at.reduce((z, j, n) => z + (mine.has(j) ? 0 : m.D[j]) * w[n], 0); a = a < 0.05 ? 0 : a < 0.2 ? (a - 0.05) / 0.15 * 0.2 : clamp(a, 0, 1);
        if (a * 255 > im.data[i + 3]) { im.data[i] = mr; im.data[i + 1] = mg; im.data[i + 2] = mb; im.data[i + 3] = Math.round(a * 255); }
      }
      if (pc) { pg.putImageData(pi, 0, 0); under.push({ url: sc.bilevel ? pc.toDataURL('image/png') : pc.toDataURL('image/jpeg', 0.92), r: [R[0] + X0 / k, R[3] - Y1 / k, R[0] + X1 / k, R[3] - Y0 / k] }); freeCanvas(pc); }
    }
    freeCanvas(p.c);
  }
  g.putImageData(im, 0, 0); const url = c.toDataURL('image/png'); freeCanvas(c);
  return { pics: [...under, ...(put.length || keep.some(q => q.q !== 1 || Math.abs(q.dx) >= 0.05 || Math.abs(q.dy) >= 0.05) ? [{ url, r: R }] : [])], kept: keep.length, set: put.length };
}

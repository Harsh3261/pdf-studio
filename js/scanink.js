// Scan look (3.0.0): text edited on a scan is set like the scan's own print. From the scanned line itself: the font it
// is nearest to (each word compared with the bundled fonts), the size, the stroke weight, how soft the edges are, how
// dark and how grainy the ink is. Words that were not changed are not retyped at all: they stay the scan's own pixels
// (moved along when a word before them got longer). The new words are drawn in that ink. The result is a picture over the
// cover, with the text itself written invisibly under it when saved – searchable, as on the rest of the scan.
import { S, cssFont, layoutLines, lineH, measure, ASC, FAMILIES, charOffsets, pageMeta } from './state.js?v=3.1.9';
import { frame, CANVAS_MAX, freeCanvas, hexToRgb } from './lib.js?v=3.1.9';

const CANDIDATES = ['sans', 'serif', 'mono', 'roboto', 'roboto-condensed', 'carlito', 'caladea', 'gelasio', 'open-sans', 'lato', 'source-sans-3', 'noto-sans', 'libre-franklin', 'pt-sans', 'eb-garamond', 'pagella', 'schola', 'bonum', 'adventor', 'montserrat', 'merriweather', 'dejavu-sans', 'inconsolata'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// ---- the page's picture under a box (page units), about 300 dpi, unturned ----
async function crop(e, r) {
  const base = !e.src && (e.objs || []).find(o => o.base && o.type === 'image' && !(o.rot || 0)), w = r[2] - r[0], h = r[3] - r[1];
  if (w < 1 || h < 1) return null;
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  if (base) {
    const a = S.assets.get(base.asset); if (!a?.url) return null;
    const img = new Image(); img.src = a.url; await img.decode();
    const R = base.rect, k = clamp(img.naturalWidth / (R[2] - R[0]), 1.5, 400 / 72);
    c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    g.drawImage(img, (R[0] - r[0]) * k, (r[3] - R[3]) * k, (R[2] - R[0]) * k, (R[3] - R[1]) * k); img.src = '';
    return { c, g, k, r };
  }
  if (!e.src) return null;
  const m = await pageMeta(e), k = Math.min(300 / 72, Math.sqrt(Math.min(CANVAS_MAX, 8e6) / (w * h))), vp = m.page.getViewport({ scale: k, rotation: 0 }), [x, y] = vp.convertToViewportPoint(r[0], r[3]);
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
const boxAt = (t, face) => { mctx.font = `${face.style} ${face.weight} 100px "${face.family}"`; const m = mctx.measureText(t); return { l: -m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, up: m.actualBoundingBoxAscent, dn: m.actualBoundingBoxDescent, w: m.width }; };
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
  for (let i = 0; i + 1 < ws.length; i++) {
    const a = ws[i], b = ws[i + 1], slack = size * 0.25, x0 = px(Math.min(a.x1, b.x0) - slack), x1 = px(Math.max(a.x1, b.x0) + slack); let best = null, run = null;
    for (let x = x0; x <= x1; x++) { if (!col(x, a)) { run ??= x; if (!best || x - run > best[1] - best[0]) best = [run, x]; } else run = null; }
    cuts.push(best ? [r[0] + best[0] / k, r[0] + (best[1] + 1) / k] : [a.x1, b.x0]);
  }
  ws.forEach((w, i) => {
    w.x0 = i ? cuts[i - 1][1] : w.x0; w.x1 = i < ws.length - 1 ? cuts[i][0] : w.x1;
    let a = px(w.x0 - (i ? 0 : size * 0.15)), b = px(w.x1 + (i < ws.length - 1 ? 0 : size * 0.15)); let y0 = top(w), y1 = bot(w) - 1; const row = (y) => { for (let x = a; x <= b; x++) if (m.D[y * m.W + x] > 0.46) return true; return false; }, colIn = (x) => { for (let y = top(w); y < bot(w); y++) if (m.D[y * m.W + x] > 0.46) return true; return false; };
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

// ---- what the scanned lines look like ----
// lines: textLines()-shaped lines (one, or a paragraph's) → { family, bold, italic, size, scan } or null
export async function analyse(e, lines) {
  const r0 = lines.map(l => l.rect), sz = lines[0].size, r = [Math.min(...r0.map(x => x[0])) - sz * 0.6, Math.min(...r0.map(x => x[1])) - sz * 0.3, Math.max(...r0.map(x => x[2])) + sz * 0.6, Math.max(...r0.map(x => x[3])) + sz * 0.3];
  if (lines.some(l => (l.angle || 0) % 360)) return null;
  const p = await crop(e, r); if (!p) return null;
  try {
    const m = inkMap(p); if (m.contrast < 30) return null;
    const LL = []; for (const l of lines) { const ws = wordsOf(e, l); if (!ws) return null; settle(m, p.k, r, ws, l.size); LL.push({ str: ws.map(w => w.t).join(' '), x: ws[0].x0, y: l.y, tilt: l.tilt || 0, ws }); }
    // the clearest words, longest first
    const pool = LL.flatMap(l => l.ws).filter(w => /[A-Za-z0-9]{2}/.test(w.t) && w.c >= 50 && w.box[2] - w.box[0] > 6 && w.box[3] - w.box[1] > 5).sort((a, b) => b.t.length * b.c - a.t.length * a.c).slice(0, 6);
    const test = pool.length ? pool : LL.flatMap(l => l.ws).filter(w => /[A-Za-z0-9]/.test(w.t) && w.box[2] - w.box[0] > 2).slice(0, 3); if (!test.length) return null;
    const fams = CANDIDATES.filter(f => FAMILIES[f]); await Promise.all(fams.flatMap(f => [load(faceOf(f, false, false)), load(faceOf(f, true, false))]));
    const had = prior.get(e.key), few = test.reduce((s, w) => s + w.t.length, 0) < 8; let best = null;
    const tryIt = (f, bo, it) => { if ((bo && !FAMILIES[f].has[1]) || (it && !FAMILIES[f].has[2])) return; const z = scoreFace(m, test, faceOf(f, bo, it)); z.s += (f === 'sans' || f === 'serif' || f === 'mono' ? 0.006 : 0) + (had === f ? (few ? 0.05 : 0.02) : 0) - (it ? 0.015 : 0); if (!best || z.s > best.s) best = { ...z, f, bo, it }; };
    for (const f of fams) { tryIt(f, false, false); tryIt(f, true, false); }
    const top = best.f; await Promise.all([load(faceOf(top, false, true)), load(faceOf(top, true, true))]); tryIt(top, false, true); tryIt(top, true, true);
    const sure = best.s > 0.55; if (!sure) best = { ...scoreFace(m, test, faceOf('sans', false, false)), f: had || 'sans', bo: false, it: false }; else if (!few) prior.set(e.key, best.f);
    // the size from the letters' height; their width kept as a slight stretch
    const size = best.sh * 100 / p.k, sx = clamp(best.sw / best.sh, 0.85, 1.15), px = size * p.k;
    // stroke weight: as much ink as the scan has (not touched by how blurred it is); then how soft its edges are
    const parts = test.slice(0, 4).map(w => { const [a, y0, b, y1] = w.box, f = 5, W = b - a + 2 * f, H = y1 - y0 + 2 * f, T = new Float32Array(W * H); let mass = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = a - f + x, Y = y0 - f + y, v = X >= 0 && Y >= 0 && X < m.W && Y < m.H ? clamp(m.D[Y * m.W + X], 0, 1.1) : 0; T[y * W + x] = v; if (v > 0.08) mass += v; } return { w, W, H, T, mass, f }; });
    const draw = (face, d) => parts.map(q => { const B = boxAt(q.w.t, face), [a, y0, b, y1] = q.w.box; const s = (b - a) / Math.max(1, (B.r - B.l) * px / 100); return drawInk(q.W, q.H, [{ t: q.w.t, x: q.f - B.l * px / 100 * s, y: q.f + (y1 - y0) * B.up / Math.max(1, B.up + B.dn), sx: s }], face, px, d); });
    const core = []; for (const q of parts) for (const v of q.T) if (v > 0.6) core.push(v); const tone = core.length > 20 ? clamp(med(core), 0.6, 1) : 0.95;
    const massT = parts.reduce((s, q) => s + q.mass, 0) / tone, massAt = (face, d) => draw(face, d).reduce((s, A) => s + A.reduce((x, y) => x + y, 0), 0);
    const weigh = (face) => { let lo = -0.05, hi = 0.12; for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (massAt(face, mid) < massT) lo = mid; else hi = mid; } return (lo + hi) / 2; };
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
    return { family: best.f, bold: best.bo, italic: best.it, size: +size.toFixed(2), color, sure,
      scan: { on: true, full, mix, d: f3(d), sig: f3(sig / p.k), tone: f3(tone), sd: f3(sd), rho: f3(rho), bilevel: m.bilevel, sx: f3(sx), k: f3(p.k), box: r.map(f3), like: f3(best.s), lines: LL.map(l => ({ str: l.str, x: f3(l.x), y: f3(l.y), tilt: l.tilt, ws: l.ws.map(w => ({ t: w.t, x0: f3(w.x0), x1: f3(w.x1), y: f3(w.y) })) })) } };
  } finally { freeCanvas(p.c); }
}

// ---- the picture of an edited text ----
const cache = new Map(), busy = new Map(), LIMIT = 60; let notify = null;
export const onReady = (fn) => { notify = fn; };
export const active = (o) => o.type === 'textedit' && !!o.scan?.on && !o.spans?.length && !(o.rot || 0) && !!(o.text || '').trim();
const keyOf = (o) => { const f = frame(o.rect, 0), h = o.scan.home || [f.ax, f.ay]; return JSON.stringify([o.text, o.family, !!o.bold, !!o.italic, o.size, o.color, o.align || '', o.wrapW || 0, o.indent || 0, o.lead || 0, !!o.underline, o.fit ?? null, o.inkW || 0, o.crispW || 0, o.scan.d, o.scan.sig, o.scan.box, +(f.ax - h[0]).toFixed(2), +(f.ay - h[1]).toFixed(2), document.fonts?.size ?? 0]); };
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
// the same specks each time for the same text (a page redrawn or saved looks the same)
const random = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
async function render(o, e) {
  const sc = o.scan, f = frame(o.rect, 0), home = sc.home || [f.ax, f.ay], dy = f.ay - home[1], lh = lineH(o), face = cssFont(o); await load(face);
  const own = sc.own || {}, asWas = !own.family || (o.family === own.family && !!o.bold === !!own.bold && !!o.italic === !!own.italic && Math.abs(o.size - own.size) < 0.02), sameInk = asWas && o.color === own.color && !o.inkW && !o.underline;
  const lines = layoutLines(o).slice(0, o.fit ?? Infinity), sx = asWas ? sc.sx : 1, put = [], keep = []; // put: new words (page units); keep: the scan's own words { x0, x1, line, dx, dy }
  const wide = (t) => measure(t, o) * sx;
  lines.forEach((ln, i) => {
    const old = sc.lines[i], nl = sc.lines.length, y = (old ? old.y : sc.lines[nl - 1].y - (i - nl + 1) * lh) + dy, tilt = old?.tilt || sc.lines[0].tilt || 0, toks = ln.trim().split(/\s+/).filter(Boolean); if (!toks.length) return;
    const left = f.ax + (!i && o.indent && o.align !== 'center' ? o.indent : 0);
    const gaps = old ? old.ws.slice(1).map((w, j) => w.x0 - old.ws[j].x1).filter(g => g > 0 && g < o.size) : [], sp = gaps.length ? med(gaps) : wide(' ');
    let a = 0, z = 0; const ow = old?.ws || [];
    if (sameInk && old) { while (a < toks.length && a < ow.length && toks[a] === ow[a].t) a++; while (z < toks.length - a && z < ow.length - a && toks[toks.length - 1 - z] === ow[ow.length - 1 - z].t) z++; }
    const inkL = (t) => { const b = boxAt(t, face); return [b.l, b.r].map(v => v * o.size / 100 * sx); }; // (a word's inked ends, from its start)
    const mids = toks.slice(a, toks.length - z), midW = mids.length ? (() => { const [l] = inkL(mids[0]); return { l, w: mids.reduce((w, t) => { const [p, q] = inkL(t); return w + q - p; }, 0) + sp * (mids.length - 1) }; })() : { w: 0 };
    const shift = old ? f.ax - home[0] : 0; // (moved by hand, or lined up on the centre or the end)
    const total = () => { let w = 0; if (a) w += ow[a - 1].x1 - ow[0].x0; if (mids.length) w += (a ? sp : 0) + midW.w; if (z) w += (a || mids.length ? sp : 0) + ow[ow.length - 1].x1 - ow[ow.length - z].x0; return w; };
    let x = old ? old.ws[0].x0 + shift : left; if (o.align === 'center' && !old) x = f.ax + Math.max(0, (f.W - total()) / 2);
    if (a) { keep.push({ x0: ow[0].x0, x1: ow[a - 1].x1, y: old.y, dx: x - ow[0].x0, dy }); x += ow[a - 1].x1 - ow[0].x0; }
    if (mids.length) {
      if (a) x += a < ow.length ? Math.min(ow[a].x0 - ow[a - 1].x1, 1e9) : sp; // (the gap that was there: a column's gap stays)
      let ix = x; mids.forEach((t) => { const [l, q] = inkL(t), cx = ix - l; put.push({ t, x: cx, y: y + (tilt ? Math.tan(tilt * Math.PI / 180) * (cx - (old ? old.x + shift : x)) : 0), tilt }); ix += q - l + sp; });
      x = ix - sp;
    }
    if (z) {
      const w0 = ow[ow.length - z], prevEnd = ow[ow.length - z - 1]?.x1, gap = prevEnd != null ? w0.x0 - prevEnd : sp, xs = a || mids.length ? x + gap : x, stay = w0.x0 + shift, wideGap = gap > o.size * 1.2;
      const at = wideGap && stay >= x + sp * 0.8 ? stay : Math.abs(xs - stay) < 0.4 ? stay : xs; // (set far apart, as in a table: it stays in its column)
      keep.push({ x0: w0.x0, x1: ow[ow.length - 1].x1, y: old.y, dx: at - w0.x0, dy });
    }
  });
  if (!put.length && !keep.length) return null;
  // the area the picture covers
  const s = o.size, ext = [...put.map(p => [p.x - s * 0.3, p.y - s * 0.4, p.x + wide(p.t) + s * 0.4, p.y + s * 1.05]), ...keep.map(q => [q.x0 + q.dx - s * 0.2, q.y + q.dy - s * 0.4, q.x1 + q.dx + s * 0.2, q.y + q.dy + s * 1.05])];
  const R = [Math.min(...ext.map(q => q[0])), Math.min(...ext.map(q => q[1])), Math.max(...ext.map(q => q[2])), Math.max(...ext.map(q => q[3]))], k = Math.min(sc.k, Math.sqrt(6e6 / ((R[2] - R[0]) * (R[3] - R[1])))), grid = (v) => Math.round(v * k) / k; R[0] = sc.box[0] + grid(R[0] - sc.box[0]); R[3] = sc.box[3] + grid(R[3] - sc.box[3]); // (on the scan's own pixels: its words moved along are not smeared, 1.7.1)
  for (const q of keep) { q.dx = grid(q.dx); q.dy = grid(q.dy); }
  const W = Math.ceil((R[2] - R[0]) * k), H = Math.ceil((R[3] - R[1]) * k);
  let A = new Float32Array(W * H);
  for (const tilt of new Set(put.map(p => p.tilt))) { const B = drawInk(W, H, put.filter(p => p.tilt === tilt).map(p => ({ t: p.t, x: (p.x - R[0]) * k, y: (R[3] - p.y) * k, sx })), face, s * k, clamp(sc.d + (o.inkW || 0) * 0.014, -0.07, 0.16), tilt); for (let i = 0; i < A.length; i++) if (B[i] > A[i]) A[i] = B[i]; }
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
      const still = Math.abs(q.dx) < 0.05 && Math.abs(q.dy) < 0.05, pad = Math.min(s * 0.12, 1.5), soft = 3, X0 = Math.max(0, Math.floor((q.x0 + q.dx - pad - R[0]) * k)), X1 = Math.min(W, Math.ceil((q.x1 + q.dx + pad - R[0]) * k)), Y0 = Math.max(0, Math.floor((R[3] - q.y - q.dy - s * 1.0) * k)), Y1 = Math.min(H, Math.ceil((R[3] - q.y - q.dy + s * 0.32) * k));
      const pc = still && X1 > X0 && Y1 > Y0 ? document.createElement('canvas') : null; let pg, pi; if (pc) { pc.width = X1 - X0; pc.height = Y1 - Y0; pg = pc.getContext('2d'); pi = pg.createImageData(pc.width, pc.height); }
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
        const u = ((x + 0.5) / k + R[0] - q.dx - sc.box[0]) * P - 0.5, v = (sc.box[3] - (R[3] - (y + 0.5) / k - q.dy)) * P - 0.5, x0 = Math.floor(u), y0 = Math.floor(v); if (x0 < 0 || y0 < 0 || x0 + 1 >= m.W || y0 + 1 >= m.H) { if (pi) { const o2 = 4 * ((y - Y0) * pc.width + x - X0); for (let h = 0; h < 3; h++) pi.data[o2 + h] = m.paper[h]; pi.data[o2 + 3] = 255; } continue; }
        const fx = u - x0, fy = v - y0, w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], at = [y0 * m.W + x0, y0 * m.W + x0 + 1, (y0 + 1) * m.W + x0, (y0 + 1) * m.W + x0 + 1], i = 4 * (y * W + x);
        if (still) { const ed = Math.min(1, (Math.min(x - X0, X1 - 1 - x, y - Y0, Y1 - 1 - y) + 0.5) / soft), o2 = 4 * ((y - Y0) * pc.width + x - X0), f2 = cv && cv[i + 3] > 250 ? ed : 1; for (let h = 0; h < 3; h++) { const v = at.reduce((z, j, n) => z + m.d[4 * j + h] * w[n], 0); pi.data[o2 + h] = f2 < 1 ? v * f2 + cv[i + h] * (1 - f2) : v; } pi.data[o2 + 3] = 255; continue; }
        let a = at.reduce((z, j, n) => z + m.D[j] * w[n], 0); a = a < 0.05 ? 0 : a < 0.2 ? (a - 0.05) / 0.15 * 0.2 : clamp(a, 0, 1);
        if (a * 255 > im.data[i + 3]) { im.data[i] = mr; im.data[i + 1] = mg; im.data[i + 2] = mb; im.data[i + 3] = Math.round(a * 255); }
      }
      if (pc) { pg.putImageData(pi, 0, 0); under.push({ url: sc.bilevel ? pc.toDataURL('image/png') : pc.toDataURL('image/jpeg', 0.92), r: [R[0] + X0 / k, R[3] - Y1 / k, R[0] + X1 / k, R[3] - Y0 / k] }); freeCanvas(pc); }
    }
    freeCanvas(p.c);
  }
  g.putImageData(im, 0, 0); const url = c.toDataURL('image/png'); freeCanvas(c);
  return { pics: [...under, ...(put.length || keep.some(q => Math.abs(q.dx) >= 0.05 || Math.abs(q.dy) >= 0.05) ? [{ url, r: R }] : [])], kept: keep.length, set: put.length };
}

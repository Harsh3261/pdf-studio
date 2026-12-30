// Scan mode (Adobe Scan-style), all on the device: find the page's edges, straighten it (perspective), clean it up
// (white page / grayscale / black & white / original) with contrast and sharpen, add it as a PDF page.
import { paperOf, cleanPage, rowsOf, turnRound } from './paper.js?v=3.13.0';
import { edgesOf, bentAt, flattenPage, hideFingers, crispness } from './curves.js?v=3.13.0';
import { $, el, uid, clamp, freeCanvas, bytesOf, PL, accentColor, pdfjsLib, findBytes } from './lib.js?v=3.13.0';
import { S, resetCaches, emit, checkpoint } from './state.js?v=3.13.0';
import { openSheet, closeSheet, toast, busy } from './ui.js?v=3.13.0';
import { icon } from './icons.js?v=3.13.0';
import { startDoc, showEmpty, updateChrome, fileToAsset } from './app.js?v=3.13.0';
import { scrollToPage } from './viewer.js?v=3.13.0';
import * as Live from './livescan.js?v=3.13.0';
export { Live };

// ---------------- image maths (pure; also used by the tests) ----------------
function gray(img) { const { data, width: w, height: h } = img, g = new Float32Array(w * h); for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; return g; }
function boxBlur(src, w, h, r) { // separable box blur, radius r
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; const row = y * w; for (let x = -r; x <= r; x++) s += src[row + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { tmp[row + x] = s / n; s += src[row + clamp(x + r + 1, 0, w - 1)] - src[row + clamp(x - r, 0, w - 1)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x]; } }
  return out;
}
function otsu(g) { const hist = new Float64Array(256); for (const v of g) hist[v | 0]++; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, t = 128; const N = g.length; for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; t = i; } } return t; }
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hull(pts) { pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const lo = [], up = []; for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } up.pop(); lo.pop(); return lo.concat(up); }
const area = (q) => { let s = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
function bestQuad(h) { // the 4 hull points enclosing the largest area (hull reduced to ≤ 24 points first)
  let pts = h; if (pts.length > 24) { const step = pts.length / 24; pts = Array.from({ length: 24 }, (_, i) => pts[Math.floor(i * step)]); }
  let best = null, ba = -1; const n = pts.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) { const q = [pts[a], pts[b], pts[c], pts[d]], s = area(q); if (s > ba) { ba = s; best = q; } }
  return best;
}
export function orderQuad(q) { // → [top-left, top-right, bottom-right, bottom-left]
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const s = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)); // clockwise on screen from the left
  let k = 0; for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[k][0] + s[k][1]) k = i;
  return [0, 1, 2, 3].map(i => s[(k + i) % 4]);
}
// Find the document: the largest bright region (paper vs. background), its hull, the best quadrilateral. null = not found.
export function detectQuad(img, faint = true, min = 0.12) {
  const q = quadStraight(img, faint, min); if (min < 0.12) return q; const b = quadBent(img); // (3.8.0) a curled sheet: no four straight lines – a line of its print was taken for a side, or nothing was found
  if (b && q && area(q) > area(b) * 0.95 && spineOf(img, q, b)) return q;
  // (a heading or foot in a colour, right to the edge: the light part alone was taken for the page. Four straight sides, three of them the light part's own, the fourth further out: they are the page, 3.14.0)
  if (b && q && !q.faint && area(q) > area(b) * 1.03) { const o = orderQuad(q.map(p => [...p])), far = Math.hypot(img.width, img.height) * 0.02; let same = 0, out = 0; for (let i = 0; i < 4; i++) { const p = o[i], c = o[(i + 1) % 4], L = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, d = [b[i], b[(i + 1) % 4]].map(z => cross(p, c, z) / L); if (d.every(v => Math.abs(v) < far)) same++; else if (d.every(v => v > 0)) out++; } if (same >= 2 && same + out === 4) return q; }
  return b && (!q || b.bent > 0.011 || q.faint && area(q) < area(b) * 1.25) ? b : q; // (four straight sides found, and the outline straight as well: the lines know a notebook's facing page from the page)
}
// one of the sides found runs along the spine of a notebook – paper on both sides of it, a dark valley between them along its whole length: that is the page's edge, where the outline
// stops short of it in the spine's shade
function spineOf(img, q, b) {
  const w = img.width, h = img.height, g = boxBlur(gray(img), w, h, 1), o = orderQuad(q.map(p => [...p])), mx = o.reduce((s, p) => s + p[0], 0) / 4, my = o.reduce((s, p) => s + p[1], 0) / 4, at = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= w || y >= h ? null : g[y * w + x]; }, far = Math.max(6, Math.max(w, h) * 0.022);
  const off = (p, i) => { const a = b[i], c = b[(i + 1) % 4]; return Math.abs(cross(a, c, p)) / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1); };
  for (let i = 0; i < 4; i++) { const a = o[i], c = o[(i + 1) % 4], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; if (off(a, i) + off(c, i) < Math.min(w, h) * 0.03) continue; let nx = -(c[1] - a[1]) / L, ny = (c[0] - a[0]) / L; if (((a[0] + c[0]) / 2 - mx) * nx + ((a[1] + c[1]) / 2 - my) * ny < 0) { nx = -nx; ny = -ny; }
    const where = []; let n = 0, all = 0; for (let t = 0.04; t < 0.97; t += 0.02) { const x = a[0] + (c[0] - a[0]) * t, y = a[1] + (c[1] - a[1]) * t; let lo = 1e9, lr = 0; for (let r = -far * 0.5; r <= far * 0.5; r++) { const v = at(x + nx * r, y + ny * r); if (v != null && v < lo) { lo = v; lr = r; } } const I = Math.max(at(x - nx * far * 1.6, y - ny * far * 1.6) ?? 0, at(x - nx * far * 2.4, y - ny * far * 2.4) ?? 0); if (!I || lo > 1e8) continue; all++; where.push([t, lr, (at(x + nx * far * 2.4, y + ny * far * 2.4) ?? lo) - lo]); if (I - lo > 26) n++; }
    // (the bottom of the valley is one straight line; words that a wrong line runs through are not)
    if (all > 20 && n >= all * 0.95 && where.filter(e => e[2] > 9).length > all * 0.7) { const N = where.length, X = where.reduce((s, e) => s + e[0], 0) / N, Y = where.reduce((s, e) => s + e[1], 0) / N, k = where.reduce((s, e) => s + (e[0] - X) * (e[1] - Y), 0) / where.reduce((s, e) => s + (e[0] - X) ** 2, 0); if (Math.sqrt(where.reduce((s, e) => s + (e[1] - Y - k * (e[0] - X)) ** 2, 0) / N) < far * 0.2) return true; } }
  return false;
}
// a light sheet on something darker whose sides are bent: one solid shape with a clean, smooth outline; its corners are the four points of it that hold the most
// between them. (the sides themselves are followed later, curves.js)
export function quadBent(img) {
  const w = img.width, h = img.height, g = boxBlur(gray(img), w, h, 2), t = otsu(g), N = w * h, mask = new Uint8Array(N), lab = new Uint8Array(N), st = []; for (let i = 0; i < N; i++) mask[i] = g[i] > t ? 1 : 0;
  // the biggest light shape
  let best = null; for (let i0 = 0; i0 < N; i0++) { if (!mask[i0] || lab[i0]) continue; const px = [i0]; lab[i0] = 1; let rim = 0; for (let k = 0; k < px.length; k++) { const p = px[k], x = p % w; if (x === 0 || x === w - 1 || p < w || p >= N - w) rim++; if (x && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = 1; px.push(p - 1); } if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = 1; px.push(p + 1); } if (p >= w && mask[p - w] && !lab[p - w]) { lab[p - w] = 1; px.push(p - w); } if (p < N - w && mask[p + w] && !lab[p + w]) { lab[p + w] = 1; px.push(p + w); } } if (!best || px.length > best.px.length) best = { px, rim }; }
  if (!best || best.px.length < N * 0.1 || best.rim > (w + h) * 0.06) return null; // (running out of the picture: its outline is not all there)
  // filled (its print makes holes)
  const me = new Uint8Array(N); for (const p of best.px) me[p] = 1; const out = new Uint8Array(N), q = []; for (let x = 0; x < w; x++) for (const p of [x, N - w + x]) if (!me[p] && !out[p]) { out[p] = 1; q.push(p); } for (let y = 0; y < h; y++) for (const p of [y * w, y * w + w - 1]) if (!me[p] && !out[p]) { out[p] = 1; q.push(p); }
  while (q.length) { const p = q.pop(), x = p % w; if (x && !me[p - 1] && !out[p - 1]) { out[p - 1] = 1; q.push(p - 1); } if (x < w - 1 && !me[p + 1] && !out[p + 1]) { out[p + 1] = 1; q.push(p + 1); } if (p >= w && !me[p - w] && !out[p - w]) { out[p - w] = 1; q.push(p - w); } if (p < N - w && !me[p + w] && !out[p + w]) { out[p + w] = 1; q.push(p + w); } }
  let full = 0; const rim = []; for (let p = 0; p < N; p++) { if (out[p]) continue; full++; const x = p % w; if (x === 0 || x === w - 1 || p < w || p >= N - w || out[p - 1] || out[p + 1] || out[p - w] || out[p + w]) rim.push([x, (p - x) / w]); }
  const H0 = hull(rim); if (!H0 || H0.length < 4) return null; let H = H0; if (H.length > 72) { const s = H.length / 72; H = Array.from({ length: 72 }, (_, i) => H0[Math.floor(i * s)]); }
  const n = H.length, tri = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; let top = 0, Q = null; for (let i = 0; i < n; i++) for (let k = i + 2; k < n; k++) { let a = 0, A = -1, b = 0, B = -1; for (let j = i + 1; j < k; j++) { const v = tri(H[i], H[j], H[k]); if (v > a) { a = v; A = j; } } for (let j = k + 1; j < n + i; j++) { const v = tri(H[i], H[j % n], H[k]); if (v > b) { b = v; B = j % n; } } if (A >= 0 && B >= 0 && a + b > top) { top = a + b; Q = [H[i], H[A], H[k], H[B]]; } }
  if (!Q || top < N * 0.12 || full / top > 1.14 || full / top < 0.9) return null; const o = orderQuad(Q.map(p => [...p])); for (let i = 0; i < 4; i++) if (cross(o[i], o[(i + 1) % 4], o[(i + 2) % 4]) <= 0) return null;
  const sd = o.map((p, i) => Math.hypot(o[(i + 1) % 4][0] - p[0], o[(i + 1) % 4][1] - p[1])); if (Math.min(sd[0], sd[2]) / Math.max(sd[0], sd[2]) < 0.6 || Math.min(sd[1], sd[3]) / Math.max(sd[1], sd[3]) < 0.6) return null;
  // each side: its outline runs along it from corner to corner, bent one way or the other but smoothly, and is a clear step from light to dark
  let bent = 0; const mx = o.reduce((s, p) => s + p[0], 0) / 4, my = o.reduce((s, p) => s + p[1], 0) / 4; for (let i = 0; i < 4; i++) { const a = o[i], b = o[(i + 1) % 4], L = sd[i], ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let nx = -uy, ny = ux; if (((a[0] + b[0]) / 2 - mx) * nx + ((a[1] + b[1]) / 2 - my) * ny < 0) { nx = -nx; ny = -ny; }
    const K = 40, d = new Float32Array(K).fill(NaN); for (const [x, y] of rim) { const u = (x - a[0]) * ux + (y - a[1]) * uy, v = (x - a[0]) * nx + (y - a[1]) * ny, s = Math.floor(u / L * K); if (s < 0 || s >= K || Math.abs(v) > L * 0.16 || Math.abs(v) > Math.min(w, h) * 0.12) continue; if (!(Math.abs(d[s]) > Math.abs(v) && d[s] > v)) d[s] = Number.isNaN(d[s]) ? v : Math.max(d[s], v); }
    { const v = [...d].filter(x => !Number.isNaN(x)).sort((p, q) => p - q); if (v.length) bent = Math.max(bent, Math.abs(v[Math.floor(v.length * 0.8)]) / L, Math.abs(v[Math.floor(v.length * 0.2)]) / L); }
    let have = 0, rough = 0, step = 0; for (let s = 0; s < K; s++) { if (Number.isNaN(d[s])) continue; have++; if (s && !Number.isNaN(d[s - 1]) && Math.abs(d[s] - d[s - 1]) > Math.max(3, L / K * 0.5)) rough++; const u = (s + 0.5) / K * L, at = (r) => { const x = Math.round(a[0] + ux * u + nx * r), y = Math.round(a[1] + uy * u + ny * r); return x < 0 || y < 0 || x >= w || y >= h ? null : g[y * w + x]; }, I = at(d[s] - 5), O = at(d[s] + 6); if (I == null || O == null || I - O > 24) step++; }
    if (have < K * 0.9 || rough > K * 0.1 || step < K * 0.85) return null; }
  o.bent = bent; return o;
}
function quadStraight(img, faint = true, min = 0.12) {
  if (min < 0.12) return quadByLight(img, faint, min); // (a card: its own rules)
  // (3.1.8) A shadow lying across the page, or the facing page of a notebook, is as strong a step in brightness as the page's own edge.
  // The four straight lines that meet as a page and run its whole length are not misled: they come first, if there are any.
  const lines = quadByEdges(img), round = lines && paperRound(img, lines) >= 3; if (lines && !round) return lines;
  const light = quadByLight(img, false, min); if (!lines) return light; if (!light) { if (!faint) return null; lines.faint = true; return lines; }
  const w = img.width, h = img.height, in_ = (p, q) => { for (let i = 0; i < 4; i++) if (cross(q[i], q[(i + 1) % 4], p) < -Math.max(w, h) * 2) return false; return true; };
  if (lines.every(p => in_(p, light)) && area(lines) < area(light) * 0.97) return light; // (a table or a frame printed on the page: paper all round it)
  return lines;
}
// how many of a shape's sides have the same paper, as light, right outside them
const tone = (d, o) => { const s = d[o] + d[o + 1] + d[o + 2]; return [d[o] / (s || 1), d[o + 2] / (s || 1), s / 3]; };
function besideOf(img, q, i, off) { // the middle colour of a strip along side i, off pixels out of the shape (minus: inside)
  const w = img.width, h = img.height, a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, r = [], u = [], l = []; // (corners clockwise: this points out)
  for (let t = 0.06; t <= 0.945; t += 0.02) { const x = Math.round(a[0] + (b[0] - a[0]) * t + nx * off), y = Math.round(a[1] + (b[1] - a[1]) * t + ny * off); if (x < 0 || y < 0 || x >= w || y >= h) continue; const c = tone(img.data, (y * w + x) * 4); r.push(c[0]); u.push(c[1]); l.push(c[2]); }
  if (r.length < 15) return null; const m = (v) => v.sort((p, s) => p - s)[v.length >> 1]; return [m(r), m(u), m(l)];
}
const sameTint = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.03;
function paperRound(img, q) { let n = 0; for (let i = 0; i < 4; i++) { const o = besideOf(img, q, i, 6), p = besideOf(img, q, i, -6); if (o && p && sameTint(o, p) && o[2] > p[2] * 0.9) n++; } return n; }
// right inside every side lies the paper of the page's middle (a line in the grain of a wooden table is no edge of it)
function paperInside(img, q) {
  const w = img.width, h = img.height, r = [], u = [], l = []; for (let i = 2; i <= 8; i++) for (let j = 2; j <= 8; j++) { const a = [q[0][0] + (q[1][0] - q[0][0]) * i / 10, q[0][1] + (q[1][1] - q[0][1]) * i / 10], b = [q[3][0] + (q[2][0] - q[3][0]) * i / 10, q[3][1] + (q[2][1] - q[3][1]) * i / 10], x = clamp(Math.round(a[0] + (b[0] - a[0]) * j / 10), 0, w - 1), y = clamp(Math.round(a[1] + (b[1] - a[1]) * j / 10), 0, h - 1), c = tone(img.data, (y * w + x) * 4); r.push(c[0]); u.push(c[1]); l.push(c[2]); }
  const m = (v) => v.sort((p, s) => p - s)[v.length >> 1], mid = [m(r), m(u), m(l)]; if (mid[2] < 60) return true; // (a dark page: no tint to go by)
  let other = 0; for (let i = 0; i < 4; i++) { const s = besideOf(img, q, i, -5); if (!s || sameTint(s, mid) && s[2] > mid[2] * 0.45) continue;
    // (a printed heading or foot in a colour, right to the edge: not the paper's tint, but not what the page lies on either, 3.14.0)
    const o = besideOf(img, q, i, 7); if (!o || ++other > 2 || Math.abs(s[2] - o[2]) < 14 && Math.hypot(s[0] - o[0], s[1] - o[1]) < 0.045) return false; }
  return true;
}
function quadByLight(img, faint = true, min = 0.12) {
  const w = img.width, h = img.height, g = boxBlur(gray(img), w, h, 2), t = otsu(g);
  // first split: paper vs. background; if that lumps a light table in with the page, split again among the bright pixels
  const q1 = quadAt(g, w, h, t, min); if (q1) return q1;
  const bright = g.filter(v => v > t);
  if (bright.length >= 100) { const t2 = otsu(bright); if (t2 > t + 8) { const q2 = quadAt(g, w, h, t2, min); if (q2) return q2; } }
  // a page or card about as light as what it lies on (a red card on a grey desk, 2.44.9): how far each pixel's colour is
  // from the colour around the frame's edge
  const q = quadByColour(img, min) || quadByTint(img, min); if (q || !faint) return q;
  const f = quadByEdges(img); if (f) f.faint = true; return f;
}
// an ID card (3.1.6): held further away it fills far less of the picture than a page does – looked for down to a fiftieth of it, and
// then taken only when it has a card's shape (85.6 × 54 mm, some slant allowed)
export const MIN_CARD = 0.02;
const cardShaped = (q) => { const s = q.map((p, i) => Math.hypot(q[(i + 1) % 4][0] - p[0], q[(i + 1) % 4][1] - p[1])), near = (a, b) => Math.min(a, b) / Math.max(a, b) > 0.72, r = (s[0] + s[2]) / (s[1] + s[3]), long = Math.max(r, 1 / r); return near(s[0], s[2]) && near(s[1], s[3]) && long > 1.25 && long < 2.05; };
const cardOff = (q) => { const s = q.map((p, i) => Math.hypot(q[(i + 1) % 4][0] - p[0], q[(i + 1) % 4][1] - p[1])), r = (s[0] + s[2]) / (s[1] + s[3]); return Math.abs(Math.log(Math.max(r, 1 / r) / 1.585)) + 0.5 * (Math.abs(Math.log(s[0] / s[2])) + Math.abs(Math.log(s[1] / s[3]))); }; // (how far from a card's shape)
// (by its tint first: a shadow lying across the card and the rug is the stronger edge in brightness, and was taken for the card – 3.1.7)
export function detectCard(img, faint = true) {
  // (3.3.1) the portrait printed on a card has a card's shape too, and can be the stronger colour: a true card shape all round what was found is the card
  const q = cardIn(img, faint), holds = (o, p) => o.every((a, i) => cross(a, o[(i + 1) % 4], p) >= -300);
  if (q && area(q) > img.width * img.height * 0.3) return q;
  for (const even of [true, false]) for (const o of quadByTint(img, MIN_CARD, even, true) || []) if (cardShaped(o) && cardOff(o) < 0.1 && (!q || area(o) > area(q) * 1.6 && q.every(p => holds(o, p)))) return o;
  return q;
}
function cardIn(img, faint) {
  const seen = []; for (const even of [true, false]) { const q = quadByTint(img, MIN_CARD, even); if (q && cardShaped(q)) { if (cardOff(q) < 0.1) return q; seen.push(q); } }
  { const q = detectQuad(img, false, MIN_CARD); if (q && cardShaped(q)) seen.push(q); }
  const nearest = () => seen.reduce((b, q) => cardOff(q) < cardOff(b) - 0.03 ? q : b);
  // (nothing yet, or something not quite a card – a part in the ground's own colour left out: its faint outline is looked for too)
  if (faint && (!seen.length || cardOff(nearest()) > 0.11)) { const f = quadByEdges(img, true); if (f && cardShaped(f)) { f.faint = true; seen.push(f); } }
  return seen.length ? nearest() : null; // (the one nearest a card's shape)
}
// A card's corners to the pixel (3.1.7). Brightness misleads on a rough rug with a shadow over it: each side is laid where the colour
// itself – brightness left out – changes from the card's to the ground's: of all lines near the side, the one that best parts the two.
export function refineCard(img, q0) {
  const q = orderQuad(q0), bright = refineQuad(img, q), plain = cardOff(bright) > cardOff(q) + 0.02 ? q : bright, w = img.width, h = img.height, d = img.data, side = (i) => Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]);
  const R = Math.round(clamp(Math.max(side(0), side(1)) * 0.065, 8, 80)), N = 2 * R + 1, T = 72, mx = q.reduce((s, p) => s + p[0], 0) / 4, my = q.reduce((s, p) => s + p[1], 0) / 4, lines = [];
  const med = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], L = side(i), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L; let nx = -ty, ny = tx; if (((a[0] + b[0]) / 2 - mx) * nx + ((a[1] + b[1]) / 2 - my) * ny < 0) { nx = -nx; ny = -ny; }
    const along = (t) => 0.09 + 0.82 * t / (T - 1), U = new Float32Array(T * N), W = new Float32Array(T * N), hw = Math.max(2, L * 0.82 / T / 2);
    for (let t = 0; t < T; t++) for (let s = 0; s < N; s++) { // each spot averaged a little way along the side: the rug's grain goes, the edge stays
      let r = 0, g = 0, bl = 0, n = 0; for (let e = -hw; e <= hw; e += 1.5) { const x = Math.round(a[0] + tx * (L * along(t) + e) + nx * (s - R)), y = Math.round(a[1] + ty * (L * along(t) + e) + ny * (s - R)); if (x < 0 || y < 0 || x >= w || y >= h) continue; const o = (y * w + x) * 4; r += d[o]; g += d[o + 1]; bl += d[o + 2]; n++; }
      const sum = r + g + bl; if (n < 3 || sum < n * 45) { U[t * N + s] = NaN; continue; } U[t * N + s] = r / sum; W[t * N + s] = bl / sum;
    }
    const pick = (A, s0, s1) => { const v = []; for (let t = 0; t < T; t++) for (let s = s0; s < s1; s++) { const x = A[t * N + s]; if (!Number.isNaN(x) && !Number.isNaN(U[t * N + s])) v.push(x); } return v; };
    const out = pick(U, Math.round(N * 0.82), N); if (out.length < T * 2) return plain; // (the card runs out of the picture there)
    const gu = med(out), gw = med(pick(W, Math.round(N * 0.82), N)), far = (o) => Math.hypot(U[o] - gu, W[o] - gw), all = (s0, s1) => { const v = []; for (let t = 0; t < T; t++) for (let s = s0; s < s1; s++) { const x = far(t * N + s); if (!Number.isNaN(x)) v.push(x); } return v; };
    const lo = med(all(Math.round(N * 0.82), N)), hi = med(all(0, Math.round(N * 0.22))); if (hi < 0.012 || hi < lo * 2.2) return plain; // (the same colour on both sides: the edge is left to brightness)
    const th = (lo + hi) / 2, C = new Float32Array(T * (N + 1)); // C[t][k]: how well the first k steps are card and the rest ground
    for (let t = 0; t < T; t++) { const v = (s) => { const x = far(t * N + s); return Number.isNaN(x) ? 0 : clamp((x - th) / (hi - lo), -0.5, 0.5); }; let c = 0; for (let s = 0; s < N; s++) c -= v(s); C[t * (N + 1)] = c; for (let s = 0; s < N; s++) C[t * (N + 1) + s + 1] = c += 2 * v(s); }
    let best = null; const sc = (k0, k1) => { let m = 0; for (let t = 0; t < T; t++) { const k = clamp(k0 + (k1 - k0) * t / (T - 1), 0, N), f = Math.floor(k), o = t * (N + 1) + f; m += C[o] + (f < N ? (C[o + 1] - C[o]) * (k - f) : 0); } return m; };
    const seek = (c0, c1, r, st) => { const K0 = c0, K1 = c1; for (let x = -r; x <= r; x += st) for (let y = -r; y <= r; y += st) { const k0 = K0 + x, k1 = K1 + y; if (k0 < 1 || k1 < 1 || k0 > N - 1 || k1 > N - 1) continue; const m = sc(k0, k1); if (!best || m > best.m) best = { m, k0, k1 }; } };
    seek(N / 2, N / 2, N / 2, 3); if (!best) return plain; seek(best.k0, best.k1, 3, 1); seek(best.k0, best.k1, 1, 0.25);
    if (best.m < T * N * 0.5 * 0.45) return plain; // (no clear parting)
    const P = (t, k) => [a[0] + tx * L * along(t) + nx * (k - 0.5 - R), a[1] + ty * L * along(t) + ny * (k - 0.5 - R)]; lines.push([P(0, best.k0), P(T - 1, best.k1)]);
  }
  const res = [];
  for (let i = 0; i < 4; i++) { const [a, b] = lines[(i + 3) % 4], [c, e] = lines[i], x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = e[0] - c[0], y2 = e[1] - c[1], den = x1 * y2 - y1 * x2; if (Math.abs(den) < 1e-6) return plain; const k = ((c[0] - a[0]) * y2 - (c[1] - a[1]) * x2) / den; res.push([a[0] + x1 * k, a[1] + y1 * k]); }
  return cardShaped(res) ? res : plain;
}
// a white page on a white desk (3.1.4): nothing to tell them apart by brightness or tint, but the page's outline is still there –
// a hair of shadow, a faint step. Straight faint lines are gathered over the whole picture (each edge point votes for its line), and
// the four that meet as a page, are there along most of their length and stop at the corners are taken.
export function quadByEdges(img, any) { // any: not only paper (a card)
  const w = img.width, h = img.height, g = boxBlur(boxBlur(gray(img), w, h, 1), w, h, 1), n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n), some = [];
  const hue = any ? null : new Float32Array(n); if (hue) for (let i = 0, o = 0; i < n; i++, o += 4) hue[i] = (img.data[o] - img.data[o + 2]) * 0.7; const c2 = hue && boxBlur(boxBlur(hue, w, h, 1), w, h, 1); // (red against blue: a teal heading on a grey table is as light as the table, 3.14.0. Not for a card: its own print has many)
  for (const g1 of c2 ? [g, c2] : [g]) for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x, a = (g1[i + 1] - g1[i - 1]) * 2 + g1[i + 1 - w] - g1[i - 1 - w] + g1[i + 1 + w] - g1[i - 1 + w], b = (g1[i + w] - g1[i - w]) * 2 + g1[i + w - 1] - g1[i - w - 1] + g1[i + w + 1] - g1[i - w + 1], m = a * a + b * b; if (m > mag[i]) { gx[i] = a / 4; gy[i] = b / 4; mag[i] = m; } }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x, m = mag[i] = Math.sqrt(mag[i]) / 4; if (!(i % 7)) some.push(m); }
  some.sort((a, b) => a - b); const t = Math.max(0.9, some[some.length >> 1] * 2.2);
  const NT = 120, off = Math.ceil(Math.hypot(w, h)), NR = off + 1, acc = new Float32Array(NT * NR), cs = [], sn = [], ori = new Int16Array(n).fill(-1); // (rho in steps of 2 px, −off…off)
  for (let k = 0; k < NT; k++) { cs.push(Math.cos(k * Math.PI / NT)); sn.push(Math.sin(k * Math.PI / NT)); }
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
    const i = y * w + x, m = mag[i]; if (m < t) continue;
    const ux = gx[i] / m, uy = gy[i] / m, j = Math.round(uy) * w + Math.round(ux); if (mag[i + j] > m || mag[i - j] >= m) continue; // (the ridge of the edge only)
    let a = Math.atan2(uy, ux); if (a < 0) a += Math.PI; const k0 = Math.round(a / Math.PI * NT) % NT; ori[i] = k0;
    const v = Math.min(1, m / (t * 2.5)) * 0.5 + 0.5; for (let d = -2; d <= 2; d++) { const k = (k0 + d + NT) % NT, r = Math.round((x * cs[k] + y * sn[k] + off) / 2); acc[k * NR + r] += v; }
  }
  const at = (k, r) => r < 0 || r >= NR ? 0 : acc[k * NR + r], need = Math.min(w, h) * 0.16, peaks = [];
  for (let k = 0; k < NT; k++) for (let r = 1; r < NR - 1; r++) { const v = at(k, r) + 0.5 * (at(k, r - 1) + at(k, r + 1)); if (v > need) peaks.push([v, k, r * 2 - off]); }
  peaks.sort((a, b) => b[0] - a[0]); const L = [], share = [0, 0]; // (up to 14 lines near level and 14 near upright: rows of text must not crowd the sides out)
  for (const [v, k, r] of peaks) { const up = k < NT / 4 || k >= NT * 3 / 4 ? 1 : 0; if (share[up] >= 20) continue; if (L.some(q => { let dk = Math.abs(q.k - k), rr = r; if (dk > NT / 2) { dk = NT - dk; rr = -r; } return dk <= 5 && Math.abs(q.r - rr) < 9; })) continue; L.push({ v, k, r, c: cs[k], s: sn[k] }); share[up]++; }
  if (L.length < 4) return null;
  // each line laid exactly through its own edge points (a degree off runs several pixels astray along a side)
  const ep = []; for (let i = 0; i < n; i++) if (ori[i] >= 0) ep.push(i);
  for (const l of L) for (let it = 0; it < 2; it++) {
    let m = 0, sx = 0, sy = 0; const on = []; for (const i of ep) { const x = i % w, y = (i - x) / w; if (Math.abs(x * l.c + y * l.s - l.r) > (it ? 2 : 4)) continue; let dk = Math.abs(ori[i] - l.k); if (dk > NT / 2) dk = NT - dk; if (dk > 5) continue; on.push(x, y); m++; sx += x; sy += y; }
    if (m < 12) break; sx /= m; sy /= m; let xx = 0, yy = 0, xy = 0; for (let q = 0; q < on.length; q += 2) { const a = on[q] - sx, b = on[q + 1] - sy; xx += a * a; yy += b * b; xy += a * b; }
    const th = 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2; let c = Math.cos(th), s = Math.sin(th); if (c * l.c + s * l.s < 0) { c = -c; s = -s; } if (c * l.c + s * l.s < 0.985) break; l.c = c; l.s = s; l.r = sx * c + sy * s;
  }
  const meet = (a, b) => { const d = a.c * b.s - a.s * b.c; return Math.abs(d) < 0.5 ? null : [(a.r * b.s - b.r * a.s) / d, (a.c * b.r - b.c * a.r) / d]; };
  const hitAt = (l, x, y) => { for (let d = -2; d <= 2; d++) { const X = Math.round(x + l.c * d), Y = Math.round(y + l.s * d); if (X < 3 || Y < 3 || X > w - 4 || Y > h - 4) continue; const o = ori[Y * w + X]; if (o < 0) continue; let dk = Math.abs(o - l.k); if (dk > NT / 2) dk = NT - dk; if (dk <= 10) return 1; } return 0; };
  const inside = (p) => p[0] > -w * 0.12 && p[1] > -h * 0.12 && p[0] < w * 1.12 && p[1] < h * 1.12; // (a corner a little outside the picture, 3.14.0: with 1% the true outline was not even looked at, and a line of print was taken for the page's end)
  // how much of a side is there between two corners, and how much of the line goes on past them
  const K = L.length, memo = [], cut = [], corner = (a, b) => { const k = a * K + b; let p = cut[k]; if (p === undefined) { p = meet(L[a], L[b]); if (p && !inside(p)) p = null; cut[k] = cut[b * K + a] = p; } return p; };
  const side = (li, from, to) => { const key = (li * K + from) * K + to; let m = memo[key]; if (m) return m; const l = L[li], a = corner(li, from), b = corner(li, to), len = Math.hypot(b[0] - a[0], b[1] - a[1]), N = Math.max(12, Math.min(60, Math.round(len / 4))); let s = 0, third = [0, 0, 0], of = [0, 0, 0]; for (let i = 0; i < N; i++) { const f = (i + 0.5) / N, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, j = Math.floor(f * 3); if (x < 3 || y < 3 || x > w - 4 || y > h - 4) continue; const q = hitAt(l, x, y); s += q; third[j] += q; of[j]++; }
    // (a side that leaves the picture: what lies outside is neither there nor missing, but what is seen of it has to be there nearly all along, 3.14.0)
    const all = of[0] + of[1] + of[2], out = 1 - all / N, low = Math.min(...third.map((v, j) => of[j] > 1 ? v / of[j] : 1)), there = out < 0.1 ? s / N : s >= all * 0.8 && low >= 0.5 ? s / N + out * 0.6 : 0;
    let ex = 0, en = 0; const past = []; for (const [p, q] of [[a, b], [b, a]]) { let n = 0, on = 0, m4 = 0, on4 = 0; for (let i = 2; i <= 9; i++) { const f = -i * 0.02 * 1.2, x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f; if (x < 4 || y < 4 || x > w - 5 || y > h - 5) continue; const hit = hitAt(l, x, y); n++; on += hit; if (i < 6) { m4++; on4 += hit; } } en += n; ex += on; past.push(m4 > 2 ? on4 / m4 : 0); }
    return memo[key] = { s: there, low, ex: en ? ex / en : 0, past }; };
  const par = []; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { let dk = Math.abs(L[i].k - L[j].k), r2 = L[j].r; if (dk > NT / 2) { dk = NT - dk; r2 = -r2; } if (dk <= 16 && Math.abs(L[i].r - r2) > Math.min(w, h) * 0.22) par.push([i, j]); }
  // (the paper darkens towards this side: a notebook's spine, where the facing page's sides run on in the page's own – that is the page's end)
  const valley = (P, i) => { const o = orderQuad(P), j = o.findIndex((p, k) => [p, o[(k + 1) % 4]].every(z => z === P[i] || z === P[(i + 1) % 4])), a = j < 0 ? null : besideOf(img, o, j, -5), b = a && besideOf(img, o, j, -22); return !!b && a[2] < b[2] * 0.9; };
  let best = null;
  for (let p = 0; p < par.length; p++) for (let q = p + 1; q < par.length; q++) {
    const [a, b] = par[p], [c, d] = par[q]; if (a === c || a === d || b === c || b === d) continue;
    let dk = Math.abs(L[a].k - L[c].k); if (dk > NT / 2) dk = NT - dk; if (dk < NT * 0.36) continue; // (the two pairs cross at 65° or more)
    const p0 = corner(a, c), p1 = p0 && corner(a, d), p2 = p1 && corner(b, d), p3 = p2 && corner(b, c); if (!p3) continue; const P = [p0, p1, p2, p3];
    const ar = area(P) / (w * h); if (ar < 0.14 || ar > 0.97) continue; if (best && ar * 1.0 <= best.score) continue;
    const no = (x) => x.s < 0.5 || x.low < 0.25, s0 = side(a, c, d); if (no(s0)) continue; const s1 = side(d, a, b); if (no(s1)) continue; const s2 = side(b, d, c); if (no(s2)) continue; const s3 = side(c, b, a); if (no(s3)) continue;
    const S = [s0, s1, s2, s3], mean = (s0.s + s1.s + s2.s + s3.s) / 4, ex = (s0.ex + s1.ex + s2.ex + s3.ex) / 4; if (mean < 0.66 || ex > 0.45) continue;
    const thro = any ? 0 : S.filter((x, i) => S[(i + 3) % 4].past[1] > 0.6 && S[(i + 1) % 4].past[0] > 0.6 && !valley(P, i)).length; // (both sides beside it run on past it: a line of print or the edge of a marker across the page, not its end, 3.14.0)
    const score = ar * mean * (1 - 0.6 * ex) * 0.6 ** thro; if (best && score <= best.score) continue; const o = orderQuad(P), sc = any ? score : score * 0.92 ** paperRound(img, o); // (a side with more of the same paper right outside it is a line printed on the page)
    if ((!best || sc > best.score) && (any || paperInside(img, o))) best = { score: sc, P, mean, ex, thro };
  }
  // three sides seen, the fourth without any shadow (the light comes from there): it is where the two sides beside it stop
  if (!best) for (const [a, b] of par) for (let c = 0; c < L.length; c++) {
    if (c === a || c === b) continue; let dk = Math.abs(L[a].k - L[c].k); if (dk > NT / 2) dk = NT - dk; if (dk < NT * 0.36) continue;
    const A = corner(a, c), B = corner(b, c); if (!A || !B) continue;
    const base = side(c, a, b); if (base.s < 0.75 || base.low < 0.4 || base.ex > 0.35) continue;
    const end = (l, p, dir) => { let last = 0, hits = 0, N = 0; for (let d = 4; d < off; d += 3) { const x = p[0] - l.s * dir * d, y = p[1] + l.c * dir * d; if (x < 4 || y < 4 || x > w - 5 || y > h - 5) return null; if (hitAt(l, x, y)) { last = d; hits++; } N++; if (d - last > 30) break; } return last > Math.max(w, h) * 0.2 && hits / Math.max(1, last / 3) > 0.7 ? [p[0] - l.s * dir * last, p[1] + l.c * dir * last] : null; };
    for (const dir of [1, -1]) {
      const same = L[a].c * L[b].c + L[a].s * L[b].s >= 0 ? dir : -dir, E = end(L[a], A, dir), F = E && end(L[b], B, same); if (!F) continue;
      const ux = F[0] - E[0], uy = F[1] - E[1], vx = B[0] - A[0], vy = B[1] - A[1], cosv = (ux * vx + uy * vy) / Math.hypot(ux, uy) / Math.hypot(vx, vy); if (cosv < 0.975) continue; // (the missing side runs about level with the one across from it)
      const P = [A, B, F, E], ar = area(P) / (w * h); if (ar < 0.16 || ar > 0.95) continue; const score = ar * base.s * (1 - 0.6 * base.ex); if (!best || score > best.score) best = { score, P };
    }
  }
  if (best?.thro && !any) best = null; // (nothing better than a page that ends at a line of print: the whole picture is kept, rather than a page cut through, 3.14.0)
  if (!best) return null;
  const o = orderQuad(best.P); for (let i = 0; i < 4; i++) if (cross(o[i], o[(i + 1) % 4], o[(i + 2) % 4]) <= 0) return null;
  return o;
}
// a card on something rough and just as light (an ID card on carpet, 3.1.4): brightness says nothing there – its grain drowns the
// edge – but the tint does: how far each spot's colour, brightness left out, is from the colour around the frame's edge
function quadByTint(img, min, even, all) { // (all: what each split finds, not the first)
  // even: the light divided out (a shadow over half of it: the tint there is weaker, not another one)
  const w = img.width, h = img.height, d = img.data, n = w * h, U = new Float32Array(n), V = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) { const y = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]; const m = even ? 150 / Math.max(40, y) : 1; U[i] = (d[k + 2] - y) * m; V[i] = (d[k] - y) * m; }
  const r = Math.max(2, Math.round(Math.max(w, h) / 130)), u = boxBlur(U, w, h, r), v = boxBlur(V, w, h, r), us = [], vs = [];
  for (let x = 0; x < w; x += 2) for (const y of [1, h - 2]) { us.push(u[y * w + x]); vs.push(v[y * w + x]); }
  for (let y = 0; y < h; y += 2) for (const x of [1, w - 2]) { us.push(u[y * w + x]); vs.push(v[y * w + x]); }
  const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; }, mu = med(us), mv = med(vs), g = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) g[i] = Math.min(255, 5 * Math.hypot(u[i] - mu, v[i] - mv));
  const t = otsu(g); if (t < 25) return null;
  if (all) return [t, t * 0.75, t * 0.55, t * 0.4].map(th => quadAt(g, w, h, th, min, true)).filter(Boolean);
  for (const th of [t, t * 0.75, t * 0.55]) { const q = quadAt(g, w, h, th, min); if (q) return q; }
  return null;
}
function quadByColour(img, min) {
  const w = img.width, h = img.height, d = img.data, rs = [], gs = [], bs = [];
  for (let x = 0; x < w; x += 2) for (const y of [0, 1, h - 2, h - 1]) { const k = (y * w + x) * 4; rs.push(d[k]); gs.push(d[k + 1]); bs.push(d[k + 2]); }
  for (let y = 0; y < h; y += 2) for (const x of [0, 1, w - 2, w - 1]) { const k = (y * w + x) * 4; rs.push(d[k]); gs.push(d[k + 1]); bs.push(d[k + 2]); }
  const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; }, R = med(rs), G = med(gs), B = med(bs);
  const dist = new Uint8ClampedArray(w * h);
  for (let i = 0, k = 0; i < w * h; i++, k += 4) dist[i] = Math.min(255, Math.hypot(d[k] - R, d[k + 1] - G, d[k + 2] - B));
  const g = boxBlur(dist, w, h, 2), t = otsu(g); if (t < 25) return null; // (nothing stands out from the background)
  // (the split may fall inside the thing – between a card's colour and its white print: then anything clearly unlike
  //  the background counts)
  for (const th of [t, 60, 35]) { const q = quadAt(g, w, h, th, min); if (q) return q; }
  return null;
}
function quadAt(g, w, h, t, min = 0.12, round) {
  const mask = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) mask[i] = g[i] > t ? 1 : 0;
  const lab = new Int32Array(w * h), stack = []; let best = null;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || lab[i]) continue;
    const id = i + 1; let n = 0, edge = 0, cxs = 0, cys = 0; const border = []; stack.push(i); lab[i] = id;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w; n++; cxs += x; cys += y;
      let isB = x === 0 || y === 0 || x === w - 1 || y === h - 1; if (isB) edge++;
      for (const q of [p - 1, p + 1, p - w, p + w]) { if (q < 0 || q >= mask.length || (q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue; if (!mask[q]) { isB = true; continue; } if (!lab[q]) { lab[q] = id; stack.push(q); } }
      if (isB) border.push([x, y]);
    }
    // prefer big regions near the middle that don't hug the whole frame border
    const cx = cxs / n / w - 0.5, cy = cys / n / h - 0.5, score = n * (1 - Math.min(0.8, Math.hypot(cx, cy))) * (edge > (w + h) * 1.2 ? 0.3 : 1);
    if (!best || score > best.score) best = { score, n, border };
  }
  if (!best || best.n < w * h * min) return null;
  const q = bestQuad(hull(best.border)); if (!q) return null;
  const a = area(q); if (a < w * h * min || a > w * h * 0.995) return null;
  // a page is a solid bright shape (its text makes holes, which count as page); scattered bright bits are not
  const outside = new Uint8Array(w * h), st2 = [];
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = y * w + x; if (!mask[i] && !outside[i]) { outside[i] = 1; st2.push(i); } }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = y * w + x; if (!mask[i] && !outside[i]) { outside[i] = 1; st2.push(i); } }
  while (st2.length) { const p = st2.pop(), x = p % w; for (const q of [p - 1, p + 1, p - w, p + w]) { if (q < 0 || q >= mask.length || (q === p - 1 && x === 0) || (q === p + 1 && x === w - 1) || mask[q] || outside[q]) continue; outside[q] = 1; st2.push(q); } }
  let holes = 0; for (let i = 0; i < mask.length; i++) if (!mask[i] && !outside[i]) holes++;
  if ((best.n + holes) / a < 0.8) return null;
  const o = orderQuad(q);
  for (let i = 0; i < 4; i++) if (cross(o[i], o[(i + 1) % 4], o[(i + 2) % 4]) <= 0) return null; // must be convex, clockwise
  // a real page has a clean outline: along each side, just inside is brighter than just outside nearly everywhere
  const at = (x, y) => g[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)];
  const mx = o.reduce((s, p) => s + p[0], 0) / 4, my = o.reduce((s, p) => s + p[1], 0) / 4;
  let checked = 0;
  for (let i = 0; i < 4; i++) {
    const a = o[i], b = o[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
    if (((a[0] + b[0]) / 2 - mx) * nx + ((a[1] + b[1]) / 2 - my) * ny < 0) { nx = -nx; ny = -ny; } // point away from the page's centre
    const d = round ? 3 + L * 0.013 : 3; let n = 0, pass = 0; // (round: a card's round corners – the four found points lie a little inside its sides, 3.3.1)
    for (let t = 0.1; t <= 0.9; t += 0.04) { const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t, ox = px + nx * d, oy = py + ny * d; if (ox < 1 || oy < 1 || ox > w - 2 || oy > h - 2) continue; n++; if (at(px - nx * d, py - ny * d) - at(ox, oy) > 12) pass++; }
    if (n >= 8) { checked++; if (pass / n < 0.75) return null; }
  }
  return checked >= 2 ? o : null;
}
// Sharpen the corners on a larger copy: for each side, find the paper's own edge across it at many points, fit a
// straight line through them (dropping outliers), and take the corners where neighbouring side lines meet.
// The paper's edge is the OUTERMOST strong step from lighter (inside) to darker (outside): a dark band, box or table
// printed near the edge gives a stronger step, but it lies inside the paper's border and steps the other way at its top.
// (A page darker than what it lies on falls back to the strongest step either way.)
export function refineQuad(img, q, why) {
  const out = refineStrong(img, q, why); return out === q ? refineFaint(img, q) : out;
}
// the same for an outline too faint for that (a white page on white): along each side the picture is averaged a little way along the
// edge, which brings the step out of the grain; the strongest step from page to shadow is the edge
function refineFaint(img, q) {
  const w = img.width, h = img.height, g = gray(img), R = Math.max(8, Math.round(Math.max(w, h) / 90)), lines = [], mx = q.reduce((s, p) => s + p[0], 0) / 4, my = q.reduce((s, p) => s + p[1], 0) / 4;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L; let nx = -ty, ny = tx; if (((a[0] + b[0]) / 2 - mx) * nx + ((a[1] + b[1]) / 2 - my) * ny < 0) { nx = -nx; ny = -ny; }
    let pts = [];
    for (let k = 0; k < 44; k++) {
      const f = 0.04 + 0.92 * k / 43, px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f, prof = [];
      for (let s = -R - 3; s <= R + 3; s++) { let v = 0, n = 0; for (let t = -9; t <= 9; t += 1.5) { const x = Math.round(px + nx * s + tx * t), y = Math.round(py + ny * s + ty * t); if (x < 0 || y < 0 || x >= w || y >= h) continue; v += g[y * w + x]; n++; } prof.push(n > 6 ? v / n : NaN); }
      let bv = 0.8, bs = null; for (let j = 3; j < prof.length - 3; j++) { const d = (prof[j - 1] + prof[j - 2] + prof[j - 3] - prof[j + 1] - prof[j + 2] - prof[j + 3]) / 3; if (d > bv) { bv = d; bs = j - R - 3; } }
      if (bs != null) pts.push([px + nx * bs, py + ny * bs]);
    }
    if (pts.length < 14) return q;
    let fit = null;
    for (let it = 0; it < 5; it++) {
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length; let xx = 0, yy = 0, xy = 0; for (const [x, y] of pts) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); }
      const ang = 0.5 * Math.atan2(2 * xy, xx - yy); fit = { p: [cx, cy], d: [Math.cos(ang), Math.sin(ang)] };
      const off = pts.map((p) => Math.abs((p[0] - cx) * -fit.d[1] + (p[1] - cy) * fit.d[0])), lim = Math.max(1.2, [...off].sort((m, n) => m - n)[off.length >> 1] * 2.2), keep = pts.filter((_, j) => off[j] <= lim); if (keep.length === pts.length || keep.length < 10) break; pts = keep;
    }
    lines.push(fit);
  }
  const out = []; for (let i = 0; i < 4; i++) { const u = lines[(i + 3) % 4], v = lines[i], den = u.d[0] * v.d[1] - u.d[1] * v.d[0]; if (Math.abs(den) < 0.2) return q; const t = ((v.p[0] - u.p[0]) * v.d[1] - (v.p[1] - u.p[1]) * v.d[0]) / den, c = [u.p[0] + u.d[0] * t, u.p[1] + u.d[1] * t]; if (Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) > R * 2.2) return q; out.push(c); }
  return out;
}
function refineStrong(img, q, why) {
  const w = img.width, h = img.height, g = boxBlur(gray(img), w, h, 1), R = Math.hypot(w, h) * 0.02;
  const at = (x, y) => { const xi = clamp(Math.round(x), 0, w - 1), yi = clamp(Math.round(y), 0, h - 1); return g[yi * w + xi]; };
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    let nx = -dy, ny = dx; if (((a[0] + b[0]) / 2 - cx) * nx + ((a[1] + b[1]) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; } // n points out of the page
    const sample = (polar) => {
      const pts = [];
      for (let t = 0.08; t <= 0.92; t += 0.02) {
        const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t, prof = []; let best = 0;
        for (let s = -R; s <= R; s += 0.5) { const d = at(px + nx * (s - 1.5), py + ny * (s - 1.5)) - at(px + nx * (s + 1.5), py + ny * (s + 1.5)), v = polar ? d : Math.abs(d); prof.push(v); if (v > best) best = v; }
        if (best <= 18) continue;
        let k = prof.indexOf(best);
        if (polar) { // the outermost strong step, then the top of that whole step (noise bumps on its flank don't count)
          let o = prof.length - 1; while (o > 0 && prof[o] < best * 0.55) o--;
          k = o; for (let j = o; j >= 0 && j > o - 16 && prof[j] >= best * 0.3; j--) if (prof[j] > prof[k]) k = j;
        }
        let f = 0; if (k > 0 && k < prof.length - 1) { const den = prof[k - 1] - 2 * prof[k] + prof[k + 1]; if (den < 0) f = clamp(0.5 * (prof[k - 1] - prof[k + 1]) / den, -0.5, 0.5); } // sub-pixel peak
        const s = -R + (k + f) * 0.5; pts.push([px + nx * s, py + ny * s]);
      }
      return pts;
    };
    let pts = sample(true); if (pts.length < 12) pts = sample(false);
    let fit = null;
    for (let it = 0; it < 3 && pts.length >= 6; it++) {
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy); fit = { p: [mx, my], d: [Math.cos(ang), Math.sin(ang)] };
      const dist = (p) => Math.abs((p[0] - mx) * -fit.d[1] + (p[1] - my) * fit.d[0]);
      const keep = pts.filter(p => dist(p) < (it === 0 ? 4 : 2)); if (keep.length === pts.length) break; pts = keep;
    }
    if (!fit || pts.length < 6) { why && (why.side = i, why.pts = pts.length); return q; } // a side we can't see well: keep the corners as they were
    lines.push(fit);
  }
  const meet = (l1, l2) => { const den = l1.d[0] * l2.d[1] - l1.d[1] * l2.d[0]; if (Math.abs(den) < 1e-6) return null; const t = ((l2.p[0] - l1.p[0]) * l2.d[1] - (l2.p[1] - l1.p[1]) * l2.d[0]) / den; return [l1.p[0] + l1.d[0] * t, l1.p[1] + l1.d[1] * t]; };
  const out = [];
  for (let i = 0; i < 4; i++) { const c = meet(lines[(i + 3) % 4], lines[i]); if (!c || Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) > R * 1.5) { why && (why.corner = i, why.c = c); return q; } out.push(c); }
  return out;
}
export function homography(q, W, H) {
  const src = [[0, 0], [W, 0], [W, H], [0, H]], A = [], b = [];
  for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = q[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
  return b.map((v, i) => v / A[i][i]);
}
// True width/height of the photographed rectangle (Zhang & He, "Whiteboard scanning and image enhancement"): recover the
// camera's focal length from the quad, then the ratio. Falls back to the side lengths when the view is nearly straight-on.
export function aspectOf(q, imgW, imgH) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const simple = (d(q[0], q[1]) + d(q[3], q[2])) / (d(q[0], q[3]) + d(q[1], q[2]));
  const u0 = imgW / 2, v0 = imgH / 2;
  const P = (p) => [p[0], p[1], 1], X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], D = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m1 = P(q[0]), m2 = P(q[1]), m3 = P(q[3]), m4 = P(q[2]); // tl, tr, bl, br
  const k2 = D(X(m1, m4), m3) / D(X(m2, m4), m3), k3 = D(X(m1, m4), m2) / D(X(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  if (Math.abs(n2[2]) < 1e-6 || Math.abs(n3[2]) < 1e-6) return simple;
  const f2 = -((n2[0] * n3[0] - (n2[0] * n3[2] + n2[2] * n3[0]) * u0 + n2[2] * n3[2] * u0 * u0) + (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + n2[2] * n3[2] * v0 * v0)) / (n2[2] * n3[2]);
  if (!(f2 > 0)) return simple;
  const diag = Math.hypot(imgW, imgH); let f = Math.sqrt(f2);
  if (f > 4 * diag) return simple; // (a page seen almost straight on: the lens can't be worked out from it, and the measured shape is right – 2.44.3)
  // (3.8.0) a phone's main camera sees about the same angle on every phone (24–28 mm: 0.55–0.65 of the picture's diagonal), twice that with the second lens. A page that is not
  // quite flat, or corners a little off, give a lens no phone has, and with it a page too short or too long: then the usual one is taken
  if (f < 0.5 * diag || (f > 0.78 * diag && f < 4 * diag)) f = 0.62 * diag; else f = 0.62 * diag + (f - 0.62 * diag) * 0.4;
  const q2 = (n) => { const a = (n[0] - u0 * n[2]) / f, b = (n[1] - v0 * n[2]) / f; return a * a + b * b + n[2] * n[2]; }; // nᵀ A⁻ᵀ A⁻¹ n
  const r = Math.sqrt(q2(n2) / q2(n3));
  return isFinite(r) && r > 0.05 && r < 20 && Math.abs(Math.log(r / simple)) < 1.2 ? r : simple;
}
// scanned pages are kept at up to 3300 px on the long side (about 300 dpi for a letter page, as Adobe Scan's high
// quality) – never more than the camera saw: the page's own size in the photo is the limit (2.44.2; was 2200)
export const OUT_SIDE = 3300, OUT_Q = 0.9;
export function outSize(q, maxSide = OUT_SIDE, imgW, imgH) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const Hs = Math.max(d(q[0], q[3]), d(q[1], q[2])), Ws = Math.max(d(q[0], q[1]), d(q[3], q[2]));
  const r = imgW ? aspectOf(q, imgW, imgH) : Ws / Hs;
  let W, H; if (r >= 1) { W = Math.max(Ws, Hs * r); H = W / r; } else { H = Math.max(Hs, Ws / r); W = H * r; }
  const k = Math.min(1, maxSide / Math.max(W, H)); return [Math.max(8, Math.round(W * k)), Math.max(8, Math.round(H * k))];
}
// bilinear, inverse mapping. rot (degrees): the result is also turned by that much about its centre (the slope of the
// text, found by skewOf), in the same single pass; what then falls outside the page is filled with fill (the paper).
export function warp(img, q, W, H, { rot = 0, fill = null, bend = null } = {}) { // (bend: how far each side of the paper lies from straight, curves.js)
  const h = homography(q, W, H), out = new ImageData(W, H), s = img.data, d = out.data, sw = img.width, shh = img.height;
  const r = -rot * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), cx = W / 2, cy = H / 2, line = (f, n) => Float32Array.from({ length: n + 1 }, (_, i) => f(i / n) * n);
  const E = bend && { t: line((u) => bend.top(u) / W * H, W), f: line((u) => bend.foot(u) / W * H, W), l: line((v) => bend.left(v) / H * W, H), r: line((v) => bend.right(v) / H * W, H) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let px = x, py = y;
    if (rot) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy; px = cx + dx * cs - dy * sn - 0.5; py = cy + dx * sn + dy * cs - 0.5; }
    const o = (y * W + x) * 4;
    if (fill && (px < -0.5 || py < -0.5 || px > W - 0.5 || py > H - 0.5)) { d[o] = fill[0]; d[o + 1] = fill[1]; d[o + 2] = fill[2]; d[o + 3] = 255; continue; }
    if (E) { const i = clamp(Math.round(px), 0, W), j = clamp(Math.round(py), 0, H), a = px / W, b = py / H; px += E.l[j] * (1 - a) + E.r[j] * a; py += E.t[i] * (1 - b) + E.f[i] * b; }
    const z = h[6] * px + h[7] * py + 1, u = (h[0] * px + h[1] * py + h[2]) / z, v = (h[3] * px + h[4] * py + h[5]) / z;
    const x0 = clamp(Math.floor(u), 0, sw - 1), y0 = clamp(Math.floor(v), 0, shh - 1), x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, shh - 1), fx = clamp(u - x0, 0, 1), fy = clamp(v - y0, 0, 1)
    const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, e = (y1 * sw + x1) * 4;
    for (let k = 0; k < 3; k++) d[o + k] = (s[a + k] * (1 - fx) + s[b + k] * fx) * (1 - fy) + (s[c + k] * (1 - fx) + s[e + k] * fx) * fy;
    d[o + 3] = 255;
  }
  return out;
}
// Straighten a page from its corners, then level its text: the corners found on a dirty or tight photo (or the whole
// picture, when no edge was found) can leave the page sloping a few degrees, which the lines of text show (2.39.5).
// → { flat, angle } (angle: degrees the page was turned by; 0 = the text already ran level, or there was too little)
// (3.5.0) then a finger at the edge is painted over, and a page whose lines are bent (a book, a curled sheet) is pushed flat
export function straighten(img, q, W, H, hand = false) {
  // (3.8.0) the paper's own edges first: a curled card, a lifted corner
  let bend = null; if (scanKind.k !== 'id') try { const h1 = homography(q, 1, 1), E = edgesOf(img, (x, y) => { const z = h1[6] * x + h1[7] * y + 1; return [(h1[0] * x + h1[1] * y + h1[2]) / z, (h1[3] * x + h1[4] * y + h1[5]) / z]; }, H / W, hand); if (E && E.most > 0.005) { bend = E; const B = bentAt(E), at = (x, y) => { const z = h1[6] * x + h1[7] * y + 1; return [(h1[0] * x + h1[1] * y + h1[2]) / z, (h1[3] * x + h1[4] * y + h1[5]) / z]; }, n = outSize([[0, 0], [1, 0], [1, 1], [0, 1]].map(c => at(...B(...c))), Math.max(W, H), img.width, img.height); if (Math.abs(Math.log(n[1] * W / n[0] / H)) < 0.15) [W, H] = n; /* (the shape by the paper's real corners) */ } } catch (e) { console.warn('edges', e); }
  const r = level(img, q, W, H, bend); r.bend = bend; if (scanKind.k === 'id') return r;
  try { if (Math.abs(r.angle) < 3) { const h = homography(q, W, H); r.flat = hideFingers(r.flat, img, (x, y) => { const z = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; }); } if (scanKind.k !== 'book') r.flat = flattenPage(r.flat); } catch (e) { console.warn('flat', e); }
  return r;
}
// → what is wrong with a page just taken, or '' (its print out of focus, or shaken)
export function blurOf(flat) { try { const c = crispness(flat); return c?.blurred ? (c.shaken ? 'Shaken – hold the phone steady and take it again' : 'Out of focus – tap the page, then take it again') : ''; } catch { return ''; } }
function level(img, q, W, H, bend = null) {
  const k = Math.min(1, 1000 / Math.max(W, H)), small = warp(img, q, Math.max(8, Math.round(W * k)), Math.max(8, Math.round(H * k)), { bend });
  const angle = skewOf(small);
  if (!angle) return { flat: warp(img, q, W, H, { bend }), angle: 0 };
  // the paper's colour, for the corners the turn brings in from outside the page
  const g = gray(small), sorted = Float32Array.from(g).sort(), cut = sorted[Math.floor(g.length * 0.8)], fill = [0, 0, 0]; let n = 0;
  for (let i = 0, o = 0; i < g.length; i++, o += 4) if (g[i] >= cut) { fill[0] += small.data[o]; fill[1] += small.data[o + 1]; fill[2] += small.data[o + 2]; n++; }
  return { flat: warp(img, q, W, H, { bend, rot: angle, fill: fill.map(v => Math.round(v / Math.max(1, n))) }), angle };
}
// The slope of the text on a straightened page, in degrees (what to turn it by so the lines run level), or 0 when
// there is not enough text in lines to be sure. Lines of text make the row-by-row count of dark pixels peaky; the
// angle where it is peakiest is the slope. Found on a small copy; ±8° at most.
export function skewOf(img) {
  const w = img.width, h = img.height, g = gray(img), bg = boxBlur(boxBlur(g, w, h, 12), w, h, 12);
  const xs = [], ys = [];
  const step = Math.max(1, Math.round(Math.sqrt(w * h / 400000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const i = y * w + x; if (g[i] < bg[i] * 0.72 && g[i] < 200) { xs.push(x); ys.push(y); } }
  const n = xs.length; if (n < 400 || n > w * h / step / step * 0.25) return 0; // a blank page, or a dark picture rather than text
  const cx = w / 2, cy = h / 2, bins = Math.ceil(Math.hypot(w, h)) + 4, hist = new Float64Array(bins);
  const score = (deg) => {
    const r = deg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r); hist.fill(0);
    for (let k = 0; k < n; k++) { const yy = (xs[k] - cx) * sn + (ys[k] - cy) * cs + bins / 2; hist[yy | 0]++; }
    let sq = 0; for (let b = 0; b < bins; b++) sq += hist[b] * hist[b]; return sq;
  };
  let best = 0, bs = -1; const all = [];
  for (let a = -8; a <= 8.001; a += 0.25) { const sc = score(a); all.push(sc); if (sc > bs) { bs = sc; best = a; } }
  for (let a = best - 0.25; a <= best + 0.25; a += 0.05) { const sc = score(a); if (sc > bs) { bs = sc; best = a; } }
  all.sort((p, q) => p - q); const med = all[all.length >> 1];
  if (bs < med * 1.25) return 0; // no clear lines of text
  return Math.abs(best) < 0.3 ? 0 : Math.round(best * 100) / 100;
}
// Clean-up. mode: 'auto' (colour, white page), 'gray', 'bw', 'original'. contrast, sharpen: 0..1
// All modes first divide out the paper's own brightness (lighting, shadows, curl), so the page is evenly white.
// Grayscale (2.39): the paper grain is smoothed away without softening edges, and a curve keeps light marks (pencil,
// faded print, light stamps) visible instead of washing them out with the paper.
// Black & white (2.39.2): decided on a lightly smoothed copy (no specks from camera noise, smooth stroke edges); a
// stroke's edge is put halfway between its ink and the paper right next to it, so soft-focus letters keep their weight
// and are not hollowed out; broad grey areas (a shaded header) stay paper; how big a difference must be is set by the
// noise measured on the page itself.
// ---------- Auto: colour kept (2.44.0, the default) ----------
// The page is looked at first: a page of text (mostly paper and ink) or a photo / colour page (many mid tones, or
// colour: stamps, highlights, coloured paper). Then, in this order: the paper's colour made neutral (white balance on
// the paper only), uneven light and shadows evened out by dividing by the paper's own brightness there – on brightness
// only, the same factor for red, green and blue, so no colour is bleached (strength-limited: a photo page is evened out
// less) – then a gentle tone curve on brightness (paper → near white, darkest ink → near black, nothing clipped hard),
// colours kept (each pixel's colour scaled with its brightness, saturation ×1.05 at most), a light sharpening of edges.
// Black & white is never chosen here: only when asked.
export function classifyPage(img) {
  const d = img.data, n = img.width * img.height, step = Math.max(1, Math.floor(n / 60000)) * 4; let col = 0, mid = 0, cnt = 0;
  for (let i = 0; i < d.length; i += step) { const r = d[i], g = d[i + 1], b = d[i + 2], Y = 0.299 * r + 0.587 * g + 0.114 * b, c = Math.max(r, g, b) - Math.min(r, g, b); cnt++; if (c > 45 && Y < 235 && Y > 25) col++; if (Y > 70 && Y < 190) mid++; }
  return { colour: col / cnt, mid: mid / cnt, photo: col / cnt > 0.12 || mid / cnt > 0.38 };
}
function autoColor(img, d, out, w, h, bg, contrast, sharpen, opts) {
  const src = img.data, kind = opts.kind || classifyPage(img), photo = kind.photo;
  const flat = clamp(opts.flatten ?? (photo ? 0.55 : 0.9), 0, 1); // (how much the light is evened out: the Shadows slider adds to it)
  // the paper's colour: the bright pixels near the paper's own brightness → gains that make it neutral (bounded)
  let pr = 0, pg = 0, pb = 0, pn = 0;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const o = (y * w + x) * 4, Y = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]; if (Y > 0.88 * bg(x, y)) { pr += src[o]; pg += src[o + 1]; pb += src[o + 2]; pn++; } }
  // (2.45.4) a picture with little or no paper in it (a scene, not a page): evening out the light as on paper flattened it
  // and it came out dull – it gets a photo's own touch instead: its darkest and brightest stretched to the full range,
  // a little more colour and crispness, its light and shade kept
  if (photo) { let pap = 0, all = 0; for (let i = 0; i < w * h * 4; i += 28) { const r = src[i], g = src[i + 1], b = src[i + 2], Y = 0.299 * r + 0.587 * g + 0.114 * b; all++; if (Y > 165 && Math.max(r, g, b) - Math.min(r, g, b) < 28) pap++; }
    if (pap / all < 0.3) return scene(src, d, out, w, h, contrast, sharpen); } // (paper: light and nearly colourless – a page photo has a lot of it)
  const pm = pn ? (pr + pg + pb) / (3 * pn) : 1, gR = pn ? clamp(pm / (pr / pn), 0.82, 1.22) : 1, gG = pn ? clamp(pm / (pg / pn), 0.82, 1.22) : 1, gB = pn ? clamp(pm / (pb / pn), 0.82, 1.22) : 1;
  const WT = photo ? 242 : 250, sat = photo ? 1 : 1.06, curve = photo ? 1 : 1.05 + 0.25 * contrast, bpN = photo ? 0 : WT * (0.06 + 0.12 * contrast);
  const Y2 = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4, B = bg(x, y), gain = 1 + flat * (Math.min(4, WT / Math.max(24, B)) - 1); // (the light evened out, the same for red, green and blue)
    let r = src[o] * gR * gain, g = src[o + 1] * gG * gain, b = src[o + 2] * gB * gain;
    const Y = 0.299 * r + 0.587 * g + 0.114 * b, c = Math.max(r, g, b) - Math.min(r, g, b);
    // ink (near-neutral) darkened a little and paper set white; a coloured mark keeps its own brightness
    let t = clamp((Y - bpN) / ((photo ? 0.97 : 0.92) * WT - bpN), 0, 1); if (curve !== 1) t = Math.pow(t, curve); // (white point a little under the paper: paper comes out white, not light grey)
    const wN = clamp(1 - c / 60, 0, 1), Yt = Math.min(255, wN * t * WT + (1 - wN) * Math.min(Y, 255)), k = Y > 0.5 ? Yt / Y : 0;
    const sN = sat * (1 - wN * clamp((t - 0.82) / 0.18, 0, 1)); // (a faint tint left on the paper: taken out; coloured marks keep theirs)
    r = Yt + (r * k - Yt) * sN; g = Yt + (g * k - Yt) * sN; b = Yt + (b * k - Yt) * sN;
    // (a highlight above white: eased down, not clipped flat)
    const mx = Math.max(r, g, b); if (mx > 255) { const q = 255 / mx; r = Yt + (r - Yt) * q; g = Yt + (g - Yt) * q; b = Yt + (b - Yt) * q; }
    d[o] = r; d[o + 1] = g; d[o + 2] = b; Y2[i] = Yt;
  }
  if (sharpen > 0) { const bl = boxBlur(Y2, w, h, 1), amt = sharpen * (photo ? 0.6 : 1.0); for (let i = 0, o = 0; i < Y2.length; i++, o += 4) { const k = amt * (Y2[i] - bl[i]); if (Math.abs(k) < 1.5) continue; d[o] += k; d[o + 1] += k; d[o + 2] += k; } }
  return out;
}
function scene(src, d, out, w, h, contrast, sharpen) {
  const hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < w * h * 4; i += 16) { hist[(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) | 0]++; n++; }
  const pct = (q) => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= q * n) return v; } return 255; };
  const lo = Math.min(pct(0.005), 60), hi = Math.max(pct(0.995), 180), span = Math.max(40, hi - lo), sat = 1.06 + 0.08 * contrast;
  const Y2 = new Float32Array(w * h);
  for (let i = 0, o = 0; i < w * h; i++, o += 4) {
    let r = (src[o] - lo) * 255 / span, g = (src[o + 1] - lo) * 255 / span, b = (src[o + 2] - lo) * 255 / span;
    const Y = 0.299 * r + 0.587 * g + 0.114 * b; r = Y + (r - Y) * sat; g = Y + (g - Y) * sat; b = Y + (b - Y) * sat;
    d[o] = r; d[o + 1] = g; d[o + 2] = b; Y2[i] = Y;
  }
  if (sharpen > 0) { const bl = boxBlur(Y2, w, h, 1), amt = 0.5 * sharpen; for (let i = 0, o = 0; i < Y2.length; i++, o += 4) { const k = amt * (Y2[i] - bl[i]); if (Math.abs(k) < 2) continue; d[o] += k; d[o + 1] += k; d[o + 2] += k; } }
  return out;
}
function paperLight(P, w, h) { // one row read at a time (every user goes row by row)
  const N = P.w * P.h, m = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = Math.max(24, 0.299 * P.bg[0][i] + 0.587 * P.bg[1][i] + 0.114 * P.bg[2][i]);
  const read = rowsOf(m, P.w, P.h, w, h), row = new Float32Array(w); let at = -1; return (x, y) => { if (y !== at) { read(y, row); at = y; } return row[x]; };
}
function blockLight(L, w, h, mode) {
  // paper brightness map (lighting + shadows): block maxima, blurred, interpolated back
  const bs = Math.max(8, Math.round(Math.min(w, h) / 40)), gw = Math.ceil(w / bs), gh = Math.ceil(h / bs);
  let grid = new Float32Array(gw * gh);
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) { const v = []; for (let y = by * bs; y < Math.min(h, by * bs + bs); y += 2) for (let x = bx * bs; x < Math.min(w, bx * bs + bs); x += 2) v.push(L[y * w + x]); v.sort((a, b) => a - b); grid[by * gw + bx] = v[Math.floor(v.length * 0.92)] || 255; }
  // a shaded box or a dark patch a few blocks across is not paper: each block takes the brightest paper near it
  { const mx = new Float32Array(grid.length), r = 2; for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) { let v = 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const y = by + dy, x = bx + dx; if (x >= 0 && y >= 0 && x < gw && y < gh) v = Math.max(v, grid[y * gw + x]); } const g0 = grid[by * gw + bx]; mx[by * gw + bx] = mode !== 'auto' && g0 < v * 0.8 ? v : g0; } grid = mx; } // (a shadow fades gradually and stays: only a sudden drop is filled)
  grid = boxBlur(boxBlur(grid, gw, gh, 1), gw, gh, 1);
  return (x, y) => { const gx = clamp(x / bs - 0.5, 0, gw - 1), gy = clamp(y / bs - 0.5, 0, gh - 1), x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(x0 + 1, gw - 1), y1 = Math.min(y0 + 1, gh - 1), fx = gx - x0, fy = gy - y0;
    return Math.max(24, (grid[y0 * gw + x0] * (1 - fx) + grid[y0 * gw + x1] * fx) * (1 - fy) + (grid[y1 * gw + x0] * (1 - fx) + grid[y1 * gw + x1] * fx) * fy); };
}
function enhance0(img, mode, contrast = 0.5, sharpen = 0.5, opts = {}) {
  // (memory, 2.40.1: a black & white page needs no colour copy of the photo, and each big working buffer is let go as
  // soon as it has been used – about half the peak memory of 2.39.2–2.40.0, the same result to the pixel)
  const w = img.width, h = img.height;
  let d = mode === 'bw' ? null : new Uint8ClampedArray(img.data), out = d ? new ImageData(d, w, h) : null;
  if (mode === 'original') return out;
  // (3.12.0) the paper found properly first: a dark or shaded page was taken for a photo and its shadows were left on it
  const P = opts.paper || paperOf(img);
  if (mode === 'autocolor') { if (P.page) return cleanPage(img, P, { contrast, sharpen }); }
  let L = gray(img);
  // the paper's brightness at every place (3.12.0: from paper.js; a page with too little paper on it to follow, as before: block by block)
  const plainGround = P.page || mode !== 'autocolor' && !P.dark && P.paper > 0.6 && P.rim > 0.7 && P.plain > 0.6; // (a brown envelope with a white label: block by block, a dark halo grew round the label, 3.14.0)
  const bg = plainGround ? paperLight(P, w, h) : blockLight(L, w, h, mode);
  if (mode === 'autocolor') return autoColor(img, d, out, w, h, bg, contrast, sharpen, opts);
  if (mode === 'auto') {
    const bp = 0.06 + 0.34 * contrast, wp = 0.95 - 0.12 * contrast; // levels: below bp → black, above wp → white
    const lev = (x) => clamp((x - bp) / (wp - bp), 0, 1);
    const N = new Float32Array(w * h);
    const tint = P.page ? P.bg.map(m => rowsOf(m, P.w, P.h, w, h)) : null, row = [0, 1, 2].map(() => new Float32Array(w)); // (the paper's own colour divided out too: under a warm lamp the page came out yellow, 3.14.0)
    for (let y = 0; y < h; y++) { if (tint) tint.forEach((f, k) => f(y, row[k])); for (let x = 0; x < w; x++) { const i = y * w + x, o = i * 4, B = tint ? 0 : bg(x, y); for (let k = 0; k < 3; k++) d[o + k] = 255 * lev(Math.min(1.2, img.data[o + k] / (tint ? Math.max(20, row[k][x]) : B))); N[i] = (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255; } }
    if (sharpen > 0) { const bl = boxBlur(N, w, h, 1), amt = sharpen * 1.6; for (let i = 0, o = 0; i < N.length; i++, o += 4) { const k = amt * (N[i] - bl[i]); for (let c = 0; c < 3; c++) d[o + c] = d[o + c] + 255 * k; } }
    return out;
  }
  // R: each pixel's brightness as a share of the paper's there (1 = paper)
  let R = new Float32Array(w * h), B = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; B[i] = bg(x, y); R[i] = Math.min(1.15, L[i] / B[i]); }
  // edge-keeping smoothing: small ups and downs (paper grain, sensor noise) are flattened, real edges kept
  L = null;
  let bl1 = boxBlur(R, w, h, 1), S = R; R = null; // (S written over R, element by element)
  for (let i = 0; i < S.length; i++) { const dd = S[i] - bl1[i], t = Math.abs(dd) / 0.035; S[i] = bl1[i] + dd * (t * t / (1 + t * t)); }
  bl1 = null;
  if (mode === 'gray') {
    // levels with a gentle curve: paper → white, ink → black, light marks kept light-grey (not lost)
    const bp = 0.03 + 0.22 * contrast, wp = 0.975 - 0.06 * contrast, gam = 1.25 + 0.5 * contrast;
    let V = S;
    if (sharpen > 0) { const bl = boxBlur(S, w, h, 1), amt = sharpen * 1.2; V = new Float32Array(w * h); for (let i = 0; i < V.length; i++) V[i] = S[i] + amt * (S[i] - bl[i]); }
    for (let i = 0, o = 0; i < V.length; i++, o += 4) { const v = Math.pow(clamp((V[i] - bp) / (wp - bp), 0, 1), gam); d[o] = d[o + 1] = d[o + 2] = 255 * v; }
    return out;
  }
  // black & white (2.39.2). The decision is made on a lightly smoothed copy, so camera noise does not turn into specks
  // and stroke edges come out smooth instead of ragged.
  let Sb = boxBlur(S, w, h, 1); S = null;
  const rad = Math.max(8, Math.round(Math.min(w, h) / 24));
  let m = boxBlur(boxBlur(Sb, w, h, Math.round(rad / 2)), w, h, Math.round(rad / 2));
  const c = 0.11 - 0.06 * contrast, dark = 0.52 + 0.18 * contrast, LIGHT = 0.72 + 0.06 * contrast;
  // grey that is part of a stroke (a soft-focus letter's core, its edges) is ink; grey that fills a broad area (a
  // shaded table header) is paper. Broad = it survives an opening (erode, then grow back) of radius r2: strokes
  // thinner than about 2·r2 do not.
  const r2 = Math.max(3, Math.min(24, Math.round(Math.min(w, h) / 110)));
  let grey = new Uint8Array(w * h); for (let i = 0; i < Sb.length; i++) grey[i] = Sb[i] < LIGHT ? 1 : 0;
  const boxCount = (src, r) => { // count of set pixels in the (2r+1)² square around each pixel
    const tmp = new Uint16Array(w * h), outc = new Uint16Array(w * h); // (counts: at most 49 a row, 49² a square)
    for (let y = 0; y < h; y++) { let acc = 0; const row = y * w; for (let x = -r; x < w; x++) { const xa = x + r, xr = x - r - 1; if (xa < w) acc += src[row + xa]; if (xr >= 0) acc -= src[row + xr]; if (x >= 0) tmp[row + x] = acc; } }
    for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y < h; y++) { const ya = y + r, yr = y - r - 1; if (ya < h) acc += tmp[ya * w + x]; if (yr >= 0) acc -= tmp[yr * w + x]; if (y >= 0) outc[y * w + x] = acc; } }
    return outc;
  };
  const full = (2 * r2 + 1) ** 2; let cnt1 = boxCount(grey, r2), core = new Uint8Array(w * h);
  for (let i = 0; i < core.length; i++) core[i] = cnt1[i] === full ? 1 : 0; // (the image border counts as not grey)
  cnt1 = null;
  let cnt2 = boxCount(core, r2); core = null;
  // a stroke's edge sits halfway between the ink and the paper right next to it (so soft-focus letters keep their
  // true weight instead of growing a halo, and faint ones are not thinned)
  const r3 = Math.max(3, Math.min(10, Math.round(Math.min(w, h) / 240)));
  // running min / max over a (2r+1)² square, a few steps per pixel whatever r is (van Herk / Gil-Werman)
  const slide = (src, r, isMax) => { // separable; one row (or column) at a time through a padded line
    const k = 2 * r + 1, n = Math.max(w, h) + 2 * r, g = new Float32Array(n), q = new Float32Array(n), line = new Float32Array(n), pad = isMax ? -1e9 : 1e9;
    const t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (let pass = 0; pass < 2; pass++) {
      const len = pass ? h : w, count = pass ? w : h, from = pass ? t : src, to = pass ? o : t, L = len + 2 * r;
      for (let c = 0; c < count; c++) {
        const base = pass ? c : c * w, step = pass ? w : 1;
        for (let i = 0; i < L; i++) { const j = i - r; line[i] = j >= 0 && j < len ? from[base + j * step] : pad; }
        for (let s0 = 0; s0 < L; s0 += k) {
          const e = Math.min(L, s0 + k);
          let v = g[s0] = line[s0]; for (let i = s0 + 1; i < e; i++) { const x = line[i]; v = isMax ? (x > v ? x : v) : (x < v ? x : v); g[i] = v; }
          v = q[e - 1] = line[e - 1]; for (let i = e - 2; i >= s0; i--) { const x = line[i]; v = isMax ? (x > v ? x : v) : (x < v ? x : v); q[i] = v; }
        }
        for (let j = 0; j < len; j++) { const a1 = q[j], b1 = g[j + 2 * r]; to[base + j * step] = isMax ? (a1 > b1 ? a1 : b1) : (a1 < b1 ? a1 : b1); }
      }
    }
    return o;
  };
  // the camera's own noise, measured on this page (fine ups and downs of the smoothed copy), sets how big a
  // difference has to be before it counts: a noisy photo needs more, a clean one keeps the faintest marks
  // (in brightness units: the same noise counts for more where the paper is in shadow)
  const sigA = (() => { const v = [], near = boxBlur(Sb, w, h, 3); for (let i = 0; i < Sb.length; i += 7) v.push(Math.abs(Sb[i] - near[i]) * B[i]); v.sort((a, b) => a - b); return 2.2 * v[Math.floor(v.length * 0.35)]; })(); // (against its close neighbours and at the quiet end: measured against the wide mean, a page full of print counted as noise, and thin rules and pencil were dropped, 3.14.0)
  let mn = slide(Sb, r3, false), mx = slide(Sb, r3, true); const MINC0 = 0.07 + 0.05 * (1 - contrast);
  // each pixel's cut-off: ink where the smoothed brightness is below it
  let T = mn; mn = null; // (written over the minimum, element by element)
  for (let i = 0; i < Sb.length; i++) {
    const lo = T[i], sg = sigA / B[i], lc = mx[i] - lo > Math.max(MINC0, 9 * sg), half = lo + 0.55 * (mx[i] - lo);
    if (!lc) T[i] = dark; // flat here: only what is dark outright
    else if (grey[i] && cnt2[i]) T[i] = Math.min(half, dark); // inside a broad grey area: paper unless dark
    else T[i] = Math.min(half, Math.max(dark, Math.min(m[i] * (1 - c * 0.5), m[i] - 4 * sg))); // (an e's lighter eye stays open)
  }
  mx = null; m = null; B = null; grey = null; cnt2 = null;
  // drawn at up to twice the photo's resolution (opts.scale): the edge is placed between pixels from the smooth
  // brightness, so letters come out with smooth outlines instead of stair-steps; the file stays small (1 bit)
  const k = Math.max(1, Math.min(opts.scale || 1, Math.sqrt(9e6 / (w * h)))), W = k > 1.1 ? Math.round(w * k) : w, H = k > 1.1 ? Math.round(h * k) : h;
  let ink = new Uint8Array(W * H);
  if (W === w) for (let i = 0; i < Sb.length; i++) ink[i] = Sb[i] < T[i] ? 1 : 0;
  else {
    const kx = w / W, ky = h / H;
    for (let Y = 0; Y < H; Y++) {
      const sy = clamp((Y + 0.5) * ky - 0.5, 0, h - 1), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
      for (let X = 0; X < W; X++) {
        const sx = clamp((X + 0.5) * kx - 0.5, 0, w - 1), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
        const a = y0 * w + x0, b2 = y0 * w + x1, c2 = y1 * w + x0, d2 = y1 * w + x1;
        const v = (Sb[a] * (1 - fx) + Sb[b2] * fx) * (1 - fy) + (Sb[c2] * (1 - fx) + Sb[d2] * fx) * fy;
        const t = (T[a] * (1 - fx) + T[b2] * fx) * (1 - fy) + (T[c2] * (1 - fx) + T[d2] * fx) * fy;
        ink[Y * W + X] = v < t ? 1 : 0;
      }
    }
  }
  Sb = null; T = null;
  // specks: a lone ink pixel (no ink neighbour) goes; a paper pixel mostly surrounded by ink (a notch in an edge) is filled
  const cl = new Uint8Array(ink);
  for (let y = 0; y < H; y++) {
    const up = y > 0 ? (y - 1) * W : -1, dn = y < H - 1 ? (y + 1) * W : -1, row = y * W;
    for (let x = 0; x < W; x++) {
      const l = x > 0, rr = x < W - 1;
      let n = (l ? ink[row + x - 1] : 0) + (rr ? ink[row + x + 1] : 0);
      if (up >= 0) n += ink[up + x] + (l ? ink[up + x - 1] : 0) + (rr ? ink[up + x + 1] : 0);
      if (dn >= 0) n += ink[dn + x] + (l ? ink[dn + x - 1] : 0) + (rr ? ink[dn + x + 1] : 0);
      const i = row + x; if (ink[i] && n <= 1) cl[i] = 0; else if (!ink[i] && n >= 7) cl[i] = 1;
    }
  }
  ink = null;
  const od = new Uint8ClampedArray(W * H * 4), res = new ImageData(od, W, H);
  for (let i = 0, o = 0; i < cl.length; i++, o += 4) { od[o] = od[o + 1] = od[o + 2] = cl[i] ? 0 : 255; od[o + 3] = 255; }
  return res;
}
// how sharp a page picture is: fine detail against coarser detail (blur removes the fine first). null = too little on
// the page to judge (a nearly blank page)
export function sharpness(img) {
  const w = img.width, h = img.height, g = gray(img), b1 = boxBlur(g, w, h, 1), b3 = boxBlur(g, w, h, 3);
  let hi = 0, mid = 0; for (let i = 0; i < g.length; i++) { hi += Math.abs(g[i] - b1[i]); mid += Math.abs(b1[i] - b3[i]); }
  hi /= g.length; mid /= g.length;
  return mid < 0.6 ? null : hi / mid;
}
// light on the page: mean brightness, and the share of blown-out (glare) pixels well above the paper around them
export function lightOf(img) {
  const g = gray(img), n = g.length, sorted = Float32Array.from(g).sort(), paper = sorted[Math.floor(n * 0.6)];
  let sum = 0, blown = 0; for (let i = 0, o = 0; i < n; i++, o += 4) { sum += g[i]; if (img.data[o] > 249 && img.data[o + 1] > 249 && img.data[o + 2] > 249) blown++; }
  return { mean: sum / n, paper, glare: paper < 236 ? blown / n : 0, over: paper >= 248 ? blown / n : 0 };
}
// Page size for a scan: Letter or A4 when the shape is close, otherwise the scan's own shape at Letter width.
export function pageFor(W, H, like) { // like: the scanned page before it – about the same shape (a notebook's next page): the same size, not A4 for one and a hair longer for the next (3.1.8)
  const r = H / W, land = r < 1, rr = land ? 1 / r : r;
  if (like?.scan && like.blank) { const { w, h } = like.blank, q = h / w; if ((q < 1) === land && Math.abs((land ? 1 / q : q) - rr) < 0.07) return [w, h]; }
  if (Math.abs(rr - 11 / 8.5) < 0.05) return land ? [792, 612] : [612, 792];
  if (Math.abs(rr - Math.SQRT2) < 0.05) return land ? [842, 595] : [595, 842];
  return land ? [792, Math.round(792 * r)] : [612, Math.round(612 * r)];
}

// ---------------- the Scan screen ----------------
let st = null; // { img (full ImageData ≤ 4100px), small (ImageData for detection), quad (full coords), mode, contrast, sharpen }
// ---------- the look of a scanned page (2.43.7) ----------
// Presets as in a scanning app (a white page; whiteboard; light text: pencil, faded print; grey; black & white; the
// photo as taken), then fine adjustments on top: brightness, contrast, shadows, highlights, colour, warmth, sharpness.
// The page's straightened picture is kept, so any of it can be changed again later without losing anything.
export const MODES = [['autocolor', 'Auto'], ['auto', 'Bright white'], ['notes', 'Notes'], ['color', 'Colour pop'], ['whiteboard', 'Whiteboard'], ['lighttext', 'Light text'], ['blueprint', 'Blueprint'], ['gray', 'Grayscale'], ['bw', 'Black & white'], ['original', 'Original']];
export const ADJ0 = { brightness: 0, contrast: 0, shadows: 0, highlights: 0, saturation: 0, warmth: 0, sharpness: 0 };
export const ADJ_SLIDERS = [['brightness', 'Brightness', -1, 1], ['contrast', 'Contrast', -1, 1], ['shadows', 'Shadows', -1, 1], ['highlights', 'Highlights', -1, 1], ['saturation', 'Colour', -1, 1], ['warmth', 'Warmth', -1, 1], ['sharpness', 'Sharpness', 0, 1]];
export const neutralAdj = (a) => !a || ADJ_SLIDERS.every(([k]) => !a[k]);
// the sliders belong to the photo they were moved for: each new photo starts with none (3.1.4: they were kept and laid over every
// photo after it, even with Original – pictures came out dull for no reason to be seen)
try { localStorage.removeItem('pdfstudio.scanAdj'); } catch { }
export const cleanAdj = () => { Object.assign(prefs.adj, ADJ0); };
// the default for everyone: Auto (colour kept) – once, a page look remembered from before 2.44.0 is moved to it (the old
// default whitened colours); after that, the last choice is kept (Settings › Default scan filter, or any preset chosen)
export const prefs = { mode: (() => { try { let m = localStorage.getItem('pdfstudio.scanMode'); if (!localStorage.getItem('pdfstudio.scanMode2')) { localStorage.setItem('pdfstudio.scanMode2', '1'); if (!m || m === 'auto') { m = 'autocolor'; localStorage.setItem('pdfstudio.scanMode', m); } } return MODES.some(([k]) => k === m) ? m : 'autocolor'; } catch { return 'autocolor'; } })(), contrast: 0.5, sharpen: 0.5, adj: { ...ADJ0 } };
export function rememberLook() { try { localStorage.setItem('pdfstudio.scanMode', prefs.mode); } catch { } }
// a preset: one of the clean-ups, with its own touch
export function enhance(img, mode, contrast = 0.5, sharpen = 0.5, opts = {}) {
  const adj = opts.adj === undefined ? prefs.adj : opts.adj;
  let out; const P = opts.paper || (mode === 'original' || mode === 'blueprint' ? null : paperOf(img)); if (P) opts = { ...opts, paper: P }; // (the paper is found once, whatever the preset does with it)
  // Notes: ruled lines and the other side's print go with the paper. Colour pop, Whiteboard: the page cleaned, its marks stronger (3.12.0)
  if (mode === 'notes' && P.dark) mode = 'blueprint'; // (light writing on a dark board)
  // (a dark cover, a board, a blueprint in greys: its dark ground is the paper – cleaned turned round, and turned back. Block by block it came out in black and white blotches, 3.14.0)
  if (P?.dark && (mode === 'gray' || mode === 'bw' || mode === 'lighttext')) { const t = turnRound(img), Pt = paperOf(t); if (Pt.page) { out = enhance(t, mode, contrast, sharpen, { ...opts, paper: Pt, adj: ADJ0 }); const d = out.data; for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } } }
  if (!out) { if (mode === 'notes') out = cleanPage(img, P, { contrast: Math.min(1, contrast + 0.25), sharpen, white: 1, vivid: 1.25, notes: true });
  else if (mode === 'blueprint') { const t = turnRound(img); out = finish(cleanPage(t, paperOf(t), { contrast: Math.min(1, contrast + 0.3), sharpen, white: 1 }), { saturation: -1 }); }
  else if (mode === 'color') out = P.page ? cleanPage(img, P, { contrast: Math.min(1, contrast + 0.15), sharpen, white: 0.9, vivid: 1.45 }) : finish(enhance0(img, 'auto', contrast, sharpen, opts), { saturation: 0.45, contrast: 0.1 });
  else if (mode === 'whiteboard') out = P.page ? cleanPage(img, P, { contrast: Math.max(contrast, 0.9), sharpen, white: 1, vivid: 1.8 }) : finish(enhance0(img, 'auto', Math.max(contrast, 0.85), sharpen, opts), { saturation: 0.7, highlights: 0.4, shadows: -0.2 });
  else if (mode === 'lighttext') { out = enhance0(img, 'gray', contrast, Math.max(sharpen, 0.6), opts); const d = out.data; for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 * Math.pow(d[i] / 255, 2.4); } // (faint grey made darker, white paper left white: more contrast alone sent faint pencil up to white, 3.14.0)
  else out = enhance0(img, mode, contrast, sharpen, opts); }
  if (out && mode !== 'bw' && !neutralAdj(adj)) out = finish(out, adj);
  return out;
}
// fine adjustments on a picture (in place where it can be): each value 0 = as it is
export function finish(img, a) {
  if (!img || neutralAdj(a)) return img;
  const A = { ...ADJ0, ...a }, w = img.width, h = img.height, d = img.data;
  // a curve for brightness / contrast / shadows / highlights, worked out once for the 256 levels
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    if (A.shadows) { const s = 1 - v; v = A.shadows > 0 ? v + A.shadows * 0.6 * v * s * s * 2 : v + A.shadows * 0.6 * v * s * s * 1.6; } // (lifts or deepens the dark half)
    if (A.highlights) { v = A.highlights > 0 ? v - A.highlights * 0.5 * v * v * (1 - v) * 2 : v - A.highlights * 0.5 * v * v * (1 - v) * 2; } // (holds back or opens the light half)
    if (A.contrast) { const k = Math.tan((A.contrast * 0.9 + 1) * Math.PI / 4); v = (v - 0.5) * k + 0.5; }
    if (A.brightness) v = A.brightness > 0 ? v + (1 - v) * A.brightness * 0.6 : v * (1 + A.brightness * 0.6);
    lut[i] = clamp(v, 0, 1) * 255;
  }
  const sat = 1 + A.saturation * (A.saturation > 0 ? 1.2 : 1), wr = A.warmth * 18;
  for (let o = 0; o < d.length; o += 4) {
    let r = lut[d[o]], g = lut[d[o + 1]], b = lut[d[o + 2]];
    if (sat !== 1) { const y = 0.299 * r + 0.587 * g + 0.114 * b; r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat; }
    if (wr) { r += wr; b -= wr; }
    d[o] = r; d[o + 1] = g; d[o + 2] = b; // (Uint8Clamped: kept in 0–255)
  }
  if (A.sharpness > 0) {
    // unsharp mask on brightness: edges of letters crisper, flat paper untouched
    const L = gray(img), bl = boxBlur(L, w, h, Math.max(1, Math.round(Math.min(w, h) / 900))), amt = A.sharpness * 1.4;
    for (let i = 0, o = 0; i < L.length; i++, o += 4) { const k = amt * (L[i] - bl[i]); if (Math.abs(k) < 2) continue; d[o] += k; d[o + 1] += k; d[o + 2] += k; }
  }
  return img;
}
// the look controls: presets, then Adjust (sliders), Reset, and Before (held: the page as photographed). change() is
// called after each change (the caller redraws its preview); before(on) shows or hides the photo as taken.
// (3.12.0) each preset shows the page itself, cleaned that way: box.paint(picture) draws them, one after another so nothing waits. simple: presets only
export function lookControls({ change, before, chip = 'cam-chip', look = prefs, simple = false }) {
  const box = el('div', { class: 'look', role: 'group', 'aria-label': 'Look of the page' });
  const modes = el('div', { class: 'cam-modes look-modes', role: 'group', 'aria-label': 'Preset' }, ...MODES.map(([k, l]) => el('button', { type: 'button', class: 'look-tile', 'data-mode': k, 'aria-pressed': String(look.mode === k), onclick: () => {
    look.mode = k; if (k === 'original') { Object.assign(look.adj, ADJ0); for (const x in sl) { sl[x].r.value = 0; sl[x].show(); } moved(); } // (Original: the photo as taken, nothing on top)
    if (look === prefs) rememberLook(); modes.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === k))); syncBw(); change(); } }, el('canvas', { class: 'look-pic', width: '96', height: '124', 'aria-hidden': 'true' }), el('span', { text: l }))));
  const fade = () => { modes.classList.toggle('more-l', modes.scrollLeft > 4); modes.classList.toggle('more-r', modes.scrollLeft + modes.clientWidth < modes.scrollWidth - 4); }; // (more to the side: the edge fades)
  modes.addEventListener('scroll', fade, { passive: true }); modes.addEventListener('wheel', (e) => { if (modes.scrollWidth > modes.clientWidth + 2 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { modes.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false }); if (window.ResizeObserver) new ResizeObserver(fade).observe(modes);
  const sl = {};
  const moved = () => { box.classList.toggle('adjusted', !neutralAdj(look.adj)); }; // (a dot on Adjust while any slider is off zero)
  const panel = el('div', { class: 'look-adj', hidden: '' }, ...ADJ_SLIDERS.map(([k, label, lo, hi]) => {
    const out = el('output', { class: 'look-val' }); const r = el('input', { type: 'range', min: lo * 100, max: hi * 100, step: 1, value: Math.round((look.adj[k] || 0) * 100), 'aria-label': label, 'data-adj': k });
    const show = () => { const v = +r.value; out.textContent = v > 0 && lo < 0 ? '+' + v : String(v); moved(); };
    let t; r.addEventListener('input', () => { look.adj[k] = +r.value / 100; show(); clearTimeout(t); t = setTimeout(() => { if (look === prefs) rememberLook(); change(); }, 60); });
    r.addEventListener('dblclick', () => { r.value = 0; look.adj[k] = 0; show(); if (look === prefs) rememberLook(); change(); }); // (a double tap puts one back)
    show(); sl[k] = { r, show };
    return el('label', { class: 'look-row' }, el('span', { class: 'look-name', text: label }), r, out);
  }));
  const reset = el('button', { type: 'button', class: chip, 'data-act': 'look-reset', text: 'Reset', onclick: () => { Object.assign(look.adj, ADJ0); for (const k in sl) { sl[k].r.value = 0; sl[k].show(); } if (look === prefs) rememberLook(); change(); toast('Adjustments reset – the preset as it is.'); } });
  const adjB = el('button', { type: 'button', class: chip, 'data-act': 'look-adjust', 'aria-expanded': 'false', text: 'Adjust', onclick: () => { panel.hidden = !panel.hidden; adjB.setAttribute('aria-expanded', String(!panel.hidden)); adjB.classList.toggle('on', !panel.hidden); } });
  const bef = before ? el('button', { type: 'button', class: chip, 'data-act': 'look-before', text: 'Hold: before', title: 'Hold to see the page as photographed' }) : null;
  if (bef) { const on = (e) => { e.preventDefault(); before(true); bef.classList.add('on'); }, off = () => { before(false); bef.classList.remove('on'); };
    bef.addEventListener('pointerdown', on); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bef.addEventListener(ev, off);
    bef.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); before(true); } }); bef.addEventListener('keyup', () => off()); }
  // black & white: a page of black and white only – colour, warmth and the tone sliders do nothing to it
  const syncBw = () => { const bw = look.mode === 'bw'; for (const k of ['saturation', 'warmth', 'shadows', 'highlights', 'brightness', 'contrast', 'sharpness']) sl[k].r.disabled = bw; panel.classList.toggle('bw', bw); bwNote.hidden = !bw; };
  const bwNote = el('p', { class: 'hint look-bwnote', text: 'Black & white: only the clean-up preset applies – choose another preset to adjust tones and colour.' });
  panel.append(bwNote);
  box.append(modes); if (!simple) box.append(el('div', { class: 'cam-row look-tools' }, adjB, reset, bef), panel);
  syncBw(); requestAnimationFrame(() => { const on = modes.querySelector('[aria-pressed="true"]'); if (on && modes.scrollWidth > modes.clientWidth) modes.scrollLeft = Math.max(0, on.offsetLeft - modes.clientWidth / 2 + on.offsetWidth / 2); fade(); });
  let turn = 0; box.paint = (img) => {
    if (!img?.width) return; const me = ++turn, t = smaller(img, 420)[0], tiles = [...modes.children]; let P = null; const from = performance.now();
    const next = (i) => { if (me !== turn || i >= tiles.length || (from + 400 < performance.now() && !box.isConnected)) return; const b = tiles[i], cv = b.firstElementChild; try {
      if (!P) P = paperOf(t); const r = b.dataset.mode === 'original' ? t : enhance(t, b.dataset.mode, look.contrast ?? 0.5, 0.35, { adj: ADJ0, ...(b.dataset.mode === 'blueprint' ? {} : { paper: P }) });
      // (the page's own shape, its top part when it is long)
      const c = document.createElement('canvas'); c.width = r.width; c.height = r.height; c.getContext('2d').putImageData(r, 0, 0); cv.width = 222; cv.height = 285; const k = Math.max(cv.width / c.width, cv.height / c.height), w = cv.width / k, h = cv.height / k, g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, Math.max(0, (c.width - w) / 2), 0, w, h, 0, 0, cv.width, cv.height); freeCanvas(c); cv.classList.add('in');
    } catch (e) { console.warn(e); } setTimeout(() => next(i + 1), 0); }; setTimeout(() => next(0), 40);
  };
  return box;
}
// a magnifier while a corner is dragged (2.43.7): the picture around the corner, enlarged ×3.5 with cross hairs, shown
// above the finger (which would hide the very spot) – the corner set exactly on the page's corner
export function loupe(src) {
  const D = 132, Z = 3.5, cv = el('canvas', { class: 'loupe', 'aria-hidden': 'true', 'data-scan': 'loupe' }); cv.width = cv.height = Math.round(D * (window.devicePixelRatio || 1)); cv.hidden = true;
  Object.assign(cv.style, { width: D + 'px', height: D + 'px' }); document.body.append(cv);
  return {
    show(ix, iy, cx, cy, scale) { // ix, iy: the corner in src pixels; cx, cy: the finger on screen; scale: src pixels per screen px
      cv.hidden = false; const g = cv.getContext('2d'), k = cv.width / D, half = D / 2 / Z * scale;
      g.fillStyle = '#222'; g.fillRect(0, 0, cv.width, cv.height);
      try { g.imageSmoothingEnabled = true; g.drawImage(src, ix - half, iy - half, half * 2, half * 2, 0, 0, cv.width, cv.height); } catch { }
      g.strokeStyle = accentColor(); g.lineWidth = 1.5 * k; g.beginPath(); g.moveTo(cv.width / 2, 0); g.lineTo(cv.width / 2, cv.height); g.moveTo(0, cv.height / 2); g.lineTo(cv.width, cv.height / 2); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 1 * k; g.beginPath(); g.arc(cv.width / 2, cv.height / 2, 6 * k, 0, Math.PI * 2); g.stroke();
      const x = Math.min(window.innerWidth - D - 6, Math.max(6, cx - D / 2)), y = cy - D - 48 < 6 ? cy + 48 : cy - D - 48; // (above the finger; below it at the top edge)
      Object.assign(cv.style, { left: x + 'px', top: y + 'px' });
    },
    hide() { cv.hidden = true; },
    remove() { cv.remove(); },
  };
}
// the picture turned a quarter clockwise (dir 1) or back (−1)
export function turnImage(img, dir = 1) {
  const w = img.width, h = img.height, out = new ImageData(h, w), s = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h), t = new Uint32Array(out.data.buffer);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[dir > 0 ? x * h + (h - 1 - y) : (w - 1 - x) * h + y] = s[y * w + x];
  return out;
}
async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('not an image')); i.src = url; });
    const k = Math.min(1, 4100 / Math.max(im.naturalWidth, im.naturalHeight)); // (a 12 MP phone photo kept whole)
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const full = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    im.src = ''; // the decoded full-size photo is no longer needed
    const shrink = (max) => { const k = Math.min(1, max / Math.max(c.width, c.height)), s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height); const d = s.getContext('2d').getImageData(0, 0, s.width, s.height); freeCanvas(s); return [d, k]; };
    const [small, ks] = shrink(420), [mid, km] = shrink(1400);
    return { full, small, ks, mid, km, canvas: c };
  } finally { URL.revokeObjectURL(url); }
}
const inset = (w, h) => [[w * 0.03, h * 0.03], [w * 0.97, h * 0.03], [w * 0.97, h * 0.97], [w * 0.03, h * 0.97]];
function autoQuad() {
  let q = scanKind.k === 'id' ? detectCard(st.small) : detectQuad(st.small); st.found = !!q;
  if (!q) return inset(st.full.width, st.full.height);
  if (scanKind.k === 'book') q = spreadQuad(st.small, q); // (an open book: both pages)
  const m = (scanKind.k === 'id' ? refineCard : refineQuad)(st.mid, q.map(([x, y]) => [x / st.ks * st.km, y / st.ks * st.km]));
  return m.map(([x, y]) => [x / st.km, y / st.km]);
}
export async function scanFiles(files) {
  if (files.length > 1 && scanKind.k === 'doc' && !scanKind.front) { const { photosAdd } = await import('./photos.js?v=3.13.0'); return photosAdd(files, { look: 'scan' }); } // (several: all cleaned at once, 3.12.0)
  const f = [...files].find(x => x.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp)$/i.test(x.name)); if (!f) return;
  busy('Finding the page…');
  try { releaseScan(); const p = await loadPhoto(f); if (!scanKind.front) cleanAdj(); st = { ...p, ...prefs }; setAuto(); }
  catch (e) { toast(`That photo could not be read${/heic|heif/i.test(f.name) ? ' – pick it from Photos so the phone converts it' : ''}.`, true); return; }
  finally { busy(null); }
  cropStage();
}
// a picture made smaller → ImageData
function smaller(img, max) {
  const k = Math.min(1, max / Math.max(img.width, img.height)); if (k === 1) return [img, 1];
  const a = document.createElement('canvas'); a.width = img.width; a.height = img.height; a.getContext('2d').putImageData(img, 0, 0);
  const b = document.createElement('canvas'); b.width = Math.max(1, Math.round(img.width * k)); b.height = Math.max(1, Math.round(img.height * k)); const g = b.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(a, 0, 0, b.width, b.height);
  const out = g.getImageData(0, 0, b.width, b.height); freeCanvas(a); freeCanvas(b); return [out, k];
}
// the page in a photo found by itself, without the corner screen → { quad, found }
function findPage(img) {
  const W = img.width, H = img.height, whole = [[0, 0], [W, 0], [W, H], [0, H]]; const [small, ks] = smaller(img, 420); let q = null; try { q = detectQuad(small); } catch { }
  if (!q) return { quad: whole, found: false };
  const [mid, km] = smaller(img, 1400); try { q = refineQuad(mid, q.map(([x, y]) => [x / ks * km, y / ks * km])); } catch { return { quad: whole, found: false }; }
  q = orderQuad(q.map(([x, y]) => [clamp(x / km, 0, W), clamp(y / km, 0, H)])); return pageLike(q, W, H) && area(q) > W * H * 0.1 ? { quad: q, found: true } : { quad: whole, found: false };
}
// many photos cleaned as scans (3.12.0, Photos to PDF → Clean scan): one of them → a scanned page at the end of the document. Its corners and look can be
// changed later like any scan's: the photo itself is kept as its whole picture
export async function scanPhoto(a, { undo = true } = {}) {
  let img = await imageOf(a.id); if (!img) throw new Error('the photo is no longer there'); const { quad, found } = findPage(img); let flat = img;
  // (2600 long: about 235 dots to the inch on Letter. A batch works page after page without a rest, and at full size a phone's memory filled up)
  if (found) { const [w, h] = outSize(quad, 2600, img.width, img.height); flat = straighten(img, quad, w, h, false).flat; } else flat = smaller(img, 2600)[0]; img = null;
  a.frame = true; const r = await pushScanPage(flat, prefs.mode, prefs.contrast, prefs.sharpen, { scroll: false, undo, frame: { id: a.id, quad, turn: 0 } }); await r.framed; return { ...r, found };
}
export async function quickFlat(a) { const img = await imageOf(a.id); if (!img) return null; const { quad, found } = findPage(img); let f = img; if (found) { const [w, h] = outSize(quad, 900, img.width, img.height); f = warp(img, orderQuad(quad), w, h); } return smaller(f, 700)[0]; }
// Live camera (traces the page on the video, captures by itself) where the browser allows it; otherwise the phone's camera app.
export function startScan() { if (Live.liveSupported()) Live.openLive(); else $('#fileScan').click(); }
// four corners that could be a page's: none inside the others, no sides crossing, not a sliver (3.1.6: crossed ones were straightened
// into a torn triangle here, though the camera's own step already refused them)
export const pageLike = (q, W, H) => { let sg = 0; for (let i = 0; i < 4; i++) { const z = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]); if (Math.abs(z) < 1e-9 || sg && Math.sign(z) !== sg) return false; sg = Math.sign(z); } return area(q) > 0.01 * W * H; };
// the sheet closed with a card's front kept: it is still there – its back, or the front alone
const putAway = (silent) => { if (!silent && scanKind.front) setTimeout(() => { if (scanKind.front && !Live.liveOpen?.()) frontKept(); }, 0); };
function cropStage() {
  openSheet('Scan · edges', (b) => {
    const W = st.full.width, H = st.full.height;
    const box = el('div', { class: 'scan-box' }), img = el('img', { class: 'scan-img', src: st.canvas.toDataURL('image/jpeg', 0.85), alt: 'Photo' });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'scan-ovl'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
    const poly = document.createElementNS(svg.namespaceURI, 'polygon'); poly.setAttribute('class', 'scan-poly'); svg.append(poly);
    const handles = st.quad.map((_, i) => { const c = document.createElementNS(svg.namespaceURI, 'circle'); c.setAttribute('class', 'scan-h'); c.dataset.i = i; svg.append(c); return c; });
    const draw = () => { poly.setAttribute('points', st.quad.map(p => p.join(',')).join(' ')); const r = Math.max(W, H) * 0.028; handles.forEach((c, i) => { c.setAttribute('cx', st.quad[i][0]); c.setAttribute('cy', st.quad[i][1]); c.setAttribute('r', r); });
      const bad = !pageLike(st.quad, W, H); next.classList.toggle('off', bad); next.setAttribute('aria-disabled', String(bad)); svg.classList.toggle('bad', bad); tell.textContent = bad ? 'These corners cross over or are too close together – put each one on its own corner of the page.' : st.found ? 'Page found. Drag a corner to adjust.' : 'Couldn’t find the page edges – drag the corners onto the page’s corners.'; tell.classList.toggle('warn-text', bad); };
    const tell = el('p', { class: 'hint', role: 'status' });
    const next = el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'scan-next', html: '<span>Straighten</span>' + icon('right'), onclick: () => { if (!pageLike(st.quad, W, H)) { toast('Those corners don’t make a page – move them onto the page’s corners.', true); return; } lookStage(); } });
    let drag = null;
    svg.addEventListener('pointerdown', (e) => { const t = e.target.closest?.('.scan-h'); const r = svg.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width * W, py = (e.clientY - r.top) / r.height * H;
      let i = t ? +t.dataset.i : -1; if (i < 0) { let bd = Infinity; st.quad.forEach((q, k) => { const dd = Math.hypot(q[0] - px, q[1] - py); if (dd < bd) { bd = dd; i = k; } }); if (bd > Math.max(W, H) * 0.12) return; }
      e.preventDefault(); drag = { i, id: e.pointerId }; try { svg.setPointerCapture(e.pointerId); } catch { } lp.show(st.quad[i][0], st.quad[i][1], e.clientX, e.clientY, W / r.width); });
    svg.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; st.hand = true; const r = svg.getBoundingClientRect(); st.quad[drag.i] = [clamp((e.clientX - r.left) / r.width * W, 0, W), clamp((e.clientY - r.top) / r.height * H, 0, H)]; draw();  lp.show(st.quad[drag.i][0], st.quad[drag.i][1], e.clientX, e.clientY, W / r.width); });
    const lp = loupe(st.canvas); const end = () => { drag = null; lp.hide(); }; svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    const gone = new MutationObserver(() => { if (!document.contains(svg)) { lp.remove(); gone.disconnect(); } }); gone.observe(document.body, { childList: true, subtree: true });
    box.append(el('div', { class: 'scan-frame' }, img, svg)); draw();
    b.append(tell, box,
      kindControls((k) => { setAuto(); draw(); if (k === 'book') toast('Book: both facing pages framed – they become two pages.'); }, 'tg'), // (what it is: a book frames both pages – 2.44.9)
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn small', 'data-act': 'redetect', text: 'Detect again', onclick: () => { setAuto(); st.hand = false; draw(); toast(st.found ? 'Page found.' : 'No clear page edge – set the corners by hand.', !st.found); } }),
        el('button', { type: 'button', class: 'btn small', 'data-act': 'whole', text: 'Whole photo', onclick: () => { st.quad = [[0, 0], [W, 0], [W, H], [0, H]]; st.hand = true; draw(); } })),
      el('div', { class: 'save-actions stick' }, next));
  }, { kind: 'scan', onClose: putAway });
}
let flat = null; // straightened full-size ImageData
// A scan holds ~100 MB of pixels (photo, copies for finding edges, straightened page): hand it all back when done.
function releaseScan() { if (st) freeCanvas(st.canvas); st = null; flat = null; }
function setAuto() { st.quad = autoQuad(); st.auto = orderQuad(st.quad.map(p => [...p])); st.hand = false; }
// are the corners elsewhere than where they were found? (3.8.1: however they got there, they are kept as set)
const moved = () => !!st.auto && orderQuad(st.quad.map(p => [...p])).some((p, i) => Math.hypot(p[0] - st.auto[i][0], p[1] - st.auto[i][1]) > Math.max(st.full.width, st.full.height) * 0.004);
function lookStage() {
  busy('Straightening…');
  setTimeout(() => {
    try { st.quad = orderQuad(st.quad); const [W, H] = outSize(st.quad, OUT_SIDE, st.full.width, st.full.height); ({ flat, angle: st.angle } = straighten(st.full, st.quad, W, H, st.hand || moved())); } finally { busy(null); }
    { const b = blurOf(flat); if (b) setTimeout(() => toast(`This page is ${b.split(' – ')[0].toLowerCase()}: check that it can be read, or take the photo again.`, true), 60); }
    openSheet('Scan · look', (b) => {
      const prev = el('canvas', { class: 'scan-prev' });
      const pk = Math.min(1, 900 / Math.max(flat.width, flat.height)), pw = Math.round(flat.width * pk), ph = Math.round(flat.height * pk);
      const small = (() => { const c = document.createElement('canvas'); c.width = flat.width; c.height = flat.height; c.getContext('2d').putImageData(flat, 0, 0); const s = document.createElement('canvas'); s.width = pw; s.height = ph; s.getContext('2d').drawImage(c, 0, 0, pw, ph); const d = s.getContext('2d').getImageData(0, 0, pw, ph); freeCanvas(c); freeCanvas(s); return d; })();
      prev.width = pw; prev.height = ph;
      let t; const show = () => { clearTimeout(t); t = setTimeout(() => prev.getContext('2d').putImageData(enhance(small, st.mode, st.contrast, st.sharpen), 0, 0), 30); };
      // the look (2.43.7): presets, Adjust, Reset, Before held (the photo straightened, as taken)
      const smallImg = small.getContext ? small.getContext('2d').getImageData(0, 0, small.width, small.height) : small;
      const look = lookControls({ change: () => { st.mode = prefs.mode; show(); }, before: (on) => { clearTimeout(t); if (on) prev.getContext('2d').putImageData(smallImg, 0, 0); else show(); }, chip: 'tg' });
      const chips = look, sliders = ''; look.paint(smallImg);
      b.append(el('div', { class: 'scan-box' }, prev), st.angle ? el('p', { class: 'hint', 'data-scan': 'level', text: `The text was sloping: page turned ${Math.abs(st.angle).toFixed(1)}° to level it.` }) : '', kindControls((k) => { const s = document.querySelector('#sheet [data-act="scan-add"] span'); if (s) s.textContent = k === 'book' ? 'Add 2 pages' : k === 'id' ? 'Keep the front' : 'Add page'; document.querySelector('#sheet [data-scan="card-back"]')?.remove(); }, 'tg'), scanKind.front ? el('p', { class: 'hint', 'data-scan': 'card-back', text: 'The card’s front is kept – this photo is its back.' }) : '', chips, sliders,
        el('div', { class: 'save-actions stick two' },
          el('button', { type: 'button', class: 'btn big', 'data-act': 'scan-back', html: icon('left') + '<span>Edges</span>', onclick: () => cropStage() }),
          el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'scan-add', html: icon('check') + `<span>${scanKind.k === 'book' ? 'Add 2 pages' : scanKind.k === 'id' && !scanKind.front ? 'Keep the front' : 'Add page'}</span>`, onclick: () => addPage() })));
      show();
    }, { kind: 'scan', onClose: putAway });
  }, 30);
}
// Clean a straightened page and add it to the open PDF (a new Scan.pdf when nothing is open). → { n, key, url }
// a picture → { bytes, mime, w, h, url } (or null: no memory for it)
async function encodeImg(img, mime, q) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  try { c.getContext('2d').putImageData(img, 0, 0); const bytes = await bytesOf(c, mime, q); if (!bytes) return null; const blob = new Blob([bytes], { type: mime }); return { blob, mime, w: c.width, h: c.height, url: URL.createObjectURL(blob) }; }
  catch { return null; } finally { freeCanvas(c); }
}
async function imageOf(asset) {
  const a = S.assets.get(asset); if (!a) return null;
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('picture could not be read')); i.src = a.url; });
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const out = g.getImageData(0, 0, c.width, c.height); freeCanvas(c); return out;
}
// ---------- the look of a page already in the document (2.43.7): a scan made here (from its picture as taken), or a
// photo page (from its picture). Presets and adjustments, Before held, Apply – or Apply to every scanned page.
// A PDF page that is only a picture (a scan saved as a PDF, no text on it) made a picture page, so Adjust can work on it
// – evening out its shadows like a page scanned here (2.46.6). Its own image, at up to 3000 px; what was put on it
// stays; Undo puts the PDF page back.
async function pictureFromPdfPage(e) {
  const Ocr = await import('./ocr.js?v=3.13.0'), St = await import('./state.js?v=3.13.0');
  if (await Ocr.pageHasText(e)) return null; // (text on it: a real PDF page – or a searchable scan, whose text would be lost)
  const m = await St.pageMeta(e), page = m.page; if (!page) return null;
  const ol = await page.getOperatorList(), O = pdfjsLib.OPS;
  if (!ol.fnArray.some(f => f === O.paintImageXObject || f === O.paintJpegXObject || f === O.paintInlineImageXObject)) return null;
  const vp0 = page.getViewport({ scale: 1, rotation: m.rotate }), k = Math.min(300 / 72, 3000 / Math.max(vp0.width, vp0.height)), vp = page.getViewport({ scale: k, rotation: m.rotate });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92)); freeCanvas(c); if (!blob) return null;
  const a = await fileToAsset(new File([blob], 'page.jpg', { type: 'image/jpeg' }));
  checkpoint();
  const w = vp0.width, h = vp0.height;
  Object.assign(e, { src: null, idx: 0, blank: { w, h }, scan: true }); // (a scan: its look starts as a scan's – light evened out)
  e.objs = [{ id: uid(), type: 'image', asset: a.id, rot: 0, rect: [0, 0, w, h], base: true }, ...(e.objs || [])];
  emit('pages'); return e.objs[0];
}
export async function adjustPage(e) {
  let base = e?.objs?.find(o => o.base && o.type === 'image');
  if (!base && e?.src) { busy('Reading the page’s picture…'); try { base = await pictureFromPdfPage(e); } catch (err) { console.warn(err); } finally { busy(null); } }
  if (!base) { toast(e?.src ? 'Adjust works on scanned and photo pages – this page has text and drawings of its own, not just a picture.' : 'This page has no picture to adjust.', true); return; }
  busy('Opening the page…');
  let srcImg = null;
  try { srcImg = await imageOf(e.look?.src || base.asset); } catch { } finally { busy(null); }
  if (!srcImg) { toast('The page’s picture could not be read on this device.', true); return; }
  const look = { mode: e.look?.mode || (e.scan ? 'autocolor' : 'original'), contrast: e.look?.contrast ?? 0.5, sharpen: e.look?.sharpen ?? 0.5, adj: { ...ADJ0, ...(e.look?.adj || {}) } };
  const n = S.pages.indexOf(e) + 1;
  let geom = null, pk = 1, small = null; const shrink = () => { pk = Math.min(1, 900 / Math.max(srcImg.width, srcImg.height)); small = (() => { const a = document.createElement('canvas'); a.width = srcImg.width; a.height = srcImg.height; a.getContext('2d').putImageData(srcImg, 0, 0); const b = document.createElement('canvas'); b.width = Math.round(srcImg.width * pk); b.height = Math.round(srcImg.height * pk); const g = b.getContext('2d', { willReadFrequently: true }); g.drawImage(a, 0, 0, b.width, b.height); const out = g.getImageData(0, 0, b.width, b.height); freeCanvas(a); freeCanvas(b); return out; })(); }; shrink();
  openSheet(`Adjust page ${n}`, (b) => {
    const prev = el('canvas', { class: 'scan-prev', 'data-scan': 'adjust-prev' }); prev.width = small.width; prev.height = small.height;
    let t; const show = () => { clearTimeout(t); t = setTimeout(() => { try { prev.getContext('2d').putImageData(enhance(small, look.mode, look.contrast, look.sharpen, { adj: look.adj }), 0, 0); } catch { } }, 30); };
    const ctl = lookControls({ change: show, before: (on) => { clearTimeout(t); if (on) prev.getContext('2d').putImageData(small, 0, 0); else show(); }, chip: 'tg', look });
    ctl.paint(small); const others = S.pages.filter(p => p !== e && p.look?.src);
    const edgeB = el('button', { type: 'button', class: 'btn', 'data-act': 'look-edges', html: icon('crop') + '<span>Corners</span>', title: 'Move the page’s corners and straighten it again', onclick: async () => {
      let r = null; try { r = await editEdges(e); } catch (er) { toast('The page could not be straightened: ' + (er.message || er), true); } if (!r) return;
      if (geom?.frame.canvas && geom.frame.canvas !== r.frame.canvas) freeCanvas(geom.frame.canvas); geom = r; srcImg = r.flat; shrink(); prev.width = small.width; prev.height = small.height; show(); ctl.paint(small); toast('Straightened from your corners – tap Apply to keep it.');
    } });
    b.append(el('div', { class: 'scan-box' }, prev), el('p', { class: 'hint', text: e.look?.src ? 'Changed from the page’s picture as it was taken – nothing is lost, and it can be changed again.' : 'Changed from the page’s picture as it is now.' }), el('div', { class: 'row' }, edgeB), ctl,
      el('div', { class: 'save-actions stick' },
        others.length ? el('button', { type: 'button', class: 'btn big', 'data-act': 'look-all', text: `Apply to all ${others.length + 1} scanned pages`, onclick: () => apply([e, ...others]) }) : null,
        el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'look-apply', html: icon('check') + '<span>Apply</span>', onclick: () => apply([e]) })));
    show();
  }, { kind: 'adjust' });
  async function apply(pages) {
    busy(pages.length > 1 ? `Applying to ${pages.length} pages…` : 'Applying…');
    let done = 0, failed = 0;
    try {
      checkpoint();
      for (const p of pages) {
        const bo = p.objs.find(o => o.base && o.type === 'image'); if (!bo) continue;
        if (p === e && geom) { await applyEdges(e, geom, { mode: look.mode, contrast: look.contrast, sharpen: look.sharpen, adj: { ...look.adj } }); geom = null; done++; continue; }
        const img = p === e ? srcImg : await imageOf(p.look?.src || bo.asset).catch(() => null); if (!img) { failed++; continue; }
        const make = (scale) => { try { return enhance(img, look.mode, look.contrast, look.sharpen, { adj: look.adj, scale }); } catch (er) { if (scale > 1 && er instanceof RangeError) return null; throw er; } };
        const res = (look.mode === 'bw' ? make(2) : null) || make(1);
        const enc = await encodeImg(res, look.mode === 'bw' ? 'image/png' : 'image/jpeg', OUT_Q); if (!enc) { failed++; continue; }
        const id = uid('a'); S.assets.set(id, { id, ...enc, ...(look.mode === 'bw' ? { bw: true } : {}) });
        bo.asset = id; p.look = { ...(p.look || {}), src: p.look?.src || null, mode: look.mode, contrast: look.contrast, sharpen: look.sharpen, adj: { ...look.adj } };
        if (!p.look.src) { delete p.look.src; } // (a photo page: changed from its picture as it is)
        done++;
      }
    } finally { busy(null); }
    emit('pages'); S.dirty = true; updateChrome(); closeSheet();
    toast(failed ? `${done} page${done === 1 ? '' : 's'} changed; ${failed} could not be (not enough memory).` : `${done === 1 ? 'Page' : `${done} pages`} changed – Undo puts ${done === 1 ? 'it' : 'them'} back.`, !!failed);
  }
}
export const SCAN_QUALITIES = [['crisp', 'Crisp', 0.92], ['balanced', 'Balanced', 0.82], ['small', 'Small', 0.62]];
export function scanQuality(v) {
  if (v && SCAN_QUALITIES.some(q => q[0] === v)) { try { localStorage.setItem('pdfstudio.scanQuality', v); } catch { } }
  let cur = 'balanced';
  try { const s = localStorage.getItem('pdfstudio.scanQuality'); if (SCAN_QUALITIES.some(q => q[0] === s)) cur = s; } catch { }
  const found = SCAN_QUALITIES.find(q => q[0] === cur) || SCAN_QUALITIES[1];
  return { id: found[0], label: found[1], q: found[2] };
}
export async function reapplyFilterToPages(entries, mode, qOverride) {
  const q = typeof qOverride === 'number' ? qOverride : scanQuality().q;
  let done = 0;
  for (const p of entries) {
    const bo = p?.objs?.find(o => o.base && o.type === 'image'); if (!bo) continue;
    const img = await imageOf(p.look?.src || bo.asset).catch(() => null); if (!img) continue;
    const adj = { ...ADJ0, ...(p.look?.adj || {}) };
    const contrast = p.look?.contrast ?? prefs.contrast ?? 0.5;
    const sharpen = p.look?.sharpen ?? prefs.sharpen ?? 0.5;
    const make = (scale) => { try { return enhance(img, mode, contrast, sharpen, { adj, scale }); } catch (er) { if (scale > 1 && er instanceof RangeError) return null; throw er; } };
    const res = (mode === 'bw' ? make(2) : null) || make(1);
    const enc = await encodeImg(res, mode === 'bw' ? 'image/png' : 'image/jpeg', q); if (!enc) continue;
    const id = uid('a'); S.assets.set(id, { id, ...enc, ...(mode === 'bw' ? { bw: true } : {}) });
    bo.asset = id;
    p.look = { ...(p.look || {}), src: p.look?.src || null, mode, contrast, sharpen, adj };
    if (!p.look.src) delete p.look.src;
    done++;
  }
  if (done) { emit('pages'); S.dirty = true; updateChrome(); }
  return done;
}
// ---------- the whole picture a page was cut from (3.1.4) ----------
// kept with the page while the app is open, so its corners can be moved again at any time (Adjust scan, or the pages taken in the
// camera). Not written into the saved file. Together at most about 90 MB: then the oldest are let go.
const framesFit = () => { const all = [...S.assets.values()].filter(a => a.frame && a.blob); let sum = all.reduce((n, a) => n + a.blob.size, 0); while (sum > 90e6 && all.length > 1) { const a = all.shift(); sum -= a.blob.size; URL.revokeObjectURL(a.url); S.assets.delete(a.id); } };
async function keepFrame(f) {
  if (!f) return null; if (f.id) { framesFit(); return f; }
  try {
    const blob = await new Promise(r => f.canvas.toBlob(r, 'image/jpeg', 0.86)); if (!blob) return null;
    const id = uid('a'); S.assets.set(id, { id, blob, url: URL.createObjectURL(blob), mime: 'image/jpeg', w: f.canvas.width, h: f.canvas.height, frame: true });
    framesFit();
    return { id, quad: f.quad.map(p => p.slice()), turn: f.turn || 0 };
  } catch { return null; }
}
// the corners of a page already added, moved by hand: on the whole picture it was cut from where that is still here, else on the page's
// own picture. → { flat, frame } or null (cancelled)
export async function editEdges(e, host) {
  const base = e?.objs?.find(o => o.base && o.type === 'image'); if (!base) return null;
  await framing.get(e.key);
  let f = e.look?.frame && S.assets.get(e.look.frame.id) ? e.look.frame : null, img = null;
  busy('Opening the picture…'); try { img = await imageOf(f ? f.id : e.look?.src || base.asset); } finally { busy(null); }
  if (!img) { toast('The page’s picture could not be read on this device.', true); return null; }
  const W = img.width, H = img.height, c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(img, 0, 0);
  const { cornerEditor } = await import('./corners.js?v=3.13.0');
  const own = host ? null : el('div', { class: 'corner-screen' }); if (own) document.body.append(own);
  return new Promise((res, rej) => {
    let set = false; const esc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); ed.close(); } }; window.addEventListener('keydown', esc, true);
    const ed = cornerEditor(own || host, { canvas: c, quad: f ? f.quad : [[0, 0], [W, 0], [W, H], [0, H]],
      closed: () => { window.removeEventListener('keydown', esc, true); own?.remove(); setTimeout(() => { if (!set) { freeCanvas(c); res(null); } }, 0); },
      done: (q) => { set = true; busy('Straightening…'); setTimeout(() => { try {
        const [ow, oh] = outSize(q, OUT_SIDE, W, H); let { flat } = straighten(img, q, ow, oh, true); for (let k = 0; k < (f?.turn || 0); k++) flat = turnImage(flat, 1);
        // (no whole picture: the page's own picture is now the whole one)
        res({ flat, frame: { ...(f ? { id: f.id } : { canvas: c }), quad: q, turn: f?.turn || 0 } });
      } catch (er) { rej(er); } finally { busy(null); } }, 20); } });
  });
}
// a page cut anew: its picture, its size, and its words (read again)
export async function applyEdges(e, r, look = null) {
  const bo = e.objs.find(o => o.base && o.type === 'image'), L = look || { mode: e.look?.mode || (e.scan ? 'autocolor' : 'original'), contrast: e.look?.contrast ?? 0.5, sharpen: e.look?.sharpen ?? 0.5, adj: { ...ADJ0, ...(e.look?.adj || {}) } }, bw = L.mode === 'bw';
  busy('Applying…');
  try {
    const out = (bw ? (() => { try { return enhance(r.flat, L.mode, L.contrast, L.sharpen, { adj: L.adj, scale: 2 }); } catch { return null; } })() : null) || enhance(r.flat, L.mode, L.contrast, L.sharpen, { adj: L.adj });
    const enc = await encodeImg(out, bw ? 'image/png' : 'image/jpeg', OUT_Q), src = await encodeImg(r.flat, 'image/jpeg', 0.92), frame = await keepFrame(r.frame); if (!enc || !src) throw new Error('this device ran out of memory for the picture');
    if (r.frame.canvas) freeCanvas(r.frame.canvas);
    checkpoint();
    const id = uid('a'), sid = uid('a'); S.assets.set(id, { id, ...enc, ...(bw ? { bw: true } : {}) }); S.assets.set(sid, { id: sid, ...src, source: true });
    const B = e.blank, whole = B && bo.rect[0] < 2 && bo.rect[1] < 2 && bo.rect[2] > B.w - 2 && bo.rect[3] > B.h - 2;
    if (whole) {
      const [pw, ph] = pageFor(r.flat.width, r.flat.height), f0 = e.look?.frame, f1 = r.frame;
      // (marks stay on the words they were put on: page as it was → the whole picture → the page as it is cut now. Without the whole picture: moved in proportion, 3.14.0)
      let to = (x, y) => [x * pw / B.w, y * ph / B.h];
      if (f0 && f1?.id === f0.id && !(f0.turn || f1.turn)) { const M = homography(f0.quad, B.w, B.h), [a, b, c, d, e2, f, g, h] = homography(f1.quad, pw, ph);
        to = (x, y) => { const Y = B.h - y, w = M[6] * x + M[7] * Y + 1, u = (M[0] * x + M[1] * Y + M[2]) / w, v = (M[3] * x + M[4] * Y + M[5]) / w, A = a - g * u, B1 = b - h * u, C = u - c, D = d - g * v, E = e2 - h * v, F = v - f, q = A * E - B1 * D; return [(C * E - B1 * F) / q, ph - (A * F - C * D) / q]; }; }
      const pts = (l) => { const o = []; for (let i = 0; i + 1 < l.length; i += 2) o.push(...to(l[i], l[i + 1])); return o; }, box = (q) => { const p = [to(q[0], q[1]), to(q[2], q[1]), to(q[2], q[3]), to(q[0], q[3])], X = p.map(v => v[0]).sort((m, n) => m - n), Z = p.map(v => v[1]).sort((m, n) => m - n); return [(X[0] + X[1]) / 2, (Z[0] + Z[1]) / 2, (X[2] + X[3]) / 2, (Z[2] + Z[3]) / 2]; };
      for (const o of e.objs) { if (o === bo) continue; const k = o.rect && o.size ? (() => { const n = box(o.rect); return (n[3] - n[1]) / Math.max(1, o.rect[3] - o.rect[1]); })() : 1; if (o.rect) o.rect = box(o.rect); if (o.cover) o.cover = box(o.cover); if (o.quads) o.quads = o.quads.map(pts); if (o.paths) o.paths = o.paths.map(pts); if (o.pts) o.pts = pts(o.pts); if (k !== 1) for (const n of ['size', 'wrapW']) if (typeof o[n] === 'number') o[n] *= k; }
      e.crop = null; e.blank = { ...B, w: pw, h: ph }; bo.rect = [0, 0, pw, ph]; // (a crop belonged to the page as it was cut before)
    }
    else { const [x0, y0, x1, y1] = bo.rect, k = Math.min((x1 - x0) / r.flat.width, (y1 - y0) / r.flat.height), w = r.flat.width * k, h = r.flat.height * k; bo.rect = [(x0 + x1 - w) / 2, (y0 + y1 - h) / 2, (x0 + x1 + w) / 2, (y0 + y1 + h) / 2]; }
    bo.asset = id; e.look = { ...(e.look || {}), src: sid, ...L, adj: { ...L.adj }, frame }; if (!frame) delete e.look.frame;
    if (e.ocr || e.ocrTried) { delete e.ocr; delete e.ocrTried; setTimeout(() => readScans(), 600); }
    resetCaches(); emit('pages'); S.dirty = true; updateChrome();
  } finally { busy(null); }
}
export async function pushScanPage(flatImg, mode, contrast, sharpen, { scroll = true, frame = null, letter = false, undo = true } = {}) {
  const pre = arguments[4] && arguments[4].enhanced;
  // (written in the background: a busy browser may take seconds over it, and the page does not need it – only its Corners do)
  const framed = Promise.resolve(frame).then(keepFrame).catch(() => null);
  // the page picture → PNG / JPEG. Black & white is made at up to twice the photo's resolution; if this device has
  // not the memory for that (the picture cannot be made, or the browser cannot encode it), it is made again at the
  // photo's own resolution instead of failing (2.40.1)
  const q = scanQuality().q;
  const encode = async (res) => {
    const c = document.createElement('canvas'); c.width = res.width; c.height = res.height;
    try { c.getContext('2d').putImageData(res, 0, 0); return { bytes: await bytesOf(c, mode === 'bw' ? 'image/png' : 'image/jpeg', q), cw: c.width, ch: c.height }; }
    catch { return { bytes: null }; } finally { freeCanvas(c); }
  };
  const make = (scale) => { try { return enhance(flatImg, mode, contrast, sharpen, { scale }); } catch (e) { if (scale > 1 && e instanceof RangeError) return null; throw e; } };
  let res = (pre && (mode !== 'bw' || pre.width > flatImg.width) ? pre : null) || make(2) || make(1);
  let { bytes, cw, ch } = await encode(res);
  if (!bytes && mode === 'bw' && res.width > flatImg.width) { res = null; ({ bytes, cw, ch } = await encode(make(1))); }
  const mime = mode === 'bw' ? 'image/png' : 'image/jpeg'; // black & white: loss-free, written as 1-bit when saved
  if (!bytes) throw new Error('this device ran out of memory for the picture');
  const blob = new Blob([bytes], { type: mime }), id = uid('a'), url = URL.createObjectURL(blob); bytes = null; S.assets.set(id, { id, blob, mime, w: cw, h: ch, url, ...(mode === 'bw' ? { bw: true } : {}) });
  // the straightened picture, as taken, kept with the page: its look can be changed later from it, nothing lost (2.43.7)
  let look = null;
  try { const src = await encodeImg(flatImg, 'image/jpeg', 0.92); if (src) { const sid = uid('a'); S.assets.set(sid, { id: sid, ...src, source: true }); look = { src: sid, mode, contrast, sharpen, adj: { ...prefs.adj } }; } } catch { }
  const [pw, ph] = pageFor(cw, ch, letter ? null : S.pages.at(-1));
  const fresh = !S.pages.length;
  if (fresh) startDoc('Scan.pdf'); else if (undo) checkpoint(); // (a batch is one step to undo)
  const key = uid('p');
  S.pages.push({ key, src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, scan: true, ...(look ? { look } : {}), objs: [{ id: uid(), type: 'image', asset: id, rot: 0, rect: [0, 0, pw, ph], base: true }] });
  showEmpty(false); emit('pages'); S.dirty = true; updateChrome();
  const n = S.pages.length; if (scroll) setTimeout(() => scrollToPage(n - 1), 80);
  if (look) { const at = framed.then(f => { const e = S.pages.find(x => x.key === key); if (f && e?.look) e.look.frame = f; }); framing.set(key, at); at.finally(() => framing.delete(key)); }
  return { n, key, url, asset: id, framed };
}
// an ID card's front, kept until its back is there
function frontKept() {
  const only = async () => { const f = scanKind.front, frame = scanKind.frame; scanKind.front = scanKind.frame = null; closeSheet(true); if (f) { const k = scanKind.k; scanKind.k = 'doc'; try { await pushScanPage(f, prefs.mode, prefs.contrast, prefs.sharpen, { frame }); } finally { scanKind.k = k; } toast('The front added as a page.'); } };
  openSheet('Front of the card kept', (b) => {
    b.append(el('p', { class: 'hint', text: 'Now turn the card over and scan its back – both sides go on one page, at the card’s true size.' }),
      el('div', { class: 'save-actions' },
        el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'scan-back-side', html: icon('image') + '<span>Scan the back</span>', onclick: () => { closeSheet(true); startScan(); } }),
        el('button', { type: 'button', class: 'btn big wide', 'data-act': 'scan-front-only', text: 'Use the front only', onclick: only })));
  }, { kind: 'scan-done', compact: true, onClose: (silent) => { if (!silent) only(); } }); // (closed: the front is not lost)
}
// the file window closed without a photo: the same choice again
export function pickCancelled() { if (scanKind.front && !Live.liveOpen?.()) frontKept(); }
const framing = new Map(); // page → its whole picture still being written
async function addPage() {
  busy('Cleaning up the page…');
  try {
    await new Promise(r => setTimeout(r, 20));
    const got = await addScanned(flat, st.mode, st.contrast, st.sharpen, { frame: { canvas: st.canvas, quad: st.quad, turn: 0 } });
    { const hold = st.canvas; st.canvas = null; releaseScan(); Promise.resolve(got.framed || got.pages[0]?.framed).finally(() => freeCanvas(hold)); }
    if (got.front) { // an ID card's front: kept until its back is scanned
      frontKept();
      return;
    }
    readScans(); // (its words read in the background: searchable when saved)
    const n = got.pages.at(-1)?.n, what = got.pages.length > 1 ? `Pages ${n - 1} and ${n} (the two sides of the book)` : got.card ? `Page ${n} (both sides of the card)` : `Page ${n}`;
    openSheet(got.pages.length > 1 ? 'Pages added' : 'Page added', (b) => {
      b.append(el('p', { class: 'hint', text: `${what} added to ${S.fileName || 'the PDF'}.` }),
        el('div', { class: 'save-actions' },
          el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'scan-more', html: icon('image') + '<span>Scan another page</span>', onclick: () => { closeSheet(); startScan(); } }),
          el('button', { type: 'button', class: 'btn big wide', 'data-act': 'scan-done', text: 'Done', onclick: () => closeSheet() })));
    }, { kind: 'scan-done', compact: true });
  } catch (e) { console.warn(e); toast('The page could not be added: ' + (e.message || e), true); }
  finally { busy(null); }
}

// A PDF saved here with its scanned pages' pictures as taken (2.44.8): those pages come back as scanned pages, so their
// look can be changed again (Pages → Adjust scan). Only a page with nothing on it but its picture is taken back – one
// written or signed on since shows as it was saved. Returns how many pages came back.
export async function restoreLooks(bytes, entries) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (findBytes(u8, 'PDFStudioScan') < 0) return 0; // (the engine's byte search: decoding the whole file to text cost ~50 ms a file, 2.46.6)
  let d; try { d = await PL.PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false }); } catch { return 0; }
  const N = PL.PDFName.of, pages = d.getPages(); let n = 0;
  for (let i = 0; i < pages.length && i < entries.length; i++) {
    try {
      const pg = pages[i], m = pg.node.lookupMaybe(N('PDFStudioScan'), PL.PDFDict); if (!m) continue;
      const res = pg.node.Resources(), fonts = res?.lookupMaybe(N('Font'), PL.PDFDict), xo = res?.lookupMaybe(N('XObject'), PL.PDFDict);
      const look = JSON.parse(m.lookup(N('Look')).decodeText());
      if ((fonts?.keys().length && !look.ocr) || (xo && xo.keys().length !== 1) || pg.node.Annots()?.size()) continue; // (written on since: shown as saved; the only words a kept page may have are its read ones)
      const raw = (k) => { const st = m.lookup(N(k)); return st instanceof PL.PDFRawStream ? st.contents : null; };
      const sb = raw('Src'), pb = raw('Pic'); if ((!sb && !look.photo) || !pb) continue;
      const sid = uid('a'), pid = uid('a'), pm = look.bw ? 'image/png' : (look.pic || 'image/jpeg');
      if (sb) { const sd = await dims(sb, 'image/jpeg'); if (!sd) continue; const blob = new Blob([sb], { type: 'image/jpeg' }); S.assets.set(sid, { id: sid, blob, mime: 'image/jpeg', w: sd[0], h: sd[1], url: URL.createObjectURL(blob), source: true }); }
      else if (!(await dims(pb, pm))) continue;
      // (a PNG kept by a version before 3.14.0 still has its notes in it – where and by whom it was taken: read like a new one)
      if (pm === 'image/png' && !look.bw) { const a = await fileToAsset(new File([pb], 'page.png', { type: pm })); S.assets.delete(a.id); S.assets.set(pid, { ...a, id: pid }); } else { const pblob = new Blob([pb], { type: pm }); S.assets.set(pid, { id: pid, blob: pblob, mime: pm, w: look.w, h: look.h, url: URL.createObjectURL(pblob), ...(look.bw ? { bw: true } : {}) }); }
      const { width: w, height: h } = pg.getMediaBox(), e = entries[i];
      Object.assign(e, { src: null, idx: 0, crop: null, blank: { w, h }, scan: look.photo ? !!look.scan : true, rot: (pg.getRotation().angle || 0) % 360,
        ...(sb ? { look: { src: sid, mode: look.mode, contrast: look.contrast, sharpen: look.sharpen, adj: look.adj || { ...ADJ0 } } } : {}),
        objs: [{ id: uid(), type: 'image', asset: pid, rot: look.rot || 0, rect: look.rect || [0, 0, w, h], base: true }], ...(look.ocr ? { ocr: look.ocr } : {}) });
      n++;
    } catch (err) { console.warn('a scanned page could not be taken back', err); }
  }
  return n;
}
async function dims(bytes, mime) { try { const b = await createImageBitmap(new Blob([bytes], { type: mime })); const r = [b.width, b.height]; b.close?.(); return r; } catch { return null; } }

// ---------------- what is being scanned (2.44.9) ----------------
// Document: one page per photo. Book: two facing pages in one photo – split at the fold into two pages. ID card: the
// front, then the back – both put on one Letter page at the card's true size (85.6 × 54 mm), so a print at 100 % is a
// true-size copy. Chosen for this visit only (every new visit starts on Document).
export const KINDS = [['doc', 'Document'], ['book', 'Book'], ['id', 'ID card']];
export const scanKind = { k: 'doc', front: null, frame: null };
export function kindControls(onchange, chip = 'cam-chip') {
  const row = el('div', { class: 'scan-kinds', role: 'group', 'aria-label': 'What you are scanning' });
  const mark = () => { for (const b of row.children) b.setAttribute('aria-pressed', String(b.dataset.kind === scanKind.k)); };
  for (const [k, l] of KINDS) row.append(el('button', { type: 'button', class: chip, 'data-kind': k, text: l, onclick: () => { scanKind.k = k; scanKind.front = scanKind.frame = null; mark(); onchange?.(k); } }));
  mark(); return row;
}
// the fold of an open book: the darkest narrow band of columns in the middle third (the shadow of the gutter); a spread
// with no shadow is split in the middle
export function gutterOf(img) {
  const W = img.width, H = img.height, d = img.data, x0 = Math.round(W * 0.35), x1 = Math.round(W * 0.65);
  const col = new Float32Array(W), step = Math.max(1, Math.round(H / 400));
  for (let x = x0; x < x1; x++) { let s = 0, n = 0; for (let y = Math.round(H * 0.1); y < H * 0.9; y += step) { const i = (y * W + x) * 4; s += d[i] + d[i + 1] + d[i + 2]; n++; } col[x] = s / n / 3; }
  const r = Math.max(2, Math.round(W / 200)); let best = Math.round(W / 2), bv = Infinity, sum = 0, cnt = 0;
  for (let x = x0; x < x1; x++) sum += col[x], cnt++;
  const avg = sum / cnt;
  for (let x = x0 + r; x < x1 - r; x++) { let s = 0; for (let k = -r; k <= r; k++) s += col[x + k]; s /= 2 * r + 1; if (s < bv) { bv = s; best = x; } }
  return avg - bv > 12 ? best : Math.round(W / 2); // (a clear shadow – else the middle)
}
function cropImg(img, x0, x1) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0);
  try { return c.getContext('2d').getImageData(x0, 0, x1 - x0, img.height); } finally { freeCanvas(c); }
}
export function splitSpread(img) { const g = gutterOf(img), m = Math.max(2, Math.round(img.width * 0.006)); return [cropImg(img, 0, Math.max(1, g - m)), cropImg(img, Math.min(img.width - 1, g + m), img.width)]; }
// the card's two sides on one Letter page at 300 dpi, true size, one above the other, centred
export function idPage(front, back) {
  const DPI = 300, W = Math.round(8.5 * DPI), H = 11 * DPI, cw = Math.round(85.6 / 25.4 * DPI);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  const place = (img, top) => {
    const t = document.createElement('canvas'); t.width = img.width; t.height = img.height; t.getContext('2d').putImageData(img, 0, 0);
    const turn = img.height > img.width; // (a card photographed upright: laid on its long side)
    const iw = turn ? img.height : img.width, ih = turn ? img.width : img.height, w = cw, h = Math.round(cw * ih / iw), x = Math.round((W - w) / 2);
    g.save(); g.beginPath(); { const r = cw * 3.18 / 85.6; if (g.roundRect) g.roundRect(x, top, w, h, r); else g.rect(x, top, w, h); } g.clip(); // (a card's corners are round: the table showed in them)
    if (turn) { g.translate(x + w / 2, top + h / 2); g.rotate(-Math.PI / 2); g.drawImage(t, -h / 2, -w / 2, h, w); } else g.drawImage(t, x, top, w, h); g.restore();
    freeCanvas(t); return h;
  };
  const top = Math.round(1.25 * DPI), h1 = place(front, top); place(back, top + h1 + Math.round(0.5 * DPI));
  try { return g.getImageData(0, 0, W, H); } finally { freeCanvas(c); }
}
// a straightened photo added as what is being scanned → { pages: [pushScanPage results], front: true when only a card's
// front was taken (kept until its back comes) }
export async function addScanned(flat, mode, contrast, sharpen, opts = {}) {
  if (scanKind.k === 'book') {
    const [a, b] = splitSpread(flat).map(flattenPage), o = { ...opts, enhanced: null, frame: null };
    return { pages: [await pushScanPage(a, mode, contrast, sharpen, o), await pushScanPage(b, mode, contrast, sharpen, o)] };
  }
  if (scanKind.k === 'id') {
    if (!scanKind.front) { scanKind.front = flat; scanKind.frame = keepFrame(opts.frame); return { pages: [], front: true, framed: scanKind.frame }; }
    const page = idPage(scanKind.front, flat); scanKind.front = scanKind.frame = null; // (both sides on one page: their corners are set in the check step)
    return { pages: [await pushScanPage(page, mode, contrast, sharpen, { ...opts, enhanced: null, frame: null, letter: true })], card: true }; // (true size on Letter, whatever the page before it)
  }
  return { pages: [await pushScanPage(flat, mode, contrast, sharpen, opts)] };
}

// an open book (2.44.9): the fold's shadow can look like a page's edge, so one page alone may be found. The page beside
// it – the same size, mirrored over the fold – is looked at: paper there (about as light as the page found) → the
// outline takes in both pages. A quad that is already the whole spread has desk beside it, and stays as it is.
export function spreadQuad(img, q0) {
  const q = orderQuad(q0), [tl, tr, br, bl] = q, W = img.width, H = img.height, d = img.data;
  const at = (P, u, v) => { const a = [P[0][0] + (P[1][0] - P[0][0]) * u, P[0][1] + (P[1][1] - P[0][1]) * u], b = [P[3][0] + (P[2][0] - P[3][0]) * u, P[3][1] + (P[2][1] - P[3][1]) * u]; return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v]; };
  const lum = (P) => { let s = 0, n = 0, out = 0; for (let i = 1; i < 9; i++) for (let j = 1; j < 9; j++) { const [x, y] = at(P, i / 9, j / 9); if (x < 0 || y < 0 || x >= W || y >= H) { out++; continue; } const k = ((y | 0) * W + (x | 0)) * 4; s += (d[k] + d[k + 1] + d[k + 2]) / 3; n++; } return { m: n ? s / n : 0, out: out / 64 }; };
  const me = lum(q).m, sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const L = [sub(tl, sub(tr, tl)), tl, bl, sub(bl, sub(br, bl))], R = [tr, add(tr, sub(tr, tl)), add(br, sub(br, bl)), br];
  const ok = (P) => { const r = lum(P); return r.out < 0.15 && r.m > me * 0.8 ? r.m : 0; };
  const l = ok(L), r = ok(R); if (!l && !r) return q;
  const clampP = ([x, y]) => [Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y))];
  return (l >= r ? [L[0], tr, br, L[3]] : [tl, R[1], R[2], bl]).map(clampP);
}

// ---------------- after scanning (2.45.0) ----------------
// The scanned pages' words are read in the background as soon as the camera is closed (or a page from the library is
// added), so the saved PDF can be searched and its words copied in any app – no step to remember. While the camera is
// open nothing is read (it would slow the camera down).
export function readScans() {
  if (Live.liveState()?.running) return;
  import('./ocr.js?v=3.13.0').then(O => O.autoRead(() => !Live.liveState()?.running, (e) => nameFromScan(e))).catch(() => { });
}
// A new scan is named from its first page: the date and the page's heading (the biggest words near its top), e.g.
// "2026-12-10 Laboratory Requisition.pdf" – only while it still has the name it was given ("Scan.pdf"); the name can
// be changed when saving as always.
export function scanName(e, date = new Date()) {
  const d = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const words = e?.ocr?.words || [], H = e?.blank?.h || 792, lines = new Map();
  for (const w of words) { const L = lines.get(w.l) || { ws: [], h: 0, y: 0, c: 0 }; L.ws.push(w); lines.set(w.l, L); }
  let best = null;
  for (const L of lines.values()) {
    L.ws.sort((a, b) => a.a[0] - b.a[0]);
    const y = L.ws.reduce((s, w) => s + w.a[1], 0) / L.ws.length; if (y < H * 0.55) continue; // (the top part of the page only)
    const real = L.ws.filter(w => /^[A-Za-z][A-Za-z'’-]{2,}$/.test(w.t.replace(/[.,:;]+$/, '')) && (w.c ?? 100) >= 70);
    if (real.length < 2) continue;
    const h = L.ws.reduce((s, w) => s + w.h, 0) / L.ws.length, score = h * (1 + 0.15 * (y / H));
    if (!best || score > best.score) best = { score, text: L.ws.map(w => w.t).join(' ') };
  }
  let t = (best?.text || '').replace(/[^A-Za-z0-9&'’ -]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > 48) t = t.slice(0, 48).replace(/\s+\S*$/, '');
  return `${d} ${t || 'Scan'}.pdf`;
}
function nameFromScan(e) {
  if (e !== S.pages[0] || S.fileName !== 'Scan.pdf' || !e.scan) return;
  S.fileName = scanName(e); updateChrome(); toast(`Named “${S.fileName}” – the name can be changed when saving.`);
}

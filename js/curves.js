// A page that does not lie flat (a book's page running into its spine, a sheet that curls) is photographed with its lines of text bent (3.5.0). The lines
// themselves show how: each is followed along its length, one smooth bend for the whole page is laid through all of them, and the page is
// pushed back by it. Only when there are enough lines, they agree, and they come out straight – any other page is left exactly as it is.
const K = 5; // (the bend along a line: five smooth shapes; down the page it changes evenly)
const legendre = (u) => { const p = [1, u]; for (let n = 1; n < K; n++) p.push(((2 * n + 1) * u * p[n] - n * p[n - 1]) / (n + 1)); return p; };
const row = (u, v) => { const p = legendre(u), o = []; for (let k = 1; k <= K; k++) o.push(p[k], p[k] * v, p[k] * (v * v - 0.33)); return o; };
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]]; if (Math.abs(M[i][i]) < 1e-9) return null; for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; if (f) for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; } } const x = new Array(n); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; } return x; }
function box(src, w, h, r) { const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1; for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } } for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } } return o; }
// the bend of a page (a flat picture, the text about level) → { at(x, y): how far the page's own line lies below where it belongs, in parts of the height } or null
export function bendOf(img) {
  const W0 = img.width, H0 = img.height, w = Math.min(900, W0), k = w / W0, h = Math.round(H0 * k); if (w < 300 || h < 300) return null; const s = img.data, g = new Float32Array(w * h), q = Math.max(1, Math.round(1 / k));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0, n = 0; const X = Math.floor(x / k), Y = Math.floor(y / k); for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const o = 4 * (Math.min(H0 - 1, Y + j) * W0 + Math.min(W0 - 1, X + i)); a += 0.299 * s[o] + 0.587 * s[o + 1] + 0.114 * s[o + 2]; n++; } g[y * w + x] = a / n; }
  const bg = box(box(g, w, h, 14), w, h, 14), ink = new Uint8Array(w * h); let n = 0; const m = Math.round(w * 0.012); for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) { const i = y * w + x; if (g[i] < bg[i] * 0.8 && bg[i] - g[i] > 18) { ink[i] = 1; n++; } } if (n < 900 || n > w * h * 0.25) return null;
  // letters joined along the line into strips
  const R = Math.round(w * 0.0125), sm = new Uint8Array(w * h); for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) if (ink[y * w + x]) { if (x - last <= R) for (let t = last + 1; t < x; t++) sm[y * w + t] = 1; sm[y * w + x] = 1; last = x; } }
  const lab = new Int32Array(w * h), st = new Int32Array(w * h), pieces = [], step = 6, th = [];
  for (let i0 = 0; i0 < lab.length; i0++) {
    if (!sm[i0] || lab[i0]) continue; let t = 0, c = 0; const id = pieces.length + 1; st[t++] = i0; lab[i0] = id; let x0 = w, x1 = 0; const px = []; while (t) { const i = st[--t], x = i % w, y = (i - x) / w; px.push(i); c++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (x && sm[i - 1] && !lab[i - 1]) { lab[i - 1] = id; st[t++] = i - 1; } if (x < w - 1 && sm[i + 1] && !lab[i + 1]) { lab[i + 1] = id; st[t++] = i + 1; } if (y && sm[i - w] && !lab[i - w]) { lab[i - w] = id; st[t++] = i - w; } if (y < h - 1 && sm[i + w] && !lab[i + w]) { lab[i + w] = id; st[t++] = i + w; } }
    const P = { x0, x1, px, c }; pieces.push(P); if (x1 - x0 > w * 0.05 && c / (x1 - x0) < h * 0.035) th.push(c / (x1 - x0));
  }
  th.sort((a, b) => a - b); const T = th[th.length >> 1] || 0, L = [];
  for (const P of pieces) {
    const len = P.x1 - P.x0, thick = P.c / Math.max(1, len); if (len < w * 0.1 || thick > Math.max(5, T * 2)) continue; const nb = Math.ceil((len + 1) / step), sy = new Float64Array(nb), sn = new Float64Array(nb), lo = new Float64Array(nb).fill(1e9), hi = new Float64Array(nb).fill(-1); for (const i of P.px) { const x = i % w, y = (i - x) / w, b = Math.floor((x - P.x0) / step); sy[b] += y; sn[b]++; if (y < lo[b]) lo[b] = y; if (y > hi[b]) hi[b] = y; }
    const pts = []; for (let b = 1; b < nb - 1; b++) if (sn[b] >= step && hi[b] - lo[b] < Math.max(9, thick * 2.6)) pts.push([P.x0 + (b + 0.5) * step, sy[b] / sn[b]]); if (pts.length < 10) continue;
    // smoothed along the line: tall and hanging letters average out
    const sp = pts.map((p, i) => { let a = 0, m = 0; for (let j = Math.max(0, i - 4); j <= Math.min(pts.length - 1, i + 4); j++) if (Math.abs(pts[j][0] - p[0]) < step * 5) { a += pts[j][1]; m++; } return [p[0], a / m]; }); L.push({ pts: sp, len });
  }
  // (3.8.0: a page in narrow columns has no long lines, but very many short ones side by side: each tells the slope where it stands)
  let far = w * 0.28, long = L.filter(l => l.len > far); if (long.length < 5) { far = w * 0.13; long = L.filter(l => l.len > far); if (long.length < 40) return null; }
  const ys = long.map(l => l.pts[0][1]).sort((a, b) => a - b), ya = ys[0], yb = ys[ys.length - 1], cov = new Uint8Array(50); for (const l of long) for (const p of l.pts) cov[Math.floor(p[0] / w * 50)] = 1; const wide = cov.reduce((a, b) => a + b, 0) / 50; if (wide < 0.5 || yb - ya < h * 0.2) return null;
  const U = (x) => 2 * x / w - 1, Vv = (y) => 2 * y / h - 1; let ws = L.map(l => l.pts.map(() => 1)), sol = null, P = K * 3;
  const rms = (c) => { let s = 0, m = 0; const worst = []; for (const l of L) { const d = l.pts.map(p => p[1] - (c ? row(U(p[0]), Vv(p[1])).reduce((a, v, i) => a + v * c[i], 0) : 0)), a = d.reduce((x, y) => x + y, 0) / d.length; let q = 0; for (const v of d) q += (v - a) * (v - a); s += q; m += d.length; if (l.len > far) worst.push(Math.sqrt(q / d.length)); } worst.sort((a, b) => a - b); return [Math.sqrt(s / m), worst[Math.floor(worst.length * 0.8)]]; };
  for (let it = 0; it < 5; it++) {
    const A = Array.from({ length: P }, () => new Float64Array(P)), B = new Float64Array(P);
    L.forEach((l, li) => { const R = l.pts.map(p => row(U(p[0]), Vv(p[1]))), W = ws[li], tot = W.reduce((a, b) => a + b, 0) || 1, mr = new Float64Array(P); let my = 0; R.forEach((r, i) => { for (let j = 0; j < P; j++) mr[j] += W[i] * r[j]; my += W[i] * l.pts[i][1]; }); for (let j = 0; j < P; j++) mr[j] /= tot; my /= tot;
      R.forEach((r, i) => { const z = r.map((v, j) => v - mr[j]), y = l.pts[i][1] - my, wi = W[i]; for (let a = 0; a < P; a++) { const t = wi * z[a]; if (!t) continue; B[a] += t * y; for (let b = a; b < P; b++) A[a][b] += t * z[b]; } }); });
    const pn = L.reduce((s, l) => s + l.pts.length, 0); for (let a = 0; a < P; a++) { for (let b = 0; b < a; b++) A[a][b] = A[b][a]; A[a][a] += pn * (0.0004 + (a % 3 ? 0.002 : 0) + Math.floor(a / 3) * 0.0006); } sol = solve(A.map(r => [...r]), [...B]); if (!sol) return null;
    ws = L.map(l => { const d = l.pts.map(p => p[1] - row(U(p[0]), Vv(p[1])).reduce((a, v, i) => a + v * sol[i], 0)), a = [...d].sort((x, y) => x - y)[d.length >> 1]; return d.map(v => { const e = Math.abs(v - a); return e < 1.5 ? 1 : 1.5 / e; }); });
  }
  const [r0, w0] = rms(null), [r1, w1] = rms(sol), xs = L.flatMap(l => l.pts.map(p => p[0])).sort((a, b) => a - b), xa = xs[Math.floor(xs.length * 0.005)], xb = xs[Math.floor(xs.length * 0.995)];
  const dy = (x, y) => row(U(Math.min(xb, Math.max(xa, x))), Vv(Math.min(yb + h * 0.03, Math.max(ya - h * 0.03, y)))).reduce((a, v, i) => a + v * sol[i], 0);
  let most = 0; for (const y of [ya, (ya + yb) / 2, yb]) { const d = []; for (let i = 0; i <= 20; i++) d.push(dy(xa + (xb - xa) * i / 20, y)); most = Math.max(most, Math.max(...d) - Math.min(...d)); }
  const info = { r0, r1, w0, w1, most, lines: long.length, wide };
  if (most < 4.5 || r0 < (long.length >= 60 ? 0.5 : 0.75) || r1 > r0 * (long.length >= 60 ? 0.82 : 0.5) || w1 > 2.2 || w1 > w0 * (long.length >= 60 ? 0.86 : 0.55) || most > h * 0.12) return { flat: true, ...info };
  // the middle of the page stays where it is
  const mid = dy((xa + xb) / 2, h / 2); return { ...info, at: (x, y) => (dy(x * w, y * h) - mid) / h };
}
// ---------- the paper's own edges (3.8.0) ----------
// A page seen from its four corners is taken to have straight sides. A card that curls, a sheet with a lifted corner has bent ones: the floor shows inside
// the corners, and what is printed near them is bent with them. Each side is followed on the photo, a little way in and out from where it should run, as the
// smoothest line between paper and what is not paper. → { top, foot, left, right: how far the side lies from straight at 0 … 1 along it (parts of the page's
// height for top and foot, of its width for left and right), most } or null when the sides cannot be told or are straight
// at(x, y): the photo's place of a point of the straight page (0 … 1 across and down, also a little outside)
export function edgesOf(img, at, ratio, hand) { // (hand: the corners were set by hand – perhaps on purpose inside the paper: a side that runs elsewhere is left where it was put)
  const k = Math.min(1, 1500 / Math.max(img.width, img.height)), sw = Math.round(img.width * k), sh = Math.round(img.height * k), S = new Float32Array(sw * sh * 3), s = img.data, st = 1 / k; // (a small copy, evened out)
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let r = 0, g = 0, b = 0, n = 0; const y0 = Math.floor(y * st), y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * st))), x0 = Math.floor(x * st), x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * st))); for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const o = 4 * (j * img.width + i); r += s[o]; g += s[o + 1]; b += s[o + 2]; n++; } const o = 3 * (y * sw + x); S[o] = r / n; S[o + 1] = g / n; S[o + 2] = b / n; }
  const pick = (u, v, c) => { let [x, y] = at(u, v); x = x * k - 0.5; y = y * k - 0.5; if (x < 0 || y < 0 || x > sw - 1.001 || y > sh - 1.001) return false; const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, o = 3 * (j * sw + i); for (let z = 0; z < 3; z++) c[z] = (S[o + z] * (1 - a) + S[o + 3 + z] * a) * (1 - b) + (S[o + 3 * sw + z] * (1 - a) + S[o + 3 * sw + 3 + z] * a) * b; return true; };
  const N = 72, long = Math.max(1, ratio), reach = 0.085, unit = 0.0016; // (parts of the page's width; one step in or out)
  let wrong = false;
  const side = (P, depth, len) => { // P(along, in): a point; in = parts of `depth` from the side inwards
    const step = unit * long / Math.max(1, depth) , M = Math.round(reach / unit), IN = Math.round(M * 1.25), T = M + IN + 1, cost = new Float32Array(N * T).fill(-1e3), c = [0, 0, 0], ok = new Uint8Array(N), seen = [];
    for (let a = 0; a < N; a++) {
      const al = (a + 0.5) / N, col = new Float32Array((T + 40) * 3), has = new Uint8Array(T + 40); for (let t = 0; t < T + 40; t++) if (pick(...P(al, (t - M - 8) * step), c)) { col.set(c, 3 * t); has[t] = 1; }
      // the paper here: the light end of what lies further in
      const L = []; for (let t = T - 8; t < T + 40; t++) if (has[t]) L.push([col[3 * t] + col[3 * t + 1] + col[3 * t + 2], t]); if (L.length < 20) continue; L.sort((p, q) => q[0] - p[0]); const near = L.slice(Math.floor(L.length * 0.1), Math.floor(L.length * 0.45)), pap = [0, 1, 2].map(z => near.reduce((m, [, t]) => m + col[3 * t + z], 0) / near.length);
      seen[a] = { col, has, pap };
      const off = (t) => Math.max(Math.abs(col[3 * t] - pap[0]), Math.abs(col[3 * t + 1] - pap[1]), Math.abs(col[3 * t + 2] - pap[2])), sum = new Float32Array(T + 41), cnt = new Uint16Array(T + 41); for (let t = 0; t < T + 40; t++) { sum[t + 1] = sum[t] + (has[t] ? Math.min(90, off(t)) : 0); cnt[t + 1] = cnt[t] + has[t]; }
      const mean = (p, q) => cnt[q] - cnt[p] < (q - p) * 0.6 ? null : (sum[q] - sum[p]) / (cnt[q] - cnt[p]); let best = -1e3;
      for (let t = 0; t < T; t++) { const i = t + 8, out = mean(i - 7, i), inn = mean(i, i + 6), far = mean(i, i + 26); if (out == null || inn == null) continue; const v = out - inn * 1.2 - Math.max(0, (far ?? 0) - 30) * 0.5; cost[a * T + t] = v; if (v > best) best = v; } ok[a] = best > 16 ? 1 : 0;
    }
    // the smoothest strong line along the side
    const D = new Float32Array(N * T).fill(-1e9), B = new Int8Array(N * T), J = 4; for (let t = 0; t < T; t++) D[t] = Math.max(-6, cost[t]); for (let a = 1; a < N; a++) for (let t = 0; t < T; t++) { let b = -1e9, w = 0; for (let j = -J; j <= J; j++) { const q = t + j; if (q < 0 || q >= T) continue; const v = D[(a - 1) * T + q] - Math.abs(j) * 2.2 - (Math.abs(j) > 2 ? 4 : 0); if (v > b) { b = v; w = j; } } D[a * T + t] = b + Math.max(-6, cost[a * T + t]); B[a * T + t] = w; }
    let t = 0; for (let q = 1; q < T; q++) if (D[(N - 1) * T + q] > D[(N - 1) * T + t]) t = q; const path = new Float32Array(N), sure = new Uint8Array(N); for (let a = N - 1; a >= 0; a--) { path[a] = t; sure[a] = ok[a] && cost[a * T + t] > 14 && t > 1 && t < T - 2 ? 1 : 0; t += B[a * T + t]; }
    const good = sure.reduce((p, q) => p + q, 0) / N; if (good < 0.62) return null;
    // smoothed: at each place a short straight piece through the sure points around it
    const R = 6.5, sm = (a) => { let w = 0, x = 0, y = 0, xx = 0, xy = 0; for (let i = 0; i < N; i++) { if (!sure[i]) continue; const d = (i - a) / R, g = Math.exp(-d * d / 2); if (g < 0.01) continue; w += g; x += g * (i - a); y += g * path[i]; xx += g * (i - a) * (i - a); xy += g * (i - a) * path[i]; } const q = w * xx - x * x; return w < 0.8 ? null : q > 1e-3 * w * w ? (y * xx - x * xy) / q : y / w; };
    let o = Array.from({ length: N }, (_, a) => sm(a)); if (o.some(v => v == null)) return null; const left = []; for (let i = 0; i < N; i++) if (sure[i]) left.push(Math.abs(path[i] - o[i])); left.sort((p, q) => p - q); const lim = Math.max(1.6, left[left.length >> 1] * 3.5); for (let i = 0; i < N; i++) if (sure[i] && Math.abs(path[i] - o[i]) > lim) sure[i] = 0; o = Array.from({ length: N }, (_, a) => sm(a)); if (o.some(v => v == null) || left[Math.floor(left.length * 0.8)] > 5) return null;
    // a side that comes in from the corners (3.8.1): what lies between is the floor, as it is further out. A card's own print – its picture, a band of colour – with paper between it
    // and the edge is no edge, and nothing else read from this photo is trusted then
    { const mean = (a, p, q) => { const { col, has } = seen[a], m = [0, 0, 0]; let n = 0; for (let t = Math.max(0, Math.round(p) + 8); t < Math.round(q) + 8; t++) if (has[t]) { n++; for (let z = 0; z < 3; z++) m[z] += col[3 * t + z]; } return n < 3 ? null : m.map(v => v / n); }, far = (p, q) => Math.max(...p.map((v, z) => Math.abs(v - q[z])));
      let n = 0, odd = 0; for (let a = 0; a < N; a++) { if (!sure[a] || o[a] - M < 6) continue; const w = mean(a, M + 1, o[a] - 1), u = mean(a, M - 24, M - 5); if (!w || !u) continue; n++; if (far(w, u) > Math.max(34, far(w, seen[a].pap) * 0.35)) odd++; } if (n >= 5 && odd > n * 0.4) { wrong = true; return null; } }
    const val = o.map(v => (v - M) * step); for (let a = 0; a + 12 < N; a++) if (Math.abs(val[a + 12] - val[a]) > 0.3 * len / 6) { wrong = true; return null; } // (paper bends gently: a side does not turn off by seventeen degrees)
    if (hand && (Math.abs(val[0]) > 0.018 || Math.abs(val[N - 1]) > 0.018 || val.reduce((p, q) => p + Math.abs(q), 0) / N > 0.03)) return null; return (u) => { const x = u * N - 0.5, i = Math.min(N - 2, Math.max(0, Math.floor(x))); return val[i] + (val[i + 1] - val[i]) * (x - i); }; // (straight on past the last point: the corner itself)
  };
  const H = Math.max(0.2, ratio), top = side((a, t) => [a, t / H], 1, 1), foot = side((a, t) => [a, 1 - t / H], 1, 1), left = side((a, t) => [t, a], 1, H), right = side((a, t) => [1 - t, a], 1, H), n = [top, foot, left, right].filter(Boolean).length; if (wrong || n < 2 || (n === 2 && !(top && foot) && !(left && right))) return null;
  const z = () => 0, E = { top: top ? (u) => top(u) / H : z, foot: foot ? (u) => -foot(u) / H : z, left: left || z, right: right ? (u) => -right(u) : z, sides: n }; let most = 0, inner = 0; for (let i = 0; i <= 20; i++) { const u = i / 20; most = Math.max(most, Math.abs(E.top(u)) * H, Math.abs(E.foot(u)) * H, Math.abs(E.left(u)), Math.abs(E.right(u))); if (i > 1 && i < 19) inner = Math.max(inner, Math.abs(E.top(u)) * H, Math.abs(E.foot(u)) * H, Math.abs(E.left(u)), Math.abs(E.right(u))); }
  if (inner < 0.005 && most < 0.02) return null; // (straight all along, and a little in at the very ends: a card's round corners, 3.14.0)
  E.most = most; return E; // (most: in parts of the width)
}
// where a point of the flat page (0 … 1) lies on the page with bent sides: between the two sides, in proportion
export const bentAt = (E) => (u, v) => [u + E.left(v) * (1 - u) + E.right(v) * u, v + E.top(u) * (1 - v) + E.foot(u) * v];
// → the page pushed flat, or the picture itself when it needs nothing
export function flattenPage(img) {
  let B = null; try { B = bendOf(img); } catch (e) { console.warn('bend', e); } if (!B?.at) return img;
  const W = img.width, H = img.height, s = img.data, out = new ImageData(W, H), d = out.data, GX = 24, GY = 12, G = []; for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) G.push(B.at(i / GX, j / GY) * H);
  // where a point of the flat page was: its line lies lower by the bend there (asked again at that place, so it holds for a bend that changes down the page)
  const lift = (x, y) => { const gx = Math.min(GX - 1e-6, Math.max(0, x / W * GX)), gy = Math.min(GY - 1e-6, Math.max(0, y / H * GY)), i = gx | 0, j = gy | 0, a = gx - i, b = gy - j, o = j * (GX + 1) + i; return (G[o] * (1 - a) + G[o + 1] * a) * (1 - b) + (G[o + GX + 1] * (1 - a) + G[o + GX + 2] * a) * b; };
  const cell = 16, cw = Math.ceil(W / cell) + 1, ch = Math.ceil(H / cell) + 1, D = new Float32Array(cw * ch); for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const x = i * cell, y = j * cell; let t = lift(x, y); t = lift(x, y + t); t = lift(x, y + t); D[j * cw + i] = t; }
  // beyond the top or the foot of the picture there is only more paper: its colour just inside, evened out along the edge
  const E = Math.max(4, Math.round(H * 0.008)), rim = [E, H - 1 - E].map((y0) => { const a = new Float32Array(W * 3), o = new Float32Array(W * 3), R = Math.round(W * 0.02); for (let x = 0; x < W; x++) for (let z = 0; z < 3; z++) { let m = 0; for (let t = -2; t <= 2; t++) m = Math.max(m, s[4 * ((y0 + t) * W + x) + z]); a[3 * x + z] = m; } for (let z = 0; z < 3; z++) { let q = 0; for (let x = -R; x <= R; x++) q += a[3 * Math.min(W - 1, Math.max(0, x)) + z]; for (let x = 0; x < W; x++) { o[3 * x + z] = q / (2 * R + 1); q += a[3 * Math.min(W - 1, x + R + 1) + z] - a[3 * Math.max(0, x - R) + z]; } } return o; });
  for (let y = 0; y < H; y++) { const j = (y / cell) | 0, b = (y - j * cell) / cell; for (let x = 0; x < W; x++) {
    const i = (x / cell) | 0, a = (x - i * cell) / cell, o = j * cw + i, v = y + (D[o] * (1 - a) + D[o + 1] * a) * (1 - b) + (D[o + cw] * (1 - a) + D[o + cw + 1] * a) * b, y1 = Math.floor(v), f = v - y1;
    if ((v < E * 0.6 && v < y - 2) || (v > H - 1 - E * 0.6 && v > y + 2) || v < 0 || v > H - 1) { { const m = rim[v < H / 2 ? 0 : 1], q = 4 * (y * W + x); d[q] = m[3 * x]; d[q + 1] = m[3 * x + 1]; d[q + 2] = m[3 * x + 2]; d[q + 3] = 255; continue; } }
    const p0 = 4 * (Math.min(H - 1, Math.max(0, y1 - 1)) * W + x), p1 = 4 * (Math.min(H - 1, Math.max(0, y1)) * W + x), p2 = 4 * (Math.min(H - 1, Math.max(0, y1 + 1)) * W + x), p3 = 4 * (Math.min(H - 1, Math.max(0, y1 + 2)) * W + x), q = 4 * (y * W + x);
    const c0 = -0.5 * f + f * f - 0.5 * f * f * f, c1 = 1 - 2.5 * f * f + 1.5 * f * f * f, c2 = 0.5 * f + 2 * f * f - 1.5 * f * f * f, c3 = -0.5 * f * f + 0.5 * f * f * f; // (a smooth curve through four dots: letters stay as sharp as they were)
    d[q] = s[p0] * c0 + s[p1] * c1 + s[p2] * c2 + s[p3] * c3; d[q + 1] = s[p0 + 1] * c0 + s[p1 + 1] * c1 + s[p2 + 1] * c2 + s[p3 + 1] * c3; d[q + 2] = s[p0 + 2] * c0 + s[p1 + 2] * c1 + s[p2 + 2] * c2 + s[p3 + 2] * c3; d[q + 3] = 255;
  } }
  out.bend = B.most; return out;
}
// how crisp the print of a page is: how steep its letters' edges are against their own contrast, across and down (0.5: as sharp as it gets; under
// 0.19 the usual reader gets a quarter of the words wrong, and people squint) – a shaken picture is soft one way only. null: too little print to tell
export function crispness(img) {
  const W0 = img.width, H0 = img.height, k = Math.min(1, 1650 / W0), w = Math.round(W0 * k), h = Math.round(H0 * k), s = img.data, g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.min(W0 - 1.001, (x + 0.5) / k - 0.5), Y = Math.min(H0 - 1.001, (y + 0.5) / k - 0.5), x0 = Math.max(0, X | 0), y0 = Math.max(0, Y | 0), a = Math.max(0, X - x0), b = Math.max(0, Y - y0), L = (i) => 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2], o = 4 * (y0 * W0 + x0); g[y * w + x] = (L(o) * (1 - a) + L(o + 4) * a) * (1 - b) + (L(o + 4 * W0) * (1 - a) + L(o + 4 * W0 + 4) * a) * b; }
  const all = [[], []], R = 7; for (let y = R + 2; y < h - R - 2; y += 2) for (let x = R + 2; x < w - R - 2; x += 3) { const i = y * w + x; for (const [dir, st] of [[0, 1], [1, w]]) { const d = Math.abs(g[i + st] - g[i - st]); if (d < 9) continue; if (d < Math.abs(g[i + 2 * st] - g[i]) || d <= Math.abs(g[i] - g[i - 2 * st])) continue; let lo = 255, hi = 0; for (let t = -R; t <= R; t++) { const v = g[i + t * st]; if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo < 45) continue; all[dir].push(d / 2 / (hi - lo)); } }
  const at = (a, q) => a[Math.floor(a.length * q)]; all.forEach(a => a.sort((p, q) => p - q)); const use = all.filter(a => a.length >= 250); if (!use.length) return null;
  const mid = Math.min(...use.map(a => at(a, 0.5))), hi = use.map(a => at(a, 0.65)), shaken = hi.length === 2 && Math.min(...hi) < 0.28 && Math.min(...hi) < Math.max(...hi) * 0.78;
  return { crisp: +mid.toFixed(3), shaken, blurred: mid < 0.19 || shaken };
}
// a finger holding the page down, at its edge: painted over with the paper beside it. Only what is skin (darker and redder than this paper, smooth), comes
// in from the edge, is the size of a fingertip – and goes on outside the page in the photo, at the same place and in the same colour: a red stamp, a
// logo or a picture at the edge of the page ends with the page, and stays. place(x, y): where a point of this picture was in the photo (src)
export function hideFingers(img, src, place) {
  const W = img.width, H = img.height, k = 420 / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k), s = img.data, R = new Float32Array(w * h * 3); if (k > 1) return img;
  const q = Math.max(1, Math.floor(1 / k / 2)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.floor(x / k), Y = Math.floor(y / k); let r = 0, g = 0, b = 0, n = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const o = 4 * (Math.min(H - 1, Y + j * q) * W + Math.min(W - 1, X + i * q)); r += s[o]; g += s[o + 1]; b += s[o + 2]; n++; } const o = 3 * (y * w + x); R[o] = r / n; R[o + 1] = g / n; R[o + 2] = b / n; }
  // the paper: its middle colour in each part of the page
  const B = 6, cell = (i, j) => { const l = []; for (let y = Math.floor(j * h / B); y < Math.floor((j + 1) * h / B); y += 2) for (let x = Math.floor(i * w / B); x < Math.floor((i + 1) * w / B); x += 2) { const o = 3 * (y * w + x); l.push([R[o] + R[o + 1] + R[o + 2], o]); } l.sort((a, b) => a[0] - b[0]); const p = l.slice(Math.floor(l.length * 0.6), Math.floor(l.length * 0.9) + 1), c = [0, 0, 0]; for (const [, o] of p) for (let z = 0; z < 3; z++) c[z] += R[o + z] / p.length; return c; };
  const P = []; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) P.push(cell(i, j)); const all = [0, 1, 2].map(z => { const v = P.map(c => c[z]).sort((a, b) => a - b); return v[Math.floor(v.length * 0.6)]; });
  const paper = (x, y) => { const c = P[Math.min(B - 1, Math.floor(y / h * B)) * B + Math.min(B - 1, Math.floor(x / w * B))], d = (c[0] / c[2]) / (all[0] / all[2]); return c[0] + c[1] + c[2] < (all[0] + all[1] + all[2]) * 0.55 || d > 1.12 ? all : c; }; // (a part mostly finger is no paper)
  const skin = (r, g, b, c) => { const a = r / c[0], e = g / c[1], f = b / c[2], L = 0.3 * a + 0.59 * e + 0.11 * f; return L < 0.9 && L > 0.1 && a > e * 1.07 && e > f * 0.98 && a > f * 1.2 && a / Math.max(0.05, f) < 4; };
  const M = new Uint8Array(w * h); let n = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = 3 * (y * w + x); if (skin(R[o], R[o + 1], R[o + 2], paper(x, y))) { M[y * w + x] = 1; n++; } } if (n < w * h * 0.0015 || n > w * h * 0.2) return img;
  const lab = new Uint8Array(w * h), st = [], gone = [];
  for (let i0 = 0; i0 < M.length; i0++) {
    if (!M[i0] || lab[i0]) continue; const px = []; st.push(i0); lab[i0] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0; while (st.length) { const i = st.pop(), x = i % w, y = (i - x) / w; px.push(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < M.length && M[j] && !lab[j]) { lab[j] = 1; st.push(j); } }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, A = px.length; if (A < w * h * 0.0015 || A > w * h * 0.07) continue; const e = 3, side = x0 <= e ? 'l' : x1 >= w - 1 - e ? 'r' : y0 <= e ? 't' : y1 >= h - 1 - e ? 'b' : ''; if (!side) continue;
    const lr = side === 'l' || side === 'r', deep = lr ? bw : bh, wide = lr ? bh : bw, S = Math.max(w, h); if (deep > S * 0.22 || wide > S * 0.2 || wide < S * 0.018 || deep < S * 0.012 || A < bw * bh * 0.5) continue;
    // smooth: no print in it
    const L = px.map(i => R[3 * i] * 0.3 + R[3 * i + 1] * 0.59 + R[3 * i + 2] * 0.11); let rough = 0, m = 0; const on = new Set(px); for (let t = 0; t < px.length; t++) { const i = px[t]; if (on.has(i + 1) && i % w < w - 1) { rough += Math.abs(L[t] - (R[3 * i + 3] * 0.3 + R[3 * i + 4] * 0.59 + R[3 * i + 5] * 0.11)); m++; } } if (m && rough / m > 7) continue;
    // and outside the page, just beyond where it comes in, the same colour goes on
    const mid = [0, 1, 2].map(z => px.reduce((a, i) => a + R[3 * i + z], 0) / A); let same = 0, tries = 0; const at = px.filter(i => { const x = i % w, y = (i - x) / w; return side === 'l' ? x <= e : side === 'r' ? x >= w - 1 - e : side === 't' ? y <= e : y >= h - 1 - e; });
    for (let t = 0; t < at.length; t += Math.max(1, at.length >> 5)) { const x = at[t] % w, y = (at[t] - x) / w; for (const far of [0.012, 0.022]) { const D = far * S, X = side === 'l' ? -D : side === 'r' ? w + D : x, Y = side === 't' ? -D : side === 'b' ? h + D : y, [u, v] = place(X / k, Y / k); tries++; if (u < 0 || v < 0 || u >= src.width - 1 || v >= src.height - 1) continue; const o = 4 * ((v | 0) * src.width + (u | 0)), r = src.data[o], g = src.data[o + 1], b = src.data[o + 2], z1 = (r + g + b) / Math.max(1, mid[0] + mid[1] + mid[2]), t1 = r / Math.max(1, b) / (mid[0] / Math.max(1, mid[2])); if (z1 > 0.6 && z1 < 1.6 && t1 > 0.72 && t1 < 1.4) same++; } }
    if (!tries || same / tries < 0.6) continue; gone.push({ px, side });
  }
  if (!gone.length || gone.length > 4) return img;
  // each with the shadow it throws (a little round it), painted from the paper beside: across from the nearest clean dots, softly
  const Z = new Uint8Array(w * h), grow = Math.max(3, Math.round(Math.max(w, h) * 0.014)); for (const { px } of gone) for (const i of px) { const x = i % w, y = (i - x) / w; for (let b = -grow; b <= grow; b++) for (let a = -grow; a <= grow; a++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < w && Y < h && a * a + b * b <= grow * grow) Z[Y * w + X] = 1; } }
  const F = Float32Array.from(R), clean = (i) => { const c = paper(i % w, Math.floor(i / w)), o = 3 * i; return R[o] > c[0] * 0.82 && R[o + 1] > c[1] * 0.82; }; const hole = []; for (let i = 0; i < Z.length; i++) if (Z[i]) hole.push(i);
  for (const i of hole) { const x = i % w, y = (i - x) / w, acc = [0, 0, 0]; let ws = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) for (let t = 1; t < 160; t++) { const X = x + a * t, Y = y + b * t; if (X < 0 || Y < 0 || X >= w || Y >= h) break; const j = Y * w + X; if (Z[j] || !clean(j)) continue; const g = 1 / (t * t); for (let z = 0; z < 3; z++) acc[z] += R[3 * j + z] * g; ws += g; break; } const c = paper(x, y); for (let z = 0; z < 3; z++) F[3 * i + z] = ws ? acc[z] / ws : c[z]; }
  for (let it = 0; it < 90; it++) for (const i of hole) { const x = i % w, y = (i - x) / w, l = x ? i - 1 : i, r = x < w - 1 ? i + 1 : i, u = y ? i - w : i, v = y < h - 1 ? i + w : i; for (let z = 0; z < 3; z++) F[3 * i + z] = (F[3 * l + z] + F[3 * r + z] + F[3 * u + z] + F[3 * v + z]) / 4; } // (smoothed, its rim held by the paper round it)
  const out = new ImageData(new Uint8ClampedArray(s), W, H), d = out.data, soft = (x, y) => { const X = Math.min(w - 1.001, Math.max(0, x * k - 0.5)), Y = Math.min(h - 1.001, Math.max(0, y * k - 0.5)), i = X | 0, j = Y | 0, a = X - i, b = Y - j; return [i, j, (1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b]; }; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 5;
  for (const { px } of gone) { let x0 = w, x1 = 0, y0 = h, y1 = 0; for (const i of px) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } const X0 = Math.max(0, Math.floor((x0 - grow - 1) / k)), X1 = Math.min(W, Math.ceil((x1 + grow + 2) / k)), Y0 = Math.max(0, Math.floor((y0 - grow - 1) / k)), Y1 = Math.min(H, Math.ceil((y1 + grow + 2) / k));
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const [i, j, a, b, c, e] = soft(x, y), o = j * w + i, z = Z[o] * a + Z[o + 1] * b + Z[o + w] * c + Z[o + w + 1] * e; if (z <= 0) continue; const t = 4 * (y * W + x), nse = rnd(); for (let m = 0; m < 3; m++) { const v = F[3 * o + m] * a + F[3 * (o + 1) + m] * b + F[3 * (o + w) + m] * c + F[3 * (o + w + 1) + m] * e; d[t + m] = s[t + m] * (1 - z) + (v + nse) * z; } } }
  out.fingers = gone.length; return out;
}

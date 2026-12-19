// The stronger text reader (3.5.0), in a worker of its own: PP-OCRv6 small (PaddlePaddle, Apache 2.0) run by ONNX Runtime Web (MIT). One model finds
// the lines of text on a picture, the other reads them. Everything happens on this device. The worker is ended after a document is read: that is the
// only way its memory goes back to the phone.
let ort = null, det = null, rec = null, CH = null;
// Safari refuses the 4 GB the runtime reserves at its start: a fraction of it is enough for one page at a time
let mem = null; { const M = WebAssembly.Memory; const cap = function (d) { if (d && d.maximum > 12288) { for (const max of [12288, 8192, 6144, 4096]) try { return mem = new M({ ...d, maximum: max }); } catch { } } return mem = new M(d); }; cap.prototype = M.prototype; WebAssembly.Memory = cap; }
const gunzip = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
async function init({ base, files, ver = '' }) {
  ort = await import(base + 'ort.wasm.min.mjs' + ver); ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = (await gunzip(files.wasm)).buffer; ort.env.wasm.wasmPaths = { mjs: base + 'ort-wasm-simd-threaded.mjs' + ver };
  const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false };
  det = await ort.InferenceSession.create(await gunzip(files.det), o); rec = await ort.InferenceSession.create(await gunzip(files.rec), o); CH = ['', ...files.chars, ' '];
}
// the picture made smaller (each new pixel the average of the old ones under it) → Float32 planes B, G, R in −1 … 1
function shrink(px, W, H, w, h) {
  const out = new Float32Array(3 * w * h), n = w * h, fx = W / w, fy = H / h;
  for (let y = 0; y < h; y++) {
    const y0 = y * fy, y1 = Math.min(H, (y + 1) * fy), a = Math.floor(y0), b = Math.max(a + 1, Math.ceil(y1 - 1e-6));
    for (let x = 0; x < w; x++) {
      const x0 = x * fx, x1 = Math.min(W, (x + 1) * fx), c = Math.floor(x0), d = Math.max(c + 1, Math.ceil(x1 - 1e-6)); let s = 0, r = 0, g = 0, u = 0;
      for (let Y = a; Y < b && Y < H; Y++) { const wy = fy < 1 ? 1 : Math.min(Y + 1, y1) - Math.max(Y, y0); for (let X = c; X < d && X < W; X++) { const k = wy * (fx < 1 ? 1 : Math.min(X + 1, x1) - Math.max(X, x0)), i = 4 * (Y * W + X); s += k; r += k * px[i]; g += k * px[i + 1]; u += k * px[i + 2]; } }
      const i = y * w + x, q = s * 127.5; out[i] = u / q - 1; out[n + i] = g / q - 1; out[2 * n + i] = r / q - 1;
    }
  }
  return out;
}
// the light on the paper evened out, and the ink made as dark as it can be (for finding the lines only): print out of focus in poor light was found in pieces
function even(f, w, h) {
  const n = w * h, B = 32, gw = Math.ceil(w / B), gh = Math.ceil(h / B), bg = new Float32Array(gw * gh), v = []; let dark = 0;
  for (let b = 0; b < gh; b++) for (let a = 0; a < gw; a++) { v.length = 0; for (let y = b * B; y < Math.min(h, b * B + B); y += 3) for (let x = a * B; x < Math.min(w, a * B + B); x += 3) { const i = y * w + x; v.push((0.11 * f[i] + 0.59 * f[n + i] + 0.3 * f[2 * n + i] + 1) / 2); } v.sort((p, q) => p - q); const m = bg[b * gw + a] = v[Math.floor(v.length * 0.8)]; if (m < 0.35) dark++; }
  if (dark > gw * gh * 0.4) return f; // (white on dark: left as it is)
  const sm = new Float32Array(gw * gh); for (let b = 0; b < gh; b++) for (let a = 0; a < gw; a++) { let s = 0, k = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = a + x, Y = b + y; if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue; s += bg[Y * gw + X]; k++; } sm[b * gw + a] = Math.max(0.12, s / k); }
  const L = new Float32Array(n); for (let y = 0; y < h; y++) { const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / B - 0.5)), b0 = Math.floor(gy), b1 = Math.min(gh - 1, b0 + 1), ty = gy - b0; for (let x = 0; x < w; x++) { const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / B - 0.5)), a0 = Math.floor(gx), a1 = Math.min(gw - 1, a0 + 1), tx = gx - a0; L[y * w + x] = (sm[b0 * gw + a0] * (1 - tx) + sm[b0 * gw + a1] * tx) * (1 - ty) + (sm[b1 * gw + a0] * (1 - tx) + sm[b1 * gw + a1] * tx) * ty; } }
  const hist = new Uint32Array(101); let cnt = 0; for (let i = 0; i < n; i += 3) { const q = (0.11 * f[i] + 0.59 * f[n + i] + 0.3 * f[2 * n + i] + 1) / 2 / L[i]; hist[Math.max(0, Math.min(100, Math.round(q * 100)))]++; cnt++; } let a = 0, lo = 0; for (; lo < 100; lo++) { a += hist[lo]; if (a > cnt * 0.004) break; } lo = Math.min(0.6, lo / 100);
  if (lo < 0.2 && Math.min(...sm) > 0.85) return f; // (a clean page: nothing to mend)
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) { const q = ((f[c * n + i] + 1) / 2 / L[i] - lo * 0.6) / (1 - lo * 0.6); f[c * n + i] = Math.max(-1, Math.min(1, q * 2 - 1)); } return f;
}
// the smallest turned box around points → [cx, cy, width, height, angle] (its long side along the text)
function turnedBox(P) {
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const h = [...half(P), ...half([...P].reverse())]; if (h.length < 3) return null; let best = null;
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length], t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const p of h) { const u = p[0] * c + p[1] * s, v = p[1] * c - p[0] * s; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; } const A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) best = { A, t, u0, u1, v0, v1 }; }
  let { t, u0, u1, v0, v1 } = best, w = u1 - u0, g = v1 - v0; const u = (u0 + u1) / 2, v = (v0 + v1) / 2, cx = u * Math.cos(t) - v * Math.sin(t), cy = u * Math.sin(t) + v * Math.cos(t);
  while (t > Math.PI / 4) { t -= Math.PI / 2; [w, g] = [g, w]; } while (t <= -Math.PI / 4) { t += Math.PI / 2; [w, g] = [g, w]; }
  return [cx, cy, w, g, t];
}
async function findLines(px, W, H, side) {
  const k = Math.min(Math.max(1, 736 / Math.min(W, H)), side / Math.max(W, H)), w = Math.max(32, Math.round(W * k / 32) * 32), h = Math.max(32, Math.round(H * k / 32) * 32), z = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', even(shrink(px, W, H, w, h), w, h), [1, 3, h, w]) }), T = z[det.outputNames[0]], p = T.data.slice(); T.dispose?.();
  // joined spots of the map, each with its outline
  const lab = new Uint8Array(w * h), st = new Int32Array(w * h), out = [], kx = W / w, ky = H / h;
  for (let i0 = 0; i0 < p.length; i0++) {
    if (lab[i0] || p[i0] <= 0.3) continue; let n = 0, m = 0; st[m++] = i0; lab[i0] = 1; let sum = 0; const edge = new Map();
    while (m) { const i = st[--m], x = i % w, y = (i - x) / w; n++; sum += p[i]; const e = edge.get(y); if (!e) edge.set(y, [x, x]); else { if (x < e[0]) e[0] = x; if (x > e[1]) e[1] = x; } for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (!lab[j] && p[j] > 0.3) { lab[j] = 1; st[m++] = j; } } }
    if (n < 10) continue; const P = []; for (const [y, [a, b]] of edge) P.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); const q = turnedBox(P); if (!q || Math.min(q[2], q[3]) < 3 || sum / n < 0.5) continue;
    const grow = q[2] * q[3] * 1.6 / (2 * (q[2] + q[3])); q[2] += 2 * grow; q[3] += 2 * grow; // (the map marks the middle of the letters: widened to all of them)
    // back on the picture
    const c = Math.cos(q[4]), s = Math.sin(q[4]), ux = c * kx, uy = s * ky, vx = -s * kx, vy = c * ky; out.push({ cx: q[0] * kx, cy: q[1] * ky, w: q[2] * Math.hypot(ux, uy), h: q[3] * Math.hypot(vx, vy), t: Math.atan2(uy, ux) });
  }
  return out;
}
// the lines of a page: found at one size – and where a line falls to pieces there (out of focus, shaken, faint), looked for once more on a smaller
// picture, in which such print is sharper; the longer find of each place counts
// very small print (3.8.0: terms and conditions on a card): on the picture made small for the search its lines touch, and two or three are found as one.
// Looked for again larger, in strips from top to bottom, so it takes no more memory than before
async function fine(L, px, W, H, side) {
  const flat = L.filter(l => l.w > l.h * 3); if (flat.length < 50) return L; const k = side / Math.max(W, H), hs = flat.map(l => l.h * k).sort((a, b) => a - b), m = hs[hs.length >> 1]; if (m > 17.5 || k > 0.95) return L;
  const k2 = Math.min(1, k * Math.min(2.4, 27 / m)), n = Math.min(6, Math.max(2, Math.ceil(W * k2 * H * k2 / 1.35e6))), hp = hs[hs.length >> 1] / k, over = Math.ceil(hp * 5), out = [];
  for (let i = 0; i < n; i++) { const y0 = Math.max(0, Math.floor(H * i / n) - over), y1 = Math.min(H, Math.ceil(H * (i + 1) / n) + over), h = y1 - y0, q = await findLines(px.subarray(4 * W * y0, 4 * W * y1), W, h, Math.max(W, h) * k2), a = H * i / n, b = H * (i + 1) / n; for (const l of q) { const cy = l.cy + y0; if (cy >= a && cy < b) out.push({ ...l, cy }); } } // (each strip gives the lines whose middle lies in it)
  return out.length > flat.length * 0.8 ? out : L;
}
async function allLines(px, W, H, side) {
  const a = await fine(await findLines(px, W, H, side), px, W, H, side), one = apart(join(a, px, W, H), px, W, H), broke = a.length - one.length; if (broke < 2 || broke < a.length * 0.04) return one;
  const two = apart(join(await findLines(px, W, H, Math.max(640, side * 0.62)), px, W, H), px, W, H), out = [], hit = (p, q) => { const c = Math.cos(q.t), s = Math.sin(q.t), x = p.cx - q.cx, y = p.cy - q.cy; return Math.abs(y * c - x * s) < q.h * 0.4 ? Math.max(0, Math.min(x * c + y * s + p.w / 2, q.w / 2) - Math.max(x * c + y * s - p.w / 2, -q.w / 2)) / p.w : 0; };
  for (const l of [...one, ...two].sort((p, q) => Math.max(q.w, q.h) - Math.max(p.w, p.h))) if (!out.some(q => (q.h > q.w * 1.5) === (l.h > l.w * 1.5) ? (l.h > l.w * 1.5 ? Math.abs(l.cx - q.cx) < q.w * 0.5 && Math.abs(l.cy - q.cy) < q.h * 0.5 : hit(l, q) > 0.5) : Math.abs(l.cx - q.cx) < q.w / 2 && Math.abs(l.cy - q.cy) < q.h / 2)) out.push(l);
  return out;
}
// two lines found as one across a narrow gap between columns (3.8.0: “may not always be recorded onin your Account”): parted where nothing at all is printed over more than a line's height
function apart(L, px, W, H) {
  const out = []; for (const l of L) {
    if (l.w < l.h * 7) { out.push(l); continue; } const c = Math.cos(l.t), s = Math.sin(l.t), n = Math.floor(l.w), K = 11, V = new Float32Array(n * K), Y = (x, y) => { const i = 4 * (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))); return 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; };
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) { const u = i + 0.5 - l.w / 2, v = (k / (K - 1) - 0.5) * l.h * 0.7; V[i * K + k] = Y(l.cx + u * c - v * s, l.cy + u * s + v * c); }
    const q = Float32Array.from(V).sort(), paper = q[Math.floor(q.length * 0.72)], ink = q[Math.floor(q.length * 0.04)]; if (paper - ink < 30) { out.push(l); continue; } const th = paper - (paper - ink) * 0.3, cuts = []; let from = -1;
    for (let i = 0; i <= n; i++) { let on = i === n; for (let k = 0; k < K && !on; k++) if (V[i * K + k] < th) on = true; if (!on) { if (from < 0) from = i; continue; } if (from > l.h * 1.2 && i < n - l.h * 1.2 && i - from > l.h * 0.82) cuts.push([from, i]); from = -1; }
    if (!cuts.length) { out.push(l); continue; } const pad = l.h * 0.2; let a = 0; for (const [p, r] of [...cuts, [n, n]]) { const b = Math.min(n, p + pad), m = (a + b) / 2 - l.w / 2; if (b - a > l.h * 0.4) out.push({ ...l, cx: l.cx + m * c, cy: l.cy + m * s, w: b - a }); a = Math.max(0, r - pad); } }
  return out;
}
// pieces of one line (blurred or faint print falls apart, and the letters between two pieces are then in neither): made one again, unless a ruled line
// stands between them or they lie clearly apart (the next column, the next cell)
function join(L, px, W, H) {
  const flat = L.filter(l => l.h <= l.w * 1.5 || l.h < 14), rest = L.filter(l => !flat.includes(l)), Y = (x, y) => { const i = 4 * (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))); return 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; };
  const ruled = (x0, x1, cy, h) => { for (let x = Math.floor(x0); x <= x1; x++) { let n = 0, lo = 255, hi = 0; for (let k = 0; k < 16; k++) { const v = Y(x, cy + (k / 15 - 0.5) * h * 1.25), side = Math.max(Y(x - 5, cy + (k / 15 - 0.5) * h * 1.25), Y(x + 5, cy + (k / 15 - 0.5) * h * 1.25)); if (side - v > 28) n++; lo = Math.min(lo, v); hi = Math.max(hi, v); } if (n >= 14) return true; } return false; };
  flat.sort((a, b) => a.cx - a.w / 2 - b.cx + b.w / 2); let again = true;
  while (again) { again = false; for (let i = 0; i < flat.length && !again; i++) for (let j = 0; j < flat.length; j++) {
    const a = flat[i], b = flat[j]; if (i === j || a.cx > b.cx) continue; const h = Math.min(a.h, b.h), big = Math.max(a.h, b.h); if (big > h * 1.7) continue; const t = a.w > b.w ? a.t : b.t, c = Math.cos(t), s = Math.sin(t), u = (b.cx - a.cx) * c + (b.cy - a.cy) * s, v = (b.cy - a.cy) * c - (b.cx - a.cx) * s, gap = u - (a.w + b.w) / 2;
    if (Math.abs(v) > h * 0.3 || gap > h * 0.85 || gap < -h * 1.2) continue; const ax = a.cx + a.w / 2 * c, bx = b.cx - b.w / 2 * c; if (gap > 0 && ruled(ax - 2, bx + 2, (a.cy + b.cy) / 2, h)) continue;
    const u0 = Math.min(-a.w / 2, u - b.w / 2), u1 = Math.max(a.w / 2, u + b.w / 2), m = (u0 + u1) / 2, vv = (v * b.w) / (a.w + b.w); flat[i] = { cx: a.cx + m * c - vv * s, cy: a.cy + m * s + vv * c, w: u1 - u0, h: (a.h * a.w + b.h * b.w) / (a.w + b.w), t: a.w + b.w > 0 ? Math.atan2(b.cy - a.cy, Math.max(1, b.cx - a.cx)) * 0.5 + t * 0.5 : t }; if (Math.abs(v) < 2) flat[i].t = t; flat.splice(j, 1); again = true; break;
  } }
  return [...flat, ...rest];
}
// a box far taller than the letters in it (out of focus, the map of them swells): brought down to them, as the reader was taught – small letters in a tall box lose strokes
function fit(px, W, H, w, h, cx, cy, t) {
  const R = 48, C = Math.min(220, Math.max(24, Math.round(w / h * 12))), c = Math.cos(t), s = Math.sin(t), V = new Float32Array(R * C); for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const u = ((i + 0.5) / C - 0.5) * w, v = ((j + 0.5) / R - 0.5) * h, X = Math.min(W - 1, Math.max(0, Math.round(cx + u * c - v * s))), Y = Math.min(H - 1, Math.max(0, Math.round(cy + u * s + v * c))), o = 4 * (Y * W + X); V[j * C + i] = 0.3 * px[o] + 0.59 * px[o + 1] + 0.11 * px[o + 2]; }
  const all = Array.from(V).sort((a, b) => a - b), mid = all[all.length >> 1], lo = all[Math.floor(all.length * 0.03)], hi = all[Math.floor(all.length * 0.97)], paper = mid - lo > hi - mid ? all[Math.floor(all.length * 0.75)] : all[Math.floor(all.length * 0.25)], rows = []; for (let j = 0; j < R; j++) { let q = 0; for (let i = 0; i < C; i++) q += Math.abs(V[j * C + i] - paper); rows.push(q / C); }
  const base = [...rows].sort((a, b) => a - b)[4], top = Math.max(...rows.slice(10, 38)) - base; if (top < 3) return null; let m = 10; for (let j = 10; j < 38; j++) if (rows[j] > rows[m]) m = j; const on = (j) => rows[j] - base > top * 0.16; let a = m, b = m; while (a > 0 && (on(a - 1) || a > 1 && on(a - 2))) a--; while (b < R - 1 && (on(b + 1) || b < R - 2 && on(b + 2))) b++;
  const ink = (b - a + 1) / R * h, want = ink * 1.5; if (want > h * 0.86 || want < h * 0.35) return null; const off = ((a + b + 1) / 2 / R - 0.5) * h; return [cx - off * s, cy + off * c, want];
}
async function readLine(px, W, H, L) {
  let { cx, cy, w, h, t } = L, turn = 0; if (h > w * 1.5) { turn = L.up ? -1 : 1; [w, h] = [h, w]; t += turn * Math.PI / 2; } // (a word written upwards, or downwards)
  const at = w > h * 1.2 ? fit(px, W, H, w, h, cx, cy, t) : null; if (at) [cx, cy, h] = at;
  const iw = Math.max(16, Math.min(2400, Math.round(w / h * 48))), IW = Math.max(160, Math.ceil(iw / 8) * 8), f = new Float32Array(3 * 48 * IW), n = 48 * IW, k = h / 48, kx = w / iw, c = Math.cos(t), s = Math.sin(t), q = Math.max(1, Math.min(4, Math.round(k)));
  for (let y = 0; y < 48; y++) for (let x = 0; x < iw; x++) {
    let r = 0, g = 0, b = 0; for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) {
      const u = (x + (i + 0.5) / q) * kx - w / 2, v = (y + (j + 0.5) / q) * k - h / 2; let X = cx + u * c - v * s - 0.5, Y = cy + u * s + v * c - 0.5; X = X < 0 ? 0 : X > W - 1.001 ? W - 1.001 : X; Y = Y < 0 ? 0 : Y > H - 1.001 ? H - 1.001 : Y;
      const x0 = X | 0, y0 = Y | 0, a = X - x0, e = Y - y0, o = 4 * (y0 * W + x0), z = o + 4 * W, m0 = (1 - a) * (1 - e), m1 = a * (1 - e), m2 = (1 - a) * e, m3 = a * e;
      r += px[o] * m0 + px[o + 4] * m1 + px[z] * m2 + px[z + 4] * m3; g += px[o + 1] * m0 + px[o + 5] * m1 + px[z + 1] * m2 + px[z + 5] * m3; b += px[o + 2] * m0 + px[o + 6] * m1 + px[z + 2] * m2 + px[z + 6] * m3;
    }
    const i = y * IW + x, d = q * q * 127.5; f[i] = b / d - 1; f[n + i] = g / d - 1; f[2 * n + i] = r / d - 1;
  }
  const z = await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', f, [1, 3, 48, IW]) }), T = z[rec.outputNames[0]], [, S, C] = T.dims, d = T.data, chars = []; let was = 0;
  for (let i = 0; i < S; i++) { let m = 0, v = -1, sec = 0, v2 = -1; for (let j = 0; j < C; j++) { const a = d[i * C + j]; if (a > v) { v2 = v; sec = m; v = a; m = j; } else if (a > v2) { v2 = a; sec = j; } } if (m && m !== was) chars.push({ c: CH[m], p: v, x: (i + 0.5) / S * IW / iw * w, alt: sec ? CH[sec] : '', q: v2 }); else if (m && m === was) { const l = chars[chars.length - 1]; l.x1 = (i + 0.5) / S * IW / iw * w; if (v > l.p) l.p = v; } was = m; }
  T.dispose?.(); while (chars.length && chars[chars.length - 1].c === ' ') chars.pop(); while (chars.length && chars[0].c === ' ') chars.shift(); if (!chars.length) return { text: '', p: 0, words: [], turn };
  // words, each with its place along the line
  const words = []; let cur = null, pitch = h * 0.42; { const g = []; for (let i = 1; i < chars.length; i++) if (chars[i].c !== ' ' && chars[i - 1].c !== ' ') g.push(chars[i].x - chars[i - 1].x); g.sort((a, b) => a - b); if (g.length > 2) pitch = g[g.length >> 1]; }
  for (const q of chars) { if (q.c === ' ') { cur = null; continue; } if (!cur) words.push(cur = { t: '', x0: q.x - pitch * 0.62, x1: q.x, cs: [] }); cur.t += q.c; cur.x1 = (q.x1 || q.x) + pitch * 0.6; cur.cs.push([q.c, +q.p.toFixed(3), q.alt, +q.q.toFixed(3)]); }
  for (const a of words) { a.p = Math.min(...a.cs.map(z => z[1])); a.m = a.cs.reduce((s, z) => s + z[1], 0) / a.cs.length; a.x0 = Math.max(0, a.x0); a.x1 = Math.min(w, a.x1); }
  const txt = chars.filter(q => q.c !== ' '); return { text: chars.map(q => q.c).join(''), p: txt.reduce((s, q) => s + q.p, 0) / txt.length, words, turn, w, h, t, cx, cy };
}
let stopped = new Set();
// a drawing printed sideways on its page (3.6.0): most of its lines stand up. Turned first, its small type is found far better. → 1 (it runs downwards), -1 (upwards), 0
async function sideways(px, W, H) {
  const L = (await findLines(px, W, H, 960)).filter(l => Math.max(l.w, l.h) > Math.min(l.w, l.h) * 3), up = L.filter(l => l.h > l.w); if (up.length < 8 || up.length < L.length * 0.65) return 0;
  let s = 0; for (const l of up.sort((a, b) => b.h - a.h).slice(0, 5)) s += (await readLine(px, W, H, l)).p - (await readLine(px, W, H, { ...l, up: true })).p; return s >= 0 ? 1 : -1;
}
function turned(px, W, H, way) { const a = new Uint32Array(px.buffer, px.byteOffset, W * H), b = new Uint32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[way > 0 ? (W - 1 - x) * H + y : x * H + H - 1 - y] = a[y * W + x]; return { px: new Uint8ClampedArray(b.buffer), W: H, H: W }; }
function back(l, W, H, way) { const { cx, cy } = l; if (way > 0) { l.cx = H - cy; l.cy = cx; } else { l.cx = cy; l.cy = W - cx; } l.t += way * Math.PI / 2; l.turn = way; } // (W, H: of the turned page)
// numbers are read a second time in a slightly different frame: a digit or a point that comes and goes is marked unsure, and the surer reading stands
async function again(px, W, H, out) {
  const key = (t) => t.replace(/^[^\d.]+/, '').replace(/[^\d.±+-]/g, '').replace(/[.+-]+$/, ''), bare = (t) => key(t).replace(/\./g, '');
  for (const l of out) { if (!l.text || !/\d/.test(l.text) || l.text.length > 34) continue; const q = await readLine(px, W, H, { cx: l.cx, cy: l.cy, w: l.w + l.h * 0.5, h: l.h * 1.22, t: l.t }); if (!q.text || q.p < 0.5 || key(q.text) === key(l.text)) continue; const turn = l.turn, o = { ...l }; const point = bare(q.text) === bare(l.text), more = point && key(q.text).length > key(l.text).length && q.p > 0.75; if (point && !more) { if (q.p > 0.75) continue; } if (more || q.p > l.p + 0.02 || key(q.text).length > key(l.text).length && q.p > l.p - 0.03) { Object.assign(l, q, { turn }); l.other = o.text; } else l.other = q.text; }
}
// two lines taken for one (the limits 2.505 over 2.500): each half read by itself, kept when both are surely numbers
async function halves(px, W, H, out) {
  const hs = out.filter(l => l.text).map(l => l.h).sort((a, b) => a - b), mid = hs[hs.length >> 1] || 0, num = /^\(?\W*\d*\.\d+/;
  for (const l of out.filter(l => l.text && l.h > mid * 1.75 && l.w > l.h * 1.2 && /\d/.test(l.text))) { const q = []; for (const k of [-1, 1]) q.push(await readLine(px, W, H, { cx: l.cx - k * l.h / 4 * Math.sin(l.t), cy: l.cy + k * l.h / 4 * Math.cos(l.t), w: l.w, h: l.h * 0.525, t: l.t })); if (q.every(r => r.p > 0.8 && num.test(r.text))) out.splice(out.indexOf(l), 1, ...q); }
}
onmessage = async ({ data: m }) => {
  try {
    if (m.init) { await init(m.init); postMessage({ id: m.id, ok: true }); return; }
    if (m.stop) { stopped.add(m.stop); return; }
    if (m.find) { let { px, W, H } = m, way = 0; if (m.upright) { way = await sideways(px, W, H); if (way) ({ px, W, H } = turned(px, W, H, way)); m.px = null; } const L = await allLines(px, W, H, m.side || 1280); self.page = { px, W, H, way }; postMessage({ id: m.id, ok: true, lines: L }); return; }
    if (m.read) { const { px, W, H } = self.page, out = []; let t = performance.now(); for (const L of m.read) { let r = await readLine(px, W, H, L); if (r.turn && r.p < 0.9) { const u = await readLine(px, W, H, { ...L, up: true }); if (u.p > r.p) r = u; } out.push(r); if (performance.now() - t > 250) { t = performance.now(); postMessage({ id: m.id, part: out.length / m.read.length }); await new Promise(r => setTimeout(r)); } if (stopped.has(m.id)) break; } if (m.stacked) { await halves(px, W, H, out); await again(px, W, H, out); } if (self.page.way) for (const l of out) if (l.words) back(l, W, H, self.page.way); postMessage({ id: m.id, ok: true, lines: out, mb: mem ? Math.round(mem.buffer.byteLength / 1048576) : 0 }); return; }
  } catch (e) { postMessage({ id: m.id, err: String(e?.message || e) }); }
};

// The paper under a scanned page (3.12.0): how light it is and what tint it has at every place, so shadows, a curl and warm lamp light can be
// divided out while pictures, stamps, highlighter and shaded boxes stay as they are. Pure picture maths, no page or screen needed (tests use it too).
//
// 1. The page is made small, and its print is closed away (the lightest nearby, then back): what is left is paper, pictures and broad colour.
// 2. The page is parted where its brightness steps suddenly. Paper is the main part, and every darker part that runs in from the page's edge with
//    the paper's own tint and nothing in it: a shadow. A picture or a shaded box lies inside the page, or has detail or another tint.
// 3. Under everything that is not paper, the paper around it is carried across.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function box(src, w, h, r) { // box blur, radius r
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1, cx = (x) => clamp(x, 0, w - 1), cy = (y) => clamp(y, 0, h - 1);
  for (let y = 0; y < h; y++) { const R = y * w; let s = 0; for (let x = -r; x <= r; x++) s += src[R + cx(x)]; for (let x = 0; x < w; x++) { t[R + x] = s / n; s += src[R + cx(x + r + 1)] - src[R + cx(x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[cy(y) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[cy(y + r + 1) * w + x] - t[cy(y - r) * w + x]; } }
  return o;
}
function reach(src, w, h, r, top) { // the largest (top) or smallest value within r, rows then columns
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  const run = (from, to, len, count, st, base) => { const q = new Int32Array(len); for (let c = 0; c < count; c++) { const b = c * base; let a = 0, z = 0; for (let i = 0; i < len + r; i++) {
    if (i < len) { const v = from[b + i * st]; while (z > a && (top ? from[b + q[z - 1] * st] <= v : from[b + q[z - 1] * st] >= v)) z--; q[z++] = i; }
    const j = i - r; if (j >= 0) { while (q[a] < j - r) a++; to[b + j * st] = from[b + q[a] * st]; } } } };
  run(src, t, w, h, 1, w); run(t, o, h, w, w, 1); return o;
}

const SIDE = 640;
// → { w, h, bg: [r, g, b] maps, pic, shade (0..1 maps), paper: share of the page that is paper, ink: share that is print } at a small size
export function paperOf(img, side = SIDE) {
  const W = img.width, H = img.height, d = img.data, k = Math.max(1, Math.max(W, H) / side), w = Math.max(8, Math.round(W / k)), h = Math.max(8, Math.round(H / k)), N = w * h;
  // small copy, averaged
  const C = [new Float32Array(N), new Float32Array(N), new Float32Array(N)], st = Math.max(1, Math.floor(k / 3));
  for (let y = 0; y < h; y++) { const y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h)); for (let x = 0; x < w; x++) { const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w)); let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy += st) for (let xx = x0; xx < x1; xx += st) { const o = (yy * W + xx) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; } const i = y * w + x; C[0][i] = r / n; C[1][i] = g / n; C[2][i] = b / n; } }
  const Y = new Float32Array(N); for (let i = 0; i < N; i++) Y[i] = 0.299 * C[0][i] + 0.587 * C[1][i] + 0.114 * C[2][i];
  // print closed away: lines of text up to about 1/60 of the page high
  const r = Math.max(3, Math.round(side / 128)), close = (a) => reach(reach(a, w, h, r, true), w, h, r, false), Cl = C.map(close), L = close(Y);
  const S = box(box(L, w, h, 1), w, h, 1); for (let c = 0; c < 3; c++) Cl[c] = box(Cl[c], w, h, 1);
  // tint: red and blue against brightness. The paper's: the middle one of the lightest third of each part of the page
  const tr = new Float32Array(N), tb = new Float32Array(N); for (let i = 0; i < N; i++) { const s = Math.max(8, S[i]); tr[i] = Cl[0][i] / s; tb[i] = Cl[2][i] / s; }
  const cells = 8, pr = [], pb = [], pl = []; for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) { const v = []; for (let y = Math.floor(cy * h / cells); y < (cy + 1) * h / cells; y += 2) for (let x = Math.floor(cx * w / cells); x < (cx + 1) * w / cells; x += 2) if (y < h && x < w) v.push(y * w + x); v.sort((a, b) => S[b] - S[a]); const m = v[Math.floor(v.length / 6)]; pr.push(tr[m]); pb.push(tb[m]); pl.push(S[m]); }
  const mid = (a) => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; }, Pr = mid(pr), Pb = mid(pb);
  // (the colour may lean the way light leans it – warmer or bluer, red and blue against each other – more than any other way)
  const off = (i) => { const a = tr[i] - Pr, b = tb[i] - Pb, lean = (a - b) / 2, odd = (a + b) / 2; return Math.max(Math.abs(lean) / (S[i] < 60 ? 0.2 : 0.13), Math.abs(odd) / 0.075); };
  // half tones round about: a picture is made of them, a black band with white words is not
  const half = new Float32Array(N), near = reach(S, w, h, r * 3, true); for (let i = 0; i < N; i++) { const q = Y[i] / Math.max(12, near[i]); half[i] = q > 0.22 && q < 0.8 ? 1 : 0; } const mids = box(half, w, h, 10);
  // detail left after closing: a picture has it, paper and shadows do not
  const m1 = box(L, w, h, 3), sq = new Float32Array(N); for (let i = 0; i < N; i++) { const e = (L[i] - m1[i]) / Math.max(16, m1[i]); sq[i] = e * e; } const tex = box(sq, w, h, 4);
  // parted at sudden steps: a shadow's edge, a picture's edge, a shaded box's edge (looked at two pixels wide – at the corner of a box the blur between two let it slip in)
  const own = new Int32Array(N), parts = [], stack = new Int32Array(N); let id = 0;
  const cast = new Float32Array(N), ok = new Uint8Array(N), up = reach(L, w, h, 2, true), low = reach(L, w, h, 2, false);
  const hue = new Float32Array(N); for (let i = 0; i < N; i++) hue[i] = tr[i] - tb[i]; const hUp = reach(hue, w, h, 2, true), hLow = reach(hue, w, h, 2, false); // (light leans warmer or bluer slowly; a pale blue or yellow box begins at once, 3.14.0)
  for (let i = 0; i < N; i++) { cast[i] = off(i); ok[i] = cast[i] < 1.7 && S[i] > 14 && up[i] - low[i] < 0.085 * up[i] + 1 && hUp[i] - hLow[i] < (S[i] < 60 ? 0.2 : 0.1) ? 1 : 0; }
  for (let i0 = 0; i0 < N; i0++) { if (!ok[i0] || own[i0]) continue; id++; let z = 0, n = 0, sum = 0, tx = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, rim = 0, sr = 0, sb = 0; stack[z++] = i0; own[i0] = id;
    while (z) { const i = stack[--z], x = i % w, y = (i - x) / w; n++; sum += S[i]; tx += tex[i]; sr += tr[i]; sb += tb[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (!x || !y || x === w - 1 || y === h - 1) rim++;
      const go = (j) => { if (ok[j] && !own[j] && Math.abs(L[j] - L[i]) < 0.05 * Math.max(L[i], L[j]) + 1.2) { own[j] = id; stack[z++] = j; } };
      if (x) go(i - 1); if (x < w - 1) go(i + 1); if (y) go(i - w); if (y < h - 1) go(i + w); }
    parts.push({ id, n, L: sum / n, tex: Math.sqrt(tx / n), r: sr / n, b: sb / n, x0, x1, y0, y1, rim }); }
  // which parts are paper: the biggest light one; a big one; and a darker one that runs in from the page's edge, as a shadow does, plain and with the paper's own tint.
  // What lies inside the page with paper all round it is a picture or a shaded box, never a shadow
  parts.sort((a, b) => b.n * b.L - a.n * a.L); const good = new Set(), main = parts[0], edge = (w + h) * 0.02;
  for (const p of parts) { if (p === main) { good.add(p.id); continue; } if (p.n < N * 0.004) continue; // (specks: the paper around them serves)
    const a = p.r - Pr, c = p.b - Pb, tone = Math.max(Math.abs((a - c) / 2) / (p.L < 60 ? 0.2 : 0.13), Math.abs((a + c) / 2) / 0.075), alike = tone < 0.8;
    if (!alike || p.tex > 0.055 || p.L < main.L * 0.22) continue; // (another colour, a picture's detail, black)
    if (p.n > N * 0.2 || p.rim > edge) { good.add(p.id); continue; }
    // (as light as the paper right round it – not as the page's middle light: under a lamp a shaded box can be lighter than that, 3.14.0)
    let q = 0, z = 0; for (let y = Math.max(0, p.y0 - 10); y <= Math.min(h - 1, p.y1 + 10); y++) for (let x = Math.max(0, p.x0 - 10); x <= Math.min(w - 1, p.x1 + 10); x++) { const i = y * w + x; if (own[i] === main.id) { q += L[i]; z++; } } if (p.L > (z > 40 ? q / z : main.L) * 0.97) good.add(p.id); }
  // (the steps themselves: paper too, unless something that is not paper lies right beside them – the edge of a shadow is, the edge of a box is not)
  const other = new Float32Array(N), badId = new Set(parts.filter(p => p.n >= N * 0.0008 && !good.has(p.id)).map(p => p.id)); for (let i = 0; i < N; i++) other[i] = cast[i] >= 1 && !good.has(own[i]) || S[i] <= 14 || badId.has(own[i]) ? 1 : 0; const beside = reach(other, w, h, 5, true);
  const isPaper = new Uint8Array(N); for (let i = 0; i < N; i++) isPaper[i] = good.has(own[i]) && cast[i] < 1 || (!own[i] && cast[i] < 1 && S[i] > 14 && !beside[i]) ? 1 : 0;
  let mask = new Float32Array(N), pn = 0; for (let i = 0; i < N; i++) if (isPaper[i]) { mask[i] = 1; pn++; }
  if (pn < N * 0.02) { mask.fill(1); }
  // a little in from its edges (a picture's rim, the blur of the closing)
  mask = reach(mask, w, h, 2, false);
  // carried across what is not paper: from near first, then from further and further away
  let bg = Cl.map(a => { const o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = a[i] * mask[i]; return o; }), have = mask;
  const out = [new Float32Array(N), new Float32Array(N), new Float32Array(N)], got = new Float32Array(N);
  for (let R = 1; R < Math.max(w, h) * 1.5; R = Math.ceil(R * 1.8)) { const m = box(box(have, w, h, R), w, h, R), v = bg.map(a => box(box(a, w, h, R), w, h, R)); let left = 0;
    for (let i = 0; i < N; i++) { if (got[i] >= 1) continue; const t = Math.min(1 - got[i], step(0.02, 0.3, m[i])); if (t > 0) { for (let c = 0; c < 3; c++) out[c][i] += t * v[c][i] / m[i]; got[i] += t; } if (got[i] < 0.999) left++; } if (!left) break; }
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) out[c][i] = got[i] > 0.01 ? out[c][i] / got[i] : 235;
  // what is a picture (detail and colour, broad), and what is shading (broad, plain, darker than its paper)
  let ink = 0; const pic = new Float32Array(N), shade = new Float32Array(N); for (let i = 0; i < N; i++) { const b = 0.299 * out[0][i] + 0.587 * out[1][i] + 0.114 * out[2][i], q = S[i] / Math.max(12, b); if (Y[i] < 0.72 * L[i]) ink++; shade[i] = 1 - step(0.86, 0.965, q); pic[i] = mask[i] ? 0 : step(0.03, 0.07, Math.sqrt(tex[i])) * step(0.22, 0.42, mids[i]) * step(0.05, 0.25, 1 - q + (off(i) > 1 ? 0.2 : 0)); }
  // (a picture is broad: a word, a stamp's ring, a thick line is not) – opened, then filled
  const pr_ = Math.max(4, Math.round(side / 80)); let P = reach(reach(box(pic, w, h, 2).map(v => (v > 0.35 ? 1 : 0)), w, h, pr_, true), w, h, pr_, false); P = reach(reach(P, w, h, pr_ * 2, false), w, h, pr_ * 2 + 1, true); P = box(P, w, h, 2);
  // is it a page at all? Paper is plain where nothing is printed, runs along most of the picture's edge, and is not strongly coloured
  let plain = 0, all = 0, rim = 0, rn = 0; const fine = box(Y, w, h, 1), gr = []; for (let i = 0; i < N; i += 5) if (isPaper[i]) gr.push(Math.abs(Y[i] - fine[i]) / Math.max(12, L[i])); gr.sort((a, b) => a - b); const grain = gr.length ? 1.4826 * gr[gr.length >> 1] : 0, flatTo = 1 - clamp(0.02 + 2.6 * grain, 0.045, 0.16); // (a photo in poor light is grainy: its paper is still plain, 3.14.0)
  const e = Math.max(4, Math.round(w / 50)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (isPaper[i]) { const q = Y[i] / Math.max(12, 0.299 * out[0][i] + 0.587 * out[1][i] + 0.114 * out[2][i]); all++; if (q > flatTo) plain++; } if (x < e * 2 && x >= e || x >= w - 2 * e && x < w - e || y < 2 * e && y >= e || y >= h - 2 * e && y < h - e) { rn++; if (isPaper[i]) rim++; } }
  let boxes = 0; for (const p of parts) if (!good.has(p.id) && p.n >= N * 0.004 && p.tex <= 0.055 && p.L > main.L * 0.6) boxes += p.n; // (plain shaded boxes are printed on the page: they speak for a page, 3.14.0)
  const dark = darkGround(img), pap = (pn + boxes) / N, pl_ = all ? plain / all : 0, ri = rn ? rim / rn : 0, white = Pr > 0.9 && Pr < 1.16 && Pb > 0.8 && Pb < 1.16;
  // (white or cream paper, most of the picture or of its edge – or paper of any colour, if nearly all of the picture is that, and plain)
  const page = !dark && mid(pl) > 36 && pap >= 0.5 && (white && (pap >= 0.7 && pl_ > 0.52 || pap >= 0.55 && ri >= 0.7 && pl_ > 0.7) || pap > 0.8 && ri > 0.85 && pl_ > 0.72);
  return { page, dark, plain: pl_, rim: ri, w, h, bg: out, pic: P, shade: box(shade, w, h, 1), paper: pn / N, ink: ink / N, tint: [Pr, Pb] };
}

// a small map read at full size, one row at a time: → fill(y, array of W)
export function rowsOf(map, w, h, W, H) {
  const X0 = new Int32Array(W), X1 = new Int32Array(W), FX = new Float32Array(W); for (let x = 0; x < W; x++) { const s = clamp((x + 0.5) * w / W - 0.5, 0, w - 1); X0[x] = Math.floor(s); X1[x] = Math.min(w - 1, X0[x] + 1); FX[x] = s - X0[x]; }
  return (y, out) => { const s = clamp((y + 0.5) * h / H - 0.5, 0, h - 1), y0 = Math.floor(s) * w, y1 = Math.min(h - 1, Math.floor(s) + 1) * w, fy = s - Math.floor(s); for (let x = 0; x < W; x++) { const a = X0[x], b = X1[x], f = FX[x], t = map[y0 + a] + (map[y0 + b] - map[y0 + a]) * f, u = map[y1 + a] + (map[y1 + b] - map[y1 + a]) * f; out[x] = t + (u - t) * fy; } };
}

// The page cleaned: light and tint evened out, paper white, print a little darker, colours true, pictures left alone.
// white: how firmly faint grey near the paper goes to white (0..1); vivid: colour of marks (1 = as it is)
export function cleanPage(img, P, { contrast = 0.5, sharpen = 0.5, white = 0.8, vivid = 1.06, flatten = 1, notes = false } = {}) {
  const W = img.width, H = img.height, s = img.data, out = new ImageData(W, H), d = out.data, f = P.bg.map(m => rowsOf(m, P.w, P.h, W, H)), fp = rowsOf(P.pic, P.w, P.h, W, H), fs = rowsOf(P.shade, P.w, P.h, W, H);
  const R = new Float32Array(W), G = new Float32Array(W), B = new Float32Array(W), Q = new Float32Array(W), Z = new Float32Array(W), YY = new Float32Array(W * H), PIC = sharpen > 0 ? new Uint8Array(W * H) : null;
  const bp = 0.05 + 0.13 * contrast, cur = 1.04 + 0.26 * contrast, lo = 0.9 - 0.1 * white, hi = 0.975 - 0.045 * white, T = new Float32Array(1025);
  for (let i = 0; i <= 1024; i++) T[i] = Math.pow(clamp((i / 1024 - bp) / (0.985 - bp), 0, 1), cur);
  for (let y = 0; y < H; y++) {
    f[0](y, R); f[1](y, G); f[2](y, B); fp(y, Q); fs(y, Z); let o = y * W * 4;
    for (let x = 0; x < W; x++, o += 4) {
      let kr = Math.min(5, 1 / Math.max(20, R[x])), kg = Math.min(5, 1 / Math.max(20, G[x])), kb = Math.min(5, 1 / Math.max(20, B[x])); if (flatten < 1) { const a = 1 - flatten; kr = kr * flatten + a / 255; kg = kg * flatten + a / 255; kb = kb * flatten + a / 255; }
      let r = s[o] * kr, g = s[o + 1] * kg, b = s[o + 2] * kb; const l = 0.299 * r + 0.587 * g + 0.114 * b, deep = G[x] < 120 ? (120 - G[x]) * 0.0016 : 0, mx = Math.max(r, g, b), c = mx - Math.min(r, g, b), pic = Q[x], plain = 1 - pic;
      // ink darker, coloured marks keep their own brightness
      const dull = 1 - step(0.08, 0.24, c), t = T[clamp(l * 1024, 0, 1024) | 0], v = l + (t - l) * dull * plain, k = l > 0.002 ? v / l : 0; r *= k; g *= k; b *= k;
      if (vivid !== 1 && plain > 0) { const u = 1 + (vivid - 1) * plain * step(0.05, 0.15, c); r = v + (r - v) * u; g = v + (g - v) * u; b = v + (b - v) * u; }
      // (notes: ruled lines, squares and the other side's print are lighter than any pen – they go with the paper, whatever their tint)
      if (notes) { const u = step(0.62, 0.8, l + deep); if (u > 0) { r += (1 - r) * u; g += (1 - g) * u; b += (1 - b) * u; } }
      // paper → white: what is light and nearly colourless; not on shading, not in pictures
      const w = step(lo - deep, hi - deep * 0.7, l) * (1 - step(0.05, 0.12, c)) * plain * (1 - Z[x] * step(0.72, 0.9, l)); if (w > 0) { r += (1 - r) * w; g += (1 - g) * w; b += (1 - b) * w; }
      const m2 = Math.max(r, g, b); if (m2 > 1) { const e = 1 / m2; r *= e; g *= e; b *= e; } // (a highlight lighter than its paper: its colour kept, not run up to white)
      d[o] = r * 255 + 0.5; d[o + 1] = g * 255 + 0.5; d[o + 2] = b * 255 + 0.5; d[o + 3] = 255;
      if (PIC) { YY[y * W + x] = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]; PIC[y * W + x] = pic > 0.5 ? 1 : 0; }
    }
  }
  if (sharpen > 0) { const bl = box(YY, W, H, 1); for (let i = 0, o = 0; i < YY.length; i++, o += 4) { if (YY[i] > 253) continue; const e = sharpen * (PIC[i] ? 0.45 : 1) * (YY[i] - bl[i]); if (Math.abs(e) < 1.5) continue; d[o] += e; d[o + 1] += e; d[o + 2] += e; } }
  return out;
}

// light lines on a dark ground (a blueprint, a blackboard, a screen): turned round, so they print as dark lines on white
export function turnRound(img) { const n = new ImageData(img.width, img.height), a = img.data, b = n.data; for (let i = 0; i < a.length; i += 4) { b[i] = 255 - a[i]; b[i + 1] = 255 - a[i + 1]; b[i + 2] = 255 - a[i + 2]; b[i + 3] = 255; } return n; }
// is the ground dark, with light marks on it? (dark most of the way, and the marks lighter than what is round them)
export function darkGround(img) { const W = img.width, H = img.height, d = img.data, all = [], C = 8; let up = 0, down = 0, bright = 0; const q = (v, t) => v[Math.floor(t * (v.length - 1))];
  // (place by place: a page more than half in shadow has a dark middle and a light part too, but its marks are darker than the paper beside them; on a blackboard they are lighter, 3.14.0)
  for (let cy = 0; cy < C; cy++) for (let cx = 0; cx < C; cx++) { const v = [], x1 = (cx + 1) * W / C, y1 = (cy + 1) * H / C, st = Math.max(1, Math.floor(Math.sqrt(W * H / 40000))); for (let y = Math.floor(cy * H / C); y < y1; y += st) for (let x = Math.floor(cx * W / C); x < x1; x += st) { const o = (y * W + x) * 4; v.push(0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]); }
    if (!v.length) continue; for (const x of v) all.push(x); v.sort((a, b) => a - b); const m = q(v, 0.5), hi = q(v, 0.98) - m, lo = m - q(v, 0.02); if (Math.max(hi, lo) < 14 + m * 0.1) continue; if (hi > lo) { up++; if (hi > 60) bright++; } else down++; }
  // (a board with a few lines on it only: too little light in all, but light it is wherever there is something)
  all.sort((a, b) => a - b); return q(all, 0.5) < 120 && up > down && (q(all, 0.985) - q(all, 0.5) > 60 || !down && bright > 1); }

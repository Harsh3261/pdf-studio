// Scans in layers (3.6.0): a scanned page is ink on paper. The ink is kept as a sharp black-or-nothing picture at full size, with its own colours beside it, the
// paper as a small soft picture underneath – far smaller than one photo of everything, and the letters stay crisp. Places that are neither (a photo on the
// page, white letters on a dark band) are noticed, because the layers would not look like the page there, and are kept as they were.
// The ink is written as JBIG2 the plain way: every dot coded by itself. The kind that stores one copy of a letter and uses it for all that look alike has
// turned sixes into eights in copiers; it is not used here.

// ---------- JBIG2, generic region, template 0 (ISO 14492, 6.2 and Annex E) ----------
const QE = [0x5601, 0x3401, 0x1801, 0x0ac1, 0x0521, 0x0221, 0x5601, 0x5401, 0x4801, 0x3801, 0x3001, 0x2401, 0x1c01, 0x1601, 0x5601, 0x5401, 0x5101, 0x4801, 0x3801, 0x3401, 0x3001, 0x2801, 0x2401, 0x2201, 0x1c01, 0x1801, 0x1601, 0x1401, 0x1201, 0x1101, 0x0ac1, 0x09c1, 0x08a1, 0x0521, 0x0441, 0x02a1, 0x0221, 0x0141, 0x0111, 0x0085, 0x0049, 0x0025, 0x0015, 0x0009, 0x0005, 0x0001, 0x5601];
const NM = [1, 2, 3, 4, 5, 38, 7, 8, 9, 10, 11, 12, 13, 29, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 45, 46], NL = [1, 6, 9, 12, 29, 33, 6, 14, 14, 14, 17, 18, 20, 21, 14, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 46], SW = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1];
// bits: one byte a dot (1 = ink) → the coded bytes of the region
export function codeGeneric(bits, W, H) {
  const I = new Uint8Array(65536), M = new Uint8Array(65536); let A = 0x8000, C = 0, CT = 12, out = new Uint8Array(Math.max(4096, W * H >> 5)), n = 0, B = -1; // B: the byte waiting
  const put = (b) => { if (n === out.length) { const q = new Uint8Array(out.length * 2); q.set(out); out = q; } out[n++] = b; };
  const byteOut = () => {
    if (B === 0xff) { put(B); B = C >>> 20; C &= 0xfffff; CT = 7; return; }
    if (C >= 0x8000000) { B++; if (B === 0xff) { C &= 0x7ffffff; put(B); B = C >>> 20; C &= 0xfffff; CT = 7; return; } C &= 0x7ffffff; }
    if (B >= 0) put(B); B = C >>> 19; C &= 0x7ffff; CT = 8;
  };
  const enc = (cx, d) => {
    let i = I[cx]; const q = QE[i]; A -= q;
    if (d === M[cx]) { if (A & 0x8000) { C += q; return; } if (A < q) A = q; else C += q; I[cx] = NM[i]; }
    else { if (A < q) C += q; else A = q; if (SW[i]) M[cx] ^= 1; I[cx] = NL[i]; }
    do { A = (A << 1) & 0xffff; C = (C * 2); if (--CT === 0) byteOut(); } while (!(A & 0x8000));
  };
  const Z = new Uint8Array(W + 8); let p1 = Z, p2 = Z, was = 0; const row = (y) => { const r = new Uint8Array(W + 8); r.set(bits.subarray(y * W, y * W + W), 4); return r; };
  for (let y = 0; y < H; y++) {
    const r = row(y); let same = 1; for (let x = 4; x < W + 4; x++) if (r[x] !== p1[x]) { same = 0; break; }
    enc(0x9b25, same ^ was); was = same; // (a row like the one above: one mark for all of it)
    if (!same) {
      // the sixteen dots around: two rows up x−2…x+2 wait for the adaptive ones at their usual places, (3,−1) (−3,−1) (2,−2) (−2,−2)
      let a = p2[4] << 1 | p2[5], b = p1[4] << 2 | p1[5] << 1 | p1[6], c = 0; // a: three dots of row −2, b: five of row −1, c: four before
      for (let x = 0, q = 4; x < W; x++, q++) {
        const cx = c | p1[q + 3] << 4 | b << 5 | p1[q - 3] << 10 | p2[q + 2] << 11 | a << 12 | p2[q - 2] << 15, d = r[q]; enc(cx, d);
        a = (a << 1 | p2[q + 2]) & 7; b = (b << 1 | p1[q + 3]) & 31; c = (c << 1 | d) & 15;
      }
    }
    p2 = p1; p1 = r;
  }
  // the end
  const T = C + A; C = (C - C % 0x10000) + 0xffff; if (C >= T) C -= 0x8000; C *= 2 ** CT; byteOut(); C *= 2 ** CT; byteOut(); if (B !== 0xff) { put(B); put(0xff); } else put(B); put(0xac);
  return out.subarray(0, n);
}
// as a PDF takes it: the page's size, then the one region
export function jbig2(bits, W, H) {
  const D = codeGeneric(bits, W, H), u32 = (v) => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255];
  const page = [...u32(0), 48, 0, 1, ...u32(19), ...u32(W), ...u32(H), ...u32(0), ...u32(0), 0, 0, 0], region = [...u32(1), 38, 0, 1, ...u32(17 + 1 + 8 + D.length), ...u32(W), ...u32(H), ...u32(0), ...u32(0), 0, 0x08, 3, 0xff, 0xfd, 0xff, 2, 0xfe, 0xfe, 0xfe];
  const o = new Uint8Array(page.length + region.length + D.length); o.set(page); o.set(region, page.length); o.set(D, page.length + region.length); return o;
}

// ---------- a page taken apart ----------
// px: RGBA of the picture; opt.paper: how many dots across the soft layers are (0.22 of the width by default), opt.sharp: 2 = the ink drawn at twice the size
// (a scan of 150 or 200 dots an inch: its letters would show steps). → { W, H, ink (bytes), n (ink dots), bg, fg: { w, h, rgb }, one (a single colour for all ink) , keep: boxes [x0, y0, x1, y1] kept as they were, share } or null: not a page of ink on paper
export function takeApart(px, W, H, opt = {}) {
  const B = Math.max(8, Math.round(W / 160)), bw = Math.ceil(W / B), bh = Math.ceil(H / B), N = bw * bh;
  // 1. the paper under each small square: the light end of its dots, a channel at a time; squares full of ink take it from their neighbours
  const P = [new Float32Array(N), new Float32Array(N), new Float32Array(N)], hist = new Uint16Array(64);
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) for (let c = 0; c < 3; c++) { hist.fill(0); let n = 0; const x1 = Math.min(W, (i + 1) * B), y1 = Math.min(H, (j + 1) * B); for (let y = j * B; y < y1; y += 2) for (let x = i * B; x < x1; x += 2) { hist[px[4 * (y * W + x) + c] >> 2]++; n++; } let k = 63, s = 0; const want = Math.max(1, n * 0.2); while (k > 0 && (s += hist[k]) < want) k--; P[c][j * bw + i] = k * 4 + 2; }
  const lum = (i) => P[0][i] * 0.3 + P[1][i] * 0.59 + P[2][i] * 0.11;
  for (let r = 0; r < 2; r++) { // (a thick letter, a ruled corner: darker than the paper two squares away on both sides)
    const Q = P.map(p => p.slice()); for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const at = j * bw + i, v = lum(at); let best = -1, bl = v + 22; for (const [a, b] of [[2, 0], [0, 2], [2, 2], [2, -2]]) { const i0 = i - a, i1 = i + a, j0 = j - b, j1 = j + b; if (i0 < 0 || i1 >= bw || Math.min(j0, j1) < 0 || Math.max(j0, j1) >= bh) continue; const p = j0 * bw + i0, q = j1 * bw + i1, lo = Math.min(lum(p), lum(q)); if (lo > bl && Math.abs(lum(p) - lum(q)) < 30) { bl = lo; best = lum(p) < lum(q) ? p : q; } } if (best >= 0) for (let c = 0; c < 3; c++) Q[c][at] = P[c][best]; }
    for (let c = 0; c < 3; c++) P[c].set(Q[c]);
  }
  // 2. how much darker than its paper each dot is (the channel that shows it most: red ink counts as ink)
  const D = new Uint8Array(W * H), xi = new Int32Array(W), xf = new Float32Array(W); for (let x = 0; x < W; x++) { const u = Math.min(bw - 1.001, Math.max(0, (x + 0.5) / B - 0.5)); xi[x] = Math.floor(u); xf[x] = u - xi[x]; }
  const line = [new Float32Array(bw), new Float32Array(bw), new Float32Array(bw)], pap = (y) => { const v = Math.min(bh - 1.001, Math.max(0, (y + 0.5) / B - 0.5)), j = Math.max(0, Math.floor(v)), f = bh > 1 ? v - j : 0, j1 = Math.min(bh - 1, j + 1); for (let c = 0; c < 3; c++) for (let i = 0; i < bw; i++) line[c][i] = P[c][j * bw + i] * (1 - f) + P[c][j1 * bw + i] * f; };
  for (let y = 0; y < H; y++) { pap(y); for (let x = 0, o = y * W; x < W; x++, o++) { const i = xi[x], f = xf[x], i1 = Math.min(bw - 1, i + 1); let d = 0; for (let c = 0; c < 3; c++) { const e = line[c][i] * (1 - f) + line[c][i1] * f - px[4 * o + c]; if (e > d) d = e; } D[o] = d; } }
  // 3. ink: past half of how dark it gets nearby
  const top = new Uint8Array(N); for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { hist.fill(0); let n = 0; const x1 = Math.min(W, (i + 1) * B), y1 = Math.min(H, (j + 1) * B); for (let y = j * B; y < y1; y++) for (let x = i * B; x < x1; x++) { hist[D[y * W + x] >> 2]++; n++; } let k = 63, s = 0; while (k > 0 && (s += hist[k]) < n * 0.015) k--; top[j * bw + i] = k * 4; }
  const T = new Float32Array(N); for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { let m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < bw && y < bh) m = Math.max(m, top[y * bw + x] * (a || b ? 0.85 : 1)); } T[j * bw + i] = Math.max(opt.least || 26, m * 0.47) / 0.47; }
  // how soft its edges are: of the dots that are ink at all, those halfway between ink and paper. A page out of focus has no clean edge to cut along –
  // the holes of its a, e and 8 would close
  let half = 0, full = 0; for (let y = 0; y < H; y += 2) for (let x = 0, j = Math.min(bh - 1, Math.floor(y / B)); x < W; x++) { const t = top[j * bw + Math.min(bw - 1, Math.floor(x / B))]; if (t < 60) continue; const d = D[y * W + x] / t; if (d > 0.25) { full++; if (d < 0.72) half++; } } const soft0 = full ? half / full : 0;
  // the darkness a few dots around (a small running mean): a point or a hair fainter than the print beside it stands out from it, the hole of an e does not
  const r = Math.max(2, Math.round(W / (opt.near || 480))), m = 2 * r + 1, G = new Uint8Array(W * H); { const S = new Uint16Array(W * H), Q = new Float32Array(W); for (let y = 0; y < H; y++) { let s = 0; const o = y * W; for (let x = -r; x <= r; x++) s += D[o + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { S[o + x] = s; s += D[o + Math.min(W - 1, x + r + 1)] - D[o + Math.max(0, x - r)]; } } for (let y = -r; y <= r; y++) for (let x = 0, o = Math.min(H - 1, Math.max(0, y)) * W; x < W; x++) Q[x] += S[o + x]; for (let y = 0; y < H; y++) { const o = y * W, a = Math.min(H - 1, y + r + 1) * W, b = Math.max(0, y - r) * W; for (let x = 0; x < W; x++) { G[o + x] = Q[x] / (m * m); Q[x] += S[a + x] - S[b + x]; } } }
  const z = opt.sharp === 2 ? 2 : 1, IW = W * z, IH = H * z, ink = new Uint8Array(IW * IH); let n = 0;
  const K = opt.k ?? 0.07, at2 = (M, o, fx, fy) => (M[o] * (1 - fx) + M[o + 1] * fx) * (1 - fy) + (M[o + W] * (1 - fx) + M[o + W + 1] * fx) * fy;
  for (let y = 0; y < IH; y++) { const sy = z === 1 ? y : Math.max(0, Math.min(H - 1.001, (y + 0.5) / 2 - 0.5)), y0 = Math.floor(sy), fy = sy - y0, j = Math.min(bh - 1, Math.floor(y0 / B)); for (let x = 0; x < IW; x++) { let v, g, x0 = x; if (z === 1) { v = D[y * W + x]; g = G[y * W + x]; } else { const sx = Math.max(0, Math.min(W - 1.001, (x + 0.5) / 2 - 0.5)); x0 = Math.floor(sx); const o = y0 * W + x0; v = at2(D, o, sx - x0, fy); if (v < 14) continue; g = at2(G, o, sx - x0, fy); } const t = T[j * bw + Math.min(bw - 1, Math.floor(x0 / B))]; if (v > t * 0.8 || v - g > Math.max(9, t * K) && v > Math.max(20, t * 0.2)) { ink[y * IW + x] = 1; n++; } } }
  // lone specks are grain, not ink
  const R = z * 1; for (let y = R; y < IH - R; y++) for (let x = R; x < IW - R; x++) { const o = y * IW + x; if (!ink[o]) continue; let s = 0; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) s += ink[o + b * IW + a]; if (s <= (z === 1 ? 2 : 5)) { ink[o] = 0; n--; } }
  // what is far paler than the print around it and touches none of it (the edge of a grey band, a bleached point) would be painted as dark as the print: not ink
  const T2 = T.slice(); for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < bw && y < bh) T2[j * bw + i] = Math.max(T2[j * bw + i], T[y * bw + x]); }
  for (let y = 2; y < H - 2; y++) for (let x = 2, j = Math.min(bh - 1, Math.floor(y / B)); x < W - 2; x++) { const o = y * W + x, i = z === 1 ? o : y * 2 * IW + x * 2; if (z === 1 ? !ink[i] : !(ink[i] || ink[i + 1] || ink[i + IW] || ink[i + IW + 1])) continue; const t = T2[j * bw + Math.min(bw - 1, Math.floor(x / B))]; if (D[o] > t * 0.36) continue; let on = false; for (let b = -2; b <= 2 && !on; b++) for (let a = -2; a <= 2; a++) if (D[o + b * W + a] > t * 0.55) { on = true; break; } if (on) continue; if (z === 1) { ink[i] = 0; n--; } else for (const q of [i, i + 1, i + IW, i + IW + 1]) if (ink[q]) { ink[q] = 0; n--; } }
  const share = n / (IW * IH);
  // 3b. marks too faint to be ink and too small for the soft paper picture: the decimal points a scan app has bleached to a light grey. Lost, 35.4 would read 354.
  // They get a layer of their own, in their own pale colour. What counts as a mark: clearly above the grain of this paper
  const faint = new Uint8Array(W * H); let nf = 0, fcol = null; { const q = new Uint32Array(64); let t = 0; for (let y = 1; y < H; y += 5) for (let x = 1; x < W; x += 5) { const o = y * W + x; if (D[o] < 64 && G[o] < 12) { q[D[o]]++; t++; } } let k = 0, c = 0; while (k < 63 && (c += q[k]) < t * 0.985) k++; const least = Math.max(10, k * 1.6 + 2), sum = [0, 0, 0];
    const pit = (o, s) => { let a = 255, b = 255; for (let i = 3; i <= 6; i++) { const p = D[o - i * s], q = D[o + i * s]; if (p < a) a = p; if (q < b) b = q; } return Math.max(a, b); }, rise = Math.max(5, least * 0.5); // (it stands out on both sides, across and down)
    for (let y = 7; y < H - 7; y++) for (let x = 7; x < W - 7; x++) { const o = y * W + x; if (D[o] < least || D[o] - pit(o, 1) < rise || D[o] - pit(o, W) < rise) continue; const Y = y * z, X = x * z; if (ink[Y * IW + X] || ink[Y * IW + X + 2 * z] || ink[Y * IW + X - 2 * z] || ink[(y + 2) * z * IW + X] || ink[(y - 2) * z * IW + X]) continue; faint[o] = 1; }
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const o = y * W + x; if (!faint[o]) continue; let c5 = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) c5 += faint[o + b * W + a] ? 1 : 0; if (c5 < 7) { faint[o] = 2; continue; } nf++; for (let c = 0; c < 3; c++) sum[c] += px[4 * o + c]; } for (let i = 0; i < faint.length; i++) if (faint[i] === 2) faint[i] = 0;
    if (nf > W * H * 0.02) { faint.fill(0); nf = 0; } if (nf) fcol = sum.map(v => Math.round(v / nf)); }
  // 4. the soft layers: the paper between the ink, and the colour of the ink, small
  const sw = Math.max(8, Math.round(W * (opt.paper || 0.22))), k = W / sw, sh = Math.max(8, Math.round(H / k)), bg = new Float32Array(sw * sh * 3), bn = new Float32Array(sw * sh), fw = Math.max(4, Math.round(sw / 3)), fk = W / fw, fh = Math.max(4, Math.round(H / fk)), fg = new Float32Array(fw * fh * 3), fn = new Float32Array(fw * fh);
  for (let y = 0; y < H; y++) { const by = Math.min(sh - 1, Math.floor(y / k)), fy = Math.min(fh - 1, Math.floor(y / fk)); for (let x = 0; x < W; x++) {
    const o = y * W + x, near = (a, b) => { const X = (x + a) * z, Y = (y + b) * z; return X >= 0 && Y >= 0 && X < IW && Y < IH && (ink[Y * IW + X] || z > 1 && ink[Y * IW + X + 1]); }, on = near(0, 0);
    if (on) { const q = fy * fw + Math.min(fw - 1, Math.floor(x / fk)), w = near(1, 0) && near(-1, 0) && near(0, 1) && near(0, -1) ? 1 : 0.004 * (D[o] / 255) ** 2; for (let c = 0; c < 3; c++) fg[q * 3 + c] += px[4 * o + c] * w; fn[q] += w; } // (the heart of a stroke counts, its soft edge hardly)
    else if (!(near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1) || near(2, 0) || near(-2, 0) || near(0, 2) || near(0, -2))) { const q = by * sw + Math.min(sw - 1, Math.floor(x / k)); for (let c = 0; c < 3; c++) bg[q * 3 + c] += px[4 * o + c]; bn[q]++; }
  } }
  const fill = (v, n, w, h) => { const todo = []; for (let i = 0; i < w * h; i++) if (n[i] > 0) { for (let c = 0; c < 3; c++) v[3 * i + c] /= n[i]; n[i] = 1; } else todo.push(i); let left = todo; for (let turn = 0; left.length && turn < w + h; turn++) { const set = []; left = left.filter(i => { const x = i % w, y = i / w | 0; let s = 0; const q = [0, 0, 0]; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h || n[Y * w + X] !== 1) continue; s++; for (let c = 0; c < 3; c++) q[c] += v[3 * (Y * w + X) + c]; } if (!s) return true; for (let c = 0; c < 3; c++) v[3 * i + c] = q[c] / s; set.push(i); return false; }); for (const i of set) n[i] = 1; if (!set.length) break; } };
  // a square that holds only the edge of a letter – the foot of a line of print – takes its colour from the squares beside it that hold the heart of one: its own pixels
  // are half paper, and the feet of the letters came out grey
  { const G0 = fg.slice(), N0 = fn.slice(); for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) { const q = j * fw + i; if (!N0[q] || N0[q] >= 3) continue; let n = 0; const v = [0, 0, 0]; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= fw || y >= fh) continue; const p = y * fw + x; if (N0[p] < 3) continue; n += N0[p]; for (let c = 0; c < 3; c++) v[c] += G0[3 * p + c]; } if (n) { for (let c = 0; c < 3; c++) fg[3 * q + c] = v[c]; fn[q] = n; } } }
  // one colour of ink for all? (black print: no colour picture needed)
  let one = null; { let s = 0; const q = [0, 0, 0]; for (let i = 0; i < fw * fh; i++) if (fn[i] >= 3) { s += fn[i]; for (let c = 0; c < 3; c++) q[c] += fg[3 * i + c]; } if (s) { for (let c = 0; c < 3; c++) q[c] /= s; let off = 0; for (let i = 0; i < fw * fh; i++) if (fn[i] >= 3) { const e = Math.max(...q.map((v, c) => Math.abs(v - fg[3 * i + c] / fn[i]))); if (e > 42) off += fn[i]; } if (off < s * 0.004) one = q.map(v => Math.round(v)); } }
  fill(bg, bn, sw, sh); fill(fg, fn, fw, fh);
  // 5. put together again and held against the page: squares that would not look the same are kept as pictures
  const bad = new Uint8Array(N); let nb = 0; { const q = Float32Array.from({ length: N }, (_, i) => lum(i)).sort(), page = q[Math.floor(N * 0.6)]; for (let i = 0; i < N; i++) if (lum(i) < page * 0.66) { bad[i] = 1; nb++; } } // (a dark band, a filled area: a picture, not paper)
  // …and the dark band whole (3.7.0): where its white letters stand close, the squares took the letters for the paper and the band for ink, and the pieces between the kept
  // ones showed the letters twice. Judged by how much of it is dark, over a few squares together: no line of print, however bold, is that full
  const dark = new Float32Array(N), filled = new Uint8Array(N); { const q = Float32Array.from({ length: N }, (_, i) => lum(i)).sort(), lim = q[Math.floor(N * 0.6)] * 0.66; for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { let s = 0, t = 0; for (let y = j * B + 1; y < Math.min(H, (j + 1) * B); y += 2) for (let x = i * B + 1; x < Math.min(W, (i + 1) * B); x += 2) { const o = 4 * (y * W + x); t++; if (px[o] * 0.3 + px[o + 1] * 0.59 + px[o + 2] * 0.11 < lim) s++; } dark[j * bw + i] = t ? s / t : 0; }
    for (const [w, h, least] of [[4, 4, 0.58], [8, 2, 0.64], [2, 8, 0.64]]) for (let j = 0; j + h <= bh; j++) for (let i = 0; i + w <= bw; i++) { let s = 0; for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) s += dark[(j + b) * bw + i + a]; if (s > least * w * h) for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) filled[(j + b) * bw + i + a] = 1; }
    const st = []; for (let i = 0; i < N; i++) if (filled[i]) st.push(i); while (st.length) { const o = st.pop(), x = o % bw, y = o / bw | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b, q = Y * bw + X; if (X < 0 || Y < 0 || X >= bw || Y >= bh || filled[q] || dark[q] < 0.5) continue; filled[q] = 1; st.push(q); } }
    // (white letters wider than the dark between them: what lies in a band's row with dark on both sides belongs to it)
    for (let j = 0; j < bh; j++) for (let i = 0, last = -1; i < bw; i++) if (filled[j * bw + i]) { if (last >= 0 && i - last > 1 && i - last <= 5) for (let a = last + 1; a < i; a++) filled[j * bw + a] = 1; last = i; } }
  const soft = (v, w, h, kk, x, y, c) => { const u = Math.min(w - 1.001, Math.max(0, (x + 0.5) / kk - 0.5)), t = Math.min(h - 1.001, Math.max(0, (y + 0.5) / kk - 0.5)), i = Math.floor(u), j = Math.floor(t), a = u - i, b = t - j, o = 3 * (j * w + i) + c; return (v[o] * (1 - a) + v[o + 3] * a) * (1 - b) + (v[o + 3 * w] * (1 - a) + v[o + 3 * w + 3] * a) * b; };
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { let e2 = 0, s = 0, on = 0; const cell = [0, 0, 0], own = [0, 0, 0]; for (let y = j * B + 1; y < Math.min(H, (j + 1) * B); y += 2) for (let x = i * B + 1; x < Math.min(W, (i + 1) * B); x += 2) { const I = ink[y * z * IW + x * z]; on += I; let e = 0; for (let c = 0; c < 3; c++) { const want = px[4 * (y * W + x) + c], is = I ? (one ? one[c] : soft(fg, fw, fh, fk, x, y, c)) : soft(bg, sw, sh, k, x, y, c); cell[c] += want; own[c] += is; e = Math.max(e, Math.abs(want - is)); } e2 += e > 46 ? 1 : 0; s++; }
    const shift = Math.max(...cell.map((v, c) => Math.abs(v - own[c]) / s)); if (on > s * 0.8 || e2 > s * (on ? 0.42 : 0.16) || shift > 30) { bad[j * bw + i] = 1; nb++; } }
  // …lone squares forgiven, the rest grown by one and boxed
  const real = new Uint8Array(N); for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { if (!bad[j * bw + i]) continue; let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < bw && y < bh) s += bad[y * bw + x]; } if (s >= 4) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < bw && y < bh) real[y * bw + x] = 1; } }
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) if (filled[j * bw + i]) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < bw && y < bh) real[y * bw + x] = 1; }
  const keep = [], seen = new Uint8Array(N); for (let i0 = 0; i0 < N; i0++) { if (!real[i0] || seen[i0]) continue; const st = [i0]; seen[i0] = 1; let a = bw, b = bh, c = 0, d = 0; while (st.length) { const i = st.pop(), x = i % bw, y = i / bw | 0; a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); for (const [X, Y] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (X >= 0 && Y >= 0 && X < bw && Y < bh && real[Y * bw + X] && !seen[Y * bw + X]) { seen[Y * bw + X] = 1; st.push(Y * bw + X); } } keep.push([a * B, b * B, Math.min(W, (c + 1) * B), Math.min(H, (d + 1) * B)]); }
  for (let m = true; m;) { m = false; for (let i = 0; i < keep.length && !m; i++) for (let j = i + 1; j < keep.length; j++) { const p = keep[i], q = keep[j]; if (p[0] <= q[2] + B && q[0] <= p[2] + B && p[1] <= q[3] + B && q[1] <= p[3] + B) { keep[i] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; keep.splice(j, 1); m = true; break; } } }
  const area = keep.reduce((s, b) => s + (b[2] - b[0]) * (b[3] - b[1]), 0) / (W * H);
  for (const b of keep) for (let y = b[1] * z; y < b[3] * z; y++) ink.fill(0, y * IW + b[0] * z, y * IW + b[2] * z); // (no ink over what is kept)
  const rgb = (v, w, h) => { const o = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { o[4 * i] = v[3 * i]; o[4 * i + 1] = v[3 * i + 1]; o[4 * i + 2] = v[3 * i + 2]; o[4 * i + 3] = 255; } return o; };
  return { W, H, soft: soft0, faint: nf ? faint : null, nf, fcol, ink, IW, IH, n, share, one, bg: { w: sw, h: sh, rgba: rgb(bg, sw, sh) }, fg: one ? null : { w: fw, h: fh, rgba: rgb(fg, fw, fh) }, keep, kept: area };
}

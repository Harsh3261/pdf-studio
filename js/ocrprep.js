// Before a page is read (3.0.0): the picture is made easier for the engine. Its English model has no Ø and reads ± as £, °
// as 7 or 9 – so these marks are found by their shape, taken out of the copy the engine gets, and put back into the words
// by their place. Grain is smoothed away first (a grainy photo read as nothing at all), and marks of ink that no word
// covered, or that were read unsurely, are read a second time by themselves.
import { freeCanvas } from './lib.js?v=3.10.1';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const N = 20; // (shapes are compared on a 20 × 20 grid, with their width : height)
let TPL = null;
function templates() {
  if (TPL) return TPL; TPL = [];
  const c = document.createElement('canvas'); c.width = c.height = 120; const g = c.getContext('2d', { willReadFrequently: true });
  const add = (ch, font) => {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 120, 120); g.font = font; g.fillText(ch, 20, 85); const d = g.getImageData(0, 0, 120, 120).data;
    let x0 = 120, y0 = 120, x1 = -1, y1 = -1; for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (d[4 * (y * 120 + x) + 3] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return; TPL.push({ ch, v: grid((x, y) => d[4 * (y * 120 + x) + 3] / 255, x0, y0, x1 + 1, y1 + 1), asp: (x1 + 1 - x0) / (y1 + 1 - y0) });
  };
  for (const f of ['Arimo', 'Tinos', 'Cousine', 'Roboto']) for (const w of [400, 700]) for (const ch of 'Ø±°0123456789ABDGHKMNOQRSTUVXYZabdeghknopqsuxz@©®&%$#£€+=*?') add(ch, `${w} 64px "${f}"`);
  add('Ø', '64px "Arimo"'); for (const f of ['Arimo']) add('⌀', `64px "${f}"`);
  freeCanvas(c); return TPL;
}
// a shape's ink averaged on the grid, lightly softened, zero mean, unit length
function grid(at, x0, y0, x1, y1) {
  const v = new Float32Array(N * N), w = x1 - x0, h = y1 - y0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const ax = x0 + i * w / N, bx = x0 + (i + 1) * w / N, ay = y0 + j * h / N, by = y0 + (j + 1) * h / N; let s = 0, n = 0;
    for (let y = Math.floor(ay); y < Math.max(Math.floor(ay) + 1, Math.ceil(by)); y++) for (let x = Math.floor(ax); x < Math.max(Math.floor(ax) + 1, Math.ceil(bx)); x++) { if (x >= x1 || y >= y1) continue; s += at(x, y); n++; } v[j * N + i] = n ? s / n : 0;
  }
  const o = new Float32Array(N * N); let m = 0, q = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0, k = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b, z = a && b ? 1 : a || b ? 2 : 4; if (x >= 0 && y >= 0 && x < N && y < N) { s += v[y * N + x] * z; k += z; } } o[j * N + i] = s / k; m += s / k; }
  m /= N * N; for (let i = 0; i < o.length; i++) { o[i] -= m; q += o[i] * o[i]; } q = Math.sqrt(q) || 1; for (let i = 0; i < o.length; i++) o[i] /= q; return o;
}
function classify(v, asp) { // → [best mark, its likeness, the best other letter's likeness]
  let a = [null, -1], b = -1, z0 = -1; for (const t of templates()) { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * t.v[i]; s -= 0.35 * Math.abs(Math.log(asp / t.asp)); if (/[Ø⌀±°]/.test(t.ch)) { if (s > a[1]) a = [t.ch, s]; } else if (t.ch === 'O' || t.ch === 'o' || t.ch === '0') z0 = Math.max(z0, s); else if (s > b) b = s; } return [a[0], a[1], b, z0];
}

// a breath for the screen between two pieces of work (3.7.0: a page prepared in one go froze a phone for seconds)
const breath = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
// canvas (dark letters on light paper, or close to it) → { canvas: what the engine reads, marks, shapes, H } ; the canvas given is left as it is
export async function prepare(canvas, { symbols = true } = {}) {
  const W = canvas.width, H = canvas.height; if (W < 24 || H < 16) return null;
  if (symbols) await Promise.all(['Arimo', 'Tinos', 'Cousine', 'Roboto'].flatMap(f => [400, 700].map(w => document.fonts.load(`${w} 64px "${f}"`, 'Ø±A').catch(() => { })))); 
  let img; try { img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H); } catch { return null; }
  const d = img.data; let L = new Uint8ClampedArray(W * H); for (let i = 0; i < L.length; i++) L[i] = (77 * d[4 * i] + 150 * d[4 * i + 1] + 29 * d[4 * i + 2]) >> 8;
  // how grainy: the middle difference between a pixel and its neighbours three pixels away, on the paper
  const hist = new Uint32Array(256); for (let i = 0; i < L.length; i += 5) hist[L[i]]++; let acc = 0, paper = 255; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > L.length / 5 * 0.35) { paper = v; break; } }
  const grainOf = (far) => { const df = new Uint32Array(1024); let nd = 0; for (let y = 3; y < H - 3; y += 5) for (let x = 6; x < W - 6; x += 5) { const i = y * W + x; if (L[i] < paper - 110) continue; df[Math.abs(2 * L[i] - L[i - far] - L[i + far])]++; nd++; } let g = 0, a = 0; for (; g < 1023; g++) { a += df[g]; if (a > nd * 0.5) break; } return g / 1.65; }; // (≈ one standard deviation)
  const grain = grainOf(3); await breath();
  if (grain > 7) for (let t = 0, now = grain; t < 8 && now > 6.5; t++) { // smoothed across 3 × 3 as often as the grain asks for; its contrast is given back below
    const o = new Uint8ClampedArray(W * H); for (let y = 0; y < H; y++) { const a = Math.max(0, y - 1) * W, b = y * W, c = Math.min(H - 1, y + 1) * W; for (let x = 0; x < W; x++) { const l = Math.max(0, x - 1), r = Math.min(W - 1, x + 1); o[b + x] = (L[a + l] + 2 * L[a + x] + L[a + r] + 2 * L[b + l] + 4 * L[b + x] + 2 * L[b + r] + L[c + l] + 2 * L[c + x] + L[c + r] + 8) >> 4; } } L = o; now = grainOf(6);
  }
  if (grain > 7) { hist.fill(0); for (let i = 0; i < L.length; i += 5) hist[L[i]]++; acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > L.length / 5 * 0.35) { paper = v; break; } } }
  // the paper and the ink here; ink spots joined into shapes
  await breath();
  let lo = 0; { const h2 = new Uint32Array(256); for (let i = 0; i < L.length; i += 3) h2[L[i]]++; const at = (q) => { let a = 0, v = 0; for (; v < 255; v++) { a += h2[v]; if (a > L.length / 3 * q) break; } return v; }; lo = at(0.004); const few = at(0.0008); if (paper - lo < 0.6 * (paper - few)) lo = few; } // (a page with a few words only: its ink is a smaller part of it)
  const out = { grain, marks: [], shapes: [], canvas: null, H: 0 }, span = paper - lo;
  if (grain > 7 && span > 25) { const p2 = paper - span * 0.25; for (let i = 0; i < L.length; i++) L[i] = L[i] >= p2 ? 255 : clamp(Math.round((L[i] - lo) / (p2 - lo) * 255), 0, 255); paper = 255; lo = 0; }
  const cut = paper - (paper - lo) * 0.45;
  if (span > 25) {
    const lab = new Int32Array(W * H), par = [0], find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (L[i] >= cut) continue; let m = 0; for (const j of [x ? i - 1 : -1, y ? i - W : -1, x && y ? i - W - 1 : -1, y && x < W - 1 ? i - W + 1 : -1]) { if (j < 0 || !lab[j]) continue; const r = find(lab[j]); if (!m) m = r; else if (r !== m) { if (r < m) { par[m] = r; m = r; } else par[r] = m; } } if (!m) { m = par.length; par.push(m); } lab[i] = m; }
    await breath(); const box = new Map(); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let l = lab[y * W + x]; if (!l) continue; l = find(l); lab[y * W + x] = l; const b = box.get(l); if (!b) box.set(l, { l, x0: x, y0: y, x1: x + 1, y1: y + 1, n: 1 }); else { b.n++; if (x < b.x0) b.x0 = x; if (x + 1 > b.x1) b.x1 = x + 1; b.y1 = y + 1; } }
    out.spots = [...box.values()].filter(b => b.n > 2 && b.x1 - b.x0 < 60 && b.y1 - b.y0 < 60); const all = [...box.values()].filter(b => b.n > 5 && b.x1 - b.x0 < W * 0.3 && b.y1 - b.y0 < H * 0.3), hs = all.map(b => b.y1 - b.y0).filter(h => h >= 8 && h < 150); out.shapes = all; out.H = hs.length ? med(hs) : 0;
    // specks left of the grain: anything far smaller than the letters' strokes, standing alone
    if (grain > 7 && out.H) { const tiny = new Set([...box.values()].filter(b => b.n < out.H * out.H * 0.01).map(b => b.l)); if (tiny.size) for (let i = 0; i < lab.length; i++) if (lab[i] && tiny.has(lab[i])) { L[i] = 255; lab[i] = 0; } }
    if (symbols && out.H && all.length < 8000) {
      const h = (b) => b.y1 - b.y0, w = (b) => b.x1 - b.x0, ink = (bs) => { const s = new Set(bs.map(b => b.l)); return (x, y) => s.has(lab[y * W + x]) ? 1 : 0; };
      const rows = new Map(), RH = Math.max(16, out.H * 2); for (const b of all) for (let r = Math.floor(b.y0 / RH); r <= Math.floor(b.y1 / RH); r++) { if (!rows.has(r)) rows.set(r, []); rows.get(r).push(b); } for (const r of rows.values()) r.sort((a, b) => a.x0 - b.x0);
      const near = (b) => { const s = new Set(); for (let r = Math.floor(b.y0 / RH); r <= Math.floor(b.y1 / RH); r++) for (const q of rows.get(r) || []) if (q !== b && q.x1 > b.x0 - h(b) * 4 - 40 && q.x0 < b.x1 + h(b) * 4 + 40) s.add(q); return [...s]; };
      const used = new Set(), put = (ch, bs) => { out.marks.push({ ch, x0: Math.min(...bs.map(b => b.x0)), y0: Math.min(...bs.map(b => b.y0)), x1: Math.max(...bs.map(b => b.x1)), y1: Math.max(...bs.map(b => b.y1)), bs }); bs.forEach(b => used.add(b)); };
      const test = (bs) => { const x0 = Math.min(...bs.map(b => b.x0)), y0 = Math.min(...bs.map(b => b.y0)), x1 = Math.max(...bs.map(b => b.x1)), y1 = Math.max(...bs.map(b => b.y1)); return classify(grid(ink(bs), x0, y0, x1, y1), (x1 - x0) / (y1 - y0)); };
      await breath(); let t0 = performance.now();
      for (const b of all) {
        if (performance.now() - t0 > 24) { await breath(); t0 = performance.now(); }
        if (used.has(b) || w(b) < 5 || h(b) < 5 || h(b) > out.H * 4) continue;
        const asp = w(b) / h(b); if (asp < 0.6 || asp > 1.45) continue; const nb = near(b);
        // ±: a plus with a bar under it (one shape, or two)
        if (asp > 0.6 && asp < 1.45) {
          const bar = nb.find(q => w(q) > 2.2 * h(q) && Math.abs(q.x0 - b.x0) < w(b) * 0.25 && Math.abs(q.x1 - b.x1) < w(b) * 0.25 && q.y0 >= b.y1 - 1 && q.y0 - b.y1 < h(b) * 0.5), bs = bar ? [b, bar] : [b], digit = nb.some(q => q !== bar && h(q) > h(b) * 0.8 && h(q) < h(b) * 2 && q.x0 >= b.x1 - 1 && q.x0 - b.x1 < h(b) * 1.6 && Math.min(q.y1, b.y1) > Math.max(q.y0, b.y0)) || nb.some(q => q !== bar && w(q) < h(b) * 0.4 && h(q) < h(b) * 0.4 && q.x0 >= b.x1 - 1 && q.x0 - b.x1 < h(b)); // (a number, or its point, follows)
          if (digit) { const [ch, s, o] = test(bs); if (ch === '±' && s > 0.6 && s > o + (bar ? 0.02 : 0.08)) { put('±', bs); continue; } }
        }
        // °: a small ring up beside a number
        if (asp > 0.7 && asp < 1.4) {
          const left = nb.filter(q => h(q) > h(b) * 1.7 && h(q) < h(b) * 4.2 && q.x1 <= b.x0 + 2 && b.x0 - q.x1 < h(b) * 1.1 && Math.abs(q.y0 - b.y0) < h(b) * 0.6).sort((p, q) => q.x1 - p.x1)[0];
          const pct = nb.some(q => h(q) > h(b) * 0.6 && h(q) < h(b) * 1.5 && w(q) < w(b) * 1.6 && q.y0 > b.y0 + h(b) * 0.7 && q.x0 > b.x0 + w(b) * 0.8 && q.x0 - b.x1 < w(b) * 2.6 && q.y1 < b.y0 + h(b) * 3.4) || nb.some(q => h(q) > h(b) * 1.7 && w(q) > w(b) * 1.5 && q.x0 < b.x1 + 1 && q.x1 > b.x1 && q.y0 < b.y1 && q.y1 > b.y1); // (the first ring of a %)
          if (!pct && left && b.y1 < left.y0 + h(left) * 0.62) { const [ch, s] = test([b]), at = ink([b]), cx = (b.x0 + b.x1) >> 1, cy = (b.y0 + b.y1) >> 1, hole = !at(cx, cy), ring = [[b.x0, cy], [b.x1 - 1, cy], [cx, b.y0], [cx, b.y1 - 1]].every(([x, y]) => { for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) if (at(clamp(x + a, b.x0, b.x1 - 1), clamp(y + c, b.y0, b.y1 - 1))) return true; return false; }); if (ring && ch === '°' && s > 0.6 && hole) { put('°', [b]); continue; } }
        }
        // Ø: a ring with a stroke through it that starts a number
        if (asp > 0.62 && asp < 1.4 && h(b) > out.H * 0.7) {
          const right = nb.filter(q => q.x0 >= b.x1 - 2 && q.x0 - b.x1 < h(b) * 0.6 && q.y1 > b.y0 + h(b) * 0.6 && q.y1 < b.y1 + h(b) * 0.3).sort((p, q) => p.x0 - q.x0)[0], before = nb.some(q => q.x1 <= b.x0 + 2 && b.x0 - q.x1 < h(b) * 0.22 && h(q) > h(b) * 0.5 && Math.min(q.y1, b.y1) - Math.max(q.y0, b.y0) > h(b) * 0.4);
          if (right && !before) { const [ch, s, o, z] = test([b]); if ((ch === 'Ø' || ch === '⌀') && s > 0.47 && s > o + 0.06 && s > z + 0.08) { put('Ø', [b]); continue; } }
        }
      }
    }
    // the marks taken out of the copy the engine reads
    for (const m of out.marks) { const s = new Set(m.bs.map(b => b.l)); for (let y = Math.max(0, m.y0 - 4); y < Math.min(H, m.y1 + 4); y++) for (let x = Math.max(0, m.x0 - 4); x < Math.min(W, m.x1 + 4); x++) { const i = y * W + x; if (lab[i] && !s.has(lab[i])) continue; let other = false; if (!lab[i]) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < lab.length && lab[j] && !s.has(lab[j])) other = true; if (!other) L[i] = paper; } } // (its soft edge too; a letter beside it keeps its own)
    out.lab = lab; out.paper = paper;
  }
  if (grain > 7 || out.marks.length) out.canvas = toCanvas(L, W, H);
  out.L = L; out.W = W; out.Hh = H; return out;
}
function toCanvas(L, W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H); for (let i = 0; i < L.length; i++) { im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = L[i]; im.data[4 * i + 3] = 255; } g.putImageData(im, 0, 0); return c; }

// the ink no word covers (or only an unsure one): a picture of it alone, read again; null when there is nothing worth it
export function leftover(p, words) {
  if (!p?.lab || !p.H) return null;
  const good = words.filter(w => w.confidence >= 62).map(w => w.bbox), marked = new Set(p.marks.flatMap(m => m.bs));
  const left = p.shapes.filter(b => { const h = b.y1 - b.y0, w = b.x1 - b.x0; if (marked.has(b) || h > p.H * 3 || w > p.H * 8) return false; const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return !good.some(q => cx > q.x0 - 1 && cx < q.x1 + 1 && cy > q.y0 - h * 0.3 && cy < q.y1 + h * 0.3); });
  const big = left.filter(b => b.y1 - b.y0 > p.H * 0.6 && b.y1 - b.y0 >= 8 && b.n > (b.y1 - b.y0) * 1.2); if (!big.length || big.length > 1500) return null;
  const { W, Hh: H, L, lab, paper } = p, O = new Uint8ClampedArray(W * H).fill(paper);
  for (const b of left) for (let y = Math.max(0, b.y0 - 2); y < Math.min(H, b.y1 + 2); y++) for (let x = Math.max(0, b.x0 - 2); x < Math.min(W, b.x1 + 2); x++) { const i = y * W + x; if (!lab[i] || lab[i] === b.l) O[i] = Math.min(O[i], L[i]); }
  return toCanvas(O, W, H);
}
// a decimal point the engine passed over (3.4.1: 25.4 on a scanned drawing was read as 254 – worse than nothing read). The
// points are there as ink: a small solid spot on the line between two digits that stand apart for it. → the words, with it
export function points(words, p) {
  if (!p?.shapes?.length) return words;
  return words.map(w => {
    const tx = w.text, { x0, y0, x1, y1 } = w.bbox, hw = y1 - y0; if (!/\d/.test(tx) || hw < 8) return w;
    const on = (b) => Math.min(b.y1, y1 + 2) - Math.max(b.y0, y0 - 2) > (b.y1 - b.y0) * 0.6;
    const big = p.shapes.filter(b => b.y1 - b.y0 > hw * 0.6 && b.y1 - b.y0 < hw * 1.4 && b.x0 > x0 - 3 && b.x1 < x1 + 3 && on(b)).sort((a, b) => a.x0 - b.x0); if (!big.length) return w;
    const hd = med(big.map(b => b.y1 - b.y0)), base = med(big.map(b => b.y1)), chars = [...tx], solid = chars.filter(c => !/[.,'’:;]/.test(c)).length; let out = null;
    const syms = w.symbols || [], mid = (s) => (s.bbox.x0 + s.bbox.x1) / 2;
    for (const s of p.spots || []) {
      const sw = s.x1 - s.x0, sh = s.y1 - s.y0; if (s.x1 < x0 - hd * 0.5 || s.x0 > x1 || sw < hd * 0.06 || sw > hd * 0.26 || sh < hd * 0.06 || sh > hd * 0.42 || s.n < sw * sh * 0.5 || s.y0 < base - hd * 0.3 || s.y1 < base - hd * 0.12 || s.y1 > base + hd * 0.3) continue;
      const l = big.filter(b => (b.x0 + b.x1) / 2 < s.x0).pop(), r = big.find(b => (b.x0 + b.x1) / 2 > s.x1); if (!r || s.x1 > r.x0 + 1 || (l && s.x0 < l.x1 - 1)) continue;
      const mark = sh > sw * 1.45 && s.y1 > base + hd * 0.08 ? ',' : '.'; let k = -1;
      if (!l) { // .250 – a number that starts with its point
        if (!/^\d/.test(tx) || r.x0 - s.x1 > hd * 0.22 || p.shapes.some(b => b !== s && b.x1 <= s.x0 && s.x0 - b.x1 < hd * 0.35 && on(b) && b.y1 - b.y0 > hd * 0.5) || mark === ',') continue; k = 0;
      } else {
        if (r.x0 - l.x1 < sw + hd * 0.05) continue; // (no room was left for it: a speck)
        if (big.length === solid) { let n = big.indexOf(r); k = chars.findIndex(c => !/[.,'’:;]/.test(c) && n-- === 0); }
        else if (syms.length === chars.length) k = syms.findIndex((q, i) => i && mid(q) > s.x1 && mid(syms[i - 1]) < s.x0);
        if (k < 1 || !/\d/.test(chars[k]) || !/\d/.test(chars[k - 1])) continue; // (already there, or not inside a number)
      }
      (out ??= []).push({ k, mark, s });
    }
    if (!out || out.length > 2) return w;
    const t2 = [...chars], s2 = syms.length === chars.length ? [...syms] : null; for (const o of out.sort((a, b) => b.k - a.k)) { t2.splice(o.k, 0, o.mark); s2?.splice(o.k, 0, { text: o.mark, confidence: 80, bbox: { x0: o.s.x0, y0: o.s.y0, x1: o.s.x1, y1: o.s.y1 } }); }
    return { ...w, text: t2.join(''), symbols: s2 || w.symbols, bbox: { ...w.bbox, x0: Math.min(x0, ...out.map(o => o.s.x0)) } };
  });
}
// the marks put back: Ø and ± before the number on their right, ° after the one on their left; a word read across one is
// parted there. words: the engine's { text, confidence, bbox, symbols, li } – a new list comes back
export function putBack(words, marks) {
  let W = [...words];
  for (const m of [...marks].sort((a, b) => a.x0 - b.x0)) {
    const h = m.y1 - m.y0, cy = (m.y0 + m.y1) / 2, cx = (m.x0 + m.x1) / 2, row = (w) => m.ch === '°' ? cy > w.bbox.y0 - h && cy < w.bbox.y1 : Math.min(w.bbox.y1, m.y1) - Math.max(w.bbox.y0, m.y0) > h * 0.25;
    const over = W.find(w => row(w) && w.bbox.x0 < cx - 1 && w.bbox.x1 > cx + 1 && w.symbols?.length);
    if (over) {
      const a = over.symbols.filter(s => (s.bbox.x0 + s.bbox.x1) / 2 < cx), b = over.symbols.filter(s => (s.bbox.x0 + s.bbox.x1) / 2 >= cx);
      if (a.length && b.length) { const part = (s) => ({ ...over, text: s.map(x => x.text).join(''), symbols: s, bbox: { x0: s[0].bbox.x0, x1: s[s.length - 1].bbox.x1, y0: over.bbox.y0, y1: over.bbox.y1 } }); W.splice(W.indexOf(over), 1, part(a), part(b)); }
    }
    const H = m.ch === '°' ? h * 2.6 : h;
    const to = m.ch === '°' ? W.filter(w => row(w) && w.bbox.x1 <= cx + 2 && m.x0 - w.bbox.x1 < H * 0.6).sort((a, b) => b.bbox.x1 - a.bbox.x1)[0] : W.filter(w => row(w) && w.bbox.x0 >= cx - 2 && w.bbox.x0 - m.x1 < H * 1.3).sort((a, b) => a.bbox.x0 - b.bbox.x0)[0];
    const sym = { text: m.ch, bbox: { x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 }, confidence: 90 };
    if (to) { const n = { ...to, text: m.ch === '°' ? to.text.replace(/(\d)[.,'’]+$/, '$1') + '°' : m.ch + to.text, symbols: m.ch === '°' ? [...(to.symbols || []), sym] : [sym, ...(to.symbols || [])], bbox: { x0: Math.min(to.bbox.x0, m.x0), x1: Math.max(to.bbox.x1, m.x1), y0: to.bbox.y0, y1: to.bbox.y1 } }; W[W.indexOf(to)] = n; }
    else W.push({ text: m.ch, confidence: 80, bbox: sym.bbox, symbols: [sym], li: W.find(row)?.li ?? null });
  }
  return W;
}

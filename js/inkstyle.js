// Signature ink: its colour and stroke weight (2.46.6). The ink as drawn (or photographed) stays as it was; a restyled
// copy is made from it each time – recoloured, and its strokes grown (bolder) or shrunk (thinner) by whole pixels.
// The ink is read by darkness as well as by transparency, so a signature photographed on white paper comes out as ink
// on nothing, not a coloured block.
import { S } from './state.js?v=3.11.0';
import { loadImage, uid } from './lib.js?v=3.11.0';

const base = new Map(); // asset id → { w, h, ink: Uint8ClampedArray (0–255 per pixel) }
async function inkOf(id) {
  if (base.has(id)) return base.get(id);
  const a = S.assets.get(id); if (!a) throw new Error('the signature picture is missing');
  const img = await loadImage(a.url), w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, w, h).data; c.width = c.height = 0;
  let opaque = 0; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 250) opaque++;
  const solid = opaque > (d.length / 28) * 0.9; // (a photo of a signature: no transparency – the ink is the dark)
  const ink = new Uint8ClampedArray(w * h); let sr = 0, sg = 0, sb = 0, sw = 0;
  for (let p = 0, i = 0; p < ink.length; p++, i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    ink[p] = solid ? Math.max(0, Math.min(255, (225 - lum) * 255 / 170)) * d[i + 3] / 255 : d[i + 3] * Math.max(0.35, Math.min(1, (255 - lum) / 120));
    if (ink[p] > 128) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; sw++; } // (the colour it was drawn in: the ink's own)
  }
  const drawn = sw ? '#' + [sr, sg, sb].map(v => Math.round(v / sw).toString(16).padStart(2, '0')).join('') : '#111111';
  const r = { w, h, ink, drawn }; base.set(id, r); if (base.size > 12) base.delete(base.keys().next().value); return r;
}
// grow (r > 0) or shrink (r < 0) the ink by r pixels: a max / min over a round neighbourhood, row then column passes
function weigh(ink, w, h, r) {
  if (!r) return ink;
  const pick = r > 0 ? Math.max : Math.min, n = Math.abs(r);
  let cur = ink;
  for (let step = 0; step < n; step++) { // one pixel at a time (a plus-shaped step, alternating with a square one: roughly round)
    const out = new Uint8ClampedArray(cur.length), sq = step % 2 === 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x; let v = cur[p];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!i && !j) continue; if (!sq && i && j) continue;
        const xx = x + i, yy = y + j; v = xx < 0 || yy < 0 || xx >= w || yy >= h ? (r > 0 ? v : 0) : pick(v, cur[yy * w + xx]);
      }
      out[p] = v;
    }
    cur = out;
  }
  return cur;
}
// a restyled copy of the signature's original ink → its new asset id
export async function restyle(o, { color, weight }) {
  const src = o.inkBase || o.asset;
  const { w, h, ink, drawn } = await inkOf(src);
  // (no colour chosen: the colour it was drawn in – a blue signature made bolder stays blue, 2.48.0)
  if (!color) color = drawn;
  const k = Math.max(1, Math.round(Math.max(w, h) / 700)); // (one step ≈ one pixel of a phone-sized signature)
  const wt = weigh(ink, w, h, Math.round((weight || 0) * k));
  const hex = (color || '#111111').replace('#', ''), R = parseInt(hex.slice(0, 2), 16), G = parseInt(hex.slice(2, 4), 16), B = parseInt(hex.slice(4, 6), 16);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), out = g.createImageData(w, h);
  for (let p = 0, i = 0; p < wt.length; p++, i += 4) { out.data[i] = R; out.data[i + 1] = G; out.data[i + 2] = B; out.data[i + 3] = wt[p]; }
  g.putImageData(out, 0, 0);
  const blob = await new Promise(r => c.toBlob(r, 'image/png')); c.width = c.height = 0;
  if (!blob) throw new Error('the signature could not be redrawn on this device');
  const bytes = new Uint8Array(await blob.arrayBuffer()), id = uid('a');
  S.assets.set(id, { id, bytes, mime: 'image/png', w, h, url: URL.createObjectURL(new Blob([bytes], { type: 'image/png' })) });
  return { id, base: src, drawn };
}
export async function drawnColor(o) {
  return (await inkOf(o.inkBase || o.asset)).drawn;
}

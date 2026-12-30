// Photo Measure (2.37): set a photo's scale from something of known size in it (a ruler edge, a known bore, a coin),
// then every line drawn with the Measure tool shows its real length, on the photo and in the PDF. A measure is a
// line object (move it, drag its ends, delete it, undo); its value is worked out from the photo's reference line
// each time it is drawn, so moving the reference ends or changing its length updates every measure on that photo.
// The scale is kept per photo (per page for a PDF page). Values are only as good as the reference, and only true for
// features in the same plane as it – the app says so where the scale is set.
import { el, svgEl } from './lib.js?v=3.13.1';
import { S, checkpoint, emit } from './state.js?v=3.13.1';
import { openSheet, closeSheet, toast, seg } from './ui.js?v=3.13.1';

export const HONEST = 'Only as accurate as the reference, and only true for features in the same plane as it.';
export const isMeasure = (o) => o?.type === 'line' && !!o.measure;
const dist = (p) => Math.hypot(p[2] - p[0], p[3] - p[1]);
// the photo under a point of a page (its base image), or null (a PDF page: the page itself)
export function photoAt(entry, x, y) {
  const img = entry.objs.find(o => o.type === 'image' && o.base && x >= o.rect[0] && x <= o.rect[2] && y >= o.rect[1] && y <= o.rect[3]);
  return img?.id || null;
}
export const refOf = (entry, img) => entry?.objs.find(o => isMeasure(o) && o.measure.ref && (o.measure.img || null) === (img || null)) || null;
// units per page point for a photo, from its reference line
export function scaleOf(entry, img) {
  const r = refOf(entry, img); if (!r) return null;
  const d = dist(r.pts); if (!(d > 0) || !(r.measure.len > 0)) return null;
  return { k: r.measure.len / d, unit: r.measure.unit || 'mm', ref: r };
}
export function fmt(v, unit) {
  if (!isFinite(v)) return '–';
  return unit === 'in' ? v.toFixed(v < 0.9995 ? 3 : 2) : v.toFixed(v < 9.995 ? 2 : 1);
}
// the text a measure line carries
export function labelOf(entry, o) {
  const m = o.measure;
  if (m.ref) return `REF ${fmt(m.len, m.unit)} ${m.unit}`;
  const sc = scaleOf(entry, m.img || null);
  if (!sc) return 'no scale set';
  return `≈ ${fmt(dist(o.pts) * sc.k, sc.unit)} ${sc.unit}`;
}
// where the label sits (page space): a pill centred beside the middle of the line, upright as the page was shown (o.rot, 3.13.0), on its upper side
// (c, s: the way its words run)
export function labelGeom(entry, o, widthOf) {
  const text = labelOf(entry, o), fs = Math.max(7, Math.min(12, (o.width || 2) * 4));
  const w = widthOf(text, fs) + fs * 0.9, h = fs * 1.45;
  const [x1, y1, x2, y2] = o.pts, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, L = Math.hypot(x2 - x1, y2 - y1) || 1;
  const a = (o.rot || 0) * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  let nx = -(y2 - y1) / L, ny = (x2 - x1) / L, up = ny * c - nx * s, on = nx * c + ny * s; if (up < 0 || (up === 0 && on < 0)) { nx = -nx; ny = -ny; }
  // far enough out that the pill clears the line whatever its angle
  const off = Math.abs(on) * w / 2 + Math.abs(up) * h / 2 + (o.width || 2) + 2;
  return { text, fs, w, h, c, s, cx: mx + nx * off, cy: my + ny * off };
}
// end ticks (across the line at each end) and the reference's dash pattern
export function ticks(o) {
  const [x1, y1, x2, y2] = o.pts, L = Math.hypot(x2 - x1, y2 - y1) || 1, t = Math.max(4, (o.width || 2) * 2.5);
  const nx = -(y2 - y1) / L * t, ny = (x2 - x1) / L * t;
  return [[x1 - nx, y1 - ny, x1 + nx, y1 + ny], [x2 - nx, y2 - ny, x2 + nx, y2 + ny]];
}
export const dashOf = (o) => o.measure?.ref ? [(o.width || 2) * 3, (o.width || 2) * 2] : null;
export const inkOn = (hex) => { const n = parseInt(String(hex || '#000').slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l > 0.55 ? '#111111' : '#ffffff'; };

// ---------- on screen ----------
export function drawSvg(o, root, entry, widthOf) {
  const [x1, y1, x2, y2] = o.pts, w = o.width || 2, dash = dashOf(o);
  const edge = o.edge || '#1a1a1a', lineD = `M${x1} ${y1}L${x2} ${y2}`, tk = ticks(o).map(t => `M${t[0]} ${t[1]}L${t[2]} ${t[3]}`).join('');
  svgEl('path', { d: lineD + tk, stroke: edge, 'stroke-width': w + 2, fill: 'none', 'stroke-linecap': 'round' }, root);
  svgEl('path', { d: lineD + tk, stroke: o.color, 'stroke-width': w, fill: 'none', 'stroke-linecap': 'round', ...(dash ? { 'stroke-dasharray': dash.join(' ') } : {}) }, root);
  if (!entry) return;
  const g = labelGeom(entry, o, widthOf);
  const pill = svgEl('g', { class: 'msr-label', 'data-measure': g.text, transform: `matrix(${g.c} ${g.s} ${-g.s} ${g.c} ${g.cx} ${g.cy})` }, root);
  svgEl('rect', { x: -g.w / 2, y: -g.h / 2, width: g.w, height: g.h, rx: g.h * 0.3, fill: o.color, stroke: edge, 'stroke-width': 0.8 }, pill);
  const tg = svgEl('g', { transform: 'matrix(1 0 0 -1 0 0)' }, pill);
  const t = svgEl('text', { x: 0, y: g.fs * 0.36, 'font-size': g.fs, 'font-weight': 700, 'text-anchor': 'middle', fill: inkOn(o.color), 'font-family': '"Arimo"' }, tg);
  t.textContent = g.text;
}

// ---------- the reference sheet: how long is that line in reality ----------
export function openReference(o, entry, { fresh = false } = {}) {
  let unit = o.measure.unit || localStorage.getItem('pdfstudio.measureUnit') || 'mm', done = false;
  openSheet(fresh ? 'Set the scale' : 'Reference length', (b) => {
    b.append(el('p', { class: 'hint', text: 'The line you drew is the reference: type its real length.' }));
    const inp = el('input', { class: 'field big-in', inputmode: 'decimal', 'aria-label': 'Real length', 'data-measure': 'len', placeholder: unit === 'in' ? 'e.g. 1.000' : 'e.g. 25.0', autocomplete: 'off' });
    if (o.measure.len) inp.value = String(o.measure.len);
    const units = seg([['mm', 'mm'], ['in', 'inches']], unit, (v) => { unit = v; inp.placeholder = v === 'in' ? 'e.g. 1.000' : 'e.g. 25.0'; });
    units.dataset.measure = 'unit';
    b.append(el('div', { class: 'row' }, inp, units));
    b.append(el('p', { class: 'note info', 'data-measure': 'honest', text: HONEST }));
    const err = el('p', { class: 'hint warn', hidden: true });
    const ok = () => {
      const v = +String(inp.value).replace(',', '.').trim();
      if (!(v > 0) || !isFinite(v)) { err.textContent = 'Type the real length, a number above 0.'; err.hidden = false; inp.focus(); return; }
      if (!fresh) checkpoint();
      o.measure.len = v; o.measure.unit = unit; try { localStorage.setItem('pdfstudio.measureUnit', unit); } catch { }
      done = true; S.dirty = true; emit('objs', entry.key); closeSheet();
      toast(`Scale set: this line is ${fmt(v, unit)} ${unit}. Now drag (or tap two points) to measure.`);
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    b.append(err, el('div', { class: 'row save-actions' },
      el('button', { type: 'button', class: 'btn primary', 'data-act': 'measure-set', text: 'Set scale', onclick: ok }),
      el('button', { type: 'button', class: 'btn', 'data-act': 'measure-cancel', text: 'Cancel', onclick: () => closeSheet() })));
    setTimeout(() => inp.focus({ preventScroll: true }), 0);
  }, {
    compact: true, kind: 'measure-ref', onClose: () => {
      // a new reference with no length typed is not kept (nothing would be measured from it)
      if (fresh && !done) { const i = entry.objs.indexOf(o); if (i >= 0) { entry.objs.splice(i, 1); emit('objs', entry.key); } toast('No scale set. Drag along something of known size to set it.'); }
    },
  });
}

// ---------- drawing a measure: drag from end to end, or tap one end then the other ----------
import { addObj, P } from './tools.js?v=3.13.1';
import { V, redraw } from './viewer.js?v=3.13.1';
import { frame } from './lib.js?v=3.13.1';
let pend = null;
export const pending = () => pend;
export function finish(pv, entry, d, big) {
  let pts;
  if (big) { pts = [d.x0, d.y0, d.x1, d.y1]; pend = null; }
  else if (pend && pend.key === pv.key) {
    pts = [pend.x, pend.y, d.x0, d.y0]; pend = null;
    if (Math.hypot(pts[2] - pts[0], pts[3] - pts[1]) * V.zoom < 6) { toast('Tap the second point a little further away.'); return; }
  } else {
    pend = { key: pv.key, x: d.x0, y: d.y0 };
    V.preview = { key: pv.key, draw: (g) => { const r = 6 / V.zoom; svgEl('circle', { cx: d.x0, cy: d.y0, r, fill: 'none', stroke: '#ffd400', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', class: 'msr-pend' }, g); svgEl('path', { d: `M${d.x0 - r * 2} ${d.y0}h${r * 4}M${d.x0} ${d.y0 - r * 2}v${r * 4}`, stroke: '#1a1a1a', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }, g); } };
    toast('First point set – now tap the second point.');
    return;
  }
  const img = photoAt(entry, (pts[0] + pts[2]) / 2, (pts[1] + pts[3]) / 2);
  const look = { color: P.line.color, edge: '#1a1a1a', width: 2, opacity: 1, arrow: false, ...(d.rot ? { rot: d.rot } : {}) };
  if (!scaleOf(entry, img)) {
    const old = refOf(entry, img); if (old) entry.objs.splice(entry.objs.indexOf(old), 1); // (one with no length yet)
    const o = addObj(entry, { type: 'line', pts, ...look, measure: { ref: true, img, len: 0, unit: localStorage.getItem('pdfstudio.measureUnit') || 'mm' } }, true);
    openReference(o, entry, { fresh: true });
  } else addObj(entry, { type: 'line', pts, ...look, measure: { img } }, true);
}
export function clearPending() { pend = null; }

// ---------- the loupe: what is under the finger, magnified, with a cross-hair ----------
let lp = null; const imgCache = new Map();
const imageOf = (a) => { if (!imgCache.has(a.id)) { const im = new Image(); im.src = a.url; imgCache.set(a.id, im); } return imgCache.get(a.id); };
export function loupe(pv, x, y) {
  if (!pv) { if (lp) lp.hidden = true; return; }
  if (!lp) { lp = el('canvas', { class: 'loupe', width: 264, height: 264, 'aria-hidden': 'true' }); document.body.append(lp); }
  const r = pv.el.getBoundingClientRect(), [vx, vy] = pv.vp.convertToViewportPoint(x, y);
  const cx = r.left + vx * r.width / pv.vp.width, cy = r.top + vy * r.height / pv.vp.height;
  const ppu = (r.width / pv.vp.width) * pv.vp.scale, hs = 22 / ppu; // 132 css px show 44 px of the screen: 3×
  const g = lp.getContext('2d'), W = lp.width, s = (W / 2) / hs;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, W, W);
  const base = pv.entry.objs.find(o => o.type === 'image' && o.base), a = base && S.assets.get(base.asset);
  if (a) {
    const im = imageOf(a), f = frame(base.rect, base.rot || 0);
    if (im.complete && im.naturalWidth) { g.setTransform(s, 0, 0, -s, W / 2 - s * x, W / 2 + s * y); g.transform(...f.m); g.drawImage(im, 0, 0, f.W, f.H); }
  } else if (pv.canvas?.width) {
    const k = pv.canvas.width / pv.vp.width, h2 = hs * pv.vp.scale * k;
    g.drawImage(pv.canvas, vx * k - h2, vy * k - h2, 2 * h2, 2 * h2, 0, 0, W, W);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2 - 26, W / 2); g.lineTo(W / 2 + 26, W / 2); g.moveTo(W / 2, W / 2 - 26); g.lineTo(W / 2, W / 2 + 26); g.stroke();
  g.strokeStyle = '#ffd400'; g.lineWidth = 1.2; g.stroke();
  const top = cy - 132 - 54 < 8 ? cy + 54 : cy - 132 - 54;
  Object.assign(lp.style, { left: Math.max(4, Math.min(innerWidth - 136, cx - 66)) + 'px', top: top + 'px' });
  lp.hidden = false;
  void redraw;
}

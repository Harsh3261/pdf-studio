// Object types, geometry ops and the SVG renderer for the page overlay.
import { tiltFrame, svgEl, frame, rectFromAnchor, bboxOfPoints, normRect, padRect, accentColor } from './lib.js?v=3.13.1';
import { ASC, LINE, lineH, lineDrops, isInert, textBoxSize, S, cssFont, layoutLines, layoutRich, segFace, measure, scriptShift } from './state.js?v=3.13.1';
import * as ScanInk from './scanink.js?v=3.13.1';
import * as SH from './shapes.js?v=3.13.1';
import * as Measure from './measure.js?v=3.13.1';

export const TYPE_LABEL = {
  markup: 'Text markup', ink: 'Drawing', shape: 'Shape', line: 'Line', note: 'Sticky note', stamp: 'Stamp', text: 'Text',
  textedit: 'Edited text', image: 'Image', mark: 'Mark', whiteout: 'Whiteout', link: 'Link', redact: 'Redaction mark', field: 'New form field',
  marker: 'Number marker', panel: 'Caption band',
};
export const COMMENT_TYPES = new Set(['markup', 'ink', 'shape', 'line', 'note', 'stamp']);
export const RESIZABLE = new Set(['shape', 'stamp', 'text', 'image', 'mark', 'whiteout', 'link', 'redact', 'field', 'textedit', 'marker']);

export function objBBox(o) {
  switch (o.type) {
    case 'markup': return bboxOfPoints(o.quads.flat());
    case 'ink': return padRect(bboxOfPoints(o.paths.flat()), o.width / 2);
    case 'line': return padRect(bboxOfPoints(o.pts), Math.max(o.width * 3, o.measure ? 8 : 4));
    case 'textedit': return [Math.min(o.rect[0], o.cover[0]), Math.min(o.rect[1], o.cover[1]), Math.max(o.rect[2], o.cover[2]), Math.max(o.rect[3], o.cover[3])];
    default: return o.rect.slice();
  }
}
export function translateObj(o, dx, dy) {
  const mv = (a) => a.map((v, i) => v + (i % 2 ? dy : dx));
  if (o.rect) o.rect = mv(o.rect);
  // an edited line's cover stays on the old line wherever the new text is moved (else the old words show beside it)
  if (o.cover && o.type !== 'textedit') o.cover = mv(o.cover);
  if (o.type === 'textedit') o.place = null; // placed by hand now
  if (o.quads) o.quads = o.quads.map(mv);
  if (o.paths) o.paths = o.paths.map(mv);
  if (o.pts) o.pts = mv(o.pts);
}
// scale by s and move by (tx, ty) – used when a page changes size (sizes, line widths and text sizes scale too)
export function transformObj(o, s, tx, ty) {
  const mv = (a) => a.map((v, i) => v * s + (i % 2 ? ty : tx));
  if (o.rect) o.rect = mv(o.rect);
  if (o.cover) o.cover = mv(o.cover);
  if (o.quads) o.quads = o.quads.map(mv);
  if (o.paths) o.paths = o.paths.map(mv);
  if (o.pts) o.pts = mv(o.pts);
  for (const k of ['width', 'size', 'wrapW']) if (typeof o[k] === 'number') o[k] *= s;
}
// the words read on a scanned page go with it (3.14.0: after a new page size they lay beside the picture)
export function transformWords(e, s, tx, ty) { if (e.ocr?.words) e.ocr = { ...e.ocr, words: e.ocr.words.map(w => ({ ...w, a: [w.a[0] * s + tx, w.a[1] * s + ty], b: [w.b[0] * s + tx, w.b[1] * s + ty], h: w.h * s })) }; }
// A longer text on a scan (3.4.0): the scan's boxes and lines stay, so it is set a little narrower to stay in its place – one line up to the
// next thing beside it, a paragraph in as many lines as it had. (o.q: how narrow; its picture is drawn so, scanink.js)
const NARROW = 0.72;
function fitOnScan(o) {
  if (!o.onScan) return; const was = o.q; delete o.q; const on = ScanInk.active(o) && !(o.rot || 0);
  if (o.para && o.wrapW) {
    if (o.wrap0 == null || was === undefined || Math.abs(o.wrapW - o.wrap0 / was) > 0.6) o.wrap0 = o.wrapW; // (made wider or narrower by hand)
    o.wrapW = o.wrap0; if (!on || o.text === o.orig) return; const n = o.para.n, sx = o.scan.sx || 1;
    for (let q = 1; q >= NARROW && layoutLines(o).length > n; q -= 0.02) { const z = Math.max(NARROW, q - 0.02); o.wrapW = +(o.wrap0 / z).toFixed(2); o.q = +z.toFixed(3); if (z === NARROW) break; }
    return;
  }
  if (!o.wrapW && on && o.room && o.line && o.text !== o.orig) {
    const sx = o.scan.sx || 1, w = Math.max(...String(o.text).split('\n').map(t => measure(t, o))) * sx, [l, r] = o.room, [x0, x1] = o.line, have = o.place === 'end' ? x1 - l : o.place === 'center' ? Math.min(x1 - l, r - x0, (r - l)) : r - x0;
    if (w > have && have > 10) o.q = +Math.max(NARROW, have / w).toFixed(3);
  }
}
export function fitText(o) { // keep top-left anchor, recompute box from content
  if (o.comb) return; // (letters in boxes: its place is the boxes)
  const f = frame(o.rect, o.rot || 0);
  fitOnScan(o);
  let { W, H } = textBoxSize(o); if (o.onScan && o.q) W = (W - 1) * o.q + 1;
  let ax = f.ax;
  // an edited line lined up on the old one: its start (as typed), its centre (a centred title) or its end
  if (o.type === 'textedit' && o.line && !(o.rot || 0) && (o.place === 'center' || o.place === 'end' || o.place === 'start')) {
    const [x0, x1] = o.line, w = W - 1;
    ax = (o.place === 'center' ? (x0 + x1) / 2 - w / 2 : o.place === 'end' ? x1 - w : x0) + (o.flowDx || 0); // (a widened column moved it right)
  }
  o.rect = rectFromAnchor(ax, f.ay, W, H, o.rot || 0);
}
export function resizeObj(o, r) {
  r = normRect(r);
  if (r[2] - r[0] < 2 || r[3] - r[1] < 2) return;
  if (o.type === 'text' && o.wrapW) { const f1 = frame(r, o.rot || 0); o.wrapW = Math.max(40, f1.W - 1); o.rect = r; fitText(o); return; }
  if (o.type === 'text' || o.type === 'textedit') {
    const f0 = frame(o.rect, o.rot || 0), f1 = frame(r, o.rot || 0);
    o.size = Math.max(3, Math.min(400, o.size * f1.H / f0.H));
    o.rect = r; fitText(o);
    return;
  }
  o.rect = r;
}

// Invisible grab area around placed items, in page units (the viewer sets it from zoom + touch/mouse).
let HP = 4;
export const setHitPad = (v) => { HP = v; };
// the page's own box: an edit's white cover never shows past the page's edge (2.43.4: text set right at the page's
// side had its cover's padding poke out as a white tab beside the page)
let PAGE = null; export const setPageBox = (v) => { PAGE = v || null; };
let SEL = null; export const setSelectedId = (id) => { SEL = id || null; };
const inPage = (r) => PAGE ? [Math.max(r[0], PAGE[0]), Math.max(r[1], PAGE[1]), Math.min(r[2], PAGE[2]), Math.min(r[3], PAGE[3])] : r;
// (2.46.5: a cover built from the picture under it is shown as that picture, while it is still in its own place)
export const patchOf = (o) => o.coverImg && o.cover && o.coverImg.r.every((v, i) => Math.abs(v - o.cover[i]) < 0.05) ? o.coverImg : null;
// (3.10.4 / 1.17.4: where a font's data do not say how far letters reach down, the cover ended on the last dots of a p, and they showed on a sharp screen: drawn a little lower under plain text)
const coverRect = (o, attrs, g) => { const low = o.rot || o.onScan || o.hadUnderline || patchOf(o) ? 0 : Math.max(0.6, (o.size || 10) * 0.055), r = inPage([o.cover[0], o.cover[1] - low, o.cover[2], o.cover[3]]); if (r[2] <= r[0] || r[3] <= r[1]) return null; const pt = patchOf(o); if (pt) { const im = svgEl('image', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], preserveAspectRatio: 'none', transform: `translate(0 ${r[1] + r[3]}) scale(1 -1)`, ...attrs }, g); /* (the page's y runs up: the picture turned back upright) */ im.setAttribute('href', pt.url); return im; } return svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: o.coverColor, ...attrs }, g); };
// Two-level grab areas: the item's own box (exact) is drawn with the item; the finger-sized padding around it goes in a
// layer UNDER every item (before the page's '.pads-end' marker). So a touch inside any item's own box always gets that
// item, and the padding only catches touches that miss every item — neighbours' padding can never steal a touch.
let CUR = null; // { id, root, anchor } of the item being drawn
function padGroup() {
  if (!CUR.anchor) return CUR.root; // no pads layer (other drawers): padding inline, as before
  const g = svgEl('g', { 'data-id': CUR.id, class: 'obj pad' }); CUR.anchor.before(g); return g;
}
const hitRect = (r, root) => {
  svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: 'transparent', class: 'hit' }, root);
  const q = padRect(r, HP); svgEl('rect', { x: q[0], y: q[1], width: q[2] - q[0], height: q[3] - q[1], fill: 'transparent', class: 'hit' }, padGroup());
};
const hitPath = (d, w, root, filled) => {
  svgEl('path', { d, stroke: 'transparent', 'stroke-width': Math.max(w, HP * 0.6), fill: filled ? 'transparent' : 'none', class: 'hit' }, root);
  svgEl('path', { d, stroke: 'transparent', 'stroke-width': Math.max(w, HP * 2.4), fill: 'none', class: 'hit' }, padGroup());
};
const PAT_ID = 'redact-hatch';
export function ensureDefs(svg) {
  if (svg.querySelector('#' + PAT_ID)) return;
  const defs = svgEl('defs', {}, svg);
  const p = svgEl('pattern', { id: PAT_ID, width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  svgEl('rect', { width: 8, height: 8, fill: 'rgba(220,40,40,.18)' }, p);
  svgEl('line', { x1: 0, y1: 0, x2: 0, y2: 8, stroke: 'rgba(220,40,40,.55)', 'stroke-width': 3 }, p);
}

// for each laid-out line: does a paragraph end there (an explicit line break, or the text's end)? Those lines are not
// stretched when the text is justified.
export function paraEnds(o) {
  const out = [], paras = (o.text || '').split('\n');
  for (const p of paras) { const n = layoutLines({ ...o, text: p }).length || 1; for (let k = 0; k < n; k++) out.push(k === n - 1); }
  return out;
}
function textGroup(o, g) {
  const f = tiltFrame(frame(o.rect, o.rot || 0), o.tilt, ASC * o.size);
  const tg = svgEl('g', { transform: `matrix(${f.m.join(' ')})` }, g);
  if (o.spans) { // rich text: one <text> per line, a <tspan> per bold/italic/colour segment (real faces, no synthesis)
    const RL = layoutRich(o), drops = lineDrops(o, RL);
    RL.slice(0, o.fit ?? Infinity).forEach((L, i) => { // (o.fit: the lines that fit on this page – the rest continues on the next)
      const ind = !i && o.indent && o.align !== 'center' ? o.indent : 0;
      const nsp = L.segs.reduce((n, sg) => n + (sg.t.match(/\s+/g) || []).length, 0);
      const jw = o.align === 'justify' && !L.end && nsp ? (f.W - 1 - ind - L.w) / nsp : 0;
      const t = svgEl('text', { x: o.align === 'center' ? Math.max(0, (f.W - L.w) / 2) : ind, y: ASC * o.size + drops[i], fill: o.color, 'font-size': o.size, 'xml:space': 'preserve', style: 'font-synthesis:none;white-space:pre', ...(jw > 0 ? { 'word-spacing': jw } : {}) }, tg);
      let sh = 0; // (superscript / subscript: smaller, moved up or down; dy is relative, so each part undoes the one before)
      for (const sg of L.segs) { const sf = segFace(o, sg), cf = cssFont(sf), want = scriptShift(sg, o.size * (sg.z || 1)); const ts = svgEl('tspan', { 'font-family': `"${cf.family}"`, 'font-weight': cf.weight, 'font-style': cf.style, ...(sg.u ? { 'text-decoration': 'underline' } : {}), ...(sg.c ? { fill: sg.c } : {}), ...(sf.size !== o.size ? { 'font-size': sf.size } : {}), ...(o.track ? { 'letter-spacing': +(o.track * sf.size).toFixed(4) } : {}), ...(want !== sh ? { dy: sh - want } : {}) }, t); sh = want; ts.textContent = sg.t; }
    });
    if (!o.text && o.placeholder) { const t = svgEl('text', { x: o.align === 'center' ? f.W / 2 : 4, 'text-anchor': o.align === 'center' ? 'middle' : 'start', y: ASC * o.size + 2, fill: '#7a7f99', 'font-size': o.size * 0.95, 'font-family': '"Arimo"', 'font-style': 'italic', class: 'screen-only' }, tg); t.textContent = o.placeholder; svgEl('rect', { x: 0, y: 0, width: Math.max(4, f.W), height: f.H, fill: accentColor(.06), stroke: accentColor(), 'stroke-dasharray': '3 3', 'stroke-width': 0.8, 'vector-effect': 'non-scaling-stroke', class: 'screen-only' }, tg); }
    return tg;
  }
  const lines = layoutLines(o).slice(0, o.fit ?? Infinity), ends = o.align === 'justify' ? paraEnds(o) : null;
  const cf = cssFont(o);
  lines.forEach((ln, i) => {
    // justified: the gaps between words widened so the line reaches the box's right edge (not the paragraph's last line)
    const ind = !i && o.indent && o.align !== 'center' ? o.indent : 0;
    const jw = ends && !ends[i] && /\S\s+\S/.test(ln) ? (f.W - 1 - ind - measure(ln, o)) / (ln.trim().split(/\s+/).length - 1) : 0;
    const t = svgEl('text', {
      x: o.align === 'center' ? Math.max(0, (f.W - measure(ln, o)) / 2) : ind, y: ASC * o.size + i * lineH(o), fill: o.color, 'font-size': o.size, 'font-family': `"${cf.family}"`,
      ...(jw > 0 ? { 'word-spacing': jw } : {}), ...(o.track ? { 'letter-spacing': +(o.track * o.size).toFixed(4) } : {}),
      ...(o.underline ? { 'text-decoration': 'underline' } : {}),
      'font-weight': cf.weight, 'font-style': cf.style, 'xml:space': 'preserve', style: 'font-synthesis:none;white-space:pre',
      ...(o.outline ? { stroke: o.outline, 'stroke-width': o.size * 0.06, 'stroke-linejoin': 'round' } : {}),
    }, tg);
    t.textContent = ln;
  });
  if (!o.text) {
    svgEl('rect', { x: 0, y: 0, width: Math.max(4, f.W), height: f.H, fill: o.placeholder ? accentColor(.06) : 'none', stroke: o.placeholder ? accentColor() : o.color, 'stroke-dasharray': '3 3', 'stroke-width': 0.8, 'vector-effect': 'non-scaling-stroke', class: 'screen-only' }, tg);
    if (o.placeholder) { const t = svgEl('text', { x: o.align === 'center' ? f.W / 2 : 4, 'text-anchor': o.align === 'center' ? 'middle' : 'start', y: ASC * o.size + 2, fill: '#7a7f99', 'font-size': o.size * 0.95, 'font-family': '"Arimo"', 'font-style': 'italic', class: 'screen-only' }, tg); t.textContent = o.placeholder; }
  }
  return tg;
}

// which: 'all' (no flow on the page), 'home' (covers at an edit's own place: drawn under the moved pictures of the page by
// the page view) or 'shifted' (covers moved with a block: drawn above them, here). A moved line has no cover of its own
// on screen: the page view moves the page's picture of it.
export const coverShown = (o) => o.type === 'textedit' && !o.comb && o.cover && !o.moved && !(isInert(o) && o.id !== S.editingId);
export function drawCovers(objs, g, which = 'all') {
  const out = new Set();
  for (const o of objs) {
    if (o.type === 'textedit' && o.moved) { out.add(o.id); continue; }
    if (!coverShown(o)) continue;
    out.add(o.id);
    if (which === 'home' && o.cover0) continue; else if (which === 'shifted' && !o.cover0) continue;
    coverRect(o, { class: 'te-cover', style: 'pointer-events:none' }, g);
  }
  return out;
}
// Draw one object into SVG group g (already in user space). Returns its root element.
// (blend: gives the layer that is multiplied over the page – a highlight goes there, 3.13.0)
export function drawObj(o, g, entry, covered, blend) {
  if (covered?.has(o.id)) o = { ...o, coverDrawn: true };
  const root = svgEl('g', { 'data-id': o.id, class: 'obj obj-' + o.type }, g);
  CUR = { id: o.id, root, anchor: g.querySelector?.(':scope > .pads-end') || null };
  const op = o.opacity ?? 1;
  switch (o.type) {
    case 'markup':
      for (const q of o.quads) {
        if (o.sub === 'highlight') svgEl('path', { d: SH.toSvgD(SH.quadPolygon(q)), fill: o.color, 'fill-opacity': op, style: 'mix-blend-mode:multiply' }, blend?.() || root);
        else { const l = SH.quadLine(q, o.sub === 'underline' ? 'under' : 'strike'); svgEl('path', { d: SH.toSvgD(l.path), stroke: o.color, 'stroke-width': l.width, 'stroke-opacity': op, fill: 'none' }, root); }
        svgEl('path', { d: SH.toSvgD(SH.quadPolygon(q)), fill: 'transparent', class: 'hit' }, root);
      }
      break;
    case 'ink':
      for (const p of o.paths) svgEl('path', { d: SH.toSvgD(SH.inkPath(p)), stroke: o.color, 'stroke-width': o.width, 'stroke-opacity': op, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, root);
      for (const p of o.paths) hitPath(SH.toSvgD(SH.inkPath(p)), o.width, root, false);
      break;
    case 'shape': {
      const d = SH.toSvgD(o.sub === 'ellipse' ? SH.ellipsePath(o.rect) : SH.rectPath(o.rect));
      if (o.edge) svgEl('path', { d, stroke: o.edge, 'stroke-width': o.width + 2, fill: 'none', 'stroke-opacity': op }, root);
      svgEl('path', { d, stroke: o.color, 'stroke-width': o.width, fill: o.fill || 'none', 'fill-opacity': op, 'stroke-opacity': op, 'stroke-linejoin': 'miter' }, root);
      hitPath(d, o.width + (o.edge ? 2 : 0), root, !!o.fill);
      break;
    }
    case 'line': {
      if (o.measure) { Measure.drawSvg(o, root, entry, (t, fs) => stampTextWidth(t, fs)); hitPath(`M${o.pts[0]} ${o.pts[1]}L${o.pts[2]} ${o.pts[3]}`, (o.width || 2) + 2, root, false); break; }
      const [x1, y1, x2, y2] = o.pts;
      const d = SH.toSvgD([['M', x1, y1], ['L', x2, y2], ...(o.arrow ? SH.arrowHead(x1, y1, x2, y2, o.width) : [])]);
      if (o.edge) svgEl('path', { d, stroke: o.edge, 'stroke-width': o.width + 2, 'stroke-opacity': op, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, root);
      svgEl('path', { d, stroke: o.color, 'stroke-width': o.width, 'stroke-opacity': op, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, root);
      if (!o.base) hitPath(d, o.width + (o.edge ? 2 : 0), root, false);
      break;
    }
    case 'note': {
      const f = frame(o.rect, o.rot || 0);
      const n = SH.notePath(f.m.map((v, i) => i < 4 ? v : v));
      const ng = svgEl('g', { opacity: o.opacity ?? 1 }, root); // (see-through, as saved, 2.46.7)
      svgEl('path', { d: SH.toSvgD(n.outline), fill: o.color, stroke: '#222', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, ng);
      svgEl('path', { d: SH.toSvgD(n.lines), stroke: '#222', 'stroke-width': 1, fill: 'none' }, ng);
      hitRect(o.rect, root);
      break;
    }
    case 'stamp': {
      const f = frame(o.rect, o.rot || 0);
      const tg = svgEl('g', { transform: `matrix(${f.m.join(' ')})`, opacity: op }, root);
      const sw = Math.max(1.5, f.H * 0.06);
      svgEl('path', { d: SH.toSvgD(SH.roundRectPath([sw / 2, sw / 2, f.W - sw / 2, f.H - sw / 2], f.H * 0.18)), fill: o.color + '14', stroke: o.color, 'stroke-width': sw }, tg);
      const hasSub = !!o.subtext;
      let fs = hasSub ? f.H * 0.4 : f.H * 0.52;
      const tw0 = stampTextWidth(o.label, fs); if (tw0 > f.W * 0.8) fs *= f.W * 0.8 / tw0;
      const t = svgEl('text', { x: f.W / 2, y: hasSub ? f.H * 0.52 : f.H * 0.5 + fs * 0.36, 'text-anchor': 'middle', fill: o.color, 'font-size': fs, 'font-family': '"Arimo"', 'font-weight': 700, }, tg);
      t.textContent = o.label;
      if (hasSub) { const s = svgEl('text', { x: f.W / 2, y: f.H * 0.82, 'text-anchor': 'middle', fill: o.color, 'font-size': f.H * 0.2, 'font-family': '"Arimo"', 'font-weight': 700 }, tg); s.textContent = o.subtext; }
      hitRect(o.rect, root);
      break;
    }
    case 'textedit':
      // a paragraph opened but left as it was changes nothing: the PDF's own text shows (covered only while typing)
      if (isInert(o) && o.id !== S.editingId) { hitRect(o.rect, root); break; }
      if (o.moved) { hitRect(o.rect, root); break; } // (shown as the page's own picture of the line, moved: page view)
      // the covers of all edited lines are drawn first, under every text (drawCovers): a line moved down onto the place
      // of the next one must not be hidden by that one's cover
      if (!o.coverDrawn && !o.comb) coverRect(o, {}, root);
    // fallthrough
    case 'text':
      if (o.id !== S.editingId || o.spans || o.comb || S.editDocked) { const pic = entry && o.scan ? ScanInk.picture(o, entry) : null; if (pic) for (const q of pic.pics) { const im = svgEl('image', { x: q.r[0], y: q.r[1], width: q.r[2] - q.r[0], height: q.r[3] - q.r[1], preserveAspectRatio: 'none', opacity: op, class: 'scan-look', transform: `translate(0 ${q.r[1] + q.r[3]}) scale(1 -1)`, style: 'pointer-events:none' }, root); im.setAttribute('href', q.url); } else if (!o.comb) textGroup(o, root); } // (rich text shows through the editor while typed; a docked editor leaves the page to show it)
      // a line pushed down (Flow) that no longer fits: marked on screen (never saved)
      if (o.over || o.clash) { // (marked in words too, not by colour alone)
        svgEl('rect', { x: o.rect[0] - 1, y: o.rect[1] - 1, width: o.rect[2] - o.rect[0] + 2, height: o.rect[3] - o.rect[1] + 2, fill: 'rgba(220,40,40,.08)', stroke: '#d42828', 'stroke-width': 1.2, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke', class: 'flow-over', style: 'pointer-events:none' }, root);
        const fs = Math.max(5, Math.min(9, (o.size || 9) * 0.75)), lab = svgEl('text', { x: 0, y: 0, transform: `matrix(1 0 0 -1 ${o.rect[0]} ${o.rect[3] + 2.5})`, fill: '#b71c1c', 'font-size': fs, 'font-family': '"Arimo"', 'font-weight': 700, stroke: '#ffffff', 'stroke-width': fs * 0.3, 'paint-order': 'stroke', class: 'flow-over-label', style: 'pointer-events:none' }, root);
        lab.textContent = o.over ? '⚠ no room – pushed off' : o.clash === 'text' || o.clash === true ? '⚠ runs over other text' : o.clash === 'drawing' ? '⚠ runs over a drawing' : o.clash === 'the page edge' ? '⚠ runs off the page' : `⚠ runs over ${o.clash}`;
      }
      hitRect(o.rect, root);
      break;
    case 'image': {
      const a = o.block ? (o.block.snap ? { url: o.block.snap } : null) : S.assets.get(o.asset); // (a table or picture carried from the page before: its picture there)
      const f = frame(o.rect, o.rot || 0);
      const tg = svgEl('g', { transform: `matrix(${f.m.join(' ')})`, opacity: op }, root);
      // local frame is y-down; image draws top-down, matching
      if (a) svgEl('image', { href: a.url, x: 0, y: 0, width: f.W, height: f.H, preserveAspectRatio: 'none' }, tg);
      if (!o.base) hitRect(o.rect, root); // a page photo is the page: touches on it pan/zoom, they never move it
      break;
    }
    case 'mark': {
      const d = SH.toSvgD(SH.markPath(o));
      svgEl('path', { d, stroke: o.color, 'stroke-width': o.width, fill: o.sub === 'dot' ? o.color : 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, root);
      hitRect(o.rect, root);
      break;
    }
    case 'marker': {
      const f = frame(o.rect, o.rot || 0);
      const tg = svgEl('g', { transform: `matrix(${f.m.join(' ')})` }, root);
      const d = Math.min(f.W, f.H), r = d / 2;
      svgEl('circle', { cx: f.W / 2, cy: f.H / 2, r: r - 0.75, fill: o.color || 'none', ...(o.color && o.alpha != null && o.alpha < 1 ? { 'fill-opacity': o.alpha } : {}), stroke: o.edge || '#ffffff', 'stroke-width': 1.5 }, tg);
      const lab = String(o.n), fs = markerFont(lab, d);
      // tilt (2.40.3): the number turned freely inside its circle, degrees (a dimension drawn at an angle)
      const t = svgEl('text', { x: f.W / 2, y: f.H / 2 + fs * 0.36, 'text-anchor': 'middle', fill: o.ink || '#ffffff', 'font-size': fs, 'font-family': '"Arimo"', 'font-weight': 700, ...(o.tilt ? { transform: `rotate(${o.tilt} ${f.W / 2} ${f.H / 2})` } : {}) }, tg);
      t.textContent = lab;
      // chosen: where its dimension was read on the drawing (2.43.6) – a wrong read is seen at once
      hitRect(o.rect, root);
      break;
    }
    case 'panel': // caption band: page content, not selectable (taps go to the caption text on top)
      svgEl('rect', { x: o.rect[0], y: o.rect[1], width: o.rect[2] - o.rect[0], height: o.rect[3] - o.rect[1], fill: o.fill, stroke: o.stroke || 'none', 'stroke-width': o.stroke ? 0.75 : 0 }, root);
      break;
    case 'whiteout':
      svgEl('rect', { x: o.rect[0], y: o.rect[1], width: o.rect[2] - o.rect[0], height: o.rect[3] - o.rect[1], fill: o.color || '#ffffff', class: 'hit' }, root);
      break;
    case 'link': { // (2.48.0) shown as a dashed box while editing; saved as a real link over the words, with no box
      svgEl('rect', { x: o.rect[0], y: o.rect[1], width: o.rect[2] - o.rect[0], height: o.rect[3] - o.rect[1], fill: accentColor(0.1), stroke: accentColor(), 'stroke-width': 1, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke', class: 'hit' }, root);
      break;
    }
    case 'redact':
      svgEl('rect', { x: o.rect[0], y: o.rect[1], width: o.rect[2] - o.rect[0], height: o.rect[3] - o.rect[1], fill: `url(#${PAT_ID})`, stroke: '#d42828', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', class: 'hit' }, root);
      break;
    case 'field': {
      const r = o.rect;
      svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: 'rgba(80,120,255,.12)', stroke: '#4d6bff', 'stroke-width': 1, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke', class: 'hit' }, root);
      const lbl = { text: 'Text', multiline: 'Text (multi-line)', check: '☐', dropdown: 'Dropdown ▾', sig: 'Signature field' }[o.sub];
      const f = frame(r, o.rot || 0), fs = Math.min(10, f.H * 0.6);
      const tg = svgEl('g', { transform: `matrix(${f.m.join(' ')}) translate(2 2)` }, root);
      const t = svgEl('text', { x: 0, y: fs, 'font-size': fs, fill: '#2f4de0', 'font-family': '"Arimo"' }, tg);
      t.textContent = o.sub === 'check' ? '' : `${lbl} · ${o.name}`;
      if (o.sub === 'check') svgEl('path', { d: SH.toSvgD(SH.markPath({ sub: 'check', rot: o.rot, rect: padRect(r, -(r[2] - r[0]) * 0.15) })), stroke: '#4d6bff', fill: 'none', 'stroke-width': 1, opacity: 0.6 }, root);
      break;
    }
  }
  return root;
}
export const markerFont = (n, d) => d * (String(n).length > 3 ? 0.32 : String(n).length > 2 ? 0.42 : String(n).length > 1 ? 0.5 : 0.6);
const mc = document.createElement('canvas').getContext('2d');
export function stampTextWidth(label, fs) { mc.font = `700 100px "Arimo"`; return mc.measureText(label).width / 100 * fs; }

// Objects that sit just below another one (report: rule under the caption, "Created" line under the rule).
export function reflowPage(entry, print = false) {
  // print: an empty optional text (blank summary) takes no space; what hangs below it moves up into its place
  let moved = false;
  const empty = (t) => print && t.type === 'text' && t.keepEmpty && !(t.text || '').trim();
  for (const o of entry.objs) {
    if (!o.below) continue;
    const t = entry.objs.find(x => x.id === o.below); if (!t) continue;
    const bottom = empty(t) ? (t.below ? t.rect[3] + (t.gap ?? 4) : t.rect[3]) : t.rect[1];
    const dy = (bottom - (o.gap ?? 4)) - o.rect[3];
    if (Math.abs(dy) > 0.01) { translateObj(o, 0, dy); moved = true; }
  }
  if (entry.report === 'title' && entry.blank?.h) {
    const vis = entry.objs.filter(o => !empty(o));
    if (vis.length) {
      const top = Math.max(...vis.map(o => o.rect[3])), bot = Math.min(...vis.map(o => o.rect[1]));
      const dy = (entry.blank.h / 2) - (top + bot) / 2;
      if (Math.abs(dy) > 0.5) {
        for (const o of entry.objs) translateObj(o, 0, dy);
        moved = true;
      }
    }
  }
  return moved;
}
// The objects as they print: blank optional texts collapse (the screen keeps their tap-to-fill box).
export function printObjs(entry) {
  if (entry.objs.some(isInert)) entry = { ...entry, objs: entry.objs.filter(o => !isInert(o)) }; // (nothing to draw)
  const hangs = entry.objs.some(o => o.below && entry.objs.some(t => t.id === o.below && t.type === 'text' && t.keepEmpty && !(t.text || '').trim()));
  if (!hangs) return entry.objs;
  const c = { objs: entry.objs.map(o => structuredClone(o)) };
  reflowPage(c, true);
  return c.objs;
}

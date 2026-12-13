// Pointer interaction for every tool: create, select, move, resize.
import { uid, normRect, rectFromAnchor, frame, intersectRect, svgEl, clamp, edgeFor, isPhotoPage, accentColor } from './lib.js?v=2.48.0';
import { S, checkpoint, emit, textLines, charOffsets, effRot, textBoxSize, balloonLook, balloonNext, nextLabel, subLetter } from './state.js?v=2.48.0';
const RC = () => P.report?.color || '#ffd400';
const inkOn = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.55 ? '#111111' : '#ffffff'; };
import { V, viewFor, redraw } from './viewer.js?v=2.48.0';
import { objBBox, translateObj, resizeObj, fitText, stampTextWidth, RESIZABLE } from './objects.js?v=2.48.0';
import * as SH from './shapes.js?v=2.48.0';
import * as Measure from './measure.js?v=2.48.0';

export const DEFAULTS = {
  highlight: { color: '#ffd84d', opacity: 0.45 }, underline: { color: '#1f6bff', opacity: 1 }, strike: { color: '#e5383b', opacity: 1 },
  ink: { color: '#e5383b', width: 2, opacity: 1 }, shape: { color: '#e5383b', fill: null, width: 2, opacity: 1 },
  line: { color: '#e5383b', width: 2, opacity: 1 }, text: { family: 'sans', size: 12, color: '#111111', bold: false, italic: false },
  note: { color: '#ffd84d' }, marker: { color: '#e5383b', size: 22 }, report: { color: '#ffd400' }, stamp: { label: 'APPROVED', color: '#1a9b5b', date: true, opacity: 1 }, mark: { color: '#111111', width: 1.6 },
};
export const P = (() => { try { return { ...structuredClone(DEFAULTS), ...JSON.parse(localStorage.getItem('pdfstudio.props') || '{}') }; } catch { return structuredClone(DEFAULTS); } })();
// Shapes are outlines: new circles/rectangles never start filled. A fill picked for the tool lasts this session only and
// is never saved (an older version saved it, so a stored one is cleared here).
P.shape = { ...P.shape, fill: null };
export const saveProps = () => { try { localStorage.setItem('pdfstudio.props', JSON.stringify({ ...P, shape: { ...P.shape, fill: null } })); } catch { } };
export const propKey = (tool) => ({ rect: 'shape', ellipse: 'shape', arrow: 'line', date: 'text', check: 'mark', cross: 'mark', dot: 'mark' })[tool] || tool;

export const DRAW_TOOLS = new Set(['measure', 'marker', 'balloon', 'highlight', 'underline', 'strike', 'note', 'ink', 'rect', 'ellipse', 'line', 'arrow', 'stamp', 'text', 'image', 'whiteout', 'link', 'redact', 'crop', 'sign', 'initials', 'date', 'check', 'cross', 'dot', 'ftext', 'fmulti', 'fcheck', 'fdrop', 'fsig']);
export const H = {}; // hooks set by app: openText, openNote, select, toast, pendingAsset(), afterCreate

export const findObj = (key, id) => S.pages.find(p => p.key === key)?.objs.find(o => o.id === id);
const entryOf = (key) => S.pages.find(p => p.key === key);

export function select(key, id) {
  const prev = V.selPage;
  V.selected = id; V.selPage = id ? key : null;
  if (prev && prev !== key) redraw(prev);
  if (key) redraw(key);
  H.select?.(id ? findObj(key, id) : null, key);
}
export function deleteSelected() {
  if (!V.selected) return;
  const e = entryOf(V.selPage); if (!e) return;
  checkpoint();
  e.objs = e.objs.filter(o => o.id !== V.selected);
  const k = V.selPage; select(null, null); emit('objs', k); redraw(k);
}
export function duplicateSelected() {
  const o = V.selected && findObj(V.selPage, V.selected); if (!o) return;
  const e = entryOf(V.selPage);
  checkpoint();
  const c = structuredClone(o); c.id = uid(); translateObj(c, 12, -12);
  if (c.type === 'field') c.name = c.name + '_copy';
  if (c.measure?.ref) c.measure = { img: c.measure.img }; // a copy of the scale reference is a measure, not a second reference
  e.objs.push(c); emit('objs', e.key); select(e.key, c.id);
}
export function addObj(entry, o, keepTool) {
  checkpoint();
  o.id = o.id || uid();
  entry.objs.push(o);
  emit('objs', entry.key);
  select(entry.key, o.id);
  H.afterCreate?.(o, entry, keepTool);
  return o;
}

let drag = null;
export function cancelDrag() { Measure.loupe(null); if (drag) { V.preview = null; const k = drag.key, pv = drag.pv; drag = null; endDragState(pv); redraw(k); } }

export function attachPage(pv) {
  pv.el.addEventListener('pointerdown', (e) => onDown(e, pv));
  // Safari ignores touch-action on SVG shapes: claim the touch ourselves when it starts on an item, a handle,
  // or anywhere while a drawing tool is on — otherwise the page scrolls and the drag is lost.
  pv.el.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || V.pinching) return;
    const t = e.target;
    if (t.closest?.('.inl-ed, .fw, .tbox')) return;
    if (t.closest?.('.hit, .handle') || DRAW_TOOLS.has(V.tool)) e.preventDefault();
  }, { passive: false });
  pv.el.addEventListener('pointermove', (e) => onMove(e, pv));
  pv.el.addEventListener('pointerup', (e) => onUp(e, pv));
  pv.el.addEventListener('pointercancel', () => cancelDrag());
  pv.el.addEventListener('dblclick', (e) => {
    const hit = e.target.closest?.('.obj'); if (!hit) return;
    const o = findObj(pv.key, hit.dataset.id); if (!o || S.editingId === o.id) return;
    if (o.type === 'text' || o.type === 'textedit') H.openText?.(o, pv);
    if (o.type === 'note') H.openNote?.(o, pv);
  });
}

function onDown(e, pv) {
  if (!e.isPrimary) { cancelDrag(); return; } // second finger = pinch, not a tool action
  if (V.pinching || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (e.target.closest('.fw') && !DRAW_TOOLS.has(V.tool)) return; // form widgets handle themselves
  if (e.target.closest('.tbox') || e.target.closest('.inl-ed')) return;
  const [x, y] = pv.toUser(e.clientX, e.clientY);
  const entry = pv.entry;
  const t = V.tool;
  const handle = e.target.closest?.('.handle');
  const hit = e.target.closest?.('.obj');
  if (!DRAW_TOOLS.has(t)) {
    if (handle && V.selected) { startDrag(e, pv, { mode: 'resize', h: handle.dataset.h, id: V.selected, x0: x, y0: y }); return; }
    if (hit) {
      // touch: no compatibility mousedown afterwards — it would land on whatever the tap just opened (an editor sheet)
      // and pull the focus (and the keyboard) away from the typing area
      if (e.pointerType === 'touch') e.preventDefault();
      const id = hit.dataset.id;
      const was = V.selected === id && V.selPage === pv.key;
      select(pv.key, id);
      const o = findObj(pv.key, id);
      // A press on an item always starts a MOVE; only a tap that does not move opens the editor (decided on release).
      const edit = (o.type === 'text' && o.placeholder && !o.text) ? 'text'
        : (was && (o.type === 'text' || o.type === 'textedit')) ? 'text' // click/tap an already-selected text = edit it (dblclick can't be relied on: the redraw replaces the clicked node)
          : (was && o.type === 'note') ? 'note'
            : o.balloon ? 'balloon' : null; // a tap on a balloon opens its spec & results
      if (o.carried) { H.openText?.(o, pv); return; } // (text carried on from the page before: not moved here – a tap says where it is edited)
      if (o.type !== 'markup') startDrag(e, pv, { mode: 'move', id, x0: x, y0: y, moved: false, editOnTap: edit });
      return;
    }
    if (V.selected) select(null, null);
    return;
  }
  e.preventDefault();
  if (t === 'balloon') { // Balloon tool on an existing balloon: open (or drag) it — never stack a new one on top
    // (items take no pointer events while a drawing tool is on, so the balloon is found by position)
    const o = entry.objs.filter(b => b.balloon).reverse().find(b => { const [x0, y0, x1, y1] = b.rect, m = 2; return x >= Math.min(x0, x1) - m && x <= Math.max(x0, x1) + m && y >= Math.min(y0, y1) - m && y <= Math.max(y0, y1) + m; });
    if (o) { select(pv.key, o.id); startDrag(e, pv, { mode: 'move', id: o.id, x0: x, y0: y, moved: false, editOnTap: 'balloon' }); return; }
  }
  const rot = effRot(entry, pv.meta);
  const tapOnly = ['note', 'stamp', 'text', 'image', 'sign', 'initials', 'date', 'check', 'cross', 'dot', 'marker', 'balloon'];
  if (tapOnly.includes(t)) { startDrag(e, pv, { mode: 'tap', x0: x, y0: y, rot }); return; }
  if (t === 'ink') { startDrag(e, pv, { mode: 'ink', pts: [x, y] }); return; }
  if (['highlight', 'underline', 'strike'].includes(t)) {
    const d = startDrag(e, pv, { mode: 'markup', x0: x, y0: y, x1: x, y1: y, lines: null });
    textLines(entry).then(l => { d.lines = l; });
    return;
  }
  startDrag(e, pv, { mode: 'rect', x0: x, y0: y, x1: x, y1: y, rot });
}
function endDragState(pv) { V.keepEl = null; V.dragging = null; pv?.flushCanvas?.(); }
function startDrag(e, pv, d) {
  d.key = pv.key; d.pv = pv; d.pointer = e.pointerId; drag = d;
  V.dragging = pv.key;
  V.keepEl = (d.mode === 'move' || d.mode === 'resize') && e.target instanceof SVGElement ? e.target : null;
  try { pv.el.setPointerCapture(e.pointerId); } catch { }
  if (d.mode === 'move' || d.mode === 'resize') { d.orig = structuredClone(findObj(pv.key, d.id)); d.checkpointed = false; }
  return d;
}
function onMove(e, pv) {
  if (!drag || drag.pointer !== e.pointerId || drag.key !== pv.key) return;
  if (V.pinching) { cancelDrag(); return; }
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  const [x, y] = pv.toUser(e.clientX, e.clientY);
  const d = drag;
  if (d.mode === 'ink') {
    for (const ce of events.length ? events : [e]) {
      const [cx, cy] = pv.toUser(ce.clientX, ce.clientY);
      const lx = d.pts[d.pts.length - 2], ly = d.pts[d.pts.length - 1];
      if (Math.hypot(cx - lx, cy - ly) * V.zoom >= 1.5) d.pts.push(cx, cy);
    }
    V.preview = { key: pv.key, draw: (g) => svgEl('path', { d: SH.toSvgD(SH.inkPath(d.pts)), stroke: P.ink.color, 'stroke-width': P.ink.width, 'stroke-opacity': P.ink.opacity, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g) };
    redraw(pv.key); return;
  }
  if (d.mode === 'markup') {
    d.x1 = x; d.y1 = y;
    const quads = markupQuads(d);
    const t = V.tool, c = P[t];
    V.preview = { key: pv.key, draw: (g) => { for (const q of quads.quads) svgEl('path', { d: SH.toSvgD(SH.quadPolygon(q)), fill: c.color, 'fill-opacity': t === 'highlight' ? c.opacity : 0.25 }, g); } };
    redraw(pv.key); return;
  }
  if (d.mode === 'rect') {
    d.x1 = x; d.y1 = y;
    const t = V.tool;
    // the preview looks like the finished mark: Photo Report colour and edge, or an edge on a photo page
    if (t === 'measure') {
      // the line being measured, with a live value once the photo has a scale
      const ent = S.pages.find(e => e.key === pv.key), img = Measure.photoAt(ent, (d.x0 + x) / 2, (d.y0 + y) / 2), sc = Measure.scaleOf(ent, img);
      const L = Math.hypot(x - d.x0, y - d.y0), txt = sc ? `≈ ${Measure.fmt(L * sc.k, sc.unit)} ${sc.unit}` : 'reference';
      V.preview = { key: pv.key, draw: (g) => {
        svgEl('path', { d: `M${d.x0} ${d.y0}L${x} ${y}`, stroke: '#1a1a1a', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }, g);
        svgEl('path', { d: `M${d.x0} ${d.y0}L${x} ${y}`, stroke: S.report ? RC() : P.line.color, 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' }, g);
        const tg = svgEl('g', { transform: `matrix(1 0 0 -1 ${(d.x0 + x) / 2} ${(d.y0 + y) / 2 + 12})` }, g);
        const tt = svgEl('text', { x: 0, y: 0, 'font-size': 11, 'font-weight': 700, 'text-anchor': 'middle', fill: '#fff', stroke: '#000', 'stroke-width': 3, 'paint-order': 'stroke', 'font-family': '"Arimo"', class: 'msr-live' }, tg); tt.textContent = txt;
      } };
      Measure.loupe(pv, x, y);
      redraw(pv.key); return;
    }
    const lineT = t === 'line' || t === 'arrow', rep = !!S.report, pc = rep ? RC() : lineT ? P.line.color : P.shape.color, pw = rep ? 3 : lineT ? P.line.width : P.shape.width;
    const pedge = rep ? '#1a1a1a' : isPhotoPage(S.pages.find(e => e.key === pv.key)) ? edgeFor(pc) : null;
    V.preview = {
      key: pv.key, draw: (g) => {
        if (lineT) {
          const dd = SH.toSvgD([['M', d.x0, d.y0], ['L', x, y], ...(t === 'arrow' ? SH.arrowHead(d.x0, d.y0, x, y, pw) : [])]);
          if (pedge) svgEl('path', { d: dd, stroke: pedge, 'stroke-width': pw + 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
          svgEl('path', { d: dd, stroke: pc, 'stroke-width': pw, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
        } else {
          const r = normRect([d.x0, d.y0, x, y]);
          const path = t === 'ellipse' ? SH.ellipsePath(r) : SH.rectPath(r);
          if (pedge && (t === 'rect' || t === 'ellipse')) svgEl('path', { d: SH.toSvgD(path), stroke: pedge, 'stroke-width': pw + 2, fill: 'none' }, g);
          const st = t === 'rect' || t === 'ellipse' ? { stroke: pc, 'stroke-width': pw, fill: (rep ? null : P.shape.fill) || 'none' } : t === 'link' ? { fill: accentColor(0.08), stroke: accentColor(), 'stroke-width': 1, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke' } : t === 'whiteout' ? { fill: '#fff', stroke: accentColor(), 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' } : t === 'redact' ? { fill: 'url(#redact-hatch)', stroke: '#d42828', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' } : { fill: accentColor(.12), stroke: accentColor(), 'stroke-width': 1.5, 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke' };
          svgEl('path', { d: SH.toSvgD(path), ...st }, g);
        }
      },
    };
    redraw(pv.key); return;
  }
  if (d.mode === 'move' || d.mode === 'resize') {
    const o = findObj(pv.key, d.id); if (!o) return;
    const dx = x - d.x0, dy = y - d.y0;
    if (!d.moved && Math.hypot(dx, dy) * V.zoom < 3) return;
    if (!d.checkpointed) { // snapshot the pre-drag state for undo
      const cur = structuredClone(o); Object.assign(o, structuredClone(d.orig)); checkpoint(); Object.assign(o, cur); d.checkpointed = true;
    }
    d.moved = true;
    const base = structuredClone(d.orig);
    if (d.mode === 'move') { translateObj(base, dx, dy); Object.assign(o, base); }
    else if (d.h.startsWith('p')) { const i = +d.h[1]; base.pts[i] = d.orig.pts[i] + dx; base.pts[i + 1] = d.orig.pts[i + 1] + dy; Object.assign(o, base); if (o.measure) Measure.loupe(pv, base.pts[i], base.pts[i + 1]); }
    else {
      const r = d.orig.rect.slice(); const xi = +d.h[0], yi = +d.h[1];
      r[xi] += dx; r[yi] += dy;
      if (o.type === 'image' || o.type === 'stamp' || o.type === 'text' || o.type === 'textedit') { // keep aspect ratio
        const ox = xi === 0 ? 2 : 0, oy = yi === 1 ? 3 : 1;
        const w0 = d.orig.rect[2] - d.orig.rect[0], h0 = d.orig.rect[3] - d.orig.rect[1];
        const k = Math.max(Math.abs(r[xi] - r[ox]) / w0, Math.abs(r[yi] - r[oy]) / h0, 0.05);
        r[xi] = r[ox] + Math.sign(r[xi] - r[ox] || 1) * w0 * k; r[yi] = r[oy] + Math.sign(r[yi] - r[oy] || 1) * h0 * k;
      }
      Object.assign(o, base); resizeObj(o, r);
    }
    redraw(pv.key);
  }
}
function onUp(e, pv) {
  if (!drag || drag.pointer !== e.pointerId) return;
  const d = drag; drag = null; V.preview = null; Measure.loupe(null);
  endDragState(pv); // full redraw from here on (the ghost element is dropped)
  try { pv.el.releasePointerCapture(e.pointerId); } catch { }
  const entry = pv.entry, t = V.tool;
  if (d.mode === 'move' || d.mode === 'resize') {
    if (d.moved) { emit('objs', pv.key); H.select?.(findObj(pv.key, d.id), pv.key); redraw(pv.key); return; }
    redraw(pv.key);
    const o = findObj(pv.key, d.id);
    if (o && d.editOnTap === 'text') H.openText?.(o, pv); // focus inside the tap's release: iPhone opens the keyboard
    else if (o && d.editOnTap === 'note') H.openNote?.(o, pv);
    else if (o && d.editOnTap === 'balloon') H.openBalloon?.(o, pv);
    return;
  }
  if (d.mode === 'ink') {
    if (d.pts.length >= 2) addObj(entry, { type: 'ink', paths: [d.pts], color: P.ink.color, width: P.ink.width, opacity: P.ink.opacity }, true);
    redraw(pv.key); return;
  }
  if (d.mode === 'markup') {
    const { quads, text } = markupQuads(d);
    if (quads.length) addObj(entry, { type: 'markup', sub: t, quads, color: P[t].color, opacity: t === 'highlight' ? P[t].opacity : P[t].opacity ?? 1, selText: text }, true);
    redraw(pv.key); return;
  }
  if (d.mode === 'tap') { placeAt(pv, t, d.x0, d.y0, d.rot); return; }
  if (d.mode === 'rect') {
    const r = normRect([d.x0, d.y0, d.x1, d.y1]);
    const big = (r[2] - r[0]) * V.zoom > 6 || (r[3] - r[1]) * V.zoom > 6;
    if (t === 'measure') { Measure.loupe(null); Measure.finish(pv, entry, d, big); redraw(pv.key); return; }
    if (t === 'line' || t === 'arrow') {
      if (big) addObj(entry, S.report ? { type: 'line', pts: [d.x0, d.y0, d.x1, d.y1], arrow: t === 'arrow', color: RC(), edge: '#1a1a1a', width: 3, opacity: 1 } : { type: 'line', pts: [d.x0, d.y0, d.x1, d.y1], arrow: t === 'arrow', color: P.line.color, width: P.line.width, opacity: P.line.opacity, ...(isPhotoPage(entry) ? { edge: edgeFor(P.line.color) } : {}) }, true);
    } else if (t === 'rect' || t === 'ellipse') {
      if (big) addObj(entry, S.report ? { type: 'shape', sub: t, rect: r, color: RC(), edge: '#1a1a1a', fill: null, width: 3, opacity: 1 } : { type: 'shape', sub: t, rect: r, color: P.shape.color, fill: P.shape.fill, width: P.shape.width, opacity: P.shape.opacity, ...(isPhotoPage(entry) ? { edge: edgeFor(P.shape.color) } : {}) }, true);
    } else if (t === 'whiteout') { if (big) addObj(entry, { type: 'whiteout', rect: r, color: '#ffffff' }, true); }
    else if (t === 'redact') { if (big) addObj(entry, { type: 'redact', rect: r }, true); }
    // a link (2.48.0): the box drawn over the words, then where it goes – a web address or a page of this document
    else if (t === 'link') { if (big) { const o = { type: 'link', rect: r, url: '' }; addObj(entry, o, true); H.askLink?.(o, entry, true); } }
    else if (t === 'crop') {
      const view = pv.meta.view;
      const c = intersectRect(r, view);
      if (c && big && (c[2] - c[0]) > 20 && (c[3] - c[1]) > 20) { checkpoint(); entry.crop = c; emit('crop', entry.key); }
    } else if (t.startsWith('f')) {
      const sub = { ftext: 'text', fmulti: 'multiline', fcheck: 'check', fdrop: 'dropdown', fsig: 'sig' }[t];
      let rr = r;
      if (!big) { const sz = { text: [160, 20], multiline: [220, 60], check: [14, 14], dropdown: [140, 20], sig: [180, 44] }[sub]; rr = [d.x0, d.y0 - sz[1], d.x0 + sz[0], d.y0]; }
      if (sub === 'check') { const s = Math.max(10, Math.min(rr[2] - rr[0], rr[3] - rr[1])); rr = [rr[0], rr[3] - s, rr[0] + s, rr[3]]; }
      const base = { text: 'Text', multiline: 'Notes', check: 'Check', dropdown: 'Choice', sig: 'Signature' }[sub];
      addObj(entry, { type: 'field', sub, rect: rr, name: nextFieldName(base), options: sub === 'dropdown' ? ['Option 1', 'Option 2'] : [] }, true);
    }
    redraw(pv.key);
  }
}
function nextFieldName(base) {
  const names = new Set(S.pages.flatMap(p => p.objs.filter(o => o.type === 'field').map(o => o.name)));
  for (const k of (H.existingFieldNames?.() || [])) names.add(k);
  let i = 1; while (names.has(base + i)) i++;
  return base + i;
}
export function today(fmt) {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const f = fmt || localStorage.getItem('pdfstudio.datefmt') || 'YYYY-MM-DD';
  const mon = d.toLocaleString('en-US', { month: 'short' });
  return f.replace('YYYY', d.getFullYear()).replace('MMM', mon).replace('MM', p(d.getMonth() + 1)).replace('DD', p(d.getDate()));
}
export function makeText(x, y, rot, props, text) {
  const o = { type: 'text', rect: [x, y, x + 1, y + 1], rot, text, family: props.family, size: props.size, color: props.color, bold: props.bold, italic: props.italic };
  const { W, H: hh } = textBoxSize(o);
  o.rect = rectFromAnchor(x, y, W, hh, rot);
  return o;
}
function centeredRect(x, y, W, Hh, rot) { // content W×H centred on (x,y), upright in view
  const r = rectFromAnchor(0, 0, W, Hh, rot); const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
  return [r[0] - cx + x, r[1] - cy + y, r[2] - cx + x, r[3] - cy + y];
}
export async function placeAt(pv, t, x, y, rot) {
  const entry = pv.entry;
  if (t === 'text') { const o = addObj(entry, S.report ? { ...makeText(x, y, rot, { family: 'sans', size: 14, color: RC(), bold: true, italic: false }, ''), outline: '#1a1a1a' } : makeText(x, y, rot, P.text, '')); H.openText?.(o, pv, true); H.toolDone?.(); return; }
  if (t === 'date') { addObj(entry, makeText(x, y, rot, P.text, today())); H.toolDone?.(); return; }
  if (t === 'note') { const o = addObj(entry, { type: 'note', rect: rectFromAnchor(x, y, 20, 20, rot), rot, text: '', color: P.note.color }); H.openNote?.(o, pv, true); H.toolDone?.(); return; }
  if (t === 'balloon') { // ISIR balloon: numbered across the whole document, then its spec sheet opens
    const all = S.pages.flatMap(e => e.objs.filter(o => o.balloon)), max = Math.max(0, ...all.filter(o => !o.free).map(o => o.n)), d = 22;
    let n = max + 1, sub = '', label = '';
    if (balloonNext.mode === 'sub') { // 3 → 3a, 3b … (the parent: the one chosen, else the last placed number)
      const par = all.find(o => o.id === balloonNext.parent && !o.free) || all.filter(o => !o.free).sort((a, b) => b.n - a.n || String(b.sub || '').localeCompare(String(a.sub || '')))[0];
      if (par) { n = par.n; const used = new Set(all.filter(o => o.n === n && !o.free).map(o => o.sub || '')); let i = 0; while (used.has(subLetter(i))) i++; sub = subLetter(i); balloonNext.parent = par.id; }
    } else if (balloonNext.mode === 'custom' && balloonNext.custom.trim()) {
      // your own label: outside the numbering (never renumbered); listed by its leading number, else after the numbers
      label = balloonNext.custom.trim(); const lead = /^(\d+)/.exec(label); n = lead ? +lead[1] : 1e6 + all.filter(o => o.free).length;
      balloonNext.custom = nextLabel(label); H.renderProps?.();
    }
    const brot = ((rot - (balloonNext.turn || 0)) % 360 + 360) % 360; // (turned clockwise for a drawing printed sideways)
    const o = addObj(entry, { type: 'marker', balloon: true, n, ...(sub ? { sub } : {}), ...(label ? { label, free: true } : {}), rect: centeredRect(x, y, d, d, brot), rot: brot, ...balloonLook(), spec: { desc: '', kind: 'tol', nom: '', plus: '', minus: '', unit: 'mm' }, actual: [] }, true);
    if (balloonNext.ask === false) { H.balloonPlaced?.(o, pv); return; } // quick: no sheet, keep tapping (the spec is still read)
    H.openBalloon?.(o, pv, true); return; // true: a new balloon – its spec is read from the drawing
  }
  if (t === 'marker') {
    const n = Math.max(0, ...entry.objs.filter(o => o.type === 'marker' && !o.balloon).map(o => o.n)) + 1;
    const d = P.marker.size || 22;
    addObj(entry, S.report ? { type: 'marker', n, rect: centeredRect(x, y, d, d, rot), rot, color: RC(), edge: '#1a1a1a', ink: inkOn(RC()) } : { type: 'marker', n, rect: centeredRect(x, y, d, d, rot), rot, color: P.marker.color, ...((P.marker.alpha ?? 1) < 1 ? { alpha: P.marker.alpha, ...(P.marker.alpha < 0.5 ? { ink: P.marker.color, edge: P.marker.color } : {}) } : {}) }, true); // (its fill strength, 2.46.7)
    return;
  }
  if (t === 'check' || t === 'cross' || t === 'dot') { addObj(entry, { type: 'mark', sub: t, rect: centeredRect(x, y, 14, 14, 0), color: P.mark.color, width: P.mark.width }, true); return; }
  if (t === 'stamp') {
    const hh = 34, label = P.stamp.label, sub = P.stamp.date ? today('DD MMM YYYY') : '';
    const W = Math.max(stampTextWidth(label, hh * (sub ? 0.4 : 0.52)) / 0.74, hh * 2.2);
    addObj(entry, { type: 'stamp', rect: centeredRect(x, y, W, hh, rot), rot, label, subtext: sub, color: P.stamp.color, opacity: P.stamp.opacity }, true);
    H.toolDone?.(); return;
  }
  if (t === 'image' || t === 'sign' || t === 'initials') {
    const a = await H.pendingAsset?.(t); if (!a) return;
    // into a signature field if tapped inside one
    const field = t !== 'image' ? (await sigFieldAt(pv, x, y)) : null;
    let W, Hh;
    const ar = a.w / a.h;
    if (field) {
      const fw = field[2] - field[0], fh = field[3] - field[1];
      W = Math.min(fw * 0.95, fh * 0.9 * ar); Hh = W / ar;
      const r = rectFromAnchor(0, 0, W, Hh, rot), bw = r[2] - r[0], bh = r[3] - r[1];
      const cx = (field[0] + field[2]) / 2, cy = (field[1] + field[3]) / 2;
      addObj(entry, { type: 'image', asset: a.id, rot, rect: [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], sig: t === 'image' ? undefined : t });
    } else {
      W = t === 'image' ? Math.min(220, a.w) : t === 'initials' ? 70 : 160; Hh = W / ar;
      addObj(entry, { type: 'image', asset: a.id, rot, rect: centeredRect(x, y, W, Hh, rot), sig: t === 'image' ? undefined : t });
    }
    H.afterPlace?.(t); H.toolDone?.();
  }
}
async function sigFieldAt(pv, x, y) {
  const inside = (r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
  const f = pv.entry.objs.find(o => o.type === 'field' && o.sub === 'sig' && inside(o.rect));
  if (f) return f.rect;
  const { pageAnnots } = await import('./state.js?v=2.48.0');
  const a = (await pageAnnots(pv.entry)).find(a => a.fieldType === 'Sig' && inside(a.rect));
  return a ? a.rect : null;
}

// Markup selection by text flow between press and release points.
function nearestChar(lines, x, y) {
  let best = null, bd = Infinity;
  lines.forEach((L, li) => {
    if (L.angle !== 0) return;
    const r = L.rect;
    const dy = y < r[1] ? r[1] - y : y > r[3] ? y - r[3] : 0;
    const dx = x < r[0] ? r[0] - x : x > r[2] ? x - r[2] : 0;
    const dist = dy * 3 + dx;
    if (dist < bd) { bd = dist; best = li; }
  });
  if (best === null) return null;
  const off = charOffsets(lines[best]);
  let ci = 0, cd = Infinity;
  const n = Math.min(off.length - 1, lines[best].str.length);
  for (let i = 0; i <= n; i++) { const dd = Math.abs(off[i] - x); if (dd < cd) { cd = dd; ci = i; } }
  return { li: best, ci, dist: bd };
}
function markupQuads(d) {
  const lines = d.lines || [];
  const r = normRect([d.x0, d.y0, d.x1, d.y1]);
  const usable = lines.filter(l => l.angle === 0);
  if (!usable.length) { // scanned page: plain region
    if ((r[2] - r[0]) < 2 || (r[3] - r[1]) < 2) return { quads: [], text: '' };
    return { quads: [[r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]], text: '' };
  }
  let a = nearestChar(lines, d.x0, d.y0), b = nearestChar(lines, d.x1, d.y1);
  if (!a || !b) return { quads: [], text: '' };
  if (a.li > b.li || (a.li === b.li && a.ci > b.ci)) [a, b] = [b, a];
  const quads = []; const texts = [];
  for (let li = a.li; li <= b.li; li++) {
    const L = lines[li]; if (L.angle !== 0) continue;
    const off = charOffsets(L); const n = Math.min(off.length - 1, L.str.length);
    const c0 = li === a.li ? a.ci : 0, c1 = li === b.li ? b.ci : n;
    if (c1 <= c0) continue;
    const x0 = off[c0], x1 = off[c1], y0 = L.rect[1], y1 = L.rect[3];
    quads.push([x0, y1, x1, y1, x0, y0, x1, y0]);
    texts.push(L.str.slice(c0, c1));
  }
  return { quads, text: texts.join('\n') };
}
export { RESIZABLE, objBBox, frame, clamp, fitText };

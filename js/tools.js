// Pointer interaction for every tool: create, select, move, resize.
import { uid, normRect, rectFromAnchor, frame, intersectRect, svgEl, clamp, edgeFor, isPhotoPage, accentColor } from './lib.js?v=3.12.0';
import { S, unlessClosed, checkpoint, emit, textLines, charOffsets, lineSpans, effRot, textBoxSize } from './state.js?v=3.12.0';
import { V, viewFor, redraw } from './viewer.js?v=3.12.0';
import { objBBox, translateObj, resizeObj, fitText, stampTextWidth, RESIZABLE } from './objects.js?v=3.12.0';
import * as SH from './shapes.js?v=3.12.0';
import * as Measure from './measure.js?v=3.12.0';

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
if (P.stamp?.color === '#6b5bd6') P.stamp = { ...P.stamp, color: '#475569' }; // (the violet of DRAFT, kept from before)
export const saveProps = () => { try { localStorage.setItem('pdfstudio.props', JSON.stringify({ ...P, shape: { ...P.shape, fill: null } })); } catch { } };
export const propKey = (tool) => ({ rect: 'shape', ellipse: 'shape', arrow: 'line', date: 'text', check: 'mark', cross: 'mark', dot: 'mark' })[tool] || tool;

export const DRAW_TOOLS = new Set(['measure', 'marker', 'callout', 'highlight', 'underline', 'strike', 'note', 'ink', 'rect', 'ellipse', 'line', 'arrow', 'stamp', 'text', 'image', 'whiteout', 'link', 'redact', 'crop', 'sign', 'initials', 'date', 'check', 'cross', 'dot', 'ftext', 'fmulti', 'fcheck', 'fdrop', 'fsig']);
export const H = {}; // hooks set by app: openText, openNote, select, toast, pendingAsset(), afterCreate

export const findObj = (key, id) => S.pages.find(p => p.key === key)?.objs.find(o => o.id === id);
const entryOf = (key) => S.pages.find(p => p.key === key);

export function select(key, id, opts = {}) {
  const prev = V.selPage;
  V.selIds ||= new Set();
  if (opts.toggle && id && (!V.selPage || V.selPage === key)) {
    if (V.selIds.has(id)) V.selIds.delete(id);
    else V.selIds.add(id);
    if (!V.selIds.size) { V.selected = null; V.selPage = null; }
    else { V.selected = [...V.selIds].at(-1); V.selPage = key; }
  } else {
    V.selIds = id ? new Set([id]) : new Set();
    V.selected = id; V.selPage = id ? key : null;
  }
  if (prev && prev !== V.selPage) redraw(prev);
  if (V.selPage) redraw(V.selPage);
  else if (key && key !== prev) redraw(key);
  H.select?.(V.selected ? findObj(V.selPage, V.selected) : null, V.selPage);
}
export function selectAllOnPage(key) {
  const e = entryOf(key); if (!e) return 0;
  const ids = e.objs.filter(o => !o.base && !o.carried).map(o => o.id);
  if (!ids.length) return 0;
  const prev = V.selPage;
  V.selIds = new Set(ids);
  V.selected = ids.at(-1);
  V.selPage = key;
  if (prev && prev !== key) redraw(prev);
  redraw(key);
  H.select?.(findObj(key, V.selected), key);
  return ids.length;
}
export function deleteSelected() {
  const ids = V.selIds?.size ? V.selIds : (V.selected ? new Set([V.selected]) : null);
  if (!ids?.size || !V.selPage) return;
  const e = entryOf(V.selPage); if (!e) return;
  checkpoint();
  e.objs = e.objs.filter(o => !ids.has(o.id));
  const k = V.selPage; select(null, null); emit('objs', k); redraw(k);
}
export function alignSelected(mode) {
  if (!V.selPage || !V.selIds || V.selIds.size < 2) return false;
  const e = entryOf(V.selPage); if (!e) return false;
  const items = e.objs.filter(o => V.selIds.has(o.id) && !o.base && !o.carried && o.type !== 'markup');
  if (items.length < 2) return false;
  const boxes = items.map(o => ({ o, b: objBBox(o) }));
  const minX = Math.min(...boxes.map(x => x.b[0])), maxX = Math.max(...boxes.map(x => x.b[2]));
  const minY = Math.min(...boxes.map(x => x.b[1])), maxY = Math.max(...boxes.map(x => x.b[3]));
  const midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
  checkpoint();
  for (const { o, b } of boxes) {
    let dx = 0, dy = 0;
    if (mode === 'left') dx = minX - b[0];
    else if (mode === 'center') dx = midX - (b[0] + b[2]) / 2;
    else if (mode === 'right') dx = maxX - b[2];
    else if (mode === 'top') dy = maxY - b[3];     // PDF user space: +Y is up
    else if (mode === 'middle') dy = midY - (b[1] + b[3]) / 2;
    else if (mode === 'bottom') dy = minY - b[1];
    if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) translateObj(o, dx, dy);
  }
  emit('objs', e.key); redraw(e.key);
  return true;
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
let clip = null;
export const hasClipboard = () => !!clip;
export function copySelected() {
  const o = V.selected && findObj(V.selPage, V.selected);
  if (!o || o.base || o.carried) return false;
  clip = { obj: structuredClone(o), srcPage: V.selPage, n: 0 };
  return true;
}
export function pasteSelected() {
  if (!clip || !S.pages.length) return false;
  const e = S.pages[V.current] || S.pages[0]; if (!e) return false;
  checkpoint();
  const c = structuredClone(clip.obj);
  c.id = uid();
  clip.n++;
  if (e.key === clip.srcPage || clip.n > 1) translateObj(c, 14 * clip.n, -14 * clip.n);
  if (c.type === 'field') c.name = c.name + '_copy';
  if (c.measure?.ref) c.measure = { img: c.measure.img };
  e.objs.push(c);
  emit('objs', e.key);
  select(e.key, c.id);
  return true;
}
export function reorderSelected(dir) {
  const o = V.selected && findObj(V.selPage, V.selected);
  if (!o || o.base) return false;
  const e = entryOf(V.selPage); if (!e) return false;
  const idx = e.objs.indexOf(o); if (idx < 0) return false;
  const baseCount = e.objs.filter(x => x.base).length;
  const target = dir === 'front' ? e.objs.length - 1 : baseCount;
  if (idx === target) return false;
  checkpoint();
  e.objs.splice(idx, 1);
  if (dir === 'front') e.objs.push(o); else e.objs.splice(baseCount, 0, o);
  emit('objs', e.key);
  return true;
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
    if (t.closest?.('.hit, .handle') || DRAW_TOOLS.has(V.tool) || (V.tool === 'select' && V.multiSelect)) e.preventDefault();
  }, { passive: false });
  pv.el.addEventListener('pointermove', (e) => onMove(e, pv));
  pv.el.addEventListener('pointerup', (e) => onUp(e, pv));
  pv.el.addEventListener('pointercancel', () => cancelDrag());
  pv.el.addEventListener('dblclick', (e) => {
    const hit = e.target.closest?.('.obj'); if (!hit) return;
    const o = findObj(pv.key, hit.dataset.id); if (!o || S.editingId === o.id) return;
    if (o.type === 'text' || o.type === 'textedit') H.openText?.(o, pv);
    if (o.type === 'note') H.openNote?.(o, pv);
    if (o.type === 'link') H.askLink?.(o, pv.entry, false);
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
      if (e.shiftKey || V.multiSelect) {
        select(pv.key, id, { toggle: true });
        return;
      }
      const inGroup = V.selPage === pv.key && V.selIds?.size > 1 && V.selIds.has(id);
      const typing = V.textEditMode && S.editingId, was = !inGroup && V.selected === id && V.selPage === pv.key;
      if (!inGroup) select(pv.key, id);
      const o = findObj(pv.key, id);
      // A press on an item always starts a MOVE; only a tap that does not move opens the editor (decided on release).
      const edit = inGroup ? null
        : (o.type === 'text' && o.placeholder && !o.text) ? 'text'
          : ((was || typing && typing !== id) && (o.type === 'text' || o.type === 'textedit') || V.textEditMode && o.type === 'textedit' && typing !== id) ? 'text' // (3.7.2: or from one text being typed straight to the next)
            // click/tap an already-selected text = edit it (dblclick can't be relied on: the redraw replaces the clicked node)
            : (was && o.type === 'note') ? 'note'
                : o.type === 'link' ? 'link' : null; // single-click on a link follows it; drag moves it, dblclick edits it
      if (o.carried) { H.openText?.(o, pv); return; } // (text carried on from the page before: not moved here – a tap says where it is edited)
      if (o.type !== 'markup') startDrag(e, pv, { mode: 'move', id, x0: x, y0: y, moved: false, editOnTap: edit });
      return;
    }
    if (t === 'select' && (e.pointerType !== 'touch' || V.multiSelect)) {
      e.preventDefault();
      startDrag(e, pv, { mode: 'marquee', x0: x, y0: y, x1: x, y1: y, moved: false, additive: !!(e.shiftKey || V.multiSelect) });
      return;
    }
    if (V.selected) select(null, null);
    return;
  }
  e.preventDefault();
  const rot = effRot(entry, pv.meta);
  const tapOnly = ['note', 'stamp', 'text', 'image', 'sign', 'initials', 'date', 'check', 'cross', 'dot', 'marker'];
  if (tapOnly.includes(t)) { startDrag(e, pv, { mode: 'tap', x0: x, y0: y, rot }); return; }
  if (t === 'ink') { startDrag(e, pv, { mode: 'ink', pts: [x, y] }); return; }
  if (['highlight', 'underline', 'strike'].includes(t)) {
    const d = startDrag(e, pv, { mode: 'markup', x0: x, y0: y, x1: x, y1: y, lines: null });
    textLines(entry).then(l => { d.lines = l; }, unlessClosed());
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
  if (d.mode === 'move' || d.mode === 'resize') {
    d.orig = structuredClone(findObj(pv.key, d.id));
    if (d.mode === 'move' && V.selPage === pv.key && V.selIds?.size > 1 && V.selIds.has(d.id)) {
      d.multiOrig = new Map();
      for (const sid of V.selIds) { const so = findObj(pv.key, sid); if (so && !so.base && !so.carried && so.type !== 'markup') d.multiOrig.set(sid, structuredClone(so)); }
    }
    d.checkpointed = false;
  }
  return d;
}
function onMove(e, pv) {
  if (!drag || drag.pointer !== e.pointerId || drag.key !== pv.key) return;
  if (V.pinching) { cancelDrag(); return; }
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  const [x, y] = pv.toUser(e.clientX, e.clientY);
  const d = drag;
  if (d.mode === 'marquee') {
    d.x1 = x; d.y1 = y;
    if (!d.moved && Math.hypot(x - d.x0, y - d.y0) * V.zoom < 4) return;
    d.moved = true;
    const r = normRect([d.x0, d.y0, d.x1, d.y1]);
    V.preview = {
      key: pv.key,
      draw: (g) => {
        svgEl('path', { d: SH.toSvgD(SH.rectPath(r)), fill: accentColor(0.1), stroke: accentColor(), 'stroke-width': 1.25, 'stroke-dasharray': '5 3', 'vector-effect': 'non-scaling-stroke' }, g);
      },
    };
    redraw(pv.key); return;
  }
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
    V.preview = { key: pv.key, blend: t === 'highlight', draw: (g) => { for (const q of quads.quads) svgEl('path', { d: SH.toSvgD(SH.quadPolygon(q)), fill: c.color, 'fill-opacity': t === 'highlight' ? c.opacity : 0.25 }, g); } };
    redraw(pv.key); return;
  }
  if (d.mode === 'rect') {
    d.x1 = x; d.y1 = y;
    const t = V.tool;
    // the preview looks like the finished mark: its colour, or an edge on a photo page
    if (t === 'measure') {
      // the line being measured, with a live value once the photo has a scale
      const ent = S.pages.find(e => e.key === pv.key), img = Measure.photoAt(ent, (d.x0 + x) / 2, (d.y0 + y) / 2), sc = Measure.scaleOf(ent, img);
      const L = Math.hypot(x - d.x0, y - d.y0), txt = sc ? `≈ ${Measure.fmt(L * sc.k, sc.unit)} ${sc.unit}` : 'reference';
      V.preview = { key: pv.key, draw: (g) => {
        svgEl('path', { d: `M${d.x0} ${d.y0}L${x} ${y}`, stroke: '#1a1a1a', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }, g);
        svgEl('path', { d: `M${d.x0} ${d.y0}L${x} ${y}`, stroke: P.line.color, 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' }, g);
        const a = (d.rot || 0) * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), tg = svgEl('g', { transform: `matrix(${c} ${s} ${s} ${-c} ${(d.x0 + x) / 2 - 12 * s} ${(d.y0 + y) / 2 + 12 * c})` }, g);
        const tt = svgEl('text', { x: 0, y: 0, 'font-size': 11, 'font-weight': 700, 'text-anchor': 'middle', fill: '#fff', stroke: '#000', 'stroke-width': 3, 'paint-order': 'stroke', 'font-family': '"Arimo"', class: 'msr-live' }, tg); tt.textContent = txt;
      } };
      Measure.loupe(pv, x, y);
      redraw(pv.key); return;
    }
    const lineT = t === 'line' || t === 'arrow' || t === 'callout', pc = lineT ? P.line.color : P.shape.color, pw = lineT ? P.line.width : P.shape.width;
    const pedge = isPhotoPage(S.pages.find(e => e.key === pv.key)) ? edgeFor(pc) : null;
    V.preview = {
      key: pv.key, draw: (g) => {
        if (lineT) {
          const dd = SH.toSvgD([['M', d.x0, d.y0], ['L', x, y], ...(t === 'arrow' || t === 'callout' ? SH.arrowHead(d.x0, d.y0, x, y, pw) : [])]);
          if (pedge) svgEl('path', { d: dd, stroke: pedge, 'stroke-width': pw + 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
          svgEl('path', { d: dd, stroke: pc, 'stroke-width': pw, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
        } else {
          const r = normRect([d.x0, d.y0, x, y]);
          const path = t === 'ellipse' ? SH.ellipsePath(r) : SH.rectPath(r);
          if (pedge && (t === 'rect' || t === 'ellipse')) svgEl('path', { d: SH.toSvgD(path), stroke: pedge, 'stroke-width': pw + 2, fill: 'none' }, g);
          const st = t === 'rect' || t === 'ellipse' ? { stroke: pc, 'stroke-width': pw, fill: P.shape.fill || 'none' } : t === 'link' ? { fill: accentColor(0.08), stroke: accentColor(), 'stroke-width': 1, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke' } : t === 'whiteout' ? { fill: '#fff', stroke: accentColor(), 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' } : t === 'redact' ? { fill: 'url(#redact-hatch)', stroke: '#d42828', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' } : { fill: accentColor(.12), stroke: accentColor(), 'stroke-width': 1.5, 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke' };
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
      if (d.multiOrig?.size > 1) {
        const curMap = new Map();
        for (const [sid, orig] of d.multiOrig) { const so = findObj(pv.key, sid); if (so) { curMap.set(sid, structuredClone(so)); Object.assign(so, structuredClone(orig)); } }
        checkpoint();
        for (const [sid, cur] of curMap) { const so = findObj(pv.key, sid); if (so) Object.assign(so, cur); }
      } else {
        const cur = structuredClone(o); Object.assign(o, structuredClone(d.orig)); checkpoint(); Object.assign(o, cur);
      }
      d.checkpointed = true;
    }
    d.moved = true;
    if (d.mode === 'move' && d.multiOrig?.size > 1) {
      for (const [sid, orig] of d.multiOrig) {
        const so = findObj(pv.key, sid); if (!so) continue;
        const b = structuredClone(orig); translateObj(b, dx, dy); Object.assign(so, b);
      }
      redraw(pv.key); return;
    }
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
  if (d.mode === 'marquee') {
    if (!d.moved) {
      if (!d.additive && V.selected) select(null, null);
      else redraw(pv.key);
      return;
    }
    const r = normRect([d.x0, d.y0, d.x1, d.y1]);
    const hits = entry.objs.filter(o => !o.base && !o.carried && intersectRect(r, objBBox(o))).map(o => o.id);
    const ids = d.additive && V.selPage === pv.key && V.selIds?.size ? [...new Set([...V.selIds, ...hits])] : hits;
    if (!ids.length) { if (!d.additive) select(null, null); else redraw(pv.key); return; }
    if (ids.length === 1) { select(pv.key, ids[0]); return; }
    const prev = V.selPage;
    V.selPage = pv.key; V.selIds = new Set(ids); V.selected = ids[ids.length - 1];
    if (prev && prev !== pv.key) redraw(prev);
    redraw(pv.key);
    H.select?.(findObj(pv.key, V.selected), pv.key);
    return;
  }
  if (d.mode === 'move' || d.mode === 'resize') {
    if (d.moved) { emit('objs', pv.key); H.select?.(findObj(pv.key, d.id), pv.key); redraw(pv.key); return; }
    redraw(pv.key);
    const o = findObj(pv.key, d.id);
    if (o && d.editOnTap === 'text') H.openText?.(o, pv); // focus inside the tap's release: iPhone opens the keyboard
    else if (o && d.editOnTap === 'note') H.openNote?.(o, pv);
    else if (o && d.editOnTap === 'link' && (o.url || o.toKey)) H.objLink?.(pv, o);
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
    if (t === 'line' || t === 'arrow' || t === 'callout') {
      if (big) {
        const col = P.line.color;
        addObj(entry, { type: 'line', pts: [d.x0, d.y0, d.x1, d.y1], arrow: t !== 'line', color: col, width: P.line.width, opacity: P.line.opacity, ...(isPhotoPage(entry) ? { edge: edgeFor(col) } : {}) }, true);
        if (t === 'callout') {
          const tx = { type: 'text', text: '', family: 'sans', size: 12, bold: true, color: col, rot: d.rot || 0, rect: rectFromAnchor(d.x0, d.y0 + 14, 90, 18, d.rot || 0) };
          const placed = addObj(entry, tx, true);
          H.openText?.(placed, pv, true);
        }
      }
    } else if (t === 'rect' || t === 'ellipse') {
      if (big) addObj(entry, { type: 'shape', sub: t, rect: r, color: P.shape.color, fill: P.shape.fill, width: P.shape.width, opacity: P.shape.opacity, ...(isPhotoPage(entry) ? { edge: edgeFor(P.shape.color) } : {}) }, true);
    } else if (t === 'whiteout') { if (big) addObj(entry, { type: 'whiteout', rect: r, color: '#ffffff' }, true); }
    else if (t === 'redact') { if (big) addObj(entry, { type: 'redact', rect: r }, true); }
    // a link (2.48.0): enforce a real clickable rect (at least 24x18 pt) even on a horizontal drag or quick tap
    else if (t === 'link') {
      const rr = big ? r.slice() : [d.x0 - 60, d.y0 - 10, d.x0 + 60, d.y0 + 10];
      if (rr[2] - rr[0] < 24) { const mx = (rr[0] + rr[2]) / 2; rr[0] = mx - 12; rr[2] = mx + 12; }
      if (rr[3] - rr[1] < 18) { const my = (rr[1] + rr[3]) / 2; rr[1] = my - 9; rr[3] = my + 9; }
      const o = { type: 'link', rect: rr, url: '' }; addObj(entry, o, true); H.askLink?.(o, entry, true);
    }
    else if (t === 'crop') {
      const view = pv.meta.view;
      const c = intersectRect(r, view);
      if (c && big && (c[2] - c[0]) > 20 && (c[3] - c[1]) > 20) { checkpoint(); entry.crop = c; emit('crop', entry.key); }
    } else if (t.startsWith('f')) {
      const sub = { ftext: 'text', fmulti: 'multiline', fcheck: 'check', fdrop: 'dropdown', fsig: 'sig' }[t];
      let rr = r;
      if (!big) { const sz = { text: [160, 20], multiline: [220, 60], check: [14, 14], dropdown: [140, 20], sig: [180, 44] }[sub]; rr = rectFromAnchor(d.x0, d.y0, ...sz, d.rot || 0); }
      if (sub === 'check') { const s = Math.max(10, Math.min(rr[2] - rr[0], rr[3] - rr[1])); rr = [rr[0], rr[3] - s, rr[0] + s, rr[3]]; }
      const base = { text: 'Text', multiline: 'Notes', check: 'Check', dropdown: 'Choice', sig: 'Signature' }[sub];
      addObj(entry, { type: 'field', sub, rect: rr, ...(d.rot ? { rot: d.rot } : {}), name: nextFieldName(base), options: sub === 'dropdown' ? ['Option 1', 'Option 2'] : [] }, true);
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
  const o = { type: 'text', rect: [x, y, x + 1, y + 1], rot, text, family: props.family, size: props.size, color: props.color, bold: props.bold, italic: props.italic, ...(props.underline ? { underline: true } : {}) };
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
  if (t === 'text') { const o = addObj(entry, makeText(x, y, rot, P.text, '')); H.openText?.(o, pv, true); H.toolDone?.(); return; }
  if (t === 'date') { addObj(entry, makeText(x, y, rot, P.text, today())); H.toolDone?.(); return; }
  if (t === 'note') { const o = addObj(entry, { type: 'note', rect: rectFromAnchor(x, y, 20, 20, rot), rot, text: '', color: P.note.color }); H.openNote?.(o, pv, true); H.toolDone?.(); return; }
  if (t === 'marker') {
    const n = Math.max(0, ...entry.objs.filter(o => o.type === 'marker').map(o => o.n)) + 1;
    const d = P.marker.size || 22;
    addObj(entry, { type: 'marker', n, rect: centeredRect(x, y, d, d, rot), rot, color: P.marker.color, ...((P.marker.alpha ?? 1) < 1 ? { alpha: P.marker.alpha, ...(P.marker.alpha < 0.5 ? { ink: P.marker.color, edge: P.marker.color } : {}) } : {}) }, true); // (its fill strength, 2.46.7)
    return;
  }
  if (t === 'check' || t === 'cross' || t === 'dot') { addObj(entry, { type: 'mark', sub: t, rect: centeredRect(x, y, 14, 14, 0), ...(rot ? { rot } : {}), color: P.mark.color, width: P.mark.width }, true); return; }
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
      addObj(entry, { type: 'image', asset: a.id, rot, rect: [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], sig: t === 'image' ? undefined : t, ...(t !== 'image' && a.inkColor ? { drawnColor: a.inkColor } : {}) });
    } else {
      W = t === 'image' ? Math.min(220, a.w) : t === 'initials' ? 70 : 160; Hh = W / ar;
      addObj(entry, { type: 'image', asset: a.id, rot, rect: centeredRect(x, y, W, Hh, rot), sig: t === 'image' ? undefined : t, ...(t !== 'image' && a.inkColor ? { drawnColor: a.inkColor } : {}) });
    }
    H.afterPlace?.(t); H.toolDone?.();
  }
}
async function sigFieldAt(pv, x, y) {
  const inside = (r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
  const f = pv.entry.objs.find(o => o.type === 'field' && o.sub === 'sig' && inside(o.rect));
  if (f) return f.rect;
  const { pageAnnots } = await import('./state.js?v=3.12.0');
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
    const y0 = L.rect[1], y1 = L.rect[3];
    for (const [x0, x1] of lineSpans(L, c0, c1)) quads.push([x0, y1, x1, y1, x0, y0, x1, y0]);
    texts.push(L.str.slice(c0, c1));
  }
  return { quads, text: texts.join('\n') };
}
export { RESIZABLE, objBBox, frame, clamp, fitText };

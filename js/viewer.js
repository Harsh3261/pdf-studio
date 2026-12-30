// Page views: layout, lazy rendering, overlays (objects, search hits, selection, form widgets, text-edit boxes), zoom.
import { solid, easeMemory, memory, pdfjsLib, svgEl, el, clamp, debounce, frame, isIOS, isTouch, freeCanvas, isPhotoPage, accentColor } from './lib.js?v=3.14.0';
import { drawMarks } from './marks.js?v=3.14.0';
import { S, unlessClosed, pageMeta, viewport, pageAnnots, delKey, textLines, ocrLines, srcById, effRot } from './state.js?v=3.14.0';
import * as Calc from './formcalc.js?v=3.14.0';
import { drawObj, drawCovers, ensureDefs, objBBox, RESIZABLE, setHitPad, setPageBox, setSelectedId } from './objects.js?v=3.14.0';
const COARSE = window.matchMedia('(pointer:coarse)').matches;

export const V = {
  zoom: 1, fit: 'width', views: new Map(), scroller: null, pagesEl: null,
  tool: 'hand', selected: null, selPage: null, hits: [], hitIndex: -1, current: 0,
  showCropFull: false, textEditMode: false, hooks: {},
};
const DPR = () => Math.min(window.devicePixelRatio || 1, 3);
const MAX_PIX = isIOS || isTouch ? 8e6 : 14e6; // per page on screen; phones share a small canvas memory budget
// all the pages drawn at once (2.45.1): an iPhone stops drawing canvases past about 384 MB in all – the pages kept stay
// well under it (4 bytes a pixel)
const ALL_PIX = isIOS || isTouch ? 50e6 : 150e6;
function trimCanvases(keep) {
  const live = [...V.views.values()].filter(v => v.renderedScale && v.canvas?.width);
  let sum = live.reduce((s, v) => s + v.canvas.width * v.canvas.height, 0); if (sum <= ALL_PIX) return;
  const at = (v) => S.pages.findIndex(e => e.key === v.key), cur = V.current || 0;
  live.sort((a, b) => Math.abs(at(b) - cur) - Math.abs(at(a) - cur));
  for (const v of live) { if (sum <= ALL_PIX * 0.8) break; if (v === keep || v.visible) continue; sum -= v.canvas.width * v.canvas.height; v.release(); }
}
let io;
memory.ease = () => { for (const v of V.views.values()) if (!v.visible) { if (v.renderedScale) v.release(); } else if (v._fine) { freeCanvas(v._fine.c); v._fine = null; } };
const SAFARI = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);

// Edit text with the keys only (3.14.0): Tab goes to the page's lines, up and down move between them (on to the next page too), Enter opens one, and Escape in it comes back to the line after
let lineFrom = null;
const toLine = (b) => { for (const x of b.parentNode.children) if (x.tabIndex === 0) x.tabIndex = -1; b.tabIndex = 0; b.focus(); };
function lineKeys(e) {
  const b = e.target; if (!b.classList?.contains('tbox') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); lineFrom = { key: b.closest('.page').dataset.key, i: [...b.parentNode.children].indexOf(b) }; b.click(); return; }
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!by) return; e.preventDefault(); e.stopPropagation();
  const all = [...document.querySelectorAll('#pages .tbox[role="button"]')], n = all[all.indexOf(b) + by]; if (n) toLine(n);
}
class PageView {
  constructor(entry) {
    this.entry = entry; this.key = entry.key;
    this.el = el('div', { class: 'page', 'data-key': entry.key });
    this.canvas = el('canvas', { class: 'pcanvas' });
    this.selText = el('div', { class: 'sel-text' });
    this.svg = svgEl('svg', { class: 'ovl' }); ensureDefs(this.svg);
    this.g = svgEl('g', {}, this.svg);
    this.forms = el('div', { class: 'forms' });
    this.textBoxes = el('div', { class: 'tboxes', role: 'group', 'aria-label': 'Lines of text to edit' }); this.textBoxes.addEventListener('keydown', lineKeys);
    this.num = el('div', { class: 'pnum' });
    this.el.append(this.canvas, this.selText, this.svg, this.textBoxes, this.forms, this.num);
    this.vp = null; this.renderedScale = 0; this.task = null; this.visible = false; this.annots = null;
    // a form's boxes the scan's reading has no words for (a phone number, boxes still empty): tapped, they can be filled too (3.4.0)
    this.el.addEventListener('click', (e) => { if (!V.textEditMode || !this.vp || e.target.closest?.('.tbox, .tbox-ocr, .obj, .fw, .handle, .inl-ed, button')) return; const r = this.el.getBoundingClientRect(), [x, y] = this.vp.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top); V.hooks.editBoxes?.(this, x, y); });
  }
  // highlights, search hits and a watermark behind the text: in a layer of their own that is multiplied over the page as a whole – inside the overlay they were blended
  // with nothing but the overlay, and greyed the words under them (3.13.0). Made when needed.
  blendLayer() {
    if (!this.mul) { this.mul = svgEl('svg', { class: 'ovl-mul', 'aria-hidden': 'true' }); svgEl('g', {}, this.mul); this.svg.after(this.mul); }
    const g = this.mul.firstChild; if (!g.childNodes.length) { this.mul.setAttribute('viewBox', this.svg.getAttribute('viewBox') || ''); g.setAttribute('transform', this.g.getAttribute('transform') || ''); } return g;
  }
  async layout() {
    const meta = await pageMeta(this.entry).catch(unlessClosed(null)); if (!meta) return;
    this.meta = meta;
    this.vp = viewport(this.entry, meta, V.zoom, V.tool === 'crop');
    // A brand-new markup layer for every layout (zoom, pinch, double-tap, resize): Safari can keep painting SVG text at
    // its old place/scale when only the attributes change. Never while a finger is dragging on this page.
    if (V.dragging !== this.key) {
      const svg = svgEl('svg', { class: 'ovl' }); ensureDefs(svg); const g = svgEl('g', {}, svg);
      this.svg.replaceWith(svg); this.svg = svg; this.g = g; this.mul?.remove(); this.mul = null;
    }
    this.el.style.width = this.vp.width + 'px';
    this.el.style.height = this.vp.height + 'px';
    this.svg.setAttribute('width', this.vp.width); this.svg.setAttribute('height', this.vp.height);
    this.svg.setAttribute('viewBox', `0 0 ${this.vp.width} ${this.vp.height}`);
    this.g.setAttribute('transform', `matrix(${this.vp.transform.join(' ')})`);
    this.drawOverlay();
    if (this.visible) { this.render(); this.buildForms(); this.buildTextBoxes(); this.buildSelText(); }
  }
  toUser(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    const sx = this.vp.width / r.width, sy = this.vp.height / r.height; // during pinch the element is CSS-scaled
    return this.vp.convertToPdfPoint((clientX - r.left) * sx, (clientY - r.top) * sy);
  }
  vpRect(rect) { const r = this.vp.convertToViewportRectangle(rect); return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]; }
  async render(force, less = 1) {
    if (!this.vp) return;
    let scale = V.zoom * DPR() * less;
    const base = this.vp.width / V.zoom * this.vp.height / V.zoom;
    if (base * scale * scale > MAX_PIX) scale = Math.sqrt(MAX_PIX / base);
    if (!force && Math.abs(this.renderedScale - scale) < 0.01 && this.renderedKey === this.renderKey()) return;
    if (this.task) { try { this.task.cancel(); } catch { } this.task = null; }
    const vp = viewport(this.entry, this.meta, scale, V.tool === 'crop');
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const ctx = c.getContext('2d', (c.soft = this.marked) ? { willReadFrequently: true } : undefined);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    const key = this.renderKey();
    if (this.entry.src) {
      { const annots = await pageAnnots(this.entry), F = Object.keys(S.formValues).some(k => k.startsWith(this.entry.src + '|')) && srcById(this.entry.src) ? await Calc.formOf(srcById(this.entry.src)) : null; syncStorage(this.entry, annots, F); } // (at once before drawing: two copies of a page have the same comments, each its own deletions)
      this.task = this.meta.page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE_STORAGE });
      // a page still blank after a moment (a heavy scan: its picture layers take seconds to unpack) says so (2.41.4)
      const busyT = !this.renderedScale ? setTimeout(() => { if (this.renderedScale || this.el.querySelector(':scope > .page-busy')) return; this.el.append(el('div', { class: 'page-busy', role: 'status', text: 'Drawing this page… (a scanned page can take a few seconds)' })); }, 900) : 0;
      try { await this.task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') { clearTimeout(busyT); freeCanvas(c); return; } console.warn(e); }
      clearTimeout(busyT); this.el.querySelector(':scope > .page-busy')?.remove();
      this.task = null; this.renderCount = (this.renderCount || 0) + 1; // (colours read from the canvas are read again)
    }
    if (SAFARI && this.entry.src && !solid(c)) { freeCanvas(c); if (less > 0.5) { await easeMemory(); return this.render(true, less * 0.7); } console.warn('no memory to draw the page'); return; }
    c.className = 'pcanvas';
    if (V.dragging === this.key) { if (this._pending !== c) freeCanvas(this._pending); this._pending = c; this.renderedScale = scale; this.renderedKey = key; return; } // never swap the canvas under a finger
    const old = this.canvas; old.replaceWith(c); this.canvas = c; freeCanvas(old);
    this.renderedScale = scale; this.renderedKey = key;
    // (2.45.1) a page whose drawing ended after it was scrolled far away: let go at once (it was kept for good before –
    // fast scrolling through a long file piled them up past an iPhone's canvas memory); and the pages drawn stay within
    // a budget, the ones furthest from the page in view let go first
    if (this.near === false && !this.visible) { this.release(); return; }
    trimCanvases(this);
    if (this.entry.flowBlocks?.length) this.drawOverlay(); // (moved blocks are pictures of the page as now rendered)
    V.hooks.rendered?.(this);
  }
  // drawn, as the page now is (3.4.1)
  get drawn() { return !this.entry.src || !!(this.renderedScale && this.canvas?.width && this.renderedKey === this.renderKey()); }
  async whenDrawn(ms = 20000) { if (this.drawn && this.entry.src && !solid(this.canvas)) { await easeMemory(); await this.render(true, 0.8); } for (const t0 = Date.now(); !this.drawn && this.vp && Date.now() - t0 < ms;) { if (!this.task && !this.drawn) this.render(); await new Promise(r => setTimeout(r, 30)); } return this.drawn; }
  // a scan is read from a picture fine enough for its thin lines: the one on screen, or – small on a plain screen – one drawn aside
  get fine() { return !this.entry.src || !this.vp || this.canvas.width / (this.vp.width / this.vp.scale) >= 2.05 || this._fine?.key === this.renderedKey; }
  get sharp() { return this._fine && this._fine.key === this.renderedKey ? this._fine.c : null; }
  dropFine() { freeCanvas(this._fine?.c); this._fine = null; }
  async makeFine() {
    if (this.fine) return; const key = this.renderedKey; if (this._fining?.key === key) return this._fining.p;
    const p = (async () => {
      const pts = this.vp.width / this.vp.scale * this.vp.height / this.vp.scale, vp = viewport(this.entry, this.meta, Math.min(2.4, Math.sqrt(MAX_PIX / pts)), V.tool === 'crop'), c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      try { await this.meta.page.render({ canvasContext: g, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise; } catch { freeCanvas(c); return; }
      if (!solid(c)) { freeCanvas(c); await easeMemory(); return; }
      if (this.renderedKey !== key) { freeCanvas(c); return; } freeCanvas(this._fine?.c); this._fine = { key, c };
    })().finally(() => { this._fining = null; });
    this._fining = { key, p }; return p;
  }
  flushCanvas() { if (this._pending) { const old = this.canvas; old.replaceWith(this._pending); this.canvas = this._pending; this._pending = null; freeCanvas(old); } }
  renderKey() { return `${this.entry.src}:${this.entry.idx}:${this.entry.rot}:${(V.tool === 'crop' ? null : this.entry.crop)?.join(',')}`; }
  release() {
    if (this.task) { try { this.task.cancel(); } catch { } this.task = null; }
    const c = el('canvas', { class: 'pcanvas' }), old = this.canvas; old.replaceWith(c); this.canvas = c; freeCanvas(old);
    freeCanvas(this._pending); this._pending = null; freeCanvas(this._fine?.c); this._fine = null;
    try { this.meta?.page?.cleanup?.(); } catch { } // let pdf.js drop the page's decoded images too
    this.renderedScale = 0; this.forms.innerHTML = ''; this.textBoxes.innerHTML = '';
  }
  // Flow (2.41): a block moved by an edit above it (a table, a picture, a rule) is shown as the page's own picture of it,
  // taken from the rendered page: covered with the paper's colour where it was, drawn where it goes. Under every item.
  drawShifted() {
    let sg = this.shiftG;
    if (!sg || sg.parentNode !== this.svg) { sg = this.shiftG = svgEl('g', { class: 'flowshift', style: 'pointer-events:none' }); this.svg.insertBefore(sg, this.g); }
    sg.innerHTML = '';
    const blocks = this.entry.flowBlocks || []; if (!blocks.length || !this.canvas?.width) return;
    if (this._snapCanvas !== this.canvas) { this._snapCanvas = this.canvas; this._snaps = new Map(); }
    const cv = this.canvas, k = cv.width / this.vp.width;
    let paper = '#ffffff';
    try { const g = cv.getContext('2d', { willReadFrequently: true }), b0 = this.vpRect(blocks[0].box), px = g.getImageData(Math.max(0, Math.round((b0[0] - 3) * k)), Math.max(0, Math.round((b0[1] - 3) * k)), 1, 1).data; paper = `rgb(${px[0]},${px[1]},${px[2]})`; } catch { }
    // (a piece of a stretched table goes to its own place; a moved block or line by dx, dy; a paper item only covers)
    const parts = blocks.map(b => ({ b, old: this.vpRect(b.box), now: this.vpRect(b.to || [b.box[0] + (b.dx || 0), b.box[1] + (b.dy || 0), b.box[2] + (b.dx || 0), b.box[3] + (b.dy || 0)]) }));
    setPageBox(this.meta?.view);
    const pg = this.meta?.view ? this.vpRect(this.meta.view) : null, inPg = (r) => pg ? [Math.max(r[0], pg[0]), Math.max(r[1], pg[1]), Math.min(r[2], pg[2]), Math.min(r[3], pg[3])] : r; // (never past the page's edge)
    for (const { old, b } of parts) if (!b.piece) { const q = inPg([old[0] - 0.5, old[1] - 0.5, old[2] + 0.5, old[3] + 0.5]); if (q[2] > q[0] && q[3] > q[1]) svgEl('rect', { x: q[0], y: q[1], width: q[2] - q[0], height: q[3] - q[1], fill: paper }, sg); }
    // the covers of edits at their own place (over the old letters there), under the moved pictures
    { const hg = svgEl('g', { transform: `matrix(${this.vp.transform.join(' ')})` }, sg); drawCovers(this.entry.objs, hg, 'home'); }
    for (const { b, old, now } of parts) {
      if (b.paper) continue;
      const sameW = !b.to || Math.abs((now[2] - now[0]) - (old[2] - old[0])) < 0.01, sameH = !b.to || Math.abs((now[3] - now[1]) - (old[3] - old[1])) < 0.01, key = b.box.join(',') + sameW + sameH;
      let url = this._snaps.get(key);
      if (!url) {
        // (the thin band drawn longer: one row of dots of it, the one furthest from the line it lies beside – with the line's own edge in it the whole grown row turned grey, 3.14.0)
        const far = this.vp.convertToViewportPoint(b.box[0], b.box[3]), at = (i) => Math.abs(far[i] - old[i]) < 0.01 ? Math.floor(old[i] * k) : Math.ceil(old[i + 2] * k) - 1;
        const w = sameW ? Math.max(1, Math.round((old[2] - old[0] + 1) * k)) : 1, h = sameH ? Math.max(1, Math.round((old[3] - old[1] + 1) * k)) : 1, c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(cv, sameW ? Math.round((old[0] - 0.5) * k) : at(0), sameH ? Math.round((old[1] - 0.5) * k) : at(1), w, h, 0, 0, w, h);
        url = c.toDataURL('image/png'); freeCanvas(c); this._snaps.set(key, url);
      }
      // (on whole dots of the screen, 3.3.1: laid between two, its letters were smeared over both and looked grey)
      // (3.10.4 / 1.17.4: each way by itself – a column line drawn longer keeps its place across, and stays as dark as the rest of it)
      const dot = (a, d) => (Math.round((a - 0.5) * k) + Math.round(d * k)) / k, size = (a, b) => Math.max(1, Math.round((b - a + 1) * k)) / k;
      svgEl('image', { href: url, ...(sameW ? { x: dot(old[0], now[0] - old[0]), width: size(old[0], old[2]) } : { x: now[0] - 0.5, width: now[2] - now[0] + 1 }), ...(sameH ? { y: dot(old[1], now[1] - old[1]), height: size(old[1], old[3]) } : { y: now[1] - 0.5, height: now[3] - now[1] + 1 }), preserveAspectRatio: 'none', class: 'flow-block' }, sg);
      if (b.over && !b.piece) svgEl('rect', { x: now[0] - 2, y: now[1] - 2, width: now[2] - now[0] + 4, height: now[3] - now[1] + 4, fill: 'rgba(220,40,40,.06)', stroke: '#d42828', 'stroke-width': 1.5, 'stroke-dasharray': '5 3', class: 'flow-over' }, sg);
    }
    // a table redrawn in pieces: the edits in it that did not move cover their old letters again (the pieces were drawn
    // over their covers), and a table that no longer fits is outlined whole, with words
    const papers = blocks.filter(b => b.paper);
    if (papers.length) {
      const hg = svgEl('g', { transform: `matrix(${this.vp.transform.join(' ')})` }, sg);
      const inP = (o) => { const h = o.cover0 || o.cover; if (!h) return false; const c = [(h[0] + h[2]) / 2, (h[1] + h[3]) / 2]; return papers.some(b => c[0] > b.box[0] && c[0] < b.box[2] && c[1] > b.box[1] && c[1] < b.box[3]); };
      drawCovers(this.entry.objs.filter(o => o.type === 'textedit' && !o.cover0 && inP(o)), hg, 'all');
      for (const pb of papers) {
        const ps = parts.filter(x => x.b.piece && x.b.box[0] >= pb.box[0] - 0.01 && x.b.box[2] <= pb.box[2] + 0.01 && x.b.box[1] >= pb.box[1] - 0.01 && x.b.box[3] <= pb.box[3] + 0.01);
        if (!ps.some(x => x.b.over)) continue;
        const u = [Math.min(...ps.map(x => x.now[0])), Math.min(...ps.map(x => x.now[1])), Math.max(...ps.map(x => x.now[2])), Math.max(...ps.map(x => x.now[3]))];
        svgEl('rect', { x: u[0] - 2, y: u[1] - 2, width: u[2] - u[0] + 4, height: u[3] - u[1] + 4, fill: 'rgba(220,40,40,.06)', stroke: '#d42828', 'stroke-width': 1.5, 'stroke-dasharray': '5 3', class: 'flow-over' }, sg);
        const t = svgEl('text', { x: u[0], y: u[1] - 5, fill: '#b71c1c', 'font-size': 11, 'font-weight': 700, stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke', class: 'flow-over-label' }, sg); t.textContent = '⚠ the table no longer fits';
      }
    }
  }
  // Safari's engine blends nothing with a canvas it keeps on the graphics chip: the words under a highlight went pale. A page that has highlights lies on a plain bitmap there (Safari 18 and later, 3.14.0)
  get marked() { return SAFARI && this.entry.objs.some(o => o.sub === 'highlight'); }
  soften() {
    const c = this.canvas; if (!c?.width || c.soft || !this.renderedScale || V.dragging === this.key || !this.marked) return;
    const n = document.createElement('canvas'); n.width = c.width; n.height = c.height; n.getContext('2d', { willReadFrequently: true }).drawImage(c, 0, 0); n.soft = true; n.className = c.className; c.replaceWith(n); this.canvas = n; freeCanvas(c);
  }
  drawOverlay() {
    if (!this.vp) return; this.soften();
    // During a touch drag the element under the finger must stay in the document, or the browser stops sending
    // that finger's moves. Keep it as an invisible ghost and redraw everything else around it.
    const keep = V.keepEl && this.g.contains(V.keepEl) ? V.keepEl : null;
    if (keep) {
      let top = keep; while (top.parentNode !== this.g) top = top.parentNode;
      for (const c of [...this.g.childNodes]) if (c !== top) c.remove();
      top.style.opacity = '0';
    } else this.g.innerHTML = '';
    if (this.mul) this.mul.firstChild.innerHTML = ''; const blend = () => this.blendLayer();
    const idx = S.pages.indexOf(this.entry);
    this.num.textContent = idx + 1;
    // crop preview while the crop tool is active
    if (V.tool === 'crop' && this.entry.crop) {
      const v = this.meta.view, c = this.entry.crop;
      svgEl('path', { d: `M${v[0]} ${v[1]}H${v[2]}V${v[3]}H${v[0]}Z M${c[0]} ${c[1]}V${c[3]}H${c[2]}V${c[1]}Z`, fill: 'rgba(10,12,20,.55)', 'fill-rule': 'evenodd' }, this.g);
      svgEl('rect', { x: c[0], y: c[1], width: c[2] - c[0], height: c[3] - c[1], fill: 'none', stroke: accentColor(), 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '6 4' }, this.g);
    }
    setHitPad((COARSE ? 14 : 6) / V.zoom); setPageBox(this.meta?.view); setSelectedId(V.selPage === this.key ? V.selected : null);
    svgEl('g', { class: 'pads-end' }, this.g); // finger-sized padding of every item goes before this marker, under all items
    this.drawShifted();
    // a photo page's own photo first: the covers of words edited on it go over it (2.43.10: they went under it, and the
    // old words showed through the new ones)
    const baseO = this.entry.objs.filter(o => o.base); for (const o of baseO) drawObj(o, this.g, this.entry, new Set());
    const covered = drawCovers(this.entry.objs, this.g, this.entry.flowBlocks?.length ? 'shifted' : 'all');
    for (const o of this.entry.objs) if (!o.base) drawObj(o, this.g, this.entry, covered, blend);
    for (const a of this.foreign || []) {
      if (S.delAnnots[delKey(this.entry, a.id)]) continue;
      const c = a.color && a.color.length >= 3 ? `rgb(${a.color[0]},${a.color[1]},${a.color[2]})` : (a.subtype === 'Text' ? '#ffd400' : '#000'), r = a.rect;
      if (a.subtype === 'Text') {
        // the note icon (pdf.js keeps it 22 pt square at the top-left of its box)
        const x = r[0], y = r[3] - 20, gI = svgEl('g', { class: 'fx-note', 'pointer-events': 'none' }, this.g);
        svgEl('path', { d: `M${x + 1} ${y + 19}h18v-13h-9l-5 -4v4h-4z`, fill: c, stroke: '#5a4a00', 'stroke-width': 0.8 }, gI);
        for (const k of [0, 1, 2]) svgEl('path', { d: `M${x + 4} ${y + 15.5 - k * 3}h12`, stroke: '#5a4a00', 'stroke-width': 0.8 }, gI);
        if (a.contentsObj?.str) svgEl('title', {}, gI).textContent = a.contentsObj.str;
      } else {
        const w = a.borderStyle?.width || 1; // no border given: the PDF default is 1 pt (pdf.js then draws nothing)
        const h = w / 2, at = { fill: 'none', stroke: c, 'stroke-width': w, 'pointer-events': 'none', class: 'fx-shape' };
        if (a.subtype === 'Square') svgEl('rect', { x: r[0] + h, y: r[1] + h, width: r[2] - r[0] - w, height: r[3] - r[1] - w, ...at }, this.g);
        else svgEl('ellipse', { cx: (r[0] + r[2]) / 2, cy: (r[1] + r[3]) / 2, rx: (r[2] - r[0] - w) / 2, ry: (r[3] - r[1] - w) / 2, ...at }, this.g);
      }
    }
    drawMarks(this.g, this.entry, idx, this.meta, drawObj, blend); // header & footer, watermark (not selectable)
    // search hits
    for (let i = 0; i < V.hits.length; i++) {
      const h = V.hits[i]; if (h.key !== this.key) continue;
      for (const r of h.rects) svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], class: i === V.hitIndex ? 'hit-cur' : 'hit-any' }, blend());
    }
    // Find form fields: proposals, outlined until kept or dropped
    for (const q of V.proposals || []) {
      if (q.key !== this.key) continue;
      const r = q.rect;
      svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], class: 'ff-prop' + (q.on ? ' on' : '') + (q.id === V.propCur ? ' cur' : ''), 'vector-effect': 'non-scaling-stroke' }, this.g);
    }
    if (V.preview && V.preview.key === this.key) V.preview.draw(V.preview.blend ? blend() : this.g);
    // selection (single or Shift+click multi-select)
    if (V.selected && V.selPage === this.key) {
      const ids = V.selIds?.size > 1 ? [...V.selIds] : [V.selected];
      const multi = ids.length > 1;
      for (const sid of ids) {
        const o = this.entry.objs.find(x => x.id === sid);
        if (!o) continue;
        const b = objBBox(o), pad = 3 / V.zoom;
        svgEl('rect', { x: b[0] - pad, y: b[1] - pad, width: b[2] - b[0] + 2 * pad, height: b[3] - b[1] + 2 * pad, class: 'sel-box', 'vector-effect': 'non-scaling-stroke' }, this.g);
        if (!multi && RESIZABLE.has(o.type)) {
          const hs = (COARSE ? 24 : 11) / V.zoom, r = o.rect;
          // handles sit just OUTSIDE the corners, so the whole item stays a move target (small items included)
          const out = hs * 0.45;
          [[0, 1], [2, 1], [0, 3], [2, 3]].forEach(([xi, yi]) => {
            const cx = r[xi] + (xi === 0 ? -out : out), cy = r[yi] + (yi === 1 ? -out : out);
            svgEl('rect', { x: cx - hs / 2, y: cy - hs / 2, width: hs, height: hs, rx: hs * 0.25, class: 'handle', 'data-h': `${xi}${yi}`, 'vector-effect': 'non-scaling-stroke' }, this.g);
            // what you see is a small dot on the corner; the grab area around it stays finger-sized (and see-through)
            svgEl('circle', { cx: r[xi], cy: r[yi], r: (COARSE ? 5.5 : 4.5) / V.zoom, class: 'handle-dot', 'vector-effect': 'non-scaling-stroke' }, this.g);
          });
        }
        if (!multi && o.type === 'line') {
          const hs = (COARSE ? 24 : 11) / V.zoom;
          [0, 2].forEach(i => { svgEl('rect', { x: o.pts[i] - hs / 2, y: o.pts[i + 1] - hs / 2, width: hs, height: hs, class: 'handle', 'data-h': 'p' + i, 'vector-effect': 'non-scaling-stroke' }, this.g); svgEl('circle', { cx: o.pts[i], cy: o.pts[i + 1], r: (COARSE ? 5.5 : 4.5) / V.zoom, class: 'handle-dot', 'vector-effect': 'non-scaling-stroke' }, this.g); });
        }
      }
    }
    if (this.mul && !this.mul.firstChild.childNodes.length) { this.mul.remove(); this.mul = null; }
  }
  async buildForms() {
    const gen = (this._formsGen = (this._formsGen || 0) + 1);
    this.forms.innerHTML = '';
    if (!this.vp) return;
    const interactive = ['hand', 'select', 'fill'].includes(V.tool);
    this.forms.classList.toggle('off', !interactive);
    this.forms.classList.toggle('hand', V.tool === 'hand' || V.tool === 'select'); // links follow in Pan and Select modes (drawing tools work over them)
    const annots = this.entry.src ? await pageAnnots(this.entry) : [];
    if (gen !== this._formsGen || !this.vp) return;
    const src = this.entry.src;
    this.forms.innerHTML = '';
    // other apps' sticky notes, boxes and ellipses saved without a look of their own: pdf.js leaves them to an HTML
    // layer (or draws nothing), so they are drawn with the page's overlay instead
    const foreign = annots.filter(a => !a.hasAppearance && !a.hidden && !a.noView && !a.inReplyTo && !((a.annotationFlags || 0) & (2 | 32)) && ['Text', 'Square', 'Circle'].includes(a.subtype) && a.rect); // (an answer to a note has no icon of its own, 3.13.0)
    if (foreign.length || this.foreign?.length) { this.foreign = foreign; this.drawOverlay(); }
    this.forms.classList.toggle('off', !['hand', 'select', 'fill'].includes(V.tool));
    this.forms.classList.toggle('hand', V.tool === 'hand' || V.tool === 'select');
    for (const a of annots) {
      if (a.subtype === 'Link' && !a.hidden && (a.url || a.unsafeUrl || a.dest != null || a.action)) {
        const [x1, y1, x2, y2] = this.vpRect(a.rect), url = a.url || a.unsafeUrl;
        const ln = el('a', { class: 'fw lnk', href: url || '#', 'aria-label': url ? `Link: ${url}` : 'Link to another place in the document', style: `left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px` });
        ln.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); V.hooks.link?.(this, a); });
        this.forms.append(ln); continue;
      }
      if (a.subtype !== 'Widget' || !a.fieldType || a.hidden) continue;
      if (a.fieldType === 'Btn' && a.pushButton) continue;
      const [x1, y1, x2, y2] = this.vpRect(a.rect);
      const key = src + '|' + a.fieldName;
      const box = el('div', { class: 'fw', style: `left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px` });
      const h = y2 - y1;
      if (a.readOnly) { box.classList.add('ro'); this.forms.append(box); continue; }
      if (a.fieldType === 'Tx') {
        const val = key in S.formValues ? S.formValues[key] : (a.fieldValue ?? '');
        const multi = a.multiLine || h > 36 * V.zoom;
        const inp = el(multi ? 'textarea' : 'input', { class: 'fw-in', 'aria-label': a.alternativeText || a.fieldName, 'data-field': a.fieldName, maxlength: a.maxLen || undefined, spellcheck: 'false', ...(a.password && !multi ? { type: 'password', autocomplete: 'off' } : {}) });
        inp.value = val;
        inp.style.fontSize = Math.max(8, Math.min(h * (multi ? 0.35 : 0.7), (a.textSize || 11) * V.zoom * (a.textSize ? 1 : 1))) + 'px';
        inp.addEventListener('focus', () => V.hooks.fieldFocus?.(inp, key));
        inp.addEventListener('input', () => V.hooks.fieldInput?.(key, inp.value));
        inp.addEventListener('blur', () => V.hooks.fieldBlur?.(this, key));
        box.append(inp);
      } else if (a.fieldType === 'Btn' && (a.checkBox || a.radioButton)) {
        const b = el('button', { class: 'fw-btn', type: 'button', 'aria-label': a.alternativeText || a.fieldName });
        b.addEventListener('click', () => V.hooks.fieldToggle?.(this, a, key));
        box.append(b);
      } else if (a.fieldType === 'Ch') {
        const cur = key in S.formValues ? S.formValues[key] : a.fieldValue;
        const curV = Array.isArray(cur) ? cur[0] : cur, O = a.options || [];
        if (a.combo && (a.fieldFlags || 0) & (1 << 18)) { // own words allowed, the list as help (3.13.0)
          const id = `fw-${this.key}-${a.id}`, inp = el('input', { class: 'fw-in', 'aria-label': a.alternativeText || a.fieldName, 'data-field': a.fieldName, list: id, spellcheck: 'false', autocomplete: 'off' });
          inp.value = O.find(o => o.exportValue === curV)?.displayValue ?? curV ?? ''; inp.style.fontSize = Math.max(8, Math.min(h * 0.7, (a.textSize || 11) * V.zoom)) + 'px';
          inp.addEventListener('focus', () => V.hooks.fieldFocus?.(inp, key)); inp.addEventListener('input', () => V.hooks.fieldInput?.(key, O.find(o => o.displayValue === inp.value)?.exportValue ?? inp.value)); inp.addEventListener('blur', () => V.hooks.fieldBlur?.(this, key));
          box.append(inp, el('datalist', { id }, ...O.map(o => el('option', { value: o.displayValue })))); this.forms.append(box); continue;
        }
        const many = !!a.multiSelect, has = new Set([].concat(cur ?? []));
        const sel = el('select', { class: 'fw-sel' + (many ? ' many' : ''), 'aria-label': a.alternativeText || a.fieldName, 'data-field': a.fieldName, ...(many ? { multiple: '' } : {}) });
        if (!many && !O.some(o => o.exportValue === curV)) sel.append(el('option', { value: '', text: '' }));
        for (const o of O) { const op = el('option', { value: o.exportValue, text: o.displayValue }); if (many ? has.has(o.exportValue) : o.exportValue === curV) op.selected = true; sel.append(op); }
        sel.addEventListener('change', () => V.hooks.fieldChoice?.(this, key, many ? [...sel.selectedOptions].map(o => o.value) : sel.value));
        box.append(sel);
      } else if (a.fieldType === 'Sig') {
        const b = el('button', { class: 'fw-sig', type: 'button', text: 'Sign here' });
        b.addEventListener('click', () => V.hooks.sigField?.(this, a.rect));
        box.append(b);
      } else continue;
      this.forms.append(box);
    }
    // in-session links drawn before saving: clickable in Pan mode just like saved PDF links (Edit/Select edits the box)
    for (const o of this.entry.objs || []) {
      if (o.type !== 'link' || !o.rect || (!o.url && !o.toKey)) continue;
      const [x1, y1, x2, y2] = this.vpRect(o.rect);
      const ln = el('a', { class: 'fw lnk', 'data-obj-link': o.id, href: o.url || '#', 'aria-label': o.url ? `Link: ${o.url}` : 'Link to another place in the document', style: `left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px` });
      ln.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); V.hooks.objLink?.(this, o); });
      this.forms.append(ln);
    }
  }
  async buildTextBoxes(keep) { // (keep: the page has not moved – the places to tap stay until the new ones are there, 3.7.1: for a second or more a tap on a line did nothing)
    const turn = this._tbTurn = (this._tbTurn || 0) + 1; if (!keep || !V.textEditMode) this.textBoxes.innerHTML = '';
    if (!V.textEditMode || !this.vp) return;
    // a scan or photo page: its OCR words make the lines (or it offers to read them first)
    let lines = this.entry.src ? await textLines(this.entry).catch(unlessClosed([])) : [];
    if (!lines.length && this.entry.ocr?.words?.length) lines = ocrLines(this.entry);
    if (turn !== this._tbTurn || !V.textEditMode) return; // (asked for again meanwhile: that one does it)
    this.textBoxes.innerHTML = '';
    if (!lines.length && !this.entry.ocr?.words?.length && (isPhotoPage(this.entry) || (this.entry.src && (await V.hooks.isPicture?.(this.entry))))) {
      const b = el('button', { type: 'button', class: 'tbox-ocr btn small', 'data-act': 'edit-scan-ocr', text: 'Read the text on this page to edit it' });
      b.addEventListener('click', (e) => { e.stopPropagation(); V.hooks.readPageText?.(this); });
      this.textBoxes.append(b); return;
    }
    this.lines = lines; // (Flow reads the page's lines in the tap itself)
    const edited = new Set(this.entry.objs.filter(o => o.type === 'textedit').flatMap(o => o.lineIds || [o.lineId]));
    const fdy = this.entry.flowLineDy || new Map();
    for (const L of lines) {
      if (edited.has(L.id) || L.angle % 90 !== 0) continue;
      const dd = fdy.get(L.id) || 0, dx = this.entry.flowLineDx?.get(L.id) || 0, [x1, y1, x2, y2] = this.vpRect(dd || dx ? [L.rect[0] + dx, L.rect[1] + dd, L.rect[2] + dx, L.rect[3] + dd] : L.rect);
      const b = el('div', { class: 'tbox', style: `left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px`, title: 'Edit this line', role: 'button', tabindex: this.textBoxes.childElementCount ? '-1' : '0', 'aria-label': 'Edit: ' + String(L.str || '').trim().slice(0, 160) });
      b.addEventListener('click', (e) => { e.stopPropagation(); V.hooks.editLine?.(this, L); });
      this.textBoxes.append(b);
    }
    if (lineFrom?.key === this.entry.key && document.activeElement === document.body && !S.editingId) { const L = this.textBoxes.children; if (L.length) toLine(L[Math.min(lineFrom.i, L.length - 1)]); lineFrom = null; }
    V.hooks.findBoxes?.(this);
    V.hooks.warmFonts?.(this, lines); // get the PDF's own fonts ready, so a tap can retype in them at once
  }
  async buildSelText() {
    const gen = (this._selGen = (this._selGen || 0) + 1);
    const active = V.tool === 'hand' && this.visible && !!this.vp;
    this.selText.classList.toggle('on', active);
    if (!active) { this.selText.innerHTML = ''; return; }
    let lines = this.entry.src ? await textLines(this.entry).catch(() => []) : [];
    if (!lines.length && this.entry.ocr?.words?.length) lines = ocrLines(this.entry);
    if (gen !== this._selGen || V.tool !== 'hand' || !this.visible || !this.vp) return;
    const frag = document.createDocumentFragment();
    for (const L of lines) {
      if (!L.str || !L.str.trim() || L.angle % 90 !== 0) continue;
      const [x1, y1, x2, y2] = this.vpRect(L.rect);
      const w = Math.max(1, x2 - x1), h = Math.max(1, y2 - y1);
      const sp = el('span', { text: L.str + '\n', style: `left:${x1}px;top:${y1}px;width:${w}px;height:${h}px;font-size:${Math.max(6, h * 0.86)}px;line-height:${h}px` });
      frag.append(sp);
    }
    this.selText.replaceChildren(frag);
  }
}

// Push current form values / deleted-annotation flags into pdf.js storage so the canvas reflects them.
const touched = new Map(); // srcId -> Set(ids)
export const boxOn = (a, key) => { if (!(key in S.formValues)) return !!a.fieldValue && a.fieldValue !== 'Off' && a.fieldValue === a.exportValue; const v = S.formValues[key]; return v === true || (!!v && v === a.exportValue); };
function syncStorage(entry, annots, F) {
  const src = srcById(entry.src); if (!src) return;
  const st = src.pdf.annotationStorage;
  const t = touched.get(src.id) || new Set(); touched.set(src.id, t);
  for (const a of annots) {
    if (a.subtype === 'Widget' && a.fieldType) {
      const key = src.id + '|' + a.fieldName;
      const has = key in S.formValues;
      if (!has && !t.has(a.id)) continue;
      t.add(a.id);
      const v = S.formValues[key];
      if (a.fieldType === 'Tx') { const t = has ? v : (a.fieldValue ?? ''), seen = a.password ? '*'.repeat(String(t).length) : Calc.shown(F, a.fieldName, t); st.setValue(a.id, { value: t, ...(seen !== t ? { formattedValue: seen } : {}) }); }
      else if (a.checkBox) st.setValue(a.id, { value: boxOn(a, key) });
      else if (a.radioButton) st.setValue(a.id, { value: has ? v === a.buttonValue : a.fieldValue === a.buttonValue });
      else if (a.fieldType === 'Ch') st.setValue(a.id, { value: has ? v : a.fieldValue });
    } else {
      const del = !!S.delAnnots[delKey(entry, a.id)];
      if (del || t.has(a.id)) { t.add(a.id); st.setValue(a.id, { noView: del }); }
    }
  }
}

// the boxes to type in show what the form holds now: a field that is on two pages, a total worked out (3.13.0)
export function showValues(srcId) {
  for (const pv of V.views.values()) if (pv.entry.src === srcId) for (const x of pv.forms.querySelectorAll('[data-field]')) {
    const key = srcId + '|' + x.dataset.field; if (x === document.activeElement || !(key in S.formValues)) continue; const v = S.formValues[key];
    if (x.multiple) { const on = new Set([].concat(v ?? [])); for (const o of x.options) o.selected = on.has(o.value); } else if (!x.list) x.value = v; // (own words with a list: drawn anew with the page)
  }
}
// Pages come into reach (on screen, or a screen above and below): the ones on screen are drawn first, the others one after the other
// behind them (3.7.0: all at once, the page looked at waited for five nobody saw)
const want = new Set(); let turns = 0, cost = 0, at = [0, 0], fastTill = 0, wake = 0; // (cost: how long a page of this file takes to draw, ms)
function moving() { const t = performance.now(), y = V.scroller.scrollTop; if (t - at[0] > 100) { if (t - at[0] < 400 && Math.abs(y - at[1]) > V.scroller.clientHeight * 1.2 || Math.abs(y - at[1]) > V.scroller.clientHeight * 4) fastTill = t + 160; at = [t, y]; } }
const show = (pv) => { const p = pv.render(); pv.buildForms(); pv.buildTextBoxes(); pv.buildSelText(); return p; };
function inTurn() {
  if (!want.size) return;
  // (flung past pages that take long to draw – scans: the ones flown over would all be unpacked first, and the one it stops at came ten seconds later)
  if (cost > 110) { const left = fastTill - performance.now(); if (left > 0) { clearTimeout(wake); wake = setTimeout(inTurn, left + 10); return; } }
  const s = V.scroller.getBoundingClientRect(), far = (pv) => { const r = pv.el.getBoundingClientRect(); return r.top >= s.bottom ? r.top - s.bottom + 1 : r.bottom <= s.top ? (s.top - r.bottom + 1) * 1.6 : 0; };
  const go = (pv) => { want.delete(pv); turns++; const t = performance.now(); Promise.resolve(show(pv)).catch(() => { }).finally(() => { if (pv.renderedScale) cost = cost ? cost * 0.7 + (performance.now() - t) * 0.3 : performance.now() - t; turns--; inTurn(); }); };
  const all = [...want].filter(pv => V.views.get(pv.key) === pv).map(pv => [pv, far(pv)]).sort((a, b) => a[1] - b[1]); want.clear(); for (const [pv] of all) want.add(pv);
  for (const [pv, d] of all) if (!d) go(pv);
  const first = all.find(([pv, d]) => d && want.has(pv)); if (first && !turns) go(first[0]);
}

// ---------- page list ----------
export function initViewer(scroller, pagesEl) {
  V.scroller = scroller; V.pagesEl = pagesEl;
  io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      const pv = V.views.get(e.target.dataset.key); if (!pv) continue;
      pv.visible = e.isIntersecting;
      if (e.isIntersecting) want.add(pv);
      else { pv.selText.innerHTML = ''; want.delete(pv); if (pv.task && !pv.renderedScale) { try { pv.task.cancel(); } catch { } pv.task = null; } } // (scrolled past before it was drawn: not drawn any more)
    }
    inTurn();
  }, { root: scroller, rootMargin: '120% 0px' });
  const far = new IntersectionObserver((ents) => {
    for (const e of ents) { const pv = V.views.get(e.target.dataset.key); if (!pv) continue; pv.near = e.isIntersecting; if (!e.isIntersecting && pv.renderedScale) pv.release(); }
  }, { root: scroller, rootMargin: '400% 0px' });
  V._far = far;
  scroller.addEventListener('scroll', moving, { passive: true }); scroller.addEventListener('scroll', debounce(updateCurrent, 60), { passive: true });
  initPinch(scroller);
}
export async function syncPages() {
  const keep = new Set(S.pages.map(p => p.key));
  for (const [k, pv] of V.views) if (!keep.has(k)) { io.unobserve(pv.el); V._far.unobserve(pv.el); pv.el.remove(); V.views.delete(k); }
  const frag = [], fresh = [];
  for (const e of S.pages) {
    let pv = V.views.get(e.key);
    if (!pv) { pv = new PageView(e); V.views.set(e.key, pv); V.hooks.viewCreated?.(pv); fresh.push(pv); } // every page gets its input handlers here, however it was created
    pv.entry = e; frag.push(pv.el);
  }
  // reorder DOM to match
  let prev = null;
  for (const n of frag) { if ((prev ? prev.nextSibling : V.pagesEl.firstChild) !== n) V.pagesEl.insertBefore(n, prev ? prev.nextSibling : V.pagesEl.firstChild); prev = n; }
  await layoutAll();
  // watched for being in view only once laid out (2.46.3): watched before, every new page was still 0 px tall, so all of
  // them were "in view" – a 200-page file drew some 90 full-size pages on opening, about 2 of them on screen
  for (const pv of fresh) if (V.views.get(pv.key) === pv) { io.observe(pv.el); V._far.observe(pv.el); }
}
export async function layoutAll() {
  // fit width/page from the WIDEST page (every page fits), not the first one: a cropped or small first page used to blow
  // the zoom up so the other pages overflowed the screen and the cropped page sat half off to the side
  if (V.fit && S.pages.length) {
    const pages = S.pages, metas = await Promise.all(pages.map(e => pageMeta(e))).catch(unlessClosed(null)); if (!metas) return;
    const pad = window.innerWidth < 640 ? 16 : 24;
    const W = Math.max(120, Math.min(V.scroller.clientWidth || window.innerWidth, window.innerWidth) - pad);
    const H = Math.max(120, (V.scroller.clientHeight || window.innerHeight) - 24);
    let z = Infinity;
    pages.forEach((e, i) => { const vp = viewport(e, metas[i], 1, V.tool === 'crop'); z = Math.min(z, V.fit === 'page' ? Math.min(W / vp.width, H / vp.height) : W / vp.width); });
    if (V.fit === 'width' && window.innerWidth >= 900) z = Math.min(z, 1.5);
    if (isFinite(z)) V.zoom = clamp(z, 0.1, 8);
    if (V.fit === 'width' && V.scroller) V.scroller.scrollLeft = 0;
  }
  for (const e of S.pages) { const pv = V.views.get(e.key); if (pv) await pv.layout(); }
  V.hooks.laidOut?.(); // zoom indicator etc. always match what is on screen
}
export function viewFor(key) { return V.views.get(key); }
export function redraw(key) { const pv = V.views.get(key); if (pv) pv.drawOverlay(); }
export function redrawAll() { for (const pv of V.views.values()) pv.drawOverlay(); }
export function rerender(key) { const pv = V.views.get(key); if (pv && pv.visible) pv.render(true); }
export function rebuildLayers() { for (const pv of V.views.values()) if (pv.visible) { pv.buildForms(); pv.buildTextBoxes(); pv.buildSelText(); } else { pv.selText.innerHTML = ''; } }

// Find the page point under a scroller-relative position, so zooming keeps it fixed.
function anchorAt(ax, ay) {
  const r = V.scroller.getBoundingClientRect(), cx = r.left + ax, cy = r.top + ay;
  let best = null, bd = Infinity;
  for (const e of S.pages) {
    const pv = V.views.get(e.key); if (!pv?.vp) continue;
    const b = pv.el.getBoundingClientRect();
    const d = cy < b.top ? b.top - cy : cy > b.bottom ? cy - b.bottom : 0;
    if (d < bd) { bd = d; best = pv; if (!d) break; }
  }
  return best ? { pv: best, u: best.toUser(cx, cy) } : null;
}
function restoreAnchor(an, ax, ay) {
  if (!an?.pv?.vp || !V.views.has(an.pv.key)) return;
  // put the page point that was under the fingers/centre back under them: measured on screen, so page centring and
  // container padding can't skew it
  const [vx, vy] = an.pv.vp.convertToViewportPoint(an.u[0], an.u[1]);
  const sr = V.scroller.getBoundingClientRect(), pr = an.pv.el.getBoundingClientRect();
  V.scroller.scrollLeft += (pr.left + vx) - (sr.left + ax);
  V.scroller.scrollTop += (pr.top + vy) - (sr.top + ay);
}
// Zooms run one at a time: a fast burst (trackpad pinch, ctrl+wheel, quick taps on +) used to start overlapping
// layouts whose anchor corrections fought each other, so the point under the fingers drifted.
// z may be a function of the zoom reached so far (z => z * 1.25), so queued steps compound correctly.
let zoomChain = Promise.resolve();
export function setZoom(z, fit = null, anchor) {
  const run = zoomChain.then(() => zoomNow(z, fit, anchor));
  zoomChain = run.catch(() => { });
  return run;
}
let lastAn = null;
async function zoomNow(z, fit, anchor) {
  const sc = V.scroller;
  const ax = anchor ? anchor.x : sc.clientWidth / 2, ay = anchor ? anchor.y : sc.clientHeight / 2;
  let an = anchorAt(ax, ay);
  // steps of one gesture (wheel/trackpad pinch, repeated +): keep the exact page point from the first step instead of
  // re-reading it from a scroll position the browser has rounded — otherwise the rounding adds up step after step
  const l = lastAn;
  if (l && performance.now() - l.t < 700 && Math.abs(l.ax - ax) < 2 && Math.abs(l.ay - ay) < 2 && an && l.an.pv === an.pv
    && Math.abs(sc.scrollLeft - l.sl) < 1.5 && Math.abs(sc.scrollTop - l.st) < 1.5) an = l.an;
  V.fit = fit;
  if (!fit) V.zoom = clamp(typeof z === 'function' ? z(V.zoom) : z, 0.1, 8);
  await layoutAll();
  restoreAnchor(an, ax, ay);
  lastAn = an ? { an, ax, ay, sl: sc.scrollLeft, st: sc.scrollTop, t: performance.now() } : null;
  V.hooks.zoomed?.();
}
export function scrollToPage(i, userRect) {
  const e = S.pages[i]; if (!e) return;
  const pv = V.views.get(e.key); if (!pv) return;
  let top = pv.el.offsetTop - 12, left = null;
  if (userRect && pv.vp) { const r = pv.vpRect(userRect); top = pv.el.offsetTop + r[1] - Math.min(V.scroller.clientHeight / 3, 90); left = pv.el.offsetLeft + r[0] - 40; }
  V.scroller.scrollTo({ top, left: left ?? V.scroller.scrollLeft, behavior: 'auto' });
  V.current = i; V.hooks.pageChanged?.(i);
}
function updateCurrent() {
  const sc = V.scroller, mid = sc.scrollTop + sc.clientHeight / 2;
  let best = 0;
  for (let i = 0; i < S.pages.length; i++) { const pv = V.views.get(S.pages[i].key); if (pv && pv.el.offsetTop <= mid) best = i; else break; }
  if (best !== V.current) { V.current = best; V.hooks.pageChanged?.(best); }
}

// ---------- pinch & ctrl-wheel zoom ----------
// Touch events (not pointer events): Safari cancels pointer streams once it starts scrolling, which kills a pinch.
let wheelZoom = null;
function initPinch(sc) {
  let st = null;
  const mid = (t, r) => [(t[0].clientX + t[1].clientX) / 2 - r.left, (t[0].clientY + t[1].clientY) / 2 - r.top];
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
  sc.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    e.preventDefault();
    const r = sc.getBoundingClientRect(); const [mx, my] = mid(e.touches, r);
    st = { d: dist(e.touches), mx, my, cx: mx, cy: my, z: V.zoom, scale: 1, an: anchorAt(mx, my) };
    V.pinching = true; V.hooks.pinchStart?.();
    V.pagesEl.style.transformOrigin = `${sc.scrollLeft + mx}px ${sc.scrollTop + my}px`;
  }, { passive: false });
  sc.addEventListener('touchmove', (e) => {
    if (!st) return;
    e.preventDefault();
    if (e.touches.length < 2) return;
    const r = sc.getBoundingClientRect(); [st.cx, st.cy] = mid(e.touches, r);
    st.scale = clamp(dist(e.touches) / st.d, 0.1 / st.z, 8 / st.z);
    V.pagesEl.style.transform = `translate(${st.cx - st.mx}px, ${st.cy - st.my}px) scale(${st.scale})`;
  }, { passive: false });
  const end = async (e) => {
    if (!st || e.touches.length >= 2) return;
    const s0 = st; st = null;
    V.pagesEl.style.transform = ''; V.pagesEl.style.transformOrigin = '';
    await zoomChain; // let any queued zoom finish first, then apply this pinch from where it started
    if (Math.abs(s0.scale - 1) > 0.02) { V.fit = null; V.zoom = clamp(s0.z * s0.scale, 0.1, 8); await layoutAll(); V.hooks.zoomed?.(); }
    restoreAnchor(s0.an, s0.cx, s0.cy);
    setTimeout(() => { V.pinching = false; }, 80);
  };
  sc.addEventListener('touchend', end); sc.addEventListener('touchcancel', end);
  sc.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = sc.getBoundingClientRect();
    // fold a burst of wheel events into the zoom already waiting, so they apply as one step at the latest pointer
    const f = Math.exp(-e.deltaY * 0.0025), at = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (wheelZoom) { wheelZoom.f *= f; Object.assign(wheelZoom.at, at); return; } // the queued step reads the latest pointer
    wheelZoom = { f, at };
    setZoom((z) => { const w = wheelZoom; wheelZoom = null; return z * w.f; }, null, at);
  }, { passive: false });
  // stop iOS Safari from zooming the whole app (we zoom the pages ourselves)
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
export { PageView };
export const isUprightRot = (entry, meta) => effRot(entry, meta);
export const frameOf = frame;

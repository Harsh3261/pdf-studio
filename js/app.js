// App shell: tabs, tools, property bar, file handling, shortcuts, keyboard-safe layout.
import { $, $$, el, readFile, loadImage, uid, debounce, frame, rectFromAnchor, baseName } from './lib.js';
import { S, addSource, newEntry, onChange, emit, checkpoint, undo, redo, canUndo, canRedo, clearHistory, pageMeta, effRot, effView, FAMILIES, srcById, resetCaches, textBoxSize } from './state.js';
import { V, initViewer, syncPages, setZoom, scrollToPage, redraw, redrawAll, rerender, rebuildLayers, viewFor, layoutAll } from './viewer.js';
import { attachPage, DRAW_TOOLS, P, saveProps, propKey, H, select, deleteSelected, duplicateSelected, findObj, placeAt, cancelDrag, addObj } from './tools.js';
import { fitText, TYPE_LABEL } from './objects.js';
import { icon } from './icons.js';
import { toast, busy, modal, closeSheet, sheetOpen, swatches, range, promptText } from './ui.js';
import * as Panels from './panels.js';

const TABS = [
  { id: 'view', label: 'View', icon: 'view', def: 'hand', tools: [['hand', 'Pan', 'hand'], ['@search', 'Search', 'search'], ['@organize', 'Pages', 'grid'], ['@comments', 'Comments', 'list'], ['@fitw', 'Fit width', 'rect'], ['@fitp', 'Fit page', 'pages']] },
  { id: 'comment', label: 'Comment', icon: 'comment', def: 'select', tools: [['select', 'Select', 'select'], ['highlight', 'Highlight', 'highlight'], ['underline', 'Underline', 'underline'], ['strike', 'Strike', 'strike'], ['note', 'Note', 'note'], ['ink', 'Draw', 'ink'], ['rect', 'Rectangle', 'rect'], ['ellipse', 'Ellipse', 'ellipse'], ['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow'], ['stamp', 'Stamp', 'stamp'], ['-'], ['@comments', 'All comments', 'list']] },
  { id: 'edit', label: 'Edit', icon: 'edit', def: 'select', tools: [['select', 'Select', 'select'], ['edittext', 'Edit text', 'edittext'], ['text', 'Add text', 'text'], ['image', 'Image', 'image'], ['whiteout', 'Whiteout', 'whiteout'], ['redact', 'Redact', 'redact'], ['crop', 'Crop', 'crop']] },
  { id: 'sign', label: 'Fill & Sign', icon: 'sign', def: 'fill', tools: [['fill', 'Fill form', 'fill'], ['sign', 'Signature', 'sign'], ['initials', 'Initials', 'initials'], ['text', 'Text', 'text'], ['date', 'Date', 'date'], ['check', 'Check', 'check'], ['cross', 'Cross', 'cross'], ['dot', 'Dot', 'dot'], ['-'], ['ftext', 'Text field', 'ftext'], ['fmulti', 'Text box field', 'fmulti'], ['fcheck', 'Checkbox field', 'fcheck'], ['fdrop', 'Dropdown field', 'fdrop'], ['fsig', 'Signature field', 'fsig']] },
  { id: 'pages', label: 'Pages', icon: 'pages', def: 'hand', tools: [['@organize', 'Organize', 'grid'], ['@rotl', 'Rotate left', 'rotl'], ['@rotr', 'Rotate right', 'rotr'], ['@delpage', 'Delete page', 'trash'], ['@insertpdf', 'Insert PDF', 'insert'], ['@blank', 'Blank page', 'blank'], ['@imgpages', 'Images as pages', 'image'], ['@extract', 'Extract', 'extract'], ['@split', 'Split', 'split']] },
  { id: 'export', label: 'Export', icon: 'export', def: 'hand', tools: [['@saveopts', 'Save options', 'save'], ['@compress', 'Compress', 'compress'], ['@images', 'Pages to images', 'pngs'], ['@extract', 'Extract pages', 'extract'], ['@split', 'Split', 'split'], ['@close', 'Close file', 'close']] },
];
let curTab = 'view';
const HELP = {
  edittext: 'Tap any outlined line to edit it. The original text is covered and retyped; it stays in the file underneath (use Redact to remove it).',
  whiteout: 'Whiteout hides content visually only – the text underneath stays in the file. Use Redact to remove it.',
  redact: 'Drag over content to mark it. On save, marked pages are flattened to images with the areas blacked out – the content is permanently removed.',
  crop: 'Drag the area to keep. The crop is saved as the page’s crop box (content outside is hidden, not deleted).',
  highlight: 'Drag across text to highlight it.', underline: 'Drag across text to underline it.', strike: 'Drag across text to strike it out.',
  sign: 'Choose a signature, then tap where it goes. This is a visual (image) signature, not a certificate-based digital signature.',
  initials: 'Choose initials, then tap where they go. Visual (image) only.',
  fill: 'Tap a field to fill it. New fields you create are fillable after saving.',
  ftext: 'Drag (or tap) to add a text field.', fmulti: 'Drag (or tap) to add a multi-line text field.', fcheck: 'Tap to add a checkbox field.', fdrop: 'Drag (or tap) to add a dropdown field.', fsig: 'Drag (or tap) to add an empty signature field for someone else to sign.',
  text: 'Tap where the text should start.', note: 'Tap to place a sticky note.', stamp: 'Tap to place the stamp.', date: 'Tap to place today’s date.',
};
const IDLE = { hand: 'Drag to scroll · pinch or Ctrl+wheel to zoom · tap a comment to select it.', select: 'Tap an item to select, move or resize it.', text: 'Tap where the text should start.', note: 'Tap to place a sticky note.', date: 'Tap to place today’s date.' };
const STROKE = ['#e5383b', '#ff9f1c', '#1a9b5b', '#1f6bff', '#8b5cf6', '#111111'];
const HILITE = ['#ffd84d', '#7ee081', '#6ec8ff', '#ff8fc8', '#ffa94d'];
const TEXTC = ['#111111', '#1f3fbf', '#c62828', '#1a7a4a', '#ffffff'];
export const STAMPS = [['APPROVED', '#1a9b5b'], ['NOT APPROVED', '#c62828'], ['REVIEWED', '#1f6bff'], ['RECEIVED', '#1f6bff'], ['DRAFT', '#6b5bd6'], ['FINAL', '#1a9b5b'], ['CONFIDENTIAL', '#c62828'], ['VOID', '#c62828'], ['FOR COMMENT', '#d97706'], ['NONCONFORMING', '#c62828'], ['ACCEPTED', '#1a9b5b'], ['REJECTED', '#c62828']];

// ---------- startup ----------
function init() {
  $('#btnOpen').innerHTML = icon('open'); $('#btnUndo').innerHTML = icon('undo'); $('#btnRedo').innerHTML = icon('redo');
  $('#btnSave .ico-slot').innerHTML = icon('save'); $('#sheetClose').innerHTML = icon('close');
  initViewer($('#scroller'), $('#pages'));
  const tabs = $('#tabs');
  for (const t of TABS) tabs.append(el('button', { type: 'button', class: 'tab', role: 'tab', 'data-tab': t.id, 'aria-selected': 'false', html: icon(t.icon) + `<span>${t.label}</span>`, onclick: (e) => { e.preventDefault(); setTab(t.id); } }));
  // a tap on tabs/tools must never move the page: don't let them take focus-scroll
  for (const bar of ['#tabs', '#toolstrip', '#propbar']) $(bar).addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  $('#btnOpen').onclick = () => openPicker();
  $('#emptyOpen').onclick = () => openPicker();
  $('#emptyBlank').onclick = () => newBlank();
  $('#emptyImages').onclick = () => $('#fileImages').click();
  $('#btnUndo').onclick = () => doUndo(); $('#btnRedo').onclick = () => doRedo();
  $('#btnSave').onclick = () => Panels.quickSave();
  $('#sheetClose').onclick = () => closeSheet();
  $('#fileOpen').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) openFiles(f); };
  $('#fileInsert').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) insertFiles(f, Panels.insertIndex()); };
  $('#fileImages').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) { if (!S.pages.length) startDoc('Images.pdf'); await imagesAsPages(f, S.pages.length ? Panels.insertIndex() : 0); } };
  $('#fileImage').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) placeImageFile(f); else setTool('select'); };
  $('#zIn').onclick = () => setZoom(V.zoom * 1.25); $('#zOut').onclick = () => setZoom(V.zoom / 1.25);
  $('#zVal').onclick = () => setZoom(null, V.fit === 'width' ? 'page' : 'width');
  $('#pageInd').onclick = async () => { const v = await promptText('Go to page', `Page number (1–${S.pages.length})`, String(V.current + 1), 'number'); const n = parseInt(v, 10); if (n >= 1 && n <= S.pages.length) scrollToPage(n - 1); };
  V.hooks.pageChanged = () => updateIndicator();
  V.hooks.zoomed = () => updateIndicator();
  V.hooks.fieldFocus = (inp) => { editingField = null; keepVisible(inp); };
  V.hooks.fieldInput = (key, v) => { if (editingField !== key) { checkpoint(); editingField = key; } S.formValues[key] = v; markDirty(); };
  V.hooks.fieldBlur = (pv) => { editingField = null; rerenderSrc(pv.entry.src); };
  V.hooks.fieldToggle = (pv, a, key) => {
    checkpoint();
    if (a.checkBox) { const cur = key in S.formValues ? S.formValues[key] : (!!a.fieldValue && a.fieldValue !== 'Off' && a.fieldValue === a.exportValue); S.formValues[key] = !cur; }
    else { const cur = key in S.formValues ? S.formValues[key] : a.fieldValue; S.formValues[key] = (cur === a.buttonValue && !a.noToggleToOff) ? 'Off' : a.buttonValue; }
    markDirty(); rerenderSrc(pv.entry.src);
  };
  V.hooks.fieldChoice = (pv, key, v) => { checkpoint(); S.formValues[key] = v; markDirty(); rerenderSrc(pv.entry.src); };
  V.hooks.sigField = (pv, rect) => Panels.signInto(pv, rect);
  V.hooks.editLine = (pv, L) => Panels.editLine(pv, L);
  V.hooks.pinchStart = () => cancelDrag();
  H.openText = (o, pv, isNew) => Panels.openText(o, pv, isNew);
  H.openNote = (o, pv, isNew) => Panels.openNote(o, pv, isNew);
  H.select = () => renderProps();
  H.pendingAsset = (t) => Panels.pendingAsset(t);
  H.afterCreate = (o) => { if (o.type === 'textedit' || o.type === 'text') { /* sheet handles */ } };
  H.afterPlace = () => { };
  onChange(onModelChange);
  initDrop(); initKeys(); initKeyboardInset();
  if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { if (p.files?.length) openFiles(await Promise.all(p.files.map(h => h.getFile())), p.files[0]); });
  window.addEventListener('beforeunload', (e) => { if (S.dirty && S.pages.length) { e.preventDefault(); e.returnValue = ''; } });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  // text boxes are measured with the web fonts; re-measure when a font finishes loading
  document.fonts?.addEventListener('loadingdone', () => {
    for (const p of S.pages) { let ch = false; for (const o of p.objs) if (o.type === 'text' || o.type === 'textedit') { fitText(o); ch = true; } if (ch) redraw(p.key); }
  });
  window.__pdfstudio = { S, V, setTool, setTab, openFiles, Panels };
  showEmpty(true);
}
let editingField = null;

function rerenderSrc(src) { for (const pv of V.views.values()) if (pv.entry.src === src && pv.visible) pv.render(true); }
function markDirty() { S.dirty = true; updateChrome(); }

async function onModelChange(kind, key) {
  if (kind === 'objs') { redraw(key); if (V.textEditMode) rebuildLayers(); Panels.refreshLive?.(); }
  else if (kind === 'pages' || kind === 'all') {
    if (V.selected && !S.pages.some(p => p.key === V.selPage)) select(null, null);
    await syncPages(); redrawAll(); rebuildLayers();
    if (kind === 'all') for (const pv of V.views.values()) if (pv.visible) pv.render(true);
    Panels.refreshLive?.();
    if (V.current >= S.pages.length) V.current = Math.max(0, S.pages.length - 1);
  } else if (kind === 'crop') { const pv = viewFor(key); if (pv) { await pv.layout(); } }
  else if (kind === 'annots' || kind === 'form') rerender(key);
  updateChrome(); renderProps();
}
function updateChrome() {
  $('#btnUndo').disabled = !canUndo(); $('#btnRedo').disabled = !canRedo();
  $('#btnSave').disabled = !S.pages.length;
  const t = $('#docTitle'); t.textContent = S.fileName || ''; t.title = S.fileName || ''; t.classList.toggle('dirty', !!S.dirty && !!S.pages.length);
  document.title = (S.fileName ? S.fileName + ' – ' : '') + 'PDF Studio';
  updateIndicator();
}
function updateIndicator() {
  $('#zVal').textContent = Math.round(V.zoom * 100) + '%';
  $('#pageInd').textContent = S.pages.length ? `${V.current + 1} / ${S.pages.length}` : '0 / 0';
}
function showEmpty(on) {
  $('#empty').hidden = !on; $('#pages').hidden = on;
  $('#tabs').hidden = on; $('#toolstrip').hidden = on; $('#zoomPill').hidden = on;
  if (on) { $('#propbar').hidden = true; closeSheet(true); }
  else setTab(curTab);
  updateChrome();
}

// ---------- tabs and tools ----------
export function setTab(id) {
  curTab = id;
  for (const b of $$('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === id));
  const tab = TABS.find(t => t.id === id);
  const strip = $('#toolstrip'); strip.innerHTML = '';
  for (const [t, label, ic] of tab.tools) {
    if (t === '-') { strip.append(el('span', { class: 'tool sep', 'aria-hidden': 'true' })); continue; }
    const isAction = t.startsWith('@');
    const b = el('button', { type: 'button', class: 'tool', 'data-t': t, html: icon(ic) + `<span>${label}</span>`, title: label });
    if (!isAction) b.setAttribute('aria-pressed', 'false');
    b.onclick = () => isAction ? Panels.action(t.slice(1)) : setTool(t);
    strip.append(b);
  }
  strip.scrollLeft = 0;
  const tools = tab.tools.filter(([t]) => t !== '-' && !t.startsWith('@')).map(([t]) => t);
  if (!tools.includes(V.tool)) setTool(tab.def); else markTools();
}
function markTools() { for (const b of $$('#toolstrip .tool[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.t === V.tool)); }
export async function setTool(t) {
  const prev = V.tool;
  if (prev === t && !['image'].includes(t)) { markTools(); renderProps(); return; }
  cancelDrag();
  V.tool = t;
  V.textEditMode = t === 'edittext';
  if (DRAW_TOOLS.has(t) && V.selected) select(null, null);
  for (const pv of V.views.values()) pv.el.classList.toggle('drawing', DRAW_TOOLS.has(t));
  markTools(); renderProps();
  if ((prev === 'crop') !== (t === 'crop')) { await layoutAll(); redrawAll(); }
  rebuildLayers();
  if (t === 'image') { $('#fileImage').click(); }
  if ((t === 'sign' || t === 'initials') && !Panels.hasChosen(t)) Panels.openSign(t);
  if (HELP[t] && window.matchMedia('(pointer:coarse)').matches && !localStorage.getItem('pdfstudio.help.' + t)) { toast(HELP[t]); try { localStorage.setItem('pdfstudio.help.' + t, '1'); } catch { } }
}

// ---------- property bar ----------
let coalesce = { k: null, t: 0 };
function mutateSel(fn, k) {
  const o = V.selected && findObj(V.selPage, V.selected); if (!o) return;
  const now = Date.now();
  if (coalesce.k !== k || now - coalesce.t > 900) checkpoint();
  coalesce = { k, t: now };
  fn(o); if (o.type === 'text' || o.type === 'textedit') fitText(o);
  emit('objs', V.selPage);
}
function setProp(tool, key, v, persist = true) { const pk = propKey(tool); P[pk] = { ...P[pk], [key]: v }; if (persist) saveProps(); }
export function renderProps() {
  const pb = $('#propbar'); pb.innerHTML = '';
  if (!S.pages.length) { pb.hidden = true; return; }
  const o = V.selected && findObj(V.selPage, V.selected);
  const add = (...n) => pb.append(...n);
  const info = (t, warn) => el('span', { class: 'info' + (warn ? ' warn' : ''), text: t });
  const btn = (ic, label, fn, cls = '') => el('button', { type: 'button', class: 'btn small ' + cls, html: icon(ic) + `<span>${label}</span>`, onclick: fn });
  const colorCtl = (list, cur, apply, none) => swatches(list, cur, apply, none);
  if (o) {
    add(info(TYPE_LABEL[o.type] + (o.sig ? ` (visual ${o.sig})` : '')));
    if (o.type === 'markup') { add(colorCtl(o.sub === 'highlight' ? HILITE : STROKE, o.color, (c) => mutateSel(x => x.color = c, 'c'))); if (o.sub === 'highlight') add(range('Opacity', 0.15, 1, 0.05, o.opacity, (v) => mutateSel(x => x.opacity = v, 'op'), v => Math.round(v * 100) + '%')); add(btn('comment', 'Comment', () => Panels.openNote(o, viewFor(V.selPage), false, true))); }
    if (o.type === 'ink' || o.type === 'line' || o.type === 'shape') {
      add(colorCtl(STROKE, o.color, (c) => mutateSel(x => x.color = c, 'c')));
      add(range('Width', 0.5, 12, 0.5, o.width, (v) => mutateSel(x => x.width = v, 'w'), v => v + 'pt'));
      if (o.type === 'shape') add(el('label', { text: 'Fill' }), colorCtl(['#ffffff', ...STROKE.slice(0, 5)], o.fill, (c) => mutateSel(x => x.fill = c, 'f'), true));
      add(range('Opacity', 0.1, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op'), v => Math.round(v * 100) + '%'));
      if (o.type === 'line') add(btn('arrow', o.arrow ? 'Arrow: on' : 'Arrow: off', () => mutateSel(x => x.arrow = !x.arrow, 'a')));
      add(btn('comment', 'Comment', () => Panels.openNote(o, viewFor(V.selPage), false, true)));
    }
    if (o.type === 'text' || o.type === 'textedit') { textControls(add, o, (k, v) => mutateSel(x => x[k] = v, k)); add(btn('edit', 'Edit text', () => Panels.openText(o, viewFor(V.selPage)))); }
    if (o.type === 'note') { add(colorCtl(HILITE, o.color, (c) => mutateSel(x => x.color = c, 'c'), false)); add(btn('edit', 'Open note', () => Panels.openNote(o, viewFor(V.selPage)))); }
    if (o.type === 'stamp') add(range('Opacity', 0.2, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op'), v => Math.round(v * 100) + '%'));
    if (o.type === 'image') add(range('Opacity', 0.1, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op'), v => Math.round(v * 100) + '%'), btn('rotr', 'Rotate', () => mutateSel(x => {
      const f = frame(x.rect, x.rot || 0), cx = (x.rect[0] + x.rect[2]) / 2, cy = (x.rect[1] + x.rect[3]) / 2;
      x.rot = ((x.rot || 0) + 270) % 360; // a quarter turn clockwise
      const r = rectFromAnchor(0, 0, f.W, f.H, x.rot), hw = (r[2] - r[0]) / 2, hh = (r[3] - r[1]) / 2;
      x.rect = [cx - hw, cy - hh, cx + hw, cy + hh];
    }, 'rot' + Date.now())));
    if (o.type === 'mark') add(colorCtl(STROKE, o.color, (c) => mutateSel(x => x.color = c, 'c')));
    if (o.type === 'whiteout') add(info(HELP.whiteout, true), colorCtl(['#ffffff', '#f5f5f0', '#000000'], o.color, (c) => mutateSel(x => x.color = c, 'c')));
    if (o.type === 'redact') add(info('Removed permanently when you save (page becomes an image).', true));
    if (o.type === 'field') { add(btn('edit', 'Field properties', () => Panels.openField(o))); add(info('Fillable after saving')); }
    add(btn('duplicate', 'Duplicate', () => duplicateSelected()), btn('trash', 'Delete', () => deleteSelected(), 'danger'));
    pb.hidden = false; return;
  }
  const t = V.tool, pk = propKey(t);
  if (['highlight', 'underline', 'strike'].includes(t)) { add(colorCtl(t === 'highlight' ? HILITE : STROKE, P[t].color, (c) => setProp(t, 'color', c))); if (t === 'highlight') add(range('Opacity', 0.15, 1, 0.05, P[t].opacity, (v, f) => setProp(t, 'opacity', v, f), v => Math.round(v * 100) + '%')); }
  else if (['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(t)) {
    add(colorCtl(STROKE, P[pk].color, (c) => setProp(t, 'color', c)));
    add(range('Width', 0.5, 12, 0.5, P[pk].width, (v, f) => setProp(t, 'width', v, f), v => v + 'pt'));
    if (pk === 'shape') add(el('label', { text: 'Fill' }), colorCtl(['#ffffff', ...STROKE.slice(0, 5)], P.shape.fill, (c) => setProp(t, 'fill', c), true));
    add(range('Opacity', 0.1, 1, 0.05, P[pk].opacity ?? 1, (v, f) => setProp(t, 'opacity', v, f), v => Math.round(v * 100) + '%'));
  } else if (t === 'text' || t === 'date') textControls(add, P.text, (k, v) => setProp('text', k, v));
  else if (t === 'note') add(colorCtl(HILITE, P.note.color, (c) => setProp('note', 'color', c), false, false));
  else if (['check', 'cross', 'dot'].includes(t)) add(colorCtl(STROKE, P.mark.color, (c) => setProp('mark', 'color', c)));
  else if (t === 'stamp') {
    const sel = el('select', { class: 'sel', 'aria-label': 'Stamp' });
    const known = STAMPS.map(s => s[0]);
    for (const [l] of STAMPS) sel.append(el('option', { value: l, text: l }));
    if (!known.includes(P.stamp.label)) sel.append(el('option', { value: P.stamp.label, text: P.stamp.label }));
    sel.append(el('option', { value: '__custom', text: 'Custom…' }));
    sel.value = P.stamp.label;
    sel.onchange = async () => {
      if (sel.value === '__custom') { const v = await promptText('Custom stamp', 'Stamp text', ''); if (v && v.trim()) { P.stamp.label = v.trim().toUpperCase().slice(0, 40); saveProps(); } renderProps(); return; }
      const s = STAMPS.find(x => x[0] === sel.value); P.stamp.label = sel.value; if (s) P.stamp.color = s[1]; saveProps(); renderProps();
    };
    add(sel, colorCtl(['#1a9b5b', '#c62828', '#1f6bff', '#6b5bd6', '#d97706'], P.stamp.color, (c) => setProp('stamp', 'color', c)));
    const dt = el('button', { type: 'button', class: 'tg', 'aria-pressed': String(!!P.stamp.date), text: 'Date', title: 'Add today’s date under the stamp', onclick: () => { P.stamp.date = !P.stamp.date; saveProps(); renderProps(); } });
    add(dt);
  } else if (t === 'sign' || t === 'initials') add(btn(t === 'sign' ? 'sign' : 'initials', 'Choose / create', () => Panels.openSign(t)), info('Visual signature (image) – not a certificate-based digital signature.'));
  else if (t === 'crop') {
    add(btn('crop', 'Apply this crop to all pages', () => Panels.cropAll()), btn('close', 'Reset this page', () => Panels.resetCrop(false)), btn('close', 'Reset all', () => Panels.resetCrop(true)), info(HELP.crop));
  } else if (HELP[t] && !['text', 'note', 'stamp', 'date'].includes(t)) add(info(HELP[t], ['edittext', 'whiteout', 'redact'].includes(t)));
  if (!pb.children.length) add(info(IDLE[t] || 'Tap an item on the page to select it.'));
  pb.hidden = false; // always reserve the bar so the page never shifts under the pointer
}
function textControls(add, o, set) {
  const fam = el('select', { class: 'sel', 'aria-label': 'Font' });
  for (const [k, f] of Object.entries(FAMILIES)) fam.append(el('option', { value: k, text: f.label }));
  fam.value = o.family || 'sans'; fam.onchange = () => set('family', fam.value);
  const size = el('input', { class: 'num', type: 'number', min: 4, max: 200, step: 0.5, value: +(+o.size).toFixed(1), 'aria-label': 'Font size' });
  size.onchange = () => { const v = Math.max(4, Math.min(200, +size.value || 12)); set('size', v); };
  const b = el('button', { type: 'button', class: 'tg', text: 'B', 'aria-pressed': String(!!o.bold), 'aria-label': 'Bold', onclick: () => { set('bold', !o.bold); renderProps(); } });
  const i = el('button', { type: 'button', class: 'tg', html: '<i>I</i>', 'aria-pressed': String(!!o.italic), 'aria-label': 'Italic', onclick: () => { set('italic', !o.italic); renderProps(); } });
  add(fam, size, b, i, swatches(TEXTC, o.color, (c) => set('color', c)));
}

// ---------- files ----------
async function openPicker() {
  if (window.showOpenFilePicker) {
    try {
      const hs = await window.showOpenFilePicker({ multiple: true, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
      const files = await Promise.all(hs.map(h => h.getFile()));
      return openFiles(files, hs.length === 1 ? hs[0] : null);
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  $('#fileOpen').click();
}
async function askPassword(name, wrong) {
  return promptText(wrong ? 'Incorrect password' : 'Password required', `“${name}” is protected. Enter its password to open it (it is used only on this device).`, '', 'password');
}
function startDoc(name) {
  for (const s of S.sources) s.pdf.destroy?.();
  S.sources = []; S.pages = []; S.formValues = {}; S.delAnnots = {}; S.fileName = name; S.fileHandle = null; S.dirty = false;
  resetCaches(); clearHistory(); select(null, null);
  V.hits = []; V.fit = 'width'; V.current = 0;
}
export async function openFiles(files, handle) {
  const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  const imgs = files.filter(f => f.type.startsWith('image/'));
  if (!pdfs.length && !imgs.length) { toast('Those files are not PDFs or images.', true); return; }
  if (S.pages.length) {
    const choice = await modal('Open files', `Add ${files.length === 1 ? '“' + files[0].name + '”' : files.length + ' files'} to the current document, or open ${files.length === 1 ? 'it' : 'them'} as a new document?`, [{ label: 'Cancel', value: null }, { label: 'Add to this one', value: 'append' }, { label: 'Open as new', value: 'new', primary: true }]);
    if (!choice) return;
    if (choice === 'append') return insertFiles(files, S.pages.length);
    if (S.dirty) { const ok = await modal('Unsaved changes', 'Discard the changes to the current document?', [{ label: 'Keep editing', value: false }, { label: 'Discard', value: true, danger: true }]); if (!ok) return; }
  }
  startDoc(pdfs[0]?.name || 'Images.pdf');
  S.fileHandle = pdfs.length === 1 && !imgs.length ? handle || null : null;
  await insertFiles(files, 0, true);
  S.dirty = false; clearHistory(); updateChrome();
}
export async function insertFiles(files, at, fresh) {
  busy('Opening…');
  let added = 0;
  try {
    const entries = [];
    for (const f of files) {
      if (f.type.startsWith('image/')) continue;
      try {
        const bytes = await readFile(f);
        const src = await addSource(bytes, f.name, askPassword);
        for (let i = 0; i < src.count; i++) entries.push(newEntry(src.id, i));
        if (src.encrypted === true) toast(`“${f.name}” is encrypted: it can be viewed, but changes cannot be saved into it.`, true);
        if (src.encrypted === 'unparsable') toast(`“${f.name}” can be viewed, but its structure cannot be rewritten for saving.`, true);
      } catch (e) {
        console.warn(e);
        toast(e?.name === 'PasswordException' || /password|destroy/i.test(e?.message || '') ? `“${f.name}” was not opened (password needed).` : `“${f.name}” could not be opened: ${e.message || 'not a valid PDF'}`, true);
      }
    }
    if (entries.length) {
      if (!fresh) checkpoint();
      S.pages.splice(at, 0, ...entries); added += entries.length;
    }
    const imgs = files.filter(f => f.type.startsWith('image/'));
    if (imgs.length) { busy(null); await imagesAsPages(imgs, at + entries.length, fresh && !entries.length); }
    if (!S.pages.length) { showEmpty(true); return; }
    if (fresh) { V.scroller.scrollTop = 0; V.scroller.scrollLeft = 0; }
    showEmpty(false);
    for (const pv of V.views.values()) pv.el.classList.toggle('drawing', DRAW_TOOLS.has(V.tool));
    await syncPages();
    for (const pv of V.views.values()) if (!pv._att) { attachPage(pv); pv._att = true; pv.el.classList.toggle('drawing', DRAW_TOOLS.has(V.tool)); }
    if (fresh) { if (V.scroller.scrollTop < 40) V.scroller.scrollTop = 0; } else if (added) { emit('pages'); toast(`${added} page${added > 1 ? 's' : ''} added.`); }
  } finally { busy(null); updateChrome(); }
}
// keep page listeners attached when new views appear
onChange(() => { for (const pv of V.views.values()) if (!pv._att) { attachPage(pv); pv._att = true; pv.el.classList.toggle('drawing', DRAW_TOOLS.has(V.tool)); } });

export async function fileToAsset(file, maxDim = 3000) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    let w = img.naturalWidth || 512, h = img.naturalHeight || 512;
    const k = Math.min(1, maxDim / Math.max(w, h));
    let bytes, mime;
    if (file.type === 'image/png' && k === 1) { bytes = await readFile(file); mime = 'image/png'; }
    else {
      const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      const g = c.getContext('2d');
      const png = file.type === 'image/png' || file.type === 'image/svg+xml' || file.type === 'image/gif' || file.type === 'image/webp';
      if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      mime = png ? 'image/png' : 'image/jpeg';
      bytes = new Uint8Array(await (await new Promise(r => c.toBlob(r, mime, 0.92))).arrayBuffer());
      w = c.width; h = c.height;
    }
    const id = uid('a');
    const a = { id, bytes, mime, w, h, url: URL.createObjectURL(new Blob([bytes], { type: mime })) };
    S.assets.set(id, a);
    return a;
  } finally { URL.revokeObjectURL(url); }
}
export async function imagesAsPages(files, at, fresh) {
  busy('Adding images…');
  try {
    const entries = [];
    for (const f of files) {
      try {
        const a = await fileToAsset(f);
        const k = 792 / Math.max(a.w, a.h); const w = Math.round(a.w * k), h = Math.round(a.h * k);
        const e = { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w, h }, objs: [{ id: uid(), type: 'image', asset: a.id, rot: 0, rect: [0, 0, w, h] }] };
        entries.push(e);
      } catch (e) { toast(`“${f.name}” could not be read as an image.`, true); }
    }
    if (!entries.length) return;
    if (!fresh && S.pages.length) checkpoint();
    S.pages.splice(at, 0, ...entries);
    showEmpty(false);
    emit('pages');
    toast(`${entries.length} image page${entries.length > 1 ? 's' : ''} added.`);
  } finally { busy(null); }
}
function newBlank() {
  startDoc('Untitled.pdf');
  S.pages.push({ key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: 612, h: 792 }, objs: [] });
  showEmpty(false); emit('pages'); S.dirty = false; updateChrome();
}
async function placeImageFile(f) {
  try {
    const a = await fileToAsset(f);
    Panels.setPendingImage(a);
    const e = S.pages[V.current]; const pv = viewFor(e.key); const meta = await pageMeta(e);
    const v = effView(e, meta);
    await placeAt(pv, 'image', (v[0] + v[2]) / 2, (v[1] + v[3]) / 2, effRot(e, meta));
    setTool('select');
  } catch (err) { toast('That image could not be read.', true); setTool('select'); }
}
export function closeDocument() { startDoc(''); for (const pv of V.views.values()) pv.el.remove(); V.views.clear(); $('#pages').innerHTML = ''; showEmpty(true); }

// ---------- drag & drop ----------
function initDrop() {
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { depth++; document.body.classList.add('dragover'); e.preventDefault(); } });
  window.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragover'); });
  window.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; document.body.classList.remove('dragover'); const f = [...(e.dataTransfer?.files || [])]; if (f.length) openFiles(f); });
}

// ---------- keyboard shortcuts ----------
function doUndo() { if (undo()) { select(null, null); toast('Undone'); } }
function doRedo() { if (redo()) { select(null, null); toast('Redone'); } }
function initKeys() {
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); openPicker(); return; }
    if (!S.pages.length) return;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); Panels.quickSave(); return; }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); Panels.action('search'); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && V.selected) { e.preventDefault(); deleteSelected(); return; }
    if (e.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (V.selected) select(null, null); else if (V.tool !== TABS.find(t => t.id === curTab).def) setTool(TABS.find(t => t.id === curTab).def); return; }
    if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); setZoom(V.zoom * 1.25); return; }
    if (mod && e.key === '-') { e.preventDefault(); setZoom(V.zoom / 1.25); return; }
    if (mod && e.key === '0') { e.preventDefault(); setZoom(null, 'width'); return; }
    if (V.selected && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1, m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
      import('./objects.js').then(({ translateObj }) => mutateSel(o => translateObj(o, m[0], m[1]), 'arrow'));
      return;
    }
    if (e.key === 'PageDown') { scrollToPage(Math.min(S.pages.length - 1, V.current + 1)); }
    if (e.key === 'PageUp') { scrollToPage(Math.max(0, V.current - 1)); }
  });
}

// ---------- on-screen keyboard: keep typed input visible ----------
function initKeyboardInset() {
  const vv = window.visualViewport; const root = document.documentElement;
  const coarse = window.matchMedia('(pointer:coarse)');
  const upd = () => {
    const inset = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    root.style.setProperty('--kb', inset + 'px');
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'color' && document.activeElement.type !== 'checkbox';
    document.body.classList.toggle('kb', coarse.matches && typing);
    if (typing) keepVisible(document.activeElement);
  };
  vv?.addEventListener('resize', upd); vv?.addEventListener('scroll', upd);
  document.addEventListener('focusin', () => setTimeout(upd, 50));
  document.addEventListener('focusout', () => setTimeout(upd, 50));
}
const keepVisible = debounce((inp) => {
  if (!inp || !document.contains(inp)) return;
  const vv = window.visualViewport;
  const r = inp.getBoundingClientRect();
  const sheet = $('#sheet');
  const visBottom = (vv ? vv.height + vv.offsetTop : window.innerHeight) - 8;
  const sc = $('#scroller');
  if (sheet.contains(inp)) {
    // input lives in the sheet (already above the keyboard); make sure the object being edited is visible above the sheet
    Panels.keepEditedVisible?.();
    return;
  }
  let limit = visBottom;
  if (!sheet.hidden && window.innerWidth < 900) limit = Math.min(limit, sheet.getBoundingClientRect().top - 8);
  const topLimit = $('#main').getBoundingClientRect().top + 8;
  if (r.bottom > limit) sc.scrollTop += r.bottom - limit + 16;
  else if (r.top < topLimit) sc.scrollTop -= topLimit - r.top + 16;
}, 120);
export { keepVisible, updateChrome, showEmpty, startDoc, textBoxSize };

init();

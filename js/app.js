// App shell: tabs, tools, property bar, file handling, shortcuts, keyboard-safe layout.
import * as Measure from './measure.js?v=2.48.0';
import * as Flow from './flow.js?v=2.48.0';
import { $, $$, el, readFile, loadImage, uid, debounce, frame, rectFromAnchor, baseName, isTouch, isIOS, edgeFor } from './lib.js?v=2.48.0';
import { S, addSource, replaceSourceBytes, newEntry, onChange, emit, checkpoint, undo, redo, canUndo, canRedo, clearHistory, pageMeta, effRot, effView, FAMILIES, fontOptions, srcById, resetCaches, textBoxSize, balloonNext, subLetter } from './state.js?v=2.48.0';
import { V, initViewer, syncPages, setZoom, scrollToPage, redraw, redrawAll, rerender, rebuildLayers, viewFor, layoutAll } from './viewer.js?v=2.48.0';
import { attachPage, DRAW_TOOLS, P, saveProps, propKey, H, select, deleteSelected, duplicateSelected, findObj, placeAt, cancelDrag, addObj } from './tools.js?v=2.48.0';
import { fitText, TYPE_LABEL, reflowPage } from './objects.js?v=2.48.0';
import { icon } from './icons.js?v=2.48.0';
import { toast, clearToast, busy, modal, swipeToClose, closeSheet, sheetOpen, swatches, range, promptText, pickerOpen, afterPicker } from './ui.js?v=2.48.0';
import * as Panels from './panels.js?v=2.48.0';
import * as Report from './report.js?v=2.48.0';
import * as Scan from './scan.js?v=2.48.0';
import * as ViewerMod from './viewer.js?v=2.48.0';
import * as StateMod from './state.js?v=2.48.0';
import * as SaveMod from './save.js?v=2.48.0';
import * as Recent from './recent.js?v=2.48.0';
import * as Recover from './recover.js?v=2.48.0';
import * as Basics from './basics.js?v=2.48.0';
import * as Theme from './theme.js?v=2.48.0';
import * as UserFonts from './userfonts.js?v=2.48.0';
import * as Compare from './compare.js?v=2.48.0';
import * as Ocr from './ocr.js?v=2.48.0';
import * as DocInfo from './docinfo.js?v=2.48.0';
import * as Isir from './isir.js?v=2.48.0';

// Safety net: an error nothing else caught must never be silent. Say so, keep the work, let the user try again.
let lastOops = 0;
export function reportUncaught(err) {
  const m = String(err?.message ?? err ?? '').trim();
  // ignored: cancelled renders, and pdf.js noting that a document closed while it was still drawing (switching files)
  if (!m || m === 'Script error.' || err?.name === 'AbortError' || /RenderingCancelled|ResizeObserver loop|cancell?ed|aborted|destroyed/i.test(m)) return;
  console.error(err); (window.__oops ||= []).push(m);
  const now = Date.now(); if (now - lastOops < 4000) return; lastOops = now;
  try { toast(`Something went wrong (${m.slice(0, 90)}). Your work is still here – please try that again.`, true); } catch { }
}
window.addEventListener('error', (e) => reportUncaught(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportUncaught(e.reason));

const TABS = [
  { id: 'view', label: 'View', icon: 'view', def: 'hand', tools: [['hand', 'Pan', 'hand'], ['@search', 'Search', 'search'], ['@bookmarks', 'Bookmarks', 'bookmark'], ['@organize', 'Pages', 'grid'], ['@comments', 'Comments', 'list'], ['@fitw', 'Fit width', 'rect'], ['@fitp', 'Fit page', 'pages'], ['-'], ['@compare', 'Compare', 'compare'], ['@props', 'Properties', 'info']] },
  { id: 'comment', label: 'Comment', icon: 'comment', def: 'select', tools: [['select', 'Select', 'select'], ['highlight', 'Highlight', 'highlight'], ['underline', 'Underline', 'underline'], ['strike', 'Strike', 'strike'], ['note', 'Note', 'note'], ['ink', 'Draw', 'ink'], ['rect', 'Rectangle', 'rect'], ['ellipse', 'Circle', 'ellipse'], ['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow'], ['measure', 'Measure', 'ruler'], ['marker', 'Number', 'marker'], ['stamp', 'Stamp', 'stamp'], ['-'], ['balloon', 'Balloon', 'marker'], ['@isir', 'ISIR table', 'list'], ['@comments', 'All comments', 'list']] },
  { id: 'edit', label: 'Edit', icon: 'edit', def: 'select', tools: [['select', 'Select', 'select'], ['edittext', 'Edit text', 'edittext'], ['text', 'Add text', 'text'], ['image', 'Image', 'image'], ['whiteout', 'Whiteout', 'whiteout'], ['link', 'Link', 'link'], ['redact', 'Redact', 'redact'], ['@findredact', 'Find & redact', 'search'], ['crop', 'Crop', 'crop'], ['-'], ['@fonts', 'Your fonts', 'font']] },
  { id: 'sign', label: 'Fill & Sign', icon: 'sign', def: 'fill', tools: [['fill', 'Fill form', 'fill'], ['sign', 'Signature', 'sign'], ['initials', 'Initials', 'initials'], ['text', 'Text', 'text'], ['date', 'Date', 'date'], ['check', 'Check', 'check'], ['cross', 'Cross', 'cross'], ['dot', 'Dot', 'dot'], ['-'], ['@findfields', 'Find form fields', 'search'], ['ftext', 'Text field', 'ftext'], ['fmulti', 'Text box field', 'fmulti'], ['fcheck', 'Checkbox field', 'fcheck'], ['fdrop', 'Dropdown field', 'fdrop'], ['fsig', 'Signature field', 'fsig'], ['-'], ['@certsign', 'Sign digitally', 'lock'], ['@sigcheck', 'Check signatures', 'check']] },
  { id: 'pages', label: 'Pages', icon: 'pages', def: 'hand', tools: [['@organize', 'Organize', 'grid'], ['@rotl', 'Rotate left', 'rotl'], ['@rotr', 'Rotate right', 'rotr'], ['@delpage', 'Delete page', 'trash'], ['@insertpdf', 'Insert PDF', 'insert'], ['@blank', 'Blank page', 'blank'], ['@imgpages', 'Add photos', 'image'], ['@scan', 'Scan page', 'scan'], ['@lookpage', 'Adjust scan', 'tune'], ['@bcard', 'Business card', 'id'], ['@extract', 'Extract', 'extract'], ['@split', 'Split', 'split'], ['@pagesize', 'Page size', 'crop'], ['-'], ['@headfoot', 'Header & footer', 'headfoot'], ['@watermark', 'Watermark', 'watermark'], ['@control', 'Document control', 'stamp']] },
  { id: 'export', label: 'Export', icon: 'export', def: 'hand', tools: [['@saveopts', 'Save PDF', 'save'], ['@print', 'Print', 'print'], ['@protect', 'Protect', 'lock'], ['@unlock', 'Unlock', 'unlock'], ['@compress', 'Compress', 'compress'], ['@images', 'Pages to images', 'pngs'], ['@copytext', 'Copy text', 'copy'], ['@word', 'Save as Word', 'word'], ['@excel', 'Save as Excel', 'excel'], ['@pdfa', 'Save as PDF/A', 'archive'], ['@ocr', 'Searchable (OCR)', 'ocrscan'], ['@extract', 'Extract pages', 'extract'], ['@split', 'Split', 'split']] },
];
export const APP_VERSION = '2.48.0';
let curTab = 'view';
const narrow = () => window.innerWidth < 900;
const TILES = [
  ['edit', 'Edit PDF', 'Change existing text, add text and images', 'edit'],
  ['sign', 'Fill & Sign', 'Fill forms, sign, add dates and ticks', 'sign'],
  ['scan', 'Scan document', 'Camera finds the page and snaps it for you', 'scan'],
  ['photos', 'Photos to PDF', 'Turn photos or scans into one PDF', 'image'],
  ['report', 'Photo Report', 'Mark up photos, describe them, get one PDF', 'guide'],
  ['merge', 'Merge PDFs', 'Combine several PDFs into one', 'insert'],
  ['batch', 'Batch', 'Compress, convert, watermark or protect many files at once', 'copy'],
  ['comment', 'Comment', 'Highlight, draw, sticky notes, stamps', 'comment'],
  ['isir', 'Balloon / ISIR', 'Number dimensions, type specs and results, get the table', 'marker'],
  ['organize', 'Organize pages', 'Reorder, rotate, delete or add pages', 'grid'],
  ['split', 'Split / Extract', 'Take pages out into new PDFs', 'split'],
  ['compress', 'Compress', 'Make a large PDF smaller', 'compress'],
  ['images', 'PDF to JPG/PNG', 'Save pages as images', 'pngs'],
  ['redact', 'Redact', 'Permanently black out information', 'redact'],
  ['word', 'Word ↔ PDF', 'Open a Word file as a PDF, or save a PDF as Word', 'word'],
  ['excel', 'Excel ↔ PDF', 'Print a spreadsheet to PDF, or get a PDF’s tables into Excel', 'excel'],
  ['view', 'Open & read', 'View, search and zoom a PDF', 'view'],
  ['blank', 'Blank PDF', 'Start from an empty page', 'blank'],
];
let pendingIntent = null;
async function applyIntent() {
  const i = pendingIntent; pendingIntent = null;
  if (!i || !S.pages.length) return;
  const map = { edit: 'edit', sign: 'sign', comment: 'comment', isir: 'comment', organize: 'pages', merge: 'pages', redact: 'edit', view: 'view' };
  if (map[i]) setTab(map[i], true);
  if (i === 'organize' || i === 'merge') { Panels.action('organize'); if (i === 'merge') toast('Add more files with “Insert PDF”, drag pages to reorder, then tap Save.'); }
  if (i === 'redact') setTool('redact');
  if (i === 'isir') setTool('balloon');
  if (i === 'split' || i === 'compress' || i === 'images') Panels.openExport(i);
  if (i === 'toword') Panels.exportWord();
  if (i === 'excel') Panels.exportExcel();
}
const HELP = {
  edittext: 'Tap any outlined line to edit it. A paragraph opens whole and rewraps as you type. When you save, the old words are taken out and yours put in their place.',
  edittextLine: 'Tap any outlined line to edit just that line. When you save, the old words are taken out and yours put in their place.',
  whiteout: 'Whiteout hides content visually only – the text underneath stays in the file. Use Redact to remove it.',
  redact: 'Drag over content to mark it. On save, what is under each box is taken out of the file for good and the box is blacked out; the rest of the page stays real text.',
  link: 'Drag a box over the words to link, then type a web address or a page number. The box is not printed; the link works in any PDF reader.',
  crop: 'Drag the area to keep, then Done. Saved as the page’s size (every viewer shows the crop); content outside is hidden, not deleted – use Redact to remove it.',
  highlight: 'Drag across text to highlight it.', underline: 'Drag across text to underline it.', strike: 'Drag across text to strike it out.',
  sign: 'Choose a signature, then tap where it goes. This is a visual (image) signature, not a certificate-based digital signature.',
  initials: 'Choose initials, then tap where they go. Visual (image) only.',
  fill: 'Tap a field to fill it. New fields you create are fillable after saving.',
  ftext: 'Drag (or tap) to add a text field.', fmulti: 'Drag (or tap) to add a multi-line text field.', fcheck: 'Tap to add a checkbox field.', fdrop: 'Drag (or tap) to add a dropdown field.', fsig: 'Drag (or tap) to add an empty signature field for someone else to sign.',
  measure: 'Measure on a photo: first drag (or tap two points) along something of known size and type its length; then each line you draw shows its real length.',
  text: 'Tap where the text should start.', note: 'Tap to place a sticky note.', stamp: 'Tap to place the stamp.', date: 'Tap to place today’s date.',
};
const IDLE = { hand: 'Drag to scroll · pinch or Ctrl+wheel to zoom · tap a comment to select it.', select: 'Tap an item to select, move or resize it.', text: 'Tap where the text should start.', note: 'Tap to place a sticky note.', date: 'Tap to place today’s date.' };
const STROKE = ['#e5383b', '#ff9f1c', '#1a9b5b', '#1f6bff', '#8b5cf6', '#111111'];
const HILITE = ['#ffd84d', '#7ee081', '#6ec8ff', '#ff8fc8', '#ffa94d'];
const TEXTC = ['#111111', '#1f3fbf', '#c62828', '#1a7a4a', '#ffffff'];
export const STAMPS = [['APPROVED', '#1a9b5b'], ['NOT APPROVED', '#c62828'], ['REVIEWED', '#1f6bff'], ['RECEIVED', '#1f6bff'], ['DRAFT', '#6b5bd6'], ['FINAL', '#1a9b5b'], ['CONFIDENTIAL', '#c62828'], ['VOID', '#c62828'], ['FOR COMMENT', '#d97706'], ['NONCONFORMING', '#c62828'], ['ACCEPTED', '#1a9b5b'], ['REJECTED', '#c62828'],
  // QA / MRB dispositions
  ['INSPECTED', '#1f6bff'], ['FIRST ARTICLE', '#1f6bff'], ['ON HOLD', '#d97706'], ['QUARANTINE', '#c62828'], ['USE AS IS', '#1a9b5b'], ['REWORK', '#d97706'], ['SCRAP', '#c62828'], ['RETURN TO SUPPLIER', '#c62828']];

// ---------- startup ----------
function init() {
  $('#btnOpen').innerHTML = icon('open'); $('#btnUndo').innerHTML = icon('undo'); $('#btnRedo').innerHTML = icon('redo');
  $('#btnSave .ico-slot').innerHTML = icon('save'); $('#btnClose').innerHTML = icon('close'); $('#sheetClose').innerHTML = icon('close');
  initViewer($('#scroller'), $('#pages'));
  const tabs = $('#tabs');
  for (const t of TABS) tabs.append(el('button', { type: 'button', class: 'tab', role: 'tab', 'data-tab': t.id, 'aria-selected': 'false', html: icon(t.icon) + `<span>${t.label}</span>`, onclick: (e) => { e.preventDefault(); setTab(t.id); } }));
  // a tap on tabs/tools must never move the page: don't let them take focus-scroll
  for (const bar of ['#tabs', '#toolstrip', '#propbar']) $(bar).addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  const tiles = $('#tiles');
  for (const [id, label, sub, ic] of TILES) tiles.append(el('button', { type: 'button', class: 'tile', 'data-tile': id, html: `<span class="ti">${icon(ic)}</span><span class="tl">${label}</span><span class="ts">${sub}</span>`, onclick: () => {
    if (id === 'blank') return newBlank();
    if (id === 'photos') { Panels.openPhotos(); $('#fileImages').click(); return; }
    if (id === 'report') { Report.openReportStart(); return; }
    if (id === 'scan') { Scan.startScan(); return; }
    if (id === 'word') { wordStart(); return; }
    if (id === 'excel') { excelStart(); return; }
    if (id === 'batch') { import('./batch.js?v=2.48.0').then(m => m.openBatch()).catch(e => toast('Batch could not start: ' + e.message, true)); return; }
    // Merge (2.48.0): a chooser that takes several files at once – they open as one document, in the order picked, with
    // the page organizer to put them in order (the general Open took one file, and nothing said what to do next)
    if (id === 'merge') {
      const inp = el('input', { type: 'file', multiple: true, accept: 'application/pdf,.pdf,image/*,.docx,.xlsx,.csv', hidden: true, 'data-merge': 'input' });
      inp.addEventListener('change', async () => { const fs = [...inp.files]; inp.remove(); if (!fs.length) return; if (fs.length === 1) toast('One file chosen – add more with “Insert PDF” in the organizer.'); pendingIntent = 'merge'; await openFiles(fs); });
      document.body.append(inp); inp.click();
      toast('Choose the PDFs to merge – several at once.');
      return;
    }
    pendingIntent = id; openPicker();
  } }));
  $('#bannerDone').onclick = () => { Panels.commitInline?.(); setTool(TABS.find(t => t.id === curTab).def); }; // (Done: the text being typed is finished too)
  $('#docTitle').onclick = () => renameDoc();
  $('#scroller').addEventListener('pointerdown', () => { if (!$('#tray').hidden) closeTray(); }, true);
  $('#btnOpen').onclick = () => openPicker(); watchChoosers();
  $('#btnUndo').onclick = () => doUndo(); $('#btnRedo').onclick = () => doRedo();
  $('#btnSave').onclick = () => { Panels.commitInline?.(); Panels.openSave(); };
  $('#btnClose').onclick = () => { Panels.commitInline?.(); Panels.action('close'); }; // (2.46.2: in the corner, not in Export)
  swipeToClose($('#tray'), closeTray, (e) => $('#tray').classList.contains('fits') || !!e.target.closest('.grab')); swipeToClose($('#sheet'), () => closeSheet(), (e) => e.clientY - $('#sheet').getBoundingClientRect().top < 56);
  $('#toolstrip').addEventListener('scroll', stripEdges, { passive: true }); window.addEventListener('resize', stripEdges);
  // a mouse wheel turns the row sideways (2.46.2: with the scrollbar hidden, a mouse had no way along it)
  $('#toolstrip').addEventListener('wheel', (e) => { const s = e.currentTarget; if (s.scrollWidth <= s.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; s.scrollLeft += e.deltaY; e.preventDefault(); }, { passive: false });
  $('#sheetClose').onclick = () => closeSheet();
  $('#fileOpen').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) openFiles(f); };
  $('#fileWord').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) openFiles(f); };
  $('#fileExcel').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) openFiles(f); };
  $('#fileInsert').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) insertFiles(f, Panels.insertIndex()); };
  $('#fileImages').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) Panels.photosAdd(f); };
  $('#fileReport').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) Report.photosChosen(f); };
  $('#fileScan').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) Scan.scanFiles(f); };
  $('#fileScanPick').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) Scan.scanFiles(f); };
  $('#btnHome').onclick = () => goHome();
  Report.buildReportBar();
  $('#fileImage').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) placeImageFile(f); else setTool('select'); };
  $('#zIn').onclick = () => setZoom(z => z * 1.25); $('#zOut').onclick = () => setZoom(z => z / 1.25);
  $('#zVal').onclick = () => openZoomMenu();
  $('#pageInd').onclick = async () => { const v = await promptText('Go to page', `Page number (1–${S.pages.length})`, String(V.current + 1), 'number'); const n = parseInt(v, 10); if (n >= 1 && n <= S.pages.length) scrollToPage(n - 1); };
  V.hooks.pageChanged = () => {
    updateIndicator();
    // Photo Report: moving to another page drops a selection left on the previous one (and its toolbar)
    if (S.report && V.selected && V.selPage !== S.pages[V.current]?.key && !Panels.richEditing()) select(null, null);
  };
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
  Flow.hooks.lineObject = (pv, L) => Panels.lineObject(pv, L); Flow.hooks.redraw = (k) => redraw(k); Flow.hooks.toast = (m, err) => toast(m, err); Flow.hooks.props = () => renderProps(); Flow.hooks.changed = (k) => emit('objs', k); // (the page after: text carried on to it)
  V.hooks.rendered = (pv) => Panels.checkHiddenText(pv); // (a searchable scan known before any tap, 2.46.4)
  V.hooks.warmFonts = (pv, lines) => { Panels.warmFonts(pv, lines); Flow.pageCtx(pv.entry).catch(() => { }); }; // (and the page's drawings, so a tap knows table cells from paragraphs)
  V.hooks.pinchStart = () => cancelDrag();
  V.hooks.viewCreated = (pv) => { attachPage(pv); pv.el.classList.toggle('drawing', DRAW_TOOLS.has(V.tool)); };
  H.openText = (o, pv, isNew) => Panels.openText(o, pv, isNew);
  H.openNote = (o, pv, isNew) => Panels.openNote(o, pv, isNew);
  H.openBalloon = (o, pv, fresh) => Isir.openBalloon(o, fresh);
  H.balloonPlaced = (o, pv) => { // "Spec sheet: Later": placed, its dimension read from the drawing in the background
    Isir.prefill(o).then((got) => { emit('objs', pv.key); toast(`Balloon ${Isir.bLabel(o)} placed${got ? ` – ${[o.spec.nom, o.spec.unit].filter(Boolean).join(' ')} read from the drawing` : ''}. Tap it for its spec.`); renderProps(); });
  };
  H.renderProps = () => renderProps();
  H.askLink = (o, entry, fresh) => askLink(o, fresh);
  H.select = () => renderProps();
  H.pendingAsset = (t) => Panels.pendingAsset(t);
  H.afterCreate = (o) => { if (o.type === 'textedit' || o.type === 'text') { /* sheet handles */ } };
  H.afterPlace = () => { };
  H.toolDone = () => { const d = S.report ? 'select' : TABS.find(t => t.id === curTab).def; if (V.tool !== d) setTool(d); };
  V.hooks.zoomed = () => { updateIndicator(); Panels.refreshLive?.(); };
  V.hooks.laidOut = () => updateIndicator();
  window.addEventListener('resize', debounce(async () => { if (V.fit && S.pages.length) { await layoutAll(); redrawAll(); Panels.refreshLive?.(); } if (!narrow()) closeTray(); setTab(curTab, true); }, 200));
  initDoubleTap();
  initLessInTheWay();
  onChange(onModelChange);
  initDrop(); initKeys(); initKeyboardInset();
  if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { if (p.files?.length) openFiles(await Promise.all(p.files.map(h => h.getFile())), p.files[0]); });
  window.addEventListener('beforeunload', (e) => { if (S.dirty && S.pages.length) { e.preventDefault(); e.returnValue = ''; } });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // the service worker asks which release this window runs, so it only ever reloads windows running old code
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'pdfstudio-version?' && e.ports[0]) e.ports[0].postMessage({ version: APP_VERSION }); });
    navigator.serviceWorker.startMessages?.();
    // Ask a worker to fill its offline cache only if it is THIS release (an older worker must not touch the new cache).
    const warmIfSame = (w) => {
      if (!w) return;
      const ch = new MessageChannel(); const t = setTimeout(() => ch.port1.close(), 1500);
      ch.port1.onmessage = (ev) => { clearTimeout(t); if (ev.data?.version === 'pdfstudio-' + APP_VERSION) w.postMessage({ type: 'warm' }); };
      try { w.postMessage({ type: 'sw-version?' }, [ch.port2]); } catch { }
    };
    navigator.serviceWorker.ready.then(reg => warmIfSame(reg.active)).catch(() => { });
    navigator.serviceWorker.addEventListener('controllerchange', () => warmIfSame(navigator.serviceWorker.controller));
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { reg.update().catch(() => { }); checkUpdate(); } });
    }).catch(() => { });
  }
  checkUpdate();
  $('#appVer').textContent = 'Version ' + APP_VERSION;
  // text boxes are measured with the web fonts; re-measure when a font finishes loading
  document.fonts?.addEventListener('loadingdone', () => {
    for (const p of S.pages) { let ch = false; for (const o of p.objs) if (o.type === 'text' || o.type === 'textedit') { fitText(o); ch = true; } if (ch) { reflowPage(p); redraw(p.key); } }
  });
  window.__pdfstudio = { S, V, ui: { toast }, Flow, setTool, setTab, openFiles, Panels, Scan, Recent, Basics, Theme, UserFonts, Compare, DocInfo, viewer: ViewerMod, state: StateMod, save: SaveMod, version: APP_VERSION };
  // your fonts (kept on this device): every font menu offers "＋ Add a font…"; when the set changes, text re-measures
  StateMod.setAddFont(UserFonts.open);
  V.hooks.link = (pv, a) => DocInfo.followLink(pv, a);
  // Edit text on a scan: read the page first (OCR), then its lines can be tapped
  V.hooks.isPicture = async (e) => { try { return !(await Ocr.pageHasText(e)); } catch { return false; } };
  V.hooks.readPageText = (pv) => Ocr.openOcr({ pages: [pv.entry], auto: true });
  UserFonts.init(() => {
    for (const p of S.pages) { let ch = false; for (const o of p.objs) if (o.type === 'text' || o.type === 'textedit') { fitText(o); ch = true; } if (ch) { reflowPage(p); redraw(p.key); } }
    if (pickerOpen()) afterPicker(renderProps); else renderProps();
  });
  Theme.apply(); Theme.render();
  showEmpty(true);
  openFromAddress();
  initBack();
  // leaving: what is being typed is taken in and the unsaved-work copy kept at once (2.45.3)
  const leaving = () => Recover.flushNow(() => Panels.commitInline?.());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leaving(); });
  window.addEventListener('pagehide', leaving);
}
// Open a file named in the address (?file=<link to a PDF or picture>, 2.44.5): lets a test browser that cannot use the
// file picker open a sample. The file is fetched INTO this device like any download and opened here; nothing is sent
// anywhere. Only web links (http/https); the address is tidied afterwards so a reload does not open it again.
async function openFromAddress() {
  let u; try { u = new URLSearchParams(location.search).get('file'); } catch { return; }
  if (!u) return;
  try { const q = new URL(location.href); q.searchParams.delete('file'); history.replaceState(null, '', q.pathname + (q.search === '?' ? '' : q.search) + q.hash); } catch { }
  let url; try { url = new URL(u, location.href); } catch { toast('That file link is not a web address.', true); return; }
  if (!/^https?:$/.test(url.protocol)) { toast('Only web links (http or https) can be opened this way.', true); return; }
  const name = decodeURIComponent(url.pathname.split('/').pop() || 'file.pdf') || 'file.pdf';
  busy(`Opening ${name}…`);
  try {
    const r = await fetch(url.href, { credentials: 'omit' }); if (!r.ok) throw new Error(`the site answered ${r.status}`);
    const blob = await r.blob(); busy(null);
    const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : /\.pdf$/i.test(name) ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'application/pdf';
    const f = new File([blob], name, { type });
    if (type.startsWith('image/')) { Panels.openPhotos(); Panels.photosAdd([f]); } else await openFiles([f]); // (a picture: the Photos to PDF sheet, as when one is chosen)
  } catch (e) { busy(null); toast(`${name} could not be opened from its link: ${e.message || e}. The site may not allow other sites to fetch it.`, true); }
}
let editingField = null;
// Safety net: if this page is older than the published release (stale cache), reload once while no document is open.
async function checkUpdate() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (!version || version === APP_VERSION) return;
    if (!S.pages.length) {
      const k = 'pdfstudio.reloadedFor';
      if (sessionStorage.getItem(k) !== version) { sessionStorage.setItem(k, version); location.reload(); }
    } else toast(`Version ${version} is available – save your work, then reload the page.`);
  } catch { /* offline: keep running the cached release */ }
}

function rerenderSrc(src) { for (const pv of V.views.values()) if (pv.entry.src === src && pv.visible) pv.render(true); }
function markDirty() { S.dirty = true; updateChrome(); }

async function onModelChange(kind, key) {
  if (kind === 'objs') { const pe = S.pages.find(p => p.key === key); if (pe) reflowPage(pe); redraw(key); if (V.textEditMode) rebuildLayers(); Panels.refreshLive?.(); Flow.schedule(viewFor(key)); }
  else if (kind === 'pages' || kind === 'all') {
    if (V.selected && !S.pages.some(p => p.key === V.selPage)) select(null, null);
    await syncPages(); redrawAll(); rebuildLayers();
    if (kind === 'all') for (const pv of V.views.values()) if (pv.visible) pv.render(true);
    Panels.refreshLive?.();
    if (V.current >= S.pages.length) V.current = Math.max(0, S.pages.length - 1);
  } else if (kind === 'crop') { const pv = viewFor(key); if (pv) { await pv.layout(); } }
  else if (kind === 'annots' || kind === 'form') rerender(key);
  updateChrome(); if (!barQuiet) renderProps();
}
let wasDirty = false;
function updateChrome() {
  { const d = !!S.dirty && !!S.pages.length; if (d) Recover.changed(); else if (wasDirty) Recover.clear(); wasDirty = d; }
  $('#btnUndo').disabled = !canUndo(); $('#btnRedo').disabled = !canRedo();
  $('#btnSave').disabled = !S.pages.length;
  // (2.46.2: on the start screen there is nothing to undo, save or close – the buttons were shown there, doing nothing)
  { const none = !S.pages.length; $('#btnUndo').hidden = $('#btnRedo').hidden = $('#btnSave').hidden = none; $('#btnClose').hidden = none; }
  const t = $('#docTitle'); t.textContent = S.fileName || ''; t.title = S.fileName || ''; t.classList.toggle('dirty', !!S.dirty && !!S.pages.length);
  { const t = (S.fileName ? S.fileName + ' – ' : '') + 'PDF Studio'; if (document.title !== t) document.title = t; } // (only when it changes: Chrome starts a new undo step for typing at every title write – Ctrl+Z went letter by letter, 2.43.2)
  updateIndicator();
}
function updateIndicator() {
  $('#zVal').textContent = Math.round(V.zoom * 100) + '%';
  $('#pageInd').textContent = S.pages.length ? `${V.current + 1} / ${S.pages.length}` : '0 / 0';
  Report.updateReportNav();
}
// unsaved work left by a page the browser closed: offered back on the start screen (2.43.10)
async function offerRecovered() {
  document.querySelector('[data-recover]')?.remove();
  const rec = await Recover.pending(); if (!rec || S.pages.length || $('#empty').hidden) return;
  const box = Recover.offerBox(rec, async () => {
    box.remove(); busy('Restoring your unsaved work…');
    try {
      await Recover.restore(rec, { startDoc, askPassword });
      if (!S.pages.length) throw new Error('nothing to restore');
      clearHistory(); showEmpty(false); for (const pv of V.views.values()) pv.el.classList.toggle('drawing', DRAW_TOOLS.has(V.tool));
      await syncPages(); S.dirty = true; emit('pages'); updateChrome(); Recover.changed();
      // (said as it is: a copy holding no change yet – the page closed in the moment after one – says so, 2.45.3)
      toast(rec.edits === 0 ? `“${S.fileName}” reopened – ${S.pages.length} page${S.pages.length === 1 ? '' : 's'}, but no changes had been kept yet: the last one was made just before the page closed. Nothing else is lost.` : `“${S.fileName}” restored – ${S.pages.length} page${S.pages.length === 1 ? '' : 's'}, with your changes. Save it to keep it.`, rec.edits === 0);
    } catch (e) { busy(null); toast('The unsaved work could not be restored: ' + (e.message || e), true); showEmpty(true); return; }
    finally { busy(null); }
  }, async () => { box.remove(); await Recover.clear(); toast('The unsaved work was discarded.'); });
  $('#empty').prepend(box);
}
function showEmpty(on) {
  if (on) tabBack.length = 0; // (the start screen: no tabs to go back to)
  $('#empty').hidden = !on; $('#pages').hidden = on;
  $('#tabs').hidden = on; $('#toolstrip').hidden = on || narrow(); $('#zoomPill').hidden = on;
  if (on) { $('#propbar').hidden = true; $('#banner').hidden = true; closeTray(); closeSheet(true); Recent.render((f) => openFiles([f])); offerRecovered(); }
  else setTab(curTab, true);
  updateChrome();
}

// ---------- the back gesture (2.45.3) ----------
// The phone's back swipe (or the browser's Back) steps back inside the app before it leaves it: first whatever is open
// (the camera, a sheet, the tools tray), then the tabs visited, in turn. One step of the browser's history is held
// while there is something to go back to; with nothing left, Back leaves the app as before.
const tabBack = []; let backHeld = false;
function canStepBack() { return !!document.querySelector('.cam [data-act="cam-close"]') || !$('#sheet').hidden || !$('#tray').hidden || tabBack.length > 0; }
function holdBack() { if (!backHeld && canStepBack()) { try { history.pushState({ pdfStudioBack: 1 }, ''); backHeld = true; } catch { } } }
function initBack() {
  window.addEventListener('popstate', () => {
    if (!backHeld) return; backHeld = false;
    const cam = document.querySelector('.cam [data-act="cam-close"]');
    if (cam) cam.click();
    else if (!$('#sheet').hidden) closeSheet();
    else if (!$('#tray').hidden) closeTray();
    else if (tabBack.length) setTab(tabBack.pop(), true, true);
    else { history.back(); return; } // (closed by hand meanwhile: nothing to step back – on to the page before)
    setTimeout(holdBack, 0);
  });
  const mo = new MutationObserver(() => holdBack());
  mo.observe($('#sheet'), { attributes: true, attributeFilter: ['hidden'] }); mo.observe($('#tray'), { attributes: true, attributeFilter: ['hidden'] }); mo.observe(document.body, { childList: true });
}

// ---------- tabs and tools ----------
// a tool's button – on its own tab or in the Recent row of another (then a tap goes to its tab first)
const RECENT_KEY = 'pdfstudio.recentTools';
function recentTools() {
  let ids = []; try { ids = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { }
  const out = []; for (const id of ids) { for (const tb of TABS) { const f = tb.tools.find(([t]) => t === id); if (f) { out.push({ t: f[0], label: f[1], ic: f[2], tab: tb.id }); break; } } }
  return out;
}
function noteTool(t) { if (t === 'hand' || t === 'select') return; try { const ids = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(x => x !== t); ids.unshift(t); localStorage.setItem(RECENT_KEY, JSON.stringify(ids.slice(0, 8))); } catch { } }
function toolBtn(t, label, ic, tabId) {
  const isAction = t.startsWith('@');
  const b = el('button', { type: 'button', class: 'tool', 'data-t': t, html: icon(ic) + `<span>${label}</span>`, title: label });
  if (!isAction) b.setAttribute('aria-pressed', 'false');
  b.onclick = () => { closeTray(); noteTool(t); if (tabId !== curTab) setTab(tabId, true); isAction ? Panels.action(t.slice(1)) : setTool(t); };
  return b;
}
export function setTab(id, silent, fromBack) {
  if (!TABS.some(t => t.id === id)) id = 'view'; // never remember a tab that does not exist (every later redraw would fail)
  if (!fromBack && curTab && curTab !== id && S.pages.length) { tabBack.push(curTab); if (tabBack.length > 12) tabBack.shift(); } // (the back gesture returns to it)
  const again = curTab === id && !$('#tray').hidden;
  curTab = id;
  for (const b of $$('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === id));
  const tab = TABS.find(t => t.id === id);
  const mk = (cls) => {
    const box = el('div', { class: cls }), tray = cls === 'tray-grid'; let seps = 0;
    for (const [t, label, ic] of tab.tools) {
      if (t === '-') { box.append(tray ? el('div', { class: 'tray-more' + (seps++ ? ' line' : ''), text: seps > 1 ? '' : 'More', 'aria-hidden': seps > 1 ? 'true' : null }) : el('span', { class: 'tool sep', 'aria-hidden': 'true' })); continue; }
      box.append(toolBtn(t, label, ic, tab.id));
    }
    return box;
  };
  const strip = $('#toolstrip'); strip.innerHTML = '';
  if (!narrow()) { strip.append(...mk('strip-in').childNodes); strip.hidden = !S.pages.length; strip.scrollLeft = 0; closeTray(); requestAnimationFrame(stripEdges); }
  else {
    strip.hidden = true;
    const tray = $('#tray'); tray.innerHTML = '';
    // tools used lately on other tabs, one tap away (2.45.2): Signature from Edit, Highlight from Fill & Sign…
    const here = new Set(tab.tools.map(([t]) => t)), rec = recentTools().filter(r => !here.has(r.t)).slice(0, 4);
    tray.append(el('div', { class: 'grab', 'aria-hidden': 'true' }), el('div', { class: 'tray-h', text: tab.label }));
    if (rec.length) tray.append(el('div', { class: 'tray-recent', 'aria-label': 'Used lately' }, el('span', { class: 'tray-rl', text: 'Recent' }), ...rec.map(r => toolBtn(r.t, r.label, r.ic, r.tab))));
    tray.append(mk('tray-grid'));
    if (!silent && !again) { tray.hidden = false; requestAnimationFrame(() => tray.classList.toggle('fits', tray.scrollHeight <= tray.clientHeight + 1)); } else if (again) closeTray();
  }
  const tools = tab.tools.filter(([t]) => t !== '-' && !t.startsWith('@')).map(([t]) => t);
  // the Photo Report section has its own tools (bottom bar): a resize / keyboard must not switch it to the tab's default
  if (document.body.classList.contains('report-mode')) markTools();
  else if (!tools.includes(V.tool)) setTool(tab.def); else markTools();
  holdBack();
}
function closeTray() { $('#tray').hidden = true; }
// the desktop tool row runs on past the window's edge on a narrow screen: its edges fade where there is more (2.46.2)
function stripEdges() { const s = $('#toolstrip'); if (!s) return; const more = s.scrollWidth - s.clientWidth > 2; s.classList.toggle('more-l', more && s.scrollLeft > 2); s.classList.toggle('more-r', more && s.scrollLeft < s.scrollWidth - s.clientWidth - 2); }
async function goHome() {
  if (!S.pages.length) return;
  if (S.dirty) { const ok = await modal('Back to the start screen', 'Close this document? Unsaved changes will be lost.', [{ label: 'Keep editing', value: false }, { label: 'Close it', value: true, danger: true }]); if (!ok) return; }
  closeDocument();
}
async function renameDoc() {
  if (!S.pages.length) return;
  const v = await promptText('Rename file', 'File name', baseName(S.fileName || 'document'));
  if (v == null) return;
  const n = v.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'document';
  S.fileName = /\.pdf$/i.test(n) ? n : n + '.pdf'; updateChrome(); toast('Renamed to ' + S.fileName);
}
function initDoubleTap() {
  let last = 0, lx = 0, ly = 0, touchAt = 0;
  $('#scroller').addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touchAt = Date.now(); }, true);
  const go = (e) => {
    if (DRAW_TOOLS.has(V.tool) || V.tool === 'edittext' || e.target.closest('.obj,.fw,.tbox,.handle,.inl-ed')) return;
    const sc = $('#scroller'), r = sc.getBoundingClientRect();
    const anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (V.fit === 'width' || V.fit === 'page') setZoom(z => z * 2.2, null, anchor); else setZoom(null, 'width', anchor);
  };
  $('#scroller').addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch' || V.pinching) return;
    const now = Date.now();
    if (now - last < 300 && Math.hypot(e.clientX - lx, e.clientY - ly) < 30) { last = 0; go(e); }
    else { last = now; lx = e.clientX; ly = e.clientY; }
  });
  // mouse double-click; phones ALSO fire dblclick after a double-tap (already handled above) — that second toggle undid the zoom
  $('#scroller').addEventListener('dblclick', (e) => { if (Date.now() - touchAt < 1000) return; if (!e.target.closest('.obj')) go(e); });
}
function markTools() { for (const b of $$('#toolstrip .tool[aria-pressed], #tray .tool[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.t === V.tool)); Report.markReportBar(); }
export async function setTool(t) { if (t !== 'hand') Recover.prime(); // (the files go into the unsaved-work copy as editing starts, 2.45.3)
  if (t === 'edittext') { Panels.preloadPhotos?.(); setTimeout(() => { if (V.tool === 'edittext' && S.pages.length) import('./ocr.js?v=2.48.0').then(O => O.autoRead(() => V.tool === 'edittext', () => updateChrome())).catch(() => { }); }, 300); } // (photo pages: their colours read from the photo; picture pages: their words read by themselves, 2.44.1)
  const prev = V.tool;
  if (prev === t && !['image'].includes(t)) { markTools(); renderProps(); return; }
  cancelDrag();
  V.tool = t;
  V.textEditMode = t === 'edittext';
  if (DRAW_TOOLS.has(t) && V.selected) select(null, null);
  for (const pv of V.views.values()) pv.el.classList.toggle('drawing', DRAW_TOOLS.has(t));
  markTools(); renderProps(); updateBanner();
  if ((prev === 'crop') !== (t === 'crop')) { await layoutAll(); redrawAll(); if (prev === 'crop') scrollToPage(V.current); } // leaving crop: show the cropped page
  rebuildLayers();
  if (t === 'image') { $('#fileImage').click(); }
  if ((t === 'sign' || t === 'initials') && !Panels.hasChosen(t)) Panels.openSign(t);
}
const INK = ['#111111', '#1b2a6b', '#1d4ed8', '#0b6b3a', '#b91c1c']; // signature ink: black, blue-black, blue, green, red (2.46.6)
const STAMPC = ['#c0392b', '#1d4ed8', '#0b6b3a', '#6b4c00', '#111111'];
const BANNER = { measure: 'Drag, or tap two points, to measure', balloon: 'Tap each dimension to balloon it 1, 2, 3…', marker: 'Tap to place numbers 1, 2, 3…', highlight: 'Drag across text to highlight', underline: 'Drag across text to underline', strike: 'Drag across text to strike out', note: 'Tap where the note goes', ink: 'Draw with your finger', rect: 'Drag to draw a rectangle', ellipse: 'Drag to draw an ellipse', line: 'Drag to draw a line', arrow: 'Drag to draw an arrow', stamp: 'Tap where the stamp goes', text: 'Tap where the text goes', image: 'Choose an image', whiteout: 'Drag over what to hide', redact: 'Drag over what to remove permanently', crop: 'Drag the area to keep', sign: 'Tap where to sign', initials: 'Tap where your initials go', date: 'Tap where the date goes', check: 'Tap to add ticks', cross: 'Tap to add crosses', dot: 'Tap to add dots', ftext: 'Drag to add a text field', fmulti: 'Drag to add a text box field', fcheck: 'Tap to add a checkbox field', fdrop: 'Drag to add a dropdown field', fsig: 'Drag to add a signature field', edittext: 'Tap a line of text to change it' };
// the hint shows in full for a few seconds (or until the first stroke), then shrinks to just its Done button
let bannerT = 0, bannerFor = null;
function updateBanner() {
  const t = V.tool, txt = BANNER[t], b = $('#banner');
  b.hidden = !txt || !S.pages.length;
  if (txt) $('#bannerText').textContent = txt;
  if (bannerFor !== t) { bannerFor = t; b.classList.remove('mini'); clearTimeout(bannerT); if (txt) bannerT = setTimeout(() => b.classList.add('mini'), 4000); }
}
export function bannerMini() { const b = $('#banner'); if (!b.hidden) { clearTimeout(bannerT); b.classList.add('mini'); } }

// ---------- property bar ----------
let coalesce = { k: null, t: 0 };
// Zoom menu (the % in the zoom pill): fit width / fit page, common sizes, or type an exact percentage.
function openZoomMenu() {
  const zv = $('#zVal'), old = $('#zmenu');
  const close = () => { $('#zmenu')?.remove(); zv.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
  function outside(e) { if (!e.target.closest('#zmenu, #zVal')) close(); }
  function esc(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); zv.focus(); } }
  if (old) { close(); return; }
  const cur = Math.round(V.zoom * 100), go = (z, fit) => { close(); setZoom(z, fit); };
  const inp = el('input', { type: 'number', inputmode: 'numeric', min: 10, max: 800, step: 1, value: cur, 'aria-label': 'Zoom percentage', enterkeyhint: 'go' });
  const apply = () => { const v = Math.round(+inp.value); if (!(v >= 10 && v <= 800)) { toast('Type a zoom between 10% and 800%.', true); inp.focus(); return; } go(v / 100); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
  const b = (label, attrs, fn) => el('button', { type: 'button', class: 'btn small', text: label, onclick: fn, ...attrs });
  const m = el('div', { id: 'zmenu', class: 'zmenu', role: 'dialog', 'aria-label': 'Zoom' },
    el('div', { class: 'zrow' }, b('Fit width', { 'data-z': 'width', 'aria-pressed': String(V.fit === 'width') }, () => go(null, 'width')), b('Fit page', { 'data-z': 'page', 'aria-pressed': String(V.fit === 'page') }, () => go(null, 'page'))),
    el('div', { class: 'zrow' }, ...[50, 75, 100, 150, 200, 400].map(p => b(p + '%', { 'data-z': p, 'aria-pressed': String(!V.fit && cur === p) }, () => go(p / 100)))),
    el('div', { class: 'zrow ztype' }, el('label', { class: 'zin' }, inp, el('span', { text: '%' })), el('button', { type: 'button', class: 'btn small primary', 'data-z': 'go', text: 'Go', onclick: apply })));
  $('#zoomPill').after(m); zv.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true);
  if (!isTouch) { inp.focus(); inp.select(); } else m.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}
// quiet: the change comes from a live control in the bar (colour picker, slider) – the bar already shows it and must
// not be rebuilt under the finger (an open iPhone colour picker would lose its input: crash).
let barQuiet = false;
const TILT_SIGN = -1; // (the angle shown: positive = clockwise on screen)
// links (2.48.0): a box over words that opens a web address, or goes to a page of this document, in any PDF reader
function linkLabel(o) { return o.url ? 'Opens ' + o.url : o.toKey ? (() => { const i = S.pages.findIndex(p => p.key === o.toKey); return i >= 0 ? 'Goes to page ' + (i + 1) : 'Its page was deleted'; })() : ''; }
export function parseLinkTarget(v, n) { // → { url } | { page } | { error }
  v = (v || '').trim(); if (!v) return { error: 'Type a web address or a page number.' };
  const pg = v.match(/^(?:p(?:age|\.)?\s*)?(\d{1,5})$/i);
  if (pg) { const k = +pg[1]; return k >= 1 && k <= n ? { page: k } : { error: `There is no page ${k} – this document has ${n} page${n === 1 ? '' : 's'}.` }; }
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(v)) return { url: v };
  if (/^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(v)) return { url: 'mailto:' + v };
  let u = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v;
  try { const x = new URL(u); if (!/^(https?|mailto|tel):$/.test(x.protocol) || (/^https?:$/.test(x.protocol) && !/\./.test(x.hostname) && x.hostname !== 'localhost')) throw 0; return { url: x.href.replace(/\/$/, v.endsWith('/') ? '/' : '') }; }
  catch { return { error: `“${v}” is not a web address or a page number.` }; }
}
async function askLink(o, fresh) {
  const cur = o.url || (o.toKey ? String(S.pages.findIndex(p => p.key === o.toKey) + 1 || '') : '');
  for (;;) {
    const v = await promptText(fresh ? 'New link' : 'Change link', `Web address (e.g. example.com), email, or a page number 1–${S.pages.length}`, cur);
    const e = S.pages.find(p => p.objs.includes(o));
    if (v == null) { if (fresh && e && !o.url && !o.toKey) { e.objs = e.objs.filter(x => x !== o); emit('objs', e.key); select(null, null); toast('No link added'); } return; }
    const r = parseLinkTarget(v, S.pages.length);
    if (r.error) { toast(r.error, 'error'); continue; }
    if (!e) return;
    checkpoint(); if (r.url) { o.url = r.url; delete o.toKey; } else { o.toKey = S.pages[r.page - 1].key; delete o.url; }
    emit('objs', e.key); renderProps(); toast(linkLabel(o) + ' – the box is not printed; it works in any PDF reader after you save', 'ok'); return;
  }
}
function mutateSel(fn, k, quiet = false) {
  const o = V.selected && findObj(V.selPage, V.selected); if (!o) return;
  const now = Date.now();
  if (coalesce.k !== k || now - coalesce.t > 900) checkpoint();
  coalesce = { k, t: now };
  fn(o); if (o.type === 'text' || o.type === 'textedit') fitText(o);
  barQuiet = quiet;
  try { emit('objs', V.selPage); } finally { barQuiet = false; }
}
function setProp(tool, key, v, persist = true) { const pk = propKey(tool); P[pk] = { ...P[pk], [key]: v }; if (persist) saveProps(); }
// The tool options bar can be folded away (a small "Options" chip brings it back) so it doesn't take page room.
const propsMin = () => { try { return localStorage.getItem('pdfstudio.propsMin') === '1'; } catch { return false; } };
function setPropsMin(v) { try { localStorage.setItem('pdfstudio.propsMin', v ? '1' : '0'); } catch { } document.body.classList.toggle('props-min', v); }
export function renderProps() {
  if (pickerOpen()) { afterPicker(renderProps); return; }
  renderPropsInner();
  const pb = $('#propbar'), has = !pb.hidden && pb.childElementCount > 0;
  document.body.classList.toggle('has-props', has);
  document.body.classList.toggle('props-min', propsMin());
  if (has) pb.prepend(el('button', { type: 'button', class: 'ib sm prop-fold', 'data-act': 'props-fold', 'aria-label': 'Hide the tool options', title: 'Hide the tool options', html: icon('down'), onclick: () => setPropsMin(true) }));
}
// taps of Wider / Narrower on one column in a row: one Undo step (2.43.2: before, each 6 pt tap was its own step)
let colRun = null;
function renderPropsInner() {
  const pb = $('#propbar'); pb.innerHTML = '';
  if (!S.pages.length) { pb.hidden = true; return; }
  const o = V.selected && findObj(V.selPage, V.selected);
  const add = (...n) => pb.append(...n);
  const info = (t, warn) => el('span', { class: 'info' + (warn ? ' warn' : ''), text: t });
  const btn = (ic, label, fn, cls = '') => el('button', { type: 'button', class: 'btn small ' + cls, html: icon(ic) + `<span>${label}</span>`, onclick: fn });
  const colorCtl = (list, cur, apply, none) => swatches(S.report && list !== HILITE ? Report.MARKUP_COLOURS : list, cur, apply, none);
  if (o) {
    add(info(o.balloon ? 'Balloon' : o.measure ? (o.measure.ref ? 'Scale reference' : 'Measure') : o.sig ? (o.sig === 'initials' ? 'Initials' : 'Signature') : TYPE_LABEL[o.type])); // (2.46.6: was "Image (visual sign)")
    if (o.type === 'markup') { add(colorCtl(o.sub === 'highlight' ? HILITE : STROKE, o.color, (c) => mutateSel(x => x.color = c, 'c', true))); add(range('Opacity', 0.15, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op', true), v => Math.round(v * 100) + '%')); /* (every markup see-through, not only highlight, 2.46.7) */ add(btn('comment', 'Comment', () => Panels.openNote(o, viewFor(V.selPage), false, true))); }
    if (o.measure) {
      // Photo Measure: its value, colour, the reference length; delete removes just this one
      const e = S.pages.find(x => x.key === V.selPage);
      add(info(o.measure.ref ? `${Measure.fmt(o.measure.len, o.measure.unit)} ${o.measure.unit}` : Measure.labelOf(e, o)));
      add(colorCtl(STROKE, o.color, (c) => mutateSel(x => { x.color = c; }, 'c', true)));
      if (o.measure.ref) add(btn('edit', 'Reference length', () => Measure.openReference(o, e)));
      add(info(Measure.HONEST));
    } else if (o.type === 'ink' || o.type === 'line' || o.type === 'shape') {
      add(colorCtl(STROKE, o.color, (c) => mutateSel(x => { x.color = c; if (x.edge) x.edge = edgeFor(c); }, 'c', true)));
      add(range('Width', 0.5, 12, 0.5, o.width, (v) => mutateSel(x => x.width = v, 'w', true), v => v + 'pt'));
      if (o.type === 'shape') add(el('label', { text: 'Fill' }), colorCtl(['#ffffff', ...STROKE.slice(0, 5)], o.fill, (c) => mutateSel(x => x.fill = c, 'f', true), true));
      add(range('Opacity', 0.1, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op', true), v => Math.round(v * 100) + '%'));
      if (o.type === 'line') add(btn('arrow', o.arrow ? 'Arrow: on' : 'Arrow: off', () => mutateSel(x => x.arrow = !x.arrow, 'a')));
      if (o.type !== 'ink') { const b = btn('rect', o.edge ? 'Edge: on' : 'Edge: off', () => mutateSel(x => { x.edge = x.edge ? undefined : edgeFor(x.color); }, 'e')); b.setAttribute('aria-pressed', String(!!o.edge)); b.title = 'A thin contrasting edge keeps the colour visible on any photo'; add(b); }
      add(btn('comment', 'Comment', () => Panels.openNote(o, viewFor(V.selPage), false, true)));
    }
    if (o.description) descControls(add, o);
    else if (o.type === 'text' || o.type === 'textedit') {
      if (o.type === 'textedit' && o.srcFont) add(el('button', { type: 'button', class: 'info fontid' + (o.srcFont.kind === 'unknown' ? ' warn' : ''), 'data-kind': o.srcFont.kind, text: o.srcFont.short, title: o.srcFont.note, onclick: () => toast(o.srcFont.note, o.srcFont.kind === 'unknown') }));
      textControls(add, o, (k, v) => mutateSel(x => x[k] = v, k, k === 'color')); add(btn('edit', 'Edit text', () => Panels.openText(o, viewFor(V.selPage))));
      if (o.type === 'text') add(range('Opacity', 0.15, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op', true), v => Math.round(v * 100) + '%')); // (2.46.7)
      // 2.40: the text below moves when this text grows or shrinks (off: it stays where it is, as before)
      if (o.clash === 'the page edge') add(info('This text runs off the side of the page (marked red) – it would be cut off. Shorten it, start a new line with Enter, or move it.', true)); else if (o.clash) add(info(`This text runs over ${o.clash === 'text' ? 'other text' : o.clash === 'drawing' ? 'a drawing (a line, a box or a picture)' : o.clash} on the page (marked red). Shorten it, start a new line with Enter, or move it.`, true));
      // a table's cell (2.42.0): its column made wider or narrower – the cells right of it move, the table's lines stretch
      if (o.type === 'textedit' && o.cell) {
        const pe = S.pages.find(p => p.objs.includes(o));
        const step = (d) => { const L = pe && Flow.lineOf(pe, o.lineId); if (!L) { toast('This cell’s column could not be found on the page.', true); return; } { const t = Date.now(); if (!(colRun && colRun.o === o && t - colRun.t < 5000)) checkpoint(); colRun = { o, t }; } Panels.holdTyping(); const w = Flow.widen(pe, L, d); if (w == null) { toast('This column has no edge to move (the table’s last column on a page edge).', true); return; } emit('objs', pe.key); toast(pe.widenPast ? `⚠ The table no longer fits the page – it runs ${pe.widenPast} pt past the edge (marked red). Narrower brings it back.` : w ? `Column ${Math.abs(w).toFixed(0)} pt ${w > 0 ? 'wider' : 'narrower'} than it was – the cells right of it move.` : 'Column back to its own width.', !!pe.widenPast); renderProps(); Panels.refocusTyping(); };
        add(el('div', { class: 'grp line-up', role: 'group', 'aria-label': 'Column width' }, el('span', { class: 'info', text: 'Column' }),
          el('button', { type: 'button', class: 'tg', 'data-act': 'col-narrow', title: 'Make this column narrower (6 pt)', text: '◂ Narrower', onclick: () => step(-6) }),
          el('button', { type: 'button', class: 'tg', 'data-act': 'col-wider', title: 'Make this column wider (6 pt): its text re-fits, the cells right of it move', text: 'Wider ▸', onclick: () => step(6) })));
      }
      { const si = StateMod.standIn(o); if ((o.type === 'textedit' || o.type === 'text') && si && FAMILIES[o.family]?.doc) add(info(`This PDF's font has no ${o.bold || o.spans?.some(z => z.b) ? 'bold' : 'italic'} – those letters use a matching one instead: ${si} on screen${FAMILIES[FAMILIES[o.family].fallback]?.std ? `, ${(() => { const f = FAMILIES[FAMILIES[o.family].fallback], b = o.bold || o.spans?.some(z => z.b), i = o.italic || o.spans?.some(z => z.i); return f.std[(b ? 1 : 0) + (i ? 2 : 0)].replace(/-/g, ' ').replace('Oblique', 'Italic'); })()} in the saved file (same letter widths)` : ' and in the saved file'}. Bold letters are a little wider, so a paragraph may rewrap.`)); }
      { const pe = S.pages.find(p => p.key === V.selPage); if (o.type === 'textedit' && o.flow !== false && pe?.flowOver) add(info(pe.widenPast ? `The table runs ${pe.widenPast} pt past the page’s edge – ${pe.flowOver} line${pe.flowOver > 1 ? 's' : ''} marked red` : `${pe.flowOver} line${pe.flowOver > 1 ? 's' : ''} below no longer fit${pe.flowOver > 1 ? '' : 's'} (marked red)`, true)); }
      if (o.type === 'textedit' && !(o.rot || 0) && !o.moved) { const b = btn('down', o.flow === false ? 'Text below: stays' : 'Text below: moves', () => mutateSel(x => { x.flow = x.flow === false ? undefined : false; }, 'flow' + Date.now())); b.setAttribute('data-act', 'flow-toggle'); b.setAttribute('aria-pressed', String(o.flow !== false)); b.title = 'When this text gets more or fewer lines, move the lines below it in the column down or up to match'; add(b); }
      if (o.type === 'textedit' && o.line && !(o.rot || 0)) add(el('div', { class: 'grp line-up', role: 'group', 'aria-label': 'Line up on the old line' }, ...[['start', 'Start'], ['center', 'Centre'], ['end', 'End']].map(([k, l]) =>
        el('button', { type: 'button', class: 'tg', style: 'padding:0 10px', 'data-place': k, 'aria-pressed': String(o.place === k), title: `Line the new text up with the ${k === 'center' ? 'centre' : k} of the old line`, text: l, onclick: () => mutateSel(x => { x.place = k; }, 'place' + Date.now()) }))));
    }
    if (o.type === 'note') { add(colorCtl(HILITE, o.color, (c) => mutateSel(x => x.color = c, 'c', true), false)); add(range('Opacity', 0.2, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op', true), v => Math.round(v * 100) + '%')); add(btn('edit', 'Open note', () => Panels.openNote(o, viewFor(V.selPage)))); }
    if (o.type === 'stamp') add(range('Opacity', 0.2, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op', true), v => Math.round(v * 100) + '%'));
    // a signature's ink: colour and thickness (2.46.6) – a restyled copy of the ink as drawn, so going back is exact
    if (o.type === 'image' && o.sig) {
      // (quick changes in a row: each builds on the last one asked for, and a result overtaken by a later one is dropped)
      // (from the signature as it is now – the bar may have been drawn before the last change; no colour chosen yet means
      // the colour it was drawn in, not black: a blue signature made bolder went black, 2.48.0)
      const restyle = (patch, k) => { const lv = findObj(V.selPage, o.id) || o; const cur = o._inkWant = { color: o._inkWant?.color ?? lv.inkColor ?? null, weight: o._inkWant?.weight ?? lv.inkWeight ?? 0, ...patch }; const seq = o._inkSeq = (o._inkSeq || 0) + 1;
        import('./inkstyle.js?v=2.48.0').then(m => m.restyle(o, cur)).then(({ id, base, drawn }) => { if (seq !== o._inkSeq) return; delete o._inkWant; const same = (a, b) => { if (!a || !b) return false; const p = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return A.every((v, i) => Math.abs(v - B[i]) < 40); }; mutateSel(x => { x.asset = id; x.inkBase = base; if (cur.color) x.inkColor = cur.color; else delete x.inkColor; x.inkWeight = cur.weight; if ((!cur.color || same(cur.color, drawn)) && !x.inkWeight) { /* (as drawn again: the original itself) */ x.asset = base; delete x.inkBase; delete x.inkColor; delete x.inkWeight; } }, k); })
          .catch(e => toast('The signature could not be restyled: ' + (e.message || e), true)); };
      add(el('label', { text: 'Ink' }), colorCtl(INK, o.inkColor || '#111111', (c) => restyle({ color: c }, 'inkc')));
      add(range('Thickness', -1, 3, 1, o.inkWeight || 0, (v) => restyle({ weight: v }, 'inkw'), v => v > 0 ? 'Bolder +' + v : v < 0 ? 'Thinner' : 'As drawn'));
    }
    if (o.type === 'stamp') add(colorCtl(STAMPC, o.color, (c) => mutateSel(x => x.color = c, 'c', true))); // (2.46.6)
    if (o.type === 'image') add(range('Opacity', 0.1, 1, 0.05, o.opacity ?? 1, (v) => mutateSel(x => x.opacity = v, 'op', true), v => Math.round(v * 100) + '%'), btn('rotr', 'Rotate', () => mutateSel(x => {
      const f = frame(x.rect, x.rot || 0), cx = (x.rect[0] + x.rect[2]) / 2, cy = (x.rect[1] + x.rect[3]) / 2;
      x.rot = ((x.rot || 0) + 270) % 360; // a quarter turn clockwise
      const r = rectFromAnchor(0, 0, f.W, f.H, x.rot), hw = (r[2] - r[0]) / 2, hh = (r[3] - r[1]) / 2;
      x.rect = [cx - hw, cy - hh, cx + hw, cy + hh];
    }, 'rot' + Date.now())));
    if (o.type === 'mark') add(colorCtl(STROKE, o.color, (c) => mutateSel(x => x.color = c, 'c', true)));
    // turning balloons (2.40.2): one a quarter turn clockwise; all on this page upright again (after the page was rotated)
    // or all a quarter turn (a drawing printed sideways)
    if (o.type === 'marker') { const b = btn('rotr', 'Rotate', () => mutateSel(x => { x.rot = ((x.rot || 0) + 270) % 360; }, 'rot' + Date.now())); b.setAttribute('data-act', 'marker-rotate'); b.title = 'Turn it a quarter turn clockwise'; add(b); }
    // any angle (2.40.3): the number turns inside its circle, clockwise as you see it
    if (o.type === 'marker') { const r = range('Angle', -180, 180, 1, TILT_SIGN * (o.tilt || 0), (v) => mutateSel(x => { const t = TILT_SIGN * Math.round(v); if (t) x.tilt = t; else delete x.tilt; }, 'tilt', true), v => Math.round(v) + '°'); r.setAttribute?.('data-act', 'marker-tilt'); add(r); }
    if (o.balloon) { const pe = S.pages.find(p => p.key === V.selPage), pv = viewFor(V.selPage); if (pe && pv) {
      const turnAll = (f) => { checkpoint(); for (const x of pe.objs) if (x.balloon) x.rot = f(x); emit('objs', pe.key); renderProps(); };
      const up = effRot(pe, pv.meta);
      const bu = btn('undo', 'All upright', () => { turnAll(() => up); toast('Every balloon on this page reads upright again.'); }); bu.setAttribute('data-act', 'balloons-upright'); bu.title = 'Turn every balloon on this page to read upright on screen (after rotating the page)';
      const br = btn('rotr', 'All ⟳', () => { turnAll(x => ((x.rot || 0) + 270) % 360); toast('Every balloon on this page turned a quarter turn clockwise.'); }); br.setAttribute('data-act', 'balloons-rotate'); br.title = 'Turn every balloon on this page a quarter turn clockwise';
      add(bu, br); } }
    // (2.46.7) a balloon's or number's fill: how see-through (the drawing shows through; outline and number stay solid).
    // A number below half strength takes its colour for its figure and ring, or white on white would vanish.
    if (o.type === 'marker' && o.color) add(range('Fill', 0.1, 1, 0.05, o.alpha ?? 1, (v) => mutateSel(x => { x.alpha = v; if (!x.balloon) { const thin = v < 0.5; x.ink = thin ? x.color : '#ffffff'; x.edge = thin ? x.color : '#ffffff'; } }, 'alpha', true), v => Math.round(v * 100) + '%'));
    if (o.balloon) add(btn('edit', 'Spec & results', () => Isir.openBalloon(o)), btn('list', 'ISIR table', () => Panels.action('isir')), info(`Balloon ${Isir.bLabel(o)}: ${({ pass: 'PASS', fail: 'FAIL', open: 'not measured', ref: 'reference' })[Isir.result(o)]}`, Isir.result(o) === 'fail'));
    else if (o.type === 'marker') add(colorCtl(STROKE, o.color, (c) => mutateSel(x => x.color = c, 'c', true)),
      el('button', { type: 'button', class: 'tg', text: '−', 'aria-label': 'Lower number', onclick: () => { mutateSel(x => x.n = Math.max(1, x.n - 1), 'n' + Date.now()); renderProps(); } }),
      el('span', { class: 'info', text: 'No. ' + o.n }),
      el('button', { type: 'button', class: 'tg', text: '+', 'aria-label': 'Raise number', onclick: () => { mutateSel(x => x.n = Math.min(999, x.n + 1), 'n' + Date.now()); renderProps(); } }));
    if (o.type === 'whiteout') add(info(HELP.whiteout, true), colorCtl(['#ffffff', '#f5f5f0', '#000000'], o.color, (c) => mutateSel(x => x.color = c, 'c', true)));
    if (o.type === 'redact') add(info('Removed permanently when you save – what is under the box is taken out of the file.', true));
    if (o.type === 'link') add(info(linkLabel(o) || 'Goes nowhere yet', true), btn('edit', 'Change link', () => askLink(o, false)));
    if (o.type === 'field') { add(btn('edit', 'Field properties', () => Panels.openField(o))); add(info('Fillable after saving')); }
    if (o.type !== 'markup') {
      const nudge = (dx, dy, label, ch) => el('button', { type: 'button', class: 'tg nud', text: ch, 'aria-label': label, onclick: () => import('./objects.js?v=2.48.0').then(({ translateObj }) => mutateSel(x => translateObj(x, dx, dy), 'nudge')) });
      add(el('div', { class: 'grp nudges', title: 'Nudge 1 pt' }, nudge(-1, 0, 'Nudge left', '←'), nudge(0, 1, 'Nudge up', '↑'), nudge(0, -1, 'Nudge down', '↓'), nudge(1, 0, 'Nudge right', '→')));
    }
    add(btn('duplicate', 'Duplicate', () => duplicateSelected()), btn('trash', 'Delete', () => deleteSelected(), 'danger'));
    pb.hidden = false; return;
  }
  const t = V.tool, pk = propKey(t);
  if (t === 'measure') {
    const e = S.pages[V.current], img = e && (e.objs.find(o => o.type === 'image' && o.base)?.id || null), sc = e && Measure.scaleOf(e, img);
    add(info(sc ? `Scale set on this ${img ? 'photo' : 'page'} (reference ${Measure.fmt(sc.ref.measure.len, sc.unit)} ${sc.unit}): drag, or tap two points, to measure.` : `First, drag (or tap two points) along something of known size on this ${img ? 'photo' : 'page'}: that sets the scale.`));
    add(info(Measure.HONEST));
    pb.hidden = false; return;
  }
  if (S.report && ['ellipse', 'rect', 'arrow', 'marker', 'text'].includes(t)) {
    add(el('label', { text: 'Markup colour' }), swatches(Report.MARKUP_COLOURS, Report.reportColour(), (c) => Report.setReportColour(c), false, true));
    pb.hidden = false; return;
  }
  if (['highlight', 'underline', 'strike'].includes(t)) { add(colorCtl(t === 'highlight' ? HILITE : STROKE, P[t].color, (c) => setProp(t, 'color', c))); if (t === 'highlight') add(range('Opacity', 0.15, 1, 0.05, P[t].opacity, (v, f) => setProp(t, 'opacity', v, f), v => Math.round(v * 100) + '%')); }
  else if (['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(t)) {
    add(colorCtl(STROKE, P[pk].color, (c) => setProp(t, 'color', c)));
    add(range('Width', 0.5, 12, 0.5, P[pk].width, (v, f) => setProp(t, 'width', v, f), v => v + 'pt'));
    if (pk === 'shape') add(el('label', { text: 'Fill' }), colorCtl(['#ffffff', ...STROKE.slice(0, 5)], P.shape.fill, (c) => setProp(t, 'fill', c), true));
    add(range('Opacity', 0.1, 1, 0.05, P[pk].opacity ?? 1, (v, f) => setProp(t, 'opacity', v, f), v => Math.round(v * 100) + '%'));
  } else if (t === 'text' || t === 'date') textControls(add, P.text, (k, v) => setProp('text', k, v));
  else if (t === 'note') add(colorCtl(HILITE, P.note.color, (c) => setProp('note', 'color', c), false, false));
  else if (['check', 'cross', 'dot'].includes(t)) add(colorCtl(STROKE, P.mark.color, (c) => setProp('mark', 'color', c)));
  else if (t === 'balloon') { // what the next tap puts down: a new number, a sub-balloon (3a, 3b …) or your own label
    const all = S.pages.flatMap(e => e.objs.filter(o => o.balloon)), max = Math.max(0, ...all.filter(o => !o.free).map(o => o.n));
    const par = all.find(o => o.id === balloonNext.parent && !o.free) || all.filter(o => !o.free).sort((a, b) => b.n - a.n || String(b.sub || '').localeCompare(String(a.sub || '')))[0];
    const nextSub = par ? (() => { const used = new Set(all.filter(o => o.n === par.n && !o.free).map(o => o.sub || '')); let i = 0; while (used.has(subLetter(i))) i++; return par.n + subLetter(i); })() : null;
    const mode = (m) => { balloonNext.mode = m; if (m === 'custom' && !balloonNext.custom) balloonNext.custom = nextSub || String(max + 1); renderProps(); };
    add(el('div', { class: 'grp line-up', role: 'group', 'aria-label': 'Next balloon' },
      el('button', { type: 'button', class: 'tg', style: 'padding:0 10px', 'data-bmode': 'next', 'aria-pressed': String(balloonNext.mode === 'next'), text: `Next: ${max + 1}`, onclick: () => mode('next') }),
      el('button', { type: 'button', class: 'tg', style: 'padding:0 10px', 'data-bmode': 'sub', 'aria-pressed': String(balloonNext.mode === 'sub'), 'aria-disabled': String(!par), title: par ? `Sub-balloons of ${par.n}: ${nextSub}, …` : 'Place a balloon first', text: `Sub: ${nextSub || '–'}`, onclick: () => { if (!par) { toast('Place a numbered balloon first; its sub-balloons are 1a, 1b …'); return; } mode('sub'); } }),
      el('button', { type: 'button', class: 'tg', style: 'padding:0 10px', 'data-bmode': 'custom', 'aria-pressed': String(balloonNext.mode === 'custom'), text: 'Custom', onclick: () => mode('custom') })));
    add(el('div', { class: 'grp line-up', role: 'group', 'aria-label': 'Spec sheet' }, el('span', { class: 'info', text: 'Spec sheet' }),
      ...[[true, 'Ask', 'Each new balloon opens its spec sheet'], [false, 'Later', 'Keep tapping: balloons are placed without the sheet (the dimension is still read from the drawing); tap a balloon, or use the ISIR table, for its spec']].map(([v, l, tt]) => el('button', { type: 'button', class: 'tg', style: 'padding:0 10px', 'data-bask': String(v), 'aria-pressed': String(balloonNext.ask !== false ? v : !v), title: tt, text: l, onclick: () => { balloonNext.ask = v; try { localStorage.setItem('pdfstudio.balloonAsk', v ? 'ask' : 'later'); } catch { } toast(v ? 'Each new balloon opens its spec sheet.' : 'Quick ballooning: tap, tap, tap – fill the specs later (tap a balloon, or the ISIR table).'); renderProps(); } }))));
    // new balloons' fill: how see-through (2.46.7: it was only in the spec sheet, which "Later" never opens); a ring has none
    { const lk = StateMod.balloonLook(); if (lk.color) add(range('Fill', 0.1, 1, 0.05, lk.alpha ?? 1, (v) => StateMod.setBalloonLook({ ...StateMod.balloonLook(), alpha: v }), v => Math.round(v * 100) + '%')); }
    add(el('div', { class: 'grp line-up', role: 'group', 'aria-label': 'New balloons turned' }, el('span', { class: 'info', text: 'Turn' }),
      ...[[0, 'Upright'], [90, '90°'], [180, '180°'], [270, '270°']].map(([d, l]) => el('button', { type: 'button', class: 'tg', style: 'padding:0 8px', 'data-bturn': d, 'aria-pressed': String((balloonNext.turn || 0) === d), title: d ? `New balloons turned ${d}° clockwise (for a drawing printed sideways)` : 'New balloons read upright on screen', text: l, onclick: () => { balloonNext.turn = d; renderProps(); } }))));
    if (balloonNext.mode === 'custom') {
      const inp = el('input', { class: 'field', style: 'width:5.5em', value: balloonNext.custom, 'aria-label': 'Next balloon label', 'data-bmode-label': '1', maxlength: 8, autocapitalize: 'off', autocomplete: 'off' });
      inp.addEventListener('input', () => { balloonNext.custom = inp.value; });
      add(el('label', { class: 'info', text: 'Label' }), inp, info('counts up by itself: 1a → 1b, A1 → A2'));
    } else add(info(balloonNext.mode === 'sub' ? `Each tap: the next sub-balloon of ${par?.n} (${nextSub}, …). Tap a balloon’s sheet to change any label.` : 'Tap a dimension: it gets the next number and its spec sheet opens. Numbers run across all pages.'));
  }
  else if (t === 'marker') add(colorCtl(STROKE, P.marker.color, (c) => setProp('marker', 'color', c)), range('Fill', 0.1, 1, 0.05, P.marker.alpha ?? 1, (v, f) => setProp('marker', 'alpha', v, f), v => Math.round(v * 100) + '%'), info('Numbers count up per page; select one to change it.')); // (fill strength, 2.46.7)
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
  } else if (t === 'edittext') {
    // Edit by paragraph (2.40: one box that rewraps, the text below moves) or by line (the way before: each line on its own)
    const by = Flow.editBy();
    add(el('div', { class: 'grp line-up', role: 'group', 'aria-label': 'Edit by' }, el('span', { class: 'info', text: 'Edit by' }),
      ...[['para', 'Paragraph', 'Tap a line: its whole paragraph opens in one box that rewraps; the text below moves to match'], ['line', 'Line', 'Tap a line: just that line opens; nothing else moves (the way before 2.40)']].map(([v, l, tt]) => el('button', { type: 'button', class: 'tg', style: 'padding:0 10px', 'data-editby': v, 'aria-pressed': String(by === v), title: tt, text: l, onclick: () => { Flow.editBy(v); toast(v === 'line' ? 'Editing line by line: a tap opens just that line.' : 'Editing by paragraph: a tap opens the whole paragraph.'); renderProps(); } }))));
    add(info(by === 'line' ? HELP.edittextLine : HELP.edittext, true));
  } else if (HELP[t] && !['text', 'note', 'stamp', 'date'].includes(t)) add(info(HELP[t], ['edittext', 'whiteout', 'redact', 'link'].includes(t)));
  if (!pb.children.length) { if (narrow()) { pb.hidden = true; return; } add(info(IDLE[t] || 'Tap an item on the page to select it.')); }
  pb.hidden = false; // desktop: always reserve the bar so the page never shifts under the pointer (it sits above the page)
}
// Description formatting: B / I on the selected words (whole description if none), font and size for the box.
function descControls(add, o) {
  const info = (t, warn) => el('span', { class: 'info' + (warn ? ' warn' : ''), text: t });
  const fam = FAMILIES[o.family] ? o.family : 'sans', F = FAMILIES[fam];
  const spans = () => o.spans && o.spans.length ? o.spans : [{ t: o.text || '', b: !!o.bold, i: !!o.italic }];
  const fmt = (k) => {
    if (Panels.richEditing()) { Panels.formatSelection(k); return; }
    mutateSel(x => { const sp = x.spans && x.spans.length ? x.spans : [{ t: x.text || '', b: !!x.bold, i: !!x.italic }]; const all = sp.every(z => z[k]); x.spans = sp.map(z => ({ ...z, [k]: !all })); }, k + Date.now());
  };
  const hasB = F.has[1], hasI = F.has[2];
  const b = el('button', { type: 'button', class: 'tg big', text: 'B', 'aria-label': 'Bold', disabled: !hasB, title: hasB ? 'Bold (selected words, or all)' : `No bold face in ${F.name}`, onclick: () => fmt('b') });
  const i = el('button', { type: 'button', class: 'tg big', html: '<i>I</i>', 'aria-label': 'Italic', disabled: !hasI, title: hasI ? 'Italic (selected words, or all)' : `No italic face in ${F.name}`, onclick: () => fmt('i') });
  if (spans().some(z => z.b)) b.setAttribute('aria-pressed', 'true');
  if (spans().some(z => z.i)) i.setAttribute('aria-pressed', 'true');
  const famSel = el('select', { class: 'sel', 'aria-label': 'Font' });
  fontOptions(famSel, fam); famSel.onchange = () => { mutateSel(x => x.family = famSel.value, 'fam'); renderProps(); };
  const sizes = el('div', { class: 'grp' }, ...[9, 10, 11, 12, 14, 16].map(v => el('button', { type: 'button', class: 'tg', text: String(v), 'aria-pressed': String(Math.abs(o.size - v) < 0.01), 'aria-label': v + ' point', onclick: () => { mutateSel(x => x.size = v, 'sz' + Date.now()); renderProps(); } })));
  add(b, i, famSel, sizes);
  if (!hasB || !hasI) add(info(`${F.name} has no ${!hasB && !hasI ? 'bold or italic' : !hasB ? 'bold' : 'italic'} face – shown and saved without it.`, true));
}
function textControls(add, o, set) {
  const fam = el('select', { class: 'sel', 'aria-label': 'Font' });
  fontOptions(fam, o.family || 'sans'); fam.onchange = () => set('family', fam.value);
  const size = el('input', { class: 'num', type: 'number', min: 4, max: 200, step: 0.5, value: +(+o.size).toFixed(1), 'aria-label': 'Font size' });
  size.onchange = () => { const v = Math.max(4, Math.min(200, +size.value || 12)); set('size', v); };
  // B, I and colour: on the words chosen while typing; else on the whole box (and every styled word in it)
  const whole = (k, v, live) => mutateSel(x => {
    if (k === 'sup' || k === 'sub') { StateMod.styleRange(x, 0, (x.text || '').length, k, v); return; } // (the whole text raised: rare, but the same tap)
    if (x.spans?.length) { x.spans = x.spans.map(z => ({ ...z, [k]: k === 'c' ? undefined : v })); if (k === 'c') x.color = v; else x[k === 'b' ? 'bold' : 'italic'] = v; StateMod.styleRange(x, 0, 0, 'b', false); }
    else x[k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'color'] = v;
  }, live ? 'c-live' : k + Date.now(), !!live); // (a colour from the chooser, moving or settled: one undo step, the bar left alone)
  const on = (k) => { const c = Panels.chosenStyle(k); if (c != null) return c; if (k === 'sup' || k === 'sub') return !!o.spans?.length && o.spans.every(z => z[k]); return o.spans?.length ? o.spans.every(z => z[k]) : !!o[k === 'b' ? 'bold' : 'italic']; };
  // live: a colour from the colour chooser – true while it moves, 'done' when it settles (2.44.4/2.44.6). The text takes
  // it, but nothing else on the page changes: no bar rebuilt, no jump back to the text. An iPhone reports 'settled' also
  // while its chooser is still open (switching to the sliders, typing numbers), and any change of focus or of the bar
  // then pushed the chooser away. The text stays open; a tap on it carries on typing.
  const press = (k, v, live) => { barQuiet = !!live; let done; try { done = Panels.styleChosen(k, v, live); } finally { barQuiet = false; } if (done) { if (!live) renderProps(); return; } whole(k, k === 'c' ? v : !on(k), live); if (!live) { renderProps(); Panels.refocusTyping(true); } };
  const hold = (b) => {
    for (const ev of ['pointerdown', 'mousedown']) b.addEventListener(ev, (e) => { const pick = e.target.tagName === 'INPUT'; Panels.holdTyping(pick ? 120000 : 900); if (e.type === 'mousedown' && !pick) e.preventDefault(); });
    b.querySelector?.('input[type=color]')?.addEventListener('change', () => setTimeout(() => Panels.releaseTyping(isIOS ? 'soft' : true), 50)); // (2.45.3: elsewhere 'settled' means the chooser closed – back to the text, typing on) // (the chooser's value settled – it may still be open: the text is left as it is, open, 2.44.6)
    return b;
  };
  const ch = Panels.typingChoice();
  const b = hold(el('button', { type: 'button', class: 'tg', text: 'B', 'aria-pressed': String(on('b')), 'aria-label': 'Bold', title: 'Bold — the words chosen, or the whole text', onclick: () => press('b') }));
  const i = hold(el('button', { type: 'button', class: 'tg', html: '<i>I</i>', 'aria-pressed': String(on('i')), 'aria-label': 'Italic', title: 'Italic — the words chosen, or the whole text', onclick: () => press('i') }));
  // superscript / subscript (2.46.9): the “th” of 4th, a footnote mark, the 2 of H₂O – on the letters chosen while typing
  const scr = (k, html, label) => hold(el('button', { type: 'button', class: 'tg', html, 'data-act': 'text-' + k, 'aria-pressed': String(on(k)), 'aria-label': label, title: `${label} — choose the letters while typing (the “th” of 4th), or the whole text`, onclick: () => press(k) }));
  const sup = scr('sup', 'x<sup>2</sup>', 'Superscript'), sub = scr('sub', 'x<sub>2</sub>', 'Subscript');
  const sw = hold(swatches(TEXTC, o.color, (c, live) => press('c', c, live)));
  add(fam, size, b, i, sup, sub, sw);
  if (ch) add(el('span', { class: 'info', text: 'Styling the words chosen' }));
}

// ---------- files ----------
// Open (2.46.0): the browser's file window that can save back to the same file where there is one, and the plain
// chooser otherwise – and whenever that window fails or does not show. A failed window used to be followed by the
// plain chooser opened from code, after the tap no longer counted, so browsers ignored it and nothing happened; and a
// window that never showed (some remote or managed browsers) left Open waiting with no word. Now: failed → the plain
// chooser offered on a button (a tap of its own), and the plain chooser from then on; not shown within 2.5 s (the
// page kept the focus) → the same offer, closed again if the window does come.
const PLAIN_KEY = 'pdfstudio.plainOpen';
let fsPickerOff = (() => { try { return localStorage.getItem(PLAIN_KEY) === '1'; } catch { return false; } })();
const OPEN_TYPES = [{ description: 'PDF, Word, Excel or CSV', accept: { 'application/pdf': ['.pdf'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx', '.xlsm'], 'text/csv': ['.csv'] } }];
function offerPlainOpen(why) {
  return modal('Choose a file', `${why} Use the browser's own file chooser instead – from now on Open goes to it straight away.`, [
    { label: 'Cancel', value: null, act: 'open-plain-cancel' },
    { label: 'Choose a file', primary: true, act: 'open-plain', value: () => { $('#fileOpen').click(); return true; } }]);
}
async function openPicker() {
  if (window.showOpenFilePicker && !fsPickerOff) {
    let left = false, offered = null; const away = () => { left = true; };
    window.addEventListener('blur', away); document.addEventListener('visibilitychange', away);
    // (2.46.1: not only when the page has the focus – a remote browser's page may never have it, and then nothing came)
    const watch = setTimeout(() => { if (!left && !document.hidden) offered = offerPlainOpen('The file window did not open.'); }, 2500);
    try {
      const hs = await window.showOpenFilePicker({ multiple: true, types: OPEN_TYPES });
      if (offered) $('#modalActions [data-act="open-plain-cancel"]')?.click();
      const files = await Promise.all(hs.map(h => h.getFile()));
      return openFiles(files, hs.length === 1 ? hs[0] : null);
    } catch (e) {
      if (e.name === 'AbortError') { if (offered) $('#modalActions [data-act="open-plain-cancel"]')?.click(); return; }
      console.warn(e); fsPickerOff = true; try { localStorage.setItem(PLAIN_KEY, '1'); } catch { } // (remembered: not asked again next visit)
      if (!offered) offerPlainOpen('This browser does not allow its file window here.');
      return;
    } finally { clearTimeout(watch); window.removeEventListener('blur', away); document.removeEventListener('visibilitychange', away); }
  }
  $('#fileOpen').click();
}
// Any file chooser (Open, Insert, Images, Word, Excel …) on a computer (2.46.1): the browser opens its window and the
// page loses the focus, or a file / a cancel comes back. When none of that happens within 4 s the window did not show
// (a remote or locked-down browser) – said, with the other way in, so the tap is not left without an answer. Not on a
// phone or tablet: there the photo sheet may not take the focus, and a message would come up while choosing.
function watchChoosers() {
  if (isTouch || isIOS) return;
  let t = 0;
  document.addEventListener('click', (e) => {
    const inp = e.target; if (!(inp instanceof HTMLInputElement) || inp.type !== 'file') return;
    clearTimeout(t); let answered = false;
    const done = () => { answered = true; clearTimeout(t); off(); };
    const off = () => { window.removeEventListener('blur', done); document.removeEventListener('visibilitychange', done); inp.removeEventListener('change', done); inp.removeEventListener('cancel', done); };
    window.addEventListener('blur', done); document.addEventListener('visibilitychange', done); inp.addEventListener('change', done); inp.addEventListener('cancel', done);
    t = setTimeout(() => { off(); if (!answered && !document.hidden) toast('No file window appeared – this browser may not show one here. You can drag the file onto this page instead.', true); }, 4000);
  }, true);
}
async function askPassword(name, wrong) {
  return promptText(wrong ? 'Incorrect password' : 'Password required', `“${name}” is protected. Enter its password to open it (it is used only on this device). Without the password the file stays shut — PDF Studio does not crack passwords.`, '', 'password');
}
function startDoc(name) {
  if (S.pages.length) { clearToast(); Panels.resetSearch?.(); }
  for (const s of S.sources) s.pdf.destroy?.();
  // Photos used by the document being closed: give their memory back (a long session of reports otherwise keeps every
  // photo ever added). Photos picked for the NEW document are not on the old pages, so they stay. Saved signatures are
  // rebuilt from their saved copy when next used.
  const oldAssets = new Set(); for (const e of S.pages) for (const o of e.objs || []) if (o.asset) oldAssets.add(o.asset);
  for (const id of oldAssets) { const a = S.assets.get(id); if (a?.url?.startsWith('blob:')) URL.revokeObjectURL(a.url); S.assets.delete(id); }
  Flow.forget(); Recover.begin();
  S.sources = []; S.pages = []; S.formValues = {}; S.delAnnots = {}; S.marks = {}; S.bookmarks = undefined; S.bmEdited = false; S.docInfo = null; S.isir = null; S.fileName = name; S.fileHandle = null; S.dirty = false; S.report = false;
  Report.leaveReportMode();
  resetCaches(); clearHistory(); select(null, null);
  V.hits = []; V.fit = 'width'; V.current = 0;
}
// Word ↔ PDF from the start screen: which way?
async function wordStart() {
  const w = await modal('Word ↔ PDF', 'Everything stays on this device.', [{ label: 'Cancel', value: null }, { label: 'PDF → Word', value: 'toword' }, { label: 'Word → PDF', value: 'fromword', primary: true }]);
  if (w === 'fromword') $('#fileWord').click();
  else if (w === 'toword') { if (S.pages.length) Panels.exportWord(); else { pendingIntent = 'toword'; openPicker(); } }
}
// Excel ↔ PDF from the start screen
async function excelStart() {
  const w = await modal('Excel ↔ PDF', 'Everything stays on this device.', [{ label: 'Cancel', value: null }, { label: 'PDF → Excel', value: 'toexcel' }, { label: 'Excel → PDF', value: 'fromexcel', primary: true }]);
  if (w === 'fromexcel') $('#fileExcel').click();
  else if (w === 'toexcel') { if (S.pages.length) Panels.exportExcel(); else { pendingIntent = 'excel'; openPicker(); } }
}
// a spreadsheet (.xlsx / .csv) → its PDF, laid out here (then opened like any PDF)
const isSheetFile = (f) => /\.(xlsx|xlsm|csv|xls)$/i.test(f.name) || /spreadsheetml|text\/csv/.test(f.type);
async function excelToPdfFiles(files) {
  const out = [];
  for (const f of files) {
    if (!isSheetFile(f)) { out.push(f); continue; }
    if (/\.xls$/i.test(f.name)) { toast(`“${f.name}” is an old Excel file (.xls). Save it as .xlsx in Excel first.`, true); continue; }
    busy(`Making a PDF from “${f.name}”…`);
    try {
      const X = await import('./xlpdf.js?v=2.48.0');
      const base = f.name.replace(/\.(xlsx|xlsm|csv)$/i, '');
      let r;
      if (/\.csv$/i.test(f.name) || /text\/csv/.test(f.type)) { const { readCsv } = await import('./xlsx.js?v=2.48.0'); r = await X.xlsxToPdf(null, { name: base, csv: readCsv(new TextDecoder().decode(await readFile(f)), { raw: true }), onProgress: (m) => busy(m) }); }
      else r = await X.xlsxToPdf(await readFile(f), { name: base, onProgress: (m) => busy(m) });
      out.push(new File([r.bytes], base + '.pdf', { type: 'application/pdf' }));
      const sh = r.sheets.filter(x => x.pages);
      const how = sh.map(x => `“${x.name}” ${x.pages} page${x.pages > 1 ? 's' : ''}${x.landscape ? ', landscape' : ''}${x.scale < 100 ? `, fitted at ${x.scale}%` : ''}${x.bands > 1 ? `, ${x.bands} pages wide` : ''}${x.widened ? `, ${x.widened} column${x.widened > 1 ? 's' : ''} widened to fit` : ''}${x.grid ? ', gridlines added (the sheet has no borders)' : ''}`).join('; ');
      const empty = r.sheets.filter(x => x.empty).map(x => `“${x.name}”`);
      setTimeout(() => toast(`“${f.name}” → ${r.pages} page${r.pages > 1 ? 's' : ''} of PDF (${how}).${empty.length ? ` Empty, left out: ${empty.join(', ')}.` : ''}${r.warnings.length ? ' ' + r.warnings.join(' ') : ''} Check it, then Save.`, !!r.warnings.length), 400);
    } catch (e) { console.error(e); toast(`“${f.name}” could not be read: ${e.message || e}`, true); }
    finally { busy(null); }
  }
  return out;
}
// a Word file → its PDF, laid out here (then opened like any PDF)
async function wordToPdfFiles(files) {
  const out = [];
  for (const f of files) {
    if (/\.doc$/i.test(f.name)) { toast(`“${f.name}” is an old Word file (.doc). Save it as .docx in Word first.`, true); continue; }
    if (!/\.docx$/i.test(f.name) && f.type !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') { out.push(f); continue; }
    busy(`Making a PDF from “${f.name}”…`);
    try {
      const W = await import('./word.js?v=2.48.0');
      const r = await W.docxToPdf(await readFile(f), { onProgress: (m) => busy(m) });
      out.push(new File([r.bytes], f.name.replace(/\.docx$/i, '') + '.pdf', { type: 'application/pdf' }));
      setTimeout(() => toast(`“${f.name}” → ${r.pages} page${r.pages > 1 ? 's' : ''} of PDF.${r.warnings.length ? ' ' + r.warnings.join(' ') : ''} Check it, then Save.`, !!r.warnings.length), 400);
    } catch (e) { console.error(e); toast(`“${f.name}” could not be read: ${e.message || e}`, true); }
    finally { busy(null); }
  }
  return out;
}
export async function openFiles(files, handle) {
  if (files.some(f => /\.docx?$/i.test(f.name))) { files = await wordToPdfFiles(files); handle = null; if (!files.length) return; }
  if (files.some(isSheetFile)) { files = await excelToPdfFiles(files); handle = null; if (!files.length) return; }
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
// A damaged PDF: rebuild it (repair.js) and open the rebuilt copy, saying what happened
async function openRepaired(bytes, name, why) {
  busy(`“${name}” is damaged – repairing it…`);
  const { repairPdf } = await import('./repair.js?v=2.48.0');
  let r;
  try { r = await repairPdf(bytes, { onProgress: (m) => busy(m) }); }
  catch (e) { throw new Error(/not a PDF/.test(e.message) ? 'it is not a PDF file (nothing in it is PDF data)' : `it is damaged and could not be repaired (${e.message || e})`); }
  const src = await addSource(r.bytes, name, askPassword);
  src.repaired = r;
  const kept = r.pages - r.lost.length;
  setTimeout(() => toast(`“${name}” was damaged and has been repaired: ${kept} of ${r.pages} page${r.pages > 1 ? 's' : ''} recovered${r.blank ? ` (${r.blank === kept ? 'all' : r.blank} of them blank: their content was in the missing part)` : ''}${r.lost.length ? ` (lost: page ${r.lost.join(', ')})` : ''}${r.note ? ' – ' + r.note : ''}. Save to keep the repaired copy.`, r.how !== 'qpdf' || !!r.lost.length), 500);
  return src;
}
// opens and shows, but its structure is too broken to write back: rebuild it underneath, same pages
async function repairForSaving(src, name) {
  try {
    const { repairPdf } = await import('./repair.js?v=2.48.0');
    const r = await repairPdf(src.bytes);
    if (r.how !== 'qpdf' || r.pages !== src.count) throw new Error('not the same pages');
    await replaceSourceBytes(src, r.bytes); src.encrypted = false; src.repaired = r;
    setTimeout(() => toast(`“${name}” was damaged; it has been repaired so it can be saved${r.note ? ' (' + r.note + ')' : ''}.`), 500);
  } catch { setTimeout(() => toast(`“${name}” can be viewed, but it is too damaged to be saved again.`, true), 500); }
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
        let src;
        try { src = await addSource(bytes, f.name, askPassword); }
        catch (e) {
          if (e?.name === 'PasswordException' || /password|destroy/i.test(e?.message || '')) throw e;
          src = await openRepaired(bytes, f.name, e); // damaged: rebuilt here, then opened
        }
        src.checked.then(() => { if (src.encrypted === 'unparsable') repairForSaving(src, f.name); }); // opens, but could not be written back (checked after the pages show, 2.46.3)
        const mine = []; for (let i = 0; i < src.count; i++) mine.push(newEntry(src.id, i));
        entries.push(...mine);
        // saved here before with ISIR balloons? they come back as live balloons
        try { const IsirData = await import('./isirdata.js?v=2.48.0'); const data = await IsirData.readData(bytes); const nb = data ? IsirData.restore(src, mine, data) : 0; if (nb) setTimeout(() => toast(`${nb} ISIR balloon${nb > 1 ? 's' : ''} from the last save ${nb > 1 ? 'are' : 'is'} back, with ${nb > 1 ? 'their' : 'its'} specs and measured values (Comment → Balloon / ISIR).`), 700); } catch (err) { console.warn(err); }
        // saved here with its scans' pictures as taken? those pages come back as scanned pages (their look can change)
        try { const Scan = await import('./scan.js?v=2.48.0'); const ns = await Scan.restoreLooks(bytes, mine); if (ns) setTimeout(() => toast(`${ns === mine.length ? (ns === 1 ? 'The scanned page' : `All ${ns} scanned pages`) : `${ns} scanned page${ns > 1 ? 's' : ''}`} can still be adjusted – Pages → Adjust scan.`), 700); } catch (err) { console.warn(err); }
        if (fresh) Recent.remember(bytes, f.name, src.count, src.pdf); // the start screen's Recent list (this device only)
        // digitally signed? check its signatures (in the background) and say so
        import('./sign.js?v=2.48.0').then(m => m.checkSource(src)).then(list => {
          if (!list?.length) return;
          const good = list.filter(r => r.intact && r.valid).length;
          setTimeout(() => toast(good === list.length ? `“${f.name}” is digitally signed (${list.length === 1 ? 'by ' + (list[0].name || 'someone') : list.length + ' signatures'}) – unchanged since signing. Fill & Sign → Check signatures for details.` : `“${f.name}”: ${list.length - good} of ${list.length} signature${list.length > 1 ? 's are' : ' is'} BROKEN – the file was changed after signing. Fill & Sign → Check signatures.`, good !== list.length), 900);
        }).catch(() => { });
        src.checked.then(() => { if (src.encrypted === true) setTimeout(() => Panels.offerUnlock(src), 300); }); // after the pages show
      } catch (e) {
        console.warn(e);
        busy(null); toast(e?.name === 'PasswordException' || /password|destroy/i.test(e?.message || '') ? `“${f.name}” was not opened: it needs its password.` : `“${f.name}” could not be opened: ${e.message || 'not a valid PDF'}`, true);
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
    if (fresh) { if (V.scroller.scrollTop < 40) V.scroller.scrollTop = 0; applyIntent(); }
    else if (added) {
      // where they went (2.47.1): after the page in view – said, and shown, so a merge is not a hunt through the pages
      emit('pages');
      const where = at <= 0 ? 'at the start' : at + added >= S.pages.length ? 'at the end' : `after page ${at}`;
      toast(`${added} page${added > 1 ? 's' : ''} added ${where} (page${added > 1 ? `s ${at + 1}–${at + added}` : ' ' + (at + 1)}). To move them: Pages → Organize.`);
      setTimeout(() => { try { scrollToPage(at); } catch { } }, 60);
    }
  } finally { busy(null); updateChrome(); }
}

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
      g.drawImage(img, 0, 0, c.width, c.height); img.src = ''; // let the full-size decode go before the next photo (iPhone)
      mime = png ? 'image/png' : 'image/jpeg';
      const blob = await new Promise(r => c.toBlob(r, mime, 0.92));
      w = c.width; h = c.height; c.width = c.height = 0; // give the canvas memory back straight away (iPhone)
      if (!blob) throw new Error('This photo is too large for this device to read.');
      bytes = new Uint8Array(await blob.arrayBuffer());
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
        const e = { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w, h }, objs: [{ id: uid(), type: 'image', asset: a.id, rot: 0, rect: [0, 0, w, h], base: true }] };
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
    // typing = a box that takes text; a colour box, slider, tick box or button keeps focus after use but must not swallow
    // Ctrl+Z, Delete or the arrow keys
    const ae = document.activeElement, typing = (ae?.tagName === 'INPUT' && !/^(color|range|checkbox|radio|button|submit|reset|file|image)$/.test(ae.type)) || /^(TEXTAREA|SELECT)$/.test(ae?.tagName) || ae?.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); openPicker(); return; }
    if (!S.pages.length) return;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); Panels.commitInline?.(); Panels.quickSave(); return; }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); Panels.action('search'); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && V.selected) { e.preventDefault(); deleteSelected(); return; }
    if (e.key === 'Escape') { if (sheetOpen()) closeSheet(); else if (V.selected) select(null, null); else if (V.tool !== TABS.find(t => t.id === curTab).def) setTool(TABS.find(t => t.id === curTab).def); return; }
    if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); setZoom(z => z * 1.25); return; }
    if (mod && e.key === '-') { e.preventDefault(); setZoom(z => z / 1.25); return; }
    if (mod && e.key === '0') { e.preventDefault(); setZoom(null, 'width'); return; }
    if (V.selected && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1, m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
      import('./objects.js?v=2.48.0').then(({ translateObj }) => mutateSel(o => translateObj(o, m[0], m[1]), 'arrow'));
      return;
    }
    if (e.key === 'PageDown') { scrollToPage(Math.min(S.pages.length - 1, V.current + 1)); }
    if (e.key === 'PageUp') { scrollToPage(Math.max(0, V.current - 1)); }
  });
}

// ---------- on-screen keyboard: keep typed input visible ----------
function initKeyboardInset() {
  const vv = window.visualViewport; const app = $('#app');
  const upd = () => {
    // iPhone: the keyboard covers fixed content, so size the whole app to the visible area above it
    if (vv && Math.abs((vv.scale || 1) - 1) < 0.02) { app.style.height = Math.round(vv.height) + 'px'; app.style.transform = vv.offsetTop > 0.5 ? `translateY(${Math.round(vv.offsetTop)}px)` : ''; }
    else { app.style.height = ''; app.style.transform = ''; }
    const a = document.activeElement;
    const typing = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !['range', 'color', 'checkbox', 'radio', 'file'].includes(a.type);
    document.body.classList.toggle('kb', isTouch && typing);
    if (typing) keepVisible(a);
  };
  vv?.addEventListener('resize', upd); vv?.addEventListener('scroll', upd);
  document.addEventListener('focusin', () => setTimeout(upd, 60));
  document.addEventListener('focusout', () => setTimeout(upd, 60));
  window.addEventListener('scroll', () => { if (window.scrollY && !document.body.classList.contains('kb')) window.scrollTo(0, 0); });
  // the app zoomed by the browser all the same (a double tap on text, an older iPhone): back to its size once the
  // fingers are off the screen (2.46.2) – writing the viewport again makes Safari reset its zoom
  const meta = document.querySelector('meta[name="viewport"]');
  if (vv && meta) document.addEventListener('touchend', (e) => { if (e.touches.length) return; setTimeout(() => { if ((vv.scale || 1) > 1.02 && !document.body.classList.contains('kb')) { const c = meta.content; meta.content = c + ', minimum-scale=1'; requestAnimationFrame(() => { meta.content = c; }); } }, 450); }, { passive: true });
  upd();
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
  if (!$('#propbar').hidden && narrow()) limit = Math.min(limit, $('#propbar').getBoundingClientRect().top - 8);
  if (!sheet.hidden && window.innerWidth < 900) limit = Math.min(limit, sheet.getBoundingClientRect().top - 8);
  const topLimit = $('#main').getBoundingClientRect().top + 8;
  if (Panels.isTyping?.(inp) && Panels.keepCaretVisible(topLimit, limit)) return; // (text on the page: the line typed on, 2.43.5)
  if (r.bottom > limit) sc.scrollTop += r.bottom - limit + 16;
  else if (r.top < topLimit) sc.scrollTop -= topLimit - r.top + 16;
}, 120);
export { keepVisible, updateChrome, showEmpty, startDoc, textBoxSize, newBlank };

init();

// ---------- keeping the controls out of the way ----------
// The zoom / page pill fades while you scroll or after a few seconds untouched, and steps aside while a finger draws.
// Long documents get a handle on the right edge to drag through the pages ("Page 23 / 71"). The tool options bar folds.
function initLessInTheWay() {
  const pill = $('#zoomPill'), sc = $('#scroller'), main = $('#main');
  let idleT = 0;
  const wake = () => { pill.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => pill.classList.add('idle'), 3500); };
  pill.addEventListener('pointerdown', wake); pill.addEventListener('focusin', wake);
  wake();
  // drawing: the pill moves out of the way while a finger / pen is down on a page
  sc.addEventListener('pointerdown', (e) => { if (DRAW_TOOLS.has(V.tool) && e.target.closest('.page')) { pill.classList.add('away'); bannerMini(); } }, true);
  const back = () => pill.classList.remove('away');
  window.addEventListener('pointerup', back, true); window.addEventListener('pointercancel', back, true);
  // options chip (shown when the bar is folded)
  const chip = el('button', { type: 'button', id: 'propChip', 'data-act': 'props-unfold', 'aria-label': 'Show the tool options', html: icon('more') + '<span>Options</span>', onclick: () => { setPropsMin(false); renderProps(); } });
  main.append(chip);
  // page scrubber
  const thumb = el('div', { id: 'scrub', role: 'scrollbar', 'aria-label': 'Drag to move through the pages', 'aria-orientation': 'vertical', tabindex: '-1' }, el('span', { class: 'scrub-bar' }));
  const bubble = el('div', { id: 'scrubTip', 'aria-live': 'polite' });
  main.append(thumb, bubble);
  let hideT = 0, drag = null;
  const room = () => sc.scrollHeight - sc.clientHeight;
  const track = () => { const top = 8, bottom = main.clientHeight - 64; return [top, Math.max(top + 40, bottom) - 44]; };
  const pageAt = () => { const mid = sc.scrollTop + sc.clientHeight / 2; let best = 0; for (let i = 0; i < S.pages.length; i++) { const pv = V.views.get(S.pages[i].key); if (!pv) continue; if (pv.el.offsetTop <= mid) best = i; else break; } return room() - sc.scrollTop < 4 ? S.pages.length - 1 : best; };
  const place = () => {
    const long = S.pages.length >= 4 && room() > sc.clientHeight * 2;
    thumb.hidden = bubble.hidden = !long; if (!long) return;
    const [a, b] = track(), f = room() ? sc.scrollTop / room() : 0;
    thumb.style.top = (a + f * (b - a)) + 'px'; bubble.style.top = (a + f * (b - a) + 6) + 'px';
    thumb.setAttribute('aria-valuenow', String(pageAt() + 1)); thumb.setAttribute('aria-valuemax', String(S.pages.length));
  };
  const show = () => { thumb.classList.add('on'); clearTimeout(hideT); if (!drag) hideT = setTimeout(() => { thumb.classList.remove('on'); bubble.classList.remove('on'); }, 1600); };
  sc.addEventListener('scroll', () => { place(); show(); pill.classList.add('idle'); clearTimeout(idleT); if (drag) bubble.textContent = `Page ${pageAt() + 1} / ${S.pages.length}`; }, { passive: true });
  thumb.addEventListener('pointerdown', (e) => {
    if (!thumb.classList.contains('on')) { show(); }
    e.preventDefault(); e.stopPropagation(); thumb.setPointerCapture(e.pointerId);
    const [a, b] = track(), r = main.getBoundingClientRect();
    drag = { off: e.clientY - r.top - parseFloat(thumb.style.top || a) };
    thumb.classList.add('on', 'drag'); bubble.classList.add('on'); bubble.textContent = `Page ${pageAt() + 1} / ${S.pages.length}`;
  });
  thumb.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [a, b] = track(), r = main.getBoundingClientRect(), y = Math.min(b, Math.max(a, e.clientY - r.top - drag.off));
    sc.scrollTop = ((y - a) / Math.max(1, b - a)) * room();
    bubble.textContent = `Page ${pageAt() + 1} / ${S.pages.length}`; // now, not a frame later on the scroll event
  });
  const end = () => { if (!drag) return; drag = null; thumb.classList.remove('drag'); show(); };
  thumb.addEventListener('pointerup', end); thumb.addEventListener('pointercancel', end);
  new ResizeObserver(() => place()).observe(main);
  onChange(() => setTimeout(place, 50));
  setTimeout(place, 300);
}


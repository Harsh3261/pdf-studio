// Sheets and actions: text/note editors, signatures, search, comments, page organizer, save/export.
import * as ScanInk from './scanink.js?v=3.13.1';
import * as Symbols from './symbols.js?v=3.13.1';
import * as Flow from './flow.js?v=3.13.1';
import { pagePic, solid, inked, safeName, pdfjsLib, $, el, uid, download, baseName, fmtBytes, makeZip, dataUrlToBytes, rectFromAnchor, frame, rgbToHex, normRect, padRect, readFile, canShareFiles, shareFile, isIOS, isTouch, debounce, freeCanvas } from './lib.js?v=3.13.1';
import { lineFam, undoDepth, forgetStep, S, charOffsets, ocrLines, spansReplaced, layoutRich, lineDrops, segFace, scriptShift, unlessClosed, checkpoint, emit, replaceSourceBytes, textLines, lineSpans, pageMeta, pageAnnots, delKey, viewport, effRot, effView, fontInfo, srcById, sourcesChecked, FAMILIES, fontOptions, textBoxSize, layoutLines, ASC, LINE, lineH, lookOf, measure, cssFont, spansAfterEdit, styleRange, styleAll, styleValue, undo as undoState, redo as redoState, onChange, offChange } from './state.js?v=3.13.1';
import { V, viewFor, redraw, redrawAll, scrollToPage, setZoom, rerender } from './viewer.js?v=3.13.1';
import { select, findObj, addObj, placeAt, P, deleteSelected, today } from './tools.js?v=3.13.1';
import { fitText, COMMENT_TYPES, TYPE_LABEL, reflowPage, objBBox } from './objects.js?v=3.13.1';
import { buildPdf, subsetPdf, renderImages, COMPRESS, FIT_STEPS, SaveError, keepScanOriginals } from './save.js?v=3.13.1';
import { openSheet, closeSheet, sheetOpen, toast, busy, modal, seg, check, swatches, ibtn, promptText, deliverFile, sentMsg, stoppable, isStopped, notice } from './ui.js?v=3.13.1';
import * as Basics from './basics.js?v=3.13.1';
import * as Recent from './recent.js?v=3.13.1';
import * as Ocr from './ocr.js?v=3.13.1';
import * as DocFonts from './docfonts.js?v=3.13.1';
import * as UserFonts from './userfonts.js?v=3.13.1';
import * as Marks from './marks.js?v=3.13.1';
import * as DocInfo from './docinfo.js?v=3.13.1';
import { icon } from './icons.js?v=3.13.1';
import * as Remote from './remote.js?v=3.13.1';
import { identifyFont, describeFont, shortFont } from './fontid.js?v=3.13.1';
import { byWidths } from './fontwidths.js?v=3.13.1';
import { startScan, adjustPage } from './scan.js?v=3.13.1';
import { fileToAsset, imagesAsPages, closeDocument, setTab, setTool, renderProps, updateChrome, startDoc, showEmpty } from './app.js?v=3.13.1';

const entryByKey = (k) => S.pages.find(p => p.key === k);
let editing = null; // {o, pv}

// ---------- actions from tool strips ----------
export function action(a) {
  const cur = S.pages[V.current];
  switch (a) {
    case 'search': return openSearch();
    case 'findredact': return openFindRedact();
    case 'findreplace': return openFindReplace();
    case 'organize': return openOrganizer();
    case 'comments': return openComments();
    case 'fitw': return setZoom(null, 'width');
    case 'fitp': return setZoom(null, 'page');
    case 'night': {
      const on = document.body.classList.toggle('night-pages');
      try { localStorage.setItem('pdfstudio.nightPages', on ? '1' : '0'); } catch { }
      toast(on ? 'Night view on. The saved PDF is not changed.' : 'Night view off.');
      return;
    }
    case 'spread': {
      const elp = $('#pages'); if (!elp) return;
      const on = elp.classList.toggle('spread');
      try { localStorage.setItem('pdfstudio.spread', on ? '1' : '0'); } catch { }
      toast(on ? '2-page view on.' : '2-page view off.');
      return;
    }
    case 'rotl': case 'rotr': return rotatePages(ticked(), a === 'rotl' ? -90 : 90);
    case 'duppage': return duplicatePages(ticked());
    case 'delpage': return deletePages(ticked());
    case 'insertpdf': return $('#fileInsert').click();
    case 'blank': return insertBlank();
    case 'imgpages': openPhotos(); return $('#fileImages').click();
    case 'scan': return startScan();
    case 'lookpage': return adjustPage(cur);
    case 'bcard': return import('./bcard.js?v=3.13.1').then(m => m.readCard(cur));
    case 'extract': return openExport('extract');
    case 'split': return openExport('split');
    case 'saveopts': return openSave();
    case 'protect': return openSave({ protect: true });
    case 'unlock': return sourcesChecked().then(() => { const src = S.sources.find(x => x.encrypted === true && S.pages.some(p => p.src === x.id)); if (!src) { toast(S.pages.some(p => srcById(p.src)?.unlocked) ? 'Already unlocked – this copy can be edited and saved.' : 'This document has no protection to remove. To add a password: Export → Protect.'); return; } return offerUnlock(src, true); });
    case 'photos': return openPhotos(true);
    case 'compress': return openExport('compress');
    case 'images': return openExport('images');
    case 'close': return confirmClose();
    case 'pagesize': return Basics.openPageSize();
    case 'copytext': return Basics.openCopyText(build);
    case 'word': return exportWord();
    case 'excel': return exportExcel();
    case 'certsign': return import('./sign.js?v=3.13.1').then(m => m.openCertSign(build)).catch(e => toast('Signing could not start: ' + e.message, true));
    case 'sigcheck': return import('./sign.js?v=3.13.1').then(async m => { for (const s of S.sources) if (!s.sigs) await m.checkSource(s); m.openSignatures(); }).catch(e => toast('Signatures could not be checked: ' + e.message, true));
    case 'print': return Basics.printDoc(build);
    case 'ocr': return Ocr.openOcr();
    case 'fonts': return UserFonts.open();
    case 'compare': return import('./compare.js?v=3.13.1').then(m => m.openCompare(build)).catch(e => toast('Compare could not start: ' + e.message, true));
    case 'headfoot': return Marks.openHeaderFooter();
    case 'control': return Marks.openControl();
    case 'bookmarks': return DocInfo.openBookmarks();
    case 'props': return DocInfo.openProperties();
    case 'watermark': return Marks.openWatermark();
    case 'pdfa': return import('./pdfa.js?v=3.13.1').then(m => m.openPdfA(() => openSave({ pdfa: true }))).catch(e => toast('PDF/A could not start: ' + e.message, true));
    case 'findfields': return import('./formdetect.js?v=3.13.1').then(m => m.openFind()).catch(e => { busy(); toast('Find form fields could not start: ' + e.message, true); });
  }
}
export function insertIndex() {
  const on = new Set(ticked()); return Math.max(...S.pages.map((p, i) => on.has(p.key) ? i : -1)) + 1 || V.current + 1;
}
// one question wherever a changed document is about to go (3.14.0)
export const mayClose = async () => !S.dirty || !!(await modal('Close without saving?', `Your changes to “${S.fileName || 'this document'}” will be lost.`, [{ label: 'Keep editing', value: false }, { label: 'Close', value: true, danger: true }]));
async function confirmClose() {
  if (!await mayClose()) return;
  closeDocument();
}
export function refreshLive() {
  if (inl) inl.place();
  if (sheetOpen('organizer')) renderGrid();
  if (sheetOpen('comments')) renderComments();
}

// ---------- text editor ----------
// the line the cursor is on in the typing box, on screen (2.43.5): measured in a copy of the box laid out the same way
const caretBox = (ta) => {
  const cs = getComputedStyle(ta), m = document.createElement('div');
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'whiteSpace', 'overflowWrap', 'wordBreak', 'textAlign', 'textIndent', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'borderRightWidth', 'boxSizing', 'tabSize']) m.style[k] = cs[k];
  Object.assign(m.style, { position: 'fixed', left: '-9999px', top: '0', width: ta.clientWidth + 'px', visibility: 'hidden', borderStyle: 'solid', borderColor: 'transparent' });
  m.textContent = ta.value.slice(0, ta.selectionEnd ?? ta.value.length); const mk = document.createElement('span'); mk.textContent = '\u200b'; m.append(mk);
  document.body.append(m); const y = mk.offsetTop, h = mk.offsetHeight || parseFloat(cs.lineHeight) || 16; m.remove();
  // the box may be turned (sideways text): then the whole box counts
  if (/rotate\((?!0deg)/.test(ta.style.transform || '')) { const r = ta.getBoundingClientRect(); return [r.top, r.bottom]; }
  const r = ta.getBoundingClientRect(), z = r.height / Math.max(1, ta.offsetHeight); // (any scale on the way)
  const top = r.top + (y - ta.scrollTop) * z; return [top, top + h * z];
};
// keep the line being typed on between top and bottom (screen y): moved only when it is hidden, by just enough –
// never the whole box (a paragraph taller than the room above the keyboard pushed the typing out of view)
export function keepCaretVisible(top, bottom) {
  if (!inl?.ta || !document.contains(inl.ta) || inl.docked) return false;
  const [a, b] = caretBox(inl.ta), sc = $('#scroller');
  if (a >= top && b <= bottom) return true;
  if (b > bottom) sc.scrollTop += b - bottom + 12; else if (a < top) sc.scrollTop -= top - a + 12;
  return true;
}
export const isTyping = (el) => !!inl && inl.ta === el;
export function keepEditedVisible() {
  if (!editing) return;
  const pv = viewFor(editing.key); if (!pv) return;
  const o = findObj(editing.key, editing.o.id); if (!o) return;
  const r = pv.vpRect(o.rect), pr = pv.el.getBoundingClientRect();
  const top = pr.top + r[1], bottom = pr.top + r[3];
  const sheet = $('#sheet'), pb = $('#propbar');
  let limit = window.innerWidth < 900 && !sheet.hidden ? sheet.getBoundingClientRect().top - 12 : $('#main').getBoundingClientRect().bottom - 12;
  if (!pb.hidden && window.innerWidth < 900) limit = Math.min(limit, pb.getBoundingClientRect().top - 12);
  const minTop = (inl?.docked ? inl.ta.getBoundingClientRect().bottom : $('#main').getBoundingClientRect().top) + 10;
  if (inl && !inl.docked && document.contains(inl.ta)) { const vv = window.visualViewport; keepCaretVisible(minTop, Math.min(limit, (vv ? vv.height + vv.offsetTop : window.innerHeight) - 8)); return; }
  const sc = $('#scroller');
  if (bottom > limit) sc.scrollTop += Math.min(bottom - limit, top - minTop);
  else if (top < minTop) sc.scrollTop -= minTop - top;
}
// ---------- on-page text editing ----------
let inl = null; // {ta, o, key, place}
const bm = document.createElement('canvas').getContext('2d');
function baselineShift(cf, lf = LINE) { // CSS first-baseline position minus ours, in em (lf: line height in em)
  bm.font = `${cf.style} ${cf.weight} 100px "${cf.family}"`;
  const m = bm.measureText('Hg');
  const asc = (m.fontBoundingBoxAscent || 90) / 100, desc = (m.fontBoundingBoxDescent || 22) / 100;
  return (lf - (asc + desc)) / 2 + asc - ASC;
}
// B, I, colour on the words chosen in the text being typed: → true when applied to a choice (else the caller styles the whole box)
export function styleChosen(k, v, live) {
  if (!inl) return false;
  const [a, z] = inl.sel || [inl.ta.selectionStart, inl.ta.selectionEnd]; if (!(z > a)) return false;
  const t = findObj(inl.key, inl.o.id); if (!t) return false;
  // a colour dragged in the chooser: one undo step for the whole drag, not one per colour (2.44.4)
  const now = Date.now(); if (!live || !(now - (inl.liveAt || 0) < 1500)) checkpoint(); inl.liveAt = live ? now : 0; // (one undo step for a whole session in the chooser, settled values and all, 2.44.6)
  if (k === 'f') { if (v === t.family) v = null; } else if (k === 'z') { v = +(v / t.size).toFixed(4); if (Math.abs(v - 1) < 0.004) v = null; } else if (k !== 'c') v = !styleAll(t, a, z, k);
  styleRange(t, a, z, k, k === 'c' && v === t.color && !t.spans?.some(x => x.c) ? null : v);
  fitText(t); inl.place(); emit('objs', inl.key);
  try { if (!live && document.activeElement?.tagName !== 'INPUT') { inl.ta.focus({ preventScroll: true }); inl.ta.setSelectionRange(a, z); } } catch { } // (not for a colour from the chooser: the focus moving pushed the iPhone's chooser away, 2.44.6)
  inl.sel = [a, z]; inl.styleSel = [a, z]; inl.restep = true; inl.styledAt = inl.ta.value; inl.unstyled = null; if (document.activeElement === inl.ta) inl.hold = 0;
  return true;
}
// the font or size of the words chosen: { v } (v null: more than one among them), or null when nothing is chosen
export const chosenFace = (k) => { if (!inl) return null; const [a, z] = inl.sel || []; if (!(z > a)) return null; const t = findObj(inl.key, inl.o.id); if (!t) return null; const v = styleValue(t, a, z, k); return { v: v === null ? null : k === 'f' ? v || t.family : k === 'c' ? v || t.color : +((v || 1) * t.size).toFixed(2) }; };
// the colour the bar's ring is on: of the words chosen; with none chosen, of the letter before the cursor (3.8.3: all the text in red, and the ring was back on black)
export const colourHere = () => { const c = chosenFace('c'); if (c || !inl) return c; const t = findObj(inl.key, inl.o.id); if (!t?.spans?.length) return null; const n = (t.text || '').length, z = Math.min(n, Math.max(1, inl.sel?.[1] ?? n)); return n ? { v: styleValue(t, z - 1, z, 'c') || t.color } : null; };
export const chosenStyle = (k) => { if (!inl) return null; const [a, z] = inl.sel || []; if (!(z > a)) return null; const t = findObj(inl.key, inl.o.id); return t ? styleAll(t, a, z, k) : null; };
export const refocusTyping = (styled) => { if (!inl) return; if (styled) { inl.styledAt = inl.ta.value; inl.unstyled = null; } if (document.activeElement !== inl.ta && document.activeElement?.tagName !== 'INPUT') try { inl.ta.focus({ preventScroll: true }); } catch { } if (document.activeElement === inl.ta) inl.hold = 0; }; // (the style is set: Escape or a tap away closes as usual)
// undo / redo a style change from inside the box: finish it, step the app's history, open it again at the same choice
function stepStyle(fn) {
  if (!inl) return;
  const { key, o, ta } = inl, sel = inl.styleSel || [ta.selectionStart, ta.selectionEnd], redoing = fn === redoState; // (the words the style was on chosen again)
  commitInline();
  if (!fn()) return;
  emit('objs', key); select(null, null);
  const t = S.pages.find(p => p.key === key)?.objs.find(x => x.id === o.id), pv = viewFor(key);
  if (!t || !pv) return;
  select(key, t.id); // (its bar – B, I, colour – shows again, as before the undo)
  openText(t, pv);
  if (inl) { try { inl.ta.setSelectionRange(...sel); } catch { } inl.sel = sel; inl.styleSel = sel; if (redoing) inl.styledAt = inl.ta.value; else inl.unstyled = inl.ta.value; }
  toast(redoing ? 'Redone' : 'Undone');
}
export const holdTyping = (ms = 900) => { if (inl) inl.hold = Date.now() + ms; }; // a style button pressed: the text stays open
export const releaseTyping = (back) => { if (!inl) return; inl.hold = 0; if (back === 'soft') return; // (soft: nothing moved – the text stays open as it is)
  if (back && (document.activeElement?.type === 'color' || !document.activeElement || document.activeElement === document.body)) try { inl.ta.focus({ preventScroll: true }); if (inl.sel) inl.ta.setSelectionRange(inl.sel[0], inl.sel[1]); } catch { } if (document.activeElement !== inl.ta) commitInline(); }; // back: the colour chooser just closed – back to the text (2.44.4: it closed the text)
export const typingChoice = () => !!inl && (inl.sel ? inl.sel[1] > inl.sel[0] : false);
export function commitInline() {
  if (inl) Symbols.close();
  if (!inl) return;
  const { ta, key, o, docked, fresh } = inl; inl.unsel?.(); inl.unaway?.(); inl = null; editing = null;
  if (docked) setTimeout(() => { if (inl) return; const i = S.pages.findIndex(p => p.key === key), t = findObj(key, o.id); if (i >= 0 && t) scrollToPage(i, t.rect); }, 60); // (the big box closed: the edited text back in view)
  ta.remove(); ta.__ink?.remove(); S.editingId = null; S.editDocked = false; document.body.classList.remove('inl-open', 'inl-docked');
  const e = entryByKey(key), t = findObj(key, o.id); let same = false;
  // a line only looked at (3.8.0: opened, nothing typed, nothing set): it stays the page's own – it was marked as edited, and written anew when the file was saved
  if (t && fresh >= 0 && fresh === undoDepth() && t.type === 'textedit' && t.text === t.orig && !t.moved && !t.flowDy && e) { e.objs = e.objs.filter(z => z.id !== t.id); same = forgetStep(); /* (3.8.1: no Undo for it, and the file is not marked as changed; a paragraph as well) */ if (V.selected === t.id) select(null, null); }
  if (t && t.type === 'text' && !t.text.trim()) { if (t.keepEmpty) t.text = ''; else { e.objs = e.objs.filter(z => z.id !== t.id); if (fresh >= 0 && fresh === undoDepth()) same = forgetStep(); if (V.selected === t.id) select(null, null); } }
  emit('objs', key, same); renderProps();
}
// ---- rich editor for descriptions: contenteditable; bold/italic via the selection; parsed back into spans ----
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function spansToHtml(o) {
  const spans = o.spans && o.spans.length ? o.spans : [{ t: o.text || '', b: !!o.bold, i: !!o.italic }];
  return spans.map(sp => { let h = esc(sp.t).replace(/\n/g, '<br>'); if (sp.sup) h = `<sup>${h}</sup>`; if (sp.sub) h = `<sub>${h}</sub>`; if (sp.i) h = `<i>${h}</i>`; if (sp.b) h = `<b>${h}</b>`; return h; }).join('');
}
function htmlToSpans(root) {
  const out = [];
  // (superscript / subscript kept, 2.46.9: v = 'sup' | 'sub' | '')
  const add = (t, b, i, v = '') => { if (!t) return; const l = out[out.length - 1]; if (l && l.b === b && l.i === i && (l.v || '') === v) l.t += t; else out.push({ t, b, i, ...(v ? { v } : {}) }); };
  const walk = (n, b, i, v = '') => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { add(c.nodeValue.replace(/\u00a0/g, ' '), b, i, v); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName, st = c.style || {};
      if (tag === 'BR') { add('\n', b, i); continue; }
      const block = tag === 'DIV' || tag === 'P';
      if (block && out.length && !out[out.length - 1].t.endsWith('\n')) add('\n', b, i);
      const nb = b || tag === 'B' || tag === 'STRONG' || st.fontWeight === 'bold' || +st.fontWeight >= 600;
      const ni = i || tag === 'I' || tag === 'EM' || st.fontStyle === 'italic';
      const nv = tag === 'SUP' || st.verticalAlign === 'super' ? 'sup' : tag === 'SUB' || st.verticalAlign === 'sub' ? 'sub' : v;
      walk(c, nb && !(st.fontWeight === 'normal' || st.fontWeight === '400'), ni && st.fontStyle !== 'normal', nv);
    }
  };
  walk(root, false, false);
  if (out.length && out[out.length - 1].t.endsWith('\n') && root.lastChild?.tagName === 'BR') out[out.length - 1].t = out[out.length - 1].t.slice(0, -1);
  return out.filter(sp => sp.t).map(({ v, ...sp }) => v ? { ...sp, [v]: true } : sp);
}
// Bold / italic in the description editor: selected words get it; with just a cursor it sets bold/italic for what is
// typed next (tap B, then type) — the button shows the state, and it sticks until toggled again or the cursor is moved
// elsewhere (a tap on the same spot keeps it: browsers drop a toggled style on any tap, so it is re-applied).
export function formatSelection(kind) {
  if (!descEd) return false;
  const ed = descEd.ed, sel = window.getSelection();
  const inside = sel.rangeCount && ed.contains(sel.getRangeAt(0).commonAncestorContainer);
  ed.focus({ preventScroll: true });
  if (!inside) { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
  try { document.execCommand('styleWithCSS', false, false); } catch { }
  if (sel.isCollapsed) { descEd.toggleTyping(kind); return true; }
  descEd.pend = null;
  document.execCommand(kind === 'b' ? 'bold' : 'italic');
  ed.dispatchEvent(new Event('input'));
  return true;
}
export const richEditing = () => !!descEd;
// The page arrows moved to another page while the description editor is open: edit that page's description instead.
export function descFollow(entry) {
  if (!descEd || !entry || entry.key === descEd.key) return;
  const o = entry.objs.find(x => x.description), pv = viewFor(entry.key);
  if (o && pv) openDescEditor(o, pv); else closeSheet();
}

// ---- description editor: its own roomy sheet (photo descriptions + the title-page summary) ----
// A clean typing area with the keyboard fully visible; what is typed renders under the photo as you type.
let descEd = null; // { ed, o, key }
const DESC_SIZES = [9, 10, 11, 12, 14, 16];
export function openDescEditor(o, pv) {
  commitInline();
  const key = pv.key; let changed = false, ed;
  const idx = S.pages.findIndex(e => e.key === key);
  const nPhoto = S.pages.slice(0, idx + 1).filter(e => e.report === 'photo').length;
  const title = o.summary ? 'Report summary' : `Description · photo ${nPhoto}`;
  const cur = () => findObj(key, o.id);
  const touch = () => { if (!changed) { checkpoint(); changed = true; S.dirty = true; } };
  const sync = () => { const t = cur(); if (!t) return; fitText(t); emit('objs', key); fitNote(); };
  let note, tools;
  const fitNote = () => {
    const e = S.pages.find(x => x.key === key); if (!e || !note) return;
    const low = Math.min(...e.objs.filter(x => x.type === 'text' || x.type === 'panel').map(x => x.rect[1]));
    const over = low < 36;
    note.textContent = over ? 'Too long for this page – the end runs past the bottom margin. Shorten it or pick a smaller size.' : (cur()?.text.trim() ? 'Fits on the page.' : (o.summary ? 'Optional – leave it empty and nothing prints.' : 'Leave it empty and nothing prints under the photo.'));
    note.classList.toggle('warn', over);
  };
  const styleEd = () => { const t = cur(); if (!t || !ed) return; const cf = cssFont({ ...t, bold: false, italic: false }); ed.style.fontFamily = `"${cf.family}"`; ed.style.textAlign = t.align === 'center' ? 'center' : 'left'; };
  const buildTools = () => {
    const t = cur(); if (!t) return;
    const F = FAMILIES[FAMILIES[t.family] ? t.family : 'sans'], hasB = F.has[1], hasI = F.has[2];
    const keep = (b) => { b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('mousedown', (e) => e.preventDefault()); return b; }; // keep the selection in the text
    const bB = keep(el('button', { type: 'button', class: 'tg big', text: 'B', 'aria-label': 'Bold', disabled: !hasB, title: hasB ? 'Bold (selected words, or all)' : `No bold face in ${F.name}`, onclick: () => formatSelection('b') }));
    const bI = keep(el('button', { type: 'button', class: 'tg big', html: '<i>I</i>', 'aria-label': 'Italic', disabled: !hasI, title: hasI ? 'Italic (selected words, or all)' : `No italic face in ${F.name}`, onclick: () => formatSelection('i') }));
    const fam = el('select', { class: 'sel', 'aria-label': 'Font' });
    fontOptions(fam, t.family);
    fam.onchange = () => { touch(); const x = cur(); x.family = fam.value; styleEd(); sync(); buildTools(); ed.focus({ preventScroll: true }); };
    const sizes = el('div', { class: 'grp' }, ...DESC_SIZES.map(v => keep(el('button', { type: 'button', class: 'tg', text: String(v), 'aria-label': v + ' point', 'aria-pressed': String(Math.abs(t.size - v) < 0.01), onclick: () => { touch(); cur().size = v; sync(); buildTools(); } }))));
    tools.innerHTML = '';
    tools.append(bB, bI, fam, sizes);
    if (!hasB || !hasI) tools.append(el('span', { class: 'info warn', text: `${F.name} has no ${!hasB && !hasI ? 'bold or italic' : !hasB ? 'bold' : 'italic'} face – shown and saved without it.` }));
    markBI();
  };
  const qs = (cmd) => { try { return document.queryCommandState(cmd); } catch { return false; } };
  // where the cursor is, as a character offset into the text (two DOM spots that look the same count as the same)
  const caretAt = () => { const sl = window.getSelection(); if (!ed || !sl.rangeCount || !sl.isCollapsed || !ed.contains(sl.anchorNode)) return null; const r = document.createRange(); r.selectNodeContents(ed); r.setEnd(sl.anchorNode, sl.anchorOffset); return r.toString().length; };
  const applyPend = () => { const pd = descEd?.pend; if (!pd) return; for (const [k, cmd] of [['b', 'bold'], ['i', 'italic']]) if (qs(cmd) !== pd[k]) { try { document.execCommand(cmd); } catch { } } };
  const markBI = () => { if (!tools) return; const pd = descEd?.pend; for (const [lab, cmd, k] of [['Bold', 'bold', 'b'], ['Italic', 'italic', 'i']]) { const b = tools.querySelector(`[aria-label="${lab}"]`); const on = pd ? pd[k] : document.activeElement === ed && qs(cmd); if (b) b.setAttribute('aria-pressed', String(!!on)); } };
  const toggleTyping = (kind) => {
    const at = caretAt(), live = descEd.pend && descEd.pend.at === at ? descEd.pend : null; // a pending style counts only where it was set
    const pd = live || { b: qs('bold'), i: qs('italic') };
    descEd.pend = { b: pd.b, i: pd.i, [kind]: !pd[kind], at };
    applyPend(); markBI();
  };
  // after a tap / arrow key: same spot → put the chosen style back; another spot → forget it, show that spot's style
  const caretCheck = () => { const pd = descEd?.pend; if (!pd) return markBI(); const at = caretAt(); if (at === null) return; if (at === pd.at) applyPend(); else descEd.pend = null; markBI(); };
  const caretMoved = () => setTimeout(caretCheck, 0);
  const onSel = () => { if (descEd?.ed === ed) caretCheck(); }; // phones place the cursor after the touch ends: watch the selection itself
  openSheet(title, (b) => {
    tools = el('div', { class: 'row desc-tools' });
    ed = el('div', { class: 'desc-ed rich', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': title, 'data-ph': o.summary ? 'A few lines about this report' : 'What does this photo show?', spellcheck: 'true', autocapitalize: 'sentences' });
    ed.innerHTML = spansToHtml(o);
    ed.addEventListener('beforeinput', (e) => { if (descEd?.pend && /^insert(Text|CompositionText|ReplacementText|FromComposition)?$/.test(e.inputType || '')) applyPend(); });
    ed.addEventListener('pointerup', caretMoved); ed.addEventListener('keyup', (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) caretMoved(); });
    ed.addEventListener('input', () => {
      if (descEd?.pend) { const at = caretAt(); if (at !== null) descEd.pend.at = at; } // typing moves the cursor along with the style
      const t = cur(); if (!t) return;
      touch();
      t.spans = htmlToSpans(ed); t.text = t.spans.map(sp => sp.t).join('');
      if (!t.text.trim()) { t.text = ''; t.spans = []; }
      sync(); markBI();
    });
    ed.addEventListener('paste', (e) => { e.preventDefault(); const txt = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, txt); });
    ed.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSheet(); return; }
      if ((e.ctrlKey || e.metaKey) && /^[bi]$/i.test(e.key)) { e.preventDefault(); formatSelection(e.key.toLowerCase()); }
    });
    note = el('p', { class: 'hint desc-fit' });
    b.append(tools, ed, note, el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'desc-done', text: 'Done', onclick: () => closeSheet() })));
    buildTools(); styleEd(); fitNote();
  }, { kind: 'desc', onClose: () => {
    document.removeEventListener('selectionchange', onSel);
    descEd = null; document.body.classList.remove('desc-open');
    const t = cur(); if (t && !t.text.trim()) { t.text = ''; t.spans = []; }
    if (V.selected === o.id) select(null, null); // Done: nothing left selected, no leftover toolbar
    emit('objs', key); renderProps();
  } });
  descEd = { ed, o, key, pend: null, toggleTyping };
  document.body.classList.add('desc-open');
  document.addEventListener('selectionchange', onSel);
  ed.focus({ preventScroll: true }); // synchronous: iPhone only opens the keyboard inside the tap
  const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  renderProps();
}
// Words in several looks (3.3.0): the typing box under them has one font, so its own cursor and choice stood beside the letters. They are
// drawn here where the letters are, and a click or tap finds the letter under it.
function richPlaces(t) { // for each place in the text: its line, x and size (points, from the box's corner)
  const R = layoutRich(t), drops = lineDrops(t, R), W = frame(t.rect, t.rot || 0).W, text = t.text || '', at = new Array(text.length + 1).fill(null); let p = 0;
  R.forEach((L, i) => {
    const gaps = L.segs.reduce((n, s) => n + (s.t.match(/\s+/g) || []).length, 0), jw = t.align === 'justify' && !L.end && gaps ? (W - 1 - (!i && t.indent ? t.indent : 0) - L.w) / gaps : 0;
    let x = t.align === 'center' ? Math.max(0, (W - L.w) / 2) : !i && t.indent ? t.indent : 0; const str = L.segs.map(s => s.t).join('');
    if (str) { const q = text.indexOf(str, p); if (q >= 0) { for (let k = p; k < q; k++) at[k] ??= i && at[p - 1] ? { ...at[p - 1] } : { i, x, y: drops[i], s: t.size }; p = q; } }
    for (const s of L.segs) { const f = segFace(t, s), up = scriptShift(s, t.size * (s.z || 1)); let run = ''; for (const ch of s.t) { at[p] = { i, x: x + measure(run, f) + (jw > 0 ? jw * (run.match(/\s+/g) || []).length : 0), y: drops[i], s: f.size, up }; run += ch; p += ch.length; } x += measure(s.t, f) + (jw > 0 ? jw * (s.t.match(/\s+/g) || []).length : 0); at[p] = { i, x, y: drops[i], s: f.size, up }; }
    if (!str) at[p] ??= { i, x, y: drops[i], s: t.size };
    if (text[p] === '\n') p++;
  });
  let last = at.find(Boolean) || { i: 0, x: 0, y: 0, s: t.size }; for (let k = 0; k < at.length; k++) { if (at[k]) last = at[k]; else at[k] = { ...last }; } return at;
}
// the big typing window (3.8.0): words in several colours show their colours (and underline, and bold) in it – a typing box has one colour for all its text, so the words are
// drawn in a copy of the box right behind it, letter over letter, and the box's own letters are left clear
function dockInk(ta, t, light) {
  const on = t.spans?.some(s => s.c || s.u || s.b) && t.spans.map(s => s.t).join('') === ta.value; let box = ta.__ink;
  ta.classList.toggle('inked', !!on);
  if (!on) { box?.remove(); ta.__ink = null; return; }
  ta.style.color = 'transparent';
  if (!box) { box = ta.__ink = el('div', { class: 'inl-ink', 'aria-hidden': 'true' }); ta.addEventListener('scroll', () => { if (ta.__ink) ta.__ink.scrollTop = ta.scrollTop; }); }
  if (!box.isConnected) setTimeout(() => { if (ta.isConnected && ta.__ink === box) { ta.before(box); box.scrollTop = ta.scrollTop; } }, 0);
  const ink = (c) => light(c) ? '' : c, cs = getComputedStyle(ta); // (a phone's typing boxes have a letter size of their own)
  box.replaceChildren(...t.spans.map(s => el('span', { text: s.t, style: `color:${ink(s.c || t.color) || '#1a1a1a'};${s.u ? 'text-decoration:underline;' : ''}${s.b && !t.bold ? '-webkit-text-stroke:.5px currentColor;' : ''}` })), '\u200b');
  Object.assign(box.style, { top: ta.style.top, height: ta.style.height, fontFamily: ta.style.fontFamily, fontWeight: ta.style.fontWeight, fontStyle: ta.style.fontStyle, fontSize: cs.fontSize, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing });
  box.scrollTop = ta.scrollTop;
}
function ownCaret(ta, key, o) {
  const box = el('div', { class: 'inl-own', 'aria-hidden': 'true' }); let sig = '';
  const cur = () => { const t = findObj(key, o.id); return t?.spans?.length && ta.isConnected ? t : null; };
  const draw = () => {
    if (!ta.isConnected) { box.remove(); return false; }
    const t = cur(); ta.classList.toggle('styled', !!t); if (!t) { box.remove(); sig = ''; return true; }
    const a = ta.selectionStart, z = ta.selectionEnd, on = document.activeElement === ta || z > a, s = [a, z, on, ta.style.left, ta.style.top, V.zoom, t.text, t.size, JSON.stringify(t.spans)].join('|'); if (s === sig) return true; sig = s;
    if (!box.isConnected) ta.after(box); box.replaceChildren(); const at = richPlaces(t), Z = V.zoom, top = (c) => (c.y + ASC * t.size - (c.up || 0) - c.s * 0.86) * Z, high = (c) => c.s * 1.12 * Z;
    Object.assign(box.style, { left: ta.style.left, top: ta.style.top, transform: ta.style.transform.replace(/translateY\([^)]*\)/, '') });
    if (z > a) { let k = a; while (k < z) { const c0 = at[k]; let e = k, big = c0; while (e < z && at[e].i === c0.i) { if (at[e].s > big.s) big = at[e]; e++; } const c1 = e === z && at[z].i === c0.i ? at[z] : at[e - 1], w = Math.max(2, (c1.x - c0.x) * Z + (e === z && at[z].i === c0.i ? 0 : 4)); box.append(el('div', { class: 'own-sel', style: `left:${c0.x * Z}px;top:${top(big)}px;width:${w}px;height:${high(big)}px` })); k = Math.max(e, k + 1); } }
    else if (on) { const c = at[a]; box.append(el('div', { class: 'own-caret', style: `left:${c.x * Z - 1}px;top:${top(c)}px;height:${high(c)}px;background:${t.color}` })); }
    return true;
  };
  const tick = () => { if (draw()) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  const index = (e) => { const t = cur(); if (!t || (t.rot || 0) || (parseFloat((ta.style.transform.match(/rotate\(([-\d.]+)/) || [])[1]) || 0)) return null; const r = ta.parentElement.getBoundingClientRect(), x = (e.clientX - r.left - parseFloat(ta.style.left)) / V.zoom, y = (e.clientY - r.top - parseFloat(ta.style.top)) / V.zoom, at = richPlaces(t); let best = 0, bd = Infinity; at.forEach((c, k) => { const mid = c.y + t.size * 0.5, d = Math.abs(y - mid) * 4 + Math.abs(x - c.x); if (d < bd - 1e-6) { bd = d; best = k; } }); return best; };
  // a mouse: press, drag, Shift+click – by our own places; a finger: a tap places the cursor, holding to choose words stays the phone's
  let from = null;
  ta.addEventListener('mousedown', (e) => { if (e.button || e.detail > 1 || !cur()) return; const k = index(e); if (k == null) return; e.preventDefault(); ta.focus({ preventScroll: true }); from = e.shiftKey ? ta.selectionStart : k; ta.setSelectionRange(Math.min(from, k), Math.max(from, k)); });
  const move = (e) => { if (from == null) return; if (!ta.isConnected) { off(); return; } const k = index(e); if (k != null) ta.setSelectionRange(Math.min(from, k), Math.max(from, k), k < from ? 'backward' : 'forward'); }, up = () => { if (from != null) { from = null; ta.dispatchEvent(new Event('select')); } if (!ta.isConnected) off(); }, off = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  ta.addEventListener('dblclick', (e) => { if (!cur()) return; const k = index(e); if (k == null) return; const v = ta.value; let a = k, z = k; while (a > 0 && /[\p{L}\p{N}_'’-]/u.test(v[a - 1])) a--; while (z < v.length && /[\p{L}\p{N}_'’-]/u.test(v[z])) z++; if (z > a) { ta.setSelectionRange(a, z); ta.dispatchEvent(new Event('select')); } });
}
export function openText(o, pv, isNew) {
  commitInline(); closeSheet(true);
  // text carried on from the page before (2.43.0): it is edited where it comes from
  if (o.carried) { const i = S.pages.findIndex(p => p.key === o.carried.from); toast(o.block ? `This table or picture was pushed on from page ${i + 1} – it goes back when the text there is shortened.` : `This text continues from page ${i + 1} – edit it there.`); if (i >= 0) scrollToPage(i); return; }
  // a line moved down by an edit above it: tapping it edits its whole paragraph (if it is one), where it now is
  if (o.type === 'textedit' && o.moved) {
    const L = pv.lines?.find(l => l.id === o.lineId), P = L && Flow.paragraphFor(pv, L);
    if (P) { const d = o.flowDy || 0, ids = new Set(P.lines.map(l => l.id)); checkpoint(); pv.entry.objs = pv.entry.objs.filter(z => !(z.moved && ids.has(z.lineId))); return editParagraph(pv, P, d); }
    o.moved = false; // now an edit of its own, where it was moved to
    if (L && o.text === o.orig && !(o.rot || 0)) { // the PDF's fonts may have come since it was moved (3.3.0)
      const m = lineObject(pv, L).o; if (m.family !== o.family || JSON.stringify(m.spans) !== JSON.stringify(o.spans)) { Object.assign(o, { family: m.family, bold: m.bold, italic: m.italic, srcFont: m.srcFont }); setSpans(o, m.spans); fitText(o); }
      spansLater(pv, [L], o);
    }
    if (L && !o.wrapW) { const cw = Flow.cellOf(pv.entry, L); if (cw) { o.wrapW = +cw.toFixed(2); o.cell = true; } } // (a table's cell: wraps in its column)
  }
  if (o.description) return openDescEditor(o, pv);
  const key = pv.key; let changed = false;
  const ta = el('textarea', { class: 'inl-ed', rows: 1, spellcheck: 'true', autocapitalize: 'sentences', 'aria-label': o.placeholder || 'Text', placeholder: o.placeholder || 'Type here' });
  ta.value = o.text || '';
  // phone, text drawn too small to read or tap into (under 12 px): typed in a box docked at the top, in large letters
  // wrapping to the screen; the page shows the result as it is typed (2.41.2)
  const docked = window.innerWidth < 900 && o.size * V.zoom < 12;
  const light = (c) => { const m = /^#([0-9a-f]{6})$/i.exec(c || ''); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 200; }; // (white text: shown dark in the box)
  if (docked) ta.classList.add('inl-dock');
  const place = () => {
    const t = findObj(key, o.id); if (!t) return;
    const view = viewFor(key); if (!view?.vp) return;
    if (docked) {
      const mt = $('#main').getBoundingClientRect().top, cf = cssFont(t);
      Object.assign(ta.style, { top: mt + 8 + 'px', fontFamily: `"${cf.family}", system-ui, sans-serif`, fontWeight: cf.weight, fontStyle: cf.style, color: light(t.color) ? '' : t.color, caretColor: light(t.color) ? '#1a1a1a' : t.color });
      ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, Math.round(window.innerHeight * 0.3)) + 'px';
      dockInk(ta, t, light);
      return;
    }
    const f = frame(t.rect, t.rot || 0), z = V.zoom, cf = cssFont(t);
    const [ax, ay] = view.vp.convertToViewportPoint(f.ax, f.ay);
    const ang = (((t.rot || 0) - effRot(view.entry, view.meta)) % 360 + 360) % 360;
    const lh = lineH(t), sh = baselineShift(cf, lh / t.size) * t.size * z;
    Object.assign(ta.style, {
      left: ax + 'px', top: ay + 'px', width: (t.wrapW ? t.wrapW * z + 2 : Math.max(f.W * z + t.size * z * 1.5, 60)) + 'px', height: Math.max(f.H * z, lh * z) + 4 + 'px',
      whiteSpace: t.wrapW ? 'pre-wrap' : 'pre', overflowWrap: t.wrapW ? 'break-word' : 'normal', textAlign: t.align === 'center' ? 'center' : t.align === 'justify' ? 'justify' : 'left', textIndent: (t.indent && t.align !== 'center' ? t.indent * z : 0) + 'px',
      fontFamily: `"${cf.family}"`, fontWeight: cf.weight, fontStyle: cf.style, fontSize: t.size * z + 'px', letterSpacing: t.track ? t.track * t.size * z + 'px' : '', lineHeight: lh * z + 'px', color: t.spans?.length ? 'transparent' : t.color, caretColor: t.color, // styled words: the page shows them, under the typing
      background: t.spans?.length ? 'transparent' : '',
      transform: `rotate(${-ang}deg) translateY(${-sh}px)${t.q ? ` scaleX(${t.q})` : ''}`,
    });
    if (t.comb) { const p = t.comb.pitch * z, fs = t.size * z, [tx, ty] = view.vp.convertToViewportPoint(t.rect[0], t.rect[3]), hh = (t.rect[3] - t.rect[1]) * z; Object.assign(ta.style, { left: tx + 'px', top: ty + 'px', width: (t.rect[2] - t.rect[0]) * z + 'px', height: hh + 'px', fontFamily: '"Cousine"', fontSize: fs + 'px', lineHeight: hh + 'px', letterSpacing: p - fs * 0.6001 + 'px', textIndent: (p - fs * 0.6) / 2 + 'px', color: 'transparent', background: 'transparent', transform: 'none' }); } // (the page shows the letters, in their boxes)
  };
  let prev = ta.value;
  // the box's own typing history (2.43.2): Ctrl/⌘+Z takes back a word at a time, the same in every browser (Chrome's
  // own undo split it into single letters here, as the page around the box changes at each letter)
  const hist = { back: [], fwd: [], at: 0, kind: '', sel: [ta.value.length, ta.value.length] };
  ta.__hist = hist;
  ta.addEventListener('beforeinput', (e) => {
    const now = Date.now(), kind = /^delete/.test(e.inputType || '') ? 'del' : 'ins', ch = e.data || '';
    const newWord = kind === 'ins' && /\s/.test(ch) && hist.kind === 'ins' && !hist.space; // (a space after a word: the word is a step)
    if (!hist.back.length || kind !== hist.kind || now - hist.at > 1200 || newWord || /Paste|Drop|Replacement/.test(e.inputType || '')) {
      hist.back.push({ v: ta.value, s: [ta.selectionStart, ta.selectionEnd] }); if (hist.back.length > 200) hist.back.shift();
    }
    hist.fwd.length = 0; hist.at = now; hist.kind = kind; hist.space = kind === 'ins' && /\s/.test(ch);
  });
  const applyValue = (v, sel) => { ta.value = v; try { ta.setSelectionRange(...sel); } catch { } ta.dispatchEvent(new Event('input')); hist.at = 0; hist.kind = ''; };
  ta.__undoTyping = () => { if (!hist.back.length) return false; const b = hist.back.pop(); hist.fwd.push({ v: ta.value, s: [ta.selectionStart, ta.selectionEnd] }); applyValue(b.v, b.s); return true; };
  ta.__redoTyping = () => { if (!hist.fwd.length) return false; const f = hist.fwd.pop(); hist.back.push({ v: ta.value, s: [ta.selectionStart, ta.selectionEnd] }); applyValue(f.v, f.s); return true; };
  ta.addEventListener('input', () => {
    // (2.45.7) spaces of other kinds – a no-break space an iPhone keyboard, a paste or a typing tool may put in – become
    // ordinary spaces: kept, the words around them could not wrap (a whole sentence ran past the margin) and the space
    // could go missing where the PDF's own font has no such letter
    if (/[\u00a0\u2007\u202f\u2000-\u200a\u205f\u3000]/.test(ta.value)) { const a = ta.selectionStart, z = ta.selectionEnd; ta.value = ta.value.replace(/[\u00a0\u2007\u202f\u2000-\u200a\u205f\u3000]/g, ' '); try { ta.setSelectionRange(a, z); } catch { } }
    const t = findObj(key, o.id); if (!t) return;
    if ((!changed && !isNew) || inl?.restep) { checkpoint(); if (inl) inl.restep = false; } // (typing after a style change is a step of its own to undo)
    changed = true;
    // a row with dot leaders (a contents page, a price list – “A-12 ……… Gauge set ……… P9”, 2.46.9): the dots
    // give way to what is typed, or fill in after it, so the row keeps its width and the page number stays in its column
    if (t.type === 'textedit' && !t.wrapW && /\.{4,}/.test(t.orig || '') && /\.{4,}/.test(ta.value)) {
      const goal = measure(t.orig, t), dot = measure('.', t), c = ta.selectionStart;
      const runs = [...ta.value.matchAll(/\.{4,}/g)], run = runs.find(m => m.index >= c) || runs[runs.length - 1];
      const n = Math.round((measure(ta.value, t) - goal) / dot);
      if (n && run) {
        const len = Math.max(3, run[0].length - n), v = ta.value.slice(0, run.index) + '.'.repeat(len) + ta.value.slice(run.index + run[0].length);
        if (v !== ta.value) { const z = ta.selectionEnd, d = len - run[0].length, at = run.index < c; ta.value = v; try { ta.setSelectionRange(c + (at ? d : 0), z + (at ? d : 0)); } catch { } }
      }
    }
    if (t.spans?.length) t.spans = spansAfterEdit(t.spans, prev, ta.value); // styled words keep their style as you type
    if (t.comb) { const n = t.comb.bars.length - 1, v = ta.value.replace(/\n/g, ' '); if (v.length > n || v !== ta.value) { const a = ta.selectionStart; ta.value = v.slice(0, n); try { ta.setSelectionRange(a, a); } catch { } if (v.trimEnd().length > n) toast(`All ${n} boxes are full.`); } }
    t.text = ta.value; prev = ta.value;
    // (2.45.7) one line grown past its column or the page's edge: wrap at its column width so two-column
    // headings never collide into the adjacent column and nothing is lost past the page edge when saved
    wrapGrown(viewFor(key), t);
    fitText(t); place(); emit('objs', key);
    clearTimeout(ta.__kv); ta.__kv = setTimeout(keepEditedVisible, 160); // (a new line typed: kept in view, 2.43.5)
  });
  // the words chosen (for B, I and colour on just them): remembered, as a tap on a button may move the focus
  let selT = 0;
  const keepSel = () => {
    if (inl?.ta !== ta || document.activeElement !== ta) return;
    const was = inl.sel; inl.sel = [ta.selectionStart, ta.selectionEnd];
    if (!was || was[0] !== inl.sel[0] || was[1] !== inl.sel[1]) { clearTimeout(selT); selT = setTimeout(() => { if (inl?.ta === ta) renderProps(); }, 150); } // B / I show the words chosen
  };
  for (const ev of ['select', 'keyup', 'pointerup', 'mouseup', 'touchend', 'input']) ta.addEventListener(ev, () => setTimeout(keepSel, 0));
  document.addEventListener('selectionchange', keepSel); setTimeout(() => { if (inl?.ta === ta) inl.unsel = () => document.removeEventListener('selectionchange', keepSel); }, 0);
  if (!docked) ownCaret(ta, key, o);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ta.blur(); setTimeout(() => { if (inl?.ta === ta) commitInline(); if (!document.activeElement?.classList?.contains('inl-ed')) select(null, null); }, 30); } }); // Escape ends editing and lets go of the text – one press (2.43.10: a second was needed for the bar)
  // Tab / Shift+Tab in a table's cell: the next / the cell before opens (row by row), as in a spreadsheet (2.42.0)
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || !inl) return;
    const t = findObj(key, o.id); if (!t?.cell || !t.lineId) return;
    const pv2 = viewFor(key), nx = Flow.nextCell(pv2?.entry, t.lineId, e.shiftKey ? -1 : 1);
    e.preventDefault();
    if (!nx || !pv2) { toast(e.shiftKey ? 'This is the table’s first cell.' : 'This is the table’s last cell.'); return; }
    commitInline();
    const had = pv2.entry.objs.find(z => z.type === 'textedit' && !z.moved && (z.lineId === nx.id || z.lineIds?.includes(nx.id)));
    if (had) openText(had, pv2); else editLine(pv2, nx);
  });
  // Ctrl/⌘+Z: the typing is undone by the box itself; once back to the text as it was styled, the style change is
  // undone too – the app's own undo, as the header button – and the box opens again where it was (2.42.0)
  ta.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'u' && !e.shiftKey) { e.preventDefault(); document.querySelector('#propbar [data-act="text-u"]')?.click(); return; }
    const isUndo = k === 'z' && !e.shiftKey, isRedo = (k === 'z' && e.shiftKey) || k === 'y';
    if (!isUndo && !isRedo) return;
    e.preventDefault(); // (the box's own history, then the style steps – never the browser's, letter by letter)
    if (isUndo) {
      if (inl?.styledAt != null && ta.value === inl.styledAt) { stepStyle(undoState); return; }
      if (!ta.__undoTyping()) toast('Nothing more to undo in this box – press Escape, then Undo at the top for earlier changes.');
    } else {
      if (ta.__redoTyping()) return;
      if (inl?.unstyled != null && ta.value === inl.unstyled) { stepStyle(redoState); return; }
      toast('Nothing to redo in this box.');
    }
  });
  ta.addEventListener('blur', () => setTimeout(() => { if (inl && inl.ta === ta && document.activeElement !== ta && !(Date.now() < (inl.hold || 0))) commitInline(); }, 120));
  S.editingId = o.id; S.editDocked = docked; editing = { o, key }; document.body.classList.add('inl-open'); document.body.classList.toggle('inl-docked', docked); // the tip banner steps aside: its frosted glass over the line looked like doubled letters
  (docked ? document.body : pv.el).append(ta);
  inl = { ta, o, key, place, docked, at: performance.now(), fresh: isNew ? undoDepth() : -1 };
  // Escape or a click away closes the text even when the focus went to a button of the bar (2.41.5: it stayed open)
  const escAny = (ev) => { if (ev.key === 'Escape' && inl?.ta === ta && document.activeElement !== ta && !document.querySelector('#sheet:not([hidden])')?.offsetParent) { ev.preventDefault(); ev.stopPropagation(); commitInline(); select(null, null); } }; // (this Escape closes the text, and no more: with the line only looked at and gone, it went on to leave Edit text too, 3.8.1)
  const away = (ev) => { if (inl?.ta !== ta || ev.target === ta || ev.target.closest?.('#propbar, #sheet, #toast, .sym-panel, .pick-cover, header, .topbar, #tabs, .sw, input, select, button')) return;
    // the grey around the pages: done – whether or not the box lost its focus (a pan on it keeps the focus) (2.43.10)
    if (!ev.target.closest?.('.page')) { setTimeout(() => { if (inl?.ta === ta) { commitInline(); select(null, null); } }, 0); return; }
    // a tap on another line or row of boxes (3.7.2): this text is finished when the tap lands there, not as the finger comes down – the places to tap were drawn anew
    // under the finger, the tap was lost, and a second one was needed
    if (V.textEditMode && !ev.target.closest('.handle, .fw')) { inl.hold = Date.now() + 2500; const done = () => { clearTimeout(late); document.removeEventListener('pointerup', done, true); document.removeEventListener('pointercancel', done, true); setTimeout(() => { if (inl?.ta !== ta) return; inl.hold = 0; if (document.activeElement !== ta) commitInline(); }, 90); }; const late = setTimeout(done, 2600); document.addEventListener('pointerup', done, true); document.addEventListener('pointercancel', done, true); return; }
    if (document.activeElement !== ta) setTimeout(() => { if (inl?.ta === ta && document.activeElement !== ta) commitInline(); }, 0); };
  document.addEventListener('keydown', escAny, true); document.addEventListener('pointerdown', away, true);
  inl.unaway = () => { document.removeEventListener('keydown', escAny, true); document.removeEventListener('pointerdown', away, true); };
  place(); emit('objs', key);
  ta.focus({ preventScroll: true }); // synchronous: iPhone only opens the keyboard inside the tap
  ta.setSelectionRange(ta.value.length, ta.value.length);
  setTimeout(keepEditedVisible, 350);
}
let editTipTimer = 0;
// Edit text mode: convert the PDF's embedded fonts used on this page ahead of the tap (a few ms each, once per font)
// A searchable scan (2.46.4): a picture of the page with its words as an invisible text layer (render mode 3) on top.
// An edit there must hide the words in the picture (the cover stays) and be set in a real font – the layer's own font
// often has empty or missing letters – and Save must not move the invisible words (the seen ones are in the picture).
export function checkHiddenText(pv) {
  const e = pv.entry; if (!e.src || e.hiddenText !== undefined || !pv.meta?.page) return;
  hiddenKnown(e).then((scan) => { if (scan && pv.el?.isConnected && !inl) { Flow.forget(e.key); pv.buildTextBoxes?.(true); Flow.pageCtx(e).catch(() => { }); } }); // (its lines are joined in another way: read again)
}
const looking = new Map();
export function hiddenKnown(e) { // is the page's text the invisible words of a searchable scan?
  if (!e.src || e.hiddenText !== undefined && !looking.has(e.key)) return Promise.resolve(!!e.hiddenText);
  if (looking.has(e.key)) return looking.get(e.key);
  e.hiddenText = false;
  const p = pageMeta(e).then((m) => m.page.getOperatorList()).then((ol) => {
    const O = pdfjsLib.OPS, SHOWS = new Set([O.showText, O.showSpacedText, O.nextLineShowText, O.nextLineSetSpacingShowText]);
    let mode = 0, shown = 0, hidden = 0, pics = 0; const stack = [];
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i];
      if (fn === O.save) stack.push(mode); else if (fn === O.restore) mode = stack.length ? stack.pop() : mode;
      else if (fn === O.setTextRenderingMode) mode = ol.argsArray[i][0];
      else if (SHOWS.has(fn)) { shown++; if (mode === 3 || mode === 7) hidden++; }
      else if (fn === O.paintImageXObject || fn === O.paintJpegXObject || fn === O.paintInlineImageXObject) pics++;
    }
    for (const x of S.pages) if (x.src === e.src && x.idx === e.idx) x.hiddenText = shown > 0 && pics > 0 && hidden / shown > 0.8;
    return !!e.hiddenText;
  }).catch(() => { e.hiddenText = undefined; return false; }).finally(() => looking.delete(e.key));
  looking.set(e.key, p); return p;
}
// can the page be read from its picture now (3.4.1)? Drawn, known to be a scan or not, and a scan's picture fine enough
const readable = (pv) => pv.aside || !('drawn' in pv) || pv.drawn && (!pv.entry.src || pv.entry.hiddenText !== undefined && solid(pagePic(pv))) && !looking.has(pv.entry.key) && (!pv.entry.hiddenText || pv.fine && inked(pagePic(pv)));
async function makeReadable(pv) { if (!(await pv.whenDrawn())) return false; const scan = await hiddenKnown(pv.entry).catch(() => false); pv.entry.hiddenText ??= false; if (scan) {
    for (let i = 0; i < 4 && !inked(pv.canvas) && pv.el?.isConnected; i++) { await new Promise(r => setTimeout(r, 120 + 250 * i)); try { if (!pv.task) pv.meta?.page?.cleanup?.(); } catch { } await pv.render(true); await pv.whenDrawn(); } // (drawn without its picture: once more)
    await pv.makeFine(); if (pv.sharp && !inked(pv.sharp)) { pv.dropFine(); await new Promise(r => setTimeout(r, 250)); await pv.makeFine(); }
  } return true; }
// tapped before that (a page still being drawn): opened as soon as it is – the last tap only, on the line that is there then
let waitTap = 0;
async function whenReadable(pv, x, y, L, off) { // (off: the touch was beside the line L – boxes there come first)
  const my = ++waitTap, e = pv.entry; await makeReadable(pv); if (my !== waitTap || inl || !V.textEditMode || !pv.el?.isConnected || viewFor(e.key) !== pv) return;
  if (!readable(pv)) { toast('This page is still being drawn – tap the line again in a moment.'); return; }
  const ls = await linesOn(e); if (my !== waitTap || inl) return; pv.lines = ls; if (off && editBoxesAt(pv, x, y)) return;
  const hit = L && ls.find(l => l.id === L.id && l.str === L.str) || ls.find(l => !(l.angle || 0) && x >= l.rect[0] - 1 && x <= l.rect[2] + 1 && y >= l.rect[1] - 1 && y <= l.rect[3] + 1);
  if (hit) editLine(pv, hit); else editBoxesAt(pv, x, y);
}
// a page as lineObject needs it: the one on screen, or – not shown yet – drawn aside (3.4.0: a page never looked at gave its replaced
// words a plain font on a plain white patch)
async function viewOrDrawn(e, aside) {
  const pv = viewFor(e.key); if (pv?.renderedScale && pv.vp && pv.meta) { pv.lines ??= await linesOn(e); return pv; }
  if (aside.has(e.key)) return aside.get(e.key);
  const meta = await pageMeta(e), vp = viewport(e, meta, Math.min(2, Math.sqrt(5e6 / Math.max(1, (meta.view[2] - meta.view[0]) * (meta.view[3] - meta.view[1]))))), c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  const scan = meta.page && await hiddenKnown(e).catch(() => false); for (let i = 0; meta.page && i < 4; i++) { await meta.page.render({ canvasContext: g, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise; if (!scan || inked(c)) break; await new Promise(r => setTimeout(r, 150 + 250 * i)); }
  const q = { entry: e, key: e.key, meta, vp, canvas: c, renderCount: 1, aside: true, lines: await linesOn(e), vpRect: (r) => { const z = vp.convertToViewportRectangle(r); return [Math.min(z[0], z[2]), Math.min(z[1], z[3]), Math.max(z[0], z[2]), Math.max(z[1], z[3])]; } };
  aside.set(e.key, q); return q;
}
const linesOn = async (e) => { const l = e.src ? await textLines(e).catch(() => []) : []; return l.length || !e.ocr?.words?.length ? l : ocrLines(e); };
// the PDF's own fonts of a line, made ready
async function fontsOf(pv, L) {
  if (!L.ocr && !pv.entry.hiddenText) await Promise.race([Flow.pageCtx(pv.entry), new Promise(r => setTimeout(r, 1500))]).catch(() => { });
  const co = pv.meta?.page?.commonObjs; if (!co || L.ocr || pv.entry.hiddenText) return;
  for (const fn of new Set([L.fontName, ...(L.items || []).map(i => i.fontName).filter(Boolean)])) { let fi = null; try { if (co.has(fn)) fi = co.get(fn); } catch { } if (fi?.data) await Promise.race([DocFonts.familyFor(fi, pv.entry.src, knownByWidth(pv, fn, identifyFont(fi.name || '', fi, lineFam(L, fn)))), new Promise(r => setTimeout(r, 4000))]).catch(() => { }); }
}
export async function warmFonts(pv, lines) {
  await Promise.race([Flow.pageCtx(pv.entry), new Promise(r => setTimeout(r, 1500))]).catch(() => { }); // (the letters' spacing known first: a font is told by its widths)
  checkHiddenText(pv);
  const co = pv.meta?.page?.commonObjs; if (!co || !pv.entry.src) return;
  const seen = new Set();
  for (const L of lines) {
    if (L.ocr) continue;
    for (const fn of new Set([L.fontName, ...(L.items || []).map(i => i.fontName).filter(Boolean)])) { // (every font in the line: a line can mix them)
      if (seen.has(fn)) continue; seen.add(fn);
      let fi = null; try { if (co.has(fn)) fi = co.get(fn); } catch { }
      if (fi?.data) DocFonts.familyFor(fi, pv.entry.src, knownByWidth(pv, fn, identifyFont(fi.name || '', fi, lineFam(L, fn))));
    }
  }
}
// Edit an existing line: cover it and retype with a matched standard font.
// The object that retypes an existing line (cover + matched font), not yet added. Used to edit a line, and by Flow to
// move a line that is pushed down by an edit above it.
// a font without a name we know: by the widths of its letters all over the page (3.9.0). It may say it is a typewriter's and not be one; and it may be a face we have, under no name –
// a digit it lacks then comes from that face, not from one with narrower digits
function knownByWidth(pv, fn, id) {
  if (id.kind !== 'guess' && id.kind !== 'unknown') return id;
  const its = (pv.lines || []).filter(l => !l.ocr && !l.angle).flatMap(l => (l.items || []).map(i => ({ ...i, y: i.y ?? l.y }))).filter(i => i.fontName === fn && i.w > 0 && i.size && !i.sup && !i.sub && i.str.trim().length > 1 && i.str === i.str.trim()).slice(0, 400), per = its.map(i => i.w / i.str.length / i.size).sort((a, b) => a - b);
  let fixed = per.length < 2 || per.at(-1) < per[0] * 1.03;
  if (fixed && id.family === 'mono' && /sans|serif|roman/i.test(id.pdfName || '') && !/mono|code|typewriter|courier/i.test(id.pdfName || '') && !its.some(i => /\p{L}/u.test(i.str))) fixed = false; // (3.10.3 / 1.17.3: digits alone are as wide as each other in most fonts – a “…Sans” that has only them here is no typewriter's)
  if (id.family === 'mono' && fixed) return id;
  const bare = its.map(i => ({ str: i.str, w: (i.w - (Flow.spacingAt(pv.entry, i.x, i.y, i.size)?.tc || 0) * (i.str.length - 1)) / i.size })), k = byWidths(bare, id.bold, id.family === 'mono' ? null : id.family); if (k && FAMILIES[k]) return { ...id, family: k };
  return id.family === 'mono' ? { ...id, family: 'sans' } : id;
}
// the space between a line's letters, as it is in the PDF (3.9.0): what its words are wider than their letters. Typed words closed up where the PDF had them apart
function trackOf(pv, L, o) {
  if (L.ocr || L.angle || pictureWords(pv, L) || o.q || /[\u0590-\u08ff\u0900-\u1cff\ufb1d-\ufefc]/.test(L.str)) return 0;
  const co = pv.meta?.page?.commonObjs, own = (fn) => { try { return co?.has(fn) ? DocFonts.ready(co.get(fn), pv.entry.src) : null; } catch { return null; } }; let e = 0, n = 0, set = null; const each = [];
  for (const it of L.items || []) { const s = it.str.trim(); if (!s || it.sup || it.sub || !(it.w > 0) || s !== it.str) continue; const z = it.size || L.size, sp = Flow.spacingAt(pv.entry, it.x, it.y ?? L.y, z); if (sp && set == null) set = sp.tc / z;
    const f = own(it.fontName || L.fontName); if (!f || !DocFonts.covers(f, s)) continue; if (/\s/.test(s) && !sp) continue; let there = false; try { there = document.fonts.check(`20px "${FAMILIES[f].face}"`); } catch { } if (!there) continue;
    const gap = (s.match(/\s/g) || []).length, k = [...s].length, x = (it.w - measure(s, { family: f, size: z }) - gap * (sp?.tw || 0)) / z; if (gap && !sp?.tc || k < 2) continue; e += x; n += k - 1; each.push(x / (k - 1)); }
  let t = n ? e / n : set || 0; if (each.length && Math.max(...each) - Math.min(...each) > 0.05) t = set || 0;
  return Math.abs(t) < 0.008 || Math.abs(t) > 0.6 ? 0 : +t.toFixed(4);
}
const setTrack = (pv, L, o) => { const t = trackOf(pv, L, o); if (t) o.track = t; else delete o.track; };
// what is said when a text is opened (3.10.0): its font was named every time, in a card over the page. A font that is there, or has a twin with the same widths, needs no word – the bar names
// it; one that is only near, or has no name, gets one short line. How paragraphs, boxes and scans behave is told once on a device.
function fontNote(o, what) {
  const once = { para: 'para', boxes: 'boxes', scan: 'scan' }[what];
  if (once) { const k = 'pdfstudio.tip.' + once; let had = null; try { had = localStorage.getItem(k); localStorage.setItem(k, '1'); } catch { } if (!had) toast(what === 'para' ? 'Type freely – the paragraph rewraps, and the text below moves with it.' : o.srcFont.note); return; }
  if (what === 'near' || what === 'guess' || what === 'unknown' || what === 'symbol') toast(what === 'unknown' ? `This font has no name in the PDF – using ${FAMILIES[o.family]?.name || 'a look-alike'}` : `${o.srcFont.short}`.replace(/^PDF font: /, ''), false, true);
}
export function lineObject(pv, L) {
  const e = pv.entry;
  const fn = L.items?.length > 1 ? Flow.mainFont(L) : L.fontName; // (a line with a bold word: the font of most of its words)
  let fi = null; try { const co = pv.meta?.page?.commonObjs; if (co?.has(fn)) fi = co.get(fn); } catch { }
  // what font is this? (bundled → exact; Office font → its same-width twin; else nearest; unnamed → the user picks)
  // a scanned line (read by OCR) has no font to name: retyped in Arimo at the size that matches its width
  let id = L.ocr ? { kind: 'scan', family: 'sans', bold: inkBold(pv, L.rect), italic: false, pdfName: '', shown: 'Scanned text' } : knownByWidth(pv, fn, identifyFont(fi?.name || '', fi || {}, lineFam(L, fn)));
  // the PDF's own font, when it was embedded and has every letter of the line (else: the matched look-alike)
  const own = !L.ocr && !e.hiddenText && DocFonts.ready(fi, e.src); // (a searchable scan's own font: not for new letters)
  if (own && DocFonts.covers(own, L.str)) id = { kind: 'pdf', family: own, bold: false, italic: false, pdfName: fi.name, shown: FAMILIES[own].name, look: id };
  const later = !own && !L.ocr && !e.hiddenText && fi?.data ? DocFonts.familyFor(fi, e.src, id) : null;
  const { family, bold, italic } = id;
  const { cover, ink, varies } = sampleColors(pv, L.rect);
  const underlined = !L.ocr && hasUnderline(pv, L);
  const rot = ((L.angle % 360) + 360) % 360;
  const s = Math.sin(rot * Math.PI / 180), c = Math.cos(rot * Math.PI / 180);
  const ax = L.x - ASC * L.size * s, ay = L.y + ASC * L.size * c; // anchor so our first baseline equals the original baseline
  const o = { type: 'textedit', lineId: L.id, orig: L.str, text: L.str, family, bold, italic, ...(underlined ? { underline: true, hadUnderline: true } : {}), size: +L.size.toFixed(2), color: ink, ink0: ink, coverColor: cover, rot, cover: (() => { const r = padRect(L.rect, Math.max(0.6, L.size * 0.06)), h = rot % 180 ? 0 : Math.max(0.8, L.size * 0.12), v = rot % 180 ? Math.max(0.8, L.size * 0.12) : 0, uBot = underlined && !rot ? Math.max(1.5, L.size * 0.24) : 0; return [r[0] - h, Math.min(r[1] - v, L.y - uBot), r[2] + h, r[3] + v]; })(), // a little past the ends: italic overhang and side bearings don't peek out rect: [ax, ay, ax + 1, ay + 1],
    srcFont: L.ocr ? { kind: 'scan', pdfName: '', short: `Scan · ${Math.round(L.size)} pt`, note: `Scanned text, about ${Math.round(L.size)} pt. New words are set to look like the scan; words you leave as they are stay the scan’s own.` }
      : id.kind === 'pdf' ? { kind: 'pdf', pdfName: id.pdfName, short: `${id.shown} · ${+L.size.toFixed(1)} pt`, note: `${id.shown}, ${+L.size.toFixed(1)} pt – the font embedded in this PDF, so the new text matches the old. If you type a letter this PDF never used, that letter comes from ${FAMILIES[FAMILIES[family].fallback]?.name || 'the look-alike'}.` }
      : { kind: id.kind, pdfName: id.pdfName, short: shortFont(id, L.size), note: describeFont(id, L.size) } };
  if (rot === 0) { // remember the old line's ends: the new text lines up on it (a centred title stays centred as it grows)
    o.line = [L.x, L.x + L.w];
    let mid = null; try { const v = effView(e, pv.meta); mid = (v[0] + v[2]) / 2; if (Math.abs((L.x + L.x + L.w) / 2 - mid) > (v[2] - v[0]) * 0.02 || L.x - v[0] < (v[2] - v[0]) * 0.12) mid = null; } catch { }
    // (a full line of a paragraph with wide margins stands in the middle too: a line beside it that starts at the same place and ends elsewhere, or a third such line, says it is not centred, 3.14.0)
    if (mid != null) { const z = L.size, by = (pv.lines || []).filter(q => q !== L && !(q.angle || 0) && Math.abs(q.size - z) < z * 0.1 && Math.abs(q.y - L.y) > z * 0.7 && Math.abs(q.y - L.y) < z * 4.5 && Math.abs(q.x - L.x) < z * 0.35); if (by.length > 1 || by.some(q => Math.abs(q.x + q.w - L.x - L.w) > z * 0.35)) mid = null; }
    o.place = mid != null ? 'center' : 'start';
    // lines above or below that end where this one ends and begin somewhere else: set to the right – it grows to the left (3.4.0)
    if (o.place === 'start' && pv.lines?.length) {
      const z = L.size, b = L.x + L.w, by = pv.lines.filter(q => q !== L && !(q.angle || 0) && Math.abs(q.size - z) < z * 0.25 && Math.abs(q.y - L.y) > z * 0.7 && Math.abs(q.y - L.y) < z * 2.4), ends = by.filter(q => Math.abs(q.x + q.w - b) < z * 0.35), starts = by.filter(q => Math.abs(q.x - L.x) < z * 0.35 && !ends.includes(q));
      if (ends.length && !starts.length && ends.some(q => Math.abs(q.x - L.x) > z * 0.8)) o.place = 'end';
    }
  }
  if (pictureWords(pv, L) && !rot) o.onScan = true; // (3.4.0: nothing else on a scan moves – its boxes and lines are part of the picture. A longer text is fitted into its place)
  setSpans(o, spansOf(pv, [L], o.text.trim() === o.text ? o.text : null, o)); // (3.3.0: here, so a line moved, carried on or replaced keeps its looks too)
  setTrack(pv, L, o);
  const { W, H } = textBoxSize(o); o.rect = rectFromAnchor(ax, ay, W, H, rot);
  if (o.place) fitText(o);
  if (L.tilt && !rot) o.tilt = L.tilt; // (a crooked scan's slant, 2.46.5)
  if (pictureWords(pv, L) || varies) { const cp = coverPatch(pv, o.cover); if (cp) o.coverImg = cp; } // (2.46.5 + varying/colored/curved backgrounds)
  return { o, later, fi, family, id };
}
// A paragraph of the PDF as one wrapping text: its lines' words, its line spacing, alignment and first-line indent; the
// cover hides all its lines. Left unchanged it draws nothing (isInert). d: already moved down by an edit above.
// The look of each word as the PDF has it → spans for the text, or null when the whole text has one look: bold and italic, and (3.3.0)
// its own font, size and colour where the line mixes them. o: the box it is for (its font and size are the line's main ones).
function spansOf(pv, lines, text, o) {
  if (pictureWords(pv, lines[0])) return null; // (a scan: the invisible layer’s fonts say nothing of what is seen – each word’s look is read from the picture, 3.4.0)
  const e = pv.entry, co = pv.meta?.page?.commonObjs, memo = new Map(), base = o?.family, plainDoc = base && FAMILIES[base]?.doc;
  const faceOf = (fn) => { if (memo.has(fn)) return memo.get(fn); let fi = null; try { if (co?.has(fn)) fi = co.get(fn); } catch { } const id = identifyFont(fi?.name || '', fi || {}, ''), own = e.hiddenText ? null : DocFonts.ready(fi, e.src); const r = { id, own }; memo.set(fn, r); return r; };
  const look = (fn, str) => {
    const { id, own } = faceOf(fn), b = !!id.bold, i = !!id.italic;
    if (own && own === base) return { b: false, i: false }; // the box's own font, as it is
    if (own && DocFonts.covers(own, str)) return { b, i, f: own };
    return { b, i, ...(base && !plainDoc && id.family !== base && id.kind !== 'unknown' ? { f: id.family } : {}) };
  };
  const rgb = (c) => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)), chroma = (v) => Math.max(...v) - Math.min(...v);
  const strips = new Map(), strip = (L) => { if (!strips.has(L)) { let q = null; try { const cv = pagePic(pv), k = cv.width / pv.vp.width, r = pv.vpRect(L.rect).map(v => v * k), x0 = Math.max(0, Math.floor(r[0]) - 3), y0 = Math.max(0, Math.floor(r[1]) - 3), w = Math.min(cv.width, Math.ceil(r[2]) + 3) - x0, h = Math.min(cv.height, Math.ceil(r[3]) + 3) - y0; if (w > 4 && h > 4) q = { d: cv.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, w, h).data, x0, w, h, k }; if (q && chroma(rgb(o.ink0)) < 60) { let seen = 0; for (let i = 0; i < q.d.length && seen < 8; i += 4) { const a = q.d[i], b = q.d[i + 1], c = q.d[i + 2]; if (Math.max(a, b, c) - Math.min(a, b, c) > 60) seen++; } if (seen < 8) q = null; } } catch { } strips.set(L, q); } return strips.get(L); }; // (the line read from the page once, its words cut from it)
  const inkAt = (L, it) => { const q = strip(L); if (!q) return null; const r = pv.vpRect([it.x, L.rect[1], it.x + it.w, L.rect[3]]).map(v => v * q.k), a = Math.max(0, Math.round(r[0]) - q.x0 - 2), w = Math.min(q.w, Math.round(r[2]) - q.x0 + 2) - a; if (w < 5) return null; const out = new Uint8ClampedArray(w * q.h * 4); for (let y = 0; y < q.h; y++) out.set(q.d.subarray((y * q.w + a) * 4, (y * q.w + a + w) * 4), y * w * 4); return colorsIn(out, w, q.h).ink; };
  const tint = (L, it) => { // a word in another colour than the line's: told only when it clearly is (thin letters look paler than they are)
    if (!o?.ink0 || L.angle || L.ocr || !/[\p{L}\p{N}]{2}/u.test(it.str) || !(it.w > 0)) return undefined;
    try { const s = inkAt(L, it); if (!s) return undefined; const a = rgb(s), z = rgb(o.ink0), d = Math.hypot(a[0] - z[0], a[1] - z[1], a[2] - z[2]); return d > 80 && (Math.abs(chroma(a) - chroma(z)) > 60 || chroma(a) > 60 && chroma(z) > 60) ? s : undefined; } catch { return undefined; }
  };
  const several = lines.some(L => new Set((L.items || []).filter(it => it.str.trim()).map(it => it.fontName + '|' + Math.round((it.size || 0) * 4))).size > 1 || (L.items || []).filter(it => it.str.trim()).length > 1);
  const parts = [], KEYS = ['b', 'i', 'sup', 'sub', 'f', 'z', 'c'], main = o?.size || lines[0].size;
  lines.forEach((L, k) => {
    const pieces = []; let prev = { b: false, i: false };
    const its = L.order || L.items || [{ str: L.str, fontName: L.fontName }], styles = its.map(it => {
      if (!it.str.trim()) return null; const st = { ...look(it.fontName || L.fontName, it.str) }, q = (it.size || L.size) / main;
      if (!it.sup && !it.sub && Math.abs(q - 1) > 0.04) st.z = +q.toFixed(3); if (several) { const c = tint(L, it); if (c) st.c = c; } return st; });
    for (const [n, it] of its.entries()) {
      let st = styles[n] || prev; // (the space between two looks: of the one whose space is as wide)
      if (!styles[n] && o && it.w > 0 && it.str.length === 1 && n && styles[n + 1]) { const off = (x) => Math.abs(measure(' ', segFace(o, x)) - it.w); if (off(styles[n + 1]) < off(prev) - 0.05) st = styles[n + 1]; }
      prev = st; pieces.push({ t: it.str, ...st, sup: !!it.sup, sub: !!it.sub });
    }
    // trimmed as the paragraph's words are
    const s0 = pieces.map(x => x.t).join(''), lead = s0.length - s0.trimStart().length, tail = s0.length - s0.trimEnd().length;
    const chars = []; for (const pc of pieces) for (const ch of pc.t) chars.push({ ...pc, t: ch });
    const cs = chars.slice(lead, chars.length - tail);
    if (k) { const last = parts[parts.length - 1]; if (last && last.t === '-' && /[a-z]/.test(parts[parts.length - 2]?.t || '') && /^[a-z]/.test(cs[0]?.t || '')) parts.pop(); else parts.push({ ...(parts[parts.length - 1] || {}), t: ' ', sup: false, sub: false }); }
    parts.push(...cs);
  });
  if (parts.map(x => x.t).join('') !== text) return null;
  const same = (a, b) => KEYS.every(q => (a[q] || null) === (b[q] || null));
  if (parts.every(x => same(x, parts[0]))) return null;
  const sp = []; for (const x of parts) { const l = sp[sp.length - 1]; if (l && same(l, x)) l.t += x.t; else { const z = { t: x.t }; for (const q of KEYS) if (x[q]) z[q] = x[q]; sp.push(z); } }
  return sp;
}
const setSpans = (o, sp) => { if (sp) o.spans = sp; else delete o.spans; const z = Math.max(1, ...(sp || []).map(x => x.z || 1)); if (z > 1) o.z0 = z; else delete o.z0; };
// a font of the line was still being prepared: its words take it when it is there, if nothing was changed meanwhile
function spansLater(pv, lines, o, done) {
  const e = pv.entry, co = pv.meta?.page?.commonObjs; if (!co || e.hiddenText || lines.some(l => l.ocr)) return;
  const fis = [...new Set(lines.flatMap(L => [L.fontName, ...(L.items || []).map(i => i.fontName)]).filter(Boolean))].map(fn => { try { return co.has(fn) ? co.get(fn) : null; } catch { return null; } }).filter(fi => fi?.data && !DocFonts.ready(fi, e.src));
  const faces = [...new Set((o.spans || []).map(s => s.f).filter(Boolean).concat(o.family))].filter(f => FAMILIES[f]?.doc).flatMap(f => cssFont({ family: f }).family.split('", "')).map(n => `12px "${n}"`).filter(f => { try { return !document.fonts.check(f); } catch { return false; } }); // (the widths of its spaces are read with them)
  if (!fis.length && !(o.spans && (faces.length || document.fonts.status === 'loading'))) return; const was = JSON.stringify(o.spans || null);
  Promise.all([...fis.map(fi => DocFonts.familyFor(fi, e.src, identifyFont(fi.name || '', fi, ''))), ...faces.map(f => document.fonts.load(f).catch(() => 0))]).then(() => document.fonts.ready).then(() => setTimeout(() => { // (after the line's main font has been set)
    if (!S.pages.includes(e) || !e.objs.includes(o) || o.text !== o.orig || JSON.stringify(o.spans || null) !== was) return;
    const sp = spansOf(pv, lines, o.text, o); if (JSON.stringify(sp) === was) return; const inert = o.look0 === lookOf(o); setSpans(o, sp); if (lines.length === 1 && !o.para) setTrack(pv, lines[0], o); if (inert) o.look0 = lookOf(o); done?.(); fitText(o); inl?.place?.(); emit('objs', e.key); renderProps();
  }, 30)).catch(() => { });
}
// the room to the right of an edited line before it would run off the page: to the right edge of the lines that start
// where it starts (its column) when there is one, else to a right margin as wide as its left one; never less than the
// line had. Only a left-aligned line that would otherwise leave the page wraps (a centred title, or a line typed on
// over a drawing on purpose, keeps growing as before)
function roomRight(pv, t) {
  if (!pv?.vp || (t.align && t.align !== 'left')) return 0;
  const vb = pv.vp.viewBox, pw = vb[2] - vb[0], x = t.rect[0], s = t.size || 10;
  const origR = (t.orect || t.cover || t.rect)[2], w0 = origR - x;
  const lines = (pv.lines || []).filter(l => !l.ocr && l.angle === 0);
  // neighboring column to the right? (lines starting clearly right of this line in the same vertical band or column)
  const yLo = t.rect[1] - Math.max(90, s * 8), yHi = t.rect[3] + Math.max(90, s * 8);
  const rightSide = lines.filter(l => l.x > origR + Math.max(6, s * 0.5) && l.rect[3] > yLo && l.rect[1] < yHi && l.str.trim().length > 1);
  // find the nearest column edge to the right (prefer a gutter backed by >=2 aligned lines, or a same-row neighbor)
  let colEdge = Infinity;
  for (const l of rightSide) {
    const sameRow = l.rect[1] < t.rect[3] + s * 0.5 && l.rect[3] > t.rect[1] - s * 0.5;
    const stacked = l.w > l.size * 12 && rightSide.filter(m => m.w > m.size * 12 && Math.abs(m.x - l.x) < Math.max(8, l.size * 0.8)).length >= 2; // (lines of text: the cells of a table further down are no edge for a title over it, 3.14.0)
    if (sameRow || stacked) colEdge = Math.min(colEdge, l.x - Math.max(8, s * 0.7));
  }
  const marginR = vb[2] - Math.max(24, Math.min(x - vb[0], pw * 0.12));
  if (colEdge < Infinity && colEdge > x + s * 4) {
    return Math.max(w0, Math.min(marginR, colEdge) - x);
  }
  if (x - vb[0] > pw * 0.65) return 0; // far-right callout / page number: not running text
  const col = lines.filter(l => Math.abs(l.x - x) < s * 1.5 && l.rect[2] <= marginR + s).map(l => l.rect[2]);
  // (a column's edge is where two or more full lines end, 1.7.1: the line itself, or one short line under another, is no
  //  edge – a word added to “Customer: …” on an open page went to a second line)
  const ends = col.sort((a, b) => b - a), colR = ends.length > 1 && ends[0] - ends[1] < s * 3 && ends[0] - x > s * 15 ? ends[0] : 0;
  const r = colR > x + s * 8 && colR <= marginR + s ? colR : marginR;
  return Math.max(w0, r - x);
}
function wrapGrown(pv, t) {
  if (t.type !== 'textedit' || t.wrapW || t.cell || t.onScan || Flow.editBy() === 'line') return;
  const room = roomRight(pv, t), maxW = Math.max(...t.text.split('\n').map(s => measure(s, t)));
  if (room && (t.rect[0] + maxW > Math.min(pv.vp.viewBox[2] - 4, t.rect[0] + room + 1))) { t.wrapW = +room.toFixed(2); t.lead ??= +((t.size || 10) * 1.2).toFixed(3); t.para ??= { n: 1 }; }
}
function fitParaWrap(pv, o, targetLines) {
  if (!o.wrapW || !targetLines || targetLines < 2) return;
  const n0 = layoutLines(o).length;
  if (n0 <= targetLines) return;
  // matched/browser font slightly wider than the PDF's own kerning: gently relax wrapW (up to +8%, bounded by column/margin)
  // so the untouched paragraph starts at its exact original line count instead of jumping +1/+2 lines on the first keystroke
  const baseW = o.wrapW, cap = Math.min(baseW * 1.08, Math.max(baseW, roomRight(pv, o) || baseW * 1.08));
  if (cap <= baseW + 0.5) return;
  let lo = baseW, hi = cap;
  o.wrapW = +hi.toFixed(2);
  if (layoutLines(o).length > targetLines) { o.wrapW = baseW; return; }
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    o.wrapW = +mid.toFixed(2);
    if (layoutLines(o).length <= targetLines) hi = mid; else lo = mid;
  }
  o.wrapW = +Math.min(cap, hi + 0.4).toFixed(2);
}
// the paragraph as a text of its own, not yet on the page
function paraObject(pv, P, d = 0) {
  const e = pv.entry, L0 = P.lines[0];
  const made = lineObject(pv, { ...L0, str: P.text }); const o = made.o;
  Object.assign(o, { text: P.text, orig: P.text, lineIds: P.lines.map(l => l.id), para: { n: P.lines.length }, lead: +P.lead.toFixed(3), align: P.align, wrapW: +P.width.toFixed(2), place: null });
  delete o.track; // (a paragraph wraps anew: its lines may each have been drawn out to the edge)
  if (P.indent) o.indent = +P.indent.toFixed(2); else delete o.indent;
  setSpans(o, spansOf(pv, P.lines, P.text, o)); // its words keep their look
  // justified, or left-aligned lines that happen to end close together? Justified lines are wider than their words
  // set with plain spaces (the gaps were stretched)
  // (measured in the font once it is loaded: before that the browser measures in a stand-in font)
  const checkJustify = () => { if (o.align !== 'justify') return; const body = P.lines.slice(0, -1), wide = body.filter(l => l.w - measure(l.str.trim(), o) > o.size * 0.4).length; if (wide < Math.ceil(body.length / 2)) o.align = 'left'; };
  const cssF = cssFont(o), fspec = `${cssF.style} ${cssF.weight} ${Math.round(o.size)}px "${cssF.family}"`;
  const loaded = [...document.fonts].some(f => f.family.replace(/"/g, '') === cssF.family && f.status === 'loaded' && String(f.weight) === String(cssF.weight) && f.style === cssF.style)
    && document.fonts.status !== 'loading' && document.fonts.check(fspec, o.text); // (while any font is still coming – the symbols part, say – the browser may measure in a stand-in: a plain paragraph was measured in a stand-in font and taken for a justified one, 1.7.1)
  if (loaded) { checkJustify(); fitParaWrap(pv, o, P.lines.length); }
  else {
    const recheck = () => { if (!findObj(e.key, o.id)) return; const same = o.look0 === lookOf(o); checkJustify(); if (same) fitParaWrap(pv, o, P.lines.length); fitText(o); if (same) o.look0 = lookOf(o); inl?.place?.(); emit('objs', e.key); renderProps(); };
    // (the PDF's own font may not be added yet – on a busy phone: then checked again once it has come, 2.43.6)
    document.fonts.load(fspec, o.text).then(async (faces) => { if (faces?.length) await document.fonts.ready; return faces; }).then((faces) => {
      if (faces?.length) { recheck(); return; }
      const h = () => { if (document.fonts.check(fspec) && [...document.fonts].some(f => f.family.replace(/"/g, '') === cssF.family && f.status === 'loaded')) { document.fonts.removeEventListener('loadingdone', h); clearTimeout(t); recheck(); } };
      const t = setTimeout(() => { document.fonts.removeEventListener('loadingdone', h); recheck(); }, 5000);
      document.fonts.addEventListener('loadingdone', h);
    }).catch(() => { });
  }
  delete o.line;
  o.cover = Flow.coverOf(P.lines);
  if (pictureWords(pv, P.lines[0]) || sampleColors(pv, o.cover).varies) { const cp = coverPatch(pv, o.cover); if (cp) o.coverImg = cp; else delete o.coverImg; }
  const { W, H } = textBoxSize(o); o.rect = rectFromAnchor(P.left, L0.y + ASC * o.size, W, H, 0);
  o.look0 = lookOf(o);
  if (d) { o.rect = [o.rect[0], o.rect[1] + d, o.rect[2], o.rect[3] + d]; o.flowDy = d; }
  o.srcFont = { ...o.srcFont, note: `Paragraph of ${P.lines.length} lines (${o.srcFont.short}) – type freely: it rewraps, and the text below moves with it.` };
  return { o, made, loaded, fspec };
}
function editParagraph(pv, P, d = 0) {
  const e = pv.entry, { o, made } = paraObject(pv, P, d);
  addObj(e, o);
  openText(o, pv, true);
  matchScan(pv, o, P.lines);
  spansLater(pv, P.lines, o);
  made.later?.then((k) => { if (!k || o.family !== made.family || !DocFonts.covers(k, o.text)) return; const was = o.look0 === lookOf(o); o.family = k; o.bold = o.italic = false; if (was) { o.wrapW = +P.width.toFixed(2); fitParaWrap(pv, o, P.lines.length); o.look0 = lookOf(o); } fitText(o); inl?.place?.(); emit('objs', e.key); renderProps(); });
  fontNote(o, 'para');
}
// The scan look (3.0.0): the line on the picture is measured – font, size, stroke weight, softness, grain – and the new
// words are set like it; the words left as they were stay the scan's own (scanink.js). It comes a moment after the tap.
// (Save waits for it: pressed right after the typing, it wrote the line before it was matched, then said “Changed since it was saved”)
const matching = new Set();
const looksMatched = () => Promise.race([Promise.allSettled([...matching]), new Promise(r => setTimeout(r, 8000))]);
function matchScan(...a) { const j = matchScanNow(...a); matching.add(j); j.finally(() => matching.delete(j)).catch(() => { }); return j; }
async function matchScanNow(pv, o, lines) {
  const e = pv.entry, id = o.id; if (o.comb) return; if (!pictureWords(pv, lines[0]) || lines.some(l => (l.angle || 0) % 360)) return;
  const was = JSON.stringify([o.family, o.bold, o.italic, o.size, o.color]), inert0 = o.look0 && o.look0 === lookOf(o), lead = o.lead;
  let r; try { r = await ScanInk.analyse(e, lines); } catch (err) { console.warn('scan look', err); return; }
  const t = e.objs.find(x => x.id === id); if (!r || !t || !S.pages.includes(e) || t.spans?.length || JSON.stringify([t.family, t.bold, t.italic, t.size, t.color]) !== was) return; // (restyled by hand meanwhile: as chosen)
  const f0 = frame(t.rect, 0), up = (r.size - t.size) * ASC, inert = t.look0 && t.look0 === lookOf(t);
  Object.assign(t, { family: r.family, bold: r.bold, italic: r.italic, size: r.size, ...(r.color ? { color: r.color, ink0: r.color } : {}), scan: r.scan });
  delete t.tilt; if (lines[0].tilt) t.tilt = lines[0].tilt;
  if (t.wrapW && lines.length > 1) { t.lead = lead; t.wrapW = +(t.wrapW / r.scan.sx * 1.01).toFixed(2); await document.fonts.load(`${t.bold ? 700 : 400} 20px "${cssFont(t).family}"`).catch(() => { }); if (!e.objs.includes(t)) return; fitParaWrap(pv, t, lines.length); }
  if (r.room && lines.length === 1) t.room = r.room.map(v => +v.toFixed(2)); delete t.wrap0; delete t.q;
  const { W, H } = textBoxSize(t); t.rect = rectFromAnchor(f0.ax, f0.ay + up, W, H, 0); if (t.place || t.onScan) fitText(t);
  const f1 = frame(t.rect, 0); let hx = f1.ax;
  if (t.place && t.text !== t.orig) { const z = { ...t, text: t.orig, rect: t.rect.slice() }; fitText(z); hx = frame(z.rect, 0).ax; } // (typed on already: where the old words would start)
  t.scan.home = [hx, f1.ay]; t.scan.own = { family: t.family, bold: t.bold, italic: t.italic, size: t.size, color: t.color };
  const nm = FAMILIES[t.family].name; t.srcFont = { kind: 'scan', pdfName: '', short: `Scan ≈ ${nm} · ${Math.round(t.size)} pt`, note: `Scanned text, about ${Math.round(t.size)} pt. New words are set in ${nm}${t.bold ? ' Bold' : ''}${r.sure ? ', the nearest to the scan’s own font,' : ' (the scan’s font could not be told for sure)'} with the scan’s ink; words you leave as they are stay the scan’s own.` };
  if (t.look0 && (inert || inert0 && t.text === t.orig)) t.look0 = lookOf(t);
  inl?.place?.(); emit('objs', e.key); renderProps();
}
// ---------- letters in boxes (3.4.0) ----------
// A form's row of little boxes, one letter in each (First name, Phone number). Read as a line, its box lines became letters and the new words
// came out far too big, across the boxes. The boxes are found in the picture around the tap: upright lines of one height, evenly apart.
function combAt(pv, L, all) {
  try {
    let cv, k, X0, Y1, own = false; const s0 = Math.min(L.size, 14), cy = (L.rect[1] + L.rect[3]) / 2, v = effView(pv.entry, pv.meta), zone = [v[0] + 4, cy - 26, v[2] - 4, cy + 26];
    if (pv.entry.src) { cv = pagePic(pv); if (!cv?.width || pv.vp.rotation) return null; k = cv.width / pv.vp.width; } else { cv = photoCanvas(pv, zone); if (!cv) return null; own = true; }
    const r = own ? [0, 0, cv.width, cv.height] : pv.vpRect(zone).map(v => v * k), x0 = Math.max(0, Math.round(r[0])), y0 = Math.max(0, Math.round(r[1])), w = Math.min(cv.width, Math.round(r[2])) - x0, h = Math.min(cv.height, Math.round(r[3])) - y0; if (w < 40 || h < 12) return null;
    const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, w, h).data; if (own) cv.width = cv.height = 0;
    const pt = (zone[2] - zone[0]) / w, G = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) G[i] = (0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2]);
    const some = []; for (let i = 0; i < G.length; i += 7) some.push(G[i]); some.sort((a, b) => a - b); const paper = some[Math.floor(some.length * 0.75)], th = paper - Math.max(38, paper * 0.22), mid = Math.round(h / 2), dark = (x, y) => G[y * w + x] < th || x > 0 && G[y * w + x - 1] < th && G[y * w + x] < paper - 25;
    // the long upright runs through the row's middle
    const runs = []; for (let x = 1; x < w - 1; x++) { let a = mid, b = mid, miss = 0; const on = (y) => dark(x, y) || dark(x - 1, y) || dark(x + 1, y); if (!on(mid) && !on(mid - 2) && !on(mid + 2)) continue; while (a > 0 && miss < 2) { a--; if (on(a)) miss = 0; else miss++; } a += miss; miss = 0; while (b < h - 1 && miss < 2) { b++; if (on(b)) miss = 0; else miss++; } b -= miss; if ((b - a) * pt >= 10.5) runs.push({ x, a, b }); }
    const rules = []; for (const q of runs) { const l = rules.at(-1); if (l && q.x - l.x1 <= 2) { l.x1 = q.x; l.a = Math.min(l.a, q.a); l.b = Math.max(l.b, q.b); } else rules.push({ x0: q.x, x1: q.x, a: q.a, b: q.b }); }
    const bars = rules.filter(q => (q.x1 - q.x0) * pt < 3.2).map(q => ({ x: zone[0] + (q.x0 + q.x1) / 2 * pt, y1: zone[3] - q.a * pt, y0: zone[3] - q.b * pt })); if (bars.length < 5) return null;
    const gaps = bars.slice(1).map((q, i) => q.x - bars[i].x).sort((a, b) => a - b), pitch = gaps[gaps.length >> 1]; if (!(pitch > 6 && pitch < 40)) return null;
    let best = null, at = 0; const groups = [], cx = L.x + Math.min(L.w, pitch) / 2; for (let i = 1; i <= bars.length; i++) if (i === bars.length || Math.abs(bars[i].x - bars[i - 1].x - pitch) > pitch * 0.2) { const g = bars.slice(at, i); if (all) { if (g.length >= 5) groups.push(g); } else if (g.length >= 5 && g[0].x - pitch * 0.5 < cx && g.at(-1).x + 1 > cx) best = g; at = i; }
    const shape = (best) => { const hs = best.map(q => q.y1 - q.y0).sort((a, b) => a - b), hm = hs[hs.length >> 1]; return hm < 34 && best.filter(q => Math.abs(q.y1 - q.y0 - hm) < 4).length >= best.length * 0.7; }, told = (best) => ({ pitch: +pitch.toFixed(2), bars: best.map(q => [+q.x.toFixed(2), +q.y0.toFixed(2), +q.y1.toFixed(2)]) });
    if (all) return groups.filter(shape).map(told); return best && shape(best) ? told(best) : null;
  } catch (err) { console.warn('boxes', err); return null; }
}
// the rows of boxes on a scanned page, each a place to tap (looked for a few rows at a time, after the lines are there)
const warmed = new Set();
export async function findBoxes(pv) {
  const e = pv.entry; if (!e.hiddenText && !(e.ocr?.words?.length && !e.src)) return; const box = pv.textBoxes, gen = pv._boxGen = (pv._boxGen || 0) + 1; let v; try { v = effView(e, pv.meta); } catch { return; }
  if (!readable(pv)) { await makeReadable(pv); if (pv._boxGen !== gen || !V.textEditMode || !pv.el?.isConnected) return; }
  const found = []; for (let y = v[3] - 20, n = 0; y > v[1] + 12; y -= 7, n++) {
    if (n % 5 === 4) { await new Promise(r => setTimeout(r, 12)); if (pv._boxGen !== gen || !V.textEditMode || !pagePic(pv)?.width) return; }
    if (found.some(c => y > c.y0 && y < c.y1)) continue;
    for (const c of combAt(pv, { x: 0, w: 0, size: 10, rect: [0, y - 4, 0, y + 4] }, true) || []) { const y0 = Math.min(...c.bars.map(b => b[1])), y1 = Math.max(...c.bars.map(b => b[2])), x0 = c.bars[0][0], x1 = c.bars.at(-1)[0]; if (found.some(q => Math.abs(q.y0 - y0) < 8 && Math.abs(q.x0 - x0) < 4)) continue; found.push({ y0, y1, x0, x1 }); }
  }
  // (3.4.1) the fonts the scan is compared with are fetched, and its own look found, before the first tap: that took up to three seconds in Safari
  if (!warmed.has(e.key)) { warmed.add(e.key); const l = (pv.lines || []).filter(l => !(l.angle || 0)).sort((a, b) => b.str.length - a.str.length)[0]; if (l) setTimeout(() => { if (V.textEditMode && e.hiddenText) ScanInk.analyse(e, [l], true).catch(() => { }); }, 250); }
  for (const c of found) {
    if (e.objs.some(o => o.comb && Math.abs(o.rect[0] - c.x0) < 4 && Math.abs(o.rect[1] - c.y0) < 6)) continue;
    const r = pv.vpRect([c.x0, c.y0, c.x1, c.y1]), b = el('div', { class: 'tbox tbox-row', title: 'Type in these boxes', style: `left:${r[0]}px;top:${r[1]}px;width:${r[2] - r[0]}px;height:${r[3] - r[1]}px` });
    b.addEventListener('click', (ev) => { ev.stopPropagation(); editBoxesAt(pv, c.x0 + 3, (c.y0 + c.y1) / 2); }); box.append(b);
  }
}
function editComb(pv, L, comb) {
  const e = pv.entry, B = comb.bars, n = B.length - 1, box = [B[0][0], Math.min(...B.map(b => b[1])), B[n][0], Math.max(...B.map(b => b[2]))], mine = (pv.lines || [L]).filter(l => !(l.angle || 0) && l.x + l.w / 2 > box[0] - 2 && l.x + l.w / 2 < box[2] + 2 && (l.rect[1] + l.rect[3]) / 2 > box[1] - 2 && (l.rect[1] + l.rect[3]) / 2 < box[3] + 2);
  const had = e.objs.find(z => z.comb && z.lineIds?.includes(L.id)); if (had) return openText(had, pv);
  // what stands in each box, as far as the scan's reading tells (a box line read as l, I or | is none)
  const at = new Array(n).fill(''); for (const l of mine) { const off = charOffsets(l); [...l.str].forEach((c, i) => { if (!c.trim() || /[|[\]{}]/.test(c)) return; const x = ((off[i] ?? l.x) + (off[i + 1] ?? l.x + l.w)) / 2, j = B.findIndex((b, q) => q < n && x >= b[0] && x < B[q + 1][0]); if (j < 0) return; const bar = /[lI1!]/.test(c); if (!at[j] || /[lI1!]/.test(at[j]) && !bar) at[j] = c; }); }
  let { ink, cover: under } = sampleColors(pv, [box[0] + 1.5, box[1] + 2, Math.min(box[2], box[0] + comb.pitch * 6), box[3] - 2]); { const l = (h) => parseInt(h.slice(1, 3), 16) * 0.3 + parseInt(h.slice(3, 5), 16) * 0.59 + parseInt(h.slice(5, 7), 16) * 0.11; if (Math.abs(l(ink) - l(under)) < 70) ink = l(under) > 128 ? '#1e1e20' : '#ffffff'; else if (l(ink) > 200) ink = under; } // (mostly paper there: the letters stood white on white for a moment, until measured)
  const full = ScanInk.boxesFilled(pv, B);
  { const ls = mine.slice().sort((a, b) => a.x - b.x).flatMap(l => [...l.str].filter(c => c.trim() && !/[|[\]{}lI1!]/.test(c))), fi = full?.map((f, i) => f ? i : -1).filter(i => i >= 0) || []; if (ls.length && ls.length === fi.length) { at.fill(''); fi.forEach((i, n) => { at[i] = ls[n]; }); } } // (as many letters as filled boxes: in order)
  let text = at.map((c, i) => full && !full[i] ? ' ' : c || (full?.[i] ? (mine.length ? 'l' : '·') : ' ')).join('').replace(/\s+$/, '').replace(/(?<=[a-z])I(?=[a-z]|$)/g, 'l').replace(/(?<=^\S)I(?=[a-z])/, 'l'); // (· : a letter is there, not read)
  const size = Math.min(comb.pitch * 0.95, (box[3] - box[1]) * 0.62);
  const o = { type: 'textedit', comb, onScan: true, lineId: L.id, lineIds: mine.map(l => l.id), orig: text, text, family: 'sans', bold: false, italic: false, size: +size.toFixed(2), color: ink, ink0: ink, coverColor: '#ffffff', rot: 0, rect: box.map(v => +v.toFixed(2)), cover: box.map(v => +v.toFixed(2)), scan: { on: true, box, comb: true }, srcFont: { kind: 'scan', pdfName: '', short: 'Letters in boxes', note: `Letters in boxes: each letter you type goes into its own box (${n} boxes).` } };
  o.scan.own = { family: o.family, size: o.size }; addObj(e, o); openText(o, pv, true); fontNote(o, 'boxes');
  // letters are there, but the scan's own words say nothing of them (3.7.2): read here, and put in as long as nothing has been typed
  if (text.includes('·')) (async () => { const cells = ScanInk.boxPics(pv, B, full), got = await Ocr.readCells(cells), t = findObj(e.key, o.id); if (!t || t.text !== text || !got.some(Boolean)) return; let v = [...text].map((c, i) => c === '·' ? got[i] || '·' : c); { const s = v.filter(c => /\S/.test(c)), dig = s.filter(c => /\d/.test(c)).length; if (dig >= 4 && dig > s.length * 0.55) v = v.map(c => ({ O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2' })[c] || c); } v = v.join(''); // (a number: letters that look like digits are digits)
    t.text = t.orig = v; if (inl?.o.id === o.id) { const ta = inl.ta, a = ta.selectionStart === ta.selectionEnd ? v.length : ta.selectionStart, z = ta.selectionStart === ta.selectionEnd ? v.length : ta.selectionEnd; ta.value = v; try { ta.setSelectionRange(a, z); } catch { } inl.place?.(); } emit('objs', e.key); renderProps(); })().catch((err) => console.warn('boxes read', err));
  ScanInk.measureBoxes(e, o).then((r) => { const t = e.objs.find(x => x.id === o.id); if (!r || !t || t.size !== o.scan.own.size) return; t.size = r.size; t.scan = { ...t.scan, base: r.base, own: { family: t.family, size: r.size }, full: r.full }; if (r.color && t.color === t.ink0) t.color = t.ink0 = r.color; inl?.place?.(); emit('objs', e.key); renderProps(); }).catch(() => { });
}
export function editBoxesAt(pv, x, y) {
  if (opened()) return true;
  if (inl) { const o = findObj(inl.key, inl.o.id), q = o?.rect; if (inl.key === pv.entry.key && q && x > q[0] - 1 && x < q[2] + 1 && y > q[1] - 1 && y < q[3] + 1) return; commitInline(); } // (the one open now is finished first)
  if (!readable(pv)) { whenReadable(pv, x, y); return; }
  // (text at an angle has no box to tap: said, not left without an answer, 3.14.0)
  if ((pv.lines || []).some(l => { if (l.angle % 90 === 0 || !l.str.trim()) return false; const t = l.angle * Math.PI / 180, dx = x - l.x, dy = y - l.y, u = dx * Math.cos(t) + dy * Math.sin(t), v = dy * Math.cos(t) - dx * Math.sin(t); return u > -2 && u < l.w + 2 && v > -l.size * 0.35 && v < l.size * 1.1; })) { toast('Text at an angle can’t be edited. Cover it with Whiteout, then type over it with Add text.'); return; }
  if (!pv.entry.hiddenText && !pv.entry.ocr && pv.entry.src) return;
  const had = pv.entry.objs.find(z => z.comb && x > z.rect[0] && x < z.rect[2] && y > z.rect[1] && y < z.rect[3]); if (had) { openText(had, pv); return true; }
  const L = { id: 'B' + Math.round(x * 10) + '_' + Math.round(y * 10), str: '', x: x - 3, y: y - 3, w: 6, size: 10, angle: 0, rect: [x - 3, y - 4, x + 3, y + 4] }, c = combAt(pv, L); if (!(c && y > c.bars[0][1] - 2 && y < c.bars[0][2] + 2)) return false; { const l = (pv.lines || []).find(l => !(l.angle || 0) && Math.abs((l.rect[1] + l.rect[3]) / 2 - y) < 8 && l.x + l.w / 2 > c.bars[0][0] && l.x + l.w / 2 < c.bars.at(-1)[0]); editComb(pv, l || L, c); return true; }
}
// where the finger really came down (3.6.0): a phone gives a tap to the nearest thing that can be tapped. Right after a form was opened, with its rows of boxes not
// found yet, a tap in the boxes of “Phone number” went to the label above them
let down = null, downAt = 0; const opened = () => inl && inl.at > downAt && performance.now() - downAt < 1200; // (opened by this very tap, as the finger was lifted: the click that follows it is not for the label beside)
if (typeof document !== 'undefined') document.addEventListener('pointerdown', (ev) => { down = ev.isPrimary === false ? null : { x: ev.clientX, y: ev.clientY, t: performance.now() }; if (down) downAt = down.t; }, { capture: true, passive: true });
function beside(pv, L) { // the point of the page under the last touch, when it lies off this line
  if (!down || performance.now() - down.t > 900 || !pv.entry.hiddenText && !pv.entry.ocr || !pv.vp || !pv.el) return null; const r = pv.el.getBoundingClientRect(); if (!r.width) return null;
  const [x, y] = pv.vp.convertToPdfPoint((down.x - r.left) * pv.vp.width / r.width, (down.y - r.top) * pv.vp.height / r.height), m = 1.2; return x < L.rect[0] - m || x > L.rect[2] + m || y < L.rect[1] - m || y > L.rect[3] + m ? [x, y] : null;
}
export function editLine(pv, L) {
  if (opened()) return; const e = pv.entry;
  { const p = beside(pv, L); if (p) { down = null; if (!readable(pv)) { whenReadable(pv, p[0], p[1], L, true); return; } if (editBoxesAt(pv, ...p)) return; } }
  if (!readable(pv)) { whenReadable(pv, (L.rect[0] + L.rect[2]) / 2, (L.rect[1] + L.rect[3]) / 2, L); return; }
  if (pictureWords(pv, L) && !(L.angle || 0)) { const c = combAt(pv, L); if (c) return editComb(pv, L, c); }
  // a line pushed down by an edit above (Flow): it is edited where it now is, never twice (a tap on its old place)
  const mv = e.objs.find(z => z.type === 'textedit' && z.moved && z.lineId === L.id);
  if (mv) { const cw = Flow.cellOf(e, L); if (cw && !mv.wrapW) { mv.wrapW = +cw.toFixed(2); mv.cell = true; } return openText(mv, pv); } // (a moved cell still wraps in its column)
  // a paragraph of the PDF (2.40): edited as one wrapping box, so the text rewraps and what is below moves with it
  const para = Flow.paragraphFor(pv, L);
  if (para) return editParagraph(pv, para);
  const { o, later, fi, family, id } = lineObject(pv, L);
  // a table's cell (2.42.0): wraps within its column; its row grows and the rows below move down, as a grid
  { const cw = !o.onScan && Flow.cellOf(e, L); if (cw && !(o.rot || 0)) { o.wrapW = +cw.toFixed(2); o.cell = true; } }
  addObj(e, o);
  openText(o, pv, true);
  matchScan(pv, o, [L]);
  spansLater(pv, [L], o);
  // the PDF's font was still being prepared when the line was tapped: switch to it as soon as it is ready
  // (only if the font was not changed meanwhile), so the line still ends up in the document's own font
  later?.then((k) => {
    if (!k || o.family !== family || !DocFonts.covers(k, L.str) || !findObj(e.key, o.id)) return;
    const nm = FAMILIES[k].name;
    Object.assign(o, { family: k, bold: false, italic: false, srcFont: { kind: 'pdf', pdfName: fi.name, short: `${nm} · ${+L.size.toFixed(1)} pt`, note: `${nm}, ${+L.size.toFixed(1)} pt – the font embedded in this PDF, so the new text matches the old. If you type a letter this PDF never used, that letter comes from ${FAMILIES[FAMILIES[k].fallback]?.name || 'the look-alike'}.` } });
    if (o.text === o.orig) setTrack(pv, L, o);
    fitText(o); inl?.place?.(); emit('objs', e.key); renderProps();
  });
  fontNote(o, id.kind);
  // one-time tip, shown once the font message has been read (and never on top of a newer font message)
  clearTimeout(editTipTimer);
  if (!localStorage.getItem('pdfstudio.tip.edittext')) editTipTimer = setTimeout(function tip() {
    // (a warning on screen – lines that no longer fit – is not covered by it: the tip waits, 3.8.0 / 1.15.0)
    const now = $('#toast'); if (now && !now.hidden && now.classList.contains('on') && now.textContent !== o.srcFont.note) { editTipTimer = setTimeout(tip, 3000); return; }
    toast('When you save, the old words are taken out of the page and your text put in their place.');
    try { localStorage.setItem('pdfstudio.tip.edittext', '1'); } catch { }
  }, id.kind === 'unknown' ? 5400 : 3000);
}
// (remembered for the page as drawn: the same line asked again while typing is not read from the canvas again – a slow
//  read on an iPhone; 2.43.6)
const SC = new WeakMap();
function sampleColors(pv, rect) {
  const cv0 = pagePic(pv); if (cv0) { let m = SC.get(cv0); const key = rect.map(v => v.toFixed(1)).join() + '|' + cv0.width + 'x' + cv0.height + '|' + (pv.renderCount || 0);
    if (!m) SC.set(cv0, m = new Map()); if (m.has(key)) return m.get(key); const r0 = sampleColors0(pv, rect); if (m.size > 2000) m.clear(); m.set(key, r0); return r0; }
  return sampleColors0(pv, rect);
}
// the photos of photo pages, decoded once: their colours are read from the photo itself (2.43.10: they were read from
// the blank page under it – white cover, near-black text, whatever the photo showed)
const PIC = new Map();
export function photoOf(assetId) {
  const a = S.assets.get(assetId); if (!a?.url) return null;
  let p = PIC.get(assetId); if (!p) { const img = new Image(); p = { img, ok: false }; img.onload = () => { p.ok = true; }; img.src = a.url; PIC.set(assetId, p); if (PIC.size > 40) PIC.delete(PIC.keys().next().value); }
  return p.ok ? p.img : null;
}
export function preloadPhotos() { for (const e of S.pages) for (const o of e.objs || []) if (o.base && o.asset) photoOf(o.asset); }
function photoCanvas(pv, rect) { // the photo page's photo under rect, drawn as the page shows it (unturned pages)
  const e = pv.entry, o = e?.objs?.find(x => x.base && x.type === 'image' && !(x.rot || 0)); if (!o) return null;
  const img = photoOf(o.asset); if (!img) return null;
  const R = o.rect, sx = img.naturalWidth / (R[2] - R[0]), sy = img.naturalHeight / (R[3] - R[1]);
  const pad = 3 / Math.max(0.2, pv.vp.scale), x0 = Math.max(R[0], rect[0] - pad), x1 = Math.min(R[2], rect[2] + pad), y0 = Math.max(R[1], rect[1] - pad), y1 = Math.min(R[3], rect[3] + pad); if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  const c = document.createElement('canvas'); c.width = Math.max(3, Math.round((x1 - x0) * sx)); c.height = Math.max(3, Math.round((y1 - y0) * sy));
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, (x0 - R[0]) * sx, (R[3] - y1) * sy, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}
// A cover that matches the picture under it (2.46.5) – for words that are part of a picture (a scan, a photo, a
// searchable scan): one flat colour showed as a patch on shaded paper, a gradient or a fine pattern. Built from the
// bands just above and below the line, column by column: the colour goes from the band above to the band below
// (shading), and the bands' own fine detail is carried across (grain, a fine pattern); ink in the bands (the next
// line's letters) is left out. Returned as a picture for the cover's place: { url, r }.
const pictureWords = (pv, L) => !!(L?.ocr || pv.entry.hiddenText || !pv.entry.src);
export function coverPatch(pv, rect) {
  try {
    const ry = (rect[3] - rect[1]) * 0.6; // the bands: 60 % of the line's height above and below
    let cv = null, own = false, X0, Y0, w, h, k, top, bot;
    const po = pv.entry.objs?.find(x => x.base && x.type === 'image' && !(x.rot || 0)), img = po ? photoOf(po.asset) : null;
    if (img) { // a photo page: the photo's own pixels, cut out here (its picture is not on the page canvas)
      const R = po.rect, sx = img.naturalWidth / (R[2] - R[0]), sy = img.naturalHeight / (R[3] - R[1]);
      const e0 = Math.max(R[0], rect[0]), e1 = Math.min(R[2], rect[2]), t0 = Math.min(R[3], rect[3] + ry), b0 = Math.max(R[1], rect[1] - ry);
      if (e1 - e0 < 2 || t0 - b0 < 2) return null;
      cv = document.createElement('canvas'); own = true; w = cv.width = Math.max(4, Math.round((e1 - e0) * sx)); h = cv.height = Math.max(4, Math.round((t0 - b0) * sy));
      cv.getContext('2d', { willReadFrequently: true }).drawImage(img, (e0 - R[0]) * sx, (R[3] - t0) * sy, w, h, 0, 0, w, h);
      X0 = 0; Y0 = 0; top = Math.round((t0 - Math.min(t0, rect[3])) * sy); bot = Math.round((t0 - Math.max(b0, rect[1])) * sy);
    } else {
      cv = pagePic(pv); if (!cv?.width || pv.vp.rotation) return null; k = cv.width / pv.vp.width; // (turned pages: flat colour)
      const r = pv.vpRect(rect).map(v => v * k), rr = pv.vpRect([rect[0], rect[1] - ry, rect[2], rect[3] + ry]).map(v => v * k);
      X0 = Math.max(0, Math.floor(r[0])); const X1 = Math.min(cv.width, Math.ceil(r[2]));
      Y0 = Math.max(0, Math.floor(rr[1])); const Y1 = Math.min(cv.height, Math.ceil(rr[3]));
      w = X1 - X0; h = Y1 - Y0; top = Math.max(1, Math.floor(r[1]) - Y0); bot = Math.min(h - 1, Math.ceil(r[3]) - Y0);
    }
    if (w < 4 || bot - top < 3 || top < 1 || h - bot < 1) return null;
    const scale = Math.min(1, 900 / w); // (a long line: at most 900 px wide)
    const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(X0, Y0, w, h).data; if (own) cv.width = cv.height = 0;
    const px = (x, y) => (y * w + x) * 4;
    // per-column local band median: handles both smooth gradients and sharp two-tone color boundaries
    // (a single global paper median mistook the colored half of a two-tone banner for ink and filled it with white)
    const med = (idx, ch) => { const v = idx.map(i => d[i + ch]).sort((a, b) => a - b); return v[v.length >> 1] ?? 255; };
    const band = []; for (let y = 0; y < h; y++) { if (y >= top && y < bot) continue; for (let x = 0; x < w; x += 2) band.push(px(x, y)); }
    const paper = [0, 1, 2].map(ch => med(band, ch));
    const colPaper = new Array(w);
    const halfW = Math.max(2, Math.min(8, Math.round(w * 0.04)));
    for (let x = 0; x < w; x++) {
      const loc = [];
      const xA = Math.max(0, x - halfW), xB = Math.min(w - 1, x + halfW);
      for (let y = 0; y < h; y++) {
        if (y >= top && y < bot) continue;
        for (let xx = xA; xx <= xB; xx += 2) loc.push(px(xx, y));
      }
      colPaper[x] = loc.length ? [0, 1, 2].map(ch => med(loc, ch)) : paper;
    }
    const isInk = (i, x) => { const p = colPaper[x] || paper; return Math.abs(d[i] - p[0]) + Math.abs(d[i + 1] - p[1]) + Math.abs(d[i + 2] - p[2]) > 85; };
    // ink and its soft edge (1.7.0: the grey rim of the next line's letters was taken for paper and showed as a ghost)
    const near = new Uint8Array(w * h), rim = Math.max(1, Math.round((bot - top) * 0.07));
    for (let y = 0; y < h; y++) { if (y >= top && y < bot) continue; for (let x = 0; x < w; x++) if (isInk(px(x, y), x)) for (let b = -rim; b <= rim; b++) for (let a = -rim; a <= rim; a++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < w && Y < h) near[Y * w + X] = 1; } }
    // each column's colour above and below (its ink left out), edge-preserving smoothed along the line
    const colOf = (y0, y1) => {
      const out = new Array(w).fill(null);
      for (let x = 0; x < w; x++) {
        const idx = [];
        for (let y = y0; y < y1; y++) { const i = px(x, y); if (!near[i >> 2]) idx.push(i); }
        if (idx.length) out[x] = [0, 1, 2].map(ch => med(idx, ch));
      }
      let last = null; for (let x = 0; x < w; x++) { if (out[x]) last = out[x]; else out[x] = last; }
      last = null; for (let x = w - 1; x >= 0; x--) { if (out[x] && !last) last = out[x]; if (!out[x]) out[x] = last || colPaper[x] || paper; }
      // bilateral (edge-preserving) smoothing: keep threshold tight (14) so subtle curves (#f2f2f2 on #fff) stay razor-sharp
      const s = Math.max(2, Math.min(10, Math.round((bot - top) * 0.4)));
      return out.map((c0, x) => {
        const a = [0, 0, 0]; let n = 0;
        for (let j = Math.max(0, x - s); j <= Math.min(w - 1, x + s); j++) {
          const cj = out[j];
          if (Math.abs(cj[0] - c0[0]) + Math.abs(cj[1] - c0[1]) + Math.abs(cj[2] - c0[2]) <= 14) {
            a[0] += cj[0]; a[1] += cj[1]; a[2] += cj[2]; n++;
          }
        }
        return n ? a.map(v => v / n) : c0;
      });
    };
    const up = colOf(0, top), dn = colOf(bot, h);
    // (where the next line's letters hide the paper, its grain is borrowed from a clean spot of the bands)
    const clean = []; for (let i = 0; i < w * h && clean.length < 4000; i += 1 + (i * 7 + 3) % 5) { const y = Math.floor(i / w); if ((y < top || y >= bot) && !near[i]) clean.push(i); }
    const spare = (x, y, ch) => { if (!clean.length) return 0; const i = clean[(x * 7919 + y * 104729) % clean.length], X = i % w, c0 = Math.floor(i / w) < top ? up[X] : dn[X]; return Math.max(-40, Math.min(40, d[i * 4 + ch] - c0[ch])) * 2; };
    // the patch: shading from above to below, plus the detail of the band above (tiled), its ink left out
    const c = document.createElement('canvas'); const H = bot - top; c.width = Math.max(2, Math.round(w * scale)); c.height = Math.max(2, Math.round(H * scale));
    const g = c.getContext('2d'), out = g.createImageData(w, H);
    for (let y = 0; y < H; y++) {
      // the bands mirrored at the edges (back and forth when the line is taller than a band): the texture runs on
      // across each edge without a seam; above and below blended smoothly in between
      const pp = (n, m) => { const q = n % (2 * m); return q < m ? q : 2 * m - 1 - q; };
      const t = H > 1 ? y / (H - 1) : 0.5, sy = top - 1 - pp(y, top), sy2 = bot + pp(H - 1 - y, h - bot), wt = t * t * (3 - 2 * t);
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, i1 = px(x, sy), i2 = px(x, sy2), ink1 = near[i1 >> 2], ink2 = near[i2 >> 2];
        for (let ch = 0; ch < 3; ch++) {
          const base = up[x][ch] * (1 - t) + dn[x][ch] * t;
          // detail: each band pixel's difference from its column's colour (none where it is ink)
          const d1 = ink1 ? (ink2 ? spare(x, y, ch) : 0) : Math.max(-40, Math.min(40, d[i1 + ch] - up[x][ch])), d2 = ink2 ? 0 : Math.max(-40, Math.min(40, d[i2 + ch] - dn[x][ch]));
          out.data[o + ch] = Math.max(0, Math.min(255, Math.round(base + d1 * (1 - wt) + d2 * wt)));
        }
        out.data[o + 3] = 255;
      }
    }
    // lines set close on a scan (3.4.0): the tails and tops of the lines above and below that reach in over the edge are left as they are
    if (pictureWords(pv, null)) {
      const on = (x, y) => { const i = px(x, y), p = colPaper[x] || paper; return Math.abs(d[i] - p[0]) + Math.abs(d[i + 1] - p[1]) + Math.abs(d[i + 2] - p[2]) > 60; }, seen = new Uint8Array(w * H);
      for (const [y0, way] of [[0, 1], [H - 1, -1]]) for (let x0 = 0; x0 < w; x0++) {
        if (seen[y0 * w + x0] || !on(x0, top + y0)) continue; const st = [y0 * w + x0], comp = []; seen[st[0]] = 1; let far = 0;
        while (st.length) { const j = st.pop(), X = j % w, Y = (j - X) / w; comp.push(j); far = Math.max(far, (Y - y0) * way); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const A = X + a, B = Y + b; if (A < 0 || B < 0 || A >= w || B >= H || seen[B * w + A] || !on(A, top + B)) continue; seen[B * w + A] = 1; st.push(B * w + A); } }
        if (far < H * 0.3) for (const j of comp) { const X = j % w, Y = (j - X) / w; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const A = X + a, B = Y + b; if (A < 0 || B < 0 || A >= w || B >= H) continue; const i = px(A, top + B), o = (B * w + A) * 4; for (let ch = 0; ch < 3; ch++) out.data[o + ch] = d[i + ch]; } }
      }
    }
    if (scale < 1) { const t = document.createElement('canvas'); t.width = w; t.height = H; t.getContext('2d').putImageData(out, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(t, 0, 0, c.width, c.height); t.width = t.height = 0; }
    else g.putImageData(out, 0, 0);
    const url = c.toDataURL('image/jpeg', 0.88); c.width = c.height = 0;
    return { url, r: rect.map(v => +v.toFixed(2)) };
  } catch (err) { console.warn('cover patch', err); return null; }
}
// the paper (the edge's middle colour) and the letters (the middle of the pixels least like the paper: a photo's noise
// is not taken for ink – 2.43.10)
function colorsIn(d, w, h) {
  const ring = [], inner = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, px = [d[i], d[i + 1], d[i + 2]]; (x < 2 || y < 2 || x >= w - 2 || y >= h - 2 ? ring : inner).push(px); }
  const med = (arr, ch) => { const v = arr.map(p => p[ch]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] ?? 255; };
  const bg = [0, 1, 2].map(ch => med(ring, ch));
  // Detect even subtle curved watermarks / light-grey swooshes covering as little as 3% of the perimeter (p97 - p03 >= 6)
  let maxSpread = 0;
  if (ring.length >= 12) {
    for (let ch = 0; ch < 3; ch++) {
      const v = ring.map(p => p[ch]).sort((a, b) => a - b);
      const sp = v[Math.floor(v.length * 0.97)] - v[Math.floor(v.length * 0.03)];
      if (sp > maxSpread) maxSpread = sp;
    }
  }
  const varies = maxSpread >= 6;
  const far = inner.map(p => [Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]), p]).sort((a, b) => b[0] - a[0]);
  const top = far.slice(0, Math.max(1, Math.ceil(far.length * 0.06))).filter(f => f[0] > 60).map(f => f[1]);
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const ink = top.length ? [0, 1, 2].map(ch => med(top, ch)) : (lum(bg) < 110 ? [240, 240, 240] : [17, 17, 17]); // (none: light letters on a dark paper, dark on a light one)
  return { cover: rgbToHex(bg[0] / 255, bg[1] / 255, bg[2] / 255), ink: rgbToHex(ink[0] / 255, ink[1] / 255, ink[2] / 255), varies };
}
// Detect an existing text underline directly beneath baseline L.y (thin horizontal stroke spanning L.x..L.x+L.w,
// NOT a wide form blank line extending far past the text).
function hasUnderline(pv, L) {
  try {
    if (!pagePic(pv)?.width || pv.vp.rotation || (L.angle && Math.abs(L.angle % 360) > 1)) return false;
    if (!(L.w > 8 && L.size >= 6)) return false;
    const cv = pagePic(pv), k = cv.width / pv.vp.width;
    const band = pv.vpRect([L.x, L.y - L.size * 0.28, L.x + L.w, L.y - L.size * 0.02]).map(v => v * k);
    const x0 = Math.max(0, Math.floor(band[0])), x1 = Math.min(cv.width, Math.ceil(band[2]));
    const y0 = Math.max(0, Math.floor(band[1])), y1 = Math.min(cv.height, Math.ceil(band[3]));
    const w = x1 - x0, h = y1 - y0;
    if (w < 8 || h < 2) return false;
    const ext = Math.max(6, Math.round(L.size * 1.4 * k));
    const sx0 = Math.max(0, x0 - ext), sx1 = Math.min(cv.width, x1 + ext), sw = sx1 - sx0;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const d = g.getImageData(sx0, y0, sw, Math.min(cv.height - y0, h + 3)).data;
    const hh = Math.min(cv.height - y0, h + 3);
    // Estimate local background from the bottom-most row of the band (below any underline)
    const bgY = hh - 1;
    let br = 0, bg = 0, bb = 0, bn = 0;
    for (let x = x0 - sx0; x < x1 - sx0; x += 2) { const i = (bgY * sw + x) * 4; br += d[i]; bg += d[i + 1]; bb += d[i + 2]; bn++; }
    if (!bn) return false;
    br /= bn; bg /= bn; bb /= bn;
    const isStroke = (x, y) => { const i = (y * sw + x) * 4; return Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb) > 70; };
    const lx0 = x0 - sx0, lx1 = x1 - sx0;
    for (let y = 0; y < h; y++) {
      let hits = 0;
      for (let x = lx0; x < lx1; x++) if (isStroke(x, y)) hits++;
      if (hits / w >= (y0 + y < band[1] ? 0.93 : 0.72)) { // (the row of dots the letters stand on: the feet of “Load” alone fill three quarters of it, 3.14.0)
        // Make sure it's a thin rule (clean background below it within 4 px)
        let cleanBelow = false;
        for (let by = y + 1; by < Math.min(hh, y + 5); by++) {
          let bh = 0; for (let x = lx0; x < lx1; x += 2) if (isStroke(x, by)) bh++;
          if (bh / Math.max(1, w / 2) < 0.25) { cleanBelow = true; break; }
        }
        if (!cleanBelow) continue;
        // Distinguish a text underline from a long form blank line extending far past the text
        let rightExt = 0, rightSpan = Math.max(0, sw - lx1);
        for (let x = lx1; x < sw; x++) if (isStroke(x, y)) rightExt++;
        if (rightSpan >= 10 && rightExt / rightSpan > 0.75) return false; // continues far right -> form blank line
        return true;
      }
    }
    return false;
  } catch { return false; }
}
// bold letters on a picture? Their strokes' thickness against the letters' height (2.44.1: scanned text was always
// retyped regular): along rows through the middle of the line, the average run of ink
function inkBold(pv, rect) {
  try {
    let cv = photoCanvas(pv, rect), own = !!cv, x0 = 0, y0 = 0, w, h;
    if (!cv) { cv = pagePic(pv); const k = cv.width / pv.vp.width, r = pv.vpRect(rect).map(v => v * k); x0 = Math.max(0, Math.floor(r[0])); y0 = Math.max(0, Math.floor(r[1])); w = Math.min(cv.width, Math.ceil(r[2])) - x0; h = Math.min(cv.height, Math.ceil(r[3])) - y0; }
    else { w = cv.width; h = cv.height; }
    if (w < 8 || h < 6) return false;
    const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, w, h).data; if (own) cv.width = cv.height = 0;
    const { cover } = colorsIn(d, w, h), bgc = [1, 3, 5].map(i => parseInt(cover.slice(i, i + 2), 16));
    let ink = 0, runs = 0;
    for (let y = Math.round(h * 0.35); y < Math.round(h * 0.75); y++) { let on = false; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, dd = Math.abs(d[i] - bgc[0]) + Math.abs(d[i + 1] - bgc[1]) + Math.abs(d[i + 2] - bgc[2]), isInk = dd > 150; if (isInk) { ink++; if (!on) runs++; } on = isInk; } }
    if (runs < 6) return false;

    return (ink / runs) / (h * 0.8) > 0.148; // (thick strokes for the line's height: bold – regular text measures 0.09–0.12, bold 0.17–0.24)
  } catch { return false; }
}
function sampleColors0(pv, rect) {
  try {
    const pc = photoCanvas(pv, rect);
    if (pc) { const out = colorsIn(pc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, pc.width, pc.height).data, pc.width, pc.height); pc.width = pc.height = 0; return out; }
    const cv = pagePic(pv); const g = cv.getContext('2d', { willReadFrequently: true });
    const k = cv.width / pv.vp.width;
    const r = pv.vpRect(rect).map(v => v * k);
    const x0 = Math.max(0, Math.floor(r[0]) - 3), y0 = Math.max(0, Math.floor(r[1]) - 3), x1 = Math.min(cv.width, Math.ceil(r[2]) + 3), y1 = Math.min(cv.height, Math.ceil(r[3]) + 3);
    const w = x1 - x0, h = y1 - y0; if (w < 3 || h < 3) throw 0;
    return colorsIn(g.getImageData(x0, y0, w, h).data, w, h);
  } catch { return { cover: '#ffffff', ink: '#111111' }; }
}

// ---------- notes / comments on markups ----------
export function openNote(o, pv, isNew, asComment) {
  const key = pv.key; let changed = false;
  const field = asComment ? 'comment' : 'text';
  const ta = el('textarea', { class: 'field', rows: 4, placeholder: asComment ? 'Comment on this markup…' : 'Note text…', 'aria-label': 'Note' });
  ta.value = o[field] || '';
  ta.addEventListener('input', () => { if (/[\u00a0\u2007\u202f\u2000-\u200a\u205f\u3000]/.test(ta.value)) { const a = ta.selectionStart, z = ta.selectionEnd; ta.value = ta.value.replace(/[\u00a0\u2007\u202f\u2000-\u200a\u205f\u3000]/g, ' '); try { ta.setSelectionRange(a, z); } catch { } } const x = findObj(key, o.id); if (!x) return; if (!changed && !isNew) checkpoint(); changed = true; x[field] = ta.value; S.dirty = true; updateChrome(); }); // (other spaces: ordinary ones, 2.45.7)
  openSheet(asComment ? 'Comment' : 'Sticky note', (b) => {
    b.append(ta);
    b.append(el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn primary', text: 'Done', onclick: () => closeSheet() }),
      asComment ? null : el('button', { type: 'button', class: 'btn danger', text: 'Delete note', onclick: () => { select(key, o.id); deleteSelected(); closeSheet(true); } })));
    b.append(el('div', { class: 'note ok', text: 'Saved as a real PDF comment – it shows in Acrobat’s comment list and other viewers.' }));
  }, { compact: true, kind: 'note' });
  ta.focus({ preventScroll: true });
}

// ---------- form field properties ----------
export function openField(o) {
  const key = V.selPage;
  openSheet('Field properties', (b) => {
    const name = el('input', { class: 'field', value: o.name });
    name.onchange = () => { const x = findObj(key, o.id); if (!x) return; checkpoint(); x.name = name.value.trim().replace(/\./g, '_') || x.name; emit('objs', key); };
    b.append(el('div', { class: 'col' }, el('label', { text: 'Field name (must be unique)' }), name));
    if (o.sub === 'dropdown') {
      const opts = el('textarea', { class: 'field', rows: 5 }); opts.value = (o.options || []).join('\n');
      opts.onchange = () => { const x = findObj(key, o.id); if (!x) return; checkpoint(); x.options = opts.value.split('\n').map(s => s.trim()).filter(Boolean); emit('objs', key); };
      b.append(el('div', { class: 'col' }, el('label', { text: 'Options (one per line)' }), opts));
    }
    b.append(check('Draw a border round the field', o.border !== false, (v) => { const x = findObj(key, o.id); if (!x) return; checkpoint(); x.border = v; emit('objs', key); }));
    b.append(el('div', { class: 'note info', text: { text: 'Single-line text field.', multiline: 'Multi-line text field.', check: 'Checkbox.', dropdown: 'Dropdown list.', sig: 'Empty signature field. Signers can sign it in Acrobat; in PDF Studio you can place a visual signature into it.' }[o.sub] + ' It becomes a real, fillable form field when you save.' }));
    b.append(el('button', { type: 'button', class: 'btn primary', text: 'Done', onclick: () => closeSheet() }));
  }, { compact: true, kind: 'field' });
}

// ---------- signatures ----------
const SIG_KEY = 'pdfstudio.sigs';
const loadSigs = () => { try { return JSON.parse(localStorage.getItem(SIG_KEY) || '[]'); } catch { return []; } };
const saveSigs = (l) => { try { localStorage.setItem(SIG_KEY, JSON.stringify(l)); return true; } catch { toast('This browser blocked saving the signature on the device.', true); return false; } };
const chosen = { sign: null, initials: null };
let pendingImage = null, sigTarget = null;
export const hasChosen = (t) => !!chosen[t];
export const setPendingImage = (a) => { pendingImage = a; };
export async function pendingAsset(t) {
  if (t === 'image') { const a = pendingImage; pendingImage = null; return a; }
  const s = chosen[t];
  if (!s) { openSign(t); return null; }
  if (!S.assets.has(s.id)) {
    const bytes = dataUrlToBytes(s.url);
    S.assets.set(s.id, { id: s.id, bytes, mime: 'image/png', w: s.w, h: s.h, url: s.url, inkColor: s.color || null });
  }
  return S.assets.get(s.id);
}
export async function signInto(pv, rect) {
  if (!chosen.sign) { sigTarget = { key: pv.key, rect }; openSign('sign'); return; }
  const cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2;
  const prev = V.tool; V.tool = 'sign';
  await placeAt(pv, 'sign', cx, cy, effRot(pv.entry, pv.meta));
  V.tool = prev;
}
function trimCanvas(c) {
  const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const p = 4; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(c.width - 1, x1 + p); y1 = Math.min(c.height - 1, y1 + p);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}
export function openSign(kind = 'sign') {
  const label = kind === 'sign' ? 'signature' : 'initials';
  openSheet(kind === 'sign' ? 'Signature' : 'Initials', (b) => {
    b.append(el('div', { class: 'note', text: 'Visual signature: an image of your signature placed on the page. It is not a certificate-based digital signature and does not lock the document.' }));
    const sigs = loadSigs().filter(s => s.kind === kind);
    if (sigs.length) {
      b.append(el('div', { class: 'lbl2', text: 'Saved on this device – tap to use' }));
      const g = el('div', { class: 'sigs' });
      for (const s of sigs) {
        const card = el('button', { type: 'button', class: 'sigcard' + (chosen[kind]?.id === s.id ? ' on' : ''), 'aria-label': 'Use this ' + label }, el('img', { src: s.url, alt: '' }));
        card.onclick = () => useSig(kind, s);
        const x = el('button', { type: 'button', class: 'x', 'aria-label': 'Delete saved ' + label, html: '×' });
        x.onclick = (ev) => { ev.stopPropagation(); saveSigs(loadSigs().filter(z => z.id !== s.id)); if (chosen[kind]?.id === s.id) chosen[kind] = null; openSign(kind); };
        card.append(x); g.append(card);
      }
      b.append(g);
    }
    const sec = el('div', { class: 'section' }, el('h3', { text: 'Create new ' + label }));
    b.append(sec);
    const area = el('div');
    let mode = 'draw', color = '#111111', typedFont = 'Dancing Script', remember = true;
    let pad, padCtx, typed;
    const render = () => {
      area.innerHTML = '';
      if (mode === 'draw') {
        pad = el('canvas', { class: 'sigpad', 'aria-label': 'Draw here' });
        area.append(pad, el('div', { class: 'hint', text: 'Draw with your finger, pen or mouse.' }));
        requestAnimationFrame(() => {
          const r = pad.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
          pad.width = Math.round(r.width * dpr); pad.height = Math.round(r.height * dpr);
          padCtx = pad.getContext('2d'); padCtx.scale(dpr, dpr); padCtx.lineCap = padCtx.lineJoin = 'round'; padCtx.strokeStyle = color; padCtx.lineWidth = kind === 'sign' ? 2.6 : 3;
        });
        let last = null, pts = [];
        pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture(e.pointerId); const r = pad.getBoundingClientRect(); last = [e.clientX - r.left, e.clientY - r.top]; pts = [last]; padCtx.strokeStyle = color; padCtx.beginPath(); padCtx.arc(last[0], last[1], padCtx.lineWidth / 2, 0, 7); padCtx.fillStyle = color; padCtx.fill(); });
        pad.addEventListener('pointermove', (e) => {
          if (!last) return; const r = pad.getBoundingClientRect();
          for (const ce of (e.getCoalescedEvents?.() || [e])) {
            const p = [ce.clientX - r.left, ce.clientY - r.top]; pts.push(p);
            if (pts.length >= 3) { const [a, bq, cq] = pts.slice(-3); padCtx.beginPath(); padCtx.moveTo((a[0] + bq[0]) / 2, (a[1] + bq[1]) / 2); padCtx.quadraticCurveTo(bq[0], bq[1], (bq[0] + cq[0]) / 2, (bq[1] + cq[1]) / 2); padCtx.stroke(); }
            last = p;
          }
        });
        const up = () => { last = null; }; pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
      } else if (mode === 'type') {
        const inp = el('input', { class: 'field', placeholder: kind === 'sign' ? 'Your full name' : 'Your initials', 'aria-label': 'Name' });
        typed = el('div', { class: 'sigtype' });
        const upd = () => { typed.style.fontFamily = `"${typedFont}"`; typed.style.color = color; typed.textContent = inp.value || ' '; };
        inp.oninput = upd;
        const fonts = seg([['Dancing Script', 'Script'], ['Great Vibes', 'Formal'], ['Caveat', 'Handwritten']], typedFont, (f) => { typedFont = f; upd(); });
        area.append(inp, el('div', { class: 'row' }, fonts), typed); upd();
        area._inp = inp;
      } else {
        const btn = el('button', { type: 'button', class: 'btn', text: 'Choose image of signature…' });
        const prev = el('div', { class: 'sigtype' });
        const cleanBg = { v: true };
        btn.onclick = () => { const i = el('input', { type: 'file', accept: 'image/*' }); i.onchange = async () => { const f = i.files[0]; if (!f) return; const img = new Image(); img.src = URL.createObjectURL(f); await img.decode(); area._img = img; prev.innerHTML = ''; prev.append(el('img', { src: img.src, style: 'max-height:60px;max-width:100%' })); }; i.click(); };
        area.append(btn, check('Remove white background', true, (v) => { cleanBg.v = v; }), prev);
        area._clean = cleanBg;
      }
    };
    sec.append(el('div', { class: 'row' }, seg([['draw', 'Draw'], ['type', 'Type'], ['image', 'Image']], mode, (m) => { mode = m; render(); }),
      swatches(['#111111', '#1f3fbf'], color, (c) => { color = c; if (mode === 'type') area._inp?.dispatchEvent(new Event('input')); }, false, false)));
    sec.append(area); render();
    sec.append(check('Save on this device for next time', true, (v) => { remember = v; }));
    sec.append(el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn', text: 'Clear', onclick: () => render() }),
      el('button', {
        type: 'button', class: 'btn primary', text: 'Use ' + label, onclick: async () => {
          let c;
          if (mode === 'draw') c = trimCanvas(pad);
          else if (mode === 'type') {
            const txt = area._inp.value.trim(); if (!txt) { toast('Type your name first.', true); return; }
            await document.fonts.load(`80px "${typedFont}"`);
            const t = document.createElement('canvas'); const g = t.getContext('2d'); g.font = `80px "${typedFont}"`;
            const w = Math.ceil(g.measureText(txt).width) + 40; t.width = w; t.height = 140;
            const g2 = t.getContext('2d'); g2.font = `80px "${typedFont}"`; g2.fillStyle = color; g2.textBaseline = 'middle'; g2.fillText(txt, 20, 72);
            c = trimCanvas(t);
          } else {
            if (!area._img) { toast('Choose an image first.', true); return; }
            const im = area._img, k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight));
            const t = document.createElement('canvas'); t.width = Math.round(im.naturalWidth * k); t.height = Math.round(im.naturalHeight * k);
            const g = t.getContext('2d'); g.drawImage(im, 0, 0, t.width, t.height);
            if (area._clean.v) { const id = g.getImageData(0, 0, t.width, t.height); const d = id.data; for (let i = 0; i < d.length; i += 4) { const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; if (l > 215) d[i + 3] = 0; else if (l > 170) d[i + 3] = Math.round(d[i + 3] * (215 - l) / 45); } g.putImageData(id, 0, 0); }
            c = trimCanvas(t);
          }
          if (!c) { toast('Nothing to use yet – draw or type your ' + label + '.', true); return; }
          const s = { id: uid('sig'), kind, url: c.toDataURL('image/png'), w: c.width, h: c.height, color: mode === 'image' ? null : color };
          if (remember) saveSigs([...loadSigs(), s]);
          useSig(kind, s);
        },
      })));
  }, { kind: 'sign' });
}
async function useSig(kind, s) {
  chosen[kind] = s;
  closeSheet(true);
  if (sigTarget) { const t = sigTarget; sigTarget = null; const pv = viewFor(t.key); if (pv) { await signInto(pv, t.rect); return; } }
  setTab('sign', true); await setTool(kind === 'sign' ? 'sign' : 'initials'); // silent: the tray must not reopen over the page the user is about to tap
  toast(`Tap the page where your ${kind === 'sign' ? 'signature' : 'initials'} should go.`);
}

// ---------- search ----------
let searchState = { q: '', cs: false, running: 0 };
export function resetSearch() { // a new document starts with an empty search (also in a Search sheet left open)
  searchState.q = ''; searchState.running++;
  const sh = $('#sheet[data-kind="search"]'); if (sh && !sh.hidden) { const i = sh.querySelector('input[type=search]'); if (i) i.value = ''; const st = $('#srchStatus'); if (st) st.textContent = ''; sh.querySelector('.list')?.replaceChildren(); }
}
async function pageText(entry) {
  const lines = await textLines(entry);
  let str = ''; const seg = [];
  lines.forEach((L, li) => { seg.push({ li, start: str.length }); str += L.str + '\n'; });
  return { lines, str, seg };
}
function rectsForRange(lines, seg, a, b) {
  const rects = [], quads = [];
  for (const s of seg) {
    const L = lines[s.li]; const ls = s.start, le = s.start + L.str.length;
    const x0 = Math.max(a, ls), x1 = Math.min(b, le); if (x1 <= x0) continue;
    if (L.angle !== 0) { rects.push(L.rect); quads.push([L.rect[0], L.rect[3], L.rect[2], L.rect[3], L.rect[0], L.rect[1], L.rect[2], L.rect[1]]); continue; }
    for (const [l, rr] of lineSpans(L, x0 - ls, x1 - ls)) { const r = [l, L.rect[1], rr, L.rect[3]]; rects.push(r); quads.push([r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]); }
  }
  return { rects, quads };
}
async function runSearch(q, out, status) {
  const run = ++searchState.running;
  V.hits = []; V.hitIndex = -1; redrawAll();
  out.innerHTML = '';
  if (!q) { status.textContent = ''; return; }
  const needle = searchState.cs ? q : q.toLocaleLowerCase();
  let n = 0;
  for (let pi = 0; pi < S.pages.length; pi++) {
    if (run !== searchState.running) return;
    const e = S.pages[pi];
    // text you changed with Edit text is searched as it reads now: the old words under it are left out, your words count
    const edits = e.objs.filter(o => o.type === 'textedit' && o.text !== o.orig && o.cover);
    const added = e.objs.filter(o => (o.type === 'text' || o.type === 'textedit') && o.text && (o.type === 'text' || o.text !== o.orig));
    if (!e.src && !e.ocr && !added.length) continue;
    status.textContent = `Searching page ${pi + 1} of ${S.pages.length}…`;
    const under = (r) => { const x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2; return edits.some(o => { const c = o.cover; return x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3]; }); };
    // a page read by OCR is searched through the words found on it
    const ocr = e.ocr?.words?.length ? Ocr.ocrText(e) : null;
    const base = ocr ? { lines: null, str: ocr.str, seg: null } : e.src ? await pageText(e) : { lines: [], str: '', seg: [] };
    const { lines, seg } = base;
    // your own text goes after the page's text, one line each, its hits boxed by the item
    let str = base.str; const own = [];
    for (const o of added) { own.push({ o, start: str.length }); str += '\n' + String(o.text).replace(/\s*\n\s*/g, ' '); }
    const ownAt = (a) => { for (let k = own.length - 1; k >= 0; k--) if (a > own[k].start) return own[k].o; return null; };
    const boxOf = (o) => o.type === 'textedit' ? o.cover : (o.rect && o.rect[2] - o.rect[0] > 2 ? o.rect : (() => { try { return objBBox(o); } catch { return null; } })());
    const hay = searchState.cs ? str : str.toLocaleLowerCase();
    let i = hay.indexOf(needle);
    while (i >= 0) {
      const mine = i >= base.str.length ? ownAt(i) : null;
      let { rects, quads } = mine ? (() => { const r = boxOf(mine); return r ? { rects: [r], quads: [[r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]] } : { rects: [], quads: [] }; })()
        : ocr ? Ocr.ocrRects(ocr.spans, i, i + needle.length) : rectsForRange(lines, seg, i, i + needle.length);
      if (!mine && rects.length && edits.length && rects.every(under)) rects = [];
      if (rects.length) {
        const h = { key: e.key, rects, quads, text: str.slice(i, i + needle.length) };
        V.hits.push(h);
        if (n < 300) {
          const pre = str.slice(Math.max(0, i - 30), i).replace(/\n/g, ' '), post = str.slice(i + needle.length, i + needle.length + 40).replace(/\n/g, ' ');
          const idx = V.hits.length - 1;
          const t2 = el('div', { class: 't2' }); t2.append(pre, el('mark', { text: h.text }), post);
          out.append(el('button', { type: 'button', class: 'item', onclick: () => gotoHit(idx) }, el('span', { class: 'pg', text: 'p.' + (pi + 1) }), el('div', { class: 'meta' }, t2)));
        }
        n++;
      }
      i = hay.indexOf(needle, i + Math.max(1, needle.length));
    }
    redraw(e.key);
  }
  const scanned = S.pages.some(p => p.src || p.ocr?.words?.length || p.objs.some(o => o.type === 'text' || o.type === 'textedit')) ? '' : ' (no text layer in these pages)';
  status.textContent = n ? `${n} match${n > 1 ? 'es' : ''}${n > 300 ? ' (first 300 listed)' : ''}` : 'No matches' + scanned;
  if (n) gotoHit(0);
}
function gotoHit(i) {
  if (!V.hits.length) return;
  V.hitIndex = (i + V.hits.length) % V.hits.length;
  const h = V.hits[V.hitIndex];
  redrawAll();
  scrollToPage(S.pages.findIndex(p => p.key === h.key), h.rects[0]);
  const st = $('#srchStatus'); if (st && V.hits.length) st.textContent = `${V.hitIndex + 1} of ${V.hits.length} match${V.hits.length > 1 ? "es" : ""}`;
}
function openSearch() {
  openSheet('Search', (b) => {
    const inp = el('input', { class: 'field', type: 'search', placeholder: 'Find text in the document', value: searchState.q, enterkeyhint: 'search', 'aria-label': 'Search text' });
    const status = el('div', { class: 'result', id: 'srchStatus' });
    const out = el('div', { class: 'list' });
    const go = () => { searchState.q = inp.value; runSearch(inp.value, out, status); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (V.hits.length && searchState.q === inp.value) gotoHit(V.hitIndex + (e.shiftKey ? -1 : 1)); else go(); } });
    b.append(el('div', { class: 'row' }, inp));
    b.append(el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn primary small', text: 'Find', onclick: go }),
      el('button', { type: 'button', class: 'btn small', html: icon('left'), 'aria-label': 'Previous match', onclick: () => gotoHit(V.hitIndex - 1) }),
      el('button', { type: 'button', class: 'btn small', html: icon('right'), 'aria-label': 'Next match', onclick: () => gotoHit(V.hitIndex + 1) }),
      check('Match case', searchState.cs, (v) => { searchState.cs = v; if (inp.value.trim() && searchState.q === inp.value) go(); })));
    b.append(el('div', { class: 'row' },
      ibtn('highlight', 'Highlight all', () => markAllHits('highlight')),
      ibtn('redact', 'Mark all for redaction', () => markAllHits('redact'))));
    b.append(status, out);
    if (searchState.q) go();
  }, { kind: 'search', compact: false, onClose: () => { V.hits = []; V.hitIndex = -1; redrawAll(); } });
  setTimeout(() => $('#sheet input[type=search]')?.focus({ preventScroll: true }), 60);
}
// ---------- Find & redact (2.45.5) ----------
// Several words at once, and what looks like an email, a phone number or an amount of money: every match listed with a
// tick, so one can be kept; the ticked ones blacked out in one go. Removed for good when the file is saved (the pages
// become pictures, as with Redact). Pages read by OCR are searched through their words.
const FR = { words: '', email: false, phone: false, money: false, hits: [] };
const PATTERNS = {
  email: [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, 'email'],
  phone: [/(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g, 'phone'],
  money: [/[$€£]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{2})?\s?(?:USD|CAD|EUR|dollars)\b/g, 'amount'],
};
// an item with text (typed, or a line changed with Edit text): its words as drawn, line by line, and the places of letters i to j
function ownText(o) {
  const R = o.spans?.length ? layoutRich(o) : null, lines = R ? R.map(l => l.segs.map(s => s.t).join('')) : layoutLines(o), drops = R ? lineDrops(o, R) : lines.map((_, i) => i * lineH(o)), f = frame(o.rect, o.rot || 0), at = []; let str = '';
  for (const l of lines) { at.push(str.length); str += l + '\n'; }
  const wide = (i, n) => { if (!R) return measure(lines[i].slice(0, n), o); let w = 0; for (const s of R[i].segs) { if (n <= 0) break; w += measure(s.t.slice(0, n), segFace(o, s)); n -= s.t.length; } return w; };
  return { str, rects: (a, b) => lines.flatMap((l, i) => {
    const x0 = Math.max(a, at[i]) - at[i], x1 = Math.min(b, at[i] + l.length) - at[i]; if (x1 <= x0) return [];
    const all = wide(i, l.length), k = o.align === 'justify' && i < lines.length - 1 && all ? f.W / all : 1, off = o.align === 'center' ? Math.max(0, (f.W - all) / 2) : !i && o.indent || 0, pad = o.size * 0.12, u0 = off + wide(i, x0) * k - pad, u1 = off + wide(i, x1) * k + pad;
    const P = (u, v) => [f.ax + f.ux * u + f.dx * v, f.ay + f.uy * u + f.dy * v], p = P(u0, drops[i]), q = P(u1, drops[i] + lineH(o)); return [[Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]];
  }) };
}
// words as a pattern: any space between them, also the end of a line; a word may be cut by a hyphen there (3.13.0)
const wordsPattern = (w) => new RegExp(w.split(/\s+/).filter(Boolean).map(p => [...p].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (c === '-' ? '\\n?' : '')).join('(?:-\\n|\\u00ad\\n?)?')).join('[\\s\\u00ad]+'), 'giu');
async function collectHits(find, status) {
  const hits = [];
  for (let pi = 0; pi < S.pages.length; pi++) {
    const e = S.pages[pi];
    const edits = e.objs.filter(o => o.type === 'textedit' && o.text !== o.orig && o.cover), own = e.objs.filter(o => o.text && (o.type === 'text' || o.type === 'textedit' && o.text !== o.orig)); // (3.13.0: your own words too)
    if (!e.src && !e.ocr && !own.length) continue;
    if (status) status.textContent = `Looking through page ${pi + 1} of ${S.pages.length}…`;
    const under = (r) => { const x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2; return edits.some(o => { const c = o.cover; return x >= c[0] && x <= c[2] && y >= c[1] && y <= c[3]; }); };
    const ocr = e.ocr?.words?.length ? Ocr.ocrText(e) : null;
    const base = ocr ? { lines: null, str: ocr.str, seg: null } : e.src ? await pageText(e) : { lines: [], str: '', seg: [] };
    const str = base.str, ranges = find(str).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let end = -1;
    for (const [i, j, what] of ranges) {
      if (i < end) continue; end = j; // (overlapping finds: one)
      let { rects, quads } = ocr ? Ocr.ocrRects(ocr.spans, i, j) : rectsForRange(base.lines, base.seg, i, j);
      if (rects.length && edits.length && rects.every(under)) continue; // (words already replaced with Edit text)
      if (!rects.length) continue;
      hits.push({ key: e.key, pi, rects, quads, text: str.slice(i, j).replace(/\n/g, ' '), what, pre: str.slice(Math.max(0, i - 28), i).replace(/\n/g, ' '), post: str.slice(j, j + 32).replace(/\n/g, ' '), on: true });
    }
    for (const o of own) { const T = ownText(o); let end = -1; for (const [i, j, what] of find(T.str).sort((a, b) => a[0] - b[0] || b[1] - a[1])) { if (i < end) continue; end = j; const rects = T.rects(i, j); if (rects.length) hits.push({ key: e.key, pi, rects, quads: rects.map(r => [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]), text: T.str.slice(i, j).replace(/\n/g, ' '), what, pre: T.str.slice(Math.max(0, i - 28), i).replace(/\n/g, ' '), post: T.str.slice(j, j + 32).replace(/\n/g, ' '), on: true }); } }
  }
  return hits;
}
function openFindRedact() {
  if (!S.pages.length) { toast('Open a PDF first.'); return; }
  openSheet('Find & redact', (b) => {
    b.append(el('p', { class: 'hint', text: 'Black out every place a word appears – a name, a price, a part number. Untick any you want to keep. What is under each box is permanently removed when you save; the rest of the page stays real text (a page with a picture under a box becomes a picture).' }));
    const ta = el('textarea', { class: 'field', rows: '3', placeholder: 'Words to black out – one per line', 'aria-label': 'Words to black out', 'data-fr': 'words' }); ta.value = FR.words;
    b.append(ta, el('div', { class: 'row wrap' }, check('Emails', FR.email, (v) => { FR.email = v; }), check('Phone numbers', FR.phone, (v) => { FR.phone = v; }), check('Amounts of money', FR.money, (v) => { FR.money = v; })));
    const status = el('div', { class: 'result', 'data-fr': 'status' }), list = el('div', { class: 'list', 'data-fr': 'list' });
    const go = el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'fr-blackout', disabled: '', html: icon('redact') + '<span>Black out</span>' });
    const count = () => { const n = FR.hits.filter(h => h.on).length; go.disabled = !n; go.querySelector('span').textContent = n ? `Black out ${n}` : 'Black out'; V.hits = FR.hits.filter(h => h.on); redrawAll(); };
    const draw = () => {
      list.innerHTML = '';
      FR.hits.slice(0, 400).forEach((h, k) => {
        const cb = el('input', { type: 'checkbox', 'aria-label': `Black out “${h.text}” on page ${h.pi + 1}` }); cb.checked = h.on; cb.onchange = () => { h.on = cb.checked; count(); };
        const t2 = el('div', { class: 't2' }); t2.append(h.pre, el('mark', { text: h.text }), h.post);
        list.append(el('div', { class: 'item fr-item', 'data-fr-hit': String(k) }, cb, el('button', { type: 'button', class: 'fr-go', onclick: () => { V.hits = [h]; V.hitIndex = 0; redrawAll(); scrollToPage(h.pi, h.rects[0]); } }, el('span', { class: 'pg', text: 'p.' + (h.pi + 1) }), el('div', { class: 'meta' }, t2))));
      });
      if (FR.hits.length > 400) list.append(el('p', { class: 'hint', text: `The first 400 of ${FR.hits.length} are listed; all ${FR.hits.length} are blacked out unless the whole lot is unticked.` }));
      count();
    };
    const find = async () => {
      FR.words = ta.value;
      const words = [...new Set(ta.value.split(/\n+/).map(w => w.trim()).filter(w => w.length >= 2))];
      if (!words.length && !FR.email && !FR.phone && !FR.money) { status.textContent = 'Type a word, or tick emails, phone numbers or amounts.'; return; }
      status.textContent = 'Looking…'; FR.hits = []; draw();
      const finder = (str) => {
        const out = [];
        for (const w of words) for (const m of str.matchAll(wordsPattern(w))) out.push([m.index, m.index + m[0].length, w]);
        for (const k of ['email', 'phone', 'money']) if (FR[k]) { const [re, what] = PATTERNS[k]; re.lastIndex = 0; let m; while ((m = re.exec(str))) { out.push([m.index, m.index + m[0].length, what]); if (!m[0].length) re.lastIndex++; } }
        return out;
      };
      try { FR.hits = await collectHits(finder, status); } catch (err) { status.textContent = 'Could not look through the pages: ' + (err.message || err); return; }
      const pages = new Set(FR.hits.map(h => h.pi)).size;
      status.textContent = FR.hits.length ? `${FR.hits.length} found on ${pages} page${pages > 1 ? 's' : ''} – untick any to keep. Comments, form fields and bookmarks are checked when you save.` : 'Nothing found on the pages. Comments and form fields are not looked through here.' + (S.pages.some(p => !p.src && !p.ocr) ? ' (Scanned pages are searched once their words are read – open Edit on them first.)' : '');
      draw();
    };
    go.onclick = () => {
      const sel = FR.hits.filter(h => h.on); if (!sel.length) return;
      checkpoint(); const keys = new Set();
      for (const h of sel) { const e = entryByKey(h.key); if (!e) continue; for (const r of h.rects) e.objs.push({ id: uid(), type: 'redact', rect: padRect(r, 0.5) }); keys.add(h.key); }
      for (const k of keys) emit('objs', k);
      FR.hits = []; V.hits = []; redrawAll(); closeSheet();
      toast(`${sel.length} blacked out on ${keys.size} page${keys.size > 1 ? 's' : ''}. What is under each box is permanently removed when you save; the rest of the page stays real text.`);
    };
    b.append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', 'data-act': 'fr-find', html: icon('search') + '<span>Find</span>', onclick: find }),
      el('button', { type: 'button', class: 'btn small', text: 'Tick all', onclick: () => { FR.hits.forEach(h => h.on = true); draw(); } }),
      el('button', { type: 'button', class: 'btn small', text: 'Untick all', onclick: () => { FR.hits.forEach(h => h.on = false); draw(); } })), status, list, el('div', { class: 'save-actions' }, go));
    FR.hits = FR.hits.filter(h => entryByKey(h.key)); if (FR.hits.length) draw();
  }, { kind: 'findredact', compact: false, onClose: () => { V.hits = []; V.hitIndex = -1; redrawAll(); } });
}
let REP = { find: '', with: '', cs: false, hits: [] };
function openFindReplace() {
  if (!S.pages.length) { toast('Open a PDF first.'); return; }
  openSheet('Find & replace', (b) => {
    b.append(el('p', { class: 'hint', text: 'Find words across the whole PDF, also in text you added, and replace them as real text. Untick any place you want to leave as it is.' }));
    const fIn = el('input', { class: 'field', type: 'search', placeholder: 'Find…', 'aria-label': 'Find text', 'data-rep': 'find', value: REP.find });
    const rIn = el('input', { class: 'field', type: 'text', placeholder: 'Replace with…', 'aria-label': 'Replace with', 'data-rep': 'with', value: REP.with });
    const csChk = check('Match case', REP.cs, (v) => { REP.cs = v; });
    const status = el('div', { class: 'result', 'data-rep': 'status' }), list = el('div', { class: 'list', 'data-rep': 'list' });
    const go = el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'rep-apply', disabled: '', html: icon('edit') + '<span>Replace</span>' });
    // (a space also finds the end of a line: a paragraph is looked through, and set, as one text, 3.14.0)
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ \\n]'), said = (l) => (l.some(h => h.P || h.id) ? 'place' : 'line') + (l.length > 1 ? 's' : '');
    REP.hits = REP.hits.filter(h => entryByKey(h.key)); // (of this document, not of one closed since)
    const count = () => {
      const sel = REP.hits.filter(h => h.on);
      const occ = sel.reduce((t, h) => t + h.n, 0);
      go.disabled = !sel.length;
      go.querySelector('span').textContent = sel.length ? `Replace ${occ} in ${sel.length} ${said(sel)}` : 'Replace';
      V.hits = sel.map(h => ({ pi: h.pi, key: h.key, rects: h.rects }));
      redrawAll();
    };
    const draw = () => {
      list.innerHTML = '';
      REP.hits.slice(0, 400).forEach((h, k) => {
        const cb = el('input', { type: 'checkbox', 'aria-label': `Replace on page ${h.pi + 1}` });
        cb.checked = h.on; cb.onchange = () => { h.on = cb.checked; count(); };
        const t2 = el('div', { class: 't2' }); t2.append(h.pre, el('mark', { text: h.match }), h.post);
        list.append(el('div', { class: 'item fr-item', 'data-rep-hit': String(k) }, cb,
          el('button', { type: 'button', class: 'fr-go', onclick: () => { V.hits = [{ pi: h.pi, key: h.key, rects: h.rects }]; V.hitIndex = 0; redrawAll(); scrollToPage(h.pi, h.rects[0]); } },
            el('span', { class: 'pg', text: 'p.' + (h.pi + 1) }), el('div', { class: 'meta' }, t2))));
      });
      if (REP.hits.length > 400) list.append(el('p', { class: 'hint', text: `The first 400 of ${REP.hits.length} are listed; all that are ticked will be replaced.` }));
      count();
    };
    const find = async () => {
      REP.find = fIn.value; REP.with = rIn.value;
      const q = fIn.value;
      if (!q) { status.textContent = 'Type text to find first.'; return; }
      status.textContent = 'Searching…'; REP.hits = []; draw();
      const re = REP.re = new RegExp(escRe(q), REP.cs ? 'g' : 'gi');
      for (let pi = 0; pi < S.pages.length; pi++) {
        const e = S.pages[pi];
        await hiddenKnown(e); const lines = await linesOn(e), look = { entry: e, lines }, taken = new Set();
        if (lines.length && e.src && !e.hiddenText) await Flow.pageCtx(e).catch(() => null);
        const add = (cur, more) => { const ms = [...cur.matchAll(re)]; if (!ms.length) return; const m0 = ms[0], a = Math.max(0, m0.index - 24), z = Math.min(cur.length, m0.index + m0[0].length + 28), one = (t) => t.replace(/\n/g, ' ');
          REP.hits.push({ pi, key: e.key, n: ms.length, pre: (a ? '…' : '') + one(cur.slice(a, m0.index)), match: one(m0[0]), post: one(cur.slice(m0.index + m0[0].length, z)) + (z < cur.length ? '…' : ''), on: true, ...more }); };
        for (const o of e.objs) { // what was typed or changed here, once each
          if (o.type === 'textedit' && !o.moved) for (const id of o.lineIds || [o.lineId]) taken.add(id);
          if (o.text && (o.type === 'textedit' && !o.moved && !o.pulledCover || o.type === 'text' && !o.carried && !o.description)) add(o.text, { id: o.id, rects: [o.rect] });
        }
        for (const L of lines) {
          if (!L.str || L.angle % 90 !== 0 || taken.has(L.id)) continue;
          const P = e.hiddenText || L.ocr ? null : Flow.paragraphFor(look, L);
          if (P && !P.lines.some(l => taken.has(l.id))) { for (const l of P.lines) taken.add(l.id); add(P.text, { P, L, rects: P.lines.map(l => l.rect) }); } else add(L.str, { L, rects: [L.rect] });
        }
      }
      const pages = new Set(REP.hits.map(h => h.pi)).size;
      const occ = REP.hits.reduce((t, h) => t + h.n, 0);
      status.textContent = REP.hits.length ? `${occ} match${occ > 1 ? 'es' : ''} in ${REP.hits.length} ${said(REP.hits)} across ${pages} page${pages > 1 ? 's' : ''}.` : 'Nothing found.';
      draw();
    };
    fIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
    rIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (REP.hits.length) go.click(); else find(); } });
    go.onclick = async () => {
      REP.with = rIn.value;
      const sel = REP.hits.filter(h => h.on); if (!sel.length) return;
      const re = REP.re;
      checkpoint();
      const keys = new Set();
      let total = 0, done = 0; const aside = new Map(); go.disabled = true;
      try { for (const h of sel) {
        const e = entryByKey(h.key); if (!e) continue;
        re.lastIndex = 0; if (sel.length > 3 || !e.src || e.hiddenText) busy(`Replacing… ${++done} of ${sel.length}`);
        const ids = h.P ? h.P.lines.map(l => l.id) : h.L ? [h.L.id] : []; let o = h.id ? findObj(h.key, h.id) : e.objs.find(x => x.type === 'textedit' && !x.moved && (x.lineIds || [x.lineId]).some(i => ids.includes(i))), fresh = null, para = null, gone = null;
        if (!o && h.L) {
          const pv = await viewOrDrawn(e, aside).catch(() => null) || { entry: e, key: e.key }; for (const l of h.P ? h.P.lines : [h.L]) await fontsOf(pv, l);
          const mv = e.objs.filter(x => x.moved && ids.includes(x.lineId)), d = mv[0]?.flowDy || 0; // (moved by an edit above: set where it now is)
          let made; if (h.P) { made = paraObject(pv, h.P, d); if (!made.loaded) { await Promise.race([document.fonts.load(made.fspec, made.o.text).then(() => document.fonts.ready), new Promise(r => setTimeout(r, 4000))]).catch(() => { }); made = paraObject(pv, h.P, d); } para = true; }
          else { made = lineObject(pv, h.L); if (made?.o && d) { made.o.rect = made.o.rect.map((v, i) => i % 2 ? v + d : v); made.o.flowDy = d; } const cw = made?.o && !made.o.onScan && !(made.o.rot || 0) && Flow.cellOf(e, h.L); if (cw) { made.o.wrapW = +cw.toFixed(2); made.o.cell = true; } }
          if (!made?.o) continue;
          o = made.o; o.id = o.id || uid(); fresh = pv; gone = mv;
        }
        if (!o) continue;
        const nextTxt = o.text.replace(re, () => REP.with);
        if (nextTxt !== o.text) {
          if (o.spans?.length) { re.lastIndex = 0; let t = o.text, sp = o.spans; for (const m of [...t.matchAll(re)].reverse()) sp = spansReplaced(sp, m.index, m.index + m[0].length, REP.with); o.spans = sp; } // (each word keeps its look, 3.3.0)
          o.text = nextTxt; if (fresh) e.objs = [...e.objs.filter(x => !gone.includes(x)), o];
          const pv0 = fresh || viewFor(h.key); if (pv0?.vp && !para) wrapGrown(pv0, o);
          if (o.type === 'text' && !nextTxt.trim() && !o.keepEmpty) e.objs = e.objs.filter(x => x !== o); else fitText(o);
          keys.add(h.key);
          total += h.n;
          if (fresh && !para && pictureWords(fresh, h.L)) await matchScan(fresh, o, [h.L]).catch(() => { }); // (on a scan: in its own look, the other words left as they are, 3.4.0)
        }
      } } finally { busy(null); for (const q of aside.values()) freeCanvas(q.canvas); go.disabled = false; }
      if (keys.size) { S.dirty = true; for (const k of keys) emit('objs', k); updateChrome(); }
      REP.hits = []; V.hits = []; redrawAll(); closeSheet();
      toast(total ? `Replaced ${total} occurrence${total > 1 ? 's' : ''} across ${keys.size} page${keys.size > 1 ? 's' : ''}.` : 'Nothing changed.');
    };
    b.append(fIn, rIn, csChk,
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn', 'data-act': 'rep-find', html: icon('search') + '<span>Find</span>', onclick: find }),
        el('button', { type: 'button', class: 'btn small', text: 'Tick all', onclick: () => { REP.hits.forEach(h => h.on = true); draw(); } }),
        el('button', { type: 'button', class: 'btn small', text: 'Untick all', onclick: () => { REP.hits.forEach(h => h.on = false); draw(); } })),
      status, list, el('div', { class: 'save-actions' }, go));
    if (REP.hits.length) draw();
    setTimeout(() => fIn.focus({ preventScroll: true }), 40);
  }, { kind: 'findreplace', compact: false, onClose: () => { V.hits = []; V.hitIndex = -1; redrawAll(); } });
}
function markAllHits(kind) {
  if (!V.hits.length) { toast('Search first.'); return; }
  checkpoint();
  const by = new Map();
  for (const h of V.hits) {
    const e = entryByKey(h.key); if (!e) continue;
    if (kind === 'highlight') e.objs.push({ id: uid(), type: 'markup', sub: 'highlight', quads: h.quads, color: P.highlight.color, opacity: P.highlight.opacity, selText: h.text });
    else for (const r of h.rects) e.objs.push({ id: uid(), type: 'redact', rect: padRect(r, 0.5) });
    by.set(h.key, 1);
  }
  for (const k of by.keys()) emit('objs', k);
  toast(kind === 'highlight' ? `${V.hits.length} matches highlighted.` : `${V.hits.length} matches marked. They are removed when you save.`);
}

// ---------- comments list ----------
async function openComments() {
  openSheet('Comments', (b) => { b.append(el('div', { class: 'list', id: 'cmtList' }, el('div', { class: 'hint', text: 'Loading…' }))); }, { kind: 'comments' });
  renderComments();
}
const SUB_LABEL = { highlight: 'Highlight', underline: 'Underline', strike: 'Strike', rect: 'Rectangle', ellipse: 'Circle' };
const ANNOT_LABEL = { Text: 'Note', FreeText: 'Text box', Highlight: 'Highlight', Underline: 'Underline', StrikeOut: 'Strike', Squiggly: 'Squiggly', Ink: 'Drawing', Square: 'Rectangle', Circle: 'Circle', Line: 'Line', Polygon: 'Polygon', PolyLine: 'Polyline', Stamp: 'Stamp', FileAttachment: 'Attachment', Caret: 'Caret', Sound: 'Sound', Redact: 'Redaction (unapplied)' };
async function renderComments() {
  const list = $('#cmtList'); if (!list) return;
  const rows = [];
  for (let pi = 0; pi < S.pages.length; pi++) {
    const e = S.pages[pi];
    for (const o of e.objs) if (COMMENT_TYPES.has(o.type)) rows.push({ pi, e, mine: o });
    if (e.src) for (const a of await pageAnnots(e)) if (ANNOT_LABEL[a.annotationType === undefined ? a.subtype : a.subtype]) rows.push({ pi, e, a });
  }
  if (!$('#cmtList')) return;
  list.innerHTML = '';
  if (!rows.length) { list.append(el('div', { class: 'hint', text: 'No comments in this document.' })); return; }
  for (const r of rows) {
    if (r.mine) {
      const o = r.mine;
      const txt = o.text || o.comment || o.selText || o.label || '';
      list.append(el('div', { class: 'item' }, el('span', { class: 'pg', text: 'p.' + (r.pi + 1) }),
        el('div', { class: 'meta' }, el('div', { class: 't1', text: (SUB_LABEL[o.sub] || TYPE_LABEL[o.type]) + ' (new)' }), txt ? el('div', { class: 't2', text: txt }) : null),
        el('button', { type: 'button', class: 'btn small', text: 'Go', onclick: () => { closeSheet(); scrollToPage(r.pi, o.rect || o.quads?.[0]?.slice(4, 8).concat([]) && null); select(r.e.key, o.id); } }),
        el('button', { type: 'button', class: 'btn small danger', text: 'Delete', onclick: () => { select(r.e.key, o.id); deleteSelected(); } })));
    } else {
      const a = r.a, k = delKey(r.e, a.id), del = !!S.delAnnots[k];
      const txt = a.contentsObj?.str || a.richText?.str || '';
      const who = a.titleObj?.str || '';
      list.append(el('div', { class: 'item' + (del ? ' deleted' : '') }, el('span', { class: 'pg', text: 'p.' + (r.pi + 1) }),
        el('div', { class: 'meta' }, el('div', { class: 't1', text: ANNOT_LABEL[a.subtype] + (who ? ' · ' + who : '') }), txt ? el('div', { class: 't2', text: txt }) : null),
        el('button', { type: 'button', class: 'btn small', text: 'Go', onclick: () => { closeSheet(); scrollToPage(r.pi, a.rect); } }),
        el('button', { type: 'button', class: 'btn small' + (del ? '' : ' danger'), text: del ? 'Restore' : 'Delete', onclick: () => { checkpoint(); const all = rows.filter(x => x.e === r.e && x.a).map(x => x.a), take = (q) => { const kq = delKey(r.e, q.id); if (del) delete S.delAnnots[kq]; else S.delAnnots[kq] = true; for (const z of all) if (z.inReplyTo === q.id) take(z); }; take(a); /* (with the answers to it, 3.13.0) */ emit('annots', r.e.key); renderComments(); } })));
    }
  }
}

// ---------- pages ----------
const orgSel = new Set();
// the pages a page tool works on: those ticked while Organize is open, else the one in view (3.13.0: ticks of a closed list, even of another file, were deleted or turned unseen)
const ticked = () => { const sh = $('#sheet'), on = !sh.hidden && sh.dataset.kind === 'organizer' ? S.pages.filter(p => orgSel.has(p.key)) : []; return (on.length ? on : [S.pages[V.current]]).filter(Boolean).map(p => p.key); };
async function rotatePages(keys, d) {
  checkpoint();
  for (const k of keys) { const e = entryByKey(k); if (e) e.rot = ((e.rot + d) % 360 + 360) % 360; }
  emit('pages'); toast(`Rotated ${keys.length} page${keys.length > 1 ? 's' : ''}.`);
}
async function deletePages(keys) {
  if (keys.length >= S.pages.length) { toast('A document needs at least one page.', true); return; }
  checkpoint();
  S.pages = S.pages.filter(p => !keys.includes(p.key));
  for (const k of keys) orgSel.delete(k);
  emit('pages'); toast(`Deleted ${keys.length} page${keys.length > 1 ? 's' : ''}.`);
}
export function duplicatePages(keys) {
  checkpoint();
  const out = [];
  for (const p of S.pages) { out.push(p); if (keys.includes(p.key)) { const c = structuredClone(p); c.key = uid('p'); const ids = new Map(c.objs.map(o => [o.id, uid()])); for (const o of c.objs) { o.id = ids.get(o.id); for (const [q, k] of [[o, 'below'], [o.measure, 'img']]) if (ids.has(q?.[k])) q[k] = ids.get(q[k]); } /* (3.13.0: a measure's photo too – new ones on the copy had no scale) */
    if (c.src) { c.copy = uid('c'); for (const k of Object.keys(S.delAnnots)) { const [id, of] = k.slice(p.src.length + 1).split('~'); if (k.startsWith(p.src + '|') && (of || '') === (p.copy || '')) S.delAnnots[delKey(c, id)] = S.delAnnots[k]; } }
    out.push(c); } }
  S.pages = out; emit('pages');
}
async function insertBlank() {
  const at = insertIndex();
  const ref = S.pages[at - 1] || S.pages[0];
  let w = 612, h = 792;
  if (ref) { const m = await pageMeta(ref); const v = effView(ref, m); w = (v[2] - v[0]) * (m.unit || 1); h = (v[3] - v[1]) * (m.unit || 1); if (effRot(ref, m) % 180) [w, h] = [h, w]; }
  checkpoint();
  S.pages.splice(at, 0, { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: Math.round(w), h: Math.round(h) }, objs: [] });
  emit('pages'); toast('Blank page inserted.');
}
export async function cropAll() {
  const e = S.pages[V.current];
  if (!e?.crop) { toast('Drag a crop area on a page first.'); return; }
  // the same margins on every page as it is shown (3.13.0: the same place on a page of another size ran past its edge, and pages of a merged file were left out without a word)
  const box = async (p) => viewport(p, await pageMeta(p), 1, true), v0 = await box(e), c = v0.convertToViewportRectangle(e.crop), m = [Math.min(c[0], c[2]), Math.min(c[1], c[3]), v0.width - Math.max(c[0], c[2]), v0.height - Math.max(c[1], c[3])], put = []; let small = 0;
  for (const p of S.pages) if (p !== e) { const v = await box(p); if (v.rotation === v0.rotation && v.viewBox.every((x, i) => x === v0.viewBox[i])) { put.push([p, e.crop.slice()]); continue; }
    const w = v.width - m[0] - m[2], h = v.height - m[1] - m[3]; if (w < 36 || h < 36) { small++; continue; } const a = v.convertToPdfPoint(m[0], m[1]), b = v.convertToPdfPoint(m[0] + w, m[1] + h); put.push([p, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]]); }
  checkpoint(); for (const [p, q] of put) p.crop = q;
  emit('pages'); toast(small ? `Crop applied. ${small} page${small > 1 ? 's are' : ' is'} too small for it and stay${small > 1 ? '' : 's'} as ${small > 1 ? 'they were' : 'it was'}.` : 'Crop applied to all pages.');
}
export function resetCrop(all) {
  checkpoint();
  for (const p of all ? S.pages : [S.pages[V.current]]) p.crop = null;
  emit('pages');
}

const thumbCache = new Map();
export async function thumb(entry, w) {
  const meta = await pageMeta(entry);
  // (a scanned or photographed page has no file behind it: it is known by its pictures – without them every such page counted as the same one, and all showed the first one's preview)
  const pics = entry.objs.filter(o => o.type === 'image').map(o => [o.asset, S.assets.get(o.asset)?.url, o.rect.map(Math.round), o.rot || 0].join()).join('|'), k = `${entry.src}:${entry.idx}:${entry.rot}:${entry.crop}:${w}:${entry.src ? '' : meta.view}:${pics}`;
  if (thumbCache.has(k)) return thumbCache.get(k);
  const p = (async () => {
    const vp0 = viewport(entry, meta, 1);
    const scale = w / vp0.width * Math.min(2, window.devicePixelRatio || 1);
    const vp = viewport(entry, meta, scale);
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    if (meta.page) await meta.page.render({ canvasContext: g, viewport: vp }).promise;
    // draw added images (e.g. image pages) so they are recognisable
    for (const o of entry.objs) if (o.type === 'image') {
      const a = S.assets.get(o.asset); if (!a) continue;
      const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = a.url; }); if (!img) continue;
      // (turned with its page; made small in halves, so thin letters fade instead of breaking up)
      const f = frame(o.rect, o.rot || 0), th = f.rot * Math.PI / 180, want = Math.max(f.W, f.H) * scale; let pic = img, pw = img.naturalWidth || img.width, ph = img.naturalHeight || img.height;
      while (Math.max(pw, ph) > want * 2.2 && Math.min(pw, ph) > 8) { const q = document.createElement('canvas'); q.width = pw = Math.max(1, Math.round(pw / 2)); q.height = ph = Math.max(1, Math.round(ph / 2)); const h = q.getContext('2d'); h.imageSmoothingQuality = 'high'; h.drawImage(pic, 0, 0, pw, ph); if (pic !== img) freeCanvas(pic); pic = q; }
      g.save(); g.imageSmoothingQuality = 'high'; g.transform(...vp.transform); g.transform(f.W * Math.cos(th), f.W * Math.sin(th), -f.H * Math.sin(th), f.H * Math.cos(th), f.ax + f.dx * f.H, f.ay + f.dy * f.H); g.transform(1, 0, 0, -1, 0, 1); g.drawImage(pic, 0, 0, 1, 1); g.restore(); if (pic !== img) freeCanvas(pic);
    }
    return c.toDataURL('image/jpeg', 0.8);
  })();
  thumbCache.set(k, p);
  return p;
}
function openOrganizer() {
  openSheet('Pages', (b) => {
    const bar = el('div', { class: 'orgbar' });
    const btn = (ic, label, fn) => ibtn(ic, label, fn);
    const selKeys = ticked;
    bar.append(
      btn('check', 'Select all', () => { if (orgSel.size === S.pages.length) orgSel.clear(); else S.pages.forEach(p => orgSel.add(p.key)); renderGrid(); }),
      btn('rotl', 'Left', () => rotatePages(selKeys(), -90)), btn('rotr', 'Right', () => rotatePages(selKeys(), 90)),
      btn('duplicate', 'Duplicate', () => duplicatePages(selKeys())), btn('trash', 'Delete', () => deletePages(selKeys())),
      btn('blank', 'Blank page', () => insertBlank()), btn('insert', 'Insert PDF', () => $('#fileInsert').click()), btn('image', 'Images', () => $('#fileImages').click()),
      btn('link', 'Link or Drive', () => Remote.openRemoteSheet({ title: 'Link or Drive', accept: 'all', multiple: true, onFiles: (fs) => {
        const imgs = fs.filter(f => f.type.startsWith('image/'));
        const docs = fs.filter(f => !f.type.startsWith('image/'));
        if (imgs.length) photosAdd(imgs);
        if (docs.length) (window.__pdfstudio?.insertPDFs ? window.__pdfstudio.insertPDFs(docs) : window.__pdfstudio?.openFiles(docs));
      } })),
      btn('extract', 'Extract', () => openExport('extract')), btn('split', 'Split', () => openExport('split')));
    b.append(bar, el('div', { class: 'hint', text: 'Tap a page to go to it. Tick pages to select them. Drag ⠿ to move a page.' }), el('div', { class: 'grid', id: 'orgGrid' }));
    renderGrid();
  }, { kind: 'organizer' });
}
function renderGrid() {
  const grid = $('#orgGrid'); if (!grid) return;
  for (const k of [...orgSel]) if (!entryByKey(k)) orgSel.delete(k);
  grid.innerHTML = '';
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) if (en.isIntersecting) {
      io.unobserve(en.target);
      const e = entryByKey(en.target.dataset.key); if (!e) continue;
      thumb(e, 104).then(url => { const tc = en.target.querySelector('.tc'); if (tc) { tc.innerHTML = ''; tc.append(el('img', { src: url, alt: '', style: 'max-width:100%;max-height:100%;box-shadow:0 1px 6px rgba(0,0,0,.4)' })); } }).catch(unlessClosed());
    }
  }, { root: $('#sheetBody'), rootMargin: '200px' });
  S.pages.forEach((e, i) => {
    const cb = el('input', { type: 'checkbox', class: 'tsel', 'aria-label': 'Select page ' + (i + 1) }), pick = el('label', { class: 'tselw' }, cb); cb.checked = orgSel.has(e.key);
    cb.onchange = () => { cb.checked ? orgSel.add(e.key) : orgSel.delete(e.key); t.classList.toggle('sel', cb.checked); };
    const handle = el('button', { type: 'button', class: 'drag', 'aria-label': 'Drag to reorder page ' + (i + 1), html: icon('drag') });
    const t = el('div', { class: 'thumb' + (orgSel.has(e.key) ? ' sel' : '') + (i === V.current ? ' cur' : ''), 'data-key': e.key },
      el('button', { type: 'button', class: 'tc', 'aria-label': `Go to page ${i + 1}`, ...(i === V.current ? { 'aria-current': 'page' } : {}) }), el('span', { class: 'tn', text: String(i + 1) + (e.rot ? ` · ${e.rot}°` : '') }), pick, handle);
    t.addEventListener('click', (ev) => { if (ev.target.closest('.tselw, .drag')) return; scrollToPage(i); if (window.innerWidth < 900) closeSheet(); else renderGrid(); });
    handle.addEventListener('pointerdown', (ev) => startReorder(ev, e.key, t));
    handle.addEventListener('keydown', (ev) => { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); movePage(e.key, i + (ev.key === 'ArrowLeft' ? -1 : 2)); setTimeout(() => document.querySelector(`#orgGrid .thumb[data-key="${e.key}"] .drag`)?.focus(), 0); } }); // keep focus on the moved page: press again to keep moving it
    grid.append(t); io.observe(t);
  });
}
function movePage(key, toIndex) { // toIndex: insertion position in current array
  const from = S.pages.findIndex(p => p.key === key);
  if (from < 0) return;
  const moving = orgSel.has(key) && orgSel.size > 1 ? S.pages.filter(p => orgSel.has(p.key)) : [S.pages[from]];
  const before = S.pages.slice(0, toIndex).filter(p => !moving.includes(p)).length;
  const rest = S.pages.filter(p => !moving.includes(p));
  const next = [...rest.slice(0, before), ...moving, ...rest.slice(before)];
  if (next.every((p, i) => p === S.pages[i])) return;
  checkpoint(); S.pages = next; emit('pages');
}
function startReorder(ev, key, tile) {
  ev.preventDefault();
  const h = ev.currentTarget; h.setPointerCapture(ev.pointerId);
  const ghost = tile.cloneNode(true); ghost.classList.add('ghost'); document.body.append(ghost);
  const place = (x, y) => { ghost.style.left = (x - 52) + 'px'; ghost.style.top = (y - 60) + 'px'; };
  place(ev.clientX, ev.clientY);
  let target = null;
  const body = $('#sheetBody');
  const move = (e) => {
    place(e.clientX, e.clientY);
    const r = body.getBoundingClientRect();
    if (e.clientY < r.top + 40) body.scrollTop -= 12; else if (e.clientY > r.bottom - 40) body.scrollTop += 12;
    document.querySelectorAll('.thumb.drop-before').forEach(n => n.classList.remove('drop-before'));
    const tiles = [...document.querySelectorAll('#orgGrid .thumb')];
    target = tiles.length;
    for (let i = 0; i < tiles.length; i++) {
      const b = tiles[i].getBoundingClientRect();
      if (e.clientY < b.bottom && (e.clientY < b.top || e.clientX < b.left + b.width / 2)) { target = i; tiles[i].classList.add('drop-before'); break; }
    }
  };
  const up = () => {
    h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
    ghost.remove(); document.querySelectorAll('.thumb.drop-before').forEach(n => n.classList.remove('drop-before'));
    if (target !== null) movePage(key, target);
  };
  h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
}

// ---------- save / export ----------
const SAVE_KEY = 'pdfstudio.saveopts';
// (flattening is for the document it was chosen for, 3.3.1: remembered, it burnt in the notes of every later file without a word)
let flatDoc = null;
const saveOpts = (() => { try { return { flattenAnnots: false, flattenForms: false, compress: null, author: '', ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'), flattenAnnots: false, flattenForms: false }; } catch { return { flattenAnnots: false, flattenForms: false, compress: null, author: '' }; } })();
const persistSave = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saveOpts)); } catch { } };
const redactCount = () => S.pages.reduce((n, p) => n + p.objs.filter(o => o.type === 'redact').length, 0);

// PDF → Word: the document as it is now (your changes included) as a .docx
// what to export, asked first (3.0.0): the pages, and for Word whether the look comes along. → { idx, keep } or null
function askExport(kind) {
  const n = S.pages.length, word = kind === 'word', sel = S.pages.map((p, i) => orgSel.has(p.key) ? i + 1 : 0).filter(Boolean);
  return new Promise((done) => {
    let keep = (() => { try { return localStorage.getItem('pdfstudio.wordLook') !== '0'; } catch { return true; } })(), out = null;
    openSheet(word ? 'Save as Word' : 'Save as Excel', (b) => {
      const rng = el('input', { class: 'field', value: sel.length ? sel.join(',') : `1-${n}`, 'aria-label': 'Pages to export', 'data-act': 'export-pages', autocomplete: 'off', inputmode: 'text' });
      const go = () => { const idx = parseRange(rng.value, n); if (!idx) { toast(`Enter pages between 1 and ${n}, for example 1-3, 5.`, true); rng.focus(); return; } out = { idx: [...new Set(idx)].sort((x, y) => x - y), keep }; closeSheet(); };
      rng.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      b.append(el('div', { class: 'col' }, el('label', { text: 'Pages (e.g. 1-3, 5)' }), rng));
      if (word) b.append(check('Preserve images & formatting', keep, (v) => { keep = v; try { localStorage.setItem('pdfstudio.wordLook', v ? '1' : '0'); } catch { } }), el('p', { class: 'hint', text: 'Off: the words, lists and tables only, in one plain font – no pictures, colors, bold or italic.' }));
      else b.append(el('p', { class: 'hint', text: 'One sheet per page, its tables cell for cell. Pictures and colors are not carried over.' }));
      b.append(el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'export-go', html: icon(word ? 'word' : 'excel') + `<span>${word ? 'Make the Word file' : 'Make the Excel file'}</span>`, onclick: go })));
    }, { kind: 'export-options', compact: true, onClose: () => done(out) });
  });
}
const somePages = (r, idx) => idx.length === S.pages.length ? r.bytes : subsetPdf(r.bytes, idx);
export async function exportWord() {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  const ask = await askExport('word'); if (!ask) return;
  const r = await build({ flattenForms: true }); if (!r) return; // (flattened: what is filled into fields is no text of the page, and was left out, 3.13.0)
  stoppable('Making the Word file…');
  try {
    const W = await import('./word.js?v=3.13.1');
    const d = await W.pdfToDocx(await somePages(r, ask.idx), { plain: !ask.keep, onProgress: (m) => busy('Making the Word file – ' + m) });
    busy(null);
    const meta = d.pages ? `${d.pages} page${d.pages === 1 ? '' : 's'}${d.pageSize ? ' · ' + d.pageSize : ''}.` : '';
    const note = [meta, !ask.keep ? 'Words, lists and tables only, in one plain font.' : 'Headings, bullet & numbered lists, bold / italic / underline, hyperlinks, tables and pictures carried over; exact page breaks may differ.'].filter(Boolean).join(' ');
    offerFile(new Uint8Array(await d.blob.arrayBuffer()), baseName(S.fileName || 'document') + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', note, 'Save the Word file', d.warnings);
  } catch (e) { busy(null); if (isStopped(e)) { toast('Stopped – no Word file was made.'); return; } console.error(e); toast('The Word file could not be made: ' + (e.message || e), true); }
}
// PDF → Excel: each page a worksheet, its tables cell for cell, numbers as numbers
export async function exportExcel() {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  const ask = await askExport('excel'); if (!ask) return;
  const r = await build({ flattenForms: true }); if (!r) return;
  stoppable('Making the Excel file…');
  try {
    const X = await import('./toexcel.js?v=3.13.1');
    const d = await X.pdfToXlsx(await somePages(r, ask.idx), { numbers: ask.idx.map(i => i + 1), onProgress: (m) => busy('Making the Excel file – ' + m) });
    busy(null);
    const note = `${d.sheets} sheet${d.sheets > 1 ? 's' : ''} (one per page), ${d.numbers} numbers kept as numbers.`;
    offerFile(new Uint8Array(await d.blob.arrayBuffer()), baseName(S.fileName || 'document') + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', note, 'Save the Excel file', d.left);
  } catch (e) { busy(null); if (isStopped(e)) { toast('Stopped – no Excel file was made.'); return; } console.error(e); toast('The Excel file could not be made: ' + (e.message || e), true); }
}
async function build(opts) {
  const nr = redactCount();
  if (nr && !opts.skipRedactConfirm) {
    const pages = S.pages.filter(p => p.objs.some(o => o.type === 'redact')).length;
    const ok = await modal('Apply redactions?', `${nr} marked area${nr > 1 ? 's' : ''} on ${pages} page${pages > 1 ? 's' : ''} will be permanently removed. What is under each box – words, drawn lines – is taken out of the file; the rest of the page stays real text. (A page with a picture under a box is turned into a picture, so nothing under the box survives.)`, [{ label: 'Cancel', value: false }, { label: 'Apply and save', value: true, primary: true }]);
    if (!ok) return null;
  }
  stoppable('Building PDF…');
  try {
    if (matching.size) await looksMatched();
    const r = await buildPdf({ ...opts, progress: (m) => busy(m) });
    return r;
  } catch (e) {
    if (isStopped(e)) { toast('Stopped.'); return null; }
    if (e instanceof SaveError) console.warn(e.message); else console.error(e);
    await modal('Could not save', e instanceof SaveError ? e.message : 'The PDF could not be written: ' + (e.message || e), [{ label: 'OK', value: true, primary: true }]);
    return null;
  } finally { busy(null); }
}
function outName(suffix = '') { return baseName(S.fileName || 'document') + suffix + '.pdf'; }
const STAYS = /redact|signed/i; // (what was, or was not, taken out of the file, and signatures: read before it goes)
function reportWarnings(w) { if (!w?.length) return; const keep = w.filter(x => STAYS.test(x)), pass = w.filter(x => !STAYS.test(x)); if (pass.length) toast(pass.join(' '), true); keep.forEach(notice); }
export async function quickSave() {
  if (S.fileHandle?.createWritable) {
    const r = await build({ ...saveOpts, compress: null }); if (!r) return;
    try {
      if ((await S.fileHandle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') await S.fileHandle.requestPermission?.({ mode: 'readwrite' });
      const w = await S.fileHandle.createWritable(); await w.write(r.bytes); await w.close();
      S.dirty = false; updateChrome(); toast(`Saved to ${S.fileHandle.name} (${fmtBytes(r.bytes.length)}).`); reportWarnings(r.warnings); Recent.remember(r.bytes, S.fileHandle.name, S.pages.length, null, true); return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  openSave();
}
// ---------- protect & unlock (qpdf on the device) ----------
// Opened a protected file: offer to unlock this copy. With an open password the user just typed it; with only the
// author's restrictions (no open password) removing them is said plainly. Unknown open passwords never get here.
export async function offerUnlock(src, direct) {
  await src?.checked;
  if (!src || src.encrypted !== true) return;
  const owner = !src.pw;
  const go = await modal(owner ? 'PDF with restrictions' : 'Password-protected PDF',
    owner ? `“${src.name}” opens without a password, but its author restricted what can be done with it (such as editing or printing). PDF Studio can remove the restrictions from this copy so you can edit and save it. Only do this for files you're allowed to change. The original file is not changed.`
      : `“${src.name}” is protected with the password you just entered. To edit and save it, unlock this copy (on this device). The original file is not changed.`,
    [{ label: 'Just view', value: false }, { label: owner ? 'Remove restrictions' : 'Unlock to edit', value: true, primary: true }]);
  if (!go) { if (!direct) toast('Viewing only. To edit later: Export → Unlock.'); return false; }
  return unlockSource(src);
}
export async function unlockSource(src) {
  busy('Unlocking on this device…');
  try {
    const { decryptPdf } = await import('./qpdf.js?v=3.13.1');
    let had = null; try { const P = await src.pdf.getPermissions(), F = pdfjsLib.PermissionFlag; had = { open: src.pw || '', noPrint: !!P && !P.includes(F.PRINT), noCopy: !!P && !P.includes(F.COPY), noEdit: !!P && !P.includes(F.MODIFY_CONTENTS) }; } catch { }
    const bytes = await decryptPdf(src.bytes, src.pw);
    await replaceSourceBytes(src, bytes); src.had = had; // (kept in memory only: Save offers to protect it again as it was)
    emit('all');
    toast('Unlocked – this copy can be edited and saved. It saves without protection unless you tick “Protect it again” in the Save panel.');
    return true;
  } catch (e) {
    console.warn(e);
    toast(/invalid password/i.test(e.message) ? 'That password does not unlock this file.' : `Could not unlock: ${e.message}`, true);
    return false;
  } finally { busy(null); }
}
// Save screen: the PDF is prepared first, then one tap hands it over (share sheet / download) — iPhone needs that tap.
const pdfaFont = (name) => fetch(new URL(`../fonts/${name}.ttf`, import.meta.url)).then(r => { if (!r.ok) throw new Error('Font file missing: ' + name + ' (open the app online once so it can keep its fonts)'); return r.arrayBuffer(); });
// opts.pdfa (2.39.6): the same sheet makes the PDF/A copy, and its own Save / Download buttons deliver it – the one
// path that reached the disk in every browser tested (a download started from a later box was dropped in one)
// opts.file = { bytes, name, mime, note, title } (2.39.8): a finished export (comparison report, Word, Excel)
// offered in this same sheet, with the same buttons
export const offerFile = (bytes, name, mime, note, title, left) => openSave({ file: { bytes, name, mime, note, title, left }, over: !!document.querySelector('.cmp:not([hidden])') });
// words that were redacted and still stand elsewhere (3.13.0): where, and one tap to mark them too
function stillThere(c) {
  const list = (P) => P.slice(0, 12).join(', ') + (P.length > 12 ? '…' : ''), of = (k) => [...new Set(c.places.filter(x => x.kind === k).map(x => x.page))].sort((a, b) => a - b), rows = [[c.pages, 'Page'], [of('comment'), 'Comment on page'], [of('field'), 'Form field on page']].filter(([P]) => P.length).map(([P, t]) => el('li', { text: `${t} ${list(P)}` }));
  const mark = async () => {
    const hits = c.pages.length ? await collectHits(c.find) : [], add = []; // (as Find & redact finds them)
    for (const h of hits) for (const r of h.rects) add.push([S.pages[h.pi], padRect(r, 0.5)]);
    for (const p of c.places) if (S.pages[p.page - 1] && p.rect?.length >= 4) add.push([S.pages[p.page - 1], padRect([Math.min(p.rect[0], p.rect[2]), Math.min(p.rect[1], p.rect[3]), Math.max(p.rect[0], p.rect[2]), Math.max(p.rect[1], p.rect[3])], 0.5)]);
    const inside = (e, r) => e.objs.some(o => o.type === 'redact' && o.rect[0] <= r[0] + 1 && o.rect[1] <= r[1] + 1 && o.rect[2] >= r[2] - 1 && o.rect[3] >= r[3] - 1), fresh = add.filter(([e, r]) => !inside(e, r));
    if (!fresh.length) { toast('These places could not be marked. Look at the pages named and mark them by hand.', true); return; }
    checkpoint(); for (const [e, r] of fresh) e.objs.push({ id: uid(), type: 'redact', rect: r }); for (const e of new Set(fresh.map(x => x[0]))) emit('objs', e.key);
    toast(`${fresh.length} more place${fresh.length > 1 ? 's' : ''} marked. Look at the black boxes on the pages, then save again.`);
  };
  return el('div', { class: 'note warn', 'data-still': '' }, el('strong', { text: 'Still in the file, not marked' }), el('ul', { class: 'still-list' }, ...rows), el('button', { type: 'button', class: 'btn small', 'data-act': 'mark-still', text: 'Mark these too', onclick: mark }));
}
export function openSave(opts = {}) {
  const A = !!opts.pdfa, F = opts.file || null, copy = A || !!F; // a copy: the document keeps its name and unsaved state
  const ext = F ? (/\.[a-z0-9]+$/i.exec(F.name)?.[0] || '') : '.pdf', mime = F?.mime || 'application/pdf';
  let prepared = null, building = 0;
  // password protection for this save (never stored)
  const prot = { open: '', owner: '', noPrint: false, noCopy: false, noEdit: false };
  const protOn = () => !!(prot.open || prot.noPrint || prot.noCopy || prot.noEdit);
  const nameIn = el('input', { class: 'field big-in', value: F ? F.name.slice(0, F.name.length - ext.length) : baseName(S.fileName || 'document') + (A ? ' - PDF-A' : ''), 'aria-label': 'File name', autocapitalize: 'off', spellcheck: 'false' });
  const status = el('div', { class: 'save-status', text: 'Preparing…' });
  const shareBtn = el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'save-share', disabled: true, html: icon(isIOS ? 'save' : 'share') + `<span>${isIOS ? 'Save to Files…' : 'Save / Share…'}</span>` });
  // edits marked red (run over other text, pushed off the page): saving past them is a choice, said on the button
  const warned = S.pages.some(p => p.clashes || p.flowOver);
  const dlBtn = el('button', { type: 'button', class: 'btn big wide' + (canShareFiles() ? '' : ' primary'), 'data-act': 'save-download', disabled: true, html: icon('save') + `<span>${warned ? 'Download anyway' : 'Download'}</span>` });
  const handleBtn = !copy && S.fileHandle?.createWritable ? el('button', { type: 'button', class: 'btn big wide', disabled: true, text: 'Save over ' + S.fileHandle.name }) : null;
  const fileName = () => { const n = safeName(nameIn.value.replace(new RegExp('\\' + ext + '$', 'i'), '')).name; return (n.toLowerCase().endsWith(ext.toLowerCase()) ? n.slice(0, n.length - ext.length) : n) + ext; };
  const nameNote = el('p', { class: 'hint', 'data-name-note': '', hidden: true }), tellName = () => { const n = safeName(nameIn.value).note; nameNote.textContent = n ? `${n} It is saved as “${fileName()}”.` : ''; nameNote.hidden = !n; }; nameIn.addEventListener('input', tellName);
  if (!copy && flatDoc !== S.pages[0]?.src + '|' + S.sources.length) { saveOpts.flattenAnnots = saveOpts.flattenForms = false; flatDoc = S.pages[0]?.src + '|' + S.sources.length; }
  if (!copy) nameIn.addEventListener('change', () => { S.fileName = fileName(); updateChrome(); if (/\{file\}/.test(JSON.stringify(S.marks || {}))) prepare(); else if (prepared) Recent.remember(prepared.bytes, S.fileName, S.pages.length, null, true); }); // (a header with the file's name: written anew with the new one, 3.13.0)
  // (a PDF/A copy is a copy: the document keeps its own name and its unsaved state)
  const done = (how) => { if (copy) { toast(prepared?.note ? how.replace(/\.$/, '') + ' · ' + prepared.note : how); return; } S.fileName = fileName(); S.dirty = false; updateChrome(); if (how) toast(how); if (prepared) Recent.remember(prepared.bytes, fileName(), S.pages.length, null, true); };
  shareBtn.onclick = () => { if (!prepared) return; if (!copy) S.fileName = fileName(); shareFile(prepared.bytes, fileName(), mime).then(() => { done('Saved.'); closeSheet(); }).catch(e => { if (e.name !== 'AbortError') toast('Sharing failed – try Download.', true); }); };
  dlBtn.onclick = () => { if (!prepared) return; download(prepared.bytes, fileName(), mime); done(sentMsg(fileName(), prepared.bytes.length)); };
  if (handleBtn) handleBtn.onclick = async () => { if (!prepared) return; try { if ((await S.fileHandle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') await S.fileHandle.requestPermission?.({ mode: 'readwrite' }); const w = await S.fileHandle.createWritable(); await w.write(prepared.bytes); await w.close(); done('Saved to ' + S.fileHandle.name); closeSheet(); } catch (e) { if (e.name !== 'AbortError') toast('Could not write to the original file – use Download.', true); } };
  let was = '';
  const prepare = async () => {
    const my = ++building; prepared = null;
    for (const bt of [shareBtn, dlBtn, handleBtn]) if (bt) bt.disabled = true;
    status.textContent = 'Preparing…'; status.className = 'save-status';
    try {
      if (F) { // already made: offered as it is
        prepared = { bytes: F.bytes, note: F.note || '' };
        status.textContent = `Ready · ${fmtBytes(F.bytes.length)}`; status.className = 'save-status ok';
        if (F.note) status.append(el('div', { class: 'note', text: F.note }));
        for (const bt of [shareBtn, dlBtn]) bt.disabled = false;
        return;
      }
      if (matching.size) { await looksMatched(); if (my !== building) return; }
      if (!copy) S.fileName = fileName();
      const r = await buildPdf({ ...saveOpts, sanitize: !!opts._sanitize, ...(A ? { flattenAnnots: true, flattenForms: true, plainMarks: true } : {}), compress: null, progress: (m) => { if (my === building) status.textContent = m; } });
      if (my !== building) return;
      let lockNote = opts._sanitize ? ' · sanitized' : '';
      if (A) { // the archive copy, made here; its buttons then deliver it
        status.textContent = 'Making the PDF/A copy…';
        const P = await import('./pdfa.js?v=3.13.1');
        const first = S.pages.find(p => p.src), src = first && srcById(first.src);
        let meta = {}; try { meta = src ? (await src.pdf.getMetadata()).info || {} : {}; } catch { }
        const di = S.docInfo || { title: meta.Title || '', author: meta.Author || '', subject: meta.Subject || '', keywords: meta.Keywords || '' };
        let res;
        try { res = await P.toPdfA(r.bytes, { info: { ...di, title: di.title || baseName(S.fileName || 'document') }, fontBytes: pdfaFont, onProgress: (m) => { if (my === building) status.textContent = m; } }); }
        catch (pe) { if (my !== building) return; if (pe instanceof P.PdfAError) { P.showRefusal(pe); return; } throw pe; }
        if (my !== building) return;
        r.bytes = res.bytes;
        const extra = [...res.notes, res.fonts.length ? `Fonts given their twins: ${res.fonts.join(', ')}.` : '', res.removed.length ? `Taken out: ${[...new Set(res.removed)].join(', ')}.` : ''].filter(Boolean).join(' ');
        r.note = `${P.PDFA_NOTE} (${res.checks.list.length} checks passed). For a formal check, run it through veraPDF.${extra ? ' ' + extra : ''}`;
        lockNote = ' · PDF/A-2b';
      }
      if (protOn()) {
        if ([prot.open, prot.owner].some(x => new TextEncoder().encode(x).length > 127)) { status.textContent = 'That password is too long. Use 127 characters at most (accented letters count double): no program could open the file.'; status.className = 'save-status err'; return; }
        status.textContent = 'Protecting (AES-256) on this device…';
        let pr;
        try { const { protectPdf } = await import('./qpdf.js?v=3.13.1'); pr = await protectPdf(r.bytes, prot); }
        catch (pe) { if (my !== building) return; status.textContent = 'Could not add the protection: ' + pe.message; status.className = 'save-status err'; return; }
        if (my !== building) return;
        r.bytes = pr.bytes;
        const what = [prot.open && 'password to open', prot.noPrint && 'no printing', prot.noCopy && 'no copying', prot.noEdit && 'no editing'].filter(Boolean).join(', ');
        lockNote = ` · protected: ${what}`;
        if ((prot.noPrint || prot.noCopy || prot.noEdit) && pr.ownerGenerated) r.warnings.push('No owner password was set, so the restrictions can’t be lifted with a password later – keep your unprotected original.');
      }
      prepared = r; was = state();
      if (!copy) updateChrome();
      status.textContent = `Ready · ${S.pages.length} page${S.pages.length > 1 ? 's' : ''} · ${fmtBytes(r.bytes.length)}${lockNote}`; status.className = 'save-status ok';
      for (const bt of [shareBtn, dlBtn, handleBtn]) if (bt) bt.disabled = false;
      if (r.warnings.length) status.append(el('div', { class: 'note', text: r.warnings.join(' ') }));
      if (r.note) status.append(el('div', { class: 'note', 'data-pdfa': 'note', text: r.note }));
      if (r.check?.pages?.length || r.check?.places?.length) status.append(stillThere(r.check));
      // (3.13.0: the work counts as saved when it is handed over – Download, Share, Save over – not when this panel is opened; and Download does not wait for the list)
      if (!copy) Recent.remember(r.bytes, S.fileName, S.pages.length, null, true).then(kept => { if (kept && my === building && prepared === r) status.firstChild.textContent += ' · copy kept in Recents'; });
    } catch (e) {
      if (my !== building) return;
      console.warn(e);
      status.textContent = e instanceof SaveError ? e.message : 'The PDF could not be written: ' + (e.message || e); status.className = 'save-status err';
      if (e.unlock) { const src = srcById(e.unlock); status.append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn small primary', 'data-act': 'unlock', html: icon('unlock') + '<span>Unlock it</span>', onclick: async () => { if (await offerUnlock(src, true)) prepare(); } }))); }
    }
  };
  // (3.8.1) pages of a scan still being read: said here – saved now, their words cannot be searched or copied – and the file is made anew with them once they are read
  if (!F) { const tell = el('p', { class: 'hint', 'data-reading': '', role: 'status', hidden: true }); let n0 = 0, seen = 0; const look = setInterval(() => { if (!status.isConnected) { if (++seen > 20 || tell.isConnected) clearInterval(look); return; } seen = 21; if (!tell.isConnected) status.after(tell); const n = S.reading || 0; if (n === n0) return;
    tell.hidden = !n; tell.textContent = n ? `The text of ${n} page${n > 1 ? 's is' : ' is'} still being read. Saved now, ${n > 1 ? 'those pages look' : 'that page looks'} the same but cannot be searched – wait here and ${n > 1 ? 'they are' : 'it is'} added.` : ''; if (!n) { tell.hidden = false; tell.textContent = 'All pages are read: their text is in the file.'; prepare(); } n0 = n; }, 300); }
  // the document changed while this panel is open: what was prepared is not it any more (1.7.1 – it went on saying "Saved")
  const state = () => JSON.stringify([S.pages.map(e => [e.key, e.rot, e.crop, e.objs]), S.formValues, S.delAnnots, S.marks, S.bookmarks, S.docInfo], (k, v) => k[0] === '_' ? undefined : v);
  const stale = () => {
    if (!status.isConnected && prepared) { offChange(stale); return; }
    if (F || !prepared || state() === was) return; // (the app's own work after a save – reading a scan's words – is no change)
    building++; prepared = null; for (const bt of [shareBtn, dlBtn, handleBtn]) if (bt) bt.disabled = true;
    status.className = 'save-status'; status.replaceChildren(el('div', { class: 'row' }, el('span', { text: 'Changed since it was saved.' }), el('button', { type: 'button', class: 'btn small primary', 'data-act': 'save-again', text: 'Save again', onclick: () => prepare() })));
  };
  if (!F) onChange(stale);
  openSheet(F ? (F.title || 'Save file') : A ? 'Save as PDF/A (archive)' : 'Save PDF', (b) => {
    b.append(el('div', { class: 'col' }, el('label', { text: 'File name' }), el('div', { class: 'name-row' }, nameIn, el('span', { class: 'ext', text: ext })), nameNote)); tellName();
    b.append(status);
    { const left = F ? F.left : S.leftOut; if (left?.length) b.append(el('div', { class: 'note', 'data-left': '' }, el('b', { text: F ? 'Not in this file:' : 'Not carried over from the original file:' }), el('ul', {}, ...left.map(t => el('li', { text: t }))))); } // (it was a message of five seconds, 3.13.0)
    if (copy) { b.append(el('div', { class: 'save-actions' }, canShareFiles() ? shareBtn : null, dlBtn)); return; }
    { const cl = S.pages.reduce((n, p) => n + (p.clashes || 0), 0); if (cl) b.append(el('div', { class: 'note warn', 'data-flow': 'clash', text: `${cl} ${cl > 1 ? 'texts run' : 'text runs'} over other text, a drawing, an item or off the side of the page (marked red and labeled). Shorten or move ${cl > 1 ? 'them' : 'it'} before saving, or save as it is.` })); }
    { const over = S.pages.reduce((n, p) => n + (p.flowOver || 0), 0); if (over) b.append(el('div', { class: 'note warn', 'data-flow': 'over', text: S.pages.some(p => p.widenPast && p.widen?.length) ? `A table you widened runs past the page’s edge – ${over} line${over > 1 ? 's' : ''} marked red on the page. Make a column narrower before saving.` : `${over} line${over > 1 ? 's' : ''} pushed down by your edits ${over > 1 ? 'overlap' : 'overlaps'} a table, a drawing, other text or the footer (marked red on the page). Shorten the text, or choose “Text below: stays” on the edit, before saving.` })); }
    if (redactCount()) b.append(el('div', { class: 'note', text: `${redactCount()} redaction mark${redactCount() > 1 ? 's' : ''} will be applied: what is under ${redactCount() > 1 ? 'them' : 'it'} is permanently taken out of the file; the rest of the page stays real text (a page with a picture under a mark becomes a picture).` }));
    // scanned pages: keep their photos as taken in the file, so their look can be changed when it is opened here again
    // (2.44.8) – on by default; off makes the file smaller. Remembered on this device.
    if (S.pages.some(p => p.look?.src && !p.src)) {
      const cb = el('input', { type: 'checkbox', 'data-act': 'keep-scan-src' }); cb.checked = keepScanOriginals();
      cb.onchange = () => { try { localStorage.setItem('pdfstudio.keepScanSrc', cb.checked ? '1' : '0'); } catch { } prepare(); };
      b.append(el('label', { class: 'check-row' }, cb, el('span', { text: 'Keep the scanned photos in the file – their look can be changed when it is opened here again (a bigger file)' })));
    }
    b.append(el('div', { class: 'save-actions' }, canShareFiles() ? shareBtn : null, handleBtn, dlBtn));
    if (isIOS) b.append(el('p', { class: 'hint', text: 'On iPhone, “Save to Files…” opens the share sheet – choose “Save to Files”, Mail, AirDrop or another app. The app stays open.' }));
    const more = el('details', { class: 'more' }, el('summary', { text: 'More options' }));
    more.append(check('Sanitize (strip hidden metadata)', !!opts._sanitize, (v) => { opts._sanitize = v; prepare(); }, 'Removes the author, title and all other properties, dates, private data of other programs, and what a camera noted in photos, such as the place.'));
    more.append(check('Flatten comments', saveOpts.flattenAnnots, (v) => { saveOpts.flattenAnnots = v; persistSave(); prepare(); }, 'Burn highlights, notes, drawings and stamps into the page.'));
    more.append(check('Flatten form fields', saveOpts.flattenForms, (v) => { saveOpts.flattenForms = v; persistSave(); prepare(); }, 'Make filled fields permanent (no longer editable).'));
    more.append(el('button', { type: 'button', class: 'btn small', text: 'Compress, export images, split…', onclick: () => openExport('save') }));
    more.append(el('button', { type: 'button', class: 'btn small', 'data-act': 'save-pdfa', text: 'Archive copy (PDF/A)…', onclick: () => action('pdfa') }));
    // password protection (AES-256, on the device)
    const pd = el('details', { class: 'more protect' }, el('summary', { html: icon('lock') + '<span>Password protection</span>' }));
    if (opts.protect) pd.open = true;
    let t; const later = () => { building++; prepared = null; for (const bt of [shareBtn, dlBtn, handleBtn]) if (bt) bt.disabled = true; status.textContent = 'Preparing…'; status.className = 'save-status'; clearTimeout(t); t = setTimeout(prepare, 450); }; // (what was ready has not this password: not to be handed out, 3.13.0)
    const pw = el('input', { class: 'field', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Leave empty: anyone can open it', 'aria-label': 'Password to open' });
    pw.addEventListener('input', () => { prot.open = pw.value; later(); });
    const own = el('input', { class: 'field', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'To lift the restrictions later', 'aria-label': 'Owner password' });
    own.addEventListener('input', () => { prot.owner = own.value; later(); });
    const ownRow = el('div', { class: 'col', hidden: true }, el('label', { text: 'Owner password (optional)' }), own);
    const showOwn = () => { ownRow.hidden = !(prot.noPrint || prot.noCopy || prot.noEdit); };
    const copyPw = el('button', { type: 'button', class: 'btn small', 'data-act': 'copy-pw', disabled: true, text: 'Copy password', onclick: () => navigator.clipboard?.writeText(pw.value).then(() => toast('Password copied. Keep it somewhere safe.'), () => toast('Copying is blocked here. Write the password down.', true)) });
    pw.addEventListener('input', () => { copyPw.disabled = !pw.value; });
    const hide = check('Hide what I type', false, (v) => { pw.type = own.type = v ? 'password' : 'text'; });
    pd.append(el('div', { class: 'col' }, el('label', { text: 'Password to open' }), pw), el('div', { class: 'row' }, copyPw),
      el('p', { class: 'hint', text: 'Keep it safe: if it is lost, the file can’t be opened – PDF Studio can’t recover it. Encrypted with AES-256 on this device.' }),
      el('label', { class: 'sublbl', text: 'Restrictions' }),
      check('Block printing', false, (v) => { prot.noPrint = v; showOwn(); prepare(); }),
      check('Block copying text', false, (v) => { prot.noCopy = v; showOwn(); prepare(); }),
      check('Block editing', false, (v) => { prot.noEdit = v; showOwn(); prepare(); }, 'Restrictions are honored by PDF apps; they are not a lock like the open password.'),
      ownRow, hide);
    b.append(more, pd);
    // opened with a password or restrictions, unlocked here: it would be saved open, which is easily forgotten (3.13.0)
    { const had = S.sources.find(s => s.had && S.pages.some(p => p.src === s.id))?.had; if (had && (had.open || had.noPrint || had.noCopy || had.noEdit)) more.before(check(had.open ? 'Protect it again with the same password' : 'Restrict it again as it was', false, (v) => { Object.assign(prot, v ? had : { open: '', noPrint: false, noCopy: false, noEdit: false }); pw.value = prot.open; copyPw.disabled = !pw.value; [...pd.querySelectorAll('input[type=checkbox]')].slice(0, 3).forEach((c, i) => { c.checked = [prot.noPrint, prot.noCopy, prot.noEdit][i]; }); showOwn(); prepare(); }, 'It was protected when you opened it. Without this it is saved unprotected.')); }
    if (opts.protect) setTimeout(() => { pd.scrollIntoView({ block: 'nearest' }); pw.focus({ preventScroll: true }); }, 50);
  }, { kind: F ? 'file-save' : A ? 'pdfa-save' : 'save', over: !!opts.over });
  prepare();
}
async function deliver(bytes, name, primary) {
  const r = await deliverFile(bytes, name);
  if (r && primary) { S.dirty = false; updateChrome(); }
}
async function share(bytes, name) {
  const file = new File([bytes], name, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing failed.', true); } }
  else toast('Sharing files is not supported in this browser – use Download.', true);
}
export function parseRange(txt, n) {
  const out = [];
  for (const part of String(txt || '').replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1-').replace(/[–—]/g, '-').split(/[,;\s]+/).filter(Boolean)) { // (“2 - 4” is 2 to 4: taken apart at its spaces, the “-” by itself meant every page, 3.13.0)
    const m = part !== '-' && /^(\d+)?-(\d+)?$/.exec(part);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; if (a < 1 || b > n || a > b) return null; for (let i = a; i <= b; i++) out.push(i - 1); }
    else if (/^\d+$/.test(part)) { const v = +part; if (v < 1 || v > n) return null; out.push(v - 1); }
    else return null;
  }
  return out.length ? out : null;
}
// p3-5, p1,3 – the pages of a part, by their runs (3.13.0: “1,3” and “1-3” got one name, and one of the two was lost when the ZIP was opened)
const partNames = new Set();
function partName(idx, k) {
  if (!k) partNames.clear(); const runs = []; for (const i of idx) { const l = runs[runs.length - 1]; if (l && l[1] === i - 1) l[1] = i; else runs.push([i, i]); }
  let n = 'p' + runs.map(([a, z]) => a === z ? a + 1 : `${a + 1}-${z + 1}`).join(','); if (n.length > 40) n = n.slice(0, 40).replace(/,[^,]*$/, '') + '…'; const n0 = n; for (let q = 2; partNames.has(n); q++) n = `${n0} (${q})`; partNames.add(n); return n;
}
function openExport(focus = 'save') {
  const n = S.pages.length;
  const selIdx = () => S.pages.map((p, i) => orgSel.has(p.key) ? i : -1).filter(i => i >= 0);
  const defRange = () => { const s = selIdx(); return s.length ? s.map(i => i + 1).join(',') : `1-${n}`; };
  const one = { compress: 'Compress', images: 'Pages to images', extract: 'Extract pages', split: 'Split' }[focus]; // (one tool, one panel: each was a place in one long one, 3.14.0)
  openSheet(one || 'Save & export', (b) => {
    const name = el('input', { class: 'field', value: S.fileName || 'document.pdf', 'aria-label': 'File name' });
    name.onchange = () => { let v = name.value.trim() || 'document.pdf'; if (!/\.pdf$/i.test(v)) v += '.pdf'; S.fileName = v; name.value = v; updateChrome(); };
    b.append(el('div', { class: 'col' }, el('label', { text: 'File name' }), name));
    b.append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn primary', html: icon('save') + '<span>Save PDF…</span>', onclick: () => openSave() })));
    const cp = el('div', { class: 'section', id: 'sec-compress' }, el('h3', { text: 'Compress' }));
    let level = 'medium';
    cp.append(el('div', { class: 'row' }, seg(Object.entries(COMPRESS).map(([k, v]) => [k, v.label]), level, (v) => { level = v; })));
    cp.append(el('div', { class: 'note info', text: 'Balanced: large photos become a little smaller (at most 1800 px). Strong: smaller still (at most 1200 px), with some loss. Scans: for scanned pages of print, the smallest file with sharp letters. Text and drawings always stay sharp. A PDF that is already small may not shrink.' }));
    const cres = el('div', { class: 'result' });
    cp.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('compress') + '<span>Compress & download</span>', onclick: async () => {
        const before = await build({ ...saveOpts, compress: null, skipRedactConfirm: true }); if (!before) return;
        const r = await build({ ...saveOpts, compress: level, noScanOriginals: true, skipRedactConfirm: true }); if (!r) return; // (the scanned photos kept for Adjust scan were made smaller, could not be used any more, and took half of the file, 3.13.0)
        const smaller = r.bytes.length < before.bytes.length;
        const pct = Math.round((1 - r.bytes.length / before.bytes.length) * 100);
        cres.textContent = `${fmtBytes(before.bytes.length)} → ${fmtBytes(r.bytes.length)} (${smaller ? '−' + pct + '%' : 'no reduction'})`;
        await deliver(smaller ? r.bytes : before.bytes, outName(smaller ? '-compressed' : ''), false);
        reportWarnings(r.warnings);
      },
    })), cres);
    // one tap: under a size (2.45.0) – the lightest step that gets there is used, so the pictures lose no more than they must
    const fres = el('div', { class: 'result', 'data-fit': 'result' });
    const fit = async (mb) => {
      const lim = mb * 1024 * 1024; let best = null, used = null;
      const set = (t) => { fres.textContent = t; };
      set('Checking the size…');
      const first = await build({ ...saveOpts, compress: null, skipRedactConfirm: true }); if (!first) { set(''); return; }
      if (first.bytes.length <= lim) { set(`${fmtBytes(first.bytes.length)} – already under ${mb} MB, nothing to shrink.`); await deliver(first.bytes, outName(''), false); return; }
      best = first;
      for (const [i, st] of FIT_STEPS.entries()) {
        set(`${fmtBytes(first.bytes.length)} – making it smaller (step ${i + 1} of ${FIT_STEPS.length})…`);
        const r = await build({ ...saveOpts, compress: st.noOrig ? null : st, noScanOriginals: true, skipRedactConfirm: true, progress: () => { } }); if (!r) { set(''); return; }
        if (r.bytes.length < best.bytes.length) { best = r; used = i; }
        if (r.bytes.length <= lim) break;
      }
      const under = best.bytes.length <= lim;
      set(under ? `${fmtBytes(first.bytes.length)} → ${fmtBytes(best.bytes.length)} – under ${mb} MB${used === 0 ? ' (the scanned photos kept for re-adjusting left out; pictures untouched)' : ''}.` : `${fmtBytes(first.bytes.length)} → ${fmtBytes(best.bytes.length)}: as small as it goes without making the pages unreadable – still over ${mb} MB (its text and drawings cannot be shrunk). Split it with Pages → Organize, or send it as a link.`);
      fres.classList.toggle('warn', !under);
      await deliver(best.bytes, outName(best === first ? '' : '-email'), false);
    };
    cp.append(el('h3', { text: 'Fit for email' }), el('div', { class: 'row', 'data-fit': 'row' }, ...[5, 10, 20].map(mb => el('button', { type: 'button', class: 'btn', 'data-fit-mb': String(mb), text: `Under ${mb} MB`, onclick: () => fit(mb) }))), fres);
    b.append(cp);

    const im = el('div', { class: 'section', id: 'sec-images' }, el('h3', { text: 'Pages to images' }));
    let fmt = 'image/png', dpi = 150;
    const rng = el('input', { class: 'field', value: defRange(), 'aria-label': 'Pages to export' });
    im.append(el('div', { class: 'row' }, seg([['image/png', 'PNG'], ['image/jpeg', 'JPEG']], fmt, (v) => { fmt = v; }), seg([[72, '72 dpi'], [150, '150'], [300, '300']], dpi, (v) => { dpi = v; })));
    im.append(el('div', { class: 'col' }, el('label', { text: 'Pages (e.g. 1-3, 5)' }), rng));
    im.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('pngs') + '<span>Export images</span>', onclick: async () => {
        const idx = [...new Set(parseRange(rng.value, n) || [])]; if (!idx.length) { toast(`Enter pages between 1 and ${n}.`, true); return; }
        const r = await build({ ...saveOpts, compress: null }); if (!r) return;
        stoppable('Rendering…');
        try {
          const ext = fmt === 'image/png' ? 'png' : 'jpg';
          const imgs = await renderImages(r.bytes, idx, dpi, fmt, (i) => busy(`Rendering page ${i + 1}…`));
          const nm = (i) => `${baseName(S.fileName)}-p${String(i + 1).padStart(String(n).length, '0')}.${ext}`;
          busy(null);
const one = imgs.length === 1, parts = imgs.map((bytes, k) => ({ name: nm(idx[k]), bytes, mime: fmt })), file = one ? imgs[0] : makeZip(parts), size = fmtBytes(file.size ?? file.length); // (the size of what is saved, 1.7.0)
          const went = await deliverFile(file, one ? nm(idx[0]) : baseName(S.fileName) + '-images.zip', one ? fmt : 'application/zip', one ? '' : imgs.length + ' images', one ? {} : { files: parts, what: 'images' });
          if (went && went !== 'share') toast(one ? `1 image exported (${size}).` : `${imgs.length} images exported in one ZIP (${size}).`);
          if (imgs.less) toast(`${imgs.less.length > 1 ? 'Pages' : 'Page'} ${imgs.less.map(([p]) => p + 1).join(', ')}: too large for ${dpi} dpi here, made at ${imgs.less[0][1]} dpi.`, true);
        } catch (e) { if (!isStopped(e)) throw e; toast('Stopped.'); } finally { busy(null); }
      },
    })));
    b.append(im);

    const ex = el('div', { class: 'section', id: 'sec-extract' }, el('h3', { text: 'Extract pages' }));
    const er = el('input', { class: 'field', value: defRange(), 'aria-label': 'Pages to extract' });
    ex.append(el('div', { class: 'col' }, el('label', { text: 'Pages to extract into a new PDF (e.g. 2-4, 7)' }), er));
    ex.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('extract') + '<span>Extract</span>', onclick: async () => {
        const idx = parseRange(er.value, n); if (!idx) { toast(`Enter pages between 1 and ${n}.`, true); return; }
        const r = await build({ ...saveOpts, compress: null }); if (!r) return;
        busy('Extracting…');
        let out; try { out = await subsetPdf(r.bytes, [...new Set(idx)]); } finally { busy(null); }
        await deliverFile(out, outName('-extract'), 'application/pdf', `${new Set(idx).size} page${new Set(idx).size > 1 ? 's' : ''}`);
      },
    })));
    b.append(ex);

    const sp = el('div', { class: 'section', id: 'sec-split' }, el('h3', { text: 'Split' }));
    let how = 'every'; const every = el('input', { class: 'num', type: 'number', min: 1, max: n, value: 1, 'aria-label': 'Pages per file' });
    const ranges = el('input', { class: 'field', placeholder: 'e.g. 1-3; 4-6; 7-' + n, 'aria-label': 'Ranges' });
    sp.append(el('div', { class: 'row' }, seg([['every', 'By page count'], ['ranges', 'By ranges']], how, (v) => { how = v; tell(); })));
    const evRow = el('div', { class: 'row' }, el('span', { class: 'lbl2', text: 'Pages per file' }), every), raRow = el('div', { class: 'col' }, el('label', { text: 'Ranges (separate files with ;)' }), ranges); sp.append(evRow, raRow);
    const makes = el('p', { class: 'hint', 'data-split': 'makes', 'aria-live': 'polite' });
    const tell = () => {
      evRow.hidden = how !== 'every'; raRow.hidden = how === 'every';
      const k = Math.max(1, Math.min(n, parseInt(every.value, 10) || 1)), gs = ranges.value.split(';').map(x => x.trim()).filter(Boolean), c = how === 'every' ? Math.ceil(n / k) : gs.length;
      const wrong = how === 'ranges' && gs.find(g => !parseRange(g, n)); makes.classList.toggle('bad', !!wrong); if (wrong) { makes.textContent = `“${wrong}” is not a range of pages here (pages 1–${n}).`; return; }
      makes.textContent = !c ? '' : `Makes ${c} PDF${c > 1 ? 's' : ''}${how === 'every' ? (k === 1 ? `: one for each of the ${n} pages` : ` of up to ${k} pages each`) + '.' : '.'}`;
    };
    every.addEventListener('input', tell); ranges.addEventListener('input', tell); tell(); sp.append(makes);
    sp.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('split') + '<span>Split</span>', onclick: async () => {
        let groups = [];
        if (how === 'every') { const k = Math.max(1, Math.min(n, parseInt(every.value, 10) || 1)); for (let i = 0; i < n; i += k) groups.push([...Array(Math.min(k, n - i)).keys()].map(j => i + j)); }
        else { for (const g of ranges.value.split(';').map(s => s.trim()).filter(Boolean)) { const idx = parseRange(g, n); if (!idx) { toast(`Range “${g}” is not valid (pages 1–${n}).`, true); return; } groups.push(idx); } }
        if (!groups.length) { toast('Nothing to split.', true); return; }
        const r = await build({ ...saveOpts, compress: null }); if (!r) return;
        stoppable('Splitting…');
        try {
          const files = [];
          for (let g = 0; g < groups.length; g++) { busy(`Writing part ${g + 1} of ${groups.length}…`); const bytes = await subsetPdf(r.bytes, groups[g]); files.push({ name: `${baseName(S.fileName)}-${partName(groups[g], files.length)}.pdf`, bytes }); }
          busy(null);
          await deliverFile(makeZip(files), baseName(S.fileName) + '-split.zip', 'application/zip', files.length + ' PDFs', { files, what: 'PDFs' });
        } catch (e) { if (!isStopped(e)) throw e; toast('Stopped.'); } finally { busy(null); }
      },
    })));
    b.append(sp);
    if (one) { const s = b.querySelector('#sec-' + focus); s.firstChild.remove(); s.classList.add('only'); b.replaceChildren(s); }
  }, { kind: 'export' });
}
export { openExport, orgSel, readFile, normRect, frame, rerender, srcById, imagesAsPages, fileToAsset, promptText };

export { photosAdd, openPhotos } from './photos.js?v=3.13.1';
import { photosAdd, openPhotos } from './photos.js?v=3.13.1';

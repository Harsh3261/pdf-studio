// Unsaved work kept safe (2.43.10): while a document has changes not yet saved, a copy of the work – its files, photos
// and every edit – is kept on this device (never sent anywhere), a moment after each change. If the page is closed
// by the browser (an iPhone drops a tab in the background; a reload; an update), the start screen offers it back.
// The copy is deleted as soon as the document is saved, closed or discarded.
import { idbTx, idbReq, el } from './lib.js?v=3.2.0';
import { S, addSource, undoDepth } from './state.js?v=3.2.0';

const STORE = 'recover', LAST = 'pdfstudio.recoverLast'; // (LAST: the edits as the page closed – written at once)
let timer = 0, written = new Set(), docId = null, busyNow = false, again = false, baseEdits = 0;
// how much work the copy holds: undo steps, pages not from a file (scans, photos), things placed on pages, form entries
const work = () => baseEdits + undoDepth() + S.pages.reduce((n, e) => n + (e.objs?.length || 0) + (e.src ? 0 : 1) + (e.rot ? 1 : 0), 0) + Object.keys(S.formValues || {}).length;
const state = () => ({ pages: S.pages, formValues: S.formValues, delAnnots: S.delAnnots, marks: S.marks, bookmarks: S.bookmarks, bmEdited: S.bmEdited, docInfo: S.docInfo });
// a new document: its copy starts afresh
export function begin() { pagesKept = 0; docId = Math.random().toString(36).slice(2); written = new Set(); baseEdits = 0; clear(); }
// a change: kept a moment later (several changes in a row: once)
let first = 0;
let pagesKept = 0, soonAt = 0; // (a page just scanned or added is kept at once: it cannot be typed again)
export function changed(now_) { if (!S.pages.length || !S.dirty) return; const now = Date.now(), added = now_ === true || S.pages.length > pagesKept; pagesKept = S.pages.length; first ||= now; if (added && !soonAt) soonAt = now + 60; clearTimeout(timer); timer = setTimeout(() => { first = 0; soonAt = 0; keep(); }, soonAt ? Math.max(0, soonAt - now) : now - first > 10000 ? 0 : 1000); } // (typing on: kept at least every 10 s)
async function keep(filesOnly) {
  if (!S.pages.length || (!S.dirty && !filesOnly)) return;
  if (busyNow) { again = true; return; }
  busyNow = true;
  try {
    const used = new Set(S.pages.flatMap(e => (e.objs || []).flatMap(o => [o.asset, o.inkBase, o.block?.src && null].filter(Boolean)))); for (const e of S.pages) if (e.look?.src) used.add(e.look.src);
    const srcs = S.sources.filter(s => S.pages.some(e => e.src === s.id) || S.pages.some(e => e.objs?.some(o => o.block?.src === s.id)));
    await idbTx(STORE, 'readwrite', (st) => {
      for (const s of srcs) { const k = 'src:' + s.id; if (!written.has(k)) { st.put({ id: k, doc: docId, name: s.name, bytes: s.bytes, encrypted: s.encrypted === true }); written.add(k); } }
      for (const id of used) { const a = S.assets.get(id), k = 'asset:' + id; if (a?.bytes && !written.has(k)) { st.put({ id: k, doc: docId, bytes: a.bytes, mime: a.mime, w: a.w, h: a.h, bw: !!a.bw, source: !!a.source }); written.add(k); } }
      if (!filesOnly) st.put({ id: 'state', doc: docId, t: Date.now(), edits: work(), fileName: S.fileName, pages: S.pages.length, srcs: srcs.map(s => s.id), assets: [...used].filter(id => S.assets.get(id)?.bytes), state: structuredClone(state()) });
    });
  } catch (e) { console.warn('recovery copy not kept', e); }
  finally { busyNow = false; if (again) { again = false; keep(); } }
}
// saved, closed or discarded: the copy goes
// (what the copy holds is forgotten at once – a copy kept while this clearing ran once skipped the document's file as
//  'already there' and then could not be restored: 'a file of the document is missing', 2.45.3)
export async function clear() { clearTimeout(timer); written = new Set(); try { localStorage.removeItem(LAST); } catch { } try { await idbTx(STORE, 'readwrite', (st) => st.clear()); } catch { } written = new Set(); }
// on the start screen: a copy left by a page that was closed with work unsaved?
export async function pending() {
  let rec = null; try { rec = await idbTx(STORE, 'readonly', (st) => idbReq(st.get('state'))); } catch { }
  // the edits written as the page closed, if newer – usable when the document's files are in the copy
  let last = null; try { last = JSON.parse(localStorage.getItem(LAST) || 'null'); } catch { }
  if (last && (!rec || (last.doc === rec.doc && last.t > rec.t)) && last.files) {
    try { const have = new Set(await idbTx(STORE, 'readonly', (st) => idbReq(st.getAllKeys()))); if (last.srcs.every(id => have.has('src:' + id)) && last.assets.every(id => have.has('asset:' + id))) return last; } catch { }
  }
  return rec;
}
// where you were, kept for this tab only: a reload (a pull on the screen, the browser dropping the tab) finds its way back by itself
const HERE = 'pdfstudio.here', TRY = 'pdfstudio.trying';
export function noteHere(at) { try { if (S.pages.length && S.dirty) sessionStorage.setItem(HERE, JSON.stringify({ ...at, doc: docId, t: Date.now() })); else sessionStorage.removeItem(HERE); } catch { } }
export function wasHere(rec) { // the place, when the copy is this tab's own – once: a document that brings the page down again is offered instead
  try { const h = JSON.parse(sessionStorage.getItem(HERE) || 'null'), tried = sessionStorage.getItem(TRY); sessionStorage.removeItem(HERE); if (!h || h.doc !== rec.doc || tried || rec.edits === 0) { sessionStorage.removeItem(TRY); return null; } sessionStorage.setItem(TRY, '1'); return h; } catch { return null; }
}
export const backAgain = () => { try { sessionStorage.removeItem(TRY); } catch { } };
// starting to edit: the document's files go into the copy now, so the edits kept as the page closes can be used
export function prime() { if (S.pages.length) keep(true); }
// bring it back: its files, photos and edits, as they were
export async function restore(rec, { startDoc, askPassword }) {
  const all = await idbTx(STORE, 'readonly', (st) => idbReq(st.getAll()));
  const by = new Map(all.map(r => [r.id, r]));
  startDoc(rec.fileName || 'Recovered.pdf');
  for (const id of rec.srcs) {
    const r = by.get('src:' + id); if (!r) throw new Error('a file of the document is missing from the copy');
    const src = await addSource(new Uint8Array(r.bytes), r.name, askPassword); src.id = id; // (same id: its pages and edits stay attached)
  }
  for (const id of rec.assets) { const r = by.get('asset:' + id); if (!r) continue; const bytes = new Uint8Array(r.bytes); S.assets.set(id, { id, bytes, mime: r.mime, w: r.w, h: r.h, url: URL.createObjectURL(new Blob([bytes], { type: r.mime })), ...(r.bw ? { bw: true } : {}), ...(r.source ? { source: true } : {}) }); }
  const s = rec.state; S.pages = s.pages; S.formValues = s.formValues || {}; S.delAnnots = s.delAnnots || {}; S.marks = s.marks || {}; S.bookmarks = s.bookmarks; S.bmEdited = !!s.bmEdited; S.docInfo = s.docInfo || null;
  // (the copy was cleared as the document started again: its files are written to it afresh – taking them as still
  //  there left a copy with edits and no document: 'a file of the document is missing', 2.45.3)
  docId = rec.doc; written = new Set(); baseEdits = rec.edits || 0; keep(true);
}
// the start screen's offer
export function offerBox(rec, onRestore, onDiscard) {
  const when = new Date(rec.t), today = new Date().toDateString() === when.toDateString();
  const t = today ? when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : when.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return el('div', { class: 'recover-box', role: 'alert', 'data-recover': '' },
    el('div', { class: 'recover-text' }, el('strong', { text: 'Unsaved work found' }), el('span', { text: `“${rec.fileName || 'Document'}” – ${rec.pages} page${rec.pages === 1 ? '' : 's'}, changed ${t}. The page was closed before it was saved; a copy was kept on this device.` })),
    el('div', { class: 'recover-acts' }, el('button', { type: 'button', class: 'btn primary', 'data-act': 'recover-restore', text: 'Restore', onclick: onRestore }), el('button', { type: 'button', class: 'btn', 'data-act': 'recover-discard', text: 'Discard', onclick: onDiscard })));
}

// the page is going away (app switched, tab closed, reload): what is being typed is taken in and the copy kept now,
// not a moment later (the last change was lost when the page closed within that moment, 2.45.3)
export function flushNow(commitTyping) {
  if (!S.pages.length) return;
  try { commitTyping?.(); } catch { }
  if (!S.dirty) return;
  clearTimeout(timer); first = 0;
  try {
    const used = [...new Set(S.pages.flatMap(e => (e.objs || []).flatMap(o => [o.asset, o.inkBase]).filter(Boolean)).concat(S.pages.map(e => e.look?.src).filter(Boolean)))].filter(id => S.assets.get(id)?.bytes);
    const srcs = S.sources.filter(s => S.pages.some(e => e.src === s.id) || S.pages.some(e => e.objs?.some(o => o.block?.src === s.id))).map(s => s.id);
    const files = srcs.every(id => written.has('src:' + id)) && used.every(id => written.has('asset:' + id));
    localStorage.setItem(LAST, JSON.stringify({ id: 'state', doc: docId, t: Date.now(), edits: work(), fileName: S.fileName, pages: S.pages.length, srcs, assets: used, files, state: state() }));
  } catch { } // (too large for this quick store: the copy below still goes)
  keep();
}

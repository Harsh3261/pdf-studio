// Unsaved work kept safe (2.43.10): while a document has changes not yet saved, a copy of the work – its files, photos
// and every edit – is kept on this device (never sent anywhere), a moment after each change. If the page is closed
// by the browser (an iPhone drops a tab in the background; a reload; an update), the start screen offers it back.
// The copy is deleted as soon as the document is saved, closed or discarded.
import { idbTx, idbReq, el } from './lib.js?v=2.45.1';
import { S, addSource } from './state.js?v=2.45.1';

const STORE = 'recover';
let timer = 0, written = new Set(), docId = null, busyNow = false, again = false;
const state = () => ({ pages: S.pages, formValues: S.formValues, delAnnots: S.delAnnots, marks: S.marks, bookmarks: S.bookmarks, bmEdited: S.bmEdited, docInfo: S.docInfo, isir: S.isir });
// a new document: its copy starts afresh
export function begin() { docId = Math.random().toString(36).slice(2); written = new Set(); clear(); }
// a change: kept a moment later (several changes in a row: once)
let first = 0;
export function changed() { if (!S.pages.length || !S.dirty) return; clearTimeout(timer); const now = Date.now(); first ||= now; timer = setTimeout(() => { first = 0; keep(); }, now - first > 10000 ? 0 : 2500); } // (typing on: kept at least every 10 s)
async function keep() {
  if (!S.pages.length || !S.dirty) return;
  if (busyNow) { again = true; return; }
  busyNow = true;
  try {
    const used = new Set(S.pages.flatMap(e => (e.objs || []).flatMap(o => [o.asset, o.block?.src && null].filter(Boolean)))); for (const e of S.pages) if (e.look?.src) used.add(e.look.src);
    const srcs = S.sources.filter(s => S.pages.some(e => e.src === s.id) || S.pages.some(e => e.objs?.some(o => o.block?.src === s.id)));
    await idbTx(STORE, 'readwrite', (st) => {
      for (const s of srcs) { const k = 'src:' + s.id; if (!written.has(k)) { st.put({ id: k, doc: docId, name: s.name, bytes: s.bytes, encrypted: s.encrypted === true }); written.add(k); } }
      for (const id of used) { const a = S.assets.get(id), k = 'asset:' + id; if (a?.bytes && !written.has(k)) { st.put({ id: k, doc: docId, bytes: a.bytes, mime: a.mime, w: a.w, h: a.h, bw: !!a.bw, source: !!a.source }); written.add(k); } }
      st.put({ id: 'state', doc: docId, t: Date.now(), fileName: S.fileName, pages: S.pages.length, srcs: srcs.map(s => s.id), assets: [...used].filter(id => S.assets.get(id)?.bytes), state: structuredClone(state()) });
    });
  } catch (e) { console.warn('recovery copy not kept', e); }
  finally { busyNow = false; if (again) { again = false; changed(); } }
}
// saved, closed or discarded: the copy goes
export async function clear() { clearTimeout(timer); try { await idbTx(STORE, 'readwrite', (st) => st.clear()); } catch { } written = new Set(); }
// on the start screen: a copy left by a page that was closed with work unsaved?
export async function pending() { try { return await idbTx(STORE, 'readonly', (st) => idbReq(st.get('state'))); } catch { return null; } }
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
  const s = rec.state; S.pages = s.pages; S.formValues = s.formValues || {}; S.delAnnots = s.delAnnots || {}; S.marks = s.marks || {}; S.bookmarks = s.bookmarks; S.bmEdited = !!s.bmEdited; S.docInfo = s.docInfo || null; S.isir = s.isir || null;
  docId = rec.doc; written = new Set(all.map(r => r.id).filter(k => k !== 'state'));
}
// the start screen's offer
export function offerBox(rec, onRestore, onDiscard) {
  const when = new Date(rec.t), today = new Date().toDateString() === when.toDateString();
  const t = today ? when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : when.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return el('div', { class: 'recover-box', role: 'alert', 'data-recover': '' },
    el('div', { class: 'recover-text' }, el('strong', { text: 'Unsaved work found' }), el('span', { text: `“${rec.fileName || 'Document'}” – ${rec.pages} page${rec.pages === 1 ? '' : 's'}, changed ${t}. The page was closed before it was saved; a copy was kept on this device.` })),
    el('div', { class: 'recover-acts' }, el('button', { type: 'button', class: 'btn primary', 'data-act': 'recover-restore', text: 'Restore', onclick: onRestore }), el('button', { type: 'button', class: 'btn', 'data-act': 'recover-discard', text: 'Discard', onclick: onDiscard })));
}

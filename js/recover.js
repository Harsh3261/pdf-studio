// Unsaved work kept safe (2.43.10): while a document has changes not yet saved, a copy of the work – its files, photos
// and every edit – is kept on this device (never sent anywhere), a moment after each change. If the page is closed
// by the browser (an iPhone drops a tab in the background; a reload; an update), the start screen offers it back.
// The copy is deleted as soon as the document is saved, closed or discarded.
// (3.3.1) Each document has its own copy. There was one for the whole app: a file opened in a second tab wiped the copy of the work in the
// first, which then could not come back (“a file of the document is missing from the copy”). A document open in another tab is not offered.
import { idbTx, idbReq, el, assetBytes, hasPicture } from './lib.js?v=3.14.0';
import { S, addSource, undoDepth } from './state.js?v=3.14.0';

const STORE = 'recover', LAST = 'pdfstudio.recoverLast', OPEN = 'pdfstudio.open.', KEEP_DAYS = 21, KEEP_MAX = 4;
const lastKey = (doc) => LAST + '.' + doc, pre = (rec) => (rec.old ? '' : rec.doc + '|'); // (old: a copy from a version before this one)
let oldCopy = false, letGo = null;
// this document is open here: known to the other tabs as long as this page lives
function hold(doc) { letGo?.(); letGo = null; try { navigator.locks?.request(OPEN + doc, () => new Promise(r => { letGo = r; if (docId !== doc) r(); })); } catch { } }
async function openElsewhere() { try { return new Set((await navigator.locks.query()).held.map(l => l.name).filter(n => n.startsWith(OPEN)).map(n => n.slice(OPEN.length))); } catch { return new Set(); } }
const wipe = (st, doc) => st.delete(IDBKeyRange.bound(doc + '|', doc + '|\uffff'));
// // (LAST: the edits as the page closed – written at once)
let timer = 0, written = new Set(), docId = null, busyNow = false, again = false, baseEdits = 0;
// how much work the copy holds: undo steps, pages not from a file (scans, photos), things placed on pages, form entries
const work = () => baseEdits + undoDepth() + S.pages.reduce((n, e) => n + (e.objs?.length || 0) + (e.src ? 0 : 1) + (e.rot ? 1 : 0), 0) + Object.keys(S.formValues || {}).length;
const state = () => ({ pages: S.pages, formValues: S.formValues, delAnnots: S.delAnnots, marks: S.marks, bookmarks: S.bookmarks, bmEdited: S.bmEdited, docInfo: S.docInfo });
export const docKey = () => docId; // (tells one document from the next: recent.js)
// a new document: its copy starts afresh
export function begin() { clear(); pagesKept = 0; oldCopy = false; docId = Math.random().toString(36).slice(2); written = new Set(); baseEdits = 0; hold(docId); }
// a change: kept a moment later (several changes in a row: once)
let first = 0;
let pagesKept = 0, soonAt = 0; // (a page just scanned or added is kept at once: it cannot be typed again)
export function changed(now_) { if (!S.pages.length || !S.dirty) return; const now = Date.now(), added = now_ === true || S.pages.length > pagesKept; pagesKept = S.pages.length; first ||= now; if (added && !soonAt) soonAt = now + 60; clearTimeout(timer); timer = setTimeout(() => { first = 0; soonAt = 0; keep(); }, soonAt ? Math.max(0, soonAt - now) : now - first > 10000 ? 0 : 1000); } // (typing on: kept at least every 10 s)
let tight = false;
async function keep(filesOnly) {
  if (!S.pages.length || (!S.dirty && !filesOnly)) return;
  if (busyNow) { again = true; return; }
  busyNow = true; const doc = docId, P = doc + '|';
  try {
    const used = new Set(S.pages.flatMap(e => (e.objs || []).flatMap(o => [o.asset, o.inkBase, o.block?.src && null].filter(Boolean)))); for (const e of S.pages) if (e.look?.src) used.add(e.look.src);
    const srcs = S.sources.filter(s => S.pages.some(e => e.src === s.id) || S.pages.some(e => e.objs?.some(o => o.block?.src === s.id)));
    for (const id of used) { const a = S.assets.get(id), k = 'asset:' + id; if (!hasPicture(a) || written.has(k)) continue; const bytes = await assetBytes(a); if (doc !== docId) return; await idbTx(STORE, 'readwrite', (st) => { st.put({ id: P + k, doc, bytes, mime: a.mime, w: a.w, h: a.h, bw: !!a.bw, source: !!a.source }); }); written.add(k); }
    await idbTx(STORE, 'readwrite', (st) => {
      for (const s of srcs) { const k = 'src:' + s.id; if (!written.has(k)) { st.put({ id: P + k, doc, name: s.name, bytes: s.bytes, encrypted: s.encrypted === true }); written.add(k); } }
      if (!filesOnly) st.put({ id: P + 'state', doc, t: Date.now(), edits: work(), fileName: S.fileName, pages: S.pages.length, srcs: srcs.map(s => s.id), assets: [...used].filter(id => written.has('asset:' + id)), state: structuredClone(state()) });
      if (!filesOnly && oldCopy) { for (const k of ['state', ...srcs.map(s => 'src:' + s.id), ...[...used].map(id => 'asset:' + id)]) st.delete(k); oldCopy = false; try { localStorage.removeItem(LAST); } catch { } }
    });
  } catch (e) {
    if (doc === docId) written = new Set(); // (not certain what went in: written afresh next time)
    if (e?.name === 'QuotaExceededError' && !tight) { tight = true; await tidy(0); again = true; } else console.warn('recovery copy not kept', e); // (no room: older copies make way)
  }
  finally { busyNow = false; if (again) { again = false; keep(); } }
}
// saved, closed or discarded: the copy goes
// (what the copy holds is forgotten at once – a copy kept while this clearing ran once skipped the document's file as
//  'already there' and then could not be restored: 'a file of the document is missing', 2.45.3)
export async function clear(rec) {
  if (rec) { try { localStorage.removeItem(rec.old ? LAST : lastKey(rec.doc)); await idbTx(STORE, 'readwrite', (st) => { if (!rec.old) { wipe(st, rec.doc); return; } for (const k of ['state', ...rec.srcs.map(id => 'src:' + id), ...rec.assets.map(id => 'asset:' + id)]) st.delete(k); }); } catch { } return; }
  clearTimeout(timer); written = new Set(); const doc = docId; if (!doc) return;
  try { localStorage.removeItem(lastKey(doc)); } catch { } try { await idbTx(STORE, 'readwrite', (st) => { wipe(st, doc); }); } catch { } if (doc === docId) written = new Set();
}
// every copy there is, newest first: each with the edits written as its page closed, when those are newer and its files are there
async function copies() {
  let keys = [], recs = []; try { [keys, recs] = await idbTx(STORE, 'readonly', async (st) => { const ks = idbReq(st.getAllKeys()), list = await ks; return [list, await Promise.all(list.filter(k => k === 'state' || k.endsWith('|state')).map(k => idbReq(st.get(k))))]; }); } catch { }
  const have = new Set(keys), out = new Map(); for (const r of recs) if (r) out.set(r.doc, { ...r, old: r.id === 'state' });
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i); if (k !== LAST && !k.startsWith(LAST + '.')) continue; let l = null; try { l = JSON.parse(localStorage.getItem(k)); } catch { } if (!l?.doc) continue; l.old = k === LAST;
      const r = out.get(l.doc), P = pre(l); if ((!r || l.t > r.t) && l.files && l.srcs.every(id => have.has(P + 'src:' + id)) && l.assets.every(id => have.has(P + 'asset:' + id))) out.set(l.doc, l);
    }
  } catch { }
  return { list: [...out.values()].sort((a, b) => b.t - a.t), keys };
}
// copies nobody came back for: the last few are kept, for a while
async function tidy(most = KEEP_MAX) {
  const { list, keys } = await copies(), open = await openElsewhere(); if (docId) open.add(docId);
  const left = list.filter(r => !open.has(r.doc)), gone = left.filter((r, i) => i >= most || Date.now() - r.t > KEEP_DAYS * 864e5); for (const r of gone) await clear(r);
  const known = new Set(list.map(r => r.doc)), stray = new Set(keys.filter(k => k.includes('|')).map(k => k.split('|')[0]).filter(d => !known.has(d) && !open.has(d))); // (files without their edits)
  if (stray.size && navigator.locks) try { await idbTx(STORE, 'readwrite', (st) => { for (const d of stray) wipe(st, d); }); } catch { }
}
// on the start screen: a copy left by a page that was closed with work unsaved?
export async function pending() {
  let mine = null; try { mine = JSON.parse(sessionStorage.getItem(HERE) || 'null')?.doc; } catch { }
  const { list } = await copies(); if (!list.length) return null;
  let open = await openElsewhere(); for (let n = 0; n < 6 && mine && open.has(mine); n++) { await new Promise(r => setTimeout(r, 80)); open = await openElsewhere(); } // (this tab's own page before the reload is just leaving)
  if (docId && S.pages.length) open.add(docId); tidy().catch(() => { });
  const free = list.filter(r => !open.has(r.doc)); return free.find(r => r.doc === mine) || free[0] || null;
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
  // taken for this tab before anything is read (3.14.0: restored in two tabs, both wrote into one copy, and closing one deleted the work of the other)
  let free = null; const mine = !navigator.locks || await new Promise((ok) => navigator.locks.request(OPEN + rec.doc, { ifAvailable: true }, (l) => { ok(!!l); return l && new Promise(r => { free = r; }); }).catch(() => ok(true)));
  if (!mine) throw new Error('it is open in another tab');
  try { await bringBack(rec, startDoc, askPassword); } finally { free?.(); } // (by then hold() waits for it)
}
async function bringBack(rec, startDoc, askPassword) {
  if (!Array.isArray(rec.srcs) || !Array.isArray(rec.assets) || !Array.isArray(rec.state?.pages) || !rec.state.pages.every(e => e?.key && Array.isArray(e.objs) && e.objs.every(Boolean) && (e.src ? rec.srcs.includes(e.src) : e.blank))) throw new Error('the copy is damaged'); // (before anything is opened)
  const all = await idbTx(STORE, 'readonly', (st) => idbReq(st.getAll()));
  const P = pre(rec), by = new Map(all.filter(r => r.id.startsWith(P)).map(r => [r.id.slice(P.length), r]));
  for (const id of rec.srcs) if (!by.get('src:' + id)) throw new Error('a file of the document is missing from the copy'); // (before anything is opened)
  startDoc(rec.fileName || 'Recovered.pdf');
  for (const id of rec.srcs) {
    const r = by.get('src:' + id); if (!r) throw new Error('a file of the document is missing from the copy');
    const src = await addSource(new Uint8Array(r.bytes), r.name, askPassword); src.id = id; // (same id: its pages and edits stay attached)
  }
  for (const id of rec.assets) { const r = by.get('asset:' + id); if (!r) continue; const blob = new Blob([r.bytes], { type: r.mime }); S.assets.set(id, { id, blob, mime: r.mime, w: r.w, h: r.h, url: URL.createObjectURL(blob), ...(r.bw ? { bw: true } : {}), ...(r.source ? { source: true } : {}) }); }
  const s = rec.state; S.pages = s.pages; S.formValues = s.formValues || {}; S.delAnnots = s.delAnnots || {}; S.marks = s.marks || {}; S.bookmarks = s.bookmarks; S.bmEdited = !!s.bmEdited; S.docInfo = s.docInfo || null;
  docId = rec.doc; hold(docId); written = new Set(); oldCopy = !!rec.old; baseEdits = rec.edits || 0; keep(true); // (its files are written to the copy afresh)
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
    const used = [...new Set(S.pages.flatMap(e => (e.objs || []).flatMap(o => [o.asset, o.inkBase]).filter(Boolean)).concat(S.pages.map(e => e.look?.src).filter(Boolean)))].filter(id => hasPicture(S.assets.get(id)));
    const srcs = S.sources.filter(s => S.pages.some(e => e.src === s.id) || S.pages.some(e => e.objs?.some(o => o.block?.src === s.id))).map(s => s.id);
    const files = srcs.every(id => written.has('src:' + id)) && used.every(id => written.has('asset:' + id));
    localStorage.setItem(lastKey(docId), JSON.stringify({ id: 'state', doc: docId, t: Date.now(), edits: work(), fileName: S.fileName, pages: S.pages.length, srcs, assets: used, files, state: state() }));
  } catch { } // (too large for this quick store: the copy below still goes)
  keep();
}

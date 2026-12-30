// Page size (A4 ↔ Letter and other sizes) and Copy text / Save as .txt.
import { PL, pdfjsLib, PDFJS_OPTS, el, baseName, isIOS, isTouch, canShareFiles, shareFile } from './lib.js?v=3.13.1';
import { S, emit, checkpoint, addSource, srcById, sourcesChecked, pageMeta, pageAnnots, readOrder, isRTL } from './state.js?v=3.13.1';
import { openSheet, closeSheet, toast, busy, modal, deliverFile } from './ui.js?v=3.13.1';
import { icon } from './icons.js?v=3.13.1';
import { V } from './viewer.js?v=3.13.1';
import { transformObj, transformWords } from './objects.js?v=3.13.1';
import { updateChrome } from './app.js?v=3.13.1';

// ---------------- page size ----------------
export const SIZES = [['letter', 'Letter', 612, 792], ['a4', 'A4', 595.28, 841.89], ['legal', 'Legal', 612, 1008], ['a3', 'A3', 841.89, 1190.55], ['a5', 'A5', 419.53, 595.28], ['tabloid', 'Tabloid', 792, 1224]];
export function sizeName(w, h) {
  const a = Math.min(w, h), b = Math.max(w, h), m = SIZES.find(([, , W, H]) => Math.abs(W - a) < 2 && Math.abs(H - b) < 2);
  return m ? m[1] : `${(a / 72).toFixed(2)} × ${(b / 72).toFixed(2)} in`;
}
// visible size of a page (crop and rotation applied)
async function visibleSize(e) {
  const m = await pageMeta(e), v = e.crop || m.view, w = (v[2] - v[0]) * (m.unit || 1), h = (v[3] - v[1]) * (m.unit || 1);
  return ((m.rotate + (e.rot || 0)) % 180) ? [h, w] : [w, h];
}
// scale + translate every point-pair array of the page's own annotations (form fields included) like its content
function moveAnnots(page, s, tx, ty) {
  const annots = page.node.Annots(); if (!annots) return;
  const ctx = page.doc.context, num = (v) => (v instanceof PL.PDFNumber ? v.asNumber() : null);
  const map = (arr) => { const n = arr.asArray().map(num); return n.some(v => v === null) ? null : ctx.obj(n.map((v, k) => v * s + (k % 2 ? ty : tx))); };
  for (let i = 0; i < annots.size(); i++) {
    const a = annots.lookupMaybe(i, PL.PDFDict); if (!a) continue;
    for (const key of ['Rect', 'QuadPoints', 'L', 'Vertices', 'CL']) { const arr = a.lookupMaybe(PL.PDFName.of(key), PL.PDFArray); const m = arr && map(arr); if (m) a.set(PL.PDFName.of(key), m); }
    const ink = a.lookupMaybe(PL.PDFName.of('InkList'), PL.PDFArray);
    if (ink) a.set(PL.PDFName.of('InkList'), ctx.obj(ink.asArray().map(x => { const arr = x instanceof PL.PDFArray ? x : ctx.lookup(x); return map(arr) || arr; })));
  }
}
// the transform that puts box [x, y, w, h] onto a W × H page: scaled to fit (or kept) and centred
const fitBox = (box, W, H, mode, unit = 1) => { const s = mode === 'fit' ? Math.min(W / box.w, H / box.h) : unit; return { s, tx: (W - box.w * s) / 2 - box.x * s, ty: (H - box.h * s) / 2 - box.y * s }; };
// target size in the page's own (unrotated) units, keeping the page's visible orientation
function target(box, rot, W0, H0) {
  const visLand = rot % 180 ? box.h > box.w : box.w > box.h;
  let [W, H] = visLand ? [Math.max(W0, H0), Math.min(W0, H0)] : [Math.min(W0, H0), Math.max(W0, H0)];
  if (rot % 180) [W, H] = [H, W];
  return [W, H];
}
export async function applyPageSize(entries, W0, H0, mode) {
  const bySrc = new Map(), blanks = [];
  for (const e of entries) if (e.src) { if (!bySrc.has(e.src)) bySrc.set(e.src, []); bySrc.get(e.src).push(e); } else blanks.push(e);
  await sourcesChecked();
  for (const sid of bySrc.keys()) { const src = srcById(sid); if (src.encrypted === true) throw new Error(`“${src.name}” is protected – unlock it first (Export → Unlock), then change the page size.`); if (src.encrypted === 'unparsable') throw new Error(`“${src.name}” cannot be rewritten, so its page size cannot be changed.`); }
  checkpoint();
  for (const [sid, list] of bySrc) {
    const src = srcById(sid), doc = await PL.PDFDocument.load(src.bytes, { updateMetadata: false }), xf = new Map(), N = (s) => PL.PDFName.of(s), vals = [], dels = [];
    for (const e of list) {
      let page = doc.getPage(e.idx), idx = e.idx;
      if (S.pages.some(q => q !== e && q.src === sid && q.idx === e.idx && !xf.has(q))) { // a page used twice: this one gets a page of its own (3.13.0: its copy was changed with it, and cut to its crop)
        const A = (p) => (p.node.Annots()?.asArray() || []).map(r => r instanceof PL.PDFRef ? `${r.objectNumber}R${r.generationNumber || ''}` : null), was = A(page), names = new Map();
        [page] = await doc.copyPages(doc, [e.idx]); doc.addPage(page); idx = doc.getPageCount() - 1; const now = A(page), sf = e.copy ? '~' + e.copy : ''; was.forEach((id, i) => { if (id && S.delAnnots[sid + '|' + id + sf]) dels.push(now[i] + sf); });
        if (now.length) { (await import('./save.js?v=3.13.1')).registerCopiedFields(doc, page, sid, null, names); for (const [a, b] of names) for (const [k, v] of Object.entries(S.formValues)) { const n = k.slice(sid.length + 1); if (k.startsWith(sid + '|') && (n === a || n.startsWith(a + '.'))) vals.push([b + n.slice(a.length), v]); } }
      }
      const cb = page.getCropBox(), unit = page.node.lookup(N('UserUnit'))?.asNumber?.() || 1;
      const box = e.crop ? { x: e.crop[0], y: e.crop[1], w: e.crop[2] - e.crop[0], h: e.crop[3] - e.crop[1] } : { x: cb.x, y: cb.y, w: cb.width, h: cb.height };
      const rot = ((page.getRotation().angle + (e.rot || 0)) % 360 + 360) % 360, [W, H] = target(box, rot, W0, H0), t = fitBox(box, W, H, mode, unit);
      page.scaleContent(t.s, t.s); page.translateContent(t.tx, t.ty); moveAnnots(page, t.s, t.tx, t.ty);
      page.setMediaBox(0, 0, W, H); page.setCropBox(0, 0, W, H); page.setTrimBox(0, 0, W, H); page.setBleedBox(0, 0, W, H); page.setArtBox(0, 0, W, H); page.node.delete(N('UserUnit'));
      xf.set(e, { ...t, idx });
    }
    // a new copy of the source (the old one stays for Undo); every page of it moves over, form values and deletions too
    const nsrc = await addSource(await doc.save(), src.name);
    for (const e of S.pages.filter(p => p.src === sid)) { const t = xf.get(e); if (t) { for (const o of e.objs) transformObj(o, t.s, t.tx, t.ty); transformWords(e, t.s, t.tx, t.ty); e.crop = null; e.idx = t.idx; } e.src = nsrc.id; }
    for (const bag of [S.formValues, S.delAnnots]) for (const k of Object.keys(bag)) if (k.startsWith(sid + '|')) bag[nsrc.id + k.slice(sid.length)] = bag[k];
    for (const [n, v] of vals) S.formValues[nsrc.id + '|' + n] = v; for (const id of dels) S.delAnnots[nsrc.id + '|' + id] = true;
  }
  for (const e of blanks) {
    const v = e.crop || [0, 0, e.blank.w, e.blank.h], box = { x: v[0], y: v[1], w: v[2] - v[0], h: v[3] - v[1] };
    const [W, H] = target(box, ((e.rot || 0) % 360 + 360) % 360, W0, H0), t = fitBox(box, W, H, mode);
    for (const o of e.objs) transformObj(o, t.s, t.tx, t.ty); transformWords(e, t.s, t.tx, t.ty);
    e.blank = { w: W, h: H }; e.crop = null;
  }
  S.dirty = true; emit('all'); updateChrome();
}
export async function openPageSize() {
  if (!S.pages.length) return;
  const cur = S.pages[V.current] || S.pages[0];
  const sizes = await Promise.all(S.pages.map(visibleSize)), names = sizes.map(([w, h]) => sizeName(w, h));
  const curName = names[S.pages.indexOf(cur)], count = {}; for (const n of names) count[n] = (count[n] || 0) + 1;
  const st = { size: curName === 'Letter' ? 'a4' : 'letter', scope: S.pages.length > 1 ? 'all' : 'this', mode: 'fit' };
  openSheet('Page size', (b) => {
    const chips = (k, opts) => { const g = el('div', { class: 'seg wrap', role: 'group' }); for (const [v, l] of opts) g.append(el('button', { type: 'button', 'data-v': v, 'aria-pressed': String(st[k] === v), text: l, onclick: () => { st[k] = v; for (const x of g.children) x.setAttribute('aria-pressed', String(x.dataset.v === v)); } })); return g; };
    b.append(
      el('p', { class: 'hint', text: S.pages.length > 1 ? `Now: ${Object.entries(count).map(([n, c]) => `${c} × ${n}`).join(', ')}. This page: ${curName}.` : `This page is ${curName}.` }),
      el('label', { class: 'lbl', text: 'New size' }), chips('size', SIZES.map(([k, l]) => [k, l])),
      ...(S.pages.length > 1 ? [el('label', { class: 'lbl', text: 'Pages' }), chips('scope', [['this', `This page (${S.pages.indexOf(cur) + 1})`], ['all', `All ${S.pages.length} pages`]])] : []),
      el('label', { class: 'lbl', text: 'Content' }), chips('mode', [['fit', 'Scale to fit'], ['keep', 'Keep its size']]),
      el('p', { class: 'hint', text: 'Content is centered and keeps its proportions; landscape pages stay landscape. Your own marks move and scale with it. Undo puts it back.' }),
      el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'pagesize-apply', html: icon('check') + '<span>Apply</span>', onclick: async () => {
        const [, label, W, H] = SIZES.find(s => s[0] === st.size), list = st.scope === 'all' ? S.pages.slice() : [cur];
        if (st.mode === 'keep') { const cut = (await Promise.all(list.map(visibleSize))).some(([w, h]) => Math.min(w, h) > Math.min(W, H) + 1 || Math.max(w, h) > Math.max(W, H) + 1); if (cut && !(await modal('Content may be cut', `${label} is smaller than ${list.length > 1 ? 'some of these pages' : 'this page'} in at least one direction. With “Keep its size” the edges outside ${label} will be cut off.`, [{ label: 'Cancel', value: false }, { label: 'Cut edges', value: true, danger: true }]))) return; }
        busy('Changing page size…');
        try { await applyPageSize(list, W, H, st.mode); closeSheet(); toast(`${list.length > 1 ? list.length + ' pages are' : 'The page is'} now ${label}.`); }
        catch (e) { console.warn(e); toast(e.message || 'The page size could not be changed.', true); }
        finally { busy(null); }
      } })));
  }, { kind: 'pagesize' });
}

// ---------------- copy text / save as .txt ----------------
// Text of the document as it will be saved (your added text, edits and filled forms included), read back by pdf.js.
// a line changed in the editor is written at the end of its page: read back, it goes where it stands – into its row, or under the line above it (3.13.0)
function putBack(rows, mine) {
  // (written straight after the last line, without a line end between: cut off from it first)
  const inn = (i) => i.str.trim() && mine.some(o => i.y > o.rect[1] - 1 && i.y < o.rect[3] + 1 && i.x > o.rect[0] - 3 && i.x < o.rect[2] + 3); rows = rows.flatMap(r => { const out = [[]]; for (const i of r) { const b = out.at(-1).find(q => q.str.trim()); if (b && i.str.trim() && Math.abs(i.y - b.y) > b.s * 0.3 && (inn(i) || inn(b))) out.push([]); const c = out.at(-1).at(-1); if (c && inn(c) !== inn(i) && c.str.trim() && !/\s$/.test(c.str) && i.str.trim() && !/^\s/.test(i.str)) out.at(-1).push({ ...i, str: ' ', w: 0 }); out.at(-1).push(i); } return out; });
  rows = rows.filter(r => r.some(i => i.str.trim())); const base = (r) => r.find(i => i.str.trim()), from = (r) => Math.min(...r.map(i => i.x)), to = (r) => Math.max(...r.map(i => i.x + i.w));
  const own = rows.filter((r, k) => { const b = base(r); return k && mine.some(o => b.y > o.rect[1] - 1 && b.y < o.rect[3] + 1 && b.x > o.rect[0] - 3 && b.x < o.rect[2] + 3); }), rest = rows.filter(r => !own.includes(r)); if (!rest.length) return rows;
  for (const r of own) {
    const b = base(r), same = rest.find(q => Math.abs(base(q).y - b.y) < b.s * 0.3 && (from(q) > to(r) - 1 || to(q) < from(r) + 1 || q.length > 2));
    if (same) { let k = same.findIndex(i => i.x > b.x); if (k < 0) k = same.length; const gap = (i) => i && !/^\s*$/.test(i.str) ? [{ ...b, str: ' ', w: 0 }] : []; same.splice(k, 0, ...gap(same[k - 1]), ...r, ...gap(same[k])); continue; }
    let at = -1, best = Infinity; rest.forEach((q, k) => { const c = base(q), d = c.y - b.y; if (d > 0 && d <= best && from(q) < to(r) && to(q) > from(r)) { best = d; at = k; } }); rest.splice(at + 1, 0, r);
  }
  return rest;
}
export async function documentText(bytes, pages) {
  const { withComments } = await import('./word.js?v=3.13.1');
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes }).promise, out = [];
  try {
    for (const i of pages) {
      const pg = await pdf.getPage(i + 1), tc = await withComments(await pg.getTextContent(), pg);
      let rows = [[]]; for (const it of tc.items) { if (it.str) rows.at(-1).push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, s: Math.hypot(it.transform[2], it.transform[3]) || 10 }); if (it.hasEOL) rows.push([]); }
      const mine = [...(S.pages[i]?.objs || []).filter(o => o.type === 'textedit' && o.rect), ...(S.pages[i]?.src ? await pageAnnots(S.pages[i]).catch(() => []) : []).filter(a => a.subtype === 'Widget' && a.rect)]; if (mine.length) rows = putBack(rows, mine); // (what is filled in, too)
      out.push(rows.map(r => (isRTL(r.map(i => i.str).join('')) ? readOrder(r) : r).map(i => i.str).join('')).join('\n').replace(/[ \t]+\n/g, '\n').trim());
    }
  } finally { pdf.destroy(); }
  return out;
}
export async function openCopyText(build) {
  if (!S.pages.length) return;
  const cur = V.current;
  const st = { scope: S.pages.length > 1 ? 'all' : 'this', pages: [] };
  busy('Reading the text…');
  let bytes = null;
  try { const r = await build({ skipRedactConfirm: false, compress: null, flattenForms: true }); if (!r) return; bytes = r.bytes; }
  finally { busy(null); }
  const all = await documentText(bytes, S.pages.map((_, i) => i));
  openSheet('Copy text', (b) => {
    const ta = el('textarea', { class: 'field txt-out', readonly: '', rows: 12, 'aria-label': 'Text of the document', spellcheck: 'false' });
    const info = el('p', { class: 'hint' });
    const text = () => (st.scope === 'all' ? all.map((t, i) => all.length > 1 ? `– Page ${i + 1} –\n${t}` : t).join('\n\n') : all[cur]).trim();
    const show = () => {
      ta.value = text();
      const idx = st.scope === 'all' ? all.map((_, i) => i) : [cur], empty = idx.filter(i => !all[i]);
      info.textContent = `${ta.value.length.toLocaleString()} characters` + (empty.length ? ` · ${empty.length === idx.length ? (idx.length > 1 ? 'these pages have' : 'this page has') : 'page' + (empty.length > 1 ? 's ' : ' ') + empty.map(i => i + 1).join(', ') + (empty.length > 1 ? ' have' : ' has')} no text – ${empty.length > 1 ? 'they are pictures' : 'it is a picture'} (a scan or photo)` : '');
      ocrBtn.hidden = !empty.length;
    };
    const ocrBtn = el('button', { type: 'button', class: 'btn small', 'data-act': 'copy-ocr', html: icon('search') + '<span>Read the text in pictures (OCR)</span>', onclick: () => { closeSheet(); window.__pdfstudio?.Panels.action('ocr'); } });
    const g = el('div', { class: 'seg', role: 'group' }, ...[['this', `This page (${cur + 1})`], ['all', `All ${S.pages.length} pages`]].map(([v, l]) => el('button', { type: 'button', 'data-v': v, 'aria-pressed': String(st.scope === v), text: l, onclick: () => { st.scope = v; for (const x of g.children) x.setAttribute('aria-pressed', String(x.dataset.v === v)); show(); } })));
    if (S.pages.length > 1) b.append(g);
    b.append(ta, info, ocrBtn, el('div', { class: 'save-actions' },
      el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'copy-text', html: icon('copy') + '<span>Copy</span>', onclick: async () => {
        const t = ta.value; if (!t) { toast('There is no text to copy.', true); return; }
        try { await navigator.clipboard.writeText(t); } catch { ta.removeAttribute('readonly'); ta.select(); const okc = document.execCommand?.('copy'); ta.setAttribute('readonly', ''); if (!okc) { toast('Copying is blocked here – select the text and copy it by hand.', true); return; } }
        toast(`Copied ${t.length.toLocaleString()} characters.`);
      } }),
      el('button', { type: 'button', class: 'btn big wide', 'data-act': 'save-txt', html: icon('save') + '<span>Save as .txt</span>', onclick: async () => {
        const t = ta.value; if (!t) { toast('There is no text to save.', true); return; }
        await deliverFile(new TextEncoder().encode(t.replace(/\n/g, '\r\n') + '\r\n'), baseName(S.fileName || 'document') + (st.scope === 'all' ? '' : `-page${cur + 1}`) + '.txt', 'text/plain', `${t.length.toLocaleString()} characters`);
      } })));
    show();
  }, { kind: 'copytext' });
}

// ---------- Print ----------
// The document as it will be saved (your edits, header & footer, watermark included). A computer prints it through the
// browser's own print dialog; an iPhone prints PDFs from the share sheet ("Print"), so it opens that.
export async function printDoc(build) {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  busy('Preparing to print…');
  let r = null;
  try { r = await build({ skipRedactConfirm: false, compress: null }); } finally { busy(null); }
  if (!r) return;
  const name = S.fileName || 'document.pdf';
  if (isIOS || (isTouch && canShareFiles())) {
    const v = await modal('Print', 'The PDF is ready. Tap Print…, then choose “Print” in the list that opens.', [{ label: 'Close', value: null }, { label: 'Print…', primary: true, value: () => shareFile(r.bytes, name).then(() => 'shared').catch((e) => (e?.name === 'AbortError' ? 'cancel' : 'fail')) }]);
    const res = await v;
    if (res === 'fail') toast('Printing could not be opened here – use Save, then print from the Files app.', true);
    return;
  }
  const url = URL.createObjectURL(new Blob([r.bytes], { type: 'application/pdf' }));
  const f = el('iframe', { src: url, title: 'Print', 'aria-hidden': 'true', 'data-print': '1', style: 'position:fixed;right:0;bottom:0;width:2px;height:2px;border:0;opacity:0' });
  const done = () => setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 120000);
  f.addEventListener('load', () => {
    try { f.contentWindow.focus(); f.contentWindow.print(); toast('Opening the print dialog…'); }
    catch { window.open(url, '_blank'); toast('The PDF opened in a new tab – print it from there.'); }
    done();
  }, { once: true });
  document.body.append(f);
  return f;
}

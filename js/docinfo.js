// Bookmarks (the PDF's outline), links inside pages, and document properties – reader basics every PDF app has.
// Bookmarks are read from every PDF the document is made of, follow their pages when pages are moved, can be added,
// renamed and deleted, and are written fresh on save. Links: a page link jumps (with a Back button), a web link asks
// before it opens. Properties: file facts, and title / author / subject / keywords that are written on save.
import { el, $, fmtBytes } from './lib.js?v=3.12.0';
import { S, srcById, checkpoint, emit, pageMeta, textLines } from './state.js?v=3.12.0';
import { openSheet, closeSheet, toast, modal, promptText } from './ui.js?v=3.12.0';
import { icon } from './icons.js?v=3.12.0';
import { V, scrollToPage } from './viewer.js?v=3.12.0';

// ---------- destinations ----------
// a PDF destination (name or explicit array) of source `srcId` → {key of the page here, top (user space) | null}
export async function resolveDest(srcId, dest) {
  const src = srcById(srcId); if (!src?.pdf || dest == null) return null;
  let d = dest;
  try { if (typeof d === 'string') d = await src.pdf.getDestination(d); } catch { return null; }
  if (!Array.isArray(d) || d[0] == null) return null;
  let idx = null;
  try { idx = typeof d[0] === 'object' ? await src.pdf.getPageIndex(d[0]) : Number.isInteger(d[0]) ? d[0] : null; } catch { idx = null; }
  if (idx == null) return null;
  const e = S.pages.find(p => p.src === srcId && p.idx === idx);
  const kind = d[1]?.name, top = kind === 'XYZ' ? d[3] : (kind === 'FitH' || kind === 'FitBH') ? d[2] : null;
  return e ? { key: e.key, top: typeof top === 'number' ? top : null } : { key: null, top: null };
}
let back = null;
export function goTo(target, from) {
  const i = S.pages.findIndex(p => p.key === target.key); if (i < 0) return false;
  const e = S.pages[i];
  const was = { top: V.scroller.scrollTop, left: V.scroller.scrollLeft, page: V.current };
  if (target.top != null) scrollToPage(i, [0, target.top - 2, 1, target.top]); else scrollToPage(i);
  if (from) showBack(was);
  return true;
}
function showBack(was) {
  $('#linkBack')?.remove(); clearTimeout(back);
  const b = el('button', { id: 'linkBack', type: 'button', class: 'btn small', html: icon('undo') + `<span>Back to page ${was.page + 1}</span>`, onclick: () => { V.scroller.scrollTo({ top: was.top, left: was.left }); b.remove(); } });
  $('#app').append(b); back = setTimeout(() => b.remove(), 12000);
}

// ---------- links ----------
// tapped link annotation `a` on page view `pv`
export async function followLink(pv, a) {
  const url = a.url || a.unsafeUrl;
  if (url) {
    if (!/^(https?:|mailto:|tel:)/i.test(url)) { toast(`This link is to “${url.replace(/#\[.*$/, '').slice(0, 60)}”, which PDF Studio doesn't open.`, true); return; }
    const body = el('div', {}, el('p', { text: 'This link opens outside PDF Studio:' }), el('p', { class: 'link-url', text: url }));
    await modal('Open link?', body, [{ label: 'Cancel', value: null },
      { label: 'Copy', value: () => { navigator.clipboard?.writeText(url).then(() => toast('Link copied.'), () => toast('Copying is blocked here.', true)); return 'copy'; } },
      { label: 'Open', primary: true, value: () => { window.open(url, '_blank', 'noopener'); return 'open'; } }]);
    return;
  }
  const i = S.pages.indexOf(pv.entry);
  const named = { NextPage: i + 1, PrevPage: i - 1, FirstPage: 0, LastPage: S.pages.length - 1 }[a.action];
  if (named !== undefined) { if (S.pages[named]) goTo({ key: S.pages[named].key, top: null }, true); return; }
  if (a.dest != null) {
    const t = await resolveDest(pv.entry.src, a.dest);
    if (!t) { toast('This link points to a place PDF Studio can’t find in the file.', true); return; }
    if (!t.key) { toast('This link goes to a page that is no longer in this document.', true); return; }
    goTo(t, true); return;
  }
  toast('This link has no target PDF Studio can follow (it may run a script).', true);
}

// ---------- bookmarks ----------
// model: [{id, title, bold, italic, open, target: {key, top} | null, url, children}]
let uidN = 0; const bid = () => 'b' + Date.now().toString(36) + (uidN++);
export async function deriveBookmarks() {
  const out = [], seen = new Set();
  for (const e of S.pages) {
    if (!e.src || seen.has(e.src)) continue; seen.add(e.src);
    const src = srcById(e.src); let ol = null;
    try { ol = await src.pdf.getOutline(); } catch { ol = null; }
    if (!ol?.length) continue;
    const conv = async (items, depth) => {
      const list = [];
      for (const it of items.slice(0, 50000)) {
        const target = it.dest != null ? await resolveDest(e.src, it.dest) : null;
        const children = depth < 40 && it.items?.length ? await conv(it.items, depth + 1) : [];
        if (target && !target.key && !children.length) continue; // its page was taken out
        list.push({ id: bid(), title: String(it.title || '').trim() || 'Untitled', bold: !!it.bold, italic: !!it.italic, open: depth === 0 && (it.count ?? 0) >= 0, target: target?.key ? target : null, url: it.url || null, ...(it.dest == null && !it.url ? it.action ? { action: it.action } : it.unsafeUrl || it.setOCGState || it.attachment ? { other: true } : { plain: true } : {}), children }); // (plain: a heading; other: opens a file or a layer)
      }
      return list;
    };
    const conv0 = await conv(ol, 0);
    if (seen.size > 1 && conv0.length) out.push({ id: bid(), title: src.name.replace(/\.pdf$/i, ''), bold: true, italic: false, open: true, target: { key: e.key, top: null }, url: null, children: conv0 });
    else out.push(...conv0);
  }
  return out;
}
// read from the files until you change a bookmark; from then on yours are kept (and saved)
export async function bookmarks() { if (!S.bmEdited || S.bookmarks == null) S.bookmarks = await deriveBookmarks(); return S.bookmarks; }
const pageOf = (b) => { const i = b.target ? S.pages.findIndex(p => p.key === b.target.key) : -1; return i; };
const countAll = (l) => l.reduce((n, b) => n + 1 + countAll(b.children || []), 0);
const walk = (list, fn, parent = null) => { for (const b of list) { fn(b, parent, list); if (b.children?.length) walk(b.children, fn, b); } };

export async function openBookmarks() {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  const list = await bookmarks();
  openSheet('Bookmarks', (b) => {
    const tree = el('div', { class: 'bm-tree', role: 'tree' });
    const render = () => {
      tree.replaceChildren();
      const items = S.bookmarks;
      if (!items.length) tree.append(el('p', { class: 'hint', text: 'This PDF has no bookmarks yet. Add one for the page you are on – bookmarks are saved in the PDF and show in every PDF app.' }));
      const row = (bm, depth) => {
        const i = pageOf(bm), kids = bm.children?.length;
        const r = el('div', { class: 'bm-row', role: 'treeitem', 'aria-level': depth + 1, 'aria-expanded': kids ? String(!!bm.open) : null, 'data-bm': bm.id, style: `--d:${depth}` },
          kids ? el('button', { type: 'button', class: 'ib sm bm-tw', 'aria-label': bm.open ? 'Collapse' : 'Expand', html: icon(bm.open ? 'down' : 'right'), onclick: () => { bm.open = !bm.open; render(); } }) : el('span', { class: 'bm-tw' }),
          el('button', { type: 'button', class: 'bm-go' + (bm.bold ? ' b' : '') + (bm.italic ? ' i' : '') + (i < 0 && !bm.url ? ' dead' : ''), 'data-act': 'bm-go', onclick: () => {
            if (bm.url) { followLink(null, { url: bm.url }); return; }
            if (i < 0) { toast('This bookmark has no page in this document.', true); return; }
            if (matchMedia('(max-width: 899px)').matches) closeSheet();
            goTo(bm.target, false);
          } }, el('span', { class: 'bm-t', text: bm.title }), el('span', { class: 'bm-p', text: bm.url ? 'link' : i >= 0 ? String(i + 1) : '–' })),
          el('button', { type: 'button', class: 'ib sm', 'data-act': 'bm-more', 'aria-label': `More for ${bm.title}`, html: icon('more'), onclick: () => more(bm) }));
        tree.append(r);
        if (kids && bm.open) for (const c of bm.children) row(c, depth + 1);
      };
      for (const bm of items) row(bm, 0);
    };
    const more = async (bm) => {
      const v = await modal(bm.title, 'What do you want to do with this bookmark?', [{ label: 'Cancel', value: null }, { label: 'Delete', danger: true, value: 'del' }, { label: 'Rename', value: 'ren' }, ...(V.current >= 0 ? [{ label: `Point to page ${V.current + 1}`, value: 'here' }] : [])]);
      if (!v) return;
      if (v === 'ren') {
        const t = await promptText('Rename bookmark', 'Title', bm.title); if (t == null || !t.trim() || t.trim() === bm.title) return;
        checkpoint(); S.bmEdited = true; bm.title = t.trim();
      } else if (v === 'del') {
        checkpoint(); S.bmEdited = true; walk(S.bookmarks, (x, p, l) => { if (x === bm) l.splice(l.indexOf(x), 1); }); if (S.bookmarks.includes(bm)) S.bookmarks.splice(S.bookmarks.indexOf(bm), 1);
        toast(`Deleted “${bm.title}”${bm.children?.length ? ` and the ${bm.children.length} inside it` : ''}.`);
      } else if (v === 'here') { checkpoint(); S.bmEdited = true; bm.target = { key: S.pages[V.current].key, top: null }; bm.url = null; }
      emit('bookmarks'); render();
    };
    const add = async () => {
      const i = Math.max(0, V.current), e = S.pages[i];
      let guess = `Page ${i + 1}`;
      try { const L = (await textLines(e)).filter(l => l.str.trim().length > 2).sort((a, b) => b.size - a.size || b.y - a.y)[0]; if (L) guess = L.str.trim().slice(0, 80); } catch { }
      const t = await promptText(`Bookmark for page ${i + 1}`, 'Title', guess); if (t == null || !t.trim()) return;
      checkpoint(); S.bmEdited = true;
      const nb = { id: bid(), title: t.trim(), bold: false, italic: false, open: false, target: { key: e.key, top: null }, url: null, children: [] };
      // in page order among the top-level bookmarks
      const at = S.bookmarks.findIndex(x => pageOf(x) > i);
      if (at < 0) S.bookmarks.push(nb); else S.bookmarks.splice(at, 0, nb);
      emit('bookmarks'); render(); toast(`Bookmark “${nb.title}” added for page ${i + 1}.`);
    };
    b.append(el('div', { class: 'bm-acts' }, el('button', { type: 'button', class: 'btn small', 'data-act': 'bm-add', html: icon('bookmark') + `<span>Add bookmark for page ${Math.max(0, V.current) + 1}</span>`, onclick: add })), tree);
    render();
  }, { kind: 'bookmarks' });
}

// written on save: the bookmark tree with each page's place in the saved file. `refOf(key)` → that page's ref.
// the first file's own bookmarks, not touched by anybody: left as they are – colours, zoomed places, those that open a file or a layer – but
// for the ones whose page is not in the file any more (3.13.0: every save wrote them afresh, and dropped what this list cannot hold)
export function keepOutline(doc, pageTags, destOf, PL) {
  const { PDFName, PDFDict, PDFRef, PDFNumber } = PL, N = (s) => PDFName.of(s), ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, root = look(doc.catalog.get(N('Outlines'))); if (!(root instanceof PDFDict)) return;
  const dead = (d) => { const a = look(d.get(N('A'))), v = d.get(N('Dest')) || (a instanceof PDFDict && a.get(N('S'))?.toString() === '/GoTo' ? a.get(N('D')) : null), t = v && destOf(v, true), p = t?.get(0); return p instanceof PDFRef && !pageTags.has(p.tag); };
  const seen = new Set(), go = (parent, pref, depth) => {
    const L = []; for (let r = parent.get(N('First')); r && !seen.has(r.tag ?? r);) { seen.add(r.tag ?? r); const d = look(r); if (!(d instanceof PDFDict)) break; L.push([r, d]); r = d.get(N('Next')); }
    const live = []; let shown = 0;
    for (const [r, d] of L) { const open = (look(d.get(N('Count')))?.asNumber?.() ?? 0) > 0, n = d.get(N('First')) && depth < 60 ? go(d, r, depth + 1) : { list: 0, shown: 0 }; const gone = dead(d); if (gone && !n.list) continue; if (gone) { d.delete(N('Dest')); d.delete(N('A')); } if (n.list) d.set(N('Count'), PDFNumber.of(open ? n.shown : -n.shown)); else for (const k of ['First', 'Last', 'Count']) d.delete(N(k)); live.push([r, d]); shown += 1 + (open ? n.shown : 0); }
    live.forEach(([, d], i) => { if (i) d.set(N('Prev'), live[i - 1][0]); else d.delete(N('Prev')); if (i < live.length - 1) d.set(N('Next'), live[i + 1][0]); else d.delete(N('Next')); d.set(N('Parent'), pref); });
    if (live.length) { parent.set(N('First'), live[0][0]); parent.set(N('Last'), live[live.length - 1][0]); } return { list: live.length, shown };
  };
  const n = go(root, doc.catalog.get(N('Outlines')), 0); if (n.list) root.set(N('Count'), PDFNumber.of(n.shown)); else doc.catalog.delete(N('Outlines'));
}
export function writeOutline(doc, items, refOf, PL) {
  const { PDFName, PDFHexString, PDFNumber, PDFNull } = PL, N = (s) => PDFName.of(s), ctx = doc.context;
  const live = (list) => list.map(b => ({ ...b, children: live(b.children || []) })).filter(b => (b.target && refOf(b.target.key)) || b.url || b.plain || b.action || b.children.length);
  const tree = live(items || []);
  if (!tree.length) { doc.catalog.delete(N('Outlines')); return 0; }
  let total = 0;
  const mk = (list, parent) => {
    const refs = list.map(() => ctx.nextRef()); let visible = 0;
    list.forEach((b, i) => {
      const d = ctx.obj({}); d.set(N('Title'), PDFHexString.fromText(b.title)); d.set(N('Parent'), parent);
      if (i > 0) d.set(N('Prev'), refs[i - 1]); if (i < list.length - 1) d.set(N('Next'), refs[i + 1]);
      const pr = b.target && refOf(b.target.key);
      if (pr) d.set(N('Dest'), ctx.obj([pr, N('XYZ'), PDFNull, b.target.top == null ? PDFNull : PDFNumber.of(b.target.top), PDFNull]));
      else if (b.url) d.set(N('A'), ctx.obj({ S: 'URI', URI: PL.PDFString.of(b.url.replace(/[\\()]/g, '\\$&')) }));
      else if (b.action) d.set(N('A'), ctx.obj({ S: 'Named', N: b.action }));
      if (b.bold || b.italic) d.set(N('F'), PDFNumber.of((b.italic ? 1 : 0) | (b.bold ? 2 : 0)));
      if (b.children.length) {
        const sub = mk(b.children, refs[i]);
        d.set(N('First'), sub.first); d.set(N('Last'), sub.last); d.set(N('Count'), PDFNumber.of(b.open ? sub.visible : -sub.visible));
        if (b.open) visible += sub.visible;
      }
      ctx.assign(refs[i], d); visible++; total++;
    });
    return { first: refs[0], last: refs[refs.length - 1], visible };
  };
  const root = ctx.nextRef(), top = mk(tree, root);
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.visible }));
  doc.catalog.set(N('Outlines'), root);
  return total;
}

// ---------- document properties ----------
const fmtDate = (s) => { const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s || ''); if (!m) return s || '—'; const d = new Date(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0); return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };
const inch = (pt) => (pt / 72).toFixed(2).replace(/\.?0+$/, '');
const sizeName = (w, h) => { const a = Math.min(w, h), b = Math.max(w, h), near = (x, y) => Math.abs(a - x) < 3 && Math.abs(b - y) < 3; return near(612, 792) ? 'Letter' : near(595, 842) ? 'A4' : near(612, 1008) ? 'Legal' : near(842, 1191) ? 'A3' : near(420, 595) ? 'A5' : near(792, 1224) ? 'Tabloid' : ''; };
export async function openProperties() {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  const first = S.pages.find(p => p.src), src = first && srcById(first.src);
  let info = {};
  try { info = src ? (await src.pdf.getMetadata()).info || {} : {}; } catch { info = {}; }
  const cur = S.docInfo || { title: info.Title || '', author: info.Author || '', subject: info.Subject || '', keywords: info.Keywords || '' };
  const sizes = new Map();
  for (const e of S.pages) { const m = await pageMeta(e), v = e.crop || m.view, rot = (m.rotate + e.rot) % 180 !== 0; let w = (v[2] - v[0]) * (m.unit || 1), h = (v[3] - v[1]) * (m.unit || 1); if (rot) [w, h] = [h, w]; const k = `${inch(w)} × ${inch(h)} in${sizeName(w, h) ? ' (' + sizeName(w, h) + ')' : ''}`; sizes.set(k, (sizes.get(k) || 0) + 1); }
  const bytes = S.sources.reduce((s, x) => s + (x.bytes?.length || 0), 0);
  const facts = [
    ['File', S.fileName || '—'], ['Pages', String(S.pages.length)],
    ['Page size', [...sizes].map(([k, n]) => sizes.size > 1 ? `${k} ×${n}` : k).join('; ')],
    ['File size (as opened)', bytes ? fmtBytes(bytes) : '—'], ['PDF version', info.PDFFormatVersion || '—'],
    ['Made with', [...new Set([info.Creator, info.Producer].filter(Boolean))].join(' · ') || '—'],
    ['Created', fmtDate(info.CreationDate)], ['Modified', fmtDate(info.ModDate)],
    ['Protected', src?.encrypted ? 'yes' : 'no'], ['Bookmarks', S.bookmarks ? String(countAll(S.bookmarks)) : '…'],
  ];
  openSheet('Document properties', (b) => {
    const fields = {};
    const f = (k, label, multi) => { const i = el(multi ? 'textarea' : 'input', { class: 'field', 'aria-label': label, 'data-prop': k, rows: multi ? 2 : undefined, autocomplete: 'off' }); i.value = cur[k]; fields[k] = i; return el('label', { class: 'pm-f' }, el('span', { text: label }), i); };
    const dl = el('dl', { class: 'props' }); for (const [k, v] of facts) dl.append(el('dt', { text: k }), el('dd', { text: v, 'data-fact': k }));
    b.append(dl, el('div', { class: 'lbl', text: 'Description (saved in the PDF)' }), f('title', 'Title'), f('author', 'Author'), f('subject', 'Subject'), f('keywords', 'Keywords', true),
      el('div', { class: 'save-actions pm-acts' }, el('button', { type: 'button', class: 'btn primary big', 'data-act': 'props-apply', html: icon('check') + '<span>Apply</span>', onclick: () => {
        const next = Object.fromEntries(Object.keys(fields).map(k => [k, fields[k].value.trim()]));
        if (JSON.stringify(next) === JSON.stringify(cur)) { closeSheet(); return; }
        checkpoint(); S.docInfo = next; emit('props'); closeSheet(); toast('Properties updated – they are written when you save.');
      } })));
    if (!S.bookmarks) bookmarks().then(l => { const dd = b.querySelector('[data-fact="Bookmarks"]'); if (dd) dd.textContent = String(countAll(l)); }).catch(() => { });
  }, { kind: 'props' });
}

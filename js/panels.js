// Sheets and actions: text/note editors, signatures, search, comments, page organizer, save/export.
import { $, el, uid, download, baseName, fmtBytes, makeZip, dataUrlToBytes, rectFromAnchor, frame, rgbToHex, normRect, padRect, readFile } from './lib.js';
import { S, checkpoint, emit, textLines, charOffsets, pageMeta, pageAnnots, viewport, effRot, effView, fontInfo, srcById, FAMILIES, textBoxSize, ASC } from './state.js';
import { V, viewFor, redraw, redrawAll, scrollToPage, setZoom, rerender } from './viewer.js';
import { select, findObj, addObj, placeAt, P, deleteSelected, today } from './tools.js';
import { fitText, COMMENT_TYPES, TYPE_LABEL } from './objects.js';
import { buildPdf, subsetPdf, renderImages, COMPRESS, SaveError } from './save.js';
import { openSheet, closeSheet, sheetOpen, toast, busy, modal, seg, check, swatches, ibtn, promptText } from './ui.js';
import { icon } from './icons.js';
import { fileToAsset, imagesAsPages, closeDocument, setTab, setTool, renderProps, updateChrome } from './app.js';

const entryByKey = (k) => S.pages.find(p => p.key === k);
let editing = null; // {o, pv}

// ---------- actions from tool strips ----------
export function action(a) {
  const cur = S.pages[V.current];
  switch (a) {
    case 'search': return openSearch();
    case 'organize': return openOrganizer();
    case 'comments': return openComments();
    case 'fitw': return setZoom(null, 'width');
    case 'fitp': return setZoom(null, 'page');
    case 'rotl': case 'rotr': return rotatePages(orgSel.size ? [...orgSel] : [cur.key], a === 'rotl' ? -90 : 90);
    case 'delpage': return deletePages(orgSel.size ? [...orgSel] : [cur.key]);
    case 'insertpdf': return $('#fileInsert').click();
    case 'blank': return insertBlank();
    case 'imgpages': return $('#fileImages').click();
    case 'extract': return openExport('extract');
    case 'split': return openExport('split');
    case 'saveopts': return openExport('save');
    case 'compress': return openExport('compress');
    case 'images': return openExport('images');
    case 'close': return confirmClose();
  }
}
export function insertIndex() {
  if (orgSel.size) { const idx = S.pages.map((p, i) => orgSel.has(p.key) ? i : -1).filter(i => i >= 0); return Math.max(...idx) + 1; }
  return V.current + 1;
}
async function confirmClose() {
  if (S.dirty) { const ok = await modal('Close file', 'Discard unsaved changes and close this document?', [{ label: 'Cancel', value: false }, { label: 'Close', value: true, danger: true }]); if (!ok) return; }
  closeDocument();
}
export function refreshLive() {
  if (sheetOpen('organizer')) renderGrid();
  if (sheetOpen('comments')) renderComments();
}

// ---------- text editor ----------
export function keepEditedVisible() {
  if (!editing) return;
  const pv = viewFor(editing.key); if (!pv) return;
  const o = findObj(editing.key, editing.o.id); if (!o) return;
  const r = pv.vpRect(o.rect), pr = pv.el.getBoundingClientRect();
  const top = pr.top + r[1], bottom = pr.top + r[3];
  const sheet = $('#sheet');
  const limit = window.innerWidth < 900 && !sheet.hidden ? sheet.getBoundingClientRect().top - 12 : window.innerHeight - 12;
  const minTop = $('#main').getBoundingClientRect().top + 10;
  const sc = $('#scroller');
  if (bottom > limit) sc.scrollTop += Math.min(bottom - limit, top - minTop);
  else if (top < minTop) sc.scrollTop -= minTop - top;
}
export function openText(o, pv, isNew) {
  const key = pv.key;
  editing = { o, key };
  let changed = false;
  const live = () => findObj(key, o.id);
  const ta = el('textarea', { class: 'field', rows: 3, spellcheck: 'true', 'aria-label': 'Text', placeholder: 'Type text…' });
  ta.value = o.text || '';
  ta.addEventListener('input', () => {
    const x = live(); if (!x) return;
    if (!changed && !isNew) checkpoint();
    changed = true; x.text = ta.value; fitText(x); emit('objs', key);
  });
  openSheet(o.type === 'textedit' ? 'Edit text' : 'Text', (b) => {
    if (o.type === 'textedit') b.append(el('div', { class: 'note info', text: 'The original line is covered and this text is drawn in its place. The original characters remain in the file underneath (they may still be found by search or copied). To remove text permanently, use Redact.' }));
    b.append(ta);
    const row = el('div', { class: 'row' });
    const x = () => live() || o;
    const fam = el('select', { class: 'sel', 'aria-label': 'Font' });
    for (const [k, f] of Object.entries(FAMILIES)) fam.append(el('option', { value: k, text: f.label }));
    fam.value = o.family || 'sans';
    const set = (k, v) => { const t = live(); if (!t) return; checkpoint(); t[k] = v; fitText(t); emit('objs', key); renderProps(); };
    fam.onchange = () => set('family', fam.value);
    const size = el('input', { class: 'num', type: 'number', min: 4, max: 200, step: 0.5, value: +(+o.size).toFixed(1), 'aria-label': 'Font size' });
    size.onchange = () => set('size', Math.max(4, Math.min(200, +size.value || 12)));
    const bb = el('button', { type: 'button', class: 'tg', text: 'B', 'aria-pressed': String(!!o.bold), onclick: () => { set('bold', !x().bold); bb.setAttribute('aria-pressed', String(!!x().bold)); } });
    const ii = el('button', { type: 'button', class: 'tg', html: '<i>I</i>', 'aria-pressed': String(!!o.italic), onclick: () => { set('italic', !x().italic); ii.setAttribute('aria-pressed', String(!!x().italic)); } });
    row.append(fam, size, bb, ii, swatches(['#111111', '#1f3fbf', '#c62828', '#1a7a4a', '#ffffff'], o.color, (c) => set('color', c)));
    b.append(row);
    if (o.type === 'textedit') {
      b.append(el('div', { class: 'row' }, el('span', { class: 'lbl2', text: 'Cover colour' }), swatches(['#ffffff'], o.coverColor, (c) => set('coverColor', c))));
      b.append(el('div', { class: 'note', text: `Original: “${o.orig}”. Font matched to ${FAMILIES[o.family].label}${o.bold ? ' bold' : ''}${o.italic ? ' italic' : ''} – embedded original fonts are usually subsets and cannot be reused for new characters.` }));
    }
    b.append(el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn primary', text: 'Done', onclick: () => closeSheet() }),
      el('button', { type: 'button', class: 'btn danger', text: o.type === 'textedit' ? 'Restore original' : 'Delete', onclick: () => { const t = live(); if (t) { select(key, t.id); deleteSelected(); } closeSheet(true); } })));
  }, {
    compact: true, kind: 'text', onClose: () => {
      editing = null;
      const t = live();
      if (t && !t.text && t.type === 'text') { const e = entryByKey(key); e.objs = e.objs.filter(z => z.id !== t.id); select(null, null); emit('objs', key); }
    },
  });
  setTimeout(() => { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); keepEditedVisible(); }, 60);
}

// Edit an existing line: cover it and retype with a matched standard font.
export async function editLine(pv, L) {
  const e = pv.entry;
  const fi = await fontInfo(e, L.fontName);
  const name = (fi?.name || '') + ' ' + (L.styleFamily || '');
  const family = fi?.isMonospace || /courier|mono|consol|menlo/i.test(name) ? 'mono' : (fi?.isSerifFont || /times|serif|georgia|garamond|cambria|book|minion|palatino/i.test(name)) && !/sans/i.test(name) ? 'serif' : 'sans';
  const bold = !!(fi?.bold || fi?.black) || /bold|black|heavy|semibold|demi/i.test(name);
  const italic = !!fi?.italic || /italic|oblique/i.test(name);
  const { cover, ink } = sampleColors(pv, L.rect);
  const rot = ((L.angle % 360) + 360) % 360;
  const s = Math.sin(rot * Math.PI / 180), c = Math.cos(rot * Math.PI / 180);
  const ax = L.x - ASC * L.size * s, ay = L.y + ASC * L.size * c; // anchor so our first baseline equals the original baseline
  const o = { type: 'textedit', lineId: L.id, orig: L.str, text: L.str, family, bold, italic, size: +L.size.toFixed(2), color: ink, coverColor: cover, rot, cover: padRect(L.rect, Math.max(0.6, L.size * 0.06)), rect: [ax, ay, ax + 1, ay + 1] };
  const { W, H } = textBoxSize(o); o.rect = rectFromAnchor(ax, ay, W, H, rot);
  addObj(e, o);
  openText(o, pv, true);
}
function sampleColors(pv, rect) {
  try {
    const cv = pv.canvas; const g = cv.getContext('2d', { willReadFrequently: true });
    const k = cv.width / pv.vp.width;
    const r = pv.vpRect(rect).map(v => v * k);
    const x0 = Math.max(0, Math.floor(r[0]) - 3), y0 = Math.max(0, Math.floor(r[1]) - 3), x1 = Math.min(cv.width, Math.ceil(r[2]) + 3), y1 = Math.min(cv.height, Math.ceil(r[3]) + 3);
    const w = x1 - x0, h = y1 - y0; if (w < 3 || h < 3) throw 0;
    const d = g.getImageData(x0, y0, w, h).data;
    const ring = [], inner = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, px = [d[i], d[i + 1], d[i + 2]];
      (x < 2 || y < 2 || x >= w - 2 || y >= h - 2 ? ring : inner).push(px);
    }
    const med = (arr, ch) => { const v = arr.map(p => p[ch]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] ?? 255; };
    const bg = [0, 1, 2].map(ch => med(ring, ch));
    let best = null, bd = -1;
    for (const p of inner) { const dd = Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]); if (dd > bd) { bd = dd; best = p; } }
    const ink = best && bd > 60 ? best : [17, 17, 17];
    return { cover: rgbToHex(bg[0] / 255, bg[1] / 255, bg[2] / 255), ink: rgbToHex(ink[0] / 255, ink[1] / 255, ink[2] / 255) };
  } catch { return { cover: '#ffffff', ink: '#111111' }; }
}

// ---------- notes / comments on markups ----------
export function openNote(o, pv, isNew, asComment) {
  const key = pv.key; let changed = false;
  const field = asComment ? 'comment' : 'text';
  const ta = el('textarea', { class: 'field', rows: 4, placeholder: asComment ? 'Comment on this markup…' : 'Note text…', 'aria-label': 'Note' });
  ta.value = o[field] || '';
  ta.addEventListener('input', () => { const x = findObj(key, o.id); if (!x) return; if (!changed && !isNew) checkpoint(); changed = true; x[field] = ta.value; S.dirty = true; updateChrome(); });
  openSheet(asComment ? 'Comment' : 'Sticky note', (b) => {
    b.append(ta);
    b.append(el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn primary', text: 'Done', onclick: () => closeSheet() }),
      asComment ? null : el('button', { type: 'button', class: 'btn danger', text: 'Delete note', onclick: () => { select(key, o.id); deleteSelected(); closeSheet(true); } })));
    b.append(el('div', { class: 'note ok', text: 'Saved as a real PDF comment – it shows in Acrobat’s comment list and other viewers.' }));
  }, { compact: true, kind: 'note' });
  setTimeout(() => ta.focus({ preventScroll: true }), 60);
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
    S.assets.set(s.id, { id: s.id, bytes, mime: 'image/png', w: s.w, h: s.h, url: s.url });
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
          const s = { id: uid('sig'), kind, url: c.toDataURL('image/png'), w: c.width, h: c.height };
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
  setTab('sign'); await setTool(kind === 'sign' ? 'sign' : 'initials');
  toast(`Tap the page where your ${kind === 'sign' ? 'signature' : 'initials'} should go.`);
}

// ---------- search ----------
let searchState = { q: '', cs: false, running: 0 };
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
    const off = charOffsets(L);
    const r = [off[x0 - ls], L.rect[1], off[Math.min(x1 - ls, off.length - 1)], L.rect[3]];
    rects.push(r); quads.push([r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]);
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
    const e = S.pages[pi]; if (!e.src) continue;
    status.textContent = `Searching page ${pi + 1} of ${S.pages.length}…`;
    const { lines, str, seg } = await pageText(e);
    const hay = searchState.cs ? str : str.toLocaleLowerCase();
    let i = hay.indexOf(needle);
    while (i >= 0) {
      const { rects, quads } = rectsForRange(lines, seg, i, i + needle.length);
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
  const scanned = S.pages.some(p => p.src) ? '' : ' (no text layer in these pages)';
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
      check('Match case', searchState.cs, (v) => { searchState.cs = v; })));
    b.append(el('div', { class: 'row' },
      ibtn('highlight', 'Highlight all', () => markAllHits('highlight')),
      ibtn('redact', 'Mark all for redaction', () => markAllHits('redact'))));
    b.append(status, out);
    if (searchState.q) go();
  }, { kind: 'search', compact: false, onClose: () => { V.hits = []; V.hitIndex = -1; redrawAll(); } });
  setTimeout(() => $('#sheet input[type=search]')?.focus({ preventScroll: true }), 60);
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
const ANNOT_LABEL = { Text: 'Note', FreeText: 'Text box', Highlight: 'Highlight', Underline: 'Underline', StrikeOut: 'Strikeout', Squiggly: 'Squiggly', Ink: 'Drawing', Square: 'Rectangle', Circle: 'Ellipse', Line: 'Line', Polygon: 'Polygon', PolyLine: 'Polyline', Stamp: 'Stamp', FileAttachment: 'Attachment', Caret: 'Caret', Sound: 'Sound', Redact: 'Redaction (unapplied)' };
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
        el('div', { class: 'meta' }, el('div', { class: 't1', text: TYPE_LABEL[o.type] + (o.sub ? ' · ' + o.sub : '') + ' (new)' }), txt ? el('div', { class: 't2', text: txt }) : null),
        el('button', { type: 'button', class: 'btn small', text: 'Go', onclick: () => { closeSheet(); scrollToPage(r.pi, o.rect || o.quads?.[0]?.slice(4, 8).concat([]) && null); select(r.e.key, o.id); } }),
        el('button', { type: 'button', class: 'btn small danger', text: 'Delete', onclick: () => { select(r.e.key, o.id); deleteSelected(); } })));
    } else {
      const a = r.a, k = r.e.src + '|' + a.id, del = !!S.delAnnots[k];
      const txt = a.contentsObj?.str || a.richText?.str || '';
      const who = a.titleObj?.str || '';
      list.append(el('div', { class: 'item' + (del ? ' deleted' : '') }, el('span', { class: 'pg', text: 'p.' + (r.pi + 1) }),
        el('div', { class: 'meta' }, el('div', { class: 't1', text: ANNOT_LABEL[a.subtype] + (who ? ' · ' + who : '') }), txt ? el('div', { class: 't2', text: txt }) : null),
        el('button', { type: 'button', class: 'btn small', text: 'Go', onclick: () => { closeSheet(); scrollToPage(r.pi, a.rect); } }),
        el('button', { type: 'button', class: 'btn small' + (del ? '' : ' danger'), text: del ? 'Restore' : 'Delete', onclick: () => { checkpoint(); if (del) delete S.delAnnots[k]; else S.delAnnots[k] = true; emit('annots', r.e.key); renderComments(); } })));
    }
  }
}

// ---------- pages ----------
const orgSel = new Set();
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
function duplicatePages(keys) {
  checkpoint();
  const out = [];
  for (const p of S.pages) { out.push(p); if (keys.includes(p.key)) { const c = structuredClone(p); c.key = uid('p'); c.objs.forEach(o => o.id = uid()); out.push(c); } }
  S.pages = out; emit('pages');
}
async function insertBlank() {
  const at = insertIndex();
  const ref = S.pages[at - 1] || S.pages[0];
  let w = 612, h = 792;
  if (ref) { const m = await pageMeta(ref); const v = effView(ref, m); w = v[2] - v[0]; h = v[3] - v[1]; if (effRot(ref, m) % 180) [w, h] = [h, w]; }
  checkpoint();
  S.pages.splice(at, 0, { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: Math.round(w), h: Math.round(h) }, objs: [] });
  emit('pages'); toast('Blank page inserted.');
}
export function cropAll() {
  const e = S.pages[V.current];
  if (!e?.crop) { toast('Drag a crop area on a page first.'); return; }
  checkpoint();
  for (const p of S.pages) if (p !== e) {
    if (p.src === e.src || !p.src) p.crop = e.crop.slice();
  }
  emit('pages'); toast('Crop applied to all pages.');
}
export function resetCrop(all) {
  checkpoint();
  for (const p of all ? S.pages : [S.pages[V.current]]) p.crop = null;
  emit('pages');
}

const thumbCache = new Map();
async function thumb(entry, w) {
  const meta = await pageMeta(entry);
  const k = `${entry.src}:${entry.idx}:${entry.rot}:${entry.crop}:${w}:${entry.objs.length}`;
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
      const rr = vp.convertToViewportRectangle(o.rect);
      g.drawImage(img, Math.min(rr[0], rr[2]), Math.min(rr[1], rr[3]), Math.abs(rr[2] - rr[0]), Math.abs(rr[3] - rr[1]));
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
    const selKeys = () => orgSel.size ? [...orgSel] : [S.pages[V.current].key];
    bar.append(
      btn('check', 'Select all', () => { if (orgSel.size === S.pages.length) orgSel.clear(); else S.pages.forEach(p => orgSel.add(p.key)); renderGrid(); }),
      btn('rotl', 'Left', () => rotatePages(selKeys(), -90)), btn('rotr', 'Right', () => rotatePages(selKeys(), 90)),
      btn('duplicate', 'Duplicate', () => duplicatePages(selKeys())), btn('trash', 'Delete', () => deletePages(selKeys())),
      btn('blank', 'Blank', () => insertBlank()), btn('insert', 'Insert PDF', () => $('#fileInsert').click()), btn('image', 'Images', () => $('#fileImages').click()),
      btn('extract', 'Extract', () => openExport('extract')), btn('split', 'Split', () => openExport('split')));
    b.append(bar, el('div', { class: 'hint', text: 'Tap a page to go to it · tick to select · drag ⠿ to reorder.' }), el('div', { class: 'grid', id: 'orgGrid' }));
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
      thumb(e, 104).then(url => { const tc = en.target.querySelector('.tc'); if (tc) { tc.innerHTML = ''; tc.append(el('img', { src: url, alt: '', style: 'max-width:100%;max-height:100%;box-shadow:0 1px 6px rgba(0,0,0,.4)' })); } });
    }
  }, { root: $('#sheetBody'), rootMargin: '200px' });
  S.pages.forEach((e, i) => {
    const cb = el('input', { type: 'checkbox', class: 'tsel', 'aria-label': 'Select page ' + (i + 1) }); cb.checked = orgSel.has(e.key);
    cb.onchange = () => { cb.checked ? orgSel.add(e.key) : orgSel.delete(e.key); t.classList.toggle('sel', cb.checked); };
    const handle = el('button', { type: 'button', class: 'drag', 'aria-label': 'Drag to reorder page ' + (i + 1), html: icon('drag') });
    const t = el('div', { class: 'thumb' + (orgSel.has(e.key) ? ' sel' : '') + (i === V.current ? ' cur' : ''), 'data-key': e.key },
      el('div', { class: 'tc' }), el('span', { class: 'tn', text: String(i + 1) + (e.rot ? ` · ${e.rot}°` : '') }), cb, handle);
    t.addEventListener('click', (ev) => { if (ev.target === cb || ev.target.closest('.drag')) return; scrollToPage(i); if (window.innerWidth < 900) closeSheet(); else renderGrid(); });
    handle.addEventListener('pointerdown', (ev) => startReorder(ev, e.key, t));
    handle.addEventListener('keydown', (ev) => { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); movePage(e.key, i + (ev.key === 'ArrowLeft' ? -1 : 2)); } });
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
const saveOpts = (() => { try { return { flattenAnnots: false, flattenForms: false, compress: null, author: '', ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') }; } catch { return { flattenAnnots: false, flattenForms: false, compress: null, author: '' }; } })();
const persistSave = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saveOpts)); } catch { } };
const redactCount = () => S.pages.reduce((n, p) => n + p.objs.filter(o => o.type === 'redact').length, 0);

async function build(opts) {
  const nr = redactCount();
  if (nr && !opts.skipRedactConfirm) {
    const pages = S.pages.filter(p => p.objs.some(o => o.type === 'redact')).length;
    const ok = await modal('Apply redactions?', `${nr} marked area${nr > 1 ? 's' : ''} on ${pages} page${pages > 1 ? 's' : ''} will be permanently removed. Those pages are converted to images (their text will no longer be selectable or searchable). Pages without redactions are unchanged.`, [{ label: 'Cancel', value: false }, { label: 'Apply and save', value: true, primary: true }]);
    if (!ok) return null;
  }
  busy('Building PDF…');
  try {
    const r = await buildPdf({ ...opts, progress: (m) => busy(m) });
    return r;
  } catch (e) {
    if (e instanceof SaveError) console.warn(e.message); else console.error(e);
    await modal('Could not save', e instanceof SaveError ? e.message : 'The PDF could not be written: ' + (e.message || e), [{ label: 'OK', value: true, primary: true }]);
    return null;
  } finally { busy(null); }
}
function outName(suffix = '') { return baseName(S.fileName || 'document') + suffix + '.pdf'; }
function reportWarnings(w) { if (w?.length) toast(w.join(' '), true); }
export async function quickSave() {
  const r = await build({ ...saveOpts, compress: null }); if (!r) return;
  await deliver(r.bytes, outName(S.fileName ? '' : ''), true);
  reportWarnings(r.warnings);
}
async function deliver(bytes, name, primary) {
  if (primary && S.fileHandle && S.fileHandle.createWritable) {
    try {
      if ((await S.fileHandle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') await S.fileHandle.requestPermission?.({ mode: 'readwrite' });
      const w = await S.fileHandle.createWritable(); await w.write(bytes); await w.close();
      S.dirty = false; updateChrome(); toast(`Saved to ${S.fileHandle.name} (${fmtBytes(bytes.length)}).`); return;
    } catch (e) { if (e.name === 'AbortError') return; /* fall back to download */ }
  }
  download(bytes, name);
  if (primary) { S.dirty = false; updateChrome(); }
  toast(`Downloaded ${name} (${fmtBytes(bytes.length)}).`);
}
async function share(bytes, name) {
  const file = new File([bytes], name, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing failed.', true); } }
  else toast('Sharing files is not supported in this browser – use Download.', true);
}
export function parseRange(txt, n) {
  const out = [];
  for (const part of String(txt || '').split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)?\s*-\s*(\d+)?$/.exec(part);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; if (a < 1 || b > n || a > b) return null; for (let i = a; i <= b; i++) out.push(i - 1); }
    else if (/^\d+$/.test(part)) { const v = +part; if (v < 1 || v > n) return null; out.push(v - 1); }
    else return null;
  }
  return out.length ? out : null;
}
function openExport(focus = 'save') {
  const n = S.pages.length;
  const selIdx = () => S.pages.map((p, i) => orgSel.has(p.key) ? i : -1).filter(i => i >= 0);
  const defRange = () => { const s = selIdx(); return s.length ? s.map(i => i + 1).join(',') : `1-${n}`; };
  openSheet('Save & export', (b) => {
    const name = el('input', { class: 'field', value: S.fileName || 'document.pdf', 'aria-label': 'File name' });
    name.onchange = () => { let v = name.value.trim() || 'document.pdf'; if (!/\.pdf$/i.test(v)) v += '.pdf'; S.fileName = v; name.value = v; updateChrome(); };
    b.append(el('div', { class: 'col' }, el('label', { text: 'File name' }), name));
    const sv = el('div', { class: 'section', id: 'sec-save' }, el('h3', { text: 'Save PDF' }));
    sv.append(check('Flatten comments', saveOpts.flattenAnnots, (v) => { saveOpts.flattenAnnots = v; persistSave(); }, 'Burn highlights, notes, drawings and stamps into the page. Otherwise they stay editable comments.'));
    sv.append(check('Flatten form fields', saveOpts.flattenForms, (v) => { saveOpts.flattenForms = v; persistSave(); }, 'Make filled fields permanent page content (no longer editable).'));
    const author = el('input', { class: 'field', value: saveOpts.author, placeholder: 'Shown as the comment author (optional)' });
    author.onchange = () => { saveOpts.author = author.value.trim(); persistSave(); };
    sv.append(el('div', { class: 'col' }, el('label', { text: 'Comment author' }), author));
    if (redactCount()) sv.append(el('div', { class: 'note', text: `${redactCount()} redaction mark(s) will be applied: affected pages become images with the areas permanently removed.` }));
    const res = el('div', { class: 'result' });
    sv.append(el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn primary', html: icon('save') + '<span>Download PDF</span>', onclick: async () => { const r = await build({ ...saveOpts, compress: null }); if (r) { await deliver(r.bytes, outName(), true); res.textContent = 'Saved · ' + fmtBytes(r.bytes.length); reportWarnings(r.warnings); } } }),
      S.fileHandle ? el('button', { type: 'button', class: 'btn', text: 'Save to ' + S.fileHandle.name, onclick: async () => { const r = await build({ ...saveOpts, compress: null }); if (r) { await deliver(r.bytes, outName(), true); reportWarnings(r.warnings); } } }) : null,
      navigator.canShare ? el('button', { type: 'button', class: 'btn', html: icon('share') + '<span>Share</span>', onclick: async () => { const r = await build({ ...saveOpts, compress: null }); if (r) { await share(r.bytes, outName()); reportWarnings(r.warnings); } } }) : null));
    sv.append(res); b.append(sv);

    const cp = el('div', { class: 'section', id: 'sec-compress' }, el('h3', { text: 'Compress' }));
    let level = 'medium';
    cp.append(el('div', { class: 'row' }, seg(Object.entries(COMPRESS).map(([k, v]) => [k, v.label]), level, (v) => { level = v; })));
    cp.append(el('div', { class: 'note info', text: 'Balanced: re-encodes large JPEG photos (max 1800 px). Strong: max 1200 px, lower quality, and also converts large uncompressed-looking images to JPEG. Text and vector graphics are never rasterised. Results depend on the file – some PDFs are already compact.' }));
    const cres = el('div', { class: 'result' });
    cp.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('compress') + '<span>Compress & download</span>', onclick: async () => {
        const before = await build({ ...saveOpts, compress: null, skipRedactConfirm: true }); if (!before) return;
        const r = await build({ ...saveOpts, compress: level, skipRedactConfirm: true }); if (!r) return;
        const smaller = r.bytes.length < before.bytes.length;
        const pct = Math.round((1 - r.bytes.length / before.bytes.length) * 100);
        cres.textContent = `${fmtBytes(before.bytes.length)} → ${fmtBytes(r.bytes.length)} (${smaller ? '−' + pct + '%' : 'no reduction'})`;
        await deliver(smaller ? r.bytes : before.bytes, outName(smaller ? '-compressed' : ''), false);
        reportWarnings(r.warnings);
      },
    })), cres);
    b.append(cp);

    const im = el('div', { class: 'section', id: 'sec-images' }, el('h3', { text: 'Pages to images' }));
    let fmt = 'image/png', dpi = 150;
    const rng = el('input', { class: 'field', value: defRange(), 'aria-label': 'Pages to export' });
    im.append(el('div', { class: 'row' }, seg([['image/png', 'PNG'], ['image/jpeg', 'JPEG']], fmt, (v) => { fmt = v; }), seg([[72, '72 dpi'], [150, '150'], [300, '300']], dpi, (v) => { dpi = v; })));
    im.append(el('div', { class: 'col' }, el('label', { text: 'Pages (e.g. 1-3, 5)' }), rng));
    im.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('pngs') + '<span>Export images</span>', onclick: async () => {
        const idx = parseRange(rng.value, n); if (!idx) { toast(`Enter pages between 1 and ${n}.`, true); return; }
        const r = await build({ ...saveOpts, compress: null }); if (!r) return;
        busy('Rendering…');
        try {
          const ext = fmt === 'image/png' ? 'png' : 'jpg';
          const imgs = await renderImages(r.bytes, idx, dpi, fmt, (i) => busy(`Rendering page ${i + 1}…`));
          const nm = (i) => `${baseName(S.fileName)}-p${String(i + 1).padStart(String(n).length, '0')}.${ext}`;
          if (imgs.length === 1) download(imgs[0], nm(idx[0]), fmt);
          else download(makeZip(imgs.map((bytes, k) => ({ name: nm(idx[k]), bytes }))), baseName(S.fileName) + '-images.zip');
          toast(`${imgs.length} image${imgs.length > 1 ? 's' : ''} exported.`);
        } finally { busy(null); }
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
        try { const out = await subsetPdf(r.bytes, [...new Set(idx)]); download(out, outName('-extract')); toast(`Extracted ${new Set(idx).size} page(s) (${fmtBytes(out.length)}).`); } finally { busy(null); }
      },
    })));
    b.append(ex);

    const sp = el('div', { class: 'section', id: 'sec-split' }, el('h3', { text: 'Split' }));
    let how = 'every'; const every = el('input', { class: 'num', type: 'number', min: 1, max: n, value: 1, 'aria-label': 'Pages per file' });
    const ranges = el('input', { class: 'field', placeholder: 'e.g. 1-3; 4-6; 7-' + n, 'aria-label': 'Ranges' });
    sp.append(el('div', { class: 'row' }, seg([['every', 'Every N pages'], ['ranges', 'By ranges']], how, (v) => { how = v; })));
    sp.append(el('div', { class: 'row' }, el('span', { class: 'lbl2', text: 'N =' }), every), el('div', { class: 'col' }, el('label', { text: 'Ranges (separate files with ;)' }), ranges));
    sp.append(el('div', { class: 'row' }, el('button', {
      type: 'button', class: 'btn primary', html: icon('split') + '<span>Split & download ZIP</span>', onclick: async () => {
        let groups = [];
        if (how === 'every') { const k = Math.max(1, Math.min(n, parseInt(every.value, 10) || 1)); for (let i = 0; i < n; i += k) groups.push([...Array(Math.min(k, n - i)).keys()].map(j => i + j)); }
        else { for (const g of ranges.value.split(';').map(s => s.trim()).filter(Boolean)) { const idx = parseRange(g, n); if (!idx) { toast(`Range “${g}” is not valid (pages 1–${n}).`, true); return; } groups.push(idx); } }
        if (!groups.length) { toast('Nothing to split.', true); return; }
        const r = await build({ ...saveOpts, compress: null }); if (!r) return;
        busy('Splitting…');
        try {
          const files = [];
          for (let g = 0; g < groups.length; g++) { busy(`Writing part ${g + 1} of ${groups.length}…`); const bytes = await subsetPdf(r.bytes, groups[g]); const a = groups[g][0] + 1, z = groups[g][groups[g].length - 1] + 1; files.push({ name: `${baseName(S.fileName)}-${a === z ? 'p' + a : 'p' + a + '-' + z}.pdf`, bytes }); }
          download(makeZip(files), baseName(S.fileName) + '-split.zip');
          toast(`Split into ${files.length} files.`);
        } finally { busy(null); }
      },
    })));
    b.append(sp);
    setTimeout(() => { const s = document.getElementById('sec-' + focus); if (s && focus !== 'save') s.scrollIntoView({ block: 'start' }); }, 30);
  }, { kind: 'export' });
}
export { openExport, orgSel, readFile, normRect, frame, rerender, srcById, imagesAsPages, fileToAsset, promptText };

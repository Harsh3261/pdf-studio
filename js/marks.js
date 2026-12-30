// Header & footer (page numbers, Bates numbers, date, file name) and Watermark – what Acrobat sells as "Add Header &
// Footer", "Bates Numbering" and "Watermark". Kept as settings of the document (S.marks), so page numbers stay right
// when pages are moved, added or deleted; drawn on screen over each page and written into the page content on save.
// Undo covers them.
import { el, $, findBytes } from './lib.js?v=3.13.1';
import { S, FAMILIES, fontOptions, textBoxSize, measure, checkpoint, emit, effView, effRot, Viewport, pageMeta, textLines } from './state.js?v=3.13.1';
import { rectFromAnchor } from './lib.js?v=3.13.1';
import { openSheet, closeSheet, toast, swatches, range, check, seg, modal, sheetOpen } from './ui.js?v=3.13.1';
import { icon } from './icons.js?v=3.13.1';

export const HF_DEF = () => ({ slots: { hl: '', hc: '', hr: '', fl: '', fc: 'Page {page} of {pages}', fr: '' }, family: 'sans', size: 9, color: '#000000', bold: false, margin: 36, from: 1, to: 0, start: 1, bates: { prefix: '', start: 1, digits: 6, suffix: '' }, date: '' });
export const WM_DEF = () => ({ text: 'CONFIDENTIAL', family: 'sans', bold: true, size: 0, color: '#d62828', opacity: 0.22, angle: 45, pos: 'center', behind: true, from: 1, to: 0 });
// document control: a status stamp (CONTROLLED COPY / UNCONTROLLED WHEN PRINTED …) and the document's identity
// (number, revision, effective date, approver) in a band at the top or foot of every page
export const CTRL_STATUS = [['CONTROLLED COPY', '#1f5fd6'], ['UNCONTROLLED WHEN PRINTED', '#d62828'], ['UNCONTROLLED COPY', '#d62828'], ['DRAFT', '#c46a00'], ['FOR REVIEW', '#c46a00'], ['OBSOLETE', '#d62828'], ['SUPERSEDED', '#d62828'], ['REFERENCE ONLY', '#555555']];
export const CTRL_DEF = () => ({ status: 'CONTROLLED COPY', color: '#1f5fd6', docNo: '', title: '', rev: '', eff: null, approver: '', printed: false, pos: 'top', margin: 18, size: 8, from: 1, to: 0 });
const SLOTS = [['hl', 'Header left'], ['hc', 'Header center'], ['hr', 'Header right'], ['fl', 'Footer left'], ['fc', 'Footer center'], ['fr', 'Footer right']];
const COLORS = ['#000000', '#404040', '#1f5fd6', '#d62828', '#1a7f37'];

export function dateStr() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const f = localStorage.getItem('pdfstudio.datefmt') || 'YYYY-MM-DD', mon = d.toLocaleString('en-US', { month: 'short' });
  return f.replace('YYYY', d.getFullYear()).replace('MMM', mon).replace('MM', p(d.getMonth() + 1)).replace('DD', p(d.getDate()));
}
const fileBase = () => (S.fileName || 'document').replace(/\.pdf$/i, '');
export const span = (m, n = S.pages.length) => { const a = Math.min(n, Math.max(1, m.from || 1)) - 1, b = (m.to ? Math.min(Math.max(m.to, a + 1), n) : n) - 1; return [a, b]; };
const inRange = (m, i) => { const [a, b] = span(m); return i >= a && i <= b; };
export function fillTokens(t, m, i, n = S.pages.length) {
  const [a, b] = span(m, n), st = Number.isFinite(+m.start) ? +m.start : 1, B = m.bates || {};
  const bates = (B.prefix || '') + String(Math.max(0, (+B.start || 0) + (i - a))).padStart(Math.min(12, Math.max(1, +B.digits || 6)), '0') + (B.suffix || '');
  return String(t).replace(/\s*\n\s*/g, ' ').replace(/\{page\}/g, i - a + st).replace(/\{pages\}/g, b - a + st).replace(/\{bates\}/g, bates).replace(/\{date\}/g, m.date || dateStr()).replace(/\{file\}/g, fileBase());
}
// the page as shown (crop and rotation applied), at 1 pt per unit
const shown = (entry, meta) => new Viewport({ viewBox: effView(entry, meta), scale: 1, rotation: effRot(entry, meta) });

// header / footer texts of page i as ordinary (not stored, not selectable) text objects, upright as the page is shown
export function hfObjects(entry, i, meta, m = S.marks?.hf, c = S.marks?.ctrl) {
  if (!meta) return [];
  const vp = shown(entry, meta), rot = effRot(entry, meta), out = [];
  if (c && inRange(c, i)) out.push(...ctrlObjects(vp, rot, c));
  if (!m || !inRange(m, i)) return out;
  for (const [k] of SLOTS) {
    const t = m.slots[k]; if (!t || !t.trim()) continue;
    const o = { id: 'pm-' + k, type: 'text', rect: [0, 0, 1, 1], rot, text: fillTokens(t, m, i), family: FAMILIES[m.family] ? m.family : 'sans', size: m.size, color: m.color, bold: !!m.bold, italic: false, pagemark: 'hf' };
    const { W, H } = textBoxSize(o), mg = Math.min(m.margin, vp.width / 3, vp.height / 3);
    const dx = k[1] === 'l' ? mg : k[1] === 'c' ? (vp.width - W) / 2 : vp.width - mg - W;
    const dy = k[0] === 'h' ? mg - H * 0.25 : vp.height - mg - H * 0.75;
    const [ax, ay] = vp.convertToPdfPoint(dx, dy);
    o.rect = rectFromAnchor(ax, ay, W, H, rot);
    out.push(o);
  }
  return out;
}
// the control band: status in a box on the left, the document's identity on the right, upright as the page is shown
export function ctrlInfo(c) {
  return [c.docNo && `Doc ${c.docNo}`, c.title, c.rev && `Rev ${c.rev}`, c.eff && `Effective ${c.eff}`, c.approver && `Approved ${c.approver}`, c.printed && `Printed ${dateStr()}`].filter(Boolean).join('  ·  ');
}
function ctrlObjects(vp, rot, c) {
  const out = [], size = Math.max(6, Math.min(14, +c.size || 8)), mg = Math.min(c.margin ?? 18, vp.height / 4);
  const place = (o, dx, dy) => { const { W, H } = textBoxSize(o); const [ax, ay] = vp.convertToPdfPoint(dx(W), dy(H)); o.rect = rectFromAnchor(ax, ay, W, H, rot); return { W, H }; };
  const top = c.pos !== 'bottom', side = Math.min(36, vp.width / 10);
  if (c.status?.trim()) {
    const st = { id: 'pm-ctrl-st', type: 'text', rect: [0, 0, 1, 1], rot, text: c.status.trim(), family: 'sans', size: size + 1, color: c.color || '#d62828', bold: true, italic: false, pagemark: 'ctrl' };
    const { W, H } = place(st, () => side + 4, (H) => top ? mg + 2 : vp.height - mg - H - 2);
    // its box: white behind the words, a line round them in the status colour
    const y0 = top ? mg : vp.height - mg - H - 4, p0 = vp.convertToPdfPoint(side, y0), p1 = vp.convertToPdfPoint(side + W + 8, y0 + H + 4);
    out.push({ id: 'pm-ctrl-box', type: 'panel', rect: [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])], fill: '#ffffff', stroke: c.color || '#d62828', pagemark: 'ctrl' }, st);
  }
  const info = ctrlInfo(c);
  if (info) {
    const o = { id: 'pm-ctrl-info', type: 'text', rect: [0, 0, 1, 1], rot, text: info, family: 'sans', size, color: '#222222', bold: false, italic: false, pagemark: 'ctrl' };
    place(o, (W) => vp.width - side - W, (H) => top ? mg + 3 : vp.height - mg - H - 1);
    out.push(o);
  }
  return out;
}
// watermark of page i: text, size, centre and angle as the page is shown, plus the mapping to the page's own space
export function wmGeom(entry, i, meta, m = S.marks?.wm) {
  if (!m || !meta || !(m.text || '').trim() || !inRange(m, i)) return null;
  const vp = shown(entry, meta), a = (m.angle || 0) * Math.PI / 180, text = fillTokens(m.text, { ...HF_DEF(), ...m }, i);
  const family = FAMILIES[m.family] ? m.family : 'sans', k = measure(text, { family, size: 100, bold: !!m.bold, italic: false }) / 100;
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), capH = 0.72;
  const fit = Math.min(0.82 * vp.width / (k * c + capH * s), 0.82 * vp.height / (k * s + capH * c), 220);
  const size = m.size ? Math.min(m.size, 400) : Math.max(8, fit);
  const cy = m.pos === 'top' ? vp.height * 0.18 : m.pos === 'bottom' ? vp.height * 0.82 : vp.height / 2;
  return { text, family, bold: !!m.bold, size, cx: vp.width / 2, cy, angle: m.angle || 0, color: m.color, opacity: m.opacity, behind: !!m.behind, vp };
}

// ---------- on screen (viewer overlay, which is in the page's own space) ----------
const SVGNS = 'http://www.w3.org/2000/svg';
export function drawMarks(g, entry, i, meta, drawObj, blend) {
  const objs = hfObjects(entry, i, meta), w = wmGeom(entry, i, meta);
  if (!objs.length && !w) return;
  const mg = document.createElementNS(SVGNS, 'g'); mg.setAttribute('class', 'pagemarks'); mg.setAttribute('pointer-events', 'none');
  if (w) {
    const t = w.vp.transform, det = t[0] * t[3] - t[1] * t[2]; // display → page space
    const inv = [t[3] / det, -t[1] / det, -t[2] / det, t[0] / det, (t[2] * t[5] - t[3] * t[4]) / det, (t[1] * t[4] - t[0] * t[5]) / det];
    const wg = document.createElementNS(SVGNS, 'g'); wg.setAttribute('transform', `matrix(${inv.join(' ')})`); wg.setAttribute('class', 'wm' + (w.behind ? ' behind' : ''));
    const tx = document.createElementNS(SVGNS, 'text');
    for (const [k, v] of Object.entries({ x: 0, y: 0, dy: '0.36em', 'text-anchor': 'middle', 'font-size': w.size, 'font-weight': w.bold ? 700 : 400, fill: w.color, 'fill-opacity': w.opacity, transform: `translate(${w.cx} ${w.cy}) rotate(${-w.angle})` })) tx.setAttribute(k, v);
    tx.style.fontFamily = `"${FAMILIES[w.family].css}"`; tx.textContent = w.text;
    wg.append(tx); if (w.behind && blend) { const bg = document.createElementNS(SVGNS, 'g'); bg.setAttribute('class', 'pagemarks'); bg.append(wg); blend().append(bg); } else mg.append(wg);
  }
  for (const o of objs) drawObj(o, mg);
  g.append(mg); // (behind: blended over the page – “multiply” in app.css – so it shows on a scan's picture, and the writing stays dark over it)
}

// ---------- a file saved here with them, opened again (3.13.0) ----------
// → { bytes, marks }: the file with the parts they are written in emptied where they stand (nothing moves, so nothing is read or written anew), and their
// settings, to be changed or taken off. null: there are none, or it is not safe (signed, protected, or changed by another program): they stay part of the pages.
const tidy = (def, v) => { if (!v || typeof v !== 'object') return null; const o = { ...def }; for (const k of Object.keys(def)) { const a = def[k], b = v[k]; if (a && typeof a === 'object') o[k] = tidy(a, b) || a; else if (k === 'color') { if (/^#[0-9a-f]{6}$/i.test(b)) o[k] = b; } else if (a === null ? typeof b === 'string' : typeof b === typeof a && b === b) o[k] = typeof b === 'string' ? b.slice(0, 500) : b; } return o; };
export async function takeOut(bytes) {
  if (findBytes(bytes, '/PDFStudioMarks') < 0 || findBytes(bytes, '/ByteRange') >= 0 || findBytes(bytes, '/Encrypt') >= 0) return null;
  const txt = (a, z) => String.fromCharCode(...bytes.subarray(a, z)), at = (p) => { const from = Math.max(0, p - 4000), k = txt(from, p).lastIndexOf(' obj'), s = findBytes(bytes, 'stream', p); if (k < 0 || s < 0 || s - p > 20000) return null; const a = from + k + 4, head = txt(a, s), L = /\/Length\s+(\d+)(?!\d)(?!\s+\d+\s+R)/.exec(head); let b = s + 6; if (bytes[b] === 13) b++; if (bytes[b] === 10) b++; const z = b + +L?.[1]; return L && /^\s*endstream/.test(txt(z, z + 12)) ? { a, b, z, head } : null; };
  try {
    let set = null; const L = [];
    for (let p = findBytes(bytes, '/PDFStudioMark'); p >= 0; p = findBytes(bytes, '/PDFStudioMark', p + 14)) { const own = bytes[p + 14] === 115, q = at(p); if (!q) { if (own) continue; return null; } if (own) set = q; else L.push(q); } // (…Marks: the settings; its name in the catalog is no stream)
    if (!set) return null; let j = bytes.slice(set.b, set.z); if (/\/Filter/.test(set.head)) j = new Uint8Array(await new Response(new Blob([j]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    const d = JSON.parse(new TextDecoder().decode(j)); if (d.v !== 1 || d.n !== L.length) return null;
    const marks = {}; for (const [k, def] of [['hf', HF_DEF], ['wm', WM_DEF], ['ctrl', CTRL_DEF]]) { const m = tidy(def(), d.marks?.[k]); if (m) marks[k] = m; } if (!Object.keys(marks).length) return null;
    const out = bytes.slice(); for (const q of L) { out.fill(32, q.b, q.z); const head = q.head.replace(/\/Filter\s*(?:\[[^\]]*\]|\/\w+)|\/DecodeParms\s*(?:<<[^>]*>>|\[[^\]]*\])/g, (t) => ' '.repeat(t.length)).replace('/PDFStudioMark', '/PDFStudioGone'); for (let i = 0; i < head.length; i++) out[q.a + i] = head.charCodeAt(i); }
    return { bytes: out, marks };
  } catch (e) { console.warn('page marks', e); return null; }
}
// the words are printed at this place in the file already (saved by an older version, or a part of a merged file): → them
async function already(kind, work) {
  const [a, z] = span(work), num = /\d+\s*(?:of|\/|von|de)\s*\d+/i, mid = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  for (let i = a; i <= Math.min(z, a + 2); i++) {
    const e = S.pages[i]; if (!e?.src) continue; const meta = await pageMeta(e), L = await textLines(e).catch(() => []);
    if (kind === 'wm') { const t = wmGeom(e, i, meta, work)?.text.trim(), hit = L.find(l => l.str.trim() === t && (l.size > 24 || l.angle)); if (hit) return t; continue; }
    for (const o of hfObjects(e, i, meta, kind === 'hf' ? work : null, kind === 'ctrl' ? work : null)) { if (o.type !== 'text') continue; const [x, y] = mid(o.rect), hit = L.find(l => { const [p, q] = mid(l.rect), s = l.str.trim(); return Math.hypot(p - x, q - y) < 8 && (s === o.text.trim() || (num.test(s) && num.test(o.text))); }); if (hit) return hit.str.trim(); }
  }
  return null;
}

// ---------- the windows ----------
function rangeRow(m, onchange) {
  // with no document open (Batch) the page count is each file's own: “to” blank = to the last page
  if (!S.pages.length) {
    const from = el('input', { class: 'field num', type: 'number', inputmode: 'numeric', min: 1, value: m.from || 1, 'aria-label': 'From page' });
    const to = el('input', { class: 'field num', type: 'number', inputmode: 'numeric', min: 1, value: m.to || '', placeholder: 'last', 'aria-label': 'To page' });
    const upd = () => { m.from = Math.max(1, Math.round(+from.value || 1)); m.to = to.value.trim() ? Math.max(m.from, Math.round(+to.value || 0)) : 0; onchange(); };
    from.addEventListener('input', upd); to.addEventListener('input', upd);
    return el('div', { class: 'pm-row' }, el('span', { text: 'Pages' }), from, el('span', { text: 'to' }), to, el('span', { class: 'hint', text: 'blank = last page' }));
  }
  const n = S.pages.length;
  const from = el('input', { class: 'field num', type: 'number', inputmode: 'numeric', min: 1, max: n, value: m.from || 1, 'aria-label': 'From page' });
  const to = el('input', { class: 'field num', type: 'number', inputmode: 'numeric', min: 1, max: n, value: m.to || n, 'aria-label': 'To page' });
  const upd = () => { m.from = Math.min(n, Math.max(1, Math.round(+from.value || 1))); m.to = Math.min(n, Math.max(m.from, Math.round(+to.value || n))); if (m.to === n) m.to = 0; onchange(); };
  from.addEventListener('input', upd); to.addEventListener('input', upd);
  from.addEventListener('change', () => { from.value = m.from; to.value = m.to || n; }); to.addEventListener('change', () => { from.value = m.from; to.value = m.to || n; });
  return el('div', { class: 'pm-row' }, el('span', { text: 'Pages' }), from, el('span', { text: 'to' }), to, el('span', { class: 'hint', text: `of ${n}` }));
}
// open one of the two windows with a working copy that previews live; Apply keeps it (one Undo step), closing
// without Apply puts the previous settings back
const NAMES = { hf: 'Header & footer', wm: 'Watermark', ctrl: 'Document control' };
// what is missing before one can be applied (shared with Batch) → a message, or null
export function marksProblem(kind, work) {
  if (kind === 'hf' && !Object.values(work.slots).some(t => t.trim())) return 'Type something into one of the six boxes first (or tap a preset).';
  if (kind === 'wm' && !work.text.trim()) return 'Type the watermark text first.';
  if (kind === 'ctrl' && !work.status.trim() && !ctrlInfo(work)) return 'Pick a status or type the document number first.';
  return null;
}
function editor(kind, title, build) {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  S.marks ??= {};
  const before = S.marks[kind] ? structuredClone(S.marks[kind]) : null;
  const work = before ? structuredClone(before) : (kind === 'hf' ? HF_DEF() : kind === 'ctrl' ? CTRL_DEF() : WM_DEF());
  let applied = false;
  const preview = () => { S.marks[kind] = work; window.__pdfstudio?.viewer?.redrawAll?.(); };
  preview();
  openSheet(title, (b) => {
    build(b, work, preview);
    const acts = el('div', { class: 'save-actions pm-acts' },
      el('button', { type: 'button', class: 'btn primary big', 'data-act': `pm-apply-${kind}`, html: icon('check') + `<span>${before ? 'Update' : 'Apply'}</span>`, onclick: async () => {
        { const pr = marksProblem(kind, work); if (pr) { toast(pr, true); return; } }
        if (!before) { const t = await already(kind, work).catch(() => null); if (applied || !sheetOpen('marks-' + kind)) return; if (t && !(await modal('Already on these pages', `“${t.slice(0, 60)}” is printed at this place already, probably from an earlier save. Added again, it is printed twice.`, [{ label: 'Cancel', value: false }, { label: 'Add anyway', value: true }]))) return; if (applied) return; }
        if (kind === 'hf' && !work.date) work.date = dateStr();
        applied = true; S.marks[kind] = before; checkpoint(); S.marks[kind] = structuredClone(work); emit('all'); closeSheet();
        const [a, z] = span(work);
        toast(`${NAMES[kind]} ${before ? 'updated' : 'added'} on page${z > a ? `s ${a + 1}–${z + 1}` : ' ' + (a + 1)}. It is written into the pages when you save; Undo takes it off.`);
      } }),
      before ? el('button', { type: 'button', class: 'btn danger', 'data-act': `pm-remove-${kind}`, text: 'Remove', onclick: () => { applied = true; S.marks[kind] = before; checkpoint(); S.marks[kind] = null; emit('all'); closeSheet(); toast(`${NAMES[kind]} removed.`); } }) : null);
    b.append(acts);
  }, { kind: 'marks-' + kind, onClose: () => { if (!applied) { S.marks[kind] = before; window.__pdfstudio?.viewer?.redrawAll?.(); } } });
}

// the controls of each (2.46.8: shared by the sheet for the open document and by Batch, so both offer the same choices)
export function openHeaderFooter() { editor('hf', 'Header & footer', hfControls); }
export function hfControls(b, m, preview) {
  {
    let last = null;
    const fields = {};
    const grid = el('div', { class: 'pm-grid' });
    for (const [k, label] of SLOTS) {
      const f = el('input', { class: 'field', type: 'text', value: m.slots[k], placeholder: label.split(' ')[1].replace(/^./, c => c.toUpperCase()), 'aria-label': label, 'data-slot': k, autocomplete: 'off', spellcheck: 'false' });
      f.addEventListener('focus', () => { last = f; });
      f.addEventListener('input', () => { m.slots[k] = f.value; batesBox.hidden = !usesBates(); preview(); });
      fields[k] = f; grid.append(f);
    }
    const usesBates = () => Object.values(m.slots).some(t => t.includes('{bates}'));
    const setSlots = (o) => { for (const [k] of SLOTS) { m.slots[k] = o[k] || ''; fields[k].value = m.slots[k]; } batesBox.hidden = !usesBates(); preview(); };
    const presets = seg([['num', 'Page numbers'], ['of', 'Page X of Y'], ['bates', 'Bates number']], null, (v) => {
      if (v === 'num') setSlots({ fc: '{page}' });
      if (v === 'of') setSlots({ fc: 'Page {page} of {pages}' });
      if (v === 'bates') setSlots({ fr: '{bates}' });
    });
    presets.classList.add('pm-presets');
    const tokens = el('div', { class: 'pm-tokens' }, el('span', { class: 'hint', text: 'Insert:' }), ...[['{page}', 'Page no.'], ['{pages}', 'Last page no.'], ['{bates}', 'Bates no.'], ['{date}', 'Date'], ['{file}', 'File name']].map(([t, l]) =>
      el('button', { type: 'button', class: 'btn small', 'data-token': t, text: l, onpointerdown: (e) => e.preventDefault(), onclick: () => {
        const f = last || fields.fc, s = f.selectionStart ?? f.value.length, e2 = f.selectionEnd ?? s;
        f.value = f.value.slice(0, s) + t + f.value.slice(e2); f.setSelectionRange?.(s + t.length, s + t.length); f.dispatchEvent(new Event('input')); f.focus({ preventScroll: true });
      } })));
    const B = m.bates;
    const bf = (label, key, attrs = {}) => { const i = el('input', { class: 'field', type: attrs.type || 'text', value: B[key], 'aria-label': label, inputmode: attrs.type === 'number' ? 'numeric' : undefined, ...attrs }); i.addEventListener('input', () => { B[key] = attrs.type === 'number' ? Math.max(0, Math.round(+i.value || 0)) : i.value; preview(); }); return el('label', { class: 'pm-f' }, el('span', { text: label }), i); };
    const batesBox = el('div', { class: 'pm-bates' }, bf('Prefix', 'prefix', { placeholder: 'e.g. ABC' }), bf('First number', 'start', { type: 'number', min: 0 }), bf('Digits', 'digits', { type: 'number', min: 1, max: 12 }), bf('Suffix', 'suffix'));
    batesBox.hidden = !usesBates();
    const fam = fontOptions(el('select', { class: 'field', 'aria-label': 'Font' }), m.family); fam.addEventListener('change', () => { m.family = fam.value; preview(); });
    const start = el('input', { class: 'field num', type: 'number', inputmode: 'numeric', value: m.start, 'aria-label': 'First page number' }); start.addEventListener('input', () => { m.start = Math.round(+start.value || 0); preview(); });
    b.append(
      el('p', { class: 'hint', text: 'Type into the boxes where the text should go (or tap a preset). The page numbers follow the pages when you move, add or delete pages.' }),
      presets, el('div', { class: 'lbl', text: 'Header' }), grid, tokens, batesBox,
      el('div', { class: 'lbl', text: 'Text' }), el('div', { class: 'pm-row' }, fam, check('Bold', m.bold, (v) => { m.bold = v; preview(); })),
      range('Size', 6, 24, 0.5, m.size, (v) => { m.size = v; preview(); }, (v) => v + ' pt'),
      swatches(COLORS, m.color, (c) => { m.color = c || '#000000'; preview(); }),
      range('Distance from the edge', 9, 72, 1, m.margin, (v) => { m.margin = v; preview(); }, (v) => `${(v / 72).toFixed(2)} in`),
      el('div', { class: 'lbl', text: 'Pages' }), rangeRow(m, preview), el('div', { class: 'pm-row' }, el('span', { text: 'First page number' }), start));
    grid.insertBefore(el('div', { class: 'lbl pm-foot', text: 'Footer' }), fields.fl);
  }
}

export function openWatermark() { editor('wm', 'Watermark', wmControls); }
export function wmControls(b, m, preview) {
  {
    const txt = el('input', { class: 'field', type: 'text', value: m.text, 'aria-label': 'Watermark text', autocomplete: 'off' });
    txt.addEventListener('input', () => { m.text = txt.value; preview(); });
    const quick = el('div', { class: 'pm-tokens' }, ...['CONFIDENTIAL', 'DRAFT', 'COPY', 'APPROVED', 'FOR REVIEW', 'VOID'].map(t => el('button', { type: 'button', class: 'btn small', 'data-wm': t, text: t, onclick: () => { txt.value = m.text = t; preview(); } })));
    const fam = fontOptions(el('select', { class: 'field', 'aria-label': 'Font' }), m.family); fam.addEventListener('change', () => { m.family = fam.value; preview(); });
    const size = range('Size', 12, 220, 1, m.size || 96, (v) => { m.size = v; auto.querySelector('input').checked = false; preview(); }, (v) => v + ' pt');
    const auto = check('Fit to the page', !m.size, (v) => { m.size = v ? 0 : +size.querySelector('input').value; preview(); });
    b.append(
      el('div', { class: 'lbl', text: 'Text' }), txt, quick,
      el('div', { class: 'pm-row' }, fam, check('Bold', m.bold, (v) => { m.bold = v; preview(); })),
      auto, size,
      swatches(['#d62828', '#1f5fd6', '#808080', '#000000', '#1a7f37'], m.color, (c) => { m.color = c || '#808080'; preview(); }),
      range('Opacity', 5, 100, 1, Math.round(m.opacity * 100), (v) => { m.opacity = v / 100; preview(); }, (v) => v + ' %'),
      el('div', { class: 'lbl', text: 'Angle' }), seg([[45, '45°'], [0, 'Level'], [-45, '−45°'], [90, 'Up']], m.angle, (v) => { m.angle = v; preview(); }),
      el('div', { class: 'lbl', text: 'Position' }), seg([['top', 'Top'], ['center', 'Center'], ['bottom', 'Bottom']], m.pos, (v) => { m.pos = v; preview(); }),
      el('div', { class: 'lbl', text: 'Layer' }), seg([[true, 'Behind the text'], [false, 'On top']], m.behind, (v) => { m.behind = v; preview(); }),
      el('p', { class: 'hint', text: '“Behind the text” shows on the paper and keeps the writing dark – on scans and photos too. “On top” covers the writing as well.' }),
      el('div', { class: 'lbl', text: 'Pages' }), rangeRow(m, preview));
  }
}

// Document control: a status stamp and the document's number / revision / effective date / approver on every page
export function openControl() { editor('ctrl', 'Document control', ctrlControls); }
export function ctrlControls(b, m, preview) {
  {
    const sts = el('div', { class: 'pm-presets ctrl-status', role: 'group', 'aria-label': 'Status' });
    const custom = el('input', { class: 'field', value: CTRL_STATUS.some(([t]) => t === m.status) ? '' : m.status, placeholder: 'Or type your own status', 'aria-label': 'Custom status', 'data-ctrl': 'status', maxlength: 40 });
    const paint = () => { for (const x of sts.children) x.setAttribute('aria-pressed', String(x.dataset.status === m.status)); };
    sts.append(...CTRL_STATUS.map(([t, col]) => el('button', { type: 'button', class: 'btn small', 'data-status': t, style: `--c:${col}`, text: t, onclick: () => { m.status = t; m.color = col; custom.value = ''; paint(); sw.replaceWith(sw = swatches(COLORS.concat(['#1f5fd6', '#c46a00']), m.color, (c) => { m.color = c; preview(); })); preview(); } })));
    custom.addEventListener('input', () => { m.status = custom.value.toUpperCase(); custom.value = m.status; paint(); preview(); });
    let sw = swatches(COLORS.concat(['#c46a00']), m.color, (c) => { m.color = c; preview(); });
    const f = (label, key, attrs = {}) => { const i = el('input', { class: 'field', value: m[key] || '', 'aria-label': label, 'data-ctrl': key, autocomplete: 'off', ...attrs }); i.addEventListener('input', () => { m[key] = i.value; preview(); }); return el('label', { class: 'pm-f' }, el('span', { text: label }), i); };
    const today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    // the effective date starts as today's, as a real value (a date shown only as a hint looked entered but was not printed)
    if (m.eff == null) m.eff = iso;
    const where = seg([['top', 'Top of page'], ['bottom', 'Foot of page']], m.pos, (v) => { m.pos = v; preview(); });
    const printed = check('Add “Printed <date>” (the day it is saved / printed)', m.printed, (v) => { m.printed = v; preview(); });
    b.append(el('div', { class: 'lbl', text: 'Status' }), sts, custom, el('div', { class: 'pm-row' }, el('span', { text: 'Color' }), sw),
      el('div', { class: 'lbl', text: 'Document' }),
      el('div', { class: 'pm-bates' }, f('Document no.', 'docNo', { placeholder: 'e.g. DOC-012' }), f('Revision', 'rev', { placeholder: 'e.g. C' }), f('Effective date', 'eff', { placeholder: 'e.g. ' + iso }), f('Approved by', 'approver')),
      f('Title (optional)', 'title'), printed, where, rangeRow(m, preview),
      el('p', { class: 'hint', text: 'Written into every page when you save, like a header. Undo takes it off.' }));
    paint();
  }
}

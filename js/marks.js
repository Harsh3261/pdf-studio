// Header & footer (page numbers, Bates numbers, date, file name) and Watermark – what Acrobat sells as "Add Header &
// Footer", "Bates Numbering" and "Watermark". Kept as settings of the document (S.marks), so page numbers stay right
// when pages are moved, added or deleted; drawn on screen over each page and written into the page content on save.
// Undo covers them.
import { el, $ } from './lib.js?v=2.30.0';
import { S, FAMILIES, fontOptions, textBoxSize, measure, checkpoint, emit, effView, effRot, Viewport } from './state.js?v=2.30.0';
import { rectFromAnchor } from './lib.js?v=2.30.0';
import { openSheet, closeSheet, toast, swatches, range, check, seg } from './ui.js?v=2.30.0';
import { icon } from './icons.js?v=2.30.0';

export const HF_DEF = () => ({ slots: { hl: '', hc: '', hr: '', fl: '', fc: 'Page {page} of {pages}', fr: '' }, family: 'sans', size: 9, color: '#000000', bold: false, margin: 36, from: 1, to: 0, start: 1, bates: { prefix: '', start: 1, digits: 6, suffix: '' }, date: '' });
export const WM_DEF = () => ({ text: 'CONFIDENTIAL', family: 'sans', bold: true, size: 0, color: '#d62828', opacity: 0.22, angle: 45, pos: 'center', behind: true, from: 1, to: 0 });
const SLOTS = [['hl', 'Header left'], ['hc', 'Header centre'], ['hr', 'Header right'], ['fl', 'Footer left'], ['fc', 'Footer centre'], ['fr', 'Footer right']];
const COLORS = ['#000000', '#404040', '#1f5fd6', '#d62828', '#1a7f37'];

function dateStr() {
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
export function hfObjects(entry, i, meta, m = S.marks?.hf) {
  if (!m || !meta || !inRange(m, i)) return [];
  const vp = shown(entry, meta), rot = effRot(entry, meta), out = [];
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
export function drawMarks(g, entry, i, meta, drawObj) {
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
    wg.append(tx); mg.append(wg);
  }
  for (const o of objs) drawObj(o, mg);
  if (w?.behind) g.prepend(mg); else g.append(mg);
}

// ---------- the windows ----------
function rangeRow(m, onchange) {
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
function editor(kind, title, build) {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  S.marks ??= {};
  const before = S.marks[kind] ? structuredClone(S.marks[kind]) : null;
  const work = before ? structuredClone(before) : (kind === 'hf' ? HF_DEF() : WM_DEF());
  let applied = false;
  const preview = () => { S.marks[kind] = work; window.__pdfstudio?.viewer?.redrawAll?.(); };
  preview();
  openSheet(title, (b) => {
    build(b, work, preview);
    const acts = el('div', { class: 'save-actions pm-acts' },
      el('button', { type: 'button', class: 'btn primary big', 'data-act': `pm-apply-${kind}`, html: icon('check') + `<span>${before ? 'Update' : 'Apply'}</span>`, onclick: () => {
        if (kind === 'hf' && !Object.values(work.slots).some(t => t.trim())) { toast('Type something into one of the six boxes first (or tap a preset).', true); return; }
        if (kind === 'wm' && !work.text.trim()) { toast('Type the watermark text first.', true); return; }
        if (kind === 'hf' && !work.date) work.date = dateStr();
        applied = true; S.marks[kind] = before; checkpoint(); S.marks[kind] = structuredClone(work); emit('all'); closeSheet();
        const [a, z] = span(work);
        toast(`${kind === 'hf' ? 'Header & footer' : 'Watermark'} ${before ? 'updated' : 'added'} on page${z > a ? `s ${a + 1}–${z + 1}` : ' ' + (a + 1)}. It is written into the pages when you save; Undo takes it off.`);
      } }),
      before ? el('button', { type: 'button', class: 'btn danger', 'data-act': `pm-remove-${kind}`, text: 'Remove', onclick: () => { applied = true; S.marks[kind] = before; checkpoint(); S.marks[kind] = null; emit('all'); closeSheet(); toast(`${kind === 'hf' ? 'Header & footer' : 'Watermark'} removed.`); } }) : null);
    b.append(acts);
  }, { kind: 'marks-' + kind, onClose: () => { if (!applied) { S.marks[kind] = before; window.__pdfstudio?.viewer?.redrawAll?.(); } } });
}

export function openHeaderFooter() {
  editor('hf', 'Header & footer', (b, m, preview) => {
    let last = null;
    const fields = {};
    const grid = el('div', { class: 'pm-grid' });
    for (const [k, label] of SLOTS) {
      const f = el('input', { class: 'field', type: 'text', value: m.slots[k], placeholder: label.split(' ')[1], 'aria-label': label, 'data-slot': k, autocomplete: 'off', spellcheck: 'false' });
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
  });
}

export function openWatermark() {
  editor('wm', 'Watermark', (b, m, preview) => {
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
      el('div', { class: 'lbl', text: 'Position' }), seg([['top', 'Top'], ['center', 'Centre'], ['bottom', 'Bottom']], m.pos, (v) => { m.pos = v; preview(); }),
      el('div', { class: 'lbl', text: 'Layer' }), seg([[true, 'Behind the page'], [false, 'On top']], m.behind, (v) => { m.behind = v; preview(); }),
      el('p', { class: 'hint', text: '“Behind the page” keeps the text readable on text pages; on photos and scans it can be hidden by the picture – use “On top”.' }),
      el('div', { class: 'lbl', text: 'Pages' }), rangeRow(m, preview));
  });
}

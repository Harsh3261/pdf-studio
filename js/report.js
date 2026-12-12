// Photo Report: its own section. Flow: title → add photo → mark it → description under it → add page → make PDF.
import { $, el, uid, rectFromAnchor, baseName, isTouch } from './lib.js?v=2.46.4';
import * as Live from './livescan.js?v=2.46.4';
// Camera: the live camera, with a check after each photo (Retake / Keep & take another / Done)
const camera = () => { if (Live.liveSupported()) Live.openLive({ photo: true }); else $('#fileReport').click(); };
import { S, emit, checkpoint, textBoxSize } from './state.js?v=2.46.4';
import { V, viewFor, scrollToPage } from './viewer.js?v=2.46.4';
import { reflowPage } from './objects.js?v=2.46.4';
import { P, saveProps } from './tools.js?v=2.46.4';
import { icon } from './icons.js?v=2.46.4';
import { openSheet, closeSheet, toast, busy } from './ui.js?v=2.46.4';
import { fileToAsset, startDoc, showEmpty, setTool, updateChrome } from './app.js?v=2.46.4';
import { openSave, commitInline, descFollow } from './panels.js?v=2.46.4';

const PAGE = [612, 792]; // Letter
const M = 36;
export const MARKUP_COLOURS = ['#ffd400', '#ffffff', '#ff3b30', '#00e5ff', '#39ff14', '#111111'];
export const EDGE = '#1a1a1a';
export const reportColour = () => P.report?.color || '#ffd400';
export function setReportColour(c) { P.report = { ...(P.report || {}), color: c }; saveProps(); }
export const inkFor = (hex) => { const n = parseInt(hex.slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l > 0.55 ? '#111111' : '#ffffff'; };

function textObj(x, y, opts) {
  const o = { id: uid(), type: 'text', rect: [x, y, x + 1, y + 1], rot: 0, text: '', family: 'sans', size: 11, color: '#111111', bold: false, italic: false, ...opts };
  const { W, H } = textBoxSize(o); o.rect = rectFromAnchor(x, y, W, H, 0);
  return o;
}
function stampNow() {
  const d = new Date(), m = d.toLocaleString('en-US', { month: 'short' });
  let h = d.getHours(); const ap = h < 12 ? 'a.m.' : 'p.m.'; h = h % 12 || 12;
  return `${m}${m === 'May' ? '' : '.'} ${d.getDate()}, ${d.getFullYear()}, ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ap}`;
}
function titlePage(title, summary) {
  const [pw, ph] = PAGE, w = pw - 2 * M;
  const t = textObj(M, ph - 54, { size: 18, bold: true, align: 'center', wrapW: w, keepEmpty: true, placeholder: 'Report title', text: title || '' });
  // optional report summary under the title; blank prints nothing and takes no space in the PDF
  const sum = { ...textObj(M, 0, { size: 12, align: 'center', wrapW: w, keepEmpty: true, placeholder: 'Tap to add a summary (optional)', description: true, summary: true, text: summary || '' }), below: t.id, gap: 8 };
  const rule = { id: uid(), type: 'panel', rect: [M, 0, pw - M, 0.75], fill: '#9aa0ad', below: sum.id, gap: 10 };
  const author = (() => { try { return JSON.parse(localStorage.getItem('pdfstudio.saveopts') || '{}').author || ''; } catch { return ''; } })();
  const date = { ...textObj(M, 0, { size: 7.5, italic: true, align: 'center', wrapW: w, color: '#333333', text: `Created ${stampNow()}` + (author ? ` by ${author}` : '') }), below: rule.id, gap: 5 };
  const e = { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, report: 'title', objs: [t, sum, rule, date] };
  reflowPage(e);
  return e;
}
function photoPage(a) {
  const [pw, ph] = PAGE, w = pw - 2 * M, maxH = Math.round(ph * 0.64);
  const k = Math.min(w / a.w, maxH / a.h);
  const iw = a.w * k, ih = a.h * k, x = (pw - iw) / 2, top = ph - M;
  const img = { id: uid(), type: 'image', asset: a.id, rot: 0, rect: [x, top - ih, x + iw, top], base: true }; // the page photo: part of the page, never grabbed
  const desc = textObj(M, top - ih - 12, { size: 12, align: 'center', wrapW: w, keepEmpty: true, placeholder: 'Tap to write the description', description: true });
  return { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, report: 'photo', objs: [img, desc] };
}
async function readPhotos(files) {
  const out = [];
  busy('Reading photos…');
  try {
    for (const f of files) {
      try { out.push(await fileToAsset(f, 3000)); }
      catch { toast(`“${f.name}” could not be read as a photo${/heic|heif/i.test(f.name) ? ' – pick it from Photos so the phone converts it' : ''}.`, true); }
    }
  } finally { busy(null); }
  return out;
}

// ---------- start screen: report title + "Add first photo" ----------
let pendingTitle = '', pendingSummary = '';
export function openReportStart() {
  openSheet('Photo Report', (b) => {
    b.append(el('p', { class: 'hint', text: 'Mark up photos, describe them, get one PDF.' }));
    const t = el('input', { class: 'field big-in', placeholder: 'Report title', 'aria-label': 'Report title', autocapitalize: 'sentences', enterkeyhint: 'done' });
    t.value = pendingTitle;
    t.addEventListener('input', () => { pendingTitle = t.value; });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
    b.append(el('div', { class: 'col' }, el('label', { text: 'Report title' }), t));
    const sm = el('textarea', { class: 'field', rows: 3, placeholder: 'A few lines about this report', 'aria-label': 'Summary (optional)', autocapitalize: 'sentences', spellcheck: 'true' });
    sm.value = pendingSummary;
    sm.addEventListener('input', () => { pendingSummary = sm.value; });
    b.append(el('div', { class: 'col' }, el('label', { text: 'Summary — optional' }), sm, el('p', { class: 'hint', text: 'Prints under the title on page 1. Leave it blank and nothing prints.' })));
    b.append(el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'first-photo', html: icon('image') + '<span>Add first photo</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; $('#fileReport').click(); } }),
      el('button', { type: 'button', class: 'btn big wide', 'data-act': 'first-camera', html: icon('scan') + '<span>Take photos with the camera</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; closeSheet(true); camera(); } })));
    b.append(el('p', { class: 'hint', text: 'On a phone you can take the photo now or pick it from your library.' }));
    setTimeout(() => t.focus({ preventScroll: true }), 0);
  }, { kind: 'report-start' });
}
export async function photosChosen(files) {
  if (!files.length) return;
  const assets = await readPhotos(files);
  if (!assets.length) return;
  if (S.report && S.pages.length) return appendPhotos(assets);
  const title = pendingTitle.trim(), summary = pendingSummary.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, ''); pendingTitle = ''; pendingSummary = '';
  startDoc((title ? title.replace(/[\\/:*?"<>|]+/g, '-') : 'Photo report') + '.pdf');
  S.report = true;
  S.pages.push(titlePage(title, summary), ...assets.map(photoPage));
  closeSheet(true);
  enterReportMode();
  showEmpty(false);
  emit('pages');
  S.dirty = true; updateChrome();
  setTimeout(() => scrollToPage(1), 60);
  toast('Mark the photo with Circle, Arrow, Point or Text – then tap under it to write the description.');
}
function appendPhotos(assets) {
  checkpoint();
  const at = S.pages.length;
  S.pages.push(...assets.map(photoPage));
  emit('pages');
  setTimeout(() => scrollToPage(at), 60);
  toast(`${assets.length} page${assets.length > 1 ? 's' : ''} added.`);
}

// ---------- the section's single bottom bar ----------
const BAR = [['@camera', 'Camera', 'scan'], ['@photo', 'Add photo', 'image'], ['ellipse', 'Circle', 'ellipse'], ['rect', 'Box', 'rect'], ['arrow', 'Arrow', 'arrow'], ['marker', 'Point', 'marker'], ['text', 'Text', 'text'], ['measure', 'Measure', 'ruler'], ['@pdf', 'Make PDF', 'save']];
export function buildReportBar() {
  const bar = $('#reportbar'); bar.innerHTML = '';
  for (const [t, label, ic] of BAR) {
    const b = el('button', { type: 'button', class: 'rb' + (t === '@pdf' ? ' primary' : ''), 'data-t': t, html: icon(ic) + `<span>${label}</span>` });
    if (!t.startsWith('@')) b.setAttribute('aria-pressed', 'false');
    b.onclick = () => {
      if (t === '@photo') { commitInline(); $('#fileReport').click(); return; }
      if (t === '@camera') { commitInline(); camera(); return; }
      if (t === '@pdf') { commitInline(); openSave(); return; }
      setTool(V.tool === t ? 'select' : t);
    };
    bar.append(b);
  }
}
// ---------- page navigation: ‹  Page X of N  ›, and a page list to jump anywhere in one tap ----------
const kindOf = (i) => { const e = S.pages[i]; if (!e) return ''; if (e.report === 'title') return 'Title'; if (e.report === 'photo') return 'Photo ' + S.pages.slice(0, i + 1).filter(x => x.report === 'photo').length; return ''; };
export function buildReportNav() {
  const nav = $('#reportnav'); nav.innerHTML = '';
  const go = (d) => { commitInline(); const i = Math.max(0, Math.min(S.pages.length - 1, V.current + d)); scrollToPage(i); updateReportNav(); descFollow(S.pages[i]); };
  nav.append(
    el('button', { type: 'button', class: 'rn', 'data-act': 'prev', 'aria-label': 'Previous page', html: icon('left'), onclick: () => go(-1) }),
    el('button', { type: 'button', class: 'rn-lab', 'data-act': 'pages', 'aria-label': 'All pages', onclick: () => openPageList() }),
    el('button', { type: 'button', class: 'rn', 'data-act': 'next', 'aria-label': 'Next page', html: icon('right'), onclick: () => go(1) }));
  updateReportNav();
}
export function updateReportNav() {
  const nav = $('#reportnav'); if (!nav || !S.report) return;
  const n = S.pages.length, i = Math.min(V.current, n - 1), lab = nav.querySelector('.rn-lab'); if (!lab) return;
  const k = kindOf(i);
  lab.innerHTML = ''; lab.append(document.createTextNode(`Page ${i + 1} of ${n}`));
  if (k) lab.append(el('span', { class: 'sub', text: '· ' + k }));
  lab.insertAdjacentHTML('beforeend', icon('grid'));
  nav.querySelector('[data-act="prev"]').disabled = i <= 0;
  nav.querySelector('[data-act="next"]').disabled = i >= n - 1;
}
export function openPageList() {
  commitInline();
  openSheet('Pages', (b) => {
    const grid = el('div', { class: 'rpages' });
    S.pages.forEach((e, i) => {
      const th = el('div', { class: 'th', 'aria-hidden': 'true' });
      const img = e.objs.find(o => o.type === 'image' && o.base), desc = e.objs.find(o => o.description);
      if (e.report === 'title') {
        th.append(el('div', { class: 'tt', text: e.objs[0]?.text || 'Report title' }));
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      } else {
        const a = img && S.assets.get(img.asset); if (a) th.append(el('img', { src: a.url, alt: '' }));
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      }
      const sub = e.report === 'title' ? (desc?.text ? 'With summary' : 'Title page') : (desc?.text ? desc.text : 'No description yet');
      const card = el('button', { type: 'button', class: 'rpage', 'data-page': String(i), 'aria-label': `Page ${i + 1}${kindOf(i) ? ', ' + kindOf(i) : ''}`, onclick: () => { closeSheet(); scrollToPage(i); updateReportNav(); } },
        th, el('span', { class: 'pl', text: `${i + 1} · ${kindOf(i) || 'Page'}` }), el('span', { class: 'ps', text: sub }));
      if (i === V.current) card.setAttribute('aria-current', 'page');
      grid.append(card);
    });
    b.append(el('p', { class: 'hint', text: `${S.pages.length} pages – tap one to go there.` }), grid);
    setTimeout(() => grid.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }), 0);
  }, { kind: 'rpages' });
}
export function markReportBar() { for (const b of document.querySelectorAll('#reportbar .rb[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.t === V.tool)); }
export function enterReportMode() { document.body.classList.add('report-mode'); setTool('select'); markReportBar(); buildReportNav(); }
export function leaveReportMode() { document.body.classList.remove('report-mode'); }
export { viewFor, baseName };

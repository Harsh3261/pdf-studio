// Small UI primitives: sheet, toast, busy overlay, modal, form controls.
import { $, el, isIOS, isTouch, canShareFiles, shareFile, download, fmtBytes } from './lib.js?v=2.46.0';
import { icon } from './icons.js?v=2.46.0';

let sheetClose = null, sheetHome = null;
export function openSheet(title, build, opts = {}) {
  closeSheet(true);
  const sh = $('#sheet');
  $('#sheetTitle').textContent = title;
  const body = $('#sheetBody'); body.innerHTML = ''; body.scrollTop = 0;
  sh.classList.toggle('compact', !!opts.compact);
  sh.dataset.kind = opts.kind || '';
  // over: shown above a full-screen view (the comparison), which covers the app the sheet normally lives in
  if (opts.over) { sheetHome ??= [sh.parentNode, sh.nextSibling]; document.body.append(sh); sh.classList.add('over'); }
  sh.hidden = false; document.body.classList.add('sheet-open');
  sheetClose = opts.onClose || null;
  build(body);
  return body;
}
export function closeSheet(silent) {
  const sh = $('#sheet'); if (sh.hidden) return;
  sh.hidden = true; document.body.classList.remove('sheet-open');
  if (sh.classList.contains('over')) { sh.classList.remove('over'); if (sheetHome) sheetHome[0].insertBefore(sh, sheetHome[1]); }
  const f = sheetClose; sheetClose = null;
  if (document.activeElement && sh.contains(document.activeElement)) document.activeElement.blur();
  if (f) f(silent);
}
export const sheetOpen = (kind) => !$('#sheet').hidden && (!kind || $('#sheet').dataset.kind === kind);

let tt;
export function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('on');
  clearTimeout(tt); tt = setTimeout(() => { t.classList.remove('on'); tt = setTimeout(() => { if (!t.classList.contains('on')) t.textContent = ''; }, 400); }, err ? 5200 : 2600);
} // (once faded, its text goes too: an old message is not left on the page to be read later)
// a message about the document just closed does not stay up over the next one
export function clearToast() { clearTimeout(tt); const t = $('#toast'); if (t) { t.classList.remove('on'); t.textContent = ''; } }
export function busy(msg) { $('#busyMsg').textContent = msg || 'Working…'; $('#busy').hidden = !msg; }
export function modal(title, body, actions) { // actions: [{label, value, primary, danger}]
  return new Promise((res) => {
    $('#modalTitle').textContent = title;
    const b = $('#modalBody'); b.innerHTML = ''; if (typeof body === 'string') b.textContent = body; else b.append(body);
    const a = $('#modalActions'); a.innerHTML = '';
    const done = (v) => { $('#modal').hidden = true; document.removeEventListener('keydown', esc); res(v); };
    const esc = (e) => { if (e.key === 'Escape') done(null); };
    for (const x of actions) a.append(el('button', { type: 'button', class: 'btn' + (x.primary ? ' primary' : '') + (x.danger ? ' danger' : ''), text: x.label, ...(x.act ? { 'data-act': x.act } : {}), onclick: () => done(typeof x.value === 'function' ? x.value() : x.value) }));
    $('#modal').hidden = false;
    document.addEventListener('keydown', esc);
    (a.querySelector('.primary') || a.lastChild)?.focus({ preventScroll: true });
  });
}
export async function promptText(title, label, value = '', type = 'text') {
  const inp = el('input', { class: 'field', type, value });
  const wrap = el('div', { class: 'col' }, el('label', { text: label }), inp);
  setTimeout(() => inp.focus({ preventScroll: true }), 30);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#modalActions .primary')?.click(); });
  return modal(title, wrap, [{ label: 'Cancel', value: null }, { label: 'OK', primary: true, value: () => inp.value }]);
}
export function ibtn(name, label, onclick, extra = {}) {
  return el('button', { type: 'button', class: 'btn small', onclick, ...extra, html: icon(name) + `<span>${label}</span>` });
}
export function seg(options, value, onpick) { // options: [[value,label]]
  const s = el('div', { class: 'seg', role: 'group' });
  for (const [v, l] of options) {
    const b = el('button', { type: 'button', text: l, 'aria-pressed': String(v === value) });
    b.addEventListener('click', () => { for (const c of s.children) c.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', 'true'); onpick(v); });
    s.append(b);
  }
  return s;
}
export function check(label, checked, onchange, small) {
  const i = el('input', { type: 'checkbox' }); i.checked = !!checked;
  i.addEventListener('change', () => onchange(i.checked));
  return el('label', { class: 'chk' }, i, el('span', {}, label, small ? el('small', { text: small }) : null));
}
// The system colour picker (iPhone: Grid / Spectrum / Sliders) stays attached to its <input>. If that input is removed
// while the picker is open, Safari's picker keeps sending colours to an element that no longer exists – that is a crash
// on iPhone. So: while a picker is open nothing may rebuild the bar it sits in (pickerOpen / afterPicker), and the
// flood of colours a Spectrum drag sends is applied once per frame.
let openPicker = null;
const afterClose = new Set();
export const pickerOpen = () => !!(openPicker && openPicker.isConnected);
export function afterPicker(fn) { afterClose.add(fn); }
function pickerClosed(ci) {
  if (ci && openPicker !== ci) return;
  openPicker = null;
  const fns = [...afterClose]; afterClose.clear();
  for (const f of fns) { try { f(); } catch (e) { console.error(e); } }
}
document.addEventListener('pointerdown', (e) => { if (openPicker && e.target !== openPicker) pickerClosed(openPicker); }, true);
// Calls fn at most once per frame with the latest value; flush() applies a waiting value straight away.
function perFrame(fn) {
  let v, waiting = false, raf = 0;
  const run = () => { raf = 0; if (!waiting) return; waiting = false; fn(v); };
  return { push(x) { v = x; waiting = true; if (!raf) raf = requestAnimationFrame(run); }, flush() { if (raf) { cancelAnimationFrame(raf); raf = 0; } run(); } };
}
export function swatches(colors, current, onpick, allowNone, custom = true) {
  const g = el('div', { class: 'grp' });
  const set = (v) => { for (const b of g.querySelectorAll('.sw')) b.setAttribute('aria-pressed', String(b.dataset.c === String(v))); };
  if (allowNone) g.append(el('button', { type: 'button', class: 'sw none', 'data-c': 'null', title: 'None', 'aria-label': 'No fill', onclick: () => { set(null); onpick(null); } }));
  for (const c of colors) g.append(el('button', { type: 'button', class: 'sw', 'data-c': c, style: `background:${c}`, title: c, 'aria-label': 'Colour ' + c, onclick: () => { set(c); onpick(c); } }));
  if (custom) {
    const ci = el('input', { type: 'color', class: 'sw', value: current && current.startsWith('#') ? current : '#000000', title: 'Custom colour', 'aria-label': 'Custom colour' });
    const live = perFrame((v) => onpick(v, true)); // (true: the chooser is still open – a colour on the way)
    const opened = () => { openPicker = ci; };
    ci.addEventListener('click', opened); ci.addEventListener('focus', opened);
    ci.addEventListener('input', () => { opened(); set(''); live.push(ci.value); });
    ci.addEventListener('change', () => { live.flush(); onpick(ci.value, 'done'); setTimeout(() => pickerClosed(ci), 0); }); // ('done': the chooser's value settled – on an iPhone this also comes while it is still open, on its sliders or typed numbers, 2.44.6)
    ci.addEventListener('blur', () => { live.flush(); pickerClosed(ci); });
    g.append(ci);
  }
  set(current);
  return g;
}
export function range(label, min, max, step, value, oninput, fmt = (v) => v) {
  const out = el('span', { class: 'info', text: fmt(value) });
  const r = el('input', { type: 'range', min, max, step, value, 'aria-label': label });
  const live = perFrame((v) => oninput(v, false));
  r.addEventListener('input', () => { out.textContent = fmt(+r.value); live.push(+r.value); });
  r.addEventListener('change', () => { live.flush(); oninput(+r.value, true); });
  return el('div', { class: 'grp' }, el('label', { text: label }), r, out);
}

// "Your file is ready" step: the tap on the button gives the share sheet the user gesture iOS requires.
// what the app can truly say after a download: it handed the file to the browser. The browser does not tell the page
// whether the file reached the disk (it can be blocked or dropped), so the message says "sent", not "downloaded" (2.39.7)
export const sentMsg = (name, size) => `Sent to your browser's downloads: ${name}${size != null ? ` (${fmtBytes(size)})` : ''}.`;
export async function deliverFile(bytes, name, mime = 'application/pdf', note = '', { ask = false } = {}) { // ask: always offer it with its own button
  const size = bytes instanceof Blob ? bytes.size : bytes.length;
  // a computer: download straight away while the tap that asked for it still counts. After a long job (a PDF/A copy, a
  // comparison…) the browser may block or quietly drop a download nobody clicked for, so the file is offered with its
  // own Download button instead (2.39.3).
  const fresh = navigator.userActivation ? navigator.userActivation.isActive : false;
  if (!ask && !(isIOS || (isTouch && canShareFiles())) && fresh) { download(bytes, name, mime); toast(sentMsg(name, size)); return 'download'; }
  const body = el('div', {}, el('div', { class: 'ready-name', text: name }), el('div', { class: 'ready-size', text: fmtBytes(size) + (note ? ' · ' + note : '') }),
    el('p', { class: 'ready-tip', text: isIOS ? 'Tap “Save to Files”, then choose “Save to Files” (or Mail, AirDrop…) in the share sheet.' : canShareFiles() && isTouch ? 'Choose where to save or send it.' : 'Click Download to save it.' }));
  const acts = [];
  if (canShareFiles()) acts.push({ label: isIOS ? 'Save to Files…' : 'Save / Share…', primary: isIOS || isTouch, value: () => { shareFile(bytes, name, mime).then(() => toast('Saved.')).catch(e => { if (e.name !== 'AbortError') toast('Sharing failed – try Download.', true); }); return 'share'; } });
  acts.push({ label: 'Download', primary: !canShareFiles() || !isTouch, value: () => { download(bytes, name, mime); toast(sentMsg(name, size)); return 'download'; } });
  acts.unshift({ label: 'Close', value: null });
  return modal('Your file is ready', body, acts);
}

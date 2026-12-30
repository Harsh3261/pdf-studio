// Small UI primitives: sheet, toast, busy overlay, modal, form controls.
import { $, el, isIOS, isTouch, canShareFiles, canShareThis, shareFile, shareMany, download, fmtBytes } from './lib.js?v=3.13.1';
import { icon } from './icons.js?v=3.13.1';

let sheetClose = null, sheetHome = null, sheetFrom = null;
// where the keyboard was before a panel or question opened, to put it back there afterwards (3.14.0); a tool's button may have been drawn anew meanwhile
const typingIn = (n) => !!n && (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) || n.isContentEditable);
const whereFrom = () => { const n = document.activeElement; return n && n !== document.body ? { n, t: n.dataset?.t } : null; };
function backTo(w) { let n = w?.n; if (n && !n.isConnected && w.t) n = document.querySelector(`#toolstrip [data-t="${w.t}"]`); if (n?.isConnected && n.getClientRects().length && !(isTouch && typingIn(n))) n.focus({ preventScroll: true }); }
export function openSheet(title, build, opts = {}) {
  const from = $('#sheet').hidden || !$('#sheet').contains(document.activeElement) ? whereFrom() : sheetFrom;
  closeSheet(true); sheetFrom = from;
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
  body.scrollTop = 0;
  if (!sh.contains(document.activeElement) && !typingIn(document.activeElement)) { const h = $('#sheetTitle'); h.tabIndex = -1; h.focus({ preventScroll: true }); } // (the keyboard and VoiceOver start in the panel, 3.14.0)
  requestAnimationFrame(() => { if (!body.contains(document.activeElement)) body.scrollTop = 0; });
  return body;
}
// Swipe a bottom panel down to put it away (2.46.2): it follows the finger and goes once pulled past 70 px or flicked
// down, else springs back. head(e): where a pull may start (a sheet: its top strip only – fields and sliders below keep
// their own drags). A pull is not a tap: the click after it is swallowed.
export function swipeToClose(panel, close, head = () => true) {
  let y0 = 0, x0 = 0, t0 = 0, dy = 0, on = false, live = false, id = null;
  panel.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || window.innerWidth >= 900 || !head(e)) return;
    on = true; live = false; id = e.pointerId; y0 = e.clientY; x0 = e.clientX; t0 = performance.now(); dy = 0;
  });
  panel.addEventListener('pointermove', (e) => {
    if (!on || e.pointerId !== id) return;
    const ddy = e.clientY - y0, ddx = e.clientX - x0;
    if (!live) { if (Math.abs(ddy) < 10) return; if (ddy < 0 || Math.abs(ddx) > Math.abs(ddy) || panel.scrollTop > 0) { on = false; return; } live = true; panel.style.transition = 'none'; try { panel.setPointerCapture(id); } catch { } }
    dy = Math.max(0, ddy); panel.style.transform = `translateY(${dy}px)`; e.preventDefault();
  });
  const end = (e) => {
    if (!on || (e && e.pointerId !== id)) return; on = false; if (!live) return;
    const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
    panel.style.transition = 'transform .18s ease-out';
    if (dy > 70 || fast) { panel.style.transform = `translateY(${panel.offsetHeight}px)`; setTimeout(() => { close(); panel.style.transition = ''; panel.style.transform = ''; }, 170); }
    else { panel.style.transform = ''; setTimeout(() => { panel.style.transition = ''; }, 200); }
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); }; panel.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => panel.removeEventListener('click', eat, { capture: true }), 400);
  };
  panel.addEventListener('pointerup', end); panel.addEventListener('pointercancel', end);
}
export function closeSheet(silent) {
  const sh = $('#sheet'); if (sh.hidden) return;
  sh.hidden = true; document.body.classList.remove('sheet-open');
  if (sh.classList.contains('over')) { sh.classList.remove('over'); if (sheetHome) sheetHome[0].insertBefore(sh, sheetHome[1]); }
  const f = sheetClose, from = sheetFrom; sheetClose = null; sheetFrom = null;
  if (document.activeElement && sh.contains(document.activeElement)) { document.activeElement.blur(); if (!silent) backTo(from); }
  if (f) f(silent);
}
export const sheetOpen = (kind) => !$('#sheet').hidden && (!kind || $('#sheet').dataset.kind === kind);

let tt;
// A double tap on Delete deleted two pages (3.3.1): the second tap fell on the next page, or on the next row's own Delete. A second tap
// at the same place within half a second is the same tap – for what takes away or adds a page, item or file, not for typing, zoom or arrows.
const once = (b) => b.matches('.danger') || /(^|-)(del|delete|remove|discard)(-|$)/.test(b.dataset.act || '') || /^(Delete|Remove|Discard|Duplicate|Blank page|Insert blank)\b/i.test((b.getAttribute('aria-label') || b.textContent || '').trim());
let lastOnce = null;
addEventListener('click', (e) => {
  if (!e.isTrusted) return; const b = e.target.closest?.('button'); if (!b || !once(b)) return;
  const t = performance.now(), x = e.clientX, y = e.clientY;
  if (lastOnce && t - lastOnce.t < 500 && Math.hypot(x - lastOnce.x, y - lastOnce.y) < 40) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  lastOnce = { t, x, y };
}, true);
let toastSeen = Infinity; const hideToast = () => { const t = $('#toast'); clearTimeout(tt); toastSeen = Infinity; t.classList.remove('on'); tt = setTimeout(() => { if (!t.classList.contains('on')) t.textContent = ''; }, 400); };
addEventListener('pointerdown', () => { if (performance.now() > toastSeen) hideToast(); }, true); // (a long message stays to be read, but gives way as soon as the work goes on, 3.14.0)
export function toast(msg, err, small) { // (small, 3.10.0: a word in passing, one line above the bar)
  const t = $('#toast'); t.setAttribute('aria-live', err ? 'assertive' : 'polite'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.toggle('small', !!small && !err); t.classList.add('on');
  const least = err ? 5200 : 2600; clearTimeout(tt); tt = setTimeout(hideToast, Math.min(16000, Math.max(least, 1200 + String(msg).length * 60))); toastSeen = performance.now() + least;
} // (once faded, its text goes too: an old message is not left on the page to be read later)
// a message about the document just closed does not stay up over the next one
export function clearToast() { clearTimeout(tt); const t = $('#toast'); if (t) { t.classList.remove('on'); t.textContent = ''; } }
// a warning that must not be missed – a broken signature, words left after a redaction – stays until it is closed (3.14.0)
export function notice(msg) {
  let box = $('#notices'); if (!box) { box = el('div', { id: 'notices', role: 'alert' }); document.body.append(box); }
  if ([...box.children].some(n => n.firstChild.textContent === msg)) return;
  const n = el('div', { class: 'notice' }, el('span', { text: msg }), el('button', { type: 'button', class: 'ib', 'aria-label': 'Close this message', html: icon('close'), onclick: () => { n.remove(); if (!box.children.length) box.remove(); } }));
  box.append(n);
}
// A long job (2.46.9) – a Word or Excel file of a long PDF, saving, pictures of every page – can be stopped: stoppable()
// shows Stop on the busy card; once tapped, the job's next progress report (busy(…)) throws Stopped, which ends it at
// its next page. busy(null) ends the job.
export class Stopped extends Error { constructor() { super('Stopped'); this.name = 'Stopped'; } }
let job = null;
export function stoppable(msg, onStop) {
  job = { stopped: false }; const me = job, b = $('#busyStop');
  b.hidden = false; b.disabled = false; b.textContent = 'Stop';
  const stopNow = () => { if (job !== me) return; me.stopped = true; onStop?.(); b.disabled = true; b.textContent = 'Stopping…'; $('#busyMsg').textContent = 'Stopping…'; };
  b.onclick = stopNow;
  const onKey = (e) => { if (e.key === 'Escape' && job === me) { e.preventDefault(); stopNow(); } };
  me._cleanup = () => document.removeEventListener('keydown', onKey);
  document.addEventListener('keydown', onKey);
  busy(msg);
  return me;
}
export const isStopped = (e) => e?.name === 'Stopped';
export function busy(msg, part = null) { // (part: how much of a counted job is done, 0..1 – a thin bar under the words, 3.12.0)
  if (msg && job?.stopped) throw new Stopped();
  if (!msg) { job?._cleanup?.(); job = null; const b = $('#busyStop'); if (b) b.hidden = true; }
  if (!(msg && job?.stopped)) $('#busyMsg').textContent = msg || 'Working…';
  const bar = $('#busyBar'); if (bar) { bar.hidden = part == null || !msg; bar.firstElementChild.style.transform = `scaleX(${Math.max(0.02, Math.min(1, part || 0))})`; }
  $('#busy').hidden = !msg;
}
let modalDone = null;
export const modalOpen = () => !$('#modal').hidden;
export const cancelModal = () => modalDone?.(null);
// Tab goes round inside a question or the search, never to the page behind it
export function keepTab(e, box) {
  if (e.key !== 'Tab') return; const f = [...box.querySelectorAll('button, input, select, textarea, summary, a[href], [tabindex]')].filter(n => !n.disabled && n.tabIndex >= 0 && n.getClientRects().length); if (!f.length) return;
  const i = f.indexOf(document.activeElement); if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
}
export function modal(title, body, actions, opts = {}) { // actions: [{label, value, primary, danger}]
  return new Promise((res) => {
    const from = whereFrom();
    const m = $('#modal'), card = m.querySelector('.modal-card');
    card.setAttribute('role', opts.role || 'alertdialog');
    card.setAttribute('aria-labelledby', 'modalTitle');
    $('#modalTitle').textContent = title;
    const b = $('#modalBody'); b.innerHTML = ''; if (typeof body === 'string') b.textContent = body; else b.append(body);
    const a = $('#modalActions'); a.innerHTML = '';
    const done = (v) => { const own = m.contains(document.activeElement) || document.activeElement === document.body; m.hidden = true; if (modalDone === done) modalDone = null; document.removeEventListener('keydown', esc); m.removeEventListener('click', bg); if (own) backTo(from); res(v); };
    modalDone = done;
    const esc = (e) => { if (e.key === 'Escape') done(null); else keepTab(e, card); };
    const bg = (e) => { if (e.target === m && actions.some(x => x.value === null || x.value === false)) done(null); };
    for (const x of actions) a.append(el('button', { type: 'button', class: 'btn' + (x.primary ? ' primary' : '') + (x.danger ? ' danger' : ''), text: x.label, ...(x.act ? { 'data-act': x.act } : {}), onclick: () => done(typeof x.value === 'function' ? x.value() : x.value) }));
    m.hidden = false;
    document.addEventListener('keydown', esc);
    m.addEventListener('click', bg);
    (a.querySelector('.primary') || a.lastChild)?.focus({ preventScroll: true });
  });
}
export async function promptText(title, label, value = '', type = 'text', wrong = '') { // (wrong: what was not right with the last answer, under the box)
  const inp = el('input', { class: 'field', type, value, id: 'askText', ...(wrong ? { 'aria-invalid': 'true', 'aria-describedby': 'askWrong' } : {}) });
  const wrap = el('div', { class: 'col' }, el('label', { for: 'askText', text: label }), inp, wrong ? el('p', { class: 'ask-wrong', id: 'askWrong', role: 'alert', text: wrong }) : null);
  setTimeout(() => { inp.focus({ preventScroll: true }); if (type !== 'password') inp.select?.(); }, 30);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#modalActions .primary')?.click(); } }); // (prevented: the same press went on to the button that gets the keyboard back, and asked again, 3.14.0)
  return modal(title, wrap, [{ label: 'Cancel', value: null }, { label: 'OK', primary: true, value: () => inp.value }], { role: 'dialog' });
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
// a color said in words, for VoiceOver and the tip (3.14.0; it read out “#e5383b”)
export function colorName(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2; if (!(d >= 0)) return hex;
  if (d < 0.14) return l > 0.95 ? 'White' : l < 0.15 ? 'Black' : l > 0.7 ? 'Light gray' : l < 0.35 ? 'Dark gray' : 'Gray';
  const h = 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4), n = h < 12 || h >= 345 ? 'red' : h < 42 ? (l < 0.42 ? 'brown' : 'orange') : h < 68 ? (l < 0.3 ? 'brown' : 'yellow') : h < 165 ? 'green' : h < 192 ? 'teal' : h < 255 ? 'blue' : h < 290 ? 'violet' : 'pink', t = l > 0.72 ? 'light ' + n : l < 0.3 && n !== 'brown' ? 'dark ' + n : n;
  return t[0].toUpperCase() + t.slice(1);
}
export function swatches(colors, current, onpick, allowNone, custom = true) {
  const g = el('div', { class: 'grp' });
  const set = (v) => { for (const b of g.querySelectorAll('.sw')) b.setAttribute('aria-pressed', String(b.dataset.c === String(v))); };
  if (allowNone) g.append(el('button', { type: 'button', class: 'sw none', 'data-c': 'null', title: 'None', 'aria-label': 'No fill', onclick: () => { set(null); onpick(null); } }));
  for (const c of colors) g.append(el('button', { type: 'button', class: 'sw', 'data-c': c, style: `background:${c}`, title: colorName(c), 'aria-label': colorName(c), onclick: () => { set(c); onpick(c); } }));
  if (custom) {
    const ci = el('input', { type: 'color', class: 'sw', value: current && current.startsWith('#') ? current : '#000000', title: 'Custom color', 'aria-label': 'Custom color' });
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
export async function deliverFile(bytes, name, mime = 'application/pdf', note = '', { ask = false, files = null, what = 'files' } = {}) { // files: what the ZIP holds, also offered one by one on a phone
  // ask: always offer it with its own button
  const size = bytes instanceof Blob ? bytes.size : bytes.length;
  // a computer: download straight away while the tap that asked for it still counts. After a long job (a PDF/A copy, a
  // comparison…) the browser may block or quietly drop a download nobody clicked for, so the file is offered with its
  // own Download button instead (2.39.3).
  const fresh = navigator.userActivation ? navigator.userActivation.isActive : false;
  if (!ask && !(isIOS || (isTouch && canShareFiles())) && fresh) { download(bytes, name, mime); toast(sentMsg(name, size)); return 'download'; }
  const many = files && isTouch ? shareMany(files, files[0].mime || 'application/pdf') : null, shares = canShareThis(bytes, name, mime);
  const body = el('div', {}, el('div', { class: 'ready-name', text: many ? `${files.length} ${what}` : name }), el('div', { class: 'ready-size', text: fmtBytes(size) + (note && !many ? ' · ' + note : '') }),
    el('p', { class: 'ready-tip', text: many ? `“Save” puts the separate ${what} in the folder you pick. “One ZIP” packs them into a single file${isIOS ? ' – open it once: each tap in Files unpacks another copy' : ''}.` : isIOS ? 'Tap “Save to Files”, then choose “Save to Files” (or Mail, AirDrop…) in the share sheet.' : shares && isTouch ? 'Choose where to save or send it.' : 'Click Download to save it.' }));
  const acts = [];
  const sent = (p) => p.then(() => toast('Saved.')).catch(e => { if (e.name !== 'AbortError') toast('Sharing failed – try Download.', true); });
  if (many) {
    acts.push({ label: 'One ZIP', value: () => { if (shares) sent(shareFile(bytes, name, mime)); else { download(bytes, name, mime); toast(sentMsg(name, size)); } return 'zip'; } });
    acts.push({ label: `Save ${files.length} ${what}…`, primary: true, value: () => { sent(many()); return 'share'; } });
  } else {
    if (shares) acts.push({ label: isIOS ? 'Save to Files…' : 'Save / Share…', primary: isIOS || isTouch, value: () => { sent(shareFile(bytes, name, mime)); return 'share'; } });
    acts.push({ label: 'Download', primary: !shares || !isTouch, value: () => { download(bytes, name, mime); toast(sentMsg(name, size)); return 'download'; } });
  }
  acts.unshift({ label: 'Close', value: null });
  return modal(many ? 'Your files are ready' : 'Your file is ready', body, acts);
}

// Live camera scan (Adobe Scan-style), all on the device. The camera shows live; the page's outline is traced on the
// video several times a second; when the page holds still it is captured on its own, straightened and cleaned, and the
// camera waits for the next page (a page that changed, or one brought back after the view lost it). Shutter, Auto on/off
// and Retake work by hand; the phone's own camera app and the photo library stay one tap away.
import { $, el, svgEl, isIOS, freeCanvas } from './lib.js?v=3.12.0';
import { S, emit, historyAssets } from './state.js?v=3.12.0';
import { toast } from './ui.js?v=3.12.0';
import { cornerEditor, quadArea, convex } from './corners.js?v=3.12.0';
import { icon } from './icons.js?v=3.12.0';
import { showEmpty, updateChrome } from './app.js?v=3.12.0';
import { scrollToPage } from './viewer.js?v=3.12.0';
import { blurOf, detectQuad, detectCard, MIN_CARD, refineQuad, refineCard, orderQuad, outSize, warp, straighten, pushScanPage, prefs, MODES, enhance, sharpness, lightOf, lookControls, turnImage, rememberLook, loupe, OUT_SIDE, addScanned, scanKind, cleanAdj, editEdges, applyEdges, kindControls, spreadQuad, readScans, reapplyFilterToPages, SCAN_QUALITIES, scanQuality } from './scan.js?v=3.12.0';
import * as Ocr from './ocr.js?v=3.12.0';

const DETECT = 400;     // long side (px) of the frame copy the outline is traced on
const STILL_MS = 900;   // the page must hold still this long before an automatic capture
const STILL_TOL = 0.02; // …moving no corner more than this share of the frame diagonal
const MIN_AREA = 0.1;   // the page must fill at least this share of the frame
const SAME = 0.86;      // pages whose thumbnails correlate above this are "the same page" (no second automatic capture)
// capture checks (2.39): an automatic capture waits for a page that is in focus, lit, free of glare and big enough to
// read; if the problem stays while the page is held still this long, it is taken anyway, with a warning
const SMALL_AREA = 0.18, DARK = 55, GLARE = 0.005, OVER = 0.5, BLUR = 0.32, GIVE_UP = 3;

export const liveOpen = () => !!cam;
export const liveSupported = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false;
let cam = null;
export function liveState() { // for the tests
  if (!cam) return null;
  return { zoom: cam.zoom, zoomHw: !!cam.zoomHw, burst: cam.lastBurst || null, still: !!cam.lastStill, lastQuad: cam.lastQuad, shown: cam.shown, raw: cam.raw, vw: cam.vw, vh: cam.vh, count: cam.pages.length, auto: cam.auto, cost: Math.round(cam.cost), sharp: cam.sharp, prob: cam.prob?.msg || null, hint: cam.hintEl.textContent, last: cam.lastQuad, error: cam.error || null, running: !!cam.stream, reviewing: !!cam.pending, review: cam.review, photo: cam.photo };
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const maxMove = (p, q) => Math.max(...p.map((c, i) => dist(c, q[i])));
// a small, light-independent fingerprint of what is on the page (32×40, mean 0 / spread 1) to tell pages apart
function signature(img, q) {
  const w = warp(img, q, 32, 40), d = w.data, g = new Float32Array(32 * 40);
  let m = 0; for (let i = 0, j = 0; j < g.length; i += 4, j++) { g[j] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; m += g[j]; }
  m /= g.length; let v = 0; for (let j = 0; j < g.length; j++) { g[j] -= m; v += g[j] * g[j]; }
  const sd = Math.sqrt(v / g.length); if (sd > 1e-3) for (let j = 0; j < g.length; j++) g[j] /= sd;
  return { g, sd, m };
}
function samePage(a, b) {
  if (!a || !b) return false;
  if (a.sd < 4 && b.sd < 4) return Math.abs(a.m - b.m) < 12; // both nearly blank: compare brightness only
  let c = 0; for (let j = 0; j < a.g.length; j++) c += a.g[j] * b.g[j]; return c / a.g.length > SAME;
}

// "Check each page": after a capture the camera pauses on the straightened page – Retake, Keep & next, or Done.
const reviewPref = () => { try { return localStorage.getItem('pdfstudio.camReview') !== '0'; } catch { return true; } };
export async function openLive(opts = {}) {
  if (cam) return;
  const photo = !!opts.photo;
  const root = el('div', { id: 'cam', class: 'cam', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Scan with the camera' });
  const video = el('video', { class: 'cam-video', autoplay: '', muted: '', playsinline: '' }); video.muted = true; video.playsInline = true;
  const svg = svgEl('svg', { class: 'cam-ovl', preserveAspectRatio: 'xMidYMid meet', viewBox: '0 0 100 100' });
  const poly = svgEl('polygon', { class: 'cam-poly', points: '' }, svg);
  const dots = [0, 1, 2, 3].map(() => svgEl('circle', { class: 'cam-dot', r: 0 }, svg));
  const hintEl = el('div', { class: 'cam-hint', role: 'status', 'aria-live': 'polite', text: 'Starting the camera…' });
  const ring = svgEl('svg', { class: 'cam-ring', viewBox: '0 0 80 80', 'aria-hidden': 'true' });
  svgEl('circle', { cx: 40, cy: 40, r: 36, class: 'cam-ring-bg' }, ring); const arc = svgEl('circle', { cx: 40, cy: 40, r: 36, class: 'cam-ring-fg', 'stroke-dasharray': '0 999' }, ring);
  const shot = el('button', { type: 'button', class: 'cam-shot', 'data-act': 'cam-shot', 'aria-label': 'Capture this page' }, ring, el('span', { class: 'cam-shot-in' }));
  const autoB = el('button', { type: 'button', class: 'cam-pill', 'data-act': 'cam-auto', 'aria-pressed': 'true', title: 'Auto capture', html: `<span class="cam-pill-dot"></span><span>Auto</span>` });
  const thumb = el('button', { type: 'button', class: 'cam-thumb empty', 'data-act': 'cam-done-thumb', 'aria-label': 'See the pages taken' }, el('img', { alt: '' }), el('span', { class: 'cam-count', text: '0' }));
  const strip = el('div', { class: 'cam-strip', role: 'group', 'aria-label': 'Pages taken', hidden: '' }); // (3.1.4: small pictures of the pages taken – a tap shows one large)
  const doneB = el('button', { type: 'button', class: 'cam-done', 'data-act': 'cam-done', text: 'Done' });
  const retake = el('button', { type: 'button', class: 'cam-chip', 'data-act': 'cam-retake', hidden: '', html: icon('undo') + '<span>Retake</span>' });
  const modeLabel = (k) => (MODES.find(([m]) => m === k)?.[1] || 'Auto').replace(' (white page)', '');
  const filterDrawer = el('div', { class: 'cam-modes cam-drawer', role: 'group', 'aria-label': 'Clean-up', hidden: '' }, ...MODES.map(([k, l]) => el('button', { type: 'button', class: 'cam-chip', 'data-mode': k, 'aria-pressed': String(prefs.mode === k), text: l.replace(' (white page)', ''), onclick: () => { prefs.mode = k; rememberLook(); for (const b of filterDrawer.children) b.setAttribute('aria-pressed', String(b.dataset.mode === k)); filterBtn.querySelector('span').textContent = modeLabel(k); filterDrawer.hidden = true; filterBtn.setAttribute('aria-expanded', 'false'); } })));
  const filterBtn = el('button', { type: 'button', class: 'cam-zchip cam-filter-btn', 'data-act': 'cam-filter-toggle', 'aria-expanded': 'false', html: icon('scan') + `<span>${modeLabel(prefs.mode)}</span>`, onclick: () => { const open = filterDrawer.hidden; filterDrawer.hidden = !open; filterBtn.setAttribute('aria-expanded', String(open)); } });
  const errBox = el('div', { class: 'cam-err', hidden: '' });
  const reviewB = el('button', { type: 'button', class: 'cam-pill', 'data-act': 'cam-review', 'aria-pressed': String(reviewPref()), title: 'Review each page after capture', text: reviewPref() ? 'Review' : 'Quick' });
  const gridEl = el('div', { class: 'cam-grid', hidden: '', 'aria-hidden': 'true' });
  const gridB = el('button', { type: 'button', class: 'cam-pill', 'data-act': 'cam-grid', 'aria-pressed': 'false', title: 'Alignment grid', text: 'Grid', onclick: () => { const on = gridEl.hidden; gridEl.hidden = !on; gridB.setAttribute('aria-pressed', String(on)); } });
  // subtle framing brackets shown while searching for a page
  const reticle = el('div', { class: 'cam-reticle', 'aria-hidden': 'true' }, el('span'), el('span'), el('span'), el('span'));
  // zoom (2.43.8): pinch the picture, or 1× 2× 3×; the camera's own zoom where it has one (sharp), else the view
  const zoomRow = el('div', { class: 'cam-zoom', role: 'group', 'aria-label': 'Zoom' }, ...[1, 2, 3].map(z => el('button', { type: 'button', class: 'cam-zchip', 'data-zoom': z, 'aria-pressed': String(z === 1), text: z + '×', onclick: () => setZoom(z, true) })));
  // the phone's light (2.44.2): Auto turns it on when the page is too dark, On keeps it on, Off never – shown only where
  // the camera has a light the page may use (an iPhone from iOS 17.4, most Android phones); the choice is remembered
  const flashB = el('button', { type: 'button', class: 'cam-zchip cam-flash', 'data-act': 'cam-flash', hidden: '', 'aria-label': 'Light', text: '' });
  const stage = el('div', { class: 'cam-stage' }, el('div', { class: 'cam-zoomer' }, video, svg), gridEl, photo ? null : reticle);
  const photosBtn = el('button', { type: 'button', class: 'cam-icon cam-sub-btn', 'data-act': 'cam-photos', 'aria-label': 'Import from Photos', title: 'Photos', html: icon('image') });
  const nativeBtn = el('button', { type: 'button', class: 'cam-icon cam-sub-btn', 'data-act': 'cam-native', 'aria-label': 'Use phone camera', title: 'Phone camera', html: icon('scan') });
  root.append(
    stage,
    el('div', { class: 'cam-top' },
      el('button', { type: 'button', class: 'cam-icon', 'data-act': 'cam-close', 'aria-label': 'Close the camera', html: icon('close') }),
      el('div', { class: 'cam-title', text: photo ? 'Photo' : 'Scan' }),
      el('div', { class: 'cam-top-acts' }, flashB, photo ? null : gridB, photo ? null : reviewB, photo ? null : autoB)),
    hintEl, errBox,
    el('div', { class: 'cam-bottom' },
      strip,
      photo ? null : filterDrawer,
      el('div', { class: 'cam-row cam-zoomrow' }, zoomRow, photo ? null : filterBtn, retake),
      photo ? null : el('div', { class: 'cam-row cam-kindrow' }, kindControls((k) => cam?.hint(k === 'book' ? 'Book: both facing pages in the frame – they become two pages' : k === 'id' ? 'ID card: the front first, then the back – both on one page, true size' : 'Document: one page per photo', 3000))),
      el('div', { class: 'cam-row cam-main' },
        el('div', { class: 'cam-side cam-side-l' }, photosBtn, nativeBtn),
        shot,
        el('div', { class: 'cam-side cam-side-r' }, thumb, doneB))));
  document.body.append(root);
  cam = { root, video, svg, poly, dots, hintEl, arc, shot, autoB, thumb, strip, doneB, retake, errBox, auto: !photo, photo, review: photo || reviewPref(), pending: null, pages: [], hist: [], shown: null, raw: null, cost: 0, lastSig: null, lastQuad: null, busy: false, timer: 0, vw: 0, vh: 0 };
  if (photo) { root.classList.add('photo'); shot.setAttribute('aria-label', 'Take the photo'); retake.remove(); }
  const c = cam;
  // (hold: a message to be read – what Book / ID card mean – stays a few seconds before the live status takes over, 2.45.6)
  // (2.45.6) a message about something done (a tap, a page added, Book chosen) stays readable a moment; the camera's
  // own running status (hold still, move back…) waits for it instead of replacing it at once
  const hint = (t, hold = 1800) => { c.hintHold = t ? performance.now() + hold : 0; if (c.hintEl.textContent !== t) c.hintEl.textContent = t; };
  c.hint = hint;
  c.status = (t) => { if (performance.now() < (c.hintHold || 0)) return; if (c.hintEl.textContent !== t) c.hintEl.textContent = t; };
  shot.onclick = () => capture('hand');
  flashB.onclick = () => { const order = ['auto', 'on', 'off'], m = order[(order.indexOf(flashPref()) + 1) % 3]; try { localStorage.setItem(FLASH_KEY, m); } catch { } showFlash(); setTorch(m === 'on', m === 'on' ? 'Light on' : m === 'off' ? 'Light off' : 'Light: turns on by itself when the page is too dark'); };
  autoB.onclick = () => { c.auto = !c.auto; autoB.setAttribute('aria-pressed', String(c.auto)); autoB.querySelector('span:last-child').textContent = c.auto ? 'Auto' : 'Manual'; c.hist = []; c.hintHold = 0; c.hint(c.auto ? 'Auto capture on — hold over a page' : 'Manual capture — tap the shutter', 1600); };
  retake.onclick = () => retakeLast();
  reviewB.onclick = () => { c.review = !c.review; try { localStorage.setItem('pdfstudio.camReview', c.review ? '1' : '0'); } catch { } reviewB.setAttribute('aria-pressed', String(c.review)); reviewB.textContent = c.review ? 'Review' : 'Quick'; c.hint(c.review ? 'Review on — check each page after capture' : 'Quick scan — pages added automatically', 1600); };
  // (Done, or the cross, while a page was still being straightened: that page was lost, and nothing said so, 3.13.0. With Review on, its check opens instead)
  const finishing = () => c.busy && c.taking && (c.hint('Finishing this page…', 6000), c.taking.catch(() => { })), leave = async () => { const f = finishing(); if (f) { await f; if (cam !== c || c.pending) return; } closeLive(); };
  doneB.onclick = leave; thumb.onclick = () => { if (c.pages.length) openView(c.pages.length - 1); };
  c.zoom = 1;
  { const pts = new Map(); let pin = null, tapStart = null;
    stage.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) tapStart = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      else tapStart = null;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pin = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: c.zoom }; }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (tapStart && tapStart.id === e.pointerId && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 12) tapStart.moved = true;
      if (pin && pts.size >= 2) { const [a, b] = [...pts.values()]; setZoom(pin.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(1, pin.d)); }
    });
    const up = (e) => {
      const wasTap = tapStart && tapStart.id === e.pointerId && !tapStart.moved && !pin && pts.size === 1 && (performance.now() - tapStart.t < 400);
      pts.delete(e.pointerId); if (pts.size < 2) pin = null;
      if (wasTap && !c.pending && !c.trayBox && c.stream) tapToFocus(e.clientX, e.clientY, stage);
      if (!pts.size) tapStart = null;
    };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(c.zoom * Math.exp(-e.deltaY / 300)); }, { passive: false }); }
  root.querySelector('[data-act="cam-close"]').onclick = leave;
  photosBtn.onclick = () => { if (finishing()) return; closeLive(true); $('#fileScanPick').click(); };
  nativeBtn.onclick = () => { if (finishing()) return; closeLive(true); $('#fileScan').click(); };
  c.onKey = (e) => {
    if (c.trayBox) { if (e.key === 'Escape') { e.preventDefault(); closeSessionTray(); } return; }
    if (c.reviewBox?.classList.contains('adjusting')) { if (e.key === 'Escape') { e.preventDefault(); c.reviewBox.querySelector('[data-act="cam-adjust-cancel"]')?.click(); } return; }
    if (c.pending) { if (e.key === 'Escape') { e.preventDefault(); reviewAct('retake'); } else if (e.key === 'Enter' && !e.target.closest?.('button')) { e.preventDefault(); reviewAct('keep'); } return; }
    if (e.key === 'Escape') { e.preventDefault(); leave(); } else if ((e.key === ' ' || e.key === 'Enter') && e.target === document.body) { e.preventDefault(); capture('hand'); } };
  document.addEventListener('keydown', c.onKey);
  c.onVis = () => { if (!cam) return; if (document.hidden) stopStream(); else if (!c.stream && !c.error) startStream(); }; // the phone takes the camera away in the background
  document.addEventListener('visibilitychange', c.onVis);
  shot.focus({ preventScroll: true });
  await startStream();
}

async function startStream() {
  const c = cam; if (!c) return; const me = c.start = (c.start || 0) + 1, old = () => cam !== c || c.start !== me || document.hidden; // (one start at a time: put aside, closed or begun again meanwhile, its camera is let go – it stayed on for ever, 3.13.0)
  c.error = null; c.errBox.hidden = true; delete c.root.dataset.mode; c.hint('Starting the camera…');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    if (old()) { stream.getTracks().forEach(t => t.stop()); return; }
    c.stream = stream; c.video.srcObject = stream;
    const from = Date.now(); stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (cam !== c || c.stream !== stream) return; stopStream(); if (document.hidden) return; if (Date.now() - from > 1500) startStream(); else showError({ name: 'NotReadableError' }); }); // (a call or another app took the camera: begun again, or said so – the picture stood black, 3.13.0)
    try { const zc = stream.getVideoTracks()[0].getCapabilities?.().zoom; c.zoomHw = zc && zc.max > (zc.min || 1) ? { min: Math.max(1, zc.min || 1), max: Math.min(zc.max, 10) } : null; } catch { c.zoomHw = null; }
    c.zoom = 1; applyZoomView(1);
    try { c.torchOk = !!stream.getVideoTracks()[0].getCapabilities?.().torch; } catch { c.torchOk = false; }
    c.torchOn = false; c.darkSince = 0; c.ic = null; c.photoCaps = undefined; c.noStill = false; c.stillFails = 0; showFlash(); if (c.torchOk && flashPref() === 'on') setTorch(true);
    // keep focusing as the page moves, where the camera lets a page choose (Android; an iPhone focuses by itself)
    try { const tr = stream.getVideoTracks()[0], cap = tr.getCapabilities?.(); if (cap?.focusMode?.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { }
    await c.video.play().catch(() => { });
    const t0 = Date.now(); while (!c.video.videoWidth && !old() && Date.now() - t0 < 6000) await new Promise(r => setTimeout(r, 50));
    if (old()) return;
    if (!c.video.videoWidth) throw Object.assign(new Error('The camera sent no picture.'), { name: 'NotReadableError' });
    c.hint('Point at a page'); c.hist = []; schedule(0);
  } catch (e) { if (!old()) showError(e); }
}
function stopStream() {
  const c = cam; if (!c) return; c.start = (c.start || 0) + 1;
  clearTimeout(c.timer); c.timer = 0;
  if (c.stream) for (const t of c.stream.getTracks()) t.stop();
  c.stream = null; c.video.srcObject = null; c.torchOn = false;
}
function showError(e) {
  const c = cam; if (!c) return; stopStream();
  const n = e?.name || '';
  const msg = n === 'NotAllowedError' || n === 'SecurityError'
    ? (isIOS ? 'Camera access is off for this site. In Safari tap aA → Website Settings → Camera → Allow, then Try again.' : 'Camera access is blocked for this site. Allow the camera in the browser’s site settings, then Try again.')
    : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No camera was found on this device.'
      : n === 'NotReadableError' || n === 'AbortError' ? 'The camera is busy – another app may be using it. Close that app, then Try again.'
        : 'The camera could not start' + (e?.message ? ` (${e.message})` : '') + '.';
  c.error = msg; c.hint('');
  c.errBox.replaceChildren(el('p', { text: msg }), el('p', { class: 'muted', text: 'You can still take a photo with the phone camera or pick one from Photos – the page edges are found the same way.' }),
    el('div', { class: 'cam-row' },
      el('button', { type: 'button', class: 'btn primary', 'data-act': 'cam-retry', text: 'Try again', onclick: () => startStream() }),
      el('button', { type: 'button', class: 'btn', 'data-act': 'cam-native2', text: 'Phone camera', onclick: () => { closeLive(true); $('#fileScan').click(); } }),
      el('button', { type: 'button', class: 'btn', 'data-act': 'cam-photos2', text: 'Photos', onclick: () => { closeLive(true); $('#fileScanPick').click(); } })));
  c.errBox.hidden = false; c.root.dataset.mode = 'error'; // only the message and its choices: no shutter or duplicate buttons without a camera
  c.errBox.querySelector('[data-act="cam-retry"]').focus({ preventScroll: true });
}
export function closeLive(goOn) { // goOn: the next photo comes from Photos or the phone's camera – a card's front waits for its back
  const c = cam; if (!c) return;
  stopStream(); cam = null;
  if (c.pending?.url) URL.revokeObjectURL(c.pending.url); dropSrc(c.pending); c.pending = null;
  document.removeEventListener('keydown', c.onKey); document.removeEventListener('visibilitychange', c.onVis);
  freeCanvas(c.det); freeCanvas(c.seen); freeCanvas(c.big); freeCanvas(c.shc);
  c.root.querySelector('[data-act="cam-adjust-cancel"]')?.click(); // (the corner editor puts away its magnifier and keys itself, 3.13.0)
  c.root.remove();
  // an ID card's front with no back taken: added on its own, and said so (not lost)
  if (scanKind.front && !c.photo && goOn !== true) { const f = scanKind.front, frame = scanKind.frame; scanKind.front = scanKind.frame = null; pushScanPage(f, prefs.mode, prefs.contrast, prefs.sharpen, { scroll: false, frame }).then(() => toast('The card’s front was added as a page on its own – no back was taken.')).catch(e => toast('The card’s front could not be added: ' + (e.message || e), true)); }
  const n = c.pages.length;
  if (n && !c.photo) setTimeout(() => readScans(), 900); // (the scanned pages' words read in the background, 2.45.0)
  if (n) { setTimeout(() => scrollToPage(S.pages.findIndex(e => e.key === c.pages[0].key)), 60); toast(`${n} page${n > 1 ? 's' : ''} scanned into ${S.fileName || 'the PDF'}. Save when you’re ready.`); setTimeout(() => Ocr.offerAfterScan(c.pages.map(p => p.key)), 400); }
}

const schedule = (ms) => { if (!cam) return; clearTimeout(cam.timer); cam.timer = setTimeout(tick, ms ?? Math.max(70, cam.cost * 1.5)); };
// zoom: the camera's own (a sharper picture of a small page or far text) where it has one, else the view enlarged –
// the whole picture is still read for the page's corners, so nothing is lost
async function setZoom(z, say) {
  const c = cam; if (!c?.stream) return;
  const hw = c.zoomHw, max = hw ? hw.max : 4; z = Math.min(max, Math.max(1, Math.round(z * 20) / 20));
  if (Math.abs(z - c.zoom) < 0.02 && !say) return;
  c.zoom = z;
  if (hw) { try { await c.stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: Math.max(hw.min, z), ...(c.torchOn ? { torch: true } : {}) }] }); applyZoomView(1); } catch { c.zoomHw = null; applyZoomView(z); } }
  else applyZoomView(z);
  c.hist = []; // (the picture changed: hold still again)
  for (const b of c.root.querySelectorAll('[data-zoom]')) b.setAttribute('aria-pressed', String(Math.abs(+b.dataset.zoom - z) < 0.06));
  c.root.querySelector('.cam-zoom')?.setAttribute('data-level', z.toFixed(1) + '×');
  if (say && !c.zoomHw && z > 1 && !c.zoomSaid) { c.zoomSaid = true; toast('This camera has no zoom of its own: the view is enlarged – the page is still captured at full size.'); }
}
function applyZoomView(z) { const zr = cam?.root.querySelector('.cam-zoomer'); if (zr) zr.style.transform = z > 1.001 ? `scale(${z})` : ''; }
// a picture at another size (the check shows the page at twice its size for black & white)
function scaleTo(img, w, h) { const a = document.createElement('canvas'); a.width = img.width; a.height = img.height; a.getContext('2d').putImageData(img, 0, 0); const b = document.createElement('canvas'); b.width = w; b.height = h; const g = b.getContext('2d'); g.drawImage(a, 0, 0, w, h); const out = g.getImageData(0, 0, w, h); freeCanvas(a); freeCanvas(b); return out; }
// a short burst: a few frames in a row, the sharpest kept (2.43.6) – a picture taken while the camera was still
// focusing, or the moment the shutter was tapped (the phone moves a little), came out soft. The page's own part of
// each frame is judged (q: its corners in the video), else the whole frame. The kept frame ends up in c.big.
async function sharpestFrame(n, gap, q, max) {
  const c = cam, v = c.video, vw = v.videoWidth, vh = v.videoHeight, k = Math.min(1, max / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k);
  c.big ??= document.createElement('canvas'); c.big2 ??= document.createElement('canvas');
  let best = null, bs = -1, scores = [];
  for (let i = 0; i < n; i++) {
    if (i) await new Promise(r => setTimeout(r, gap));
    if (!cam || cam !== c || !c.stream) break;
    const t = best === c.big ? c.big2 : c.big; if (t.width !== w || t.height !== h) { t.width = w; t.height = h; }
    t.getContext('2d').drawImage(v, 0, 0, w, h);
    let sc = 0;
    try {
      c.shc ??= document.createElement('canvas'); const ks = Math.min(1, 1000 / Math.max(w, h)); c.shc.width = Math.round(w * ks); c.shc.height = Math.round(h * ks);
      const g = c.shc.getContext('2d', { willReadFrequently: true }); g.drawImage(t, 0, 0, c.shc.width, c.shc.height); const im = g.getImageData(0, 0, c.shc.width, c.shc.height);
      sc = (q ? sharpness(warp(im, q.map(([x, y]) => [x * k * ks, y * k * ks]), 400, 518)) : sharpness(im)) ?? 0;
    } catch { sc = 0; }
    scores.push(+sc.toFixed(3)); if (sc > bs) { bs = sc; best = t; }
  }
  if (best && best !== c.big) [c.big, c.big2] = [c.big2, c.big];
  freeCanvas(c.big2); c.big2 = null; c.lastBurst = scores;
  return [c.big.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.big.width, c.big.height), k];
}
function frameTo(canvas, max) { // current video frame → canvas (long side ≤ max) → ImageData
  const v = cam.video, vw = v.videoWidth, vh = v.videoHeight, k = Math.min(1, max / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
  return [g.getImageData(0, 0, w, h), k];
}
function tick() {
  const c = cam; if (!c || !c.stream || c.pending || c.viewBox || c.trayBox) return; // (nothing is taken behind the pages being looked at, 3.13.0)
  if (c.photo) { const vw = c.video.videoWidth, vh = c.video.videoHeight; if (vw !== c.vw || vh !== c.vh) { c.vw = vw; c.vh = vh; } c.hint(c.pages.length ? `${c.pages.length} photo${c.pages.length > 1 ? 's' : ''} added – take the next one` : 'Tap the button to take the photo'); return schedule(400); }
  if (c.busy || c.video.readyState < 2) return schedule(100);
  const vw = c.video.videoWidth, vh = c.video.videoHeight;
  if (vw !== c.vw || vh !== c.vh) { c.vw = vw; c.vh = vh; c.svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`); c.hist = []; c.shown = null; }
  const t0 = performance.now();
  c.det ??= document.createElement('canvas');
  const [img, k] = frameTo(c.det, DETECT);
  // (the faint outline of a white page on white costs more to look for: on every third frame with nothing found, then on each while it is there)
  const look = c.faint || (c.blank = (c.blank || 0) + 1) % 3 === 0; let q = null; try { q = scanKind.k === 'id' ? detectCard(img, look) : detectQuad(img, look); } catch { q = null; } if (q) c.blank = 0; c.faint = q ? !!q.faint : c.faint && (c.faintMiss = (c.faintMiss || 0) + 1) < 3; if (q) c.faintMiss = 0;
  if (q) { q = orderQuad(q); if (!convex(q) || quadArea(q) < (scanKind.k === 'id' ? MIN_CARD : MIN_AREA) * img.width * img.height) q = null; }
  if (q && scanKind.k === 'book') q = spreadQuad(img, q); // (an open book: both pages, not the one the fold's shadow edges)
  c.raw = q && q.map(([x, y]) => [x / k, y / k]);
  update(c.raw, q && img, q, performance.now());
  const took = performance.now() - t0; if (q) c.cost = c.cost ? c.cost * 0.7 + took * 0.3 : took; // (how often it looks is set by the frames with a page: a search that found none must not slow the next ones)
  schedule(q ? undefined : Math.max(50, Math.min(110, took * 0.7)));
}
function draw(q, state) {
  const c = cam;
  if (!q) { c.poly.setAttribute('points', ''); c.dots.forEach(d => d.setAttribute('r', 0)); c.root.dataset.state = 'none'; return; }
  c.poly.setAttribute('points', q.map(p => p.map(v => v.toFixed(1)).join(',')).join(' '));
  const r = Math.max(c.vw, c.vh) * 0.012; c.dots.forEach((d, i) => { d.setAttribute('cx', q[i][0]); d.setAttribute('cy', q[i][1]); d.setAttribute('r', r); });
  c.root.dataset.state = state;
}
const progress = (f) => cam?.arc.setAttribute('stroke-dasharray', `${(f * 226.2).toFixed(1)} 999`); // (the camera may have been closed while a page was being straightened)
function update(q, img, qSmall, now) {
  const c = cam, diag = Math.hypot(c.vw, c.vh);
  if (!q) {
    c.lost ??= now; c.hist = []; progress(0);
    if (now - c.lost > 300) { c.shown = null; draw(null); }
    if (!c.error) c.status(c.pages.length ? 'Ready for the next page' : 'Point at a page – the whole page in view');
    return;
  }
  c.lost = null;
  // display: follow quickly, but without jitter
  c.shown = c.shown && maxMove(c.shown, q) < diag * 0.08 ? c.shown.map((p, i) => [p[0] + (q[i][0] - p[0]) * 0.6, p[1] + (q[i][1] - p[1]) * 0.6]) : q.map(p => [...p]);
  c.hist.push({ t: now, q }); while (c.hist.length && now - c.hist[0].t > STILL_MS * (GIVE_UP + 1)) c.hist.shift();
  let since = now; for (let i = c.hist.length - 1; i >= 0 && maxMove(c.hist[i].q, q) < diag * STILL_TOL; i--) since = c.hist[i].t;
  const still = now - since;
  const edge = q.some(([x, y]) => x < c.vw * 0.01 || y < c.vh * 0.01 || x > c.vw * 0.99 || y > c.vh * 0.99);
  if (edge) { draw(c.shown, 'found'); progress(0); c.status('Move back a little – the whole page should be in view'); return; }
  const prob = still > 250 ? quality(q, img, qSmall, now) : null; c.prob = prob && { msg: prob, t: now };
  if (!c.auto) { draw(c.shown, prob ? 'warn' : 'found'); progress(0); c.status(prob ? prob + ' (or tap the button to capture now)' : 'Page found – tap the button to capture'); return; }
  const sig = still > STILL_MS * 0.5 ? signature(img, qSmall) : null;
  if (sig && samePage(sig, c.lastSig)) { draw(c.shown, 'done'); progress(0); c.status(`Page ${c.pages.length} captured – show the next page`); return; }
  if (prob) {
    // waiting for a better picture; held still long enough, it is taken anyway (and said so)
    draw(c.shown, 'warn'); progress(Math.min(1, still / (STILL_MS * GIVE_UP)) * 0.5);
    if (still >= STILL_MS * GIVE_UP && sig) { capture('auto', sig, prob); return; }
    c.status(prob); return;
  }
  draw(c.shown, still > 150 ? 'still' : 'found');
  progress(Math.min(1, still / STILL_MS));
  if (still >= STILL_MS && sig) { capture('auto', sig); return; }
  c.status(still > 150 ? 'Hold still…' : 'Page found – hold still');
}

// what would make this page hard to read, in a few words – or null
function quality(q, img, qSmall, now) {
  const c = cam;
  if (quadArea(q) < SMALL_AREA * c.vw * c.vh) return 'Move closer – the page is small in the picture';
  let L; try { L = lightOf(warp(img, qSmall, 80, 104)); } catch { L = null; }
  // Light on Auto: dim for a moment (not yet too dark to read, but grey and grainy) – the phone's light turns on
  if (L && c.torchOk && !c.torchOn && flashPref() === 'auto' && L.mean < DARK * 1.6) { c.darkSince ||= now; if (now - c.darkSince > 600) { setTorch(true, 'Dim here – the light is on'); c.hist = []; return 'Dim here – the light is on'; } } else c.darkSince = 0;
  if (L && L.mean < DARK) return c.torchOk ? (c.torchOn ? 'Too dark – move closer or add light' : 'Too dark – tap the light button below') : 'Too dark – turn on a light';
  if (L && L.over > OVER) return 'Too bright – move out of direct light';
  if (L && L.glare > GLARE) return c.torchOn ? 'Glare from the light – tilt the phone a little, or turn the light off' : 'Glare on the page – tilt the phone a little';
  // focus: from a sharper copy of the frame, every few frames (it costs more than the rest)
  if (!c.sharpAt || now - c.sharpAt > 280) {
    c.sharpAt = now;
    try { c.shc ??= document.createElement('canvas'); const [big, k] = frameTo(c.shc, 1000); c.sharp = sharpness(warp(big, q.map(([x, y]) => [x * k, y * k]), 400, 518)); } catch { c.sharp = null; }
  }
  if (c.sharp != null && c.sharp < BLUR) return 'Out of focus – hold steady';
  return null;
}
const FLASH_KEY = 'pdfstudio.flash';
function flashPref() { try { const v = localStorage.getItem(FLASH_KEY); return v === 'on' || v === 'off' ? v : 'auto'; } catch { return 'auto'; } }
function showFlash() {
  const c = cam; if (!c) return; const b = c.root.querySelector('[data-act="cam-flash"]'); if (!b) return;
  b.hidden = !c.torchOk; const m = flashPref();
  b.innerHTML = icon('bolt') + `<span>${m === 'auto' ? 'Auto' : m === 'on' ? 'On' : 'Off'}</span>`; b.setAttribute('aria-pressed', String(!!c.torchOn)); b.setAttribute('aria-label', `Light: ${m}`);
}
// the light on or off (its state kept here: an iPhone reports it late)
async function setTorch(on, say) {
  const c = cam; if (!c?.stream) return; const tr = c.stream.getVideoTracks()[0];
  if (!c.torchOk) { if (say) c.hint('This camera has no light the page can use'); return; }
  try { await tr.applyConstraints({ advanced: [{ torch: !!on }] }); c.torchOn = !!on; if (say) c.hint(say); }
  catch { c.torchOn = false; if (on) c.hint('The light could not be turned on – use a lamp or a window'); }
  showFlash();
}
export const qualityLimits = { SMALL_AREA, DARK, GLARE, OVER, BLUR, GIVE_UP };
// a photo from the camera itself (ImageCapture.takePhoto) → { blob, canvas, W, H, map (video point → photo point) },
// or null (no such camera, it failed, or the photo is turned or framed unlike the video – then the video is used)
async function stillPhoto(c) {
  if (c.noStill || typeof ImageCapture !== 'function') return null;
  const tr = c.stream?.getVideoTracks()[0]; if (!tr) return null;
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('the camera took too long')), ms))]);
  try {
    c.ic ??= new ImageCapture(tr);
    if (c.photoCaps === undefined) c.photoCaps = await within(c.ic.getPhotoCapabilities(), 1500).catch(() => null);
    const w = c.photoCaps?.imageWidth?.max, blob = await within(c.ic.takePhoto(w ? { imageWidth: w } : {}), 5000);
    if (!blob?.size) throw new Error('no photo');
    const bmp = await createImageBitmap(blob), vw = c.video.videoWidth, vh = c.video.videoHeight;
    const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height)), W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
    if ((W > H) !== (vw > vh) || Math.max(W, H) < Math.max(vw, vh) * 1.05) { bmp.close?.(); c.noStill = true; return null; } // (turned unlike the video, or no bigger)
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d').drawImage(bmp, 0, 0, W, H); bmp.close?.();
    // the video is the middle of the photo (the same lens; the video may be cut to 16:9 from the 4:3 photo)
    const sc = Math.min(W / vw, H / vh), ox = (W - vw * sc) / 2, oy = (H - vh * sc) / 2;
    return { blob, canvas: cv, W, H, map: ([x, y]) => [x * sc + ox, y * sc + oy] };
  } catch (e) { console.warn('photo from the camera:', e?.message || e); c.stillFails = (c.stillFails || 0) + 1; if (c.stillFails >= 2) c.noStill = true; return null; }
}
// ---------- the photo looks like the preview (3.1.4) ----------
// A phone may take the photo darker or flatter than the live picture it was framed in (the light goes off for it, or it is meant
// to be shown on an extra-bright screen): the page then came out dull. Its tones are brought to the preview's, never the other way.
const QS = [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98];
export function toneOf(img) {
  const d = img.data, hist = new Uint32Array(256); let n = 0, sum = 0, ch = 0;
  for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; hist[y | 0]++; n++; sum += y; ch += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); }
  const q = []; let a = 0, v = 0; for (const p of QS) { while (v < 255 && a + hist[v] < p * n) a += hist[v++]; q.push(v); }
  return { q, mean: sum / n, chroma: ch / n };
}
// the curve that takes tones `a` to tones `b` (null: no need – the photo is as light and as lively already)
export function toneCurve(a, b) {
  const span = (t) => t.q[6] - t.q[0], darker = b.mean - a.mean > 6, flatter = span(a) < span(b) * 0.92 && b.mean - a.mean > -6, pale = a.chroma < b.chroma * 0.9 && b.mean - a.mean > -6;
  if (!darker && !flatter && !pale) return null;
  // one straight line through the tones (a bent curve left bands in soft colours), eased off near white
  const n = QS.length, ma = a.q.reduce((x, y) => x + y) / n, mb = b.q.reduce((x, y) => x + y) / n; let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (a.q[i] - ma) * (b.q[i] - mb); sxx += (a.q[i] - ma) ** 2; }
  const k = Math.min(2.6, Math.max(1, sxx ? sxy / sxx : 1)), m = Math.max(-k * a.q[0] + 2, mb - k * ma), lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) { const y = k * v + m; lut[v] = y <= 236 ? y : 236 + 19 * (1 - Math.exp(-(y - 236) / 19)); }
  return lut;
}
function asSeen(still, seen, c) {
  const vw = c.video.videoWidth, vh = c.video.videoHeight, [x0, y0] = still.map([0, 0]), [x1, y1] = still.map([vw, vh]), k = 320 / Math.max(vw, vh), m = document.createElement('canvas'); m.width = Math.round(vw * k); m.height = Math.round(vh * k);
  const g = m.getContext('2d', { willReadFrequently: true }), look = () => { g.drawImage(still.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, m.width, m.height); return toneOf(g.getImageData(0, 0, m.width, m.height)); };
  try {
    const t = look(); if (t.mean < seen.mean * 0.5) return 'video'; // (far darker – the light went off: the video is the better picture)
    const lut = toneCurve(t, seen); if (!lut) return null;
    const G = still.canvas.getContext('2d', { willReadFrequently: true }), im = G.getImageData(0, 0, still.W, still.H), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; } G.putImageData(im, 0, 0);
    // the curve brings most of the colour back with it; what is still missing is added
    const sat = Math.min(1.4, seen.chroma / Math.max(1, look().chroma)); if (sat > 1.06) { for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = y + (d[i] - y) * sat; d[i + 1] = y + (d[i + 1] - y) * sat; d[i + 2] = y + (d[i + 2] - y) * sat; } G.putImageData(im, 0, 0); }
    return 'matched';
  } catch (e) { console.warn('tone', e); return null; } finally { freeCanvas(m); }
}
function capture(...a) { const c = cam; if (!c || c.busy || !c.stream || c.pending) return; return c.taking = capture0(...a); }
async function capture0(how, sig, warn) {
  const c = cam;
  c.busy = true; c.root.classList.add('flash'); setTimeout(() => c.root.classList.remove('flash'), 220);
  c.hint(c.photo ? 'Taking the photo…' : how === 'auto' ? 'Captured – straightening…' : 'Straightening…'); progress(1);
  let reviewing = false;
  try {
    // a tap on the shutter shakes the phone a little: let it settle, then take the sharpest of a short burst
    await new Promise(r => setTimeout(r, how === 'hand' ? 220 : 30));
    // a real photo from the camera where the browser can take one (Safari from 18.4, Chrome): the whole sensor, about
    // 12 MP on an iPhone, not the 4K video the page is followed in – else the sharpest of a short burst of video frames
    // what the preview shows right now: the photo is to look like it
    let seen = null; try { seen = toneOf(frameTo(c.seen ??= document.createElement('canvas'), 320)[0]); } catch { }
    let still = await stillPhoto(c);
    if (still && seen) { c.tone = asSeen(still, seen, c); if (c.tone === 'video') { freeCanvas(still.canvas); still = null; } }
    let full, map = null;
    if (still) { freeCanvas(c.big); c.big = still.canvas; full = c.big.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, still.W, still.H); map = still.map; }
    else [full] = await sharpestFrame(how === 'hand' ? 6 : 4, 60, c.photo ? null : c.raw, c.photo ? 3000 : 4096);
    const W = full.width, H = full.height; c.lastStill = !!still;
    if (c.photo) {
      const blob = still?.blob || await new Promise(r => c.big.toBlob(r, 'image/jpeg', 0.9));
      freeCanvas(c.big); c.big = null;
      if (!blob) throw new Error('this device ran out of memory for the picture');
      c.pending = { photo: blob, url: URL.createObjectURL(blob) };
    } else {
      let q = c.raw && (map ? c.raw.map(map) : c.raw), found = !!q;
      if (q) { // corners to the pixel on a 1400-px copy, as for photos
        const m = document.createElement('canvas'), km = Math.min(1, 1400 / Math.max(W, H)); m.width = Math.round(W * km); m.height = Math.round(H * km);
        m.getContext('2d').drawImage(c.big, 0, 0, m.width, m.height); const mid = m.getContext('2d').getImageData(0, 0, m.width, m.height); freeCanvas(m);
        try { q = orderQuad((scanKind.k === 'id' ? refineCard : refineQuad)(mid, q.map(([x, y]) => [x * km, y * km])).map(([x, y]) => [x / km, y / km])); } catch { }
      } else q = [[0, 0], [W, 0], [W, H], [0, H]];
      c.lastQuad = q;
      const [ow, oh] = outSize(q, OUT_SIDE, W, H), { flat, angle } = straighten(full, q, ow, oh);
      // the picture is kept (long side ≤ 3600) so the corners can be moved and the page straightened again – in the check step, and later
      let src = null;
      if (scanKind.k !== 'book') { const ks = Math.min(1, 3600 / Math.max(W, H)); src = document.createElement('canvas'); src.width = Math.round(W * ks); src.height = Math.round(H * ks); src.getContext('2d').drawImage(c.big, 0, 0, src.width, src.height); src = { canvas: src, k: ks, quad: q.map(([x, y]) => [x * ks, y * ks]) }; }
      freeCanvas(c.big); c.big = null;
      if (!cam) return;
      if (!sig && found) { const [img, k] = frameTo(c.det ??= document.createElement('canvas'), DETECT); sig = signature(img, q.map(([x, y]) => [x * k, y * k])); }
      if (!scanKind.front) cleanAdj(); // (a new photo: no sliders from the one before – an ID card's two sides share theirs)
      c.pending = { flat, found, sig: sig || null, src, angle };
    }
    // a shutter tap while the page had a problem: say so too
    if (!warn && how === 'hand' && c.prob && performance.now() - c.prob.t < 800) warn = c.prob.msg;
    if (!warn && c.pending?.flat && !c.photo) warn = blurOf(c.pending.flat); // (measured on the page itself, once taken)
    if (c.pending) c.pending.warn = warn || null;
    if (c.review) { reviewing = true; showReview(); return; }
    await keepPending();
    if (warn) { const n = c.pages.length; toast(`Page ${n} was taken with a problem: ${warn.split(' – ')[0].toLowerCase()}. Retake it if it is hard to read.`, true); c.hint(`Page ${n} added – ${warn.split(' – ')[0].toLowerCase()}: Retake if it is hard to read`); }
  } catch (e) { console.warn(e); c.pending = null; c.hint(''); toast('That page could not be captured: ' + (e.message || e), true); }
  finally { c.busy = false; c.hist = []; progress(0); if (!reviewing) schedule(250); }
}
// add what was just captured (a scan page, or a photo for the report)
async function keepPending(enhanced) {
  const c = cam, p = c?.pending; if (!p) return; c.pending = null;
  let got; try { got = await addScanned(p.flat, prefs.mode, prefs.contrast, prefs.sharpen, { scroll: false, enhanced, frame: p.src && { canvas: p.src.canvas, quad: p.src.quad, turn: p.turn || 0 } }); } finally { Promise.resolve(got?.framed || got?.pages?.[0]?.framed).finally(() => dropSrc(p)); } // (let go once it is written)
  c.lastSig = p.sig;
  if (got.front) { c.retake.hidden = false; c.hint('Front of the card kept – now turn it over and capture the back', 2500); navigator.vibrate?.(30); return; }
  const shotId = Date.now(); for (const x of got.pages) x.shot = shotId; // (Retake takes back the whole shot: a book's two pages)
  const r = got.pages.at(-1); c.pages.push(...got.pages);
  syncThumbBadge();
  c.hint(got.pages.length > 1 ? `Pages ${c.pages.length - 1} and ${c.pages.length} added (the two sides of the book)` : got.card ? `Page ${c.pages.length} added – both sides of the card` : `Page ${c.pages.length} added${p.found ? '' : ' (no page edge found – the whole picture was used)'}`, 2500);
  navigator.vibrate?.(30);
}
// the check: the cleaned page (or the photo) full screen, with Retake / Keep & next / Done
let reviewEnhanced = null;
function showReview() {
  const c = cam, p = c.pending; if (!p) return;
  clearTimeout(c.timer); c.timer = 0; draw(null);
  const pic = el('div', { class: 'cam-review-pic' });
  // a change of look shows at once on a screen-sized copy, then the full page is made while nothing else happens
  // (2.43.8: before, each tap made the full page first – twice the photo's size for black & white – and the buttons
  // lagged on a phone); Keep uses the full page if it is ready, else makes it
  let lastPrev = null;
  const show = (img) => { let cv = pic.querySelector('canvas'); if (!cv) { cv = el('canvas', { 'aria-label': 'The page just captured, straightened and cleaned' }); pic.replaceChildren(cv); } if (cv.width !== img.width || cv.height !== img.height) { cv.width = img.width; cv.height = img.height; } cv.getContext('2d').putImageData(img, 0, 0); zoom.apply(); };
  const render = () => {
    if (p.photo) { pic.replaceChildren(el('img', { src: p.url, alt: 'The photo just taken', draggable: 'false' })); zoom.apply(); return; }
    const gen = p.gen = (p.gen || 0) + 1; reviewEnhanced = null;
    if (p.smallOf !== p.flat) { const k = Math.min(1, 900 / Math.max(p.flat.width, p.flat.height)); p.small = k < 1 ? scaleTo(p.flat, Math.round(p.flat.width * k), Math.round(p.flat.height * k)) : p.flat; p.smallOf = p.flat; }
    requestAnimationFrame(() => setTimeout(() => {
      if (gen !== p.gen || !cam?.pending) return;
      try { lastPrev = enhance(p.small, prefs.mode, prefs.contrast, prefs.sharpen); show(lastPrev); } catch { }
      if (zoom.k > 1.3) { fullSoon(); return; } // (already looking closely: the full page)
      // (2.45.4) then, once the taps stop, a copy as sharp as the screen (the quick one looked soft and smudgy on an iPhone)
      clearTimeout(p.sharpT); p.sharpT = setTimeout(() => {
        if (gen !== p.gen || !cam?.pending || reviewEnhanced) return;
        const px = Math.min(1800, Math.round(Math.max(innerWidth, innerHeight) * Math.min(3, devicePixelRatio || 1) * 0.75)), k = Math.min(1, px / Math.max(p.flat.width, p.flat.height));
        if (k * Math.max(p.flat.width, p.flat.height) <= 950) return;
        if (p.midOf !== p.flat) { p.mid = k < 1 ? scaleTo(p.flat, Math.round(p.flat.width * k), Math.round(p.flat.height * k)) : p.flat; p.midOf = p.flat; }
        try { const m = enhance(p.mid, prefs.mode, prefs.contrast, prefs.sharpen); if (gen === p.gen && !reviewEnhanced) { lastPrev = m; show(m); } } catch { }
      }, 350);
    }, 0));
  };
  // the full page: made only when it is looked at closely (zoomed in) – or made at Keep – never while presets are tried
  let fullT = 0;
  const fullSoon = () => { clearTimeout(fullT); const gen = p.gen; fullT = setTimeout(() => {
    if (gen !== p.gen || !cam?.pending || reviewEnhanced) return;
    let full = null; try { full = enhance(p.flat, prefs.mode, prefs.contrast, prefs.sharpen, { scale: 2 }); } catch (e) { if (!(e instanceof RangeError)) return; try { full = enhance(p.flat, prefs.mode, prefs.contrast, prefs.sharpen); } catch { } } // (no memory for twice the size: the photo's own)
    if (gen !== p.gen || !full) return;
    reviewEnhanced = full; show(full);
  }, 250); };
  const zoom = zoomable(pic, () => { if (!reviewEnhanced) fullSoon(); });
  render();
  const n = c.pages.length + 1, what = p.photo ? `Photo ${n}` : `Page ${n}`;
  // the look (2.43.7): presets, Adjust (brightness, contrast, shadows, highlights, colour, warmth, sharpness), Reset,
  // and Before held (the page as photographed); Rotate a quarter turn
  const before = (on) => { const cv = pic.querySelector('canvas'); if (!cv) return; if (on) cv.getContext('2d').putImageData(p.flat.width === cv.width ? p.flat : scaleTo(p.flat, cv.width, cv.height), 0, 0); else { const im = reviewEnhanced || lastPrev; if (im) show(im); } };
  const modes = p.photo ? null : lookControls({ change: () => { for (const b of c.root.querySelectorAll('.cam-bottom [data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === prefs.mode)); render(); }, before });
  if (modes) modes.paint(p.flat);
  const turnB = p.photo ? null : el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'cam-review-rotate', html: icon('rotr') + '<span>Rotate</span>', onclick: () => { p.flat = turnImage(p.flat, 1); p.turn = ((p.turn || 0) + 1) % 4; render(); modes?.paint(p.flat); } });
  const box = el('div', { class: 'cam-review', role: 'group', 'aria-label': `Check ${what}` },
    el('div', { class: 'cam-review-top', text: `${what}${!p.photo && !p.found ? ' – no page edge found, the whole picture was used' : ''}${!p.photo && p.angle ? ` – text levelled ${Math.abs(p.angle).toFixed(1)}°` : ''}` }),
    p.warn ? el('div', { class: 'cam-review-warn', 'data-cam': 'warn', text: `${p.warn.split(' – ')[0]}: check it can be read, or Retake.` }) : null,
    el('div', { class: 'cam-review-zoomhint', 'data-cam': 'zoom-hint', text: 'Pinch or double-tap to zoom in and check the words can be read' }), pic, modes,
    el('div', { class: 'cam-row cam-review-acts' },
      el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'cam-review-retake', html: icon('undo') + '<span>Retake</span>', onclick: () => reviewAct('retake') }),
      p.src ? el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'cam-review-adjust', html: icon('crop') + '<span>Corners</span>', onclick: () => openAdjust(box, () => { render(); modes?.paint(p.flat); }) }) : null, turnB,
      el('button', { type: 'button', class: 'cam-keep', 'data-act': 'cam-review-keep', html: icon('check') + `<span>Keep & ${p.photo ? 'take another' : 'scan next'}</span>`, onclick: () => reviewAct('keep') }),
      el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'cam-review-done', text: 'Done', onclick: () => reviewAct('done') })));
  c.reviewBox = box; c.root.append(box); c.root.dataset.mode = 'review';
  c.hint(''); box.querySelector('[data-act="cam-review-keep"]').focus({ preventScroll: true });
}
// the page in the check, looked at closely (2.43.3): pinch, double-tap (double-click) or Ctrl + wheel to zoom, one
// finger (or the mouse) to move around while zoomed; "Fit" puts it back
function zoomable(pic, onClose) {
  let k = 1, tx = 0, ty = 0; const pts = new Map(); let pinch = null, pan = null, lastTap = 0;
  const fit = el('button', { type: 'button', class: 'cam-chip cam-zoom-fit', 'data-act': 'cam-zoom-fit', hidden: '', text: 'Fit', onclick: (e) => { e.stopPropagation(); set(1, 0, 0); } });
  const pct = el('span', { class: 'cam-zoom-pct', 'data-cam': 'zoom', hidden: '' });
  const kid = () => pic.querySelector('canvas, img');
  const clamp = () => { const r = pic.getBoundingClientRect(), c = kid(); if (!c) return; const w = c.offsetWidth * k, h = c.offsetHeight * k; const mx = Math.max(0, (w - r.width) / 2), my = Math.max(0, (h - r.height) / 2); tx = Math.min(mx, Math.max(-mx, tx)); ty = Math.min(my, Math.max(-my, ty)); };
  const apply = () => { const c = kid(); if (!c) return; if (!pic.contains(fit)) pic.append(fit, pct); clamp(); c.style.transform = k === 1 ? '' : `translate(${tx}px, ${ty}px) scale(${k})`; fit.hidden = k === 1; pct.hidden = k === 1; pct.textContent = Math.round(k * 100) + '%'; pic.classList.toggle('zoomed', k > 1); if (k > 1.3) onClose?.(); };
  const set = (nk, nx, ny) => { k = Math.min(6, Math.max(1, nk)); tx = k === 1 ? 0 : nx; ty = k === 1 ? 0 : ny; apply(); };
  // zoom about a point (client px): the point under the finger stays under it
  const about = (nk, cx, cy) => { const r = pic.getBoundingClientRect(), ox = cx - (r.left + r.width / 2), oy = cy - (r.top + r.height / 2); const f = Math.min(6, Math.max(1, nk)) / k; set(nk, ox - (ox - tx) * f, oy - (oy - ty) * f); };
  pic.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]); try { pic.setPointerCapture(e.pointerId); } catch { }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, tx, ty }; pan = null; }
    else if (pts.size === 1) {
      const now = Date.now(); if (now - lastTap < 320) { lastTap = 0; if (k > 1) set(1, 0, 0); else about(2.5, e.clientX, e.clientY); return; } lastTap = now;
      if (k > 1) pan = { x: e.clientX, y: e.clientY, tx, ty };
    }
  });
  pic.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pts.size >= 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      const r = pic.getBoundingClientRect(), ox = pinch.cx - (r.left + r.width / 2), oy = pinch.cy - (r.top + r.height / 2), nk = Math.min(6, Math.max(1, pinch.k * d / Math.max(1, pinch.d))), f = nk / pinch.k;
      set(nk, ox - (ox - pinch.tx) * f + (cx - pinch.cx), oy - (oy - pinch.ty) * f + (cy - pinch.cy)); }
    else if (pan) set(k, pan.tx + e.clientX - pan.x, pan.ty + e.clientY - pan.y);
  });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) pan = null; else if (pts.size === 1 && k > 1) { const [q] = [...pts.values()]; pan = { x: q[0], y: q[1], tx, ty }; } };
  pic.addEventListener('pointerup', up); pic.addEventListener('pointercancel', up);
  pic.addEventListener('wheel', (e) => { if (!e.ctrlKey && k === 1) return; e.preventDefault(); if (e.ctrlKey) about(k * Math.exp(-e.deltaY / 200), e.clientX, e.clientY); else set(k, tx - e.deltaX, ty - e.deltaY); }, { passive: false });
  return { apply, set, get k() { return k; } };
}
const dropSrc = (p) => { if (p?.src) { freeCanvas(p.src.canvas); p.src = null; } };
// move the page's corners by hand, then straighten again from them (when the outline found was a little off)
export function openAdjust(box, rerender) {
  const c = cam, p = c?.pending; if (!p?.src || box.querySelector('.cam-adjust')) return;
  const S0 = p.src, W = S0.canvas.width, H = S0.canvas.height;
  box.classList.add('adjusting');
  cornerEditor(box, { canvas: S0.canvas, quad: S0.quad, closed: () => box.classList.remove('adjusting'), done: (qq) => {
    const img = S0.canvas.getContext('2d').getImageData(0, 0, W, H);
    const [ow, oh] = outSize(qq, OUT_SIDE, W / S0.k, H / S0.k), { flat, angle } = straighten(img, qq, ow, oh, true);
    let ft = flat; for (let k = 0; k < (p.turn || 0); k++) ft = turnImage(ft, 1); // (a quarter turn chosen before stays)
    p.flat = ft; p.angle = angle; p.found = true; S0.quad = qq; c.lastQuad = qq.map(([x, y]) => [x / S0.k, y / S0.k]);
    rerender(); box.querySelector('.cam-review-top').textContent = `Page ${c.pages.length + 1} – straightened from your corners${angle ? ` (text levelled ${Math.abs(angle).toFixed(1)}°)` : ''}`;
    box.querySelector('[data-act="cam-review-keep"]').focus({ preventScroll: true });
  } });
}
async function reviewAct(what) {
  const c = cam; if (!c || !c.pending || c.busy) return;
  if (c.reviewBox?.classList.contains('adjusting')) return;
  c.busy = true;
  try {
    if (what === 'retake') { if (c.pending.url) URL.revokeObjectURL(c.pending.url); dropSrc(c.pending); c.pending = null; }
    else await keepPending(reviewEnhanced);
  } catch (e) { c.pending = null; toast('That page could not be added: ' + (e.message || e), true); }
  finally {
    reviewEnhanced = null; c.busy = false;
    c.reviewBox?.querySelectorAll('canvas').forEach(freeCanvas); c.reviewBox?.remove(); c.reviewBox = null; delete c.root.dataset.mode;
  }
  if (what === 'done') { closeLive(); return; }
  c.hist = [];
  if (what === 'retake') c.hint(c.photo ? 'Take the photo again' : 'Hold the page still to capture it again');
  else if (!c.photo) c.hint(`Page ${c.pages.length} added – show the next page`);
  schedule(300);
}
function retakeLast() {
  const c = cam; if (!c || c.busy) return;
  if (scanKind.front) { scanKind.front = scanKind.frame = null; c.lastSig = null; c.hist = []; c.retake.hidden = !c.pages.length; c.hint('The card’s front taken back – capture the front again', 2500); return; }
  if (!c.pages.length) return;
  const shot = c.pages.at(-1).shot;
  do {
    const r = c.pages.pop(), i = S.pages.findIndex(e => e.key === r.key);
    if (i >= 0) { const [e] = S.pages.splice(i, 1), kept = historyAssets(); for (const id of [r.asset, e.look?.src, e.look?.frame?.id]) { const a = id && !kept.has(id) && S.assets.get(id); if (a) { if (a.url) URL.revokeObjectURL(a.url); S.assets.delete(id); } } } // (its picture as taken and the whole one too, 3.13.0)
  } while (shot && c.pages.length && c.pages.at(-1).shot === shot);
  if (!S.pages.length) { showEmpty(true); S.dirty = false; } else S.dirty = true;
  emit('pages'); updateChrome();
  c.lastSig = null; c.hist = []; // the page in view may be captured again
  syncThumbBadge();
  c.hint('Last page removed – hold the page still to capture it again', 2500);
}

// Tap-to-focus visual ring + hardware pointsOfInterest request when supported
function tapToFocus(clientX, clientY, stage) {
  const c = cam; if (!c) return;
  const r = stage.getBoundingClientRect();
  const lx = clientX - r.left, ly = clientY - r.top;
  stage.querySelectorAll('.cam-focus-ring').forEach(n => n.remove());
  const ring = el('div', { class: 'cam-focus-ring', 'aria-hidden': 'true' });
  ring.style.left = lx + 'px'; ring.style.top = ly + 'px';
  stage.append(ring);
  setTimeout(() => ring.remove(), 750);
  try {
    const tr = c.stream?.getVideoTracks?.()[0];
    if (tr && r.width > 0 && r.height > 0) {
      const nx = Math.max(0, Math.min(1, lx / r.width)), ny = Math.max(0, Math.min(1, ly / r.height));
      tr.applyConstraints({ advanced: [{ pointsOfInterest: [{ x: nx, y: ny }], focusMode: 'continuous' }] }).catch(() => {});
    }
  } catch { }
}

// a page taken: its entry in the document, its picture now (after a filter, new corners…), and a small copy for the camera screen
const entryOf = (p) => S.pages.find(e => e.key === p.key);
const urlOf = (p) => { const bo = entryOf(p)?.objs?.find(o => o.base && o.type === 'image'); return (bo && S.assets.get(bo.asset)?.url) || S.assets.get(p.asset)?.url || p.url || ''; };
async function miniOf(p) {
  const url = urlOf(p); if (p.mini && p.miniOf === url) return p.mini;
  const im = new Image(); im.src = url; await im.decode(); const k = 150 / Math.max(im.naturalWidth, im.naturalHeight), m = document.createElement('canvas'); m.width = Math.max(1, Math.round(im.naturalWidth * k)); m.height = Math.max(1, Math.round(im.naturalHeight * k));
  const g = m.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, m.width, m.height); p.mini = m.toDataURL('image/jpeg', 0.8); p.miniOf = url; freeCanvas(m); im.src = ''; return p.mini;
}
const miniInto = (img, p) => { if (p.mini && p.miniOf === urlOf(p)) { img.src = p.mini; return; } miniOf(p).then(u => { img.src = u; }).catch(() => { }); };
function syncThumbBadge() {
  const c = cam; if (!c) return;
  const last = c.pages.at(-1);
  c.thumb.classList.toggle('empty', !last);
  if (last) { miniInto(c.thumb.querySelector('img'), last); c.thumb.querySelector('.cam-count').textContent = String(c.pages.length); c.thumb.setAttribute('aria-label', `See the ${c.pages.length === 1 ? 'page' : c.pages.length + ' pages'} taken`); }
  c.strip.hidden = !last;
  c.strip.replaceChildren(...c.pages.map((p, i) => { const im = el('img', { alt: '' }); miniInto(im, p); return el('button', { type: 'button', class: 'cam-mini', 'data-mini': i, 'aria-label': `See page ${i + 1}`, onclick: () => openView(i) }, im, el('span', { text: String(i + 1) })); }));
  c.strip.scrollLeft = c.strip.scrollWidth;
  c.doneB.textContent = c.pages.length ? `Done (${c.pages.length})` : 'Done';
  c.retake.hidden = !c.pages.length;
}
// the pages taken, one large at a time (3.1.4): swipe or tap a small picture to go between them; new corners, delete, all pages; back to the camera
function closeView() { const c = cam; if (!c?.viewBox) return; c.viewIo?.disconnect(); c.viewBox.remove(); c.viewBox = null; delete c.root.dataset.mode; c.hist = []; schedule(200); }
function openView(at = 0) {
  const c = cam; if (!c || !c.pages.length || c.busy || c.pending || c.viewBox) return;
  clearTimeout(c.timer); c.timer = 0;
  let cur = Math.min(at, c.pages.length - 1);
  const top = el('div', { class: 'cam-review-top', role: 'status', 'aria-live': 'polite' }), reel = el('div', { class: 'cam-reel', tabindex: '0', 'aria-label': 'Pages taken – swipe to go between them' }), row = el('div', { class: 'cam-strip in-view', role: 'group', 'aria-label': 'Pages taken' });
  const load = () => { [...reel.children].forEach((f, i) => { const im = f.firstChild, p = c.pages[i], big = Math.abs(i - cur) <= 1, want = big ? urlOf(p) : p.mini || ''; if (im.dataset.of !== want) { im.dataset.of = want; im.src = want; } }); }; // (the full pictures of this page and its neighbours only)
  const mark = () => { top.textContent = `Page ${cur + 1} of ${c.pages.length}`; [...row.children].forEach((b, i) => { b.setAttribute('aria-current', String(i === cur)); if (i === cur) row.scrollTo({ left: b.offsetLeft - row.clientWidth / 2 + b.clientWidth / 2, behavior: 'smooth' }); }); load(); };
  const go = (i, smooth) => { cur = Math.min(c.pages.length - 1, Math.max(0, i)); reel.scrollTo({ left: cur * reel.clientWidth, behavior: smooth ? 'smooth' : 'auto' }); mark(); };
  const fill = () => {
    reel.replaceChildren(...c.pages.map((p, i) => el('div', { class: 'cam-reel-page' }, el('img', { alt: `Page ${i + 1}`, draggable: 'false' }))));
    row.replaceChildren(...c.pages.map((p, i) => { const im = el('img', { alt: '' }); miniInto(im, p); return el('button', { type: 'button', class: 'cam-mini', 'data-view': i, 'aria-label': `Page ${i + 1}`, onclick: () => go(i) }, im, el('span', { text: String(i + 1) })); }));
  };
  let t = 0; reel.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => { const i = Math.round(reel.scrollLeft / Math.max(1, reel.clientWidth)); if (i !== cur && c.pages[i]) { cur = i; mark(); } }, 60); }, { passive: true });
  reel.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(cur + (e.key === 'ArrowRight' ? 1 : -1)); } });
  const chip = (act, ic, label, fn) => el('button', { type: 'button', class: 'cam-chip big', 'data-act': act, html: icon(ic) + `<span>${label}</span>`, onclick: fn });
  const edges = async () => { const p = c.pages[cur], e = entryOf(p); if (!e) return; try { const r = await editEdges(e, c.viewBox); if (!r || !cam) return; await applyEdges(e, r); } catch (er) { toast('The corners could not be changed: ' + (er.message || er), true); return; } const k = cur; syncThumbBadge(); fill(); go(k); };
  const del = () => { const [p] = c.pages.splice(cur, 1), i = S.pages.findIndex(e => e.key === p.key); if (i >= 0) S.pages.splice(i, 1); if (!S.pages.length) { showEmpty(true); S.dirty = false; } else S.dirty = true; emit('pages'); updateChrome(); syncThumbBadge(); if (!c.pages.length) { closeView(); c.hint('Page deleted – show the next page', 2000); return; } fill(); go(Math.min(cur, c.pages.length - 1)); };
  const box = el('div', { class: 'cam-view', role: 'dialog', 'aria-label': 'Pages taken' }, top, reel, row,
    el('div', { class: 'cam-row cam-review-acts' }, c.photo ? null : chip('cam-view-edges', 'crop', 'Corners', edges), chip('cam-view-del', 'trash', 'Delete', del), chip('cam-view-all', 'grid', 'All', () => { closeView(); openSessionTray(); })),
    el('div', { class: 'cam-row cam-review-acts' }, el('button', { type: 'button', class: 'cam-keep', 'data-act': 'cam-view-back', html: icon('scan') + '<span>Back to camera</span>', onclick: closeView })));
  c.viewBox = box; c.root.dataset.mode = 'review'; c.root.append(box); fill(); go(cur); reel.focus({ preventScroll: true });
}

function closeSessionTray() {
  const c = cam; if (!c?.trayBox) return;
  c.trayBox.remove(); c.trayBox = null; delete c.root.dataset.mode;
  c.hist = []; schedule(200);
}

// Adobe Scan-style Session Tray: inspect, reorder, delete, and apply a filter to all captured pages
function openSessionTray() {
  const c = cam; if (!c || !c.pages.length || c.busy) return;
  if (c.trayBox) return;
  clearTimeout(c.timer); c.timer = 0;
  let batchMode = prefs.mode || 'autocolor';
  let batchQual = scanQuality().id;

  const grid = el('div', { class: 'cam-tray-grid', 'data-cam-tray': 'grid' });
  const titleEl = el('div', { class: 'cam-review-top' });
  const applyBtn = el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'tray-apply-all', text: 'Apply to all' });
  const modeBar = el('div', { class: 'cam-modes cam-tray-modes' },
    ...MODES.map(([id, label]) => el('button', {
      type: 'button', class: 'cam-chip', 'data-tray-mode': id, 'aria-pressed': String(id === batchMode), text: label,
      onclick: () => {
        batchMode = id;
        modeBar.querySelectorAll('[data-tray-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.trayMode === id)));
      }
    }))
  );
  const qualBar = el('div', { class: 'cam-modes cam-tray-modes', role: 'group', 'aria-label': 'Scan quality' },
    ...SCAN_QUALITIES.map(([id, label]) => el('button', {
      type: 'button', class: 'cam-chip', 'data-tray-qual': id, 'aria-pressed': String(id === batchQual), text: label,
      onclick: () => {
        batchQual = id; scanQuality(id);
        qualBar.querySelectorAll('[data-tray-qual]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.trayQual === id)));
      }
    }))
  );

  const render = () => {
    titleEl.textContent = `${c.pages.length} ${c.photo ? 'photo' : 'page'}${c.pages.length === 1 ? '' : 's'} in this scan`;
    grid.replaceChildren();
    if (!c.pages.length) { closeSessionTray(); return; }
    c.pages.forEach((p, idx) => {
      const entry = S.pages.find(e => e.key === p.key);
      const bo = entry?.objs?.find(o => o.base && o.type === 'image');
      const url = (bo && S.assets.get(bo.asset)?.url) || S.assets.get(p.asset)?.url || p.url || '';
      const card = el('div', { class: 'cam-tray-card', 'data-tray-idx': String(idx) },
        el('div', { class: 'cam-tray-img', onclick: () => { closeSessionTray(); openView(idx); } },
          el('img', { src: url, alt: `Page ${idx + 1}` }),
          el('span', { class: 'cam-tray-num', text: String(idx + 1) })),
        el('div', { class: 'cam-tray-ctl' },
          el('button', { type: 'button', class: 'cam-tray-btn', 'aria-label': 'Move left', disabled: idx === 0 ? '' : null, text: '←', onclick: () => moveItem(idx, -1) }),
          el('button', { type: 'button', class: 'cam-tray-btn', 'aria-label': 'Move right', disabled: idx === c.pages.length - 1 ? '' : null, text: '→', onclick: () => moveItem(idx, 1) }),
          el('button', { type: 'button', class: 'cam-tray-btn del', 'aria-label': 'Delete page', 'data-act': 'tray-del', text: '×', onclick: () => removeItem(idx) }))
      );
      grid.append(card);
    });
  };

  const moveItem = (idx, dir) => {
    const j = idx + dir;
    if (j < 0 || j >= c.pages.length) return;
    const a = c.pages[idx], b = c.pages[j];
    [c.pages[idx], c.pages[j]] = [b, a];
    const ia = S.pages.findIndex(e => e.key === a.key), ib = S.pages.findIndex(e => e.key === b.key);
    if (ia >= 0 && ib >= 0) [S.pages[ia], S.pages[ib]] = [S.pages[ib], S.pages[ia]];
    emit('pages'); S.dirty = true; updateChrome(); syncThumbBadge(); render();
  };

  const removeItem = (idx) => {
    const [r] = c.pages.splice(idx, 1);
    const i = S.pages.findIndex(e => e.key === r.key);
    if (i >= 0) S.pages.splice(i, 1);
    if (!S.pages.length) { showEmpty(true); S.dirty = false; } else S.dirty = true;
    emit('pages'); updateChrome(); syncThumbBadge(); render();
  };

  applyBtn.onclick = async () => {
    if (c.photo || !c.pages.length) return;
    applyBtn.disabled = true; applyBtn.textContent = 'Applying…';
    try {
      const entries = c.pages.map(p => S.pages.find(e => e.key === p.key)).filter(Boolean);
      const qObj = scanQuality(batchQual);
      const n = await reapplyFilterToPages(entries, batchMode, qObj.q);
      prefs.mode = batchMode; rememberLook();
      syncThumbBadge(); render();
      toast(`Applied ${MODES.find(m => m[0] === batchMode)?.[1] || batchMode} (${qObj.label}) to ${n} page${n === 1 ? '' : 's'}.`);
    } catch (e) { toast('Could not apply filter: ' + (e.message || e), true); }
    finally { applyBtn.disabled = false; applyBtn.textContent = 'Apply to all'; }
  };

  const box = el('div', { class: 'cam-tray', role: 'dialog', 'aria-label': 'Scanned pages tray' },
    titleEl,
    grid,
    c.photo ? null : el('div', { class: 'cam-tray-filter' }, modeBar, qualBar, applyBtn),
    el('div', { class: 'cam-row cam-review-acts' },
      el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'tray-more', text: 'Add more', onclick: () => closeSessionTray() }),
      el('button', { type: 'button', class: 'cam-chip big pri', 'data-act': 'tray-save', text: 'Save PDF', onclick: () => { closeSessionTray(); closeLive(); } }))
  );
  c.trayBox = box; c.root.dataset.mode = 'review'; c.root.append(box);
  render();
}

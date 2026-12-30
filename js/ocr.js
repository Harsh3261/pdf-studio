// Searchable scans (OCR), all on this device. Tesseract – the open-source text-recognition engine – compiled to
// WebAssembly, with its English model, ships with the app (vendor/tesseract): pages are read here, nothing is uploaded.
// The words found are kept with the page (e.ocr) and written into the saved PDF as an invisible text layer exactly over
// the picture – as scanners and OCR tools do – so the PDF can be searched, selected and copied in any app, and Search
// and Copy text find the words here too. The pages look exactly the same.
import { el, CANVAS_MAX, freeCanvas, isTouch, solid, easeMemory } from './lib.js?v=3.13.0';
import { S, checkpoint, emit, pageMeta, pictureOf } from './state.js?v=3.13.0';
import { openSheet, closeSheet, toast, modal } from './ui.js?v=3.13.0';
import { icon } from './icons.js?v=3.13.0';
import { V, scrollToPage } from './viewer.js?v=3.13.0';
import * as Reader from './reader.js?v=3.13.0';
import { fuse, finish } from './ocrfuse.js?v=3.13.0';
import * as Prep from './ocrprep.js?v=3.13.0';
import { updateChrome } from './app.js?v=3.13.0';

const SIMD = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; } })();
const DPI = 300, MAX_SIDE = 3500;
let wk = null, onProgress = null, letGo = false, up = false, pulse = null; // up: the engine is loaded (a slow first download is no sign of trouble); letGo: shut the engine down once the last page being read is done
function worker() {
  const base = new URL('../vendor/tesseract/', import.meta.url).href;
  return wk ??= import('../vendor/tesseract/tesseract.esm.min.js?v=3.13.0').then(({ default: Tesseract }) => Tesseract.createWorker('eng', 1, {
    workerPath: new URL('../vendor/tesseract/worker.min.js?v=3.13.0', import.meta.url).href,
    corePath: base + (SIMD ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'), // SIMD: iPhone iOS 16.4+, current browsers
    langPath: base + 'lang', gzip: true, cacheMethod: 'none', workerBlobURL: false,
    logger: (m) => { pulse?.(); if (m.status === 'recognizing text') onProgress?.(m.progress); },
  })).then(w => { up = true; pulse?.(); return w; });
}
// is a word worth a look? Both readings did not agree on it, and it holds a number, or neither was sure of it
const doubt = (t, w) => /[\p{L}\p{N}]/u.test(t) && (/\d/.test(t) ? w.confidence < 93 : w.confidence < 85);
// Hand the engine's memory back. Never under a page still being read – by whoever asked for it: that read would wait for an
// answer for ever (3.1.3: Edit's own reading ended and the panel stood at “Reading page 1… 100%”). Then the last one does it.
export async function stop() {
  if (reading.size) { letGo = true; return; }
  const w = wk; wk = null; psmNow = null; letGo = false; up = false; Reader.stop();
  if (w) try { await (await w).terminate(); } catch { }
}

// ---- which pages can be read ----
const basePic = (e) => (e.objs || []).find(o => o.base && o.type === 'image');
export async function pageHasText(e) {
  if (!e.src) return false;
  try { const m = await pageMeta(e); return (await m.page.getTextContent()).items.some(it => it.str && it.str.trim()); } catch { return true; }
}
export async function picturePages() { // pages that are pictures with no text: scans, photos, image-only PDF pages
  const out = [];
  for (const e of S.pages) { if (!e.src && !basePic(e)) continue; if (!(await pageHasText(e))) out.push(e); }
  return out;
}

// a PDF page with nothing on it as shown (a blank verso – printer's marks outside its crop box at most) has no words to
// read: reading it by itself in Edit only to say "No text was found on the picture pages" was noise (2.46.0)
async function looksBlank(e) {
  if (!e.src) return false;
  try {
    const m = await pageMeta(e), vp0 = m.page.getViewport({ scale: 1 }), vp = m.page.getViewport({ scale: Math.min(1, 160 / Math.max(vp0.width, vp0.height)) });
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(vp.width)); c.height = Math.max(1, Math.ceil(vp.height));
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await m.page.render({ canvasContext: g, viewport: vp }).promise;
    const d = g.getImageData(0, 0, c.width, c.height).data; let ink = 0;
    for (let i = 0; i < d.length && ink < 3; i += 4) if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) ink++;
    c.width = c.height = 0; return ink < 3;
  } catch { return false; }
}

// ---- one page → upright canvas + mapping from canvas pixels back to page units ----
async function pageImage(e) {
  const r = await pageImage0(e); if (solid(r.canvas)) return r; freeCanvas(r.canvas); await easeMemory();
  const q = await pageImage0(e, 0.7); if (solid(q.canvas)) return q; freeCanvas(q.canvas); throw new Error('this page is too large to read on this device right now');
}
async function pageImage0(e, less = 1) {
  const rot = (((e.src ? (await pageMeta(e)).rotate : 0) + (e.rot || 0)) % 360 + 360) % 360;
  const cap = (w, h, k) => less * Math.min(k, MAX_SIDE / Math.max(w, h), Math.sqrt(Math.min(CANVAS_MAX, 12e6) / (w * h)));
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  if (e.src) {
    const m = await pageMeta(e), vp0 = m.page.getViewport({ scale: 1, rotation: rot }), k = cap(vp0.width, vp0.height, DPI / 72), vp = m.page.getViewport({ scale: k, rotation: rot });
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await m.page.render({ canvasContext: g, viewport: vp }).promise;
    return { canvas: c, toPage: (u, v) => vp.convertToPdfPoint(u, v), dpi: k * 72 };
  }
  // a photo / scan page, or a blank page (possibly containing pasted/inserted images)
  const o = basePic(e), Wp = e.blank?.w || 612, Hp = e.blank?.h || 792;
  const loadImg = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('picture could not be read')); i.src = url; });
  const applyRot = (W, H) => {
    c.width = Math.ceil(rot % 180 ? H : W); c.height = Math.ceil(rot % 180 ? W : H);
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    if (rot === 90) { g.translate(H, 0); g.rotate(Math.PI / 2); } else if (rot === 180) { g.translate(W, H); g.rotate(Math.PI); } else if (rot === 270) { g.translate(0, W); g.rotate(-Math.PI / 2); }
  };
  const makeToPage = (k) => rot === 90 ? (u, v) => [v / k, u / k] : rot === 180 ? (u, v) => [Wp - u / k, v / k] : rot === 270 ? (u, v) => [Wp - v / k, Hp - u / k] : (u, v) => [u / k, Hp - v / k];
  if (o) {
    const a = S.assets.get(o.asset);
    if (!a?.url) throw new Error('the page image is no longer available');
    const img = await loadImg(a.url);
    const rw = Math.max(1, o.rect[2] - o.rect[0]);
    const k = cap(rot % 180 ? Hp : Wp, rot % 180 ? Wp : Hp, (a.w || img.naturalWidth) / rw), W = Wp * k, H = Hp * k;
    applyRot(W, H);
    g.drawImage(img, o.rect[0] * k, (Hp - o.rect[3]) * k, (o.rect[2] - o.rect[0]) * k, (o.rect[3] - o.rect[1]) * k);
    img.src = '';
    return { canvas: c, toPage: makeToPage(k), dpi: Math.max(72, Math.min(600, k * 72)) };
  }
  // blank page: render at 300 dpi and draw any non-base images placed on it (so pasted screenshots/photos can be OCR'd too)
  const k = cap(rot % 180 ? Hp : Wp, rot % 180 ? Wp : Hp, DPI / 72), W = Wp * k, H = Hp * k;
  applyRot(W, H);
  for (const imObj of (e.objs || []).filter(x => x.type === 'image' && x.asset && x.rect)) {
    const a = S.assets.get(imObj.asset); if (!a?.url) continue;
    try {
      const img = await loadImg(a.url);
      g.drawImage(img, imObj.rect[0] * k, (Hp - imObj.rect[3]) * k, (imObj.rect[2] - imObj.rect[0]) * k, (imObj.rect[3] - imObj.rect[1]) * k);
      img.src = '';
    } catch { }
  }
  return { canvas: c, toPage: makeToPage(k), dpi: Math.max(72, Math.min(600, k * 72)) };
}

// a number read with a letter in it (4.5O0, l2.5, 2S0): the letter the digit looks like, put back (2.43.6) – only in a
// word of digits with at most one such letter, so words (SOLO, Oil, IS) are never touched
const LOOK = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', g: '9' };
export function fixDigits(t) {
  const m = /^([(\[]?[Ø⌀±+\-]?)(.*?)([)\],;:]?(?:mm|in|°|%)?[)\],;:]?)$/.exec(t); if (!m) return t;
  const core = m[2]; if (core.length < 2 || !/\d/.test(core)) return t;
  const odd = [...core].filter(ch => !/[\d.,\-+/]/.test(ch)); if (!odd.length || odd.length > 1 || !LOOK[odd[0]]) return t;
  if ((core.match(/\d/g) || []).length < Math.max(2, core.length - 2)) return t; // (mostly digits)
  if (/^[A-Za-z]/.test(core) && !/^[lIOo|][\d.,]/.test(core)) return t; // (a part or grade code: A36, S355 stay)
  return m[1] + core.replace(/[A-Za-z|]/g, ch => LOOK[ch] || ch) + m[3];
}
// a word as the engine gave it → as it was printed: digits, and the marks its English model does not know (3.0.0)
export function fixWord(t) {
  t = t.replace(/^\+£(?=\.?\d)/, '±').replace(/^[£+x]\s?(?=\.\d{2,}$)/, '±').replace(/^£(?=\d*\.\d+)/, '±').replace(/^[@©®](?=\.?\d)/, 'Ø').replace(/^Ibs?(?=[.,;]?$)/, (m) => 'l' + m.slice(1));
  return fixDigits(t);
}
// a unit or tolerance sign the English model reads as other letters, put right from the words around it (1.7.1):
// "0.4 ym", "0.4 um" → 0.4 µm, "Ra 0.4 pm" → µm (a surface finish, never picometres), and a lone "+"
// between a size and a much smaller decimal ("1.250 + 0.002 in") → ± – the shape search (ocrprep.js) misses some
// type faces. A real sum (2 + 3, 1.5 + 0.75 without a tolerance's size) is left as it is.
const NUM = /^[(\[]?[Ø⌀]?(\d*[.,]?\d+)$/;
export function fixLine(ts) {
  const out = ts.slice(), val = (s) => { const m = NUM.exec(s || ''); return m ? parseFloat(m[1].replace(',', '.')) : NaN; };
  for (let i = 0; i < out.length; i++) {
    const t = out[i], p = out[i - 1], n = out[i + 1];
    const u = /^(\d*[.,]?\d+)?([ypu])(m|in)([.,;:)]?)$/.exec(t);
    if (u && (u[1] || !isNaN(val(p))) && (u[2] !== 'p' || out.slice(Math.max(0, i - 3), i).some(w => /^R[aqz]:?$/.test(w)))) out[i] = (u[1] || '') + 'µ' + u[3] + u[4];
    else if (/^[+£]$/.test(t)) {
      const a = val(p), b = /^(\d*[.,]\d{2,})(?:mm|in|"|°)?[.,;:)]?$/.exec(n || '');
      const bv = b ? parseFloat(b[1].replace(',', '.')) : NaN;
      if (!isNaN(a) && bv > 0 && bv <= 1 && bv * 4 <= a) out[i] = '±';
    }
  }
  return out;
}
// the engine is told the picture's real resolution (else it guesses it, and reads small type worse)
// how the engine looks at the picture (2.44.4): a whole page in its own page-layout mode (columns, tables and forms
// found as they are – the web engine's default treats the page as one block of text, which garbles forms); its
// second look at marks set against coloured bands in the sparse-text mode
let psmNow = null;
async function psmTo(w, m) { if (psmNow === m) return; try { await w.setParameters({ tessedit_pageseg_mode: m }); psmNow = m; } catch { } }
async function dpiTo(w, dpi) { try { await w.setParameters({ user_defined_dpi: String(Math.round(dpi)) }); } catch { } }

// Uneven light (a shadow across a photo, a dark corner): the engine turns the page black and white by one threshold,
// so a shaded side went solid black and nothing was read (2.46.5). The paper's own brightness, measured in blocks
// (the bright end of each block), smoothed and divided out: the paper comes out even, the letters stay dark. Only
// where the paper's brightness really varies across the page – a plain scan is read as it is.
function evenLight(canvas) {
  const W = canvas.width, H = canvas.height; if (W < 64 || H < 64) return null;
  let img; try { img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H); } catch { return null; }
  const d = img.data, B = Math.max(24, Math.round(Math.min(W, H) / 40)), bw = Math.ceil(W / B), bh = Math.ceil(H / B), bg = new Float32Array(bw * bh);
  const lum = (i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const hist = new Uint32Array(64); let n = 0;
    for (let y = by * B; y < Math.min(H, by * B + B); y += 2) for (let x = bx * B; x < Math.min(W, bx * B + B); x += 2) { hist[lum((y * W + x) * 4) >> 2]++; n++; }
    let acc = 0, k = 63; for (; k > 0; k--) { acc += hist[k]; if (acc >= n * 0.1) break; } // the brightest tenth: the paper
    bg[by * bw + bx] = (k + 0.5) * 4;
  }
  // smoothed (3 × 3 blocks, twice)
  for (let pass = 0; pass < 2; pass++) { const c = bg.slice(); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let s = 0, m = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const yy = y + j, xx = x + i; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) { s += c[yy * bw + xx]; m++; } } bg[y * bw + x] = s / m; } }
  let lo = 255, hi = 0; for (const v of bg) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 28 || hi < 60) return null; // even enough (or a dark page): read as it is
  const out = document.createElement('canvas'); out.width = W; out.height = H; const g = out.getContext('2d'), o = g.createImageData(W, H), od = o.data;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(bh - 1.001, Math.max(0, y / B - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(bw - 1.001, Math.max(0, x / B - 0.5)), x0 = Math.floor(fx), tx = fx - x0;
      const p = bg[y0 * bw + x0] * (1 - tx) * (1 - ty) + bg[y0 * bw + x0 + 1] * tx * (1 - ty) + bg[(y0 + 1) * bw + x0] * (1 - tx) * ty + bg[(y0 + 1) * bw + x0 + 1] * tx * ty;
      const i = (y * W + x) * 4, v = Math.min(255, lum(i) * 255 / Math.max(30, p));
      od[i] = od[i + 1] = od[i + 2] = v; od[i + 3] = 255;
    }
  }
  g.putImageData(o, 0, 0); return out;
}
// ---- read one page → words in page units ----
// each word: t (text), a / b (start / end of its baseline), h (height), c (confidence 0–100), l (line number)
// One page at a time, in turn: the engine is shared. A page already being read is not read twice – whoever asks for it meanwhile
// gets the same words. An engine that gives no sign of life for a minute (counted only while the app is awake) is given up.
const reading = new Map(); // page → { p, watch }
let turn = Promise.resolve();
export function readPage(e, progress) {
  const look = `${e.rot || 0}|${e.crop || ''}|${(e.objs || []).filter(o => o.type === 'image').map(o => o.asset + ':' + o.rect).join()}`;
  const on = reading.get(e); if (on?.look === look) { if (progress) on.watch.add(progress); return on.p; }
  const job = { look, watch: new Set(progress ? [progress] : []) };
  job.p = turn.then(() => alive((tick) => readNow(e, (f) => { tick(); for (const w of job.watch) w(f); })))
    .finally(() => { if (reading.get(e) === job) reading.delete(e); if (letGo && !reading.size) return stop(); });
  reading.set(e, job); turn = job.p.catch(() => { });
  return job.p;
}
// the letters of a row of boxes on a scan (3.7.2), where the scan's own words say nothing of them: each box's inside (a small canvas, or null for an empty
// box) set side by side as one line, without the box lines, and read → a letter per box, '' where none was made out
export function readCells(cells) {
  const H = 60, GAP = 46, n = cells.length; let x = 60; const put = cells.map((c) => { if (!c) { return null; } const k = H / c.height, w = Math.max(6, Math.round(c.width * k)), q = [x, w]; x += w + GAP; return q; }), c = document.createElement('canvas'); c.width = x + 60; c.height = H + 70; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; cells.forEach((q, i) => { if (q) g.drawImage(q, put[i][0], 35, put[i][1], H); });
  const was = up, key = {}; reading.set(key, { watch: new Set() });
  const p = turn.then(() => alive(async () => {
    const png = await new Promise(r => c.toBlob(r, 'image/png')), w = await worker(), out = cells.map(() => ''), sure = cells.map(() => 0); freeCanvas(c); await dpiTo(w, 150);
    for (const psm of ['7', '11']) { await psmTo(w, psm); const { data } = await w.recognize(png, {}, { text: true, blocks: true });
      for (const bl of data.blocks || []) for (const pa of bl.paragraphs || []) for (const li of pa.lines || []) for (const wd of li.words || []) for (const s of wd.symbols || []) { const m = (s.bbox.x0 + s.bbox.x1) / 2, i = put.findIndex(q => q && m > q[0] - GAP / 2 && m < q[0] + q[1] + GAP / 2); if (i < 0 || !s.text.trim() || s.confidence <= sure[i]) continue; out[i] = s.text.trim()[0]; sure[i] = s.confidence; }
      if (out.filter(Boolean).length === put.filter(Boolean).length && Math.min(...sure.filter((_, i) => put[i])) > 80) break; }
    return out.map((t, i) => sure[i] >= 35 ? t : '');
  })).finally(() => { reading.delete(key); if ((letGo || !was) && !reading.size) return stop(); });
  turn = p.catch(() => { }); return p;
}
async function alive(work) {
  let quiet = 0, t = 0; pulse = () => { quiet = 0; };
  try {
    return await Promise.race([work(pulse), new Promise((_, no) => { t = setInterval(() => { if (up && ++quiet >= 100) { const w = wk; wk = null; up = false; psmNow = null; w?.then(x => x.terminate()).catch(() => { }); no(new Error('it stopped answering – please try again')); } }, 1000); })]);
  } finally { clearInterval(t); pulse = null; }
}
async function readNow(e, progress) {
  let later = null;
  if (!e.src && !basePic(e) && !(e.objs || []).some(x => x.type === 'image' && x.asset && x.rect)) {
    progress?.(1);
    return { words: [], conf: 0 };
  }
  const { canvas, toPage, dpi } = await pageImage(e);
  try {
    onProgress = progress;
    // the engine gets its own encoded copy, so freeing the canvas (done, or Stop) can never race with its reading
    const even = evenLight(canvas); // (uneven light evened out first, 2.46.5)
const pre = await Prep.prepare(even || canvas).catch((err) => { console.warn('ocr prepare', err); return null; }); // (grain smoothed; Ø ± ° found by their shape, 1.7.0)
    const png = await new Promise(r => (pre?.canvas || even || canvas).toBlob(r, 'image/png')); if (even) freeCanvas(even); if (pre?.canvas) freeCanvas(pre.canvas);
    if (!png) throw new Error('this page is too large to read on this device');
    // light words on a coloured or dark band (a white label on a purple button, 2.44.1): the engine reads the page as it
    // is and misses them, so the light pixels alone are read again as dark words on white – only where the page has
    // some light marks but is not mostly light paper (a plain scanned letter skips this and costs nothing more)
    const light = lightMarks(canvas), pic = Reader.state() === 'on' ? Reader.snap(canvas) : null; // (the stronger reader's own picture of the page, 3.5.0)
    if (pic && progress) { const p0 = progress; progress = (f) => p0(f * 0.5); onProgress = progress; later = (f) => p0(0.5 + f * 0.5); }
    freeCanvas(canvas);
    const recog = (img, psm) => { const job = (async () => { const w = await worker(); await dpiTo(w, dpi); await psmTo(w, psm); return w.recognize(img, {}, { text: true, blocks: true }); })(); return job; };
    const words = [], boxes = []; let line = 0;
    // the engine's words, flat, each with its line
    const flat = (data) => { const out = []; for (const bl of data.blocks || []) for (const pa of bl.paragraphs || []) for (const li of pa.lines || []) for (const w of li.words || []) if ((w.text || '').trim()) out.push({ text: w.text.trim(), confidence: w.confidence, bbox: w.bbox, symbols: w.symbols, li }); return out; };
    const take = (list, skip) => {
      let was = null, any = false;
      for (const w of list) {
        if (w.li !== was) { if (any) line++; was = w.li; any = false; }
        const li = w.li, t = w.base ? w.text : fixWord(w.text), { x0, y0, x1, y1 } = w.bbox; if (!t || w.confidence < 20) continue;
        if (skip && boxes.some(q => (x0 + x1) / 2 > q[0] && (x0 + x1) / 2 < q[2] && (y0 + y1) / 2 > q[1] && (y0 + y1) / 2 < q[3])) continue; // (read already)
        if (skip && w.confidence < 60) continue;
        const by = Math.min(y1, Math.max(y0, (li?.baseline?.y0 ?? y1) + ((li?.baseline?.y1 ?? y1) - (li?.baseline?.y0 ?? y1)) * ((x0 + x1) / 2 - (li?.baseline?.x0 ?? x0)) / Math.max(1, (li?.baseline?.x1 ?? x1) - (li?.baseline?.x0 ?? x0))));
        const a = w.base ? toPage(w.base[0], w.base[1]) : toPage(x0, by), b = w.base ? toPage(w.base[2], w.base[3]) : toPage(x1, by), top = w.base ? toPage(0, 0) : toPage(x0, y0), bot = w.base ? toPage(0, w.tall) : toPage(x0, y1);
        const r = (v) => Math.round(v * 100) / 100;
        words.push({ t, a: a.map(r), b: b.map(r), h: r(Math.hypot(top[0] - bot[0], top[1] - bot[1])), c: Math.round(w.confidence), l: line, ...(w.two === false && doubt(t, w) ? { d: 1, ...(w.alt && w.alt !== t ? { alt: w.alt } : {}) } : {}) });
        if (!skip) boxes.push([x0, y0, x1, y1]); any = true;
      }
      if (any) line++;
    };
    let list = flat((await recog(png, '3')).data);
    // what no word covers, or only an unsure one, read once more by itself (3.0.0): short entries of a table, lone numbers
    const rest = Prep.leftover(pre, list);
    if (rest) {
      const rp = await new Promise(r => rest.toBlob(r, 'image/png')); freeCanvas(rest);
      const more = flat((await recog(rp, '11')).data).filter(w => w.confidence >= (/\d/.test(w.text) ? 30 : 50) && /[A-Za-z0-9]/.test(w.text)); // (an unsure number is better than none: its low sureness is kept with it)
      const hit = (p, q) => { const w = Math.min(p.bbox.x1, q.bbox.x1) - Math.max(p.bbox.x0, q.bbox.x0), h = Math.min(p.bbox.y1, q.bbox.y1) - Math.max(p.bbox.y0, q.bbox.y0); return w > 0 && h > 0 && w * h > 0.3 * Math.min((p.bbox.x1 - p.bbox.x0) * (p.bbox.y1 - p.bbox.y0), (q.bbox.x1 - q.bbox.x0) * (q.bbox.y1 - q.bbox.y0)); };
      for (const w of more) {
        const same = list.filter(q => hit(w, q)); if (same.some(q => q.confidence >= w.confidence) || (same.length && w.confidence < 55)) continue;
        const at = same.length ? list.indexOf(same[0]) : -1;
        // (on the row of words already read: it joins their line, in its place)
        const cy = (w.bbox.y0 + w.bbox.y1) / 2, h = w.bbox.y1 - w.bbox.y0, beside = same[0] || list.filter(q => cy > q.bbox.y0 && cy < q.bbox.y1 && Math.max(q.bbox.x0 - w.bbox.x1, w.bbox.x0 - q.bbox.x1) < h * 3).sort((p, q) => Math.min(Math.abs(p.bbox.x0 - w.bbox.x1), Math.abs(w.bbox.x0 - p.bbox.x1)) - Math.min(Math.abs(q.bbox.x0 - w.bbox.x1), Math.abs(w.bbox.x0 - q.bbox.x1)))[0];
        if (beside) w.li = beside.li;
        if (at >= 0) { list.splice(at, 1, w); list = list.filter(q => q === w || !same.includes(q)); }
        else if (beside) { let k = list.indexOf(beside); while (k < list.length && list[k].li === beside.li && list[k].bbox.x0 < w.bbox.x0) k++; while (k > 0 && list[k - 1].li === beside.li && list[k - 1].bbox.x0 > w.bbox.x0) k--; list.splice(k, 0, w); }
        else list.push(w);
      }
    }
    list = Prep.points(list, pre);
    if (pre?.marks.length) { list = Prep.putBack(list, pre.marks); const first = new Map(); list.forEach((w, i) => { if (!first.has(w.li)) first.set(w.li, i); }); const at = list.map((w) => [first.get(w.li), w.bbox.x0, w]); at.sort((p, q) => p[0] - q[0] || (p[2].li === q[2].li && p[2].li ? p[1] - q[1] : 0)); list = at.map(x => x[2]); }
    if (pre) { pre.lab = pre.L = null; }
    // the stronger reader's lines, made one with these words: where they differ the word is marked, with the other reading beside it
    const lines = pic ? await Reader.read(pic, later, { upright: true }) : null; if (lines?.length) list = fuse(list, lines);
    take(list, false);
    const lp = await light; if (lp && !lines?.length) take(flat((await recog(lp, '11')).data), true);
    { const by = new Map(); for (const w of words) { if (!by.has(w.l)) by.set(w.l, []); by.get(w.l).push(w); }
      for (const ln of by.values()) { const q = ln[ln.length >> 1], ux = q.b[0] - q.a[0], uy = q.b[1] - q.a[1]; ln.sort((a, b) => (a.a[0] - b.a[0]) * ux + (a.a[1] - b.a[1]) * uy); /* (along the line, also one that stands up) */ fixLine(ln.map(w => w.t)).forEach((t, i) => { ln[i].t = t; }); } }
    if (lines?.length) finish(words);
    return { words, conf: words.length ? Math.round(words.reduce((s, w) => s + w.c, 0) / words.length) : 0 };
  } finally { onProgress = null; freeCanvas(canvas); }
}
// the page's marks measured against the colour right around them, as dark marks on white (a PNG) – words on a coloured
// button or band (dark on purple, white on dark) come out as plain dark words – or null when the page is plain light
// paper (nothing more to find). The background of each small block: the middle value of the blocks around it.
function lightMarks(canvas) {
  const W = canvas.width, H = canvas.height; if (!W || !H) return null;
  let d; try { d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data; } catch { return null; }
  const Y = new Uint8Array(W * H); for (let i = 0, j = 0; j < W * H; i += 4, j++) Y[j] = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
  const B = Math.max(8, Math.round(Math.min(W, H) / 80)), gw = Math.ceil(W / B), gh = Math.ceil(H / B), med = new Uint8Array(gw * gh), hist = new Uint32Array(64);
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    hist.fill(0); let n = 0; const x1 = Math.min(W, bx * B + B), y1 = Math.min(H, by * B + B);
    for (let y = by * B; y < y1; y += 2) for (let x = bx * B; x < x1; x += 2) { hist[Y[y * W + x] >> 2]++; n++; }
    let k = 0, acc = 0; while (k < 63 && (acc += hist[k]) < n / 2) k++; med[by * gw + bx] = k * 4 + 2;
  }
  const bg = new Uint8Array(gw * gh), v = []; let dark = 0;
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    v.length = 0; for (let y = Math.max(0, by - 2); y <= Math.min(gh - 1, by + 2); y++) for (let x = Math.max(0, bx - 2); x <= Math.min(gw - 1, bx + 2); x++) v.push(med[y * gw + x]);
    v.sort((p, q) => p - q); const m = v[v.length >> 1]; bg[by * gw + bx] = m; if (m < 170) dark++;
  }
  if (dark / (gw * gh) < 0.03) return null; // (plain light paper: the first reading has it all)
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), out = g.createImageData(W, H), o = out.data;
  for (let y = 0, i = 0; y < H; y++) { const row = ((y / B) | 0) * gw; for (let x = 0; x < W; x++, i += 4) { const val = Math.abs(Y[y * W + x] - bg[row + ((x / B) | 0)]) > 60 ? 0 : 255; o[i] = o[i + 1] = o[i + 2] = val; o[i + 3] = 255; } }
  g.putImageData(out, 0, 0);
  return new Promise(r => c.toBlob(b => { freeCanvas(c); r(b); }, 'image/png'));
}

// ---- text of an OCR'd page for Search: string + where each word sits ----
export function ocrText(e) {
  let str = ''; const spans = []; let last = -1;
  for (const w of e.ocr?.words || []) {
    if (str) str += w.l !== last ? '\n' : ' ';
    spans.push({ start: str.length, end: str.length + w.t.length, w }); str += w.t; last = w.l;
  }
  return { str, spans };
}
// boxes (rects + quads) covering characters a..b of ocrText(e).str
export function ocrRects(spans, a, b) {
  const rects = [], quads = [];
  for (const s of spans) {
    const x0 = Math.max(a, s.start), x1 = Math.min(b, s.end); if (x1 <= x0) continue;
    const { a: p, b: q, h } = s.w, n = s.end - s.start, f0 = (x0 - s.start) / n, f1 = (x1 - s.start) / n;
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, nx = -uy * h, ny = ux * h;
    const s0 = [p[0] + (q[0] - p[0]) * f0, p[1] + (q[1] - p[1]) * f0], s1 = [p[0] + (q[0] - p[0]) * f1, p[1] + (q[1] - p[1]) * f1];
    const pts = [[s0[0] + nx, s0[1] + ny], [s1[0] + nx, s1[1] + ny], s0, s1]; // top-left, top-right, bottom-left, bottom-right
    quads.push(pts.flat()); const xs = pts.map(v => v[0]), ys = pts.map(v => v[1]);
    rects.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return { rects, quads };
}

// ---- the panel ----
const fmt = (n) => n.toLocaleString();
export async function openOcr({ pages: only, auto = false } = {}) {
  if (!S.pages.length) return;
  const pics = only || await picturePages(), cur = S.pages[V.current];
  const done = pics.filter(e => e.ocr), todo = pics.filter(e => !e.ocr);
  const st = { scope: only ? 'given' : todo.length ? 'todo' : 'this', running: false, stop: false };
  openSheet('Searchable text (OCR)', (b) => {
    const body = el('div', { class: 'col' });
    const list = (es) => es.map(e => S.pages.indexOf(e) + 1).join(', ');
    const intro = () => {
      body.replaceChildren();
      if (!pics.length && !cur) return;
      const onlyBlank = S.pages.every(e => !e.src && !basePic(e));
      body.append(el('p', { class: 'hint', text: pics.length
        ? `${pics.length === S.pages.length ? (pics.length > 1 ? 'All ' + pics.length + ' pages are pictures' : 'This page is a picture') : pics.length + ' of ' + S.pages.length + ' page' + (S.pages.length > 1 ? 's are pictures' : ' is a picture')} (${pics.length > 1 ? 'scans or photos' : 'a scan or photo'}) with no text${pics.length < S.pages.length ? ` – page${pics.length > 1 ? 's' : ''} ${list(pics)}` : ''}.${done.length ? ` ${done.length} already read.` : ''}`
        : onlyBlank
          ? 'No scanned or photo pages were found. You can still run OCR on images placed on this page.'
          : 'Every page already has text – nothing needs reading. You can still read this page again.' }));
      body.append(el('p', { class: 'hint', text: 'Reading finds the words in the picture so Search and Copy text find them, and the saved PDF can be searched in any app. The text layer is invisible – the pages look the same. English; runs on this device.' }));
      const opts = [];
      if (only) opts.push(['given', `The ${only.length} new page${only.length > 1 ? 's' : ''}`]);
      if (!only && todo.length) opts.push(['todo', `Picture pages not read yet (${todo.length})`]);
      if (!only && done.length) opts.push(['all', `All picture pages again (${pics.length})`]);
      opts.push(['this', `This page (${S.pages.indexOf(cur) + 1})`]);
      if (!opts.some(o => o[0] === st.scope)) st.scope = opts[0][0];
      const g = el('div', { class: 'seg wrap', role: 'group' }, ...opts.map(([v, l]) => el('button', { type: 'button', 'data-v': v, 'aria-pressed': String(st.scope === v), text: l, onclick: () => { st.scope = v; for (const x of g.children) x.setAttribute('aria-pressed', String(x.dataset.v === v)); } })));
      const left = doubts().length;
      body.append(g, careful(), ...(left ? [el('button', { type: 'button', class: 'btn big wide', 'data-act': 'ocr-check', html: icon('view') + `<span>Check ${left} doubtful word${left > 1 ? 's' : ''}</span>`, onclick: () => openDoubts() })] : []), el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'ocr-run', html: icon('search') + '<span>Read text</span>', onclick: () => run() })));
    };
    // careful reading: a second, stronger reader beside the usual one (3.5.0)
    const careful = () => {
      const s = Reader.state(); if (s === 'none') return ''; st.careful ??= s === 'on';
      const c = el('input', { type: 'checkbox', 'data-act': 'ocr-careful' }); c.checked = !!st.careful; const note = el('small', { text: s === 'on' ? 'A second, stronger reader checks every word. A page takes a few seconds longer.' : s === 'stopped' ? 'Switched off: this browser closed the page the last time it ran (too little memory). You can try it again.' : `A second, stronger reader checks every word: far better on blurred, dark, small or handwritten text. Gets ${Reader.SIZE} MB the first time, then works offline. Nothing leaves this device.` });
      c.onchange = () => { st.careful = c.checked; if (!c.checked) Reader.turnOff(); }; return el('label', { class: 'chk' }, c, el('span', {}, el('span', { text: 'Careful reading' }), note));
    };
    const run = async () => {
      const targets = st.again ? st.again : st.scope === 'given' ? only : st.scope === 'todo' ? todo : st.scope === 'all' ? pics : [cur];
      st.running = true; st.stop = false;
      // Stop ends the wait itself: a read the engine is shut down in the middle of never finishes on its own
      const stopped = new Promise((_, rej) => { st.abort = rej; }); stopped.catch(() => { });
      const bar = el('div', { class: 'ocr-bar' }, el('span')), status = el('p', { class: 'hint', role: 'status', 'aria-live': 'polite', text: 'Starting the text reader…' });
      body.replaceChildren(status, bar, el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn big wide', 'data-act': 'ocr-stop', text: 'Stop', onclick: () => { st.stop = true; status.textContent = 'Stopping…'; st.abort?.(new Error('stopped')); stop(); } })));
      const results = new Map(); let failed = null, got = '';
      if (st.careful && Reader.state() !== 'on') { // asked for, not here yet: fetched first (once)
        const ab = new AbortController(); stopped.catch(() => ab.abort());
        try { await Promise.race([Reader.turnOn((f) => { bar.firstChild.style.width = (f * 100).toFixed(1) + '%'; status.textContent = `Getting the stronger reader (${Reader.SIZE} MB, only this once)… ${Math.round(f * 100)}%`; }, ab.signal), stopped]); }
        catch (err) { if (!st.stop) { console.warn(err); got = ` The stronger reader could not be fetched (${navigator.onLine === false ? 'no connection' : err.message || err}) – read with the usual one.`; } }
      }
      for (let i = 0; i < targets.length && !st.stop; i++) {
        const e = targets[i], show = (f) => { const t = (i + f) / targets.length; bar.firstChild.style.width = (t * 100).toFixed(1) + '%'; status.textContent = `Reading page ${Math.max(0, S.pages.findIndex(p => p.key === e.key)) + 1}${targets.length > 1 ? ` (${i + 1} of ${targets.length})` : ''}… ${Math.round(t * 100)}%`; };
        show(0);
        try {
          let at = pictureOf(e), r = await Promise.race([readPage(e, show), stopped]);
          const now = S.pages.find(p => p.key === e.key) || e; if (pictureOf(now) !== at) r = await Promise.race([readPage(now, show), stopped]); // (its size or corners were changed meanwhile, 3.13.0)
          results.set(e, r);
        }
        catch (err) { if (!st.stop) { failed = err; console.warn(err); } break; }
      }
      await stop(); st.running = false; // hand the engine's memory back
      // (Undo while it read: the pages are other objects now – found again by their key, 3.3.1; “Page 0 was hard to read”)
      for (const [e, r] of [...results]) { const now = S.pages.find(p => p.key === e.key); if (now !== e) { results.delete(e); if (now) results.set(now, r); } }
      if (results.size) { checkpoint(); for (const [e, r] of results) e.ocr = { words: r.words, conf: r.conf, n: r.words.length }; S.dirty = true; emit('pages'); updateChrome(); }
      const words = [...results.values()].reduce((s, r) => s + r.words.length, 0), weak = [...results].filter(([, r]) => r.words.length && r.conf < 70).map(([e]) => S.pages.indexOf(e) + 1), none = [...results].filter(([, r]) => !r.words.length).map(([e]) => S.pages.indexOf(e) + 1);
      const msg = (results.size ? `Read ${results.size} page${results.size > 1 ? 's' : ''}: ${fmt(words)} word${words === 1 ? '' : 's'} found.` : 'Nothing was read.')
        + (st.stop && results.size < targets.length ? ` Stopped – ${targets.length - results.size} page${targets.length - results.size > 1 ? 's' : ''} not read.` : '')
        + got + (Reader.state() === 'on' && Reader.lastError && results.size ? ' The stronger reader could not run this time; the usual one did the reading.' : '')
        + (failed ? ` The text reader failed: ${failed.message || failed}.` : '')
        + (none.length ? ` No text found on page${none.length > 1 ? 's' : ''} ${none.join(', ')}.` : '')
        + (weak.length ? ` Page${weak.length > 1 ? 's' : ''} ${weak.join(', ')} ${weak.length > 1 ? 'were' : 'was'} hard to read (blurred, small or faint text) – some words may be missed.` : '');
      const unsure = doubts([...results.keys()]).length, low = [...results.values()].reduce((s, r) => s + r.words.filter(w => w.c < 78).length, 0), hard = weak.length || unsure > Math.max(6, words * 0.08) || low > Math.max(3, words * 0.12);
      body.replaceChildren(el('p', { class: 'hint ocr-result', text: msg }),
        ...(hard && words && Reader.supported && Reader.state() !== 'on' ? [el('p', { class: 'hint', text: 'Careful reading does much better on pages like this: a second, stronger reader checks every word.' }), el('button', { type: 'button', class: 'btn big wide', 'data-act': 'ocr-careful-again', text: `Read again carefully (gets ${Reader.SIZE} MB, once)`, onclick: () => { st.careful = true; st.again = targets; run(); } })] : []),
        ...(unsure ? [el('button', { type: 'button', class: 'btn big wide', 'data-act': 'ocr-check', html: icon('view') + `<span>Check ${unsure} doubtful word${unsure > 1 ? 's' : ''}</span>`, onclick: () => openDoubts([...results.keys()]) })] : []),
        ...(words ? [el('p', { class: 'hint', text: 'Search and Copy text now find these words; save to keep them in the PDF (searchable in any app). Undo removes them.' })] : []),
        el('div', { class: 'save-actions' },
          ...(words ? [el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'ocr-search', html: icon('search') + '<span>Search</span>', onclick: () => { closeSheet(); window.__pdfstudio?.Panels.action('search'); } })] : []),
          el('button', { type: 'button', class: 'btn big wide', 'data-act': 'ocr-done', text: 'Done', onclick: () => closeSheet() })));
      if (failed) toast('The text reader could not run: ' + (failed.message || failed), true);
    };
    b.append(body); intro();
    if (auto) run();
  }, { kind: 'ocr', onClose: () => { if (st.running) { st.stop = true; st.abort?.(new Error('stopped')); stop(); } } });
}
// ---- words worth a look (3.5.0): where the two readings differ, or neither was sure – numbers first ----
export const doubts = (pages = S.pages) => pages.flatMap(e => (e.ocr?.words || []).map((w, i) => ({ e, w, i })).filter(x => x.w.d));
// the word cut out of the page's picture, with a little of what is around it
async function cutWords(e, list, onCut) {
  const { canvas, toPage } = await pageImage(e);
  try { // (page → picture: the other way round, from three points)
    const o = toPage(0, 0), x = toPage(100, 0), y = toPage(0, 100), a = (x[0] - o[0]) / 100, b = (x[1] - o[1]) / 100, c = (y[0] - o[0]) / 100, d = (y[1] - o[1]) / 100, D = a * d - b * c, at = (p) => [((p[0] - o[0]) * d - (p[1] - o[1]) * c) / D, ((p[1] - o[1]) * a - (p[0] - o[0]) * b) / D], k = 1 / Math.hypot(a, b);
    for (const it of list) {
      const { w } = it, A = at(w.a), B = at(w.b), h = Math.max(8, w.h * k), t = Math.atan2(B[1] - A[1], B[0] - A[0]), len = Math.hypot(B[0] - A[0], B[1] - A[1]), padX = h * 2.2, W = len + 2 * padX, H = h * 2.1, z = Math.min(3, 60 / H * 1.6), v = document.createElement('canvas'); v.width = Math.min(900, Math.ceil(W * z)); v.height = Math.ceil(H * z);
      const g = v.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, v.width, v.height); g.imageSmoothingQuality = 'high'; g.scale(z, z); g.translate(padX, h * 1.45); g.rotate(-t); g.drawImage(canvas, -A[0], -A[1]); g.rotate(t); g.strokeStyle = 'rgba(214,92,40,.9)'; g.lineWidth = 2 / z; g.strokeRect(-h * 0.12, -h * 1.12, len + h * 0.24, h * 1.48); onCut(it, v); await new Promise(r => setTimeout(r));
    }
  } finally { freeCanvas(canvas); }
}
export function openDoubts(pages) {
  const all = doubts(pages).sort((p, q) => /\d/.test(q.w.t) - /\d/.test(p.w.t) || S.pages.indexOf(p.e) - S.pages.indexOf(q.e) || p.i - q.i), STEP = 60; let SHOW = STEP; if (!all.length) { toast('No doubtful words.'); return; }
  let marked = false, gone = false; const mark = () => { if (!marked) { checkpoint(); marked = true; } };
  openSheet('Check the reading', (b) => {
    let at = 0; const head = el('p', { class: 'hint', role: 'status' }), list = el('div', { class: 'col doubts' }), left = () => all.filter(x => !x.done).length;
    const rest = el('button', { type: 'button', class: 'btn wide', 'data-act': 'doubts-more', onclick: () => { SHOW += STEP; more(); tell(); } });
    const tell = () => { const n = left(), later = all.length - at; rest.hidden = !later; rest.textContent = `Show the other ${later}`; head.textContent = n ? `${n} word${n > 1 ? 's' : ''} to look at, numbers first. Fix what is wrong, or tap ✓ when it is right. The page itself does not change – this is the text that Search, Copy and Edit use.${later ? ` (The first ${n - later} are shown; the other ${later} come as you go, or with the button below the list.)` : ''}` : 'All checked.'; };
    const settle = (it, t) => {
      const e = S.pages.find(p => p.key === it.e.key), w = e?.ocr?.words[it.i]; if (w && w.a[0] === it.w.a[0]) { mark(); const { d, alt, ...rest } = w; e.ocr = { ...e.ocr, words: e.ocr.words.map((q, i) => i === it.i ? { ...rest, t: t || w.t, c: Math.max(95, w.c) } : q) }; S.dirty = true; emit('pages'); updateChrome(); }
      it.done = true; it.row.classList.add('done'); const nx = all.find(x => !x.done && x.row); setTimeout(() => { it.row.remove(); more(); tell(); if (nx && document.activeElement === document.body && !isTouch) nx.inp.focus(); }, 160);
    };
    const row = (it) => {
      const pic = el('div', { class: 'doubt-pic' }), inp = el('input', { class: 'field', value: it.w.t, 'aria-label': `Word on page ${S.pages.indexOf(it.e) + 1}`, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' }); it.inp = inp; it.pic = pic;
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); settle(it, inp.value.trim()); } });
      return it.row = el('div', { class: 'doubt', 'data-doubt': '' }, pic, el('div', { class: 'doubt-line' }, inp, ...(it.w.alt ? [el('button', { type: 'button', class: 'btn small', 'data-act': 'doubt-alt', title: 'The other reading', text: it.w.alt, onclick: () => { inp.value = it.w.alt; settle(it, it.w.alt); } })] : []), el('button', { type: 'button', class: 'btn small primary', 'data-act': 'doubt-ok', 'aria-label': `“${it.w.t}” is right`, text: '✓', onclick: () => settle(it, inp.value.trim()) })));
    };
    const cuts = []; let cutting = false;
    const cut = async () => { if (cutting) return; cutting = true; while (cuts.length && !gone) { const e = cuts[0].e, part = cuts.filter(x => x.e === e); cuts.splice(0, cuts.length, ...cuts.filter(x => x.e !== e)); await cutWords(e, part, (it, v) => { v.setAttribute('role', 'img'); v.setAttribute('aria-label', 'The word on the page'); it.pic?.append(v); }).catch((err) => console.warn(err)); } cutting = false; };
    const more = () => { while (at < all.length && all.slice(0, at).filter(x => !x.done).length < SHOW) { const it = all[at++]; list.append(row(it)); cuts.push(it); } cut(); };
    b.append(head, list, rest, el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn big wide', 'data-act': 'doubts-done', text: 'Done', onclick: () => closeSheet() }), el('button', { type: 'button', class: 'btn big wide', 'data-act': 'doubts-all', text: 'The rest is right', onclick: () => { for (const it of all) if (!it.done) { const e = S.pages.find(p => p.key === it.e.key), w = e?.ocr?.words[it.i]; if (w?.d) { mark(); e.ocr = { ...e.ocr, words: e.ocr.words.map((q, i) => { if (i !== it.i) return q; const { d, alt, ...r } = q; return r; }) }; } } S.dirty = true; emit('pages'); updateChrome(); closeSheet(); } })));
    more(); tell();
  }, { kind: 'doubts', onClose: () => { gone = true; } });
}
// after a camera scan: offer to make the new pages searchable
export async function offerAfterScan(keys) {
  const pages = keys.map(k => S.pages.find(e => e.key === k)).filter(Boolean); if (!pages.length) return;
  const go = await modal('Make the scan searchable?', `Read the text on the ${pages.length} scanned page${pages.length > 1 ? 's' : ''}, so you can search and copy it – here and in any PDF app. Runs on this device; the pages look the same.`, [{ label: 'Not now', value: false }, { label: 'Make searchable', value: true, primary: true }]);
  if (go) openOcr({ pages, auto: true });
}

// Edit text on picture pages (2.44.1): their words are read by themselves when Edit is chosen – the page shown first,
// then the rest, one at a time, on this device – so they can be edited and searched without asking. Stops when the
// tool changes or a page is turned to by hand only after the one being read.
let autoRun = null; const MANY = 12;
export async function autoRead(isOn, onPage) {
  if (autoRun) { autoRun.again = [isOn, onPage]; return; } // (already reading: once it is done, the pages added since are read)
  const cur = S.pages[V.current], found = (await picturePages()).filter(e => !e.ocr && !e.ocrTried).sort((a, b) => (b === cur) - (a === cur) || S.pages.indexOf(a) - S.pages.indexOf(b)), many = found.length > MANY;
  // (many pages, 3.7.0: whether a page is blank is looked at when its turn comes – 200 pages drawn small first kept the page on screen waiting for most of a minute)
  const pics = []; for (const e of found) { if (!many && await looksBlank(e)) e.ocrTried = true; else pics.push(e); }
  if (!pics.length || !isOn() || autoRun) return;
  autoRun = { n: 0, pages: 0 };
  // a long scan: the pages around the one on screen, and more as they are turned to – reading 200 pages unasked would keep a phone busy (and hot) for half an hour
  const next = async () => {
    if (!many) return pics.shift();
    for (;;) {
      const at = V.current, left = pics.map(e => S.pages.find(p => p.key === e.key)).filter(e => e && !e.ocr && !e.ocrTried).map(e => [e, S.pages.indexOf(e) - at]); if (!left.length || !isOn()) return null;
      const near = left.filter(([, d]) => d >= -1 && d <= 3).sort((a, b) => (a[1] < 0 ? 1.5 : a[1]) - (b[1] < 0 ? 1.5 : b[1]))[0]; if (near) return near[0];
      if (autoRun.again) return null; await new Promise(r => setTimeout(r, 400));
    }
  };
  try {
    toast(many ? `${pics.length} picture pages: the text of this one and the next few is read now, the others’ when you turn to them. To read them all: Export → Searchable (OCR).` : `Reading the text on ${pics.length === 1 ? 'this page' : pics.length + ' picture pages'} so it can be edited and searched (on this device)…`);
    for (let e; (e = await next());) {
      S.reading = many ? 0 : pics.length + 1; // (pages whose words are still to come: the Save panel says so)
      e = S.pages.find(p => p.key === e.key); // (after an Undo the pages are other objects, 3.13.0: none of them was read any more)
      if (!isOn() || !e || e.ocr) continue;
      if (many && await looksBlank(e)) { e.ocrTried = true; continue; }
      const was = pictureOf(e); let r; try { r = await readPage(e, () => { }); } catch (err) { console.warn(err); e.ocrTried = true; continue; }
      e = S.pages.find(p => p.key === e.key); if (!e) continue; if (pictureOf(e) !== was) { pics.push(e); continue; } // (its size or corners were changed meanwhile: read again)
      e.ocr = { words: r.words, conf: r.conf, n: r.words.length, auto: 1 }; e.ocrTried = true; autoRun.n += r.words.length; if (r.words.length) autoRun.pages++;
      S.dirty = true; emit('pages'); onPage?.(e);
    }
    await stop();
    if (!many) toast(autoRun.n ? `OCR read ${fmt(autoRun.n)} word${autoRun.n === 1 ? '' : 's'} on ${autoRun.pages} picture page${autoRun.pages === 1 ? '' : 's'} – tap a line to edit it; Search finds them too.` : 'No text was found on the picture pages.');
  } finally { S.reading = 0; const again = autoRun?.again; autoRun = null; if (again) setTimeout(() => autoRead(...again), 0); }
}

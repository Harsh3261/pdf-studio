// Shared helpers: library setup, geometry, colours, files, zip.
import * as pdfjsLib from '../vendor/pdf.min.mjs?v=3.13.0';
import * as PL from '../vendor/pdf-lib.esm.min.js?v=3.13.0';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs?v=3.13.0', import.meta.url).href;
export const PDFJS_OPTS = {
  cMapUrl: new URL('../vendor/cmaps/', import.meta.url).href,
  cMapPacked: true,
  fontExtraProperties: true, // keep each embedded font's program and its code → Unicode maps: edited text can reuse the PDF's own font
  standardFontDataUrl: new URL('../vendor/standard_fonts/', import.meta.url).href,
  isEvalSupported: false,
  enableXfa: false,
};
export { pdfjsLib, PL };

let _fontkit = null;
export async function fontkit() {
  if (!_fontkit) _fontkit = new Promise((res, rej) => {
    if (window.fontkit) return res(window.fontkit);
    const s = document.createElement('script');
    s.src = new URL('../vendor/fontkit.umd.min.js?v=3.13.0', import.meta.url).href;
    s.onload = () => window.fontkit ? res(window.fontkit) : rej(new Error('Font engine failed to load'));
    s.onerror = () => { _fontkit = null; rej(new Error('Font engine could not be loaded')); };
    document.head.appendChild(s);
  });
  return _fontkit;
}

// The app's own storage on this device (IndexedDB "pdfstudio"): v1 recent files, v2 + your fonts.
let _db = null;
export function idb() {
  if (_db) return _db;
  const mine = _db = new Promise((res, rej) => {
    let r; try { r = indexedDB.open('pdfstudio', 3); } catch (e) { rej(e); return; }
    const t = setTimeout(() => rej(new Error('Storage is busy (another PDF Studio tab is updating it).')), 6000);
    r.onupgradeneeded = () => { const d = r.result; for (const n of ['recent', 'fonts', 'recover']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => { clearTimeout(t); const d = r.result; const drop = () => { if (_db === mine) _db = null; }; d.onversionchange = () => { d.close(); drop(); }; d.onclose = drop; res(d); };
    r.onerror = () => { clearTimeout(t); rej(r.error); };
  }).catch((e) => { if (_db === mine) _db = null; throw e; });
  return mine;
}
// run fn(store) in one transaction; resolves with fn's result once the transaction has completed
// (a connection closed under us – another tab upgraded or cleared the storage, the browser closed it – is opened anew
// and the transaction tried once more: 2.41.5, else "The database connection is closing" until the app was reloaded)
export async function idbTx(store, mode, fn, again = true) {
  const d = await idb();
  let t; try { t = d.transaction(store, mode); } catch (e) { if (again && e?.name === 'InvalidStateError') { if (_db) _db = null; try { d.close(); } catch { } return idbTx(store, mode, fn, false); } throw e; }
  return new Promise((res, rej) => { const st = t.objectStore(store); let out; Promise.resolve(fn(st)).then(v => { out = v; }); t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
}
export const idbReq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
// a name every phone and computer takes: what it cannot hold becomes a dash, and is told (bad); not longer than a file system allows
export function safeName(raw, spare = 'document') {
  const t = String(raw || '').trim(), bad = [...new Set(t.match(/[\\/:*?"<>|]/g) || [])]; let n = t.replace(/[\\/:*?"<>|]+/g, '-').replace(/[\x00-\x1f]/g, '').replace(/^\.+/, ''), long = false;
  const size = (s) => new TextEncoder().encode(s).length; if (size(n) > 200) { long = true; const c = [...n]; while (size(c.join('')) > 200) c.pop(); n = c.join('').trimEnd(); }
  return { name: n || spare, bad, long, note: [bad.length ? `A file name can’t hold ${bad.join(' ')} – a dash is used instead.` : '', long ? 'The name was too long for a file and was shortened.' : ''].filter(Boolean).join(' ') };
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = (p = 'o') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const SVGNS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c);
  return e;
}

// ---------- geometry (PDF user space, y up) ----------
export const normRect = (r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
export const rectW = (r) => r[2] - r[0];
export const rectH = (r) => r[3] - r[1];
export const rectsOverlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
export function intersectRect(a, b) {
  const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
}
export function bboxOfPoints(pts) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]);
    y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]);
  }
  return [x1, y1, x2, y2];
}
export const padRect = (r, p) => [r[0] - p, r[1] - p, r[2] + p, r[3] + p];

// Upright-content frame for an axis-aligned box rotated `rot` (0/90/180/270, counter-clockwise in user space).
// Returns anchor (content top-left), x-axis and "down" unit vectors, and content width/height.
export function frame(rect, rot) {
  const r = ((rot % 360) + 360) % 360;
  const [x1, y1, x2, y2] = rect;
  const c = Math.round(Math.cos(r * Math.PI / 180)), s = Math.round(Math.sin(r * Math.PI / 180));
  const anchors = { 0: [x1, y2], 90: [x1, y1], 180: [x2, y1], 270: [x2, y2] };
  const [ax, ay] = anchors[r];
  const W = r % 180 === 0 ? x2 - x1 : y2 - y1;
  const H = r % 180 === 0 ? y2 - y1 : x2 - x1;
  return { ax, ay, ux: c, uy: s, dx: s, dy: -c, W, H, rot: r, m: [c, s, s, -c, ax, ay] };
}
// A text's frame turned by a small tilt (degrees, anticlockwise) about the start of its first baseline (a: how far
// that baseline is below the top) – a retyped line of a crooked scan follows the scan's slant (2.46.5). The box stays.
export function tiltFrame(f, tilt, a) {
  const t = +tilt || 0; if (!t || f.rot) return f;
  const c = Math.cos(t * Math.PI / 180), s = Math.sin(t * Math.PI / 180), ax = f.ax - s * a, ay = f.ay - a + c * a;
  return { ...f, ax, ay, ux: c, uy: s, dx: s, dy: -c, rot: t, m: [c, s, s, -c, ax, ay] };
}
// Box (axis aligned, user space) for content of size W×H whose top-left sits at user point (ax, ay).
export function rectFromAnchor(ax, ay, W, H, rot) {
  const r = ((rot % 360) + 360) % 360;
  const c = Math.round(Math.cos(r * Math.PI / 180)), s = Math.round(Math.sin(r * Math.PI / 180));
  const pts = [ax, ay, ax + W * c, ay + W * s, ax + H * s, ay - H * c, ax + W * c + H * s, ay + W * s - H * c];
  return bboxOfPoints(pts);
}

// ---------- colours ----------
// A thin edge that keeps a coloured line visible on any background (red on a red photo): dark for light and mid colours,
// white for dark ones.
export function edgeFor(hex) { const [r, g, b] = hexToRgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.25 ? '#ffffff' : '#1a1a1a'; }
// pages that are a photo or scan (their picture is the page): markup drawn there gets an edge by default
export const isPhotoPage = (entry) => !!entry && (entry.scan || (entry.objs || []).some(o => o.base && o.type === 'image'));
export function hexToRgb(hex) {
  const h = (hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
export const pdfColor = (hex) => { const [r, g, b] = hexToRgb(hex); return PL.rgb(r, g, b); };

// ---------- files ----------
export function readFile(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(new Uint8Array(fr.result));
    fr.onerror = () => rej(fr.error);
    fr.readAsArrayBuffer(file);
  });
}
// A picture kept by the app (3.12.0): photos and scans are held once, as a Blob – the browser may keep that outside the page's own memory – and
// their bytes are read when they are needed. They were held twice (bytes and Blob), and a hundred photos cost an iPhone twice their size.
export const assetBytes = async (a) => !a ? null : a.bytes || (a.blob ? new Uint8Array(await a.blob.arrayBuffer()) : null);
export const hasPicture = (a) => !!(a && (a.bytes || a.blob));
export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isTouch = window.matchMedia('(pointer:coarse)').matches;
// the app's accent as the theme sets it (2.46.2: drawings read it, so one setting in the stylesheet changes them too)
export const accentColor = (a) => { const c = getComputedStyle(document.documentElement); const v = a == null ? c.getPropertyValue('--accent').trim() : `rgba(${c.getPropertyValue('--accent-rgb').trim()}, ${a})`; return v || '#888'; };
// iPhone / iPad Safari: one canvas may not exceed 16,777,216 pixels (bigger ones silently draw nothing), and all canvases
// together share a small memory budget that is only given back when a canvas is shrunk to 0×0 – dropping it is not enough.
export const CANVAS_MAX = isIOS ? 16e6 : 40e6;
// a canvas written as a JPEG / PNG → its bytes (null: not possible). Chrome writes a picture only when it has a spare moment. On a phone,
// right after a tap beside a live camera, that moment – and any timer – can be seconds away, and “Keep” stood still: there it is written
// at once, within the tap. (Safari writes it in the background without such a wait; a computer has time.)
export async function bytesOf(c, mime, q) {
  if (isTouch && !isIOS) try { const u = c.toDataURL(mime, q), s = atob(u.slice(u.indexOf(',') + 1)), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); if (a.length > 100) return a; } catch { }
  const b = await new Promise((res) => { try { c.toBlob(res, mime, q); } catch { res(null); } });
  return b ? new Uint8Array(await b.arrayBuffer()) : null;
}
// the page as drawn, for reading colours, letters and box lines from it (3.4.1): null while it is not drawn yet. Safari takes longer, and a
// quick tap read an empty canvas – white words in a black band came out dark, a form's box lines were taken for letters and wiped.
export const pagePic = (pv) => !pv ? null : 'drawn' in pv ? (pv.drawn ? pv.sharp || pv.canvas : null) : pv.canvas || null;
// short of memory, Safari hands back an empty canvas and says nothing (3.5.0): a page painted white is not white then but see-through. Asked once for each canvas.
const firm = new WeakMap(); export const memory = { ease: null }; // (ease: lets go of the pages drawn that are not in view – set by the viewer)
export function solid(c) {
  if (!c?.width || !c.height) return false; if (firm.has(c)) return firm.get(c); let ok = true;
  try { const g = c.getContext('2d', { willReadFrequently: true }); for (const [x, y] of [[0, 0], [c.width >> 1, c.height >> 1], [c.width - 1, c.height - 1]]) if (!g.getImageData(x, y, 1, 1).data[3]) ok = false; } catch { ok = false; }
  firm.set(c, ok); return ok;
}
// Safari now and then draws a scanned page without its picture, at once after it was opened, and says nothing (3.6.0): paper, all white, with no scan on it. A tap read
// that – a white patch over a black band, no boxes in a form. Is there anything on it? (looked at anew each time: the next drawing has it)
export function inked(c) {
  if (!c?.width || !c.height) return false;
  try { const g = c.getContext('2d', { willReadFrequently: true }), n = Math.min(28, c.height); for (let i = 0; i < n; i++) { const d = g.getImageData(0, Math.min(c.height - 1, Math.floor((i + 0.5) * c.height / n)), c.width, 1).data; for (let x = 0; x < d.length; x += 4) if (d[x] < 225 || d[x + 1] < 225 || d[x + 2] < 225) return true; } return false; } catch { return false; }
}
export async function easeMemory() { try { memory.ease?.(); } catch { } await new Promise(r => setTimeout(r, 160)); }
export function freeCanvas(c) { if (c) { c.width = 0; c.height = 0; } }
export const capScale = (w, h, scale, max = CANVAS_MAX) => (w * h * scale * scale > max ? Math.sqrt(max / (w * h)) * 0.998 : scale); // 0.998: rounding up the pixel size must not tip it over
// Older browsers: minimal fallbacks for APIs the app relies on.
if (!window.structuredClone) window.structuredClone = (o) => JSON.parse(JSON.stringify(o));
export const canShareFiles = () => { try { return !!navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.pdf', { type: 'application/pdf' })] }); } catch { return false; } };
// Hand a file to the user without leaving the app. Must be called from a tap (share needs a user gesture).
export function shareFile(bytes, name, mime = 'application/pdf') {
  return navigator.share({ files: [asFile(bytes, name, mime)] }); // (the file alone: iPhone's “Save to Files” writes a title beside it as a text file)
}
const asFile = (bytes, name, mime) => new File([bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime })], name, { type: mime });
const shareable = (files) => { try { return !!navigator.canShare?.({ files }); } catch { return false; } };
export const canShareThis = (bytes, name, mime) => shareable([asFile(bytes, name, mime)]);
// Several files handed over as they are (no ZIP): on iPhone they all go into the folder you pick. Null where it can't be done
// (other phones' browsers take 10 at most).
export function shareMany(list, mime) {
  if (!canShareFiles() || list.length < 2 || (!isIOS && list.length > 10)) return null;
  const files = list.map(f => asFile(f.bytes, f.name, f.mime || mime)); return shareable(files) ? () => navigator.share({ files }) : null;
}
export function download(bytes, name, mime = 'application/pdf') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  if (isIOS) a.target = '_blank'; // never replace the app page with the file viewer
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const baseName = (n) => (n || 'document').replace(/\.pdf$/i, '');
export const fmtBytes = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
export function canvasToBytes(canvas, type = 'image/png', q = 0.92) {
  return new Promise((res, rej) => canvas.toBlob(async b => b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error('Canvas export failed')), type, q));
}
// Where a run of bytes (or a latin-1 string) first occurs in a file's bytes at or after `from`, or -1 (2.46.6): jumps
// with the engine's own byte search to each place the first byte occurs (a byte-by-byte loop in script, or the file
// turned into a string, cost a tenth of a second or more per opened file at phone speed)
const ENC = new TextEncoder();
export function findBytes(u8, needle, from = 0) {
  const n = typeof needle === 'string' ? ENC.encode(needle) : needle, last = u8.length - n.length;
  // (3.7.0: in a big scan the first byte occurs every few hundred bytes – half a million jumps for 140 MB. A longer word is looked for by its last letter, a whole word's length at a time)
  if (n.length > 6) { const m = n.length - 1, skip = new Uint8Array(256).fill(n.length); for (let k = 0; k < m; k++) skip[n[k]] = m - k; for (let i = from + m, end = u8.length; i < end;) { const c = u8[i]; if (c === n[m]) { let k = m - 1; while (k >= 0 && u8[i - m + k] === n[k]) k--; if (k < 0) return i - m; } i += skip[c]; } return -1; }
  for (let i = u8.indexOf(n[0], from); i !== -1 && i <= last; i = u8.indexOf(n[0], i + 1)) { let k = 1; while (k < n.length && u8[i + k] === n[k]) k++; if (k === n.length) return i; }
  return -1;
}
export function dataUrlToBytes(url) {
  const b = atob(url.split(',')[1]);
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}
export function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Image could not be read')); i.src = src; });
}

// ---------- zip (store only, no compression – PDFs and PNGs are already compressed) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
export function makeZip(files) { // [{name, bytes}]
  const enc = new TextEncoder(); const parts = []; const central = []; let offset = 0;
  const d = new Date(); const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
  const dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  for (const f of files) {
    const name = enc.encode(f.name); const crc = crc32(f.bytes); const size = f.bytes.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.bytes);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// WinAnsi check: can the standard 14 fonts draw this text?
const WIN_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function isWinAnsi(str) {
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c === 10 || c === 13) continue;
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) continue;
    if (WIN_EXTRA.includes(ch)) continue;
    return false;
  }
  return true;
}
// a font file of the app: not on this device yet and no connection → said in plain words (“Failed to fetch” before, 3.13.0)
export class FontAway extends Error { constructor(m) { super(m || 'A font needed here is not on this device yet. Go online once, then try again.'); this.name = 'FontAway'; } }
export async function appFont(name, ext = '.ttf') { let r = null; try { r = await fetch(new URL(`../fonts/${name}${ext}`, import.meta.url)); } catch { } if (!r?.ok) throw new FontAway(); return r.arrayBuffer(); }
// a setting kept on this device; null where the browser keeps nothing (Safari with all cookies blocked refuses even the question, 3.13.0)
export const setting = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

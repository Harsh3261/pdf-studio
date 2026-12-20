// The stronger text reader (3.5.0): asked for once (13 MB, kept on this device), then it reads every scanned page a second time, beside the first
// engine; ocrfuse.js makes one reading of the two. It runs in a worker of its own, one page at a time, and is ended afterwards so that its memory goes
// back. If the browser ever shuts the page down while it reads (an iPhone short of memory), it is switched off by itself and the first engine goes on alone.
import { setWords } from './ocrfuse.js?v=3.10.2';
const ON = 'pdfstudio.reader', BUSY = 'pdfstudio.reader.busy', STORE = 'reader.pdfstudio.1', BASE = new URL('../vendor/reader/', import.meta.url).href, VER = new URL(import.meta.url).search;
const FILES = { wasm: ['ort.wasm.gz', 3799585], det: ['det.onnx.gz', 3600992], rec: ['rec.onnx.gz', 5437247], words: ['words.gz', 97668], chars: ['chars.json', 2565] };
export const SIZE = Math.round(Object.values(FILES).reduce((s, f) => s + f[1], 0) / 1e6); // MB
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } }, put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } };
export const supported = typeof DecompressionStream === 'function' && typeof Worker === 'function' && typeof caches === 'object' && typeof WebAssembly === 'object';
// 'on' · 'off' (never asked for, or switched off) · 'stopped' (it brought the page down last time) · 'none' (this browser cannot)
export function state() { if (!supported) return 'none'; const s = get(ON); return s === '1' ? 'on' : s === 'stopped' ? 'stopped' : 'off'; }
// the mark left while it reads: still there when the page starts anew = the page was shut down under it
{ const b = get(BUSY); if (b) { put(BUSY, null); if (Date.now() - +b < 864e5) put(ON, 'stopped'); } addEventListener('pagehide', () => { if (busy) put(BUSY, null); }); }
let busy = false, files = null, w = null, ready = null, n = 0; const wait = new Map();
const open = () => caches.open(STORE), urlOf = (f) => BASE + f[0];
// Where the files are kept on this device. A Safari after a reload was seen not to find them in the browser's cache and to ask for the download again – no
// good without a connection (3.6.0, Gemini C-04). So: looked for twice there, and Safari keeps a second copy in the app's own storage.
const DB = 'reader-files.pdfstudio', SAFARI = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
const own = (mode, fn) => new Promise((res, rej) => { let r; const t = setTimeout(() => rej(new Error('storage is busy')), 4000); try { r = indexedDB.open(DB, 1); } catch (e) { clearTimeout(t); rej(e); return; } r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onerror = () => { clearTimeout(t); rej(r.error); }; r.onsuccess = () => { clearTimeout(t); const d = r.result; try { const x = d.transaction('f', mode), q = fn(x.objectStore('f')); x.oncomplete = () => { d.close(); res(q?.result); }; x.onerror = x.onabort = () => { d.close(); rej(x.error); }; } catch (e) { d.close(); rej(e); } }; });
async function kept(f) {
  const u = urlOf(f); for (let i = 0; i < 2; i++) { try { const hit = await (await open()).match(u); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); if (b.length === f[1]) return b; } } catch { } if (i === 0) await new Promise(r => setTimeout(r, 120)); if (!SAFARI) break; }
  if (SAFARI) try { const v = await own('readonly', (s) => s.get(f[0])); if (v?.byteLength === f[1]) return new Uint8Array(v); } catch { }
  return null;
}
async function keep(f, b) { try { await (await open()).put(urlOf(f), new Response(b, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch { } if (SAFARI) try { await own('readwrite', (s) => s.put(b.slice().buffer, f[0])); } catch { } }
export async function have() { for (const k in FILES) if (!(await kept(FILES[k]))) return false; return true; }
async function load(progress, signal) {
  if (files) return files; const out = {}, total = Object.values(FILES).reduce((s, f) => s + f[1], 0); let got = 0;
  for (const k in FILES) {
    const f = FILES[k], u = urlOf(f); let b = await kept(f);
    if (!b) {
      const r = await fetch(u, { signal }); if (!r.ok) throw new Error('the stronger reader could not be downloaded'); const parts = []; let m = 0;
      if (r.body?.getReader) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); m += value.length; progress?.(Math.min(1, (got + m) / total)); } } else { parts.push(new Uint8Array(await r.arrayBuffer())); m = parts[0].length; }
      b = new Uint8Array(m); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; } if (b.length !== f[1]) throw new Error('the download of the stronger reader was cut short');
      await keep(f, b);
    }
    out[k] = b; got += f[1]; progress?.(got / total);
  }
  out.chars = JSON.parse(new TextDecoder().decode(out.chars)); setWords(await new Response(new Blob([out.words]).stream().pipeThrough(new DecompressionStream('gzip'))).text()); out.words = null;
  return files = out;
}
// asked for: downloaded, tried once, and on from now
export async function turnOn(progress, signal) { if (!supported) throw new Error('this browser cannot run it'); await load(progress, signal); navigator.storage?.persist?.().catch(() => { }); put(ON, '1'); }
export async function turnOff(forget) { put(ON, null); stop(); files = null; if (forget) { await caches.delete(STORE).catch(() => { }); try { indexedDB.deleteDatabase(DB); } catch { } } }
function ask(m, tr, part) { return new Promise((r, no) => { const id = ++n; wait.set(id, { r, no, part }); w.postMessage({ id, ...m }, tr || []); }); }
async function start() {
  if (ready) return ready; const f = await load(); busy = true; put(BUSY, String(Date.now()));
  w = new Worker(new URL('./readerworker.js' + VER, import.meta.url), { type: 'module' }); const mine = w;
  w.onmessage = ({ data: d }) => { const q = wait.get(d.id); if (!q) return; if (d.part != null) { q.part?.(d.part); return; } wait.delete(d.id); d.err ? q.no(new Error(d.err)) : q.r(d); };
  w.onerror = (e) => { e.preventDefault?.(); if (w === mine) { fail(new Error(e.message || 'the stronger reader could not start')); } };
  return ready = ask({ init: { base: BASE, ver: VER, files: { wasm: f.wasm, det: f.det, rec: f.rec, chars: f.chars } } });
}
function fail(err) { const l = [...wait.values()]; wait.clear(); stop(); l.forEach(q => q.no(err)); }
export function stop() { const x = w; w = null; ready = null; x?.terminate(); const l = [...wait.values()]; wait.clear(); l.forEach(q => q.no(new Error('stopped'))); if (busy) { busy = false; put(BUSY, null); } }
// the picture of a page, taken before its canvas is let go: at most 2400 dots long
export function snap(canvas) {
  const k = Math.min(1, 2400 / Math.max(canvas.width, canvas.height)); let c = canvas; if (k < 1) { c = document.createElement('canvas'); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height); }
  const px = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, out = { px, W: c.width, H: c.height, k: canvas.width / c.width }; if (c !== canvas) c.width = c.height = 0; return out;
}
// → its lines, in the dots of the canvas; null when it cannot run (the first engine's reading stands)
// opt (3.6.0): side – how large the page is looked at (a drawing's small figures need more than the usual 1280); upright – a page printed sideways is turned first; stacked – two lines taken for one (the limits 2.505 / 2.500) are read apart
export async function read(pic, progress, opt = {}) {
  if (state() !== 'on' || !pic) return null; let t = 0;
  try {
    const late = new Promise((_, no) => { let last = Date.now(); const beat = () => { last = Date.now(); }; pic.beat = beat; t = setInterval(() => { if (Date.now() - last > 90000) no(new Error('it took too long')); }, 2000); });
    const go = (async () => { await start(); pic.beat(); put(BUSY, String(Date.now())); const f = await ask({ find: 1, px: pic.px, W: pic.W, H: pic.H, side: opt.side, upright: opt.upright }, [pic.px.buffer]); pic.beat(); progress?.(0.3); if (!f.lines.length) return []; const r = await ask({ read: f.lines, stacked: opt.stacked }, null, (p) => { pic.beat(); progress?.(0.3 + 0.7 * p); }); memory = r.mb; return r.lines; })(); go.catch(() => { });
    const L = await Promise.race([go, late]), k = pic.k; for (const l of L) if (l.words) { l.cx *= k; l.cy *= k; l.w *= k; l.h *= k; for (const q of l.words) { q.x0 *= k; q.x1 *= k; } } return L;
  } catch (e) { if (e.message !== 'stopped') { console.warn('stronger reader', e); lastError = e.message; fail(e); } return null; } finally { clearInterval(t); }
}
export let lastError = null, memory = 0;

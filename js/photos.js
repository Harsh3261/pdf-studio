// Photos to PDF (3.12.0: its own file). Many photos at once: each is opened once, made ready with its small picture, and let go before the next, so
// a hundred photos need little more memory than one. A count and Stop while it works; what was read when stopped is kept.
// The pages are the photos as taken, or – Clean scan – each page found, straightened and cleaned like a page scanned with the camera.
import { $, el, uid, fmtBytes, freeCanvas, isIOS } from './lib.js?v=3.13.1';
import { S, emit, checkpoint } from './state.js?v=3.13.1';
import { openSheet, closeSheet, sheetOpen, toast, busy, stoppable, isStopped, seg } from './ui.js?v=3.13.1';
import { icon } from './icons.js?v=3.13.1';
import { fileToAsset, startDoc, showEmpty, updateChrome } from './app.js?v=3.13.1';
import { insertIndex } from './panels.js?v=3.13.1';
import * as Remote from './remote.js?v=3.13.1';

const st = { list: [], size: 'letter', margin: 'small', quality: 'high', look: 'photo', order: 'picked' };
const PAGE = { letter: [612, 792], a4: [595.28, 841.89] };
const isPhoto = (f) => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(f.name);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let seq = 0;

// when a photo was taken: the camera writes it near the start of the file; else the file's own date
async function takenAt(f) {
  try {
    const u = new Uint8Array(await f.slice(0, 65536).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    // (the earliest date in it: a photo cropped later has the day of that change in it too, before the day it was taken, 3.14.0)
    const t = Math.min(...[...s.matchAll(/(?:19|20)\d\d:[01]\d:[0-3]\d [0-2]\d:[0-5]\d:[0-5]\d/g)].map(m => Date.parse(m[0].replace(/^(\d+):(\d+):(\d+) /, '$1-$2-$3T'))).filter(Boolean)); if (Number.isFinite(t)) return t;
  } catch { }
  return f.lastModified || 0;
}
const sortBy = { picked: (a, b) => a.seq - b.seq, old: (a, b) => a.taken - b.taken || a.seq - b.seq, new: (a, b) => b.taken - a.taken || b.seq - a.seq };

export const photosPicked = () => st.list.length;
export async function photosAdd(files, opts = {}) {
  const imgs = [...files].filter(isPhoto), n = imgs.length;
  if (!n) { toast('Those files are not photos.', true); return; }
  if (opts.look) st.look = opts.look;
  const bad = []; let read = 0, stopped = false;
  const label = (i) => (n === 1 ? 'Reading the photo…' : `Reading photo ${i + 1} of ${n}…`);
  if (n > 1) stoppable(label(0)); else busy(label(0));
  try {
    for (let i = 0; i < n; i++) {
      busy(label(i), n > 1 ? i / n : null); const f = imgs[i];
      try { const a = await fileToAsset(f, 3000, { thumb: 300 }); st.list.push({ a, seq: seq++, taken: await takenAt(f), name: f.name }); read++; }
      catch (e) { if (isStopped(e)) throw e; console.warn(f.name, e); bad.push(f.name); }
    }
  } catch (e) { if (!isStopped(e)) throw e; stopped = true; } finally { busy(null); }
  st.list.sort(sortBy[st.order]); openPhotos();
  const heic = bad.some(b => /heic|heif/i.test(b));
  if (bad.length) toast(`${bad.length === 1 ? `“${bad[0]}”` : plural(bad.length, 'photo')} could not be read${heic ? ' (HEIC: choose from Photos so the phone converts them, or set Camera → Formats → Most Compatible)' : ''}. ${plural(read, 'photo')} added.`, true);
  else if (stopped) toast(`Stopped. ${read} of ${n} photos added.`);
}

const bytesNow = () => st.list.reduce((s, p) => s + (p.a.blob?.size || p.a.bytes?.length || 0), 0);
export function openPhotos(pick) {
  openSheet('Photos to PDF', (b) => {
    const grid = el('div', { class: 'pgrid' }), opts = el('div', { class: 'photo-opts' }), info = el('p', { class: 'hint', 'data-photos': 'info', role: 'status' });
    const create = el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'photos-create', html: icon('check') + '<span></span>' });
    const order = el('div', { class: 'photo-order' }, el('span', { class: 'lbl2', text: 'Order' }), seg([['picked', 'As picked'], ['old', 'Oldest first'], ['new', 'Newest first']], st.order, (v) => { st.order = v; st.list.sort(sortBy[v]); draw(); }));
    const drop = (p) => { st.list.splice(st.list.indexOf(p), 1); if (p.a.thumb) URL.revokeObjectURL(p.a.thumb); if (p.a.url) URL.revokeObjectURL(p.a.url); S.assets.delete(p.a.id); };
    let shown = null;
    const draw = () => {
      const n = st.list.length, scan = st.look === 'scan';
      grid.replaceChildren(...st.list.map((p, i) => {
        const mv = (d) => { const j = i + d; if (j < 0 || j >= n) return; [st.list[i], st.list[j]] = [st.list[j], st.list[i]]; draw(); };
        return el('div', { class: 'pcard' }, el('img', { alt: 'Photo ' + (i + 1), src: p.a.thumb || p.a.url, loading: 'lazy', decoding: 'async' }), el('span', { class: 'pnum2', text: String(i + 1) }),
          el('div', { class: 'pbtns' },
            el('button', { type: 'button', class: 'ib sm', 'aria-label': `Move photo ${i + 1} earlier`, ...(i ? {} : { disabled: '' }), html: icon('left'), onclick: () => mv(-1) }),
            el('button', { type: 'button', class: 'ib sm', 'aria-label': `Move photo ${i + 1} later`, ...(i < n - 1 ? {} : { disabled: '' }), html: icon('right'), onclick: () => mv(1) }),
            el('button', { type: 'button', class: 'ib sm', 'aria-label': `Remove photo ${i + 1}`, html: icon('trash'), onclick: () => { drop(p); draw(); } })));
      }),
        el('button', { type: 'button', class: 'pcard add', html: icon('insert') + `<span>${n ? 'Add more' : 'Choose photos'}</span>`, onclick: () => $('#fileImages').click() }),
        el('button', { type: 'button', class: 'pcard add', 'data-act': 'photos-link', html: icon('link') + '<span>Link / Drive</span>', onclick: () => Remote.openRemoteSheet({ title: 'Add Photos from Link / Drive', accept: 'images', multiple: true, onFiles: (fs) => { openPhotos(); photosAdd(fs); }, onBack: () => openPhotos() }) }));
      order.hidden = n < 3; create.disabled = !n;
      create.querySelector('span').textContent = !n ? 'Create PDF' : scan ? `Clean and create ${plural(n, 'page')}` : S.pages.length ? `Add ${plural(n, 'page')} to this PDF` : `Create PDF (${plural(n, 'page')})`;
      const all = bytesNow(), small = st.quality === 'small', est = small ? all * 0.24 : all;
      info.textContent = !n ? 'Choose as many photos as you like. Each becomes one page.' : `${plural(n, 'photo')}${scan ? '' : `, about ${fmtBytes(est).replace(/\.\d+ MB/, ' MB')} as a PDF`}.${!scan && !small && all > 60e6 ? ` “Smaller file” makes it about ${fmtBytes(all * 0.24).replace(/\.\d+ MB/, ' MB')}.` : ''}`;
      if (shown !== st.look || !opts.childElementCount) { shown = st.look; drawOpts(); } else if (scan) paint?.();
    };
    let paint = null;
    const drawOpts = () => {
      const col = (t, x) => el('div', { class: 'col' }, el('label', { text: t }), x); paint = null;
      opts.replaceChildren(col('Pages', seg([['photo', 'As taken'], ['scan', 'Clean scan']], st.look, (v) => { st.look = v; draw(); })));
      if (st.look === 'scan') {
        opts.append(el('p', { class: 'hint', text: 'Each page is found in its photo, straightened and cleaned. You can change any page later with Pages, then Adjust scan.' }));
        const spot = el('div'); opts.append(spot);
        import('./scan.js?v=3.13.1').then(async (Scan) => {
          const look = Scan.lookControls({ change: () => { }, chip: 'tg', simple: true, tiles: true }); spot.replaceWith(look);
          let last = null; paint = async () => { const a = st.list[0]?.a; if (!a || a.id === last) return; last = a.id; try { const im = await Scan.quickFlat(a); if (im && last === a.id) look.paint(im); } catch (e) { console.warn(e); } }; paint();
        });
      } else {
        const said = el('span'), say = () => { said.textContent = `${{ letter: 'Letter', a4: 'A4', fit: 'Page fits the photo' }[st.size]}${st.size === 'fit' ? '' : `, ${{ none: 'no', small: 'small', large: 'large' }[st.margin]} margins`}, ${st.quality === 'small' ? 'smaller file' : 'high quality'}`; }; say();
        const more = el('details', { class: 'photo-more', 'data-photos': 'more', ...(st.open ? { open: '' } : {}) }, el('summary', {}, said),
          col('Page size', seg([['letter', 'Letter'], ['a4', 'A4'], ['fit', 'Fit photo']], st.size, (v) => { st.size = v; say(); })),
          col('Margins', seg([['none', 'None'], ['small', 'Small'], ['large', 'Large']], st.margin, (v) => { st.margin = v; say(); })),
          col('Quality', seg([['high', 'High'], ['small', 'Smaller file']], st.quality, (v) => { st.quality = v; say(); draw(); })));
        more.addEventListener('toggle', () => { st.open = more.open; }); opts.append(more);
      }
    };
    create.onclick = () => (st.look === 'scan' ? createScans() : createPages());
    b.append(info, opts, order, grid, el('div', { class: 'save-actions stick' }, create)); draw();
  }, { kind: 'photos' });
  if (pick) $('#fileImages').click();
}

async function shrink(a, max, q) {
  if (Math.max(a.w, a.h) <= max && a.mime === 'image/jpeg') return a;
  const img = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = a.url; });
  const k = Math.min(1, max / Math.max(a.w, a.h)), c = document.createElement('canvas'); c.width = Math.round(a.w * k); c.height = Math.round(a.h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); img.src = '';
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q)), w = c.width, h = c.height; freeCanvas(c);
  if (!blob) throw new Error('A photo could not be prepared on this device.');
  const n = { id: uid('a'), blob, mime: 'image/jpeg', w, h, url: URL.createObjectURL(blob) }; S.assets.set(n.id, n); return n;
}
const letGo = (p) => { if (p.a.thumb) { URL.revokeObjectURL(p.a.thumb); delete p.a.thumb; } };

async function createPages() {
  const list = [...st.list], n = list.length; if (!n) return; const small = st.quality === 'small', entries = []; let stopped = false;
  if (small && n > 1) stoppable('Making the photos smaller…'); else busy('Creating the PDF…');
  try {
    for (let i = 0; i < n; i++) {
      let a = list[i].a; if (small) { busy(n > 1 ? `Making photo ${i + 1} of ${n} smaller…` : 'Making the photo smaller…', n > 1 ? i / n : null); const o = a; a = await shrink(o, 1800, 0.8); if (a !== o) { URL.revokeObjectURL(o.url); S.assets.delete(o.id); } }
      let pw, ph;
      if (st.size === 'fit') { const k = 792 / Math.max(a.w, a.h); pw = Math.round(a.w * k); ph = Math.round(a.h * k); }
      else { [pw, ph] = PAGE[st.size]; if (a.w > a.h) [pw, ph] = [ph, pw]; }
      const m = st.size === 'fit' ? 0 : { none: 0, small: 18, large: 42 }[st.margin], k = Math.min((pw - 2 * m) / a.w, (ph - 2 * m) / a.h), w = a.w * k, h = a.h * k, x = (pw - w) / 2, y = (ph - h) / 2;
      entries.push({ key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, objs: [{ id: uid(), type: 'image', asset: a.id, rot: 0, rect: [x, y, x + w, y + h], base: true }] }); letGo(list[i]);
    }
  } catch (e) { if (!isStopped(e)) { toast(e.message || 'The photos could not be made into pages.', true); } stopped = true; } finally { busy(null); }
  if (!entries.length) return;
  const fresh = !S.pages.length; if (fresh) startDoc('Photos.pdf', true); else checkpoint();
  const at = fresh ? 0 : insertIndex(); S.pages.splice(at, 0, ...entries); st.list = list.slice(entries.length);
  showEmpty(false); emit('pages'); if (fresh) S.dirty = true; updateChrome();
  if (st.list.length) { openPhotos(); toast(`${plural(entries.length, 'page')} made. The other ${plural(st.list.length, 'photo')} ${st.list.length === 1 ? 'is' : 'are'} still here.`); return; }
  closeSheet(true); toast(`${plural(entries.length, 'page')} created. Tap Save to keep the PDF.`);
}

// each photo as a scanned page: added one by one, so what is done is kept (and offered back) whatever happens
async function createScans() {
  const list = [...st.list], n = list.length; if (!n) return; const Scan = await import('./scan.js?v=3.13.1'); let done = 0, whole = 0, err = null, stopped = false; Scan.cleanAdj(); // (sliders moved for a photo scanned before are not for these, 3.14.0)
  if (n > 1) stoppable(`Cleaning page 1 of ${n}…`); else busy('Cleaning the page…');
  try {
    for (const p of list) { busy(n > 1 ? `Cleaning page ${done + 1} of ${n}…` : 'Cleaning the page…', n > 1 ? done / n : null); await new Promise(r => setTimeout(r, isIOS ? 160 : 16)); const r = await Scan.scanPhoto(p.a, { undo: !done }); if (!r.found) whole++; letGo(p); done++; }
  } catch (e) { if (isStopped(e)) stopped = true; else { console.warn(e); err = e; } } finally { busy(null); }
  st.list = list.slice(done); if (done) { showEmpty(false); emit('pages'); S.dirty = true; updateChrome(); Scan.readScans(); }
  if (st.list.length) { openPhotos(); toast(err ? `Page ${done + 1} could not be made: ${err.message || err}. ${done ? `The ${plural(done, 'page')} before it ${done === 1 ? 'is' : 'are'} kept.` : ''}` : `Stopped. ${plural(done, 'page')} made, ${plural(st.list.length, 'photo')} still here.`, !!err); return; }
  closeSheet(true); toast(`${plural(done, 'page')} cleaned.${whole ? ` No page edge was found in ${whole === 1 ? 'one photo' : whole + ' photos'}: the whole picture was used.` : ''} Tap Save to keep the PDF.`);
}

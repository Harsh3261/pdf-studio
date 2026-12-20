// Your fonts: font files you add (.ttf, .otf, .woff) are kept on this device only (the browser's own storage, like
// Recent files), appear in every font menu under "Your fonts", draw on screen, are matched first when you tap
// existing text set in that font, and are embedded when you save. The font's own licence flags are respected: a font
// that forbids embedding is refused, and one that forbids subsetting is embedded whole.
import { SYMBOL_CHARS } from './symchars.js?v=3.10.0';
import { el, $, fontkit, idbTx, idbReq } from './lib.js?v=3.10.0';
import { FAMILIES } from './state.js?v=3.10.0';
import { modal, toast, busy } from './ui.js?v=3.10.0';
import { icon } from './icons.js?v=3.10.0';

const MAX_FILE = 20e6, MAX_TOTAL = 80e6, MAX_FONTS = 48;
const recs = new Map();   // id → record (bytes are a plain sfnt ArrayBuffer)
const faces = new Map();  // id → FontFace on the page
let changed = () => { }, ready = null, sessionOnly = false;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const SLOT = ['Regular', 'Bold', 'Italic', 'Bold Italic'];
const tx = (mode, fn) => idbTx('fonts', mode, fn);

export const list = () => [...recs.values()];
export const has = (id) => recs.has(id);
// for save.js: the font file and whether it may be subset ("user:<id>")
export function fileBytes(id) { const r = recs.get(id); if (!r) throw new Error('Your font was removed – pick another font for that text.'); return r.data; }
export const canSubset = (id) => { const r = recs.get(id); return !!r && r.sub; };
export const isCff = (id) => !!recs.get(id)?.cff;

// ---------- reading a font file ----------
const tag = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
async function inflate(u8) {
  if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot unpack .woff fonts – use the .ttf or .otf file instead.');
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}
// WOFF 1.0 → the plain TrueType/OpenType file it wraps (tables are zlib-compressed one by one)
async function woffToSfnt(buf) {
  const v = new DataView(buf), n = v.getUint16(12), tables = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20, off = v.getUint32(o + 4), comp = v.getUint32(o + 8), len = v.getUint32(o + 12);
    let data = new Uint8Array(buf, off, comp);
    if (comp < len) data = await inflate(data);
    if (data.length !== len) throw new Error('This .woff file is damaged.');
    tables.push({ tag: tag(v, o), sum: v.getUint32(o + 16), data });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  let size = 12 + 16 * n; for (const t of tables) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size), w = new DataView(out.buffer);
  const p2 = 2 ** Math.floor(Math.log2(n));
  w.setUint32(0, v.getUint32(4)); w.setUint16(4, n); w.setUint16(6, p2 * 16); w.setUint16(8, Math.log2(p2)); w.setUint16(10, n * 16 - p2 * 16);
  let pos = 12 + 16 * n;
  tables.forEach((t, i) => {
    const r = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[r + k] = t.tag.charCodeAt(k);
    w.setUint32(r + 4, t.sum); w.setUint32(r + 8, pos); w.setUint32(r + 12, t.data.length);
    out.set(t.data, pos); pos += (t.data.length + 3) & ~3;
  });
  return out.buffer;
}
// what a font file is: its family, which of the four styles it is, licence flags
async function inspect(file) {
  if (file.size > MAX_FILE) throw new Error(`${file.name} is larger than 20 MB.`);
  let buf = await file.arrayBuffer();
  const v = new DataView(buf), sig = buf.byteLength > 12 ? tag(v, 0) : '';
  if (sig === 'wOF2') throw new Error('WOFF2 web fonts can’t be embedded in a PDF here – add the .ttf or .otf version of this font.');
  if (sig === 'ttcf') throw new Error('Font collections (.ttc) aren’t supported – add the single .ttf or .otf files.');
  if (sig === 'wOFF') buf = await woffToSfnt(buf);
  else if (!['\x00\x01\x00\x00', 'OTTO', 'true'].includes(sig)) throw new Error(`${file.name} isn’t a font file PDF Studio can read (.ttf, .otf or .woff).`);
  const fk = await fontkit();
  let f; try { f = fk.create(new Uint8Array(buf)); } catch { throw new Error(`${file.name} is damaged or not a font.`); }
  if (f.fonts) throw new Error('Font collections aren’t supported – add the single .ttf or .otf files.');
  const os2 = f['OS/2'] || {}, fs = os2.fsType || {}, sel = os2.fsSelection || {};
  if (fs.bitmapOnly) throw new Error(`${f.fullName || file.name}: its licence only allows bitmap embedding, so it can’t be used in a PDF.`);
  if (fs.noEmbedding && !fs.viewOnly && !fs.editable) throw new Error(`${f.fullName || file.name}: the font’s licence doesn’t allow embedding it in documents, so it can’t be used.`);
  const rec = f.name?.records || {}, en = (x) => (x && (x.en || Object.values(x)[0])) || '';
  // the family as people know it: the typographic name when the font is one of its four basic styles
  // ("TeX Gyre Heros", not "TeXGyreHeros"), else the legacy name, which keeps "Lato Light" apart from "Lato"
  const legacy = (en(rec.fontFamily) || f.familyName || '').trim(), sub = (en(rec.fontSubfamily) || f.subfamilyName || 'Regular').trim();
  const tf = en(rec.preferredFamily).trim(), ts = en(rec.preferredSubfamily).trim();
  const family = tf && (!ts || /^(regular|bold|italic|bold italic|roman|oblique|bold oblique)$/i.test(ts)) ? tf : legacy;
  if (!family) throw new Error(`${file.name} has no font name inside it.`);
  const bold = !!sel.bold || /bold|black|heavy/i.test(sub), italic = !!sel.italic || /italic|oblique/i.test(sub);
  const cff = !!f['CFF '] || tag(new DataView(buf), 0) === 'OTTO';
  const panose = os2.panose || [], fixed = !!f.post?.isFixedPitch;
  const style = fixed ? 'mono' : (panose[0] === 2 && panose[1] >= 2 && panose[1] <= 10) || (/serif/i.test(family) && !/sans/i.test(family)) ? 'serif' : 'sans';
  const ps = String(f.postscriptName || '').split('-')[0];
  if (!f.characterSet?.some(c => c >= 0x41 && c <= 0x7a)) throw new Error(`${family} has no Latin letters, so it can’t be used for typing here.`);
  return {
    id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), file: file.name, family, sub, slot: (bold ? 1 : 0) + (italic ? 2 : 0),
    style, match: [...new Set([family, legacy, tf, ps].filter(Boolean))],
    // CFF (PostScript-outline) fonts are embedded whole: pdf-lib's CFF subsetter drops glyphs
    sub: !cff && !fs.noSubsetting, cff, size: buf.byteLength, when: Date.now(), data: buf,
    variable: !!f.variationAxes && Object.keys(f.variationAxes).length > 0,
  };
}

// ---------- families in the menus ----------
const keyOf = (family) => 'u-' + (norm(family) || 'font');
const symFaces = new Set();
async function register(r) {
  const key = keyOf(r.family);
  const css = FAMILIES[key]?.css || 'PSU-' + key;
  const ff = new FontFace(css, r.data.slice(0), { weight: r.slot & 1 ? '700' : '400', style: r.slot & 2 ? 'italic' : 'normal' });
  await ff.load(); // throws when the browser can't draw this font
  let F = FAMILIES[key];
  const old = F?.woff[r.slot] && F.woff[r.slot].slice(5);
  if (old && old !== r.id) await drop(old); // the same style added again replaces the older file
  F = FAMILIES[key] ??= { label: r.family, name: r.family, css, fallback: r.style, group: 'user', woff: [null, null, null, null], has: [0, 0, 0, 0], user: true, match: [] };
  document.fonts.add(ff); faces.set(r.id, ff);
  if (!symFaces.has(css + r.slot)) { const sf = new FontFace(css, `url(${new URL('../fonts/VistaSymbols.woff2', import.meta.url).href})`, { weight: ff.weight, style: ff.style, unicodeRange: [...SYMBOL_CHARS].map(c => 'U+' + c.codePointAt(0).toString(16)).join(',') }); document.fonts.add(sf); symFaces.add(css + r.slot); } // (the drawing symbols, 1.7.0)
  recs.set(r.id, r);
  F.woff[r.slot] = 'user:' + r.id; F.has = F.woff.map(Boolean);
  F.match = [...new Set([...F.match, ...r.match])];
  return key;
}
async function drop(id) {
  const r = recs.get(id); if (!r) return;
  recs.delete(id);
  const ff = faces.get(id); if (ff) { document.fonts.delete(ff); faces.delete(id); }
  const key = keyOf(r.family), F = FAMILIES[key];
  if (F) { if (F.woff[r.slot] === 'user:' + id) F.woff[r.slot] = null; F.has = F.woff.map(Boolean); if (!F.has.some(Boolean)) delete FAMILIES[key]; }
  if (!sessionOnly) await tx('readwrite', st => idbReq(st.delete(id))).catch(() => { });
}

// load the fonts kept on this device (at start-up; quietly skips anything the browser can no longer read)
export function init(onChange) {
  if (onChange) changed = onChange;
  return ready ??= (async () => {
    let all = [];
    try { all = await tx('readonly', st => idbReq(st.getAll())); } catch { return 0; }
    all.sort((a, b) => a.when - b.when);
    let n = 0;
    for (const r of all) { try { await register(r); n++; } catch (e) { console.warn('your font', r.file, e); } }
    if (n) changed();
    return n;
  })();
}

export async function addFiles(files, status = busy) {
  await init();
  const added = [], problems = [];
  status(`Adding ${files.length > 1 ? files.length + ' fonts' : 'the font'}…`);
  try {
    for (const file of files) {
      try {
        const r = await inspect(file);
        const total = list().reduce((s, x) => s + x.size, 0);
        if (recs.size >= MAX_FONTS || total + r.size > MAX_TOTAL) throw new Error('Your fonts are full (48 files or 80 MB) – remove one first.');
        const key = await register(r);
        if (!sessionOnly) {
          try { await tx('readwrite', st => idbReq(st.put(r))); }
          catch { sessionOnly = true; }
        }
        added.push({ key, r });
      } catch (e) { problems.push(e.message || String(e)); }
    }
  } finally { status(null); }
  if (added.length) changed();
  return { added, problems };
}
export async function remove(id) { await drop(id); changed(); }

// ---------- the "Your fonts" window ----------
// opened from Edit → Your fonts, or "＋ Add a font…" in any font menu (then: adding one picks it for that text)
export async function open({ pick } = {}) {
  await init();
  const body = el('div', { class: 'uf' });
  let chosen = null;
  const input = el('input', { type: 'file', multiple: '', hidden: '', 'aria-hidden': 'true', tabindex: '-1' });
  // no "accept" list: iOS greys out font files it has no type for; the file is checked after picking
  input.addEventListener('change', async () => {
    const files = [...input.files]; input.value = '';
    if (!files.length) return;
    addBtn.disabled = true;
    const { added, problems } = await addFiles(files, (m) => say(m));
    addBtn.disabled = false;
    const names = [...new Set(added.map(a => `${a.r.family} ${SLOT[a.r.slot]}`))];
    const msg = (added.length ? `Added ${names.join(', ')}${sessionOnly ? ' – for this session only (this browser mode can’t keep fonts)' : ''}. ` : '') + problems.join(' ');
    // (the window covers toasts, so it says what happened inside itself; after it closes, a toast does)
    if (added.length && pick) { chosen = added[added.length - 1].key; $('#modalActions .primary')?.click(); toast(msg.trim(), !!problems.length); return; }
    say(msg.trim(), !!problems.length);
    render();
  });
  const listBox = el('div', { class: 'uf-list' });
  const render = () => {
    const fams = new Map();
    for (const r of list()) { const k = keyOf(r.family); if (!fams.has(k)) fams.set(k, []); fams.get(k).push(r); }
    listBox.replaceChildren();
    if (!fams.size) listBox.append(el('p', { class: 'hint', text: 'No fonts added yet.' }));
    for (const [k, rs] of fams) {
      rs.sort((a, b) => a.slot - b.slot);
      const row = el('div', { class: 'uf-fam', 'data-key': k }, el('div', { class: 'uf-info' },
        el('div', { class: 'uf-name', style: `font-family:"${FAMILIES[k]?.css}"`, text: rs[0].family }),
        el('div', { class: 'uf-faces' }, ...rs.map(r => el('span', { class: 'uf-face' },
          el('span', { text: SLOT[r.slot] + (r.variable ? ' (variable – default style)' : '') }),
          el('button', { type: 'button', class: 'linkbtn', 'data-act': 'uf-remove', 'aria-label': `Remove ${r.family} ${SLOT[r.slot]}`, text: 'Remove', onclick: async () => { await remove(r.id); render(); say(`Removed ${r.family} ${SLOT[r.slot]}.` + (FAMILIES[k] ? '' : ' Text set in it now uses the default font.')); } }))))));
      if (pick) row.append(el('button', { type: 'button', class: 'btn small', 'data-act': 'uf-use', text: 'Use', onclick: () => { chosen = k; $('#modalActions .primary')?.click(); } }));
      listBox.append(row);
    }
  };
  const stat = el('p', { class: 'hint uf-status', hidden: '', role: 'status' });
  const say = (m, warn) => { stat.textContent = m || ''; stat.hidden = !m; stat.classList.toggle('warn', !!warn); };
  const addBtn = el('button', { type: 'button', class: 'btn primary wide', 'data-act': 'uf-add', html: icon('font') + '<span>Choose font file</span>', onclick: () => input.click() });
  body.append(
    el('p', { class: 'hint', text: 'Add a .ttf, .otf or .woff font file. It stays on this device, shows in every font menu and is embedded when you save. Only add fonts you’re licensed to use – fonts whose licence forbids embedding are refused.' }),
    addBtn, stat, input, listBox);
  render();
  await modal('Your fonts', body, [{ label: 'Done', primary: true, value: null }]);
  input.remove();
  return chosen;
}

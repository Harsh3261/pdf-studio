// Damaged PDFs, repaired on the device. A file that will not open (or opens but cannot be written back) is first
// cleaned of anything stuck in front of it (a mail or web header), then rebuilt with qpdf, which reconstructs a
// broken or missing cross-reference table and trailer and keeps every object it can still read. If that still gives
// no pages, the pages that pdf.js can still draw are kept as pictures (said so plainly). Nothing leaves the device.
import { pdfjsLib, PDFJS_OPTS, PL } from './lib.js?v=2.35.0';
import { runQpdf } from './qpdf.js?v=2.35.0';

const enc = new TextEncoder();
function indexOf(hay, needle, from = 0, to = hay.length) {
  outer: for (let i = from; i <= Math.min(to, hay.length) - needle.length; i++) { for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer; return i; }
  return -1;
}
// pages pdf.js can open (and draw) in some bytes
async function probe(bytes) {
  let pdf = null;
  try { pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice(), stopAtErrors: false }).promise; }
  catch (e) { return { pages: 0, ok: 0, pdf: null, error: e }; }
  let ok = 0; const bad = [];
  for (let i = 1; i <= pdf.numPages; i++) { try { const p = await pdf.getPage(i); await p.getOperatorList(); ok++; p.cleanup(); } catch { bad.push(i); } }
  return { pages: pdf.numPages, ok, bad, pdf };
}
const latin1 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };
async function inflate(u8) { try { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); } catch { return null; } }
// Rebuild the file's map from its objects: every "n g obj" found (the last copy wins, as in an updated file),
// objects packed in object streams written out again as plain objects, a fresh cross-reference table and trailer –
// and when the catalog or its page list is gone, a new page list made of every page object still in the file.
async function reconstruct(b) {
  const s = latin1(b), objs = new Map(); // num → { at, body }
  const re = /(?:^|[\r\n\s>])(\d+)\s+(\d+)\s+obj\b/g; let m;
  const starts = [];
  while ((m = re.exec(s))) { const at = m.index + (/\d/.test(m[0][0]) ? 0 : 1); starts.push({ num: +m[1], gen: +m[2], at, body: m.index + m[0].length }); }
  for (let i = 0; i < starts.length; i++) {
    const o = starts[i], end = s.indexOf('endobj', o.body), next = starts[i + 1]?.at ?? s.length;
    objs.set(o.num, { gen: o.gen, at: o.at, body: s.slice(o.body, end > 0 && end < next ? end : next), whole: end > 0 && end < next });
  }
  // objects packed in object streams (Word, pdf-lib, most modern files)
  const packed = new Map();
  for (const [num, o] of objs) {
    if (!/\/Type\s*\/ObjStm/.test(o.body)) continue;
    const st = o.body.indexOf('stream'); if (st < 0) continue;
    let a = st + 6; if (o.body[a] === '\r') a++; if (o.body[a] === '\n') a++;
    const lenM = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(o.body), endS = o.body.indexOf('endstream', a);
    const base = s.indexOf('obj', o.at) + 3;
    const raw = b.subarray(base + a, base + (lenM ? a + +lenM[1] : endS > 0 ? endS : o.body.length));
    const data = /FlateDecode/.test(o.body) ? await inflate(raw) : raw; if (!data) continue;
    const t = latin1(data), n = +(/\/N\s+(\d+)/.exec(o.body)?.[1] || 0), first = +(/\/First\s+(\d+)/.exec(o.body)?.[1] || 0);
    const hdr = t.slice(0, first).trim().split(/\s+/).map(Number);
    for (let k = 0; k < n; k++) { const on = hdr[k * 2], off = first + hdr[k * 2 + 1], nx = k + 1 < n ? first + hdr[k * 2 + 3] : t.length; if (!objs.has(on) && !packed.has(on) && isFinite(on)) packed.set(on, t.slice(off, nx).trim()); }
  }
  const all = new Map([...[...objs].map(([k, v]) => [k, v.body]), ...packed]);
  if (!all.size) return null;
  let max = Math.max(...all.keys());
  const refOk = (v, key) => { const r = new RegExp('\\/' + key + '\\s+(\\d+)\\s+\\d+\\s+R').exec(v); return r && all.has(+r[1]) ? +r[1] : null; };
  const cat = [...all].find(([, v]) => /\/Type\s*\/Catalog\b/.test(v) && refOk(v, 'Pages') != null && /\/Kids/.test(all.get(refOk(v, 'Pages'))));
  let tail = '\n', root, note = '';
  const add = [];
  for (const [num, body] of packed) add.push([num, body]);
  if (cat) root = cat[0];
  else {
    const pages = [...all].filter(([, v]) => /\/Type\s*\/Page(?![a-zA-Z])/.test(v)).map(([n]) => n).sort((a, c) => a - c);
    if (!pages.length) return null;
    const mb = [...all.values()].map(v => /\/MediaBox\s*\[([^\]]+)\]/.exec(v)?.[1]).find(Boolean) || '0 0 612 792';
    const P = ++max, C = ++max;
    add.push([P, `<< /Type /Pages /Kids [${pages.map(n => n + ' 0 R').join(' ')}] /Count ${pages.length} /MediaBox [${mb}] >>`], [C, `<< /Type /Catalog /Pages ${P} 0 R >>`]);
    root = C; note = `its page list was lost and has been rebuilt from the ${pages.length} page${pages.length > 1 ? 's' : ''} still in the file`;
  }
  const info = [...all].find(([, v]) => /\/Producer|\/Creator|\/Title/.test(v) && !/\/Type/.test(v))?.[0];
  // write: original bytes, then the added objects, then the new table
  const offsets = new Map([...objs].map(([k, v]) => [k, { at: v.at, gen: v.gen }]));
  let pos = b.length; tail = '';
  for (const [num, body] of add) { const chunk = `\n${num} 0 obj\n${body}\nendobj\n`; offsets.set(num, { at: pos + 1, gen: 0 }); tail += chunk; pos += chunk.length; }
  const xrefAt = b.length + latin1Len(tail);
  const size = max + 1;
  let x = `xref\n0 ${size}\n0000000000 65535 f\r\n`;
  for (let i = 1; i < size; i++) { const o = offsets.get(i); x += o ? `${String(o.at).padStart(10, '0')} ${String(o.gen).padStart(5, '0')} n\r\n` : '0000000000 00000 f\r\n'; }
  x += `trailer\n<< /Size ${size} /Root ${root} 0 R${info ? ` /Info ${info} 0 R` : ''} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  const t2 = tail + x, out = new Uint8Array(b.length + latin1Len(t2));
  out.set(b); for (let i = 0; i < t2.length; i++) out[b.length + i] = t2.charCodeAt(i) & 255;
  return { bytes: out, note, packed: packed.size };
}
const latin1Len = (s) => s.length;
const plOk = async (bytes) => { try { await PL.PDFDocument.load(bytes.slice(), { ignoreEncryption: true, updateMetadata: false }); return true; } catch { return false; } };
// what qpdf said, in a sentence
function sayWarnings(w) {
  const lines = String(w || '').split('\n').filter(l => /WARNING|damaged|reconstruct|recover/i.test(l));
  if (!lines.length) return '';
  const xref = lines.some(l => /xref|reconstruct|cross-reference/i.test(l)), objs = lines.filter(l => /object \d+ \d+|obj/i.test(l)).length;
  return [xref ? 'its table of contents (xref) was rebuilt' : '', objs ? `${objs} damaged object${objs > 1 ? 's were' : ' was'} skipped or repaired` : ''].filter(Boolean).join('; ');
}

// → { bytes, how: 'qpdf' | 'pictures', pages, lost: [page numbers], note } — throws when nothing can be recovered
export async function repairPdf(bytes, { onProgress } = {}) {
  let b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const notes = [];
  // 1. junk before "%PDF-" (saved web pages, mail headers): start at the real file
  const at = indexOf(b, enc.encode('%PDF-'), 0, Math.min(b.length, 1 << 20));
  if (at < 0) throw new Error('this is not a PDF (no PDF header found)');
  if (at > 0) { b = b.slice(at); notes.push(`${at} bytes of something else in front of it were removed`); }
  const before = await probe(b); before.pdf?.destroy();
  const end = latin1(b.subarray(Math.max(0, b.length - 1024)));
  if (!/%%EOF/.test(end)) notes.push('the end of the file was missing (it was cut short) – anything that was only in the missing part could not be recovered');
  else notes.push('its table of contents (cross-reference table) was rebuilt');
  // 2. qpdf rebuild (it reconstructs a broken cross-reference table from the objects themselves)
  onProgress?.('Rebuilding the file…');
  const rebuild = async (bytes) => {
    let q = null; try { q = await runQpdf(bytes, ['@in', '--object-streams=generate', '@out']); } catch (e) { return { err: e.message }; }
    if (!q?.bytes?.length) return { err: 'nothing written' };
    const after = await probe(q.bytes); after.pdf?.destroy();
    return after.pages && after.ok >= (before.ok || 0) && await plOk(q.bytes) ? { q, after } : { err: 'no readable pages' };
  };
  // our own map of the file first (qpdf's own recovery is not reliable in its WebAssembly build), then qpdf tidies it
  const rec = await reconstruct(b);
  let r = { err: 'no objects' };
  if (rec) {
    r = await rebuild(rec.bytes);
    if (r.err) { const after = await probe(rec.bytes); after.pdf?.destroy(); if (after.pages && after.ok >= (before.ok || 0) && await plOk(rec.bytes)) r = { q: { bytes: rec.bytes, warnings: '' }, after }; }
    if (!r.err && rec.note) notes.push(rec.note);
  }
  if (r.err) r = await rebuild(b);
  if (!r.err) {
    const w = sayWarnings(r.q.warnings); if (w) notes.push(w);
    return { bytes: r.q.bytes, how: 'qpdf', pages: r.after.pages, lost: r.after.bad || [], note: notes.join('; ') };
  }
  // 4. last resort: the pages pdf.js can still draw, as pictures
  if (!before.pages) throw new Error(before.error?.message || 'no pages could be recovered');
  onProgress?.('Keeping what can still be drawn…');
  const src = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: b.slice(), stopAtErrors: false }).promise;
  const out = await PL.PDFDocument.create(), lost = [];
  try {
    for (let i = 1; i <= src.numPages; i++) {
      onProgress?.(`Keeping page ${i} of ${src.numPages}…`);
      try {
        const p = await src.getPage(i), v1 = p.getViewport({ scale: 1 }), k = Math.min(2, 2400 / Math.max(v1.width, v1.height)), vp = p.getViewport({ scale: k });
        const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await p.render({ canvasContext: g, viewport: vp }).promise;
        const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer()); c.width = c.height = 0;
        const img = await out.embedJpg(jpg), pg = out.addPage([v1.width, v1.height]); pg.drawImage(img, { x: 0, y: 0, width: v1.width, height: v1.height });
      } catch { lost.push(i); }
    }
  } finally { await src.destroy(); }
  if (!out.getPageCount()) throw new Error('no pages could be recovered');
  notes.push('the pages were kept as pictures (their text is no longer selectable – use Searchable (OCR) to get it back)');
  return { bytes: await out.save(), how: 'pictures', pages: out.getPageCount() + lost.length, lost, note: notes.join('; ') };
}

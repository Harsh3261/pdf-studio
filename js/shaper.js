// Text in scripts the bundled families lack – Hindi, Gujarati, Bengali, Tamil, Arabic, Hebrew, Thai, Chinese, Japanese,
// Korean and more – written into the PDF as it looks on screen (1.7.1). HarfBuzz (the shaper browsers use) joins the letters
// and places the marks; the Noto Sans file with the letters is embedded with only the glyphs used. Every glyph carries the
// letters it stands for, so the text can be searched and copied. Loaded only when a text needs it.
import { PL, appFont, FontAway } from './lib.js?v=3.13.0';
import { filesFor, eastOrder } from './scriptfonts.js?v=3.13.0';
const { PDFHexString, PDFFont, PDFPage } = PL;
let hbP = null;
const harfbuzz = () => hbP ??= import('../vendor/harfbuzz/index.mjs?v=3.13.0').catch(e => { hbP = null; throw e; });
// letters set in a script font before the text's own fonts are asked (their drawings of these are partial, or none)
export const isScript = (cp) => (cp >= 0x530 && cp < 0x1d00) || (cp >= 0x2e80 && cp < 0xe000) || (cp >= 0xf900 && cp < 0xfe00) || (cp >= 0xfe30 && cp <= 0xffef) || (cp >= 0x20000 && cp < 0x32000);
export const isEast = (cp) => cp >= 0x2e80 && !(cp >= 0xfb1d && cp < 0xff00); // (Chinese, Japanese, Korean: many small files)
export const RTL = /[\u0590-\u05ff\u0600-\u065f\u066a-\u06ef\u06fa-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
export const JOINER = /[\p{M}\u200c\u200d]/u;

// ---------- the font file ----------
const inflate = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
async function tablesOf(buf) { // a WOFF file's tables, unpacked
  const d = new DataView(buf), out = {};
  for (let i = 0, p = 44; i < d.getUint16(12); i++, p += 20) {
    const tag = String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3)), off = d.getUint32(p + 4), cl = d.getUint32(p + 8), ol = d.getUint32(p + 12);
    const raw = new Uint8Array(buf, off, cl); out[tag] = cl < ol ? await inflate(raw) : raw.slice();
  }
  return out;
}
function sfnt(tables) { // the tables as a TrueType file
  const tags = Object.keys(tables).sort(), n = tags.length, pow = 2 ** Math.floor(Math.log2(n)); let off = 12 + 16 * n;
  const out = new Uint8Array(off + tags.reduce((s, t) => s + ((tables[t].length + 3) & ~3), 0)), d = new DataView(out.buffer);
  d.setUint32(0, 0x10000); d.setUint16(4, n); d.setUint16(6, pow * 16); d.setUint16(8, Math.log2(pow)); d.setUint16(10, n * 16 - pow * 16);
  tags.forEach((t, i) => {
    const b = tables[t], p = 12 + 16 * i; out.set(b, off); for (let k = 0; k < 4; k++) out[p + k] = t.charCodeAt(k);
    let sum = 0; for (let k = 0; k < (b.length + 3 & ~3); k += 4) sum = (sum + d.getUint32(off + k)) >>> 0;
    d.setUint32(p + 4, sum); d.setUint32(p + 8, off); d.setUint32(p + 12, b.length); off += (b.length + 3) & ~3;
  });
  return out;
}
const view = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
// only the outlines of the glyphs used (and the parts they are built from); glyph numbers stay as they are. built: the
// new glyphs, each put together from others: [[glyph, dx, dy], …]
function subset(t, used, built) {
  const head = t.head.slice(), long = view(head).getInt16(50), loca = view(t.loca), n = view(t.maxp).getUint16(4), at = (g) => long ? loca.getUint32(g * 4) : loca.getUint16(g * 2) * 2;
  const keep = new Set([0, ...used]), todo = [...keep], G = view(t.glyf);
  while (todo.length) {
    const g = todo.pop(), a = at(g), b = at(g + 1); if (b <= a || G.getInt16(a) >= 0) continue;
    for (let p = a + 10, f = 32; f & 32;) { f = G.getUint16(p); const c = G.getUint16(p + 2); if (!keep.has(c)) { keep.add(c); todo.push(c); } p += 4 + (f & 1 ? 4 : 2) + (f & 8 ? 2 : f & 64 ? 4 : f & 128 ? 8 : 0); }
  }
  const L = new Uint8Array((n + 1) * 4), lv = view(L), parts = []; let off = 0;
  for (let g = 0; g < n; g++) { lv.setUint32(g * 4, off); if (keep.has(g)) { const b = t.glyf.subarray(at(g), at(g + 1)); parts.push([off, b]); off += (b.length + 3) & ~3; } }
  const N = n + built.length, LL = new Uint8Array((N + 1) * 4), l2 = view(LL); LL.set(L); l2.setUint32(n * 4, off);
  const hmtx = new Uint8Array(t.hmtx.length + built.length * 2), hv = view(hmtx); hmtx.set(t.hmtx);
  let most = 1;
  built.forEach((ps, i) => {
    const b = new Uint8Array(10 + ps.length * 8 + 2 & ~3), w = view(b), boxes = ps.map(([g, dx, dy]) => [2, 4, 6, 8].map((o, k) => G.getInt16(at(g) + o) + (k % 2 ? dy : dx)));
    const box = [0, 1, 2, 3].map(k => Math[k < 2 ? 'min' : 'max'](...boxes.map(x => x[k]))); most = Math.max(most, ps.length);
    w.setInt16(0, -1); box.forEach((v, k) => w.setInt16(2 + k * 2, v));
    ps.forEach(([g, dx, dy], k) => { const p = 10 + k * 8; w.setUint16(p, k < ps.length - 1 ? 0x23 : 3); w.setUint16(p + 2, g); w.setInt16(p + 4, dx); w.setInt16(p + 6, dy); });
    parts.push([off, b]); off += b.length; l2.setUint32((n + i + 1) * 4, off); hv.setInt16(t.hmtx.length + i * 2, box[0]);
  });
  const maxp = t.maxp.slice(), mv = view(maxp); mv.setUint16(4, N); if (maxp.length >= 32) { mv.setUint16(28, Math.max(most, mv.getUint16(28))); mv.setUint16(30, mv.getUint16(30) + 1); }
  const glyf = new Uint8Array(off || 4); for (const [o, b] of parts) glyf.set(b, o);
  view(head).setInt16(50, 1);
  const out = { head, hhea: t.hhea, maxp, hmtx, loca: LL, glyf }; for (const k of ['cvt ', 'fpgm', 'prep']) if (t[k]) out[k] = t[k];
  return sfnt(out);
}
const hasInk = (t, g) => { const long = view(t.head).getInt16(50), l = view(t.loca); return long ? l.getUint32(g * 4 + 4) > l.getUint32(g * 4) : l.getUint16(g * 2 + 2) > l.getUint16(g * 2); };
const files = new Map(); // name → { hb font, tables, … }, shared by every save
function openFile(name) {
  if (!files.has(name)) files.set(name, (async () => {
    const [hb, r] = await Promise.all([harfbuzz(), appFont(name, '.woff')]);
    const t = await tablesOf(r), face = new hb.Face(new hb.Blob(sfnt(t).buffer)), font = new hb.Font(face);
    const upem = view(t.head).getUint16(18); font.setScale(upem, upem);
    return { hb, t, font, upem, gids: new Map(), name: 'NotoSans-' + name.replace(/^script\/noto-sans-|-400-normal$/g, '').replace(/(\w+)-\1/, '$1') };
  })().catch(e => { files.delete(name); throw e; }));
  return files.get(name);
}
// the text as the pieces it is drawn in: a letter with its marks, or letters joined into one shape. Each is one glyph in the
// PDF, standing for exactly its letters – so a word is read back, searched and copied as it was typed
function shape(F, text) {
  const b = new F.hb.Buffer(); b.addText(text); b.guessSegmentProperties(); F.hb.shape(F.font, b);
  const inf = b.getGlyphInfos(), pos = b.getGlyphPositions(), starts = [...new Set(inf.map(g => g.cluster))].sort((x, y) => x - y), out = [];
  for (let i = 0; i < inf.length;) {
    const c = inf[i].cluster, parts = []; let x = 0;
    for (; i < inf.length && inf[i].cluster === c; i++) { const g = inf[i].codepoint; if (hasInk(F.t, g)) parts.push([g, x + pos[i].xOffset, pos[i].yOffset]); x += pos[i].xAdvance; }
    out.push({ parts, adv: x, str: text.slice(c, starts[starts.indexOf(c) + 1] ?? text.length) });
  }
  return out;
}
const hasGlyph = (F, cp) => { if (!F.gids.has(cp)) F.gids.set(cp, !!F.font.nominalGlyph(cp)); return F.gids.get(cp); };

// ---------- the font in the PDF (stands in for pdf-lib's own embedder) ----------
class ScriptEmbedder {
  constructor(F, key) { this.F = F; this.fontName = F.name; this.key = key; this.cids = new Map(); this.list = [null]; this.memo = new Map(); this.k = 1000 / F.upem; }
  glyphs(text) {
    if (!this.memo.has(text)) this.memo.set(text, shape(this.F, text).map(g => {
      const id = [g.parts.join(';'), g.adv, g.str].join('|'); let cid = this.cids.get(id);
      if (!cid) { cid = this.list.length; this.cids.set(id, cid); this.list.push(g); }
      return { ...g, cid };
    }));
    return this.memo.get(text);
  }
  encodeText(text) { return PDFHexString.of(this.glyphs(text).map(g => g.cid.toString(16).padStart(4, '0')).join('')); }
  widthOfTextAtSize(text, size) { return this.glyphs(text).reduce((s, g) => s + g.adv, 0) * size / this.F.upem; }
  heightOfFontAtSize(size) { const h = view(this.F.t.hhea); return (h.getInt16(4) - h.getInt16(6)) * size / this.F.upem; }
  sizeOfFontAtHeight(h) { return h / this.heightOfFontAtSize(1); }
  async embedIntoContext(ctx, ref) {
    const t = this.F.t, k = this.k, L = this.list, h = view(t.head), hh = view(t.hhea), n0 = view(t.maxp).getUint16(4), built = [], at = new Map();
    const blank = () => { for (let g = 1; g < n0; g++) if (!hasInk(t, g)) return g; return 0; };
    const gidOf = ({ parts: p }) => { if (!p.length) return blank(); if (p.length === 1 && !p[0][1] && !p[0][2]) return p[0][0]; const k = p.join(';'); if (!at.has(k)) { at.set(k, n0 + built.length); built.push(p); } return at.get(k); };
    const gids = L.map(g => g ? gidOf(g) : 0), file = subset(t, L.slice(1).flatMap(g => g.parts.map(p => p[0])), built);
    let tag = '', x = [...(this.key + L.length)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); for (let i = 0; i < 6; i++) { tag += String.fromCharCode(65 + x % 26); x = Math.floor(x / 26) + 11 * i; }
    const name = `${tag}+${this.F.name}`, map = new Uint8Array(L.length * 2); gids.forEach((g, i) => { map[i * 2] = g >> 8; map[i * 2 + 1] = g & 255; });
    const hex = (n) => n.toString(16).padStart(4, '0'), u16 = (s) => [...Array(s.length).keys()].map(i => hex(s.charCodeAt(i))).join('');
    const rows = L.map((g, i) => g && g.str ? `<${hex(i)}> <${u16(g.str)}>` : null).filter(Boolean); let bf = '';
    for (let i = 0; i < rows.length; i += 100) { const r = rows.slice(i, i + 100); bf += `${r.length} beginbfchar\n${r.join('\n')}\nendbfchar\n`; }
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${bf}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    const desc = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: [36, 38, 40, 42].map(o => h.getInt16(o) * k), ItalicAngle: 0, Ascent: hh.getInt16(4) * k, Descent: hh.getInt16(6) * k, CapHeight: 714, StemV: 80, FontFile2: ctx.register(ctx.flateStream(file, { Length1: file.length })) }));
    const cid = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, CIDSystemInfo: { Registry: PL.PDFString.of('Adobe'), Ordering: PL.PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 0, W: [1, L.slice(1).map(g => +(g.adv * k).toFixed(2))], CIDToGIDMap: ctx.register(ctx.flateStream(map)) }));
    const dict = ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: ctx.register(ctx.flateStream(cmap)) });
    if (ref) { ctx.assign(ref, dict); return ref; }
    return ctx.register(dict);
  }
}
Object.setPrototypeOf(ScriptEmbedder.prototype, PL.CustomFontEmbedder.prototype); // (pdf-lib takes only its own kinds)
// the script font for a character: { key, font } in this document, or null when no bundled file has it
export async function scriptFont(doc, cache, cp, text, bold) {
  let away = null; for (const name of filesFor(cp, eastOrder(text))) {
    const F = await openFile(name).catch((e) => { if (e?.name === 'FontAway') away = e; return null; }); if (!F || !hasGlyph(F, cp)) continue;
    const key = name + (bold ? '|b' : '');
    if (!cache.has(key)) { const f = PDFFont.of(doc.context.nextRef(), doc, new ScriptEmbedder(F, key)); f.scriptBold = !!bold; doc.fonts.push(f); cache.set(key, f); }
    return { key, font: cache.get(key), has: (c) => hasGlyph(F, c) };
  }
  if (away) throw new FontAway(`“${String.fromCodePoint(cp)}” needs a font that is not on this device yet. Go online once, then save again.`); // (it was saved as an empty box, 3.13.0)
  return null;
}

// ---------- drawing ----------
// pdf-lib's drawText for every other font
export const drawing = { invisible: false }; // (a text layer under a picture: the bold stroke stays off)
const plain = PDFPage.prototype.drawText;
PDFPage.prototype.drawText = function (text, o = {}) {
  const E = o.font?.embedder; if (!(E instanceof ScriptEmbedder)) return plain.call(this, text, o);
  o.font.modified = true;
  const size = o.size || 24, a = (o.rotate?.angle || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), name = this.node.newFontDictionary(o.font.name, o.font.ref);
  const ops = [PL.pushGraphicsState()];
  if (o.opacity != null && o.opacity < 1 || o.blendMode) ops.push(PL.setGraphicsState(this.node.newExtGState('GS', this.doc.context.obj({ Type: 'ExtGState', ca: o.opacity ?? 1, CA: o.opacity ?? 1, ...(o.blendMode ? { BM: o.blendMode } : {}) }))));
  const col = o.color || PL.rgb(0, 0, 0); ops.push(PL.beginText(), PL.setFillingColor(col));
  if (o.font.scriptBold && !drawing.invisible) ops.push(PL.setStrokingColor(col), PL.setLineWidth(size * 0.032), PL.setTextRenderingMode(PL.TextRenderingMode.FillAndOutline));
  ops.push(PL.setFontAndSize(name, size));
  ops.push(PL.setTextMatrix(c, s, -s, c, o.x || 0, o.y || 0), PL.showText(o.font.encodeText(text)), PL.endText(), PL.popGraphicsState()); this.pushOperators(...ops);
};
// a line holding right-to-left words, its runs put in the order they are read off the page, left to right (the line itself
// runs left to right, as on screen): words of a right-to-left stretch, and the numbers between them, go from right to left
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
export function visualOrder(runs) {
  const parts = []; for (const r of runs) for (const t of RTL.test(r.text) ? [r.text] : r.text.split(/([\p{N}][\p{N}.,:/]*(?<=\p{N})|[^\p{L}\p{M}\p{N}\u200c\u200d])/u)) if (t) parts.push({ ...r, text: t, d: RTL.test(t) ? 'R' : /\p{L}/u.test(t) ? 'L' : 'N' });
  const out = [];
  for (let i = 0; i < parts.length;) {
    if (parts[i].d !== 'R') { out.push(parts[i++]); continue; }
    let end = i; for (let j = i; j < parts.length && parts[j].d !== 'L'; j++) if (parts[j].d === 'R' || /\p{N}/u.test(parts[j].text)) end = j; // (a number after them belongs to them)
    for (let j = end + 1, open = 0; j < parts.length && parts[j].d === 'N' && /^[)\]}»\s]$/.test(parts[j].text); j++) { open = parts.slice(i, j).filter(x => x.text === MIRROR[parts[j].text]).length - parts.slice(i, j).filter(x => x.text === parts[j].text).length; if (open > 0) end = j; else break; } // (a bracket opened among them closes there)
    for (let j = end; j >= i; j--) out.push(parts[j].d === 'N' ? { ...parts[j], text: MIRROR[parts[j].text] || parts[j].text } : parts[j]);
    i = end + 1;
  }
  return out;
}

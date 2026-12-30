// Output pipeline: assemble pages, write annotations/content/fields, apply redactions, compress, export.
import { SYMBOL_CHARS } from './symchars.js?v=3.13.1';
import { tiltFrame, dataUrlToBytes, PL, pdfjsLib, PDFJS_OPTS, fontkit, frame, hexToRgb, isWinAnsi, canvasToBytes, padRect, bboxOfPoints, isIOS, CANVAS_MAX, capScale, freeCanvas, assetBytes, hasPicture, appFont, FontAway } from './lib.js?v=3.13.1';
import { S, srcById, sourcesChecked, pageMeta, pageAnnots, delKey, FAMILIES, fontIndex, famOf, ASC, LINE, lineH, lineDrops, layoutLines, layoutRich, segFace, scriptShift, textLines } from './state.js?v=3.13.1';
import { objBBox, stampTextWidth, markerFont, printObjs, paraEnds, patchOf } from './objects.js?v=3.13.1';
import * as ScanInk from './scanink.js?v=3.13.1';
import * as Flow from './flow.js?v=3.13.1';
import * as SH from './shapes.js?v=3.13.1';
import * as UserFonts from './userfonts.js?v=3.13.1';
import * as DocFonts from './docfonts.js?v=3.13.1';
import * as Marks from './marks.js?v=3.13.1';
import * as DocInfo from './docinfo.js?v=3.13.1';
import * as Measure from './measure.js?v=3.13.1';
import * as Calc from './formcalc.js?v=3.13.1';

const { PDFDocument, PDFName, PDFHexString, PDFString, PDFArray, PDFDict, PDFRef, PDFRawStream, StandardFonts, degrees, rgb, cmyk, grayscale } = PL;
const N = (s) => PDFName.of(s);

// ---------- operators ----------
function pathOps(path) {
  const o = [];
  for (const c of path) {
    if (c[0] === 'M') o.push(PL.moveTo(c[1], c[2]));
    else if (c[0] === 'L') o.push(PL.lineTo(c[1], c[2]));
    else if (c[0] === 'C') o.push(PL.appendBezierCurve(c[1], c[2], c[3], c[4], c[5], c[6]));
    else if (c[0] === 'Z') o.push(PL.closePath());
  }
  return o;
}
const fillRgb = (hex) => { const [r, g, b] = hexToRgb(hex); return PL.setFillingRgbColor(r, g, b); };
const strokeRgb = (hex) => { const [r, g, b] = hexToRgb(hex); return PL.setStrokingRgbColor(r, g, b); };

// Resource registrars: one for an appearance stream (own dict), one for direct page content.
function apResources(ctx) {
  const gs = {}, fonts = {}; let n = 0;
  return {
    gs(dict) { const k = 'G' + (n++); gs[k] = ctx.register(ctx.obj(dict)); return k; },
    font(ref) { const k = 'F' + (n++); fonts[k] = ref; return k; },
    dict() { const d = {}; if (Object.keys(gs).length) d.ExtGState = gs; if (Object.keys(fonts).length) d.Font = fonts; return ctx.obj(d); },
  };
}
function pageResources(page, ctx) {
  return {
    gs(dict) { return page.node.newExtGState('GS', ctx.register(ctx.obj(dict))); },
    font(ref) { return page.node.newFontDictionary('F', ref); },
  };
}

// Operators drawing an annotation-type object (shared by appearance streams and flattening).
async function markOps(o, res, doc, fonts) {
  const op = o.opacity ?? 1;
  const ops = [];
  const alpha = (fillA, strokeA, bm) => { if (fillA < 1 || strokeA < 1 || bm) ops.push(PL.setGraphicsState(res.gs({ Type: 'ExtGState', ca: fillA, CA: strokeA, ...(bm ? { BM: bm } : {}) }))); };
  switch (o.type) {
    case 'markup':
      if (o.sub === 'highlight') { alpha(op, op, 'Multiply'); ops.push(fillRgb(o.color)); for (const q of o.quads) ops.push(...pathOps(SH.quadPolygon(q)), PL.fill()); }
      else { alpha(1, op); ops.push(strokeRgb(o.color)); for (const q of o.quads) { const l = SH.quadLine(q, o.sub === 'underline' ? 'under' : 'strike'); ops.push(PL.setLineWidth(l.width), ...pathOps(l.path), PL.stroke()); } }
      break;
    case 'ink':
      alpha(1, op); ops.push(strokeRgb(o.color), PL.setLineWidth(o.width), PL.setLineCap(1), PL.setLineJoin(1));
      for (const p of o.paths) ops.push(...pathOps(SH.inkPath(p)), PL.stroke());
      break;
    case 'shape': {
      alpha(op, op);
      const path = o.sub === 'ellipse' ? SH.ellipsePath(o.rect) : SH.rectPath(o.rect);
      if (o.edge) ops.push(strokeRgb(o.edge), PL.setLineWidth(o.width + 2), ...pathOps(path), PL.stroke());
      ops.push(strokeRgb(o.color), PL.setLineWidth(o.width));
      if (o.fill) ops.push(fillRgb(o.fill), ...pathOps(path), o.width > 0 ? PL.fillAndStroke() : PL.fill());
      else ops.push(...pathOps(path), PL.stroke());
      break;
    }
    case 'line': {
      alpha(1, op);
      const [x1, y1, x2, y2] = o.pts;
      if (o.edge) { ops.push(strokeRgb(o.edge), PL.setLineWidth(o.width + 2), PL.setLineCap(1), PL.setLineJoin(1), ...pathOps([['M', x1, y1], ['L', x2, y2]]), PL.stroke()); if (o.arrow) ops.push(...pathOps(SH.arrowHead(x1, y1, x2, y2, o.width)), PL.stroke()); }
      ops.push(strokeRgb(o.color), PL.setLineWidth(o.width), PL.setLineCap(1), PL.setLineJoin(1), ...pathOps([['M', x1, y1], ['L', x2, y2]]), PL.stroke());
      if (o.arrow) ops.push(...pathOps(SH.arrowHead(x1, y1, x2, y2, o.width)), PL.stroke());
      break;
    }
    case 'note': {
      const f = frame(o.rect, o.rot || 0);
      const n = SH.notePath(f.m);
      ops.push(fillRgb(o.color), strokeRgb('#222222'), PL.setLineWidth(0.8), PL.setLineJoin(1), ...pathOps(n.outline), PL.fillAndStroke(), PL.setLineWidth(1), ...pathOps(n.lines), PL.stroke());
      break;
    }
    case 'stamp': {
      const f = frame(o.rect, o.rot || 0);
      const font = await getFont(doc, fonts, 'sans', 1, o.label + (o.subtext || ''));
      const fk = res.font(font.ref);
      const sw = Math.max(1.5, f.H * 0.06);
      ops.push(PL.pushGraphicsState(), PL.concatTransformationMatrix(...f.m));
      alpha(0.08 * op, op);
      ops.push(fillRgb(o.color), strokeRgb(o.color), PL.setLineWidth(sw), ...pathOps(SH.roundRectPath([sw / 2, sw / 2, f.W - sw / 2, f.H - sw / 2], f.H * 0.18)), PL.fillAndStroke());
      if (op < 1) ops.push(PL.setGraphicsState(res.gs({ Type: 'ExtGState', ca: op, CA: op })));
      else ops.push(PL.setGraphicsState(res.gs({ Type: 'ExtGState', ca: 1, CA: 1 })));
      const hasSub = !!o.subtext;
      let fs = hasSub ? f.H * 0.4 : f.H * 0.52;
      const tw = font.widthOfTextAtSize(o.label, fs);
      if (tw > f.W * 0.8) fs *= f.W * 0.8 / tw;
      const w1 = font.widthOfTextAtSize(o.label, fs);
      const y1 = hasSub ? f.H * 0.52 : f.H * 0.5 + fs * 0.36;
      ops.push(fillRgb(o.color), PL.beginText(), PL.setFontAndSize(fk, fs), PL.setTextMatrix(1, 0, 0, -1, (f.W - w1) / 2, y1), PL.showText(font.encodeText(o.label)), PL.endText());
      if (hasSub) {
        const fs2 = f.H * 0.2, w2 = font.widthOfTextAtSize(o.subtext, fs2);
        ops.push(PL.beginText(), PL.setFontAndSize(fk, fs2), PL.setTextMatrix(1, 0, 0, -1, (f.W - w2) / 2, f.H * 0.82), PL.showText(font.encodeText(o.subtext)), PL.endText());
      }
      ops.push(PL.popGraphicsState());
      break;
    }
  }
  return ops;
}

// ---------- fonts ----------
const fileCache = new Map();
async function fontFile(name, ext) {
  if (name.startsWith('user:')) return UserFonts.fileBytes(name.slice(5)); // a font you added (kept on this device)
  if (name.startsWith('doc:')) return DocFonts.fileBytes(name.slice(4)); // the PDF's own font (this session)
  const k = name + ext;
  if (!fileCache.has(k)) fileCache.set(k, appFont(name, ext).catch(e => { fileCache.delete(k); throw e; }));
  return fileCache.get(k);
}
// your fonts: PostScript-outline (CFF) fonts and fonts whose licence forbids subsetting are embedded whole
const subsetOk = (file) => file.startsWith('doc:') ? !DocFonts.isCff(file.replace(/\.(woff|ttf)$/, '').slice(4)) : !file.startsWith('user:') || UserFonts.canSubset(file.replace(/\.(woff|ttf)$/, '').slice(5));
async function embedOne(doc, cache, file) {
  doc.registerFontkit(await fontkit());
  const name = file.replace(/\.(woff|ttf)$/, ''), sub = subsetOk(file);
  const font = await doc.embedFont(await fontFile(name, (file.match(/\.(woff|ttf)$/) || ['.woff'])[0]), { subset: sub });
  if (!sub && name.startsWith('user:') && UserFonts.isCff(name.slice(5))) (cache.cff ??= []).push(font);
  if (!sub && name.startsWith('doc:') && DocFonts.isCff(name.slice(4))) (cache.cff ??= []).push(font);
  return font;
}
async function embedFile(doc, cache, file) {
  if (!cache.has(file)) cache.set(file, embedOne(doc, cache, file));
  return cache.get(file);
}
// pdf-lib writes a whole (unsubset) OpenType-CFF font as if it were TrueType (CIDFontType2 + FontFile2). Once all
// text is drawn, write it out and relabel it as the PDF spec has it (CIDFontType0 + FontFile3 /OpenType), so every
// reader takes it. Called just before saving.
async function finishFonts(doc, cache) {
  for (const f of cache?.cff || []) {
    try {
      await f.embed();
      const t0 = doc.context.lookup(f.ref, PDFDict), cid = t0.lookup(N('DescendantFonts'), PDFArray).lookup(0, PDFDict);
      cid.set(N('Subtype'), N('CIDFontType0')); cid.delete(N('CIDToGIDMap'));
      const fd = cid.lookup(N('FontDescriptor'), PDFDict), ref = fd.get(N('FontFile2'));
      if (ref) { fd.delete(N('FontFile2')); fd.set(N('FontFile3'), ref); doc.context.lookup(ref).dict.set(N('Subtype'), N('OpenType')); }
    } catch (e) { cache.warn?.('A font you added could not be finished cleanly: ' + e.message); }
  }
}
// (a light test: the shaper and its fonts are fetched only for text that needs them)
const needsShaper = (t) => /[\u0530-\u1cff\u2e80-\udfff\uf900-\ufdff\ufe30-\uffef]/.test(t);
let shP = null; const shaper = () => shP ??= import('./shaper.js?v=3.13.1').catch(e => { shP = null; throw e; });
// Split a line into runs so every character uses the first font that actually contains it.
async function fontRuns(doc, cache, o, text) {
  const family = famOf(o), idx = fontIndex(o), fam = FAMILIES[family];
  const chain = [];
  if (fam.woff) chain.push({ file: fam.woff[idx] + '.woff' });
  const base = fam.woff ? FAMILIES[fam.fallback] : fam;
  // (one font object for all the lines in it, 2.45.7 – a new one for every line made a paragraph read back as lines
  //  of different fonts: opened here again it fell apart into pieces)
  if (!fam.woff && isWinAnsi(text)) { const k = 'std:' + fam.std[idx]; if (!cache.has(k)) cache.set(k, doc.embedFont(fam.std[idx])); return [{ text, font: await cache.get(k) }]; }
  { const nr = fam.doc && FAMILIES[fam.near]; if (nr?.woff) chain.push({ file: (nr.woff[fam.fbIdx] || nr.woff[0]) + '.woff' }); } // (3.9.0: a letter the PDF's font lacks is saved in the look-alike seen on screen)
  chain.push({ file: base.ttf[fam.fbIdx ?? idx] + '.ttf' }, { file: (idx & 1 ? 'DejaVuSans-Bold' : 'DejaVuSans') + '.ttf' });
  const fonts = [], std = chain.length + 1; let away = false; // (std: Helvetica, Times or Courier, which need no file – for a font not on this device yet, 3.14.0)
  const got = async (k) => { if (fonts[k] === undefined) fonts[k] = await embedFile(doc, cache, chain[k].file).catch(e => { if (e?.name !== 'FontAway') throw e; away = true; return null; }); return fonts[k]; };
  // the drawing symbols (3.0.0): from their own font in every family, as on screen – but a PDF's own font that has one keeps it
  const symAt = chain.length; chain.push({ file: 'VistaSymbols.ttf' });
  const pick = async (cp) => {
    if (SYMBOL_CHARS.has(String.fromCodePoint(cp))) { if (fam.doc && (await got(0))?.embedder?.font?.hasGlyphForCodePoint(cp)) return 0; if (await got(symAt)) return symAt; }
    for (let k = 0; k < symAt; k++) {
      const f = await got(k); if (!f) continue; const fk = f.embedder?.font;
      if (!fk || fk.hasGlyphForCodePoint(cp)) return k;
    }
    if (!away) return -1;
    const c = String.fromCodePoint(cp); if (!isWinAnsi(c)) throw new FontAway(`“${c}” needs a font that is not on this device yet. Go online once, then save again.`);
    if (!fonts[std]) { const name = base.std[fam.fbIdx ?? idx], key = 'std:' + name; if (!cache.has(key)) cache.set(key, doc.embedFont(name)); fonts[std] = await cache.get(key); cache.warn?.(`${fam.name} is not on this device yet, so its text was saved in ${name.replace(/-.*/, '')}. Go online once and save again to have it in ${fam.name}.`); }
    return std;
  };
  let runs = []; const missing = new Set(), Sh = needsShaper(text) ? await shaper() : null; let script = null;
  for (const ch of text) {
    const cp = ch.codePointAt(0), prev = runs[runs.length - 1];
    if (Sh) { // a script none of the families has – Hindi, Gujarati, Arabic, Thai, Chinese … (1.7.1; saved as empty boxes before)
      if (script && prev?.sf === script.font && Sh.JOINER.test(ch) && script.has(cp)) { prev.text += ch; continue; } // (a mark or joiner stays with its letter)
      if (Sh.isScript(cp)) { const g = script?.has(cp) && !Sh.isEast(cp) ? script : await Sh.scriptFont(doc, cache, cp, text, !!(idx & 1)); if (g) { script = g; if (prev?.sf === g.font) prev.text += ch; else runs.push({ k: -2, text: ch, sf: g.font }); continue; } }
    }
    let k = await pick(cp);
    if (k < 0) { missing.add(ch); k = symAt - 1; }
    const last = runs[runs.length - 1];
    if (last && last.k === k) last.text += ch; else runs.push({ k, text: ch });
  }
  if (Sh && Sh.RTL.test(text)) runs = Sh.visualOrder(runs);
  if (missing.size) cache.warn?.(`No bundled font has these characters, so they may show as boxes: ${[...missing].join(' ')}`);
  // (a PDF carries only the letters it used: name the ones that were not there, as typed; spaces alone are no news)
  { const miss = [...new Set(runs.filter(r => r.k > 0 && r.k < symAt).map(r => [...r.text].filter(c => !missing.has(c)).join('')).join(''))].filter(c => c.trim()); if (fam.woff && miss.length) cache.warn?.(`${fam.name}${fam.doc ? ' in this PDF has only the letters the PDF used' : ' does not have every character'} – “${miss.slice(0, 12).join(' ')}”${miss.length > 12 ? ' …' : ''} ${miss.length > 1 ? 'were' : 'was'} saved in ${FAMILIES[fam.near || fam.fallback]?.label || 'a look-alike font'} instead.`); }
  return runs.map(r => ({ text: r.text, font: r.sf || fonts[r.k] }));
}
async function getFont(doc, cache, family, idx, text, warn) {
  const fam = FAMILIES[family] || FAMILIES.sans;
  if (fam.woff) {
    const key = 'w:' + family + idx;
    if (!cache.has(key)) cache.set(key, embedOne(doc, cache, fam.woff[idx] + '.woff'));
    const font = await cache.get(key).catch(e => { if (e?.name !== 'FontAway') throw e; return null; });
    if (!font) { warn?.(`${fam.name} is not on this device yet, so its text was saved in ${FAMILIES[fam.fallback].label}. Go online once and save again to have it in ${fam.name}.`); return getFont(doc, cache, fam.fallback, idx, text, warn); }
    const fk = font.embedder?.font;
    const missing = fk && [...(text || '')].some(ch => ch !== '\n' && !fk.hasGlyphForCodePoint(ch.codePointAt(0)));
    if (!missing) return font;
    warn?.(`Some characters are not in ${fam.name}; that text was saved in ${FAMILIES[fam.fallback].label} instead.`);
    return getFont(doc, cache, fam.fallback, idx, text, warn);
  }
  const uni = !isWinAnsi(text || '');
  const key = (uni ? 'u:' : 's:') + family + idx;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      if (!uni) return doc.embedFont(fam.std[idx]);
      doc.registerFontkit(await fontkit());
      return doc.embedFont(await fontFile(fam.ttf[idx], '.ttf'), { subset: true });
    })());
  }
  return cache.get(key);
}

// ---------- annotations ----------
const STAMP_NAMES = { APPROVED: 'Approved', 'NOT APPROVED': 'NotApproved', DRAFT: 'Draft', FINAL: 'Final', CONFIDENTIAL: 'Confidential', EXPIRED: 'Expired', 'FOR COMMENT': 'ForComment', 'NOT FOR PUBLIC RELEASE': 'NotForPublicRelease' };
// (a name of its own for every other stamp: REJECTED was saved as “Draft”, the picture right but the name wrong, 3.13.0)
const stampName = (o) => STAMP_NAMES[o.label] || String(o.label || '').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase().replace(/(?:^| )([a-z0-9])/g, (m, c) => c.toUpperCase()) || 'Stamp';
const SUBTYPE = { markup: (o) => ({ highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut' })[o.sub], ink: () => 'Ink', shape: (o) => o.sub === 'ellipse' ? 'Circle' : 'Square', line: () => 'Line', note: () => 'Text', stamp: () => 'Stamp' };

async function addAnnotation(doc, page, o, fonts, author) {
  const ctx = doc.context;
  const res = apResources(ctx);
  const ops = await markOps(o, res, doc, fonts);
  const bbox = o.type === 'note' ? o.rect : padRect(objBBox(o), (o.width || 1) + (o.edge ? 3 : 1)); // (a note's box is its /Rect too: padded, its icon came out smaller, 3.13.0)
  const ap = ctx.register(ctx.formXObject(ops, { BBox: bbox, Resources: res.dict() }));
  const [r, g, b] = hexToRgb(o.color || '#000000');
  const d = {
    Type: 'Annot', Subtype: SUBTYPE[o.type](o), Rect: bbox, F: 4, C: [r, g, b], CA: o.opacity ?? 1,
    NM: PDFHexString.fromText(o.id), M: PDFString.fromDate(new Date()), T: PDFHexString.fromText(author || 'PDF Studio'),
    P: page.ref, AP: { N: ap },
  };
  if (o.text || o.comment) d.Contents = PDFHexString.fromText(o.text || o.comment);
  if (o.type === 'markup') { d.QuadPoints = o.quads.flat(); if (o.selText) d.Contents = PDFHexString.fromText(o.selText); }
  if (o.type === 'ink') { d.InkList = o.paths; d.BS = { W: o.width, S: 'S' }; }
  if (o.type === 'shape') { d.BS = { W: o.width, S: 'S' }; if (o.fill) d.IC = hexToRgb(o.fill); d.RD = [0, 0, 0, 0]; }
  if (o.type === 'line') { d.L = o.pts; d.BS = { W: o.width, S: 'S' }; d.LE = [N('None'), N(o.arrow ? 'OpenArrow' : 'None')]; }
  if (o.type === 'note') { d.Name = 'Comment'; d.Open = false; d.Rect = o.rect; d.Contents = PDFHexString.fromText(o.text || ''); }
  if (o.type === 'stamp') { d.Name = stampName(o); d.Contents = PDFHexString.fromText(o.label + (o.subtext ? ' ' + o.subtext : '')); }
  const dict = ctx.obj(d);
  if (o.type === 'note') { dict.set(N('Name'), N('Comment')); }
  if (o.type === 'stamp') dict.set(N('Name'), N(stampName(o)));
  page.node.addAnnot(ctx.register(dict));
}

// ---------- page content ----------
// Header, footer and watermark, after everything else on the page: in a stream of their own that says what it is, so other programs know them for what they
// are, and opened here again they can be changed or taken off (marks.js, takeOut). → was anything written (3.13.0)
async function writeMarks(doc, page, hf, wm, fonts, keep) {
  if (!hf.length && !wm) return false; const names = () => ['Font', 'ExtGState'].flatMap(k => page.node.Resources()?.lookup(N(k))?.keys?.() || []);
  wrapExisting(doc, page); const had = new Set(names()), Op = PL.PDFOperator, K = PL.PDFOperatorNames; page.contentStream = undefined;
  const part = async (sub, fn) => { page.pushOperators(Op.of(K.BeginMarkedContentSequence, ['/Artifact', `<</Type /Pagination /Subtype /${sub}>>`])); await fn(); page.pushOperators(Op.of(K.EndMarkedContent)); };
  for (const o of hf) await part(/^pm-h/.test(o.id) || (o.pagemark === 'ctrl' && S.marks.ctrl?.pos !== 'bottom') ? 'Header' : 'Footer', () => drawContent(doc, page, o, fonts, new Map()));
  if (wm) await part('Watermark', () => drawWatermark(doc, page, wm, fonts, wm.behind));
  if (keep) page.contentStream.dict.set(N('PDFStudioMark'), doc.context.obj(names().filter(x => !had.has(x)))); page.contentStream = undefined; return true;
}
// what an earlier save left of them: emptied when the file was opened (left out now, with its fonts), or part of a page that came from another file (stays as it is)
function pastMarks(pages) {
  const gone = new Set();
  for (const page of pages) { const C = page.node.Contents(); if (C instanceof PDFArray) for (let i = C.size() - 1; i >= 0; i--) { const d = page.doc.context.lookup(C.get(i))?.dict, L = d?.lookup?.(N('PDFStudioGone')); if (L) { C.remove(i); for (const n of L.asArray?.() || []) gone.add(n); } else d?.delete?.(N('PDFStudioMark')); } }
  if (gone.size) for (const page of pages) for (const k of ['Font', 'ExtGState']) { const R = page.node.Resources()?.lookup(N(k)); if (R instanceof PDFDict) for (const n of gone) R.delete(n); } // (pages often share one list of fonts)
}
// Watermark: text at an angle, centred as the page is shown, drawn last. Behind the text = blended (multiply): the paper takes its
// colour, what is written stays dark. (3.1.9: it was laid under the page, where the picture of a scan or photo page hid all of it – and
// “On top” was written before that picture, so it was hidden as well.)
async function drawWatermark(doc, page, w, fonts, behind) {
  const runs = await fontRuns(doc, fonts, { family: w.family, bold: w.bold, italic: false }, w.text);
  const width = runs.reduce((s, r) => s + r.font.widthOfTextAtSize(r.text, w.size), 0);
  const a = w.angle * Math.PI / 180, P = (x, y) => w.vp.convertToPdfPoint(x, y);
  const c = P(w.cx, w.cy), t1 = P(w.cx + Math.cos(a), w.cy - Math.sin(a)), n1 = P(w.cx - Math.sin(a), w.cy - Math.cos(a));
  const tx = [t1[0] - c[0], t1[1] - c[1]], nx = [n1[0] - c[0], n1[1] - c[1]], deg = Math.atan2(tx[1], tx[0]) * 180 / Math.PI;
  let x = c[0] - tx[0] * width / 2 - nx[0] * 0.36 * w.size, y = c[1] - tx[1] * width / 2 - nx[1] * 0.36 * w.size;
  const color = rgb(...hexToRgb(w.color));
  for (const r of runs) {
    page.drawText(r.text, { x, y, size: w.size, font: r.font, color, opacity: w.opacity, rotate: degrees(deg), ...(behind ? { blendMode: PL.BlendMode.Multiply } : {}) });
    const adv = r.font.widthOfTextAtSize(r.text, w.size); x += tx[0] * adv; y += tx[1] * adv;
  }
}
function wrapExisting(doc, page) {
  const ctx = doc.context;
  page.node.normalize();
  if (!page.node.Contents()) return;
  const s = ctx.register(ctx.contentStream([PL.pushGraphicsState()]));
  const e = ctx.register(ctx.contentStream([PL.popGraphicsState()]));
  page.node.wrapContentStreams(s, e);
}
// the colour an edited line's old letters were written in, exactly (CMYK, grey or RGB) – used while its colour is the
// one it came with (2.46.9)
const srcFill = new WeakMap();
const fillColor = (f) => f.k ? cmyk(...f.k.map(v => Math.min(1, Math.max(0, v)))) : f.rg ? rgb(...f.rg.map(v => Math.min(1, Math.max(0, v)))) : grayscale(Math.min(1, Math.max(0, f.g[0])));
async function drawContent(doc, page, o, fonts, imgCache) {
  const op = o.opacity ?? 1;
  if (o.type === 'panel') { const r = o.rect; page.drawRectangle({ x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], color: rgb(...hexToRgb(o.fill)), ...(o.stroke ? { borderColor: rgb(...hexToRgb(o.stroke)), borderWidth: 0.75 } : {}) }); return; }
  if (o.type === 'marker') {
    const f = frame(o.rect, o.rot || 0), d = Math.min(f.W, f.H);
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const res = pageResources(page, doc.context), fk = res.font(font.ref);
    const label = String(o.n), fs = markerFont(label, d), tw = font.widthOfTextAtSize(label.replace(/[^\x20-\x7e]/g, '?'), fs);
    const cx = f.W / 2, cy = f.H / 2, rr = d / 2 - 0.75;
    // a see-through fill (2.43.9): the disc filled at its strength, then its outline and number solid on top
    const thin = o.color && o.alpha != null && o.alpha < 1;
    const gsName = thin ? page.node.newExtGState('NumberFill', doc.context.register(doc.context.obj({ Type: 'ExtGState', ca: Math.max(0.05, o.alpha) }))) : null;
    const ring = pathOps(SH.ellipsePath([cx - rr, cy - rr, cx + rr, cy + rr]));
    page.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(...f.m),
      ...(thin ? [PL.pushGraphicsState(), PL.setGraphicsState(gsName), fillRgb(o.color), ...ring, PL.fill(), PL.popGraphicsState()] : []),
      ...(o.color && !thin ? [fillRgb(o.color)] : []), strokeRgb(o.edge || '#ffffff'), PL.setLineWidth(1.5),
      ...pathOps(SH.ellipsePath([cx - rr, cy - rr, cx + rr, cy + rr])), o.color && !thin ? PL.fillAndStroke() : PL.stroke(), // no fill: a ring
      fillRgb(o.ink || '#ffffff'), PL.beginText(), PL.setFontAndSize(fk, fs), (() => { const th = (o.tilt || 0) * Math.PI / 180, co = Math.cos(th), si = Math.sin(th); return PL.setTextMatrix(co, si, si, -co, cx - co * tw / 2 - si * fs * 0.36, cy - si * tw / 2 + co * fs * 0.36); })(), PL.showText(font.encodeText(label.replace(/[^\x20-\x7e]/g, '?'))), PL.endText(), PL.popGraphicsState());
    return;
  }
  if (o.type === 'whiteout') { const r = o.rect; page.drawRectangle({ x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], color: rgb(...hexToRgb(o.color || '#ffffff')) }); return; }
  if (o.type === 'textedit' && !o.coverDone && !o.comb) await drawCover(doc, page, o, imgCache);
  if (o.type === 'textedit' && o.scan && !o.inkDone) { // text edited on a scan (3.0.0): its picture in the scan's ink, the words themselves invisible under it
    let pic = null; try { pic = await ScanInk.build(o, S.pages.find(p => p.objs.some(x => x.id === o.id))); } catch (err) { console.warn('scan look', err); }
    if (pic) {
      for (const q of pic.pics) { const b = dataUrlToBytes(q.url); page.drawImage(/^data:image\/png/.test(q.url) ? await doc.embedPng(b) : await doc.embedJpg(b), { x: q.r[0], y: q.r[1], width: q.r[2] - q.r[0], height: q.r[3] - q.r[1], opacity: op }); }
      page.pushOperators(PL.pushGraphicsState(), PL.setTextRenderingMode(PL.TextRenderingMode.Invisible));
      const Sh = needsShaper(o.text || '') ? await shaper() : null; if (Sh) Sh.drawing.invisible = true;
      try { await drawContent(doc, page, { ...o, coverDone: true, inkDone: true, underline: false, srcFill: null }, fonts, imgCache); } finally { if (Sh) Sh.drawing.invisible = false; }
      page.pushOperators(PL.popGraphicsState()); return;
    }
    if (o.comb) { // (its picture could not be made: plain letters, each in its box – an edit is never left out of the file without a word)
      const f = fonts.ocr ??= await doc.embedFont(StandardFonts.Helvetica), B = o.comb.bars, was = [...(o.orig || '')], now = [...(o.text || '')], s = o.size;
      for (let i = 0; i < B.length - 1; i++) { const a = (was[i] || ' ').trim(), b = (now[i] || ' ').trim(); if (a === b) continue; const x0 = B[i][0], x1 = B[i + 1][0], y0 = Math.min(B[i][1], B[i + 1][1]), y1 = Math.max(B[i][2], B[i + 1][2]); page.drawRectangle({ x: x0 + 1.4, y: y0 + 1.4, width: x1 - x0 - 2.8, height: y1 - y0 - 2.8, color: rgb(...hexToRgb(o.coverColor || '#ffffff')) }); if (b && isWinAnsi(b)) page.drawText(b, { x: (x0 + x1 - f.widthOfTextAtSize(b, s)) / 2, y: (y0 + y1) / 2 - s * 0.36, size: s, font: f, color: rgb(...hexToRgb(o.color || '#111111')) }); }
      return;
    }
  }
  if (o.type === 'text' || o.type === 'textedit') {
    if (!o.text) return;
    const f = tiltFrame(frame(o.rect, o.rot || 0), o.tilt, ASC * o.size);
    const sf = o.type === 'textedit' && o.ink0 && o.color === o.ink0 ? o.srcFill : null;
    const color = sf ? fillColor(sf) : rgb(...hexToRgb(o.color));
    // (o.track, 3.9.0: the space between the letters, as the PDF had it)
    const tr = o.track || 0, wide = (r, z) => r.font.widthOfTextAtSize(r.text, z) + tr * z * [...r.text].length, put = (t, q) => { if (tr) page.pushOperators(PL.setCharacterSpacing(+(tr * q.size).toFixed(4))); page.drawText(t, q); if (tr) page.pushOperators(PL.setCharacterSpacing(0)); };
    if (o.spans) { // rich text: each bold/italic/colour segment drawn with that real face, positions from the shared layout
      const RL = layoutRich(o), drops = lineDrops(o, RL), L = RL.slice(0, o.fit ?? Infinity); // (o.fit: the rest continues on the next page)
      for (let i = 0; i < L.length; i++) {
        const v = ASC * o.size + drops[i], bx = f.ax + f.dx * v, by = f.ay + f.dy * v;
        const ind = !i && o.indent && o.align !== 'center' ? o.indent : 0;
        // pieces: words and spaces of each segment, each with its face and colour
        const pcs = [];
        const just = o.align === 'justify' && !L[i].end && !L[i].segs.some(sg => /[\u0590-\u08ff\ufb1d-\ufefc]/.test(sg.t)) && L[i].segs.some(sg => /\s/.test(sg.t)); // (else each segment written whole)
        for (const sg of L[i].segs) for (const part of just ? sg.t.split(/(\s+)/) : [sg.t]) if (part) pcs.push({ t: part, sp: !part.trim(), runs: await fontRuns(doc, fonts, segFace(o, sg), part.trim() ? part : part.replace(/\s/g, ' ')), c: sg.c, u: !!sg.u, sz: segFace(o, sg).size, up: scriptShift(sg, o.size * (sg.z || 1)) }); // (spaces written too: copy and search keep the words apart)
        const wOf = (pc) => pc.runs.reduce((w, r) => w + wide(r, pc.sz), 0);
        const total = pcs.reduce((w, pc) => w + wOf(pc), 0), nsp = pcs.filter(pc => pc.sp).length;
        const gap = just && nsp ? Math.max(0, (f.W - 1 - ind - total) / nsp) : 0;
        let adv = o.align === 'center' ? Math.max(0, (f.W - total) / 2) : ind;
        for (const pc of pcs) {
          const adv0 = adv, pCol = pc.c ? rgb(...hexToRgb(pc.c)) : color;
          for (const r of pc.runs) { if (r.text) put(r.text, { x: bx + f.ux * adv - f.dx * pc.up, y: by + f.uy * adv - f.dy * pc.up, size: pc.sz, font: r.font, color: pCol, rotate: degrees(f.rot), opacity: op }); adv += wide(r, pc.sz); }
          if (pc.u && adv > adv0) {
            const uOff = pc.sz * 0.13 - pc.up, th = Math.max(0.5, pc.sz * 0.065);
            page.drawLine({ start: { x: bx + f.ux * adv0 + f.dx * uOff, y: by + f.uy * adv0 + f.dy * uOff }, end: { x: bx + f.ux * adv + f.dx * uOff, y: by + f.uy * adv + f.dy * uOff }, thickness: th, color: pCol, opacity: op });
          }
          if (pc.sp) adv += gap;
        }
      }
      return;
    }
    const lines = layoutLines(o).slice(0, o.fit ?? Infinity), ends = o.align === 'justify' ? paraEnds(o) : null;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i]; if (!ln) continue;
      const v = ASC * o.size + i * lineH(o);
      const bx = f.ax + f.dx * v, by = f.ay + f.dy * v;
      // justified (not a paragraph's last line): each word placed on its own, the gaps widened to fill the width
      if (ends && !ends[i] && /\S\s+\S/.test(ln) && !o.outline && !/[\u0590-\u08ff\ufb1d-\ufefc]/.test(ln)) {
        const words = ln.trim().split(/\s+/), wr = [];
        for (const w of words) wr.push(await fontRuns(doc, fonts, o, w));
        const wid = (rs) => rs.reduce((s2, r) => s2 + wide(r, o.size), 0);
        const ind = !i && o.indent ? o.indent : 0;
        const used = wr.reduce((s2, rs) => s2 + wid(rs), 0), gap = Math.max(0, (f.W - 1 - ind - used) / (words.length - 1));
        let adv = ind;
        for (const rs of wr) { for (const run of rs) { put(run.text, { x: bx + f.ux * adv, y: by + f.uy * adv, size: o.size, font: run.font, color, rotate: degrees(f.rot), opacity: op }); adv += wide(run, o.size); } adv += gap; }
        if (o.underline && adv - gap > ind) {
          const uOff = o.size * 0.13, th = Math.max(0.5, o.size * 0.065), advEnd = adv - gap;
          page.drawLine({ start: { x: bx + f.ux * ind + f.dx * uOff, y: by + f.uy * ind + f.dy * uOff }, end: { x: bx + f.ux * advEnd + f.dx * uOff, y: by + f.uy * advEnd + f.dy * uOff }, thickness: th, color, opacity: op });
        }
        continue;
      }
      const runs = await fontRuns(doc, fonts, o, ln);
      let adv = o.align === 'center' ? Math.max(0, (f.W - runs.reduce((w, r) => w + wide(r, o.size), 0)) / 2) : (!i && o.indent ? o.indent : 0);
      const adv0 = adv;
      // outlined text (photo labels): one pass, fill + dark outline, so the words exist once in the file
      if (o.outline) page.pushOperators(PL.pushGraphicsState(), PL.setTextRenderingMode(PL.TextRenderingMode.FillAndOutline), strokeRgb(o.outline), PL.setLineWidth(o.size * 0.06), PL.setLineJoin(1));
      for (const run of runs) {
        put(run.text, { x: bx + f.ux * adv, y: by + f.uy * adv, size: o.size, font: run.font, color, rotate: degrees(f.rot), opacity: op });
        adv += wide(run, o.size);
      }
      if (o.outline) page.pushOperators(PL.popGraphicsState());
      if (o.underline && adv > adv0) {
        const uOff = o.size * 0.13, th = Math.max(0.5, o.size * 0.065);
        page.drawLine({ start: { x: bx + f.ux * adv0 + f.dx * uOff, y: by + f.uy * adv0 + f.dy * uOff }, end: { x: bx + f.ux * adv + f.dx * uOff, y: by + f.uy * adv + f.dy * uOff }, thickness: th, color, opacity: op });
      }
    }
    return;
  }
  if (o.type === 'image' && o.block) { // a table or picture pushed on from the page before (2.43.6): the page's own drawing of it, exact
    const B = o.block.box, src = srcById(o.block.src); if (!src) return;
    // the file as opened (this page's drawings are being changed in this save), with the page's words outside the box
    // taken out – the box shows only its part, and search and copy find only its words
    const fk = 'fresh:' + o.block.src + ':' + o.block.idx + ':' + B.join();
    if (!imgCache.has(fk)) imgCache.set(fk, (async () => {
      const fd = await PDFDocument.load(src.bytes, { updateMetadata: false });
      try {
        const e0 = S.pages.find(p => p.src === o.block.src && p.idx === o.block.idx), c0 = e0 && await Flow.pageCtx(e0);
        const inB = (r) => { const x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2; return x > B[0] && x < B[2] && y > B[1] && y < B[3]; };
        const drop = c0 ? c0.lines.filter(L => !inB(L.rect)).map(L => L.rect) : [];
        if (drop.length) { const TS = await import('./textstrip.js?v=3.13.1'); TS.rewritePage(fd, fd.getPage(o.block.idx), { drop }); }
      } catch (err) { console.warn('carried block: words outside it kept (hidden)', err); }
      return fd;
    })());
    const fd = await imgCache.get(fk);
    const emb = await doc.embedPage(fd.getPage(o.block.idx), { left: B[0], bottom: B[1], right: B[2], top: B[3] });
    await emb.embed(); // (now, while its page is as read: left for the file's writing it was found without contents, 2.45.7)
    page.drawPage(emb, { x: o.rect[0], y: o.rect[1], width: B[2] - B[0], height: B[3] - B[1] });
    return;
  }
  if (o.type === 'image') {
    const a = S.assets.get(o.asset); if (!a) return;
    if (a.bw) { // a black & white scan: written as a 1-bit picture (sharp, and a fraction of the size)
      if (!imgCache.has(o.asset)) imgCache.set(o.asset, bitImage(doc, a));
      const ref = await imgCache.get(o.asset);
      if (ref) {
        const f = frame(o.rect, o.rot || 0), th = f.rot * Math.PI / 180, x = f.ax + f.dx * f.H, y = f.ay + f.dy * f.H;
        const name = page.node.newXObject('Bw', ref);
        page.pushOperators(PL.pushGraphicsState(), PL.concatTransformationMatrix(f.W * Math.cos(th), f.W * Math.sin(th), -f.H * Math.sin(th), f.H * Math.cos(th), x, y), PL.drawObject(name), PL.popGraphicsState());
        return;
      }
    }
    if (!imgCache.has(o.asset)) imgCache.set(o.asset, assetBytes(a).then(b => (a.mime === 'image/png' ? doc.embedPng(b) : doc.embedJpg(b))));
    const img = await imgCache.get(o.asset);
    const f = frame(o.rect, o.rot || 0);
    page.drawImage(img, { x: f.ax + f.dx * f.H, y: f.ay + f.dy * f.H, width: f.W, height: f.H, rotate: degrees(f.rot), opacity: op });
    return;
  }
  if (o.type === 'mark') {
    const res = pageResources(page, doc.context);
    const path = SH.markPath(o);
    page.pushOperators(PL.pushGraphicsState(), strokeRgb(o.color), fillRgb(o.color), PL.setLineWidth(o.width), PL.setLineCap(1), PL.setLineJoin(1), ...pathOps(path), o.sub === 'dot' ? PL.fill() : PL.stroke(), PL.popGraphicsState());
    void res;
  }
}
// Photo Measure: the line, its end ticks (dashed for the scale reference) and its value in a pill, as page content
async function drawMeasure(doc, page, o, entry, fonts) {
  const st = { family: 'sans', bold: true, italic: false };
  // widths from the font that will draw the label
  const lab = Measure.labelOf(entry, o), probe = Measure.labelGeom(entry, o, () => 0), runs = await fontRuns(doc, fonts, { ...st, size: probe.fs }, lab);
  const tw = runs.reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, probe.fs), 0);
  const g = Measure.labelGeom(entry, o, () => tw), at = (x, y) => [g.cx + x * g.c - y * g.s, g.cy + x * g.s + y * g.c];
  const w = o.width || 2, [x1, y1, x2, y2] = o.pts, dash = Measure.dashOf(o), edge = o.edge || '#1a1a1a';
  const path = [['M', x1, y1], ['L', x2, y2], ...Measure.ticks(o).flatMap(t => [['M', t[0], t[1]], ['L', t[2], t[3]]])];
  page.pushOperators(PL.pushGraphicsState(), PL.setLineCap(1),
    strokeRgb(edge), PL.setLineWidth(w + 2), ...pathOps(path), PL.stroke(),
    strokeRgb(o.color), PL.setLineWidth(w), ...(dash ? [PL.setDashPattern(dash, 0)] : []), ...pathOps(path), PL.stroke(), ...(dash ? [PL.setDashPattern([], 0)] : []),
    fillRgb(o.color), strokeRgb(edge), PL.setLineWidth(0.8), ...pathOps(SH.rectPath([-g.w / 2, -g.h / 2, g.w / 2, g.h / 2]).map(q => q.length < 3 ? q : [q[0], ...at(q[1], q[2])])), PL.fillAndStroke(),
    PL.popGraphicsState());
  let u = -tw / 2; const ink = rgb(...hexToRgb(Measure.inkOn(o.color)));
  for (const r of runs) { const [x, y] = at(u, -g.fs * 0.36); page.drawText(r.text, { x, y, size: g.fs, font: r.font, color: ink, rotate: degrees(o.rot || 0) }); u += r.font.widthOfTextAtSize(r.text, g.fs); }
}
// a black & white scan (a PNG of pure black / white) → a 1-bit DeviceGray image, Flate-compressed; null if it is not
// what the file no longer uses is left out of it (2.44.8): a page taken out or remade (a scanned page given a new look,
// an edited page drawn again) left its old pictures and drawings in the file, and every save made it bigger. Only what
// can be reached from the document itself is written; an encrypted file is left as it is.
function pruneUnused(doc, must = false) { // must: a failure stops the save (redaction), never passed over
  try {
    const ctx = doc.context, t = ctx.trailerInfo; if (t.Encrypt) { if (must) throw new Error('the file is protected'); return 0; }
    // (2.47.0) a page taken out of the document is gone even where a bookmark, a link or the tag tree still points to it
    // – those kept the whole page, its pictures and fonts, in the file (half of a 202-page manual deleted: the file
    // barely shrank, and the deleted pages were still in it)
    const live = new Set(), kids = [doc.catalog.get(PL.PDFName.of('Pages'))];
    while (kids.length) { const r = kids.pop(); const node = r instanceof PL.PDFRef ? ctx.lookup(r) : r; if (!(node instanceof PL.PDFDict)) continue; if (r instanceof PL.PDFRef) live.add(r.tag); const k = node.get(PL.PDFName.of('Kids')); const arr = k instanceof PL.PDFRef ? ctx.lookup(k) : k; if (arr instanceof PL.PDFArray) kids.push(...arr.asArray()); }
    const isDeadPage = (r, v) => v instanceof PL.PDFDict && v.get(PL.PDFName.of('Type'))?.toString() === '/Page' && !live.has(r.tag);
    const seen = new Set(), stack = [t.Root, t.Info].filter(Boolean);
    while (stack.length) {
      const o = stack.pop();
      if (o instanceof PL.PDFRef) { if (seen.has(o.tag)) continue; const v = ctx.lookup(o); if (isDeadPage(o, v)) continue; seen.add(o.tag); if (v) stack.push(v); }
      else if (o instanceof PL.PDFDict) { for (const [, v] of o.entries()) stack.push(v); }
      else if (o instanceof PL.PDFArray) { for (const v of o.asArray()) stack.push(v); }
      else if (o instanceof PL.PDFStream) stack.push(o.dict);
    }
    let n = 0; for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) { ctx.delete(ref); n++; }
    return n;
  } catch (e) { if (must) throw new Error('The redacted text could not be fully removed, so nothing was saved: ' + (e.message || e)); console.warn('unused parts could not be left out', e); return 0; }
}
export const keepScanOriginals = () => { try { return localStorage.getItem('pdfstudio.keepScanSrc') !== '0'; } catch { return true; } };
async function markLook(doc, page, e, bo, imgCache) {
  try {
    const sa = e.look?.src ? S.assets.get(e.look.src) : null, pa = S.assets.get(bo.asset); if (!hasPicture(pa) || (e.look?.src && (!hasPicture(sa) || sa.mime !== 'image/jpeg'))) return;
    // (written as its own image, not drawn; marked so a quick look at the file's bytes finds it – a page's own dictionary
    //  may be packed away in a compressed object stream). A photo page has no photo as taken: its picture is all.
    const sb = sa ? await assetBytes(sa) : null, src = !sa ? null : doc.context.register(PL.PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: sa.w, Height: sa.h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', PDFStudioScan: true, Length: sb.length }), sb));
    let pic = null;
    if (pa.mime === 'image/jpeg' && !pa.bw) pic = (await imgCache.get(bo.asset))?.ref; // (a PNG is kept as it is: the page holds it unpacked)
    if (!pic) { const pb = await assetBytes(pa); pic = doc.context.register(PL.PDFRawStream.of(doc.context.obj({ Length: pb.length }), pb)); } // (black & white: the page's PNG as it is – the page shows a 1-bit copy)
    const look = { v: 1, ...(sa ? { mode: e.look.mode, contrast: e.look.contrast, sharpen: e.look.sharpen, adj: e.look.adj || null } : { photo: true }), pic: pa.mime, bw: !!pa.bw, w: pa.w, h: pa.h, rect: bo.rect, rot: bo.rot || 0, scan: !!e.scan, ...(e.ocr?.words?.length ? { ocr: e.ocr } : {}) }; // (its read words too: the page's invisible text comes back with it, 2.45.0)
    const lk = PL.PDFHexString.fromText(JSON.stringify(look));
    // (a photo page: the mark the quick look finds is on a small stream of its own)
    const flag = sa ? null : doc.context.register(PL.PDFRawStream.of(doc.context.obj({ PDFStudioScan: true, Length: 1 }), new Uint8Array([49])));
    page.node.set(PL.PDFName.of('PDFStudioScan'), doc.context.obj({ ...(src ? { Src: src } : { Flag: flag }), Pic: pic, Look: lk }));
  } catch (err) { console.warn('the scan’s original could not be kept in the file', err); }
}
async function bitImage(doc, a) {
  try {
    const bmp = await createImageBitmap(a.blob || new Blob([a.bytes], { type: a.mime })), w = bmp.width, h = bmp.height;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); bmp.close?.();
    const px = g.getImageData(0, 0, w, h).data; freeCanvas(c);
    const row = Math.ceil(w / 8), bits = new Uint8Array(row * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4] >= 128) bits[y * row + (x >> 3)] |= 0x80 >> (x & 7); // 1 = white
    const z = new Uint8Array(await new Response(new Blob([bits]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const st = doc.context.flateStream ? PL.PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode', Length: z.length }), z) : null;
    return st ? doc.context.register(st) : null;
  } catch (e) { console.warn(e); return null; }
}
async function flattenMark(doc, page, o, fonts) {
  const res = pageResources(page, doc.context);
  const ops = await markOps(o, res, doc, fonts);
  page.pushOperators(PL.pushGraphicsState(), ...ops, PL.popGraphicsState());
}

// ---------- forms ----------
// a tick box or a choice button: on where its own value is the chosen one (3.13.0: boxes of one name with different values, Yes / No, all counted as the first)
function setButton(field, v) {
  const f = field.acroField, ws = f.getWidgets(), vals = ws.map(w => w.getOnValue()).filter(Boolean), on = v === true ? vals[0] : v && v !== 'Off' ? vals.find(x => x.decodeText() === v) : null;
  if (v === true && !on) return field.check(); if (!on && v && v !== 'Off') throw new Error('it has no such choice');
  f.dict.set(N('V'), on || N('Off')); for (const w of ws) w.setAppearanceState(on && w.getOnValue() === on ? on : N('Off'));
}
async function applyFormValues(doc, srcId, warn) {
  const entries = Object.entries(S.formValues).filter(([k]) => k.startsWith(srcId + '|'));
  if (!entries.length) return;
  const form = doc.getForm(), byName = new Map(), F = await Calc.formOf(srcById(srcId)), after = []; // (after: what the file keeps where the look shows it otherwise)
  for (const f of form.getFields()) { const n = f.getName(); if (byName.has(n)) byName.get(n).push(f); else byName.set(n, [f]); } // (3.13.0: every field of a name – merged files can hold two, and only the first was filled)
  for (const [k, v] of entries) {
    const name = k.slice(srcId.length + 1); if (!byName.has(name)) { warn(`Field "${name}" not found in the file – value not saved.`); continue; }
    for (const field of byName.get(name)) try {
      const d = field.acroField.dict;
      if (field instanceof PL.PDFTextField) {
        const ml = field.getMaxLength(), t = ml ? String(v ?? '').slice(0, ml) : String(v ?? ''), seen = field.isPassword() ? '*'.repeat(t.length) : Calc.shown(F, name, t), look = ml && seen.length > ml ? t : seen;
        field.setText(look); d.delete(N('RV')); if (look !== t) after.push(() => d.set(N('V'), PDFHexString.fromText(t)));
      } else if (field instanceof PL.PDFCheckBox || field instanceof PL.PDFRadioGroup) setButton(field, v);
      else if (field instanceof PL.PDFDropdown || field instanceof PL.PDFOptionList) { // the look is made from the words shown, the file keeps the list's own values (3.13.0: a choice whose value is not its words was not saved)
        const want = [].concat(v ?? []).map(String).filter(x => x !== ''), O = field.acroField.getOptions(), hit = want.map(x => O.find(o => o.value.decodeText() === x)), put = (l) => { if (!l.length) d.delete(N('V')); else d.set(N('V'), l.length === 1 ? PDFHexString.fromText(l[0]) : doc.context.obj(l.map(x => PDFHexString.fromText(x)))); };
        put(want.map((x, i) => hit[i] ? (hit[i].display || hit[i].value).decodeText() : x)); form.markFieldAsDirty(field.ref);
        after.push(() => { put(want); const I = hit.map(o => O.indexOf(o)).filter(i => i >= 0).sort((a, b) => a - b); if (I.length) d.set(N('I'), doc.context.obj(I)); else d.delete(N('I')); });
      }
    } catch (e) { warn(`Could not set field "${name}": ${e.message}`); }
  }
  if (Calc.byHand(F).length) warn(Calc.handNote(Calc.byHand(F)));
  try { if (form.hasXFA()) form.deleteXFA(); } catch { }
  await drawLooks(doc, form, warn); for (const f of after) f();
}
// field by field (3.13.0): one that Helvetica cannot write (≥, Ω, ł…) is drawn with a font that can, and never holds up the others – they kept
// their old words, and a flattened copy had nothing else
async function drawLooks(doc, form, warn) {
  const kept = new Map(), failed = [], fontFor = async (text) => { // the first font that has every letter, else the one that lacks the fewest
    let best = null; for (const name of ['LiberationSans-Regular', 'DejaVuSans']) { if (!kept.has(name)) { doc.registerFontkit(await fontkit()); kept.set(name, await doc.embedFont(await fontFile(name, '.ttf'), { subset: true })); }
      const font = kept.get(name), fk = font.embedder?.font, miss = [...new Set(text)].filter(c => c > ' ' && fk && !fk.hasGlyphForCodePoint(c.codePointAt(0))); if (!best || miss.length < best.miss.length) best = { font, miss }; if (!miss.length) break; }
    return best; };
  for (const f of form.getFields()) {
    if (!f.needsAppearancesUpdate?.() && !form.fieldIsDirty(f.ref)) continue;
    try { f.defaultUpdateAppearances(form.getDefaultFont()); }
    catch { try { const t = f instanceof PL.PDFTextField ? f.getText() || '' : f instanceof PL.PDFDropdown || f instanceof PL.PDFOptionList ? [...f.getOptions(), ...f.getSelected()].join('') : '', { font, miss } = await fontFor(t); f.updateAppearances(font); if (miss.length) failed.push(`“${f.getName()}” (${miss.slice(0, 8).join(' ')})`); } catch (e) { console.warn(e); failed.push(`“${f.getName()}”`); } }
    form.dirtyFields?.delete?.(f.ref);
  }
  if (failed.length) { form.acroForm.dict.set(N('NeedAppearances'), PL.PDFBool.True); warn(`Some letters typed in ${failed.slice(0, 4).join(', ')}${failed.length > 4 ? '…' : ''} are in none of the fonts for form fields. Most readers draw them themselves; a flattened copy or a PDF/A shows boxes there – use Add text for those words.`); }
}
// pdf-lib's getPages() is cached and goes stale after removePage(), so walk the real page tree.
function pageLeaves(doc) {
  const out = [];
  doc.catalog.Pages().traverse((node) => { if (node instanceof PL.PDFPageLeaf) out.push(node); });
  return out;
}
// Remove references to objects that no longer exist (pdf-lib's form.flatten() leaves radio widgets dangling).
function sweepDangling(doc) {
  const ctx = doc.context;
  for (const leaf of pageLeaves(doc)) {
    const a = leaf.Annots(); if (!a) continue;
    for (let i = a.size() - 1; i >= 0; i--) { const r = a.get(i); if (r instanceof PDFRef && !ctx.lookup(r)) a.remove(i); }
  }
  const acro = doc.catalog.lookup(N('AcroForm'));
  const fields = acro?.lookup?.(N('Fields'));
  if (fields instanceof PDFArray) for (let i = fields.size() - 1; i >= 0; i--) { const r = fields.get(i); if (r instanceof PDFRef && !ctx.lookup(r)) fields.remove(i); }
}
function annotRefSet(doc) {
  const s = new Set();
  for (const leaf of pageLeaves(doc)) { const a = leaf.Annots(); if (a) for (let i = 0; i < a.size(); i++) { const r = a.get(i); if (r instanceof PDFRef) s.add(r.toString()); } }
  return s;
}
function cleanOrphanFields(doc) {
  if (!doc.catalog.get(N('AcroForm'))) return;
  const live = annotRefSet(doc);
  const form = doc.getForm();
  for (const f of form.getFields()) {
    const kids = f.acroField.Kids();
    const refs = kids ? kids.asArray().filter(r => r instanceof PDFRef).map(r => r.toString()) : [f.ref.toString()];
    if (refs.length && !refs.some(r => live.has(r))) { try { form.acroForm.removeField(f.acroField); } catch { } }
    else if (kids) for (let i = kids.size() - 1; i >= 0; i--) if (kids.get(i) instanceof PDFRef && !live.has(kids.get(i).toString())) kids.remove(i); // (its place on a page that is not in the file, 3.13.0)
  }
}
export function registerCopiedFields(base, page, srcId, renamed, names) { // renamed: gets the file whose names were taken, names: old → new (3.13.0)
  const ctx = base.context;
  const annots = page.node.Annots(); if (!annots?.asArray().some(r => (r = r instanceof PDFRef ? ctx.lookup(r) : r) instanceof PDFDict && r.get(N('Subtype'))?.toString() === '/Widget')) return;
  const acro = base.getForm().acroForm;
  const have = new Set(acro.getFields().map(([, r]) => r?.toString())), nameOf = (d) => d?.lookup?.(N('T'))?.decodeText?.(), taken = new Set(acro.Fields()?.asArray().map(r => nameOf(ctx.lookup(r))));
  for (let i = 0; i < annots.size(); i++) {
    const ref = annots.get(i); if (!(ref instanceof PDFRef)) continue;
    let dict = ctx.lookup(ref); if (!(dict instanceof PDFDict) || dict.get(N('Subtype'))?.toString() !== '/Widget') continue;
    let cur = ref;
    while (dict.get(N('Parent'))) { cur = dict.get(N('Parent')); dict = ctx.lookup(cur); }
    if (have.has(cur.toString())) continue;
    const t = nameOf(dict); let n = t, k = 1; while (n != null && taken.has(n)) n = `${t}_${++k}`; if (n !== t) { dict.set(N('T'), PDFHexString.fromText(n)); renamed?.add(srcId); names?.set(t, n); } taken.add(n);
    acro.addField(cur); have.add(cur.toString());
  }
}
// ---------- what comes along when files are put together (3.13.0) ----------
// links inside a file: where they lead is noted as [file, page, rest] before pages are copied (a copied link pointed at a copy of its page
// that no reader ever shows), and written for the page's place in the new file at the end. Named places of the other files: the place itself.
const destOf = (doc) => { const ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, all = new Map(), key = (v) => look(v)?.decodeText?.(), arr = (v) => { const d = look(v); return d instanceof PDFDict ? look(d.get(N('D'))) : d; };
  const read = (n, d = 0) => { n = look(n); if (!(n instanceof PDFDict) || d > 30) return; const L = look(n.get(N('Names')))?.asArray?.() || []; for (let i = 0; i + 1 < L.length; i += 2) all.set(key(L[i]), L[i + 1]); for (const k of look(n.get(N('Kids')))?.asArray?.() || []) read(k, d + 1); };
  read(look(doc.catalog.get(N('Names')))?.get?.(N('Dests'))); const old = look(doc.catalog.get(N('Dests'))); if (old instanceof PDFDict) for (const [k, v] of old.entries()) all.set(k.decodeText(), v);
  return (v, named) => { v = look(v); if (v instanceof PDFArray) return v; if (!named || !v) return null; const t = arr(all.get(key(v))); return t instanceof PDFArray ? t : null; }; };
const linksOf = (node) => { const ctx = node.context, out = []; for (const r of node.Annots()?.asArray() || []) { const d = r instanceof PDFRef ? ctx.lookup(r) : r; if (!(d instanceof PDFDict)) continue; if (d.get(N('Dest'))) out.push([d, 'Dest']); const a = d.lookup(N('A')); if (a instanceof PDFDict && a.get(N('S'))?.toString() === '/GoTo' && a.get(N('D'))) out.push([a, 'D']); } return out; };
function noteLinks(doc, isBase, no) {
  const pages = new Map(doc.getPages().map((p, i) => [p.ref.tag, i])), dest = destOf(doc);
  for (const p of doc.getPages()) for (const [d, k] of linksOf(p.node)) { const t = dest(d.get(N(k)), !isBase), i = t && t.get(0) instanceof PDFRef ? pages.get(t.get(0).tag) : undefined; if (i !== undefined) d.set(N(k), doc.context.obj([N('AppPage'), no, i, ...t.asArray().slice(1)])); }
}
function setLinks(final, usedSrc) {
  for (const { page } of final) {
    let dead = null;
    for (const [d, k] of linksOf(page.node)) { const t = d.lookup(N(k)); if (!(t instanceof PDFArray) || t.get(0)?.toString() !== '/AppPage') continue; const id = usedSrc[t.lookup(1).asNumber()], idx = t.lookup(2).asNumber(), to = final.find(f => f.e.src === id && f.e.idx === idx);
      if (to) d.set(N(k), page.doc.context.obj([to.page.ref, ...t.asArray().slice(3)])); else { d.delete(N(k)); (dead ??= new Set()).add(d); } }
    if (dead) { const A = page.node.Annots(); for (let i = A.size() - 1; i >= 0; i--) { const d = A.lookup(i); if (d instanceof PDFDict && d.get(N('Subtype'))?.toString() === '/Link' && (dead.has(d) || dead.has(d.lookup(N('A'))))) A.remove(i); } if (!A.size()) page.node.delete(N('Annots')); } // (its page is not in this file)
  }
}
// layers: on or off as in their own file, in a group with its name
function mergeLayers(base, d, cp, name) {
  const src = d.catalog.lookup(N('OCProperties')); if (!(src instanceof PDFDict)) return; const ctx = base.context, oc = cp.copy(src), D = oc.lookup(N('D')), mine = oc.lookup(N('OCGs'))?.asArray?.() || []; if (!mine.length) return;
  const L = (o, k) => { const v = o?.lookup?.(N(k)); return v instanceof PDFArray ? v.asArray() : []; }, tag = (r) => r.toString(), offAll = D?.lookup?.(N('BaseState'))?.toString() === '/OFF', on = new Set(L(D, 'ON').map(tag)), off = offAll ? mine.filter(r => !on.has(tag(r))) : L(D, 'OFF'), offSet = new Set(off.map(tag));
  let to = base.catalog.lookup(N('OCProperties')); if (!(to instanceof PDFDict)) { to = ctx.obj({ OCGs: [], D: { Order: [] } }); base.catalog.set(N('OCProperties'), to); }
  let T = to.lookup(N('D')); if (!(T instanceof PDFDict)) { T = ctx.obj({}); to.set(N('D'), T); }
  const add = (o, k, list) => { if (list.length) o.set(N(k), ctx.obj([...L(o, k), ...list])); }, had = L(to, 'OCGs');
  add(to, 'OCGs', mine); add(T, 'OFF', off); if (T.lookup(N('BaseState'))?.toString() === '/OFF') add(T, 'ON', mine.filter(r => !offSet.has(tag(r))));
  for (const k of ['Locked', 'RBGroups', 'AS']) add(T, k, L(D, k));
  if (!T.get(N('Order'))) T.set(N('Order'), ctx.obj(had)); add(T, 'Order', [PDFHexString.fromText(name.replace(/\.pdf$/i, '')), ctx.obj(D?.get?.(N('Order')) ? L(D, 'Order') : mine)]);
}
// attached files: all in one list, a name that is taken gets a number
function mergeAttached(base, d, cp) {
  const read = (doc) => { const out = [], ctx = doc.context, look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, go = (n, k = 0) => { n = look(n); if (!(n instanceof PDFDict) || k > 30) return; const L = look(n.get(N('Names')))?.asArray?.() || []; for (let i = 0; i + 1 < L.length; i += 2) out.push([look(L[i])?.decodeText?.() || 'file', L[i + 1]]); for (const q of look(n.get(N('Kids')))?.asArray?.() || []) go(q, k + 1); }; go(look(doc.catalog.get(N('Names')))?.get?.(N('EmbeddedFiles'))); return out; };
  const add = read(d); if (!add.length) return; const all = read(base), taken = new Set(all.map(x => x[0])), ctx = base.context;
  for (const [n0, f] of add) { let n = n0, k = 1; while (taken.has(n)) n = n0.replace(/(\.[^.]*)?$/, (e) => ` (${k + 1})${e}`), k++; taken.add(n); all.push([n, cp.copy(f)]); }
  const hex = all.map(([n, f]) => [PDFHexString.fromText(n), f]).sort((x, y) => x[0].asString() < y[0].asString() ? -1 : 1); let names = base.catalog.lookup(N('Names')); if (!(names instanceof PDFDict)) { names = ctx.obj({}); base.catalog.set(N('Names'), names); }
  names.set(N('EmbeddedFiles'), ctx.obj({ Names: hex.flat() }));
}
// comments of the file that were deleted here, by their place in the page's list (3.13.0: so one of two copies of a page can keep its own, and a comment
// written straight into the list, with no number of its own, goes too)
async function deletedPlaces(e, node) {
  const all = await pageAnnots(e), gone = all.filter(a => S.delAnnots[delKey(e, a.id)]), out = new Set(); if (!gone.length) return out;
  const list = node.Annots()?.asArray() || [], ctx = node.context, id = (a) => /^(\d+)R(\d*)$/.exec(a.id), key = (sub, r) => sub + r.map(v => Math.round(v * 10)).join();
  const own = list.map(r => { if (!(r instanceof PDFDict)) return null; const q = r.lookup(N('Rect'))?.asArray?.().map(x => (x instanceof PDFRef ? ctx.lookup(x) : x)?.asNumber?.() ?? 0) || []; return key(r.get(N('Subtype'))?.decodeText?.(), [Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])]); });
  for (const a of gone) { const m = id(a); let i = -1;
    if (m) i = list.findIndex(r => r instanceof PDFRef && r.toString() === `${m[1]} ${m[2] || 0} R`);
    else { const k = key(a.subtype, a.rect), nth = all.filter(b => !id(b) && key(b.subtype, b.rect) === k).indexOf(a), at = own.flatMap((o, x) => o === k ? [x] : []); i = at[nth] ?? -1; }
    if (i >= 0) out.add(i); }
  return out;
}
function dropAnnots(page, places) { // with their pop-ups, and the answers to them
  const A = page.node.Annots(); if (!A || !places.size) return; const ctx = page.doc.context, L = A.asArray().slice(), gone = new Set(places), tags = new Set(), look = (r) => r instanceof PDFRef ? ctx.lookup(r) : r;
  const take = (i) => { gone.add(i); if (L[i] instanceof PDFRef) tags.add(L[i].tag); const p = look(L[i])?.get?.(N('Popup')); if (p instanceof PDFRef) tags.add(p.tag); }; for (const i of places) if (L[i]) take(i);
  for (let more = true; more;) { more = false; L.forEach((r, i) => { if (gone.has(i)) return; const d = look(r); if (!(d instanceof PDFDict)) return; const up = [d.get(N('IRT')), d.get(N('Subtype'))?.toString() === '/Popup' ? d.get(N('Parent')) : null]; if ((r instanceof PDFRef && tags.has(r.tag)) || up.some(q => q instanceof PDFRef && tags.has(q.tag))) { take(i); more = true; } }); }
  page.node.set(N('Annots'), ctx.obj(L.filter((_, i) => !gone.has(i)))); for (const i of gone) if (L[i] instanceof PDFRef) ctx.delete(L[i]);
}
function uniqueName(form, name) {
  const names = new Set(form.getFields().map(f => f.getName()));
  let n = name || 'Field', k = 1;
  while (names.has(n)) n = `${name}_${++k}`;
  return n;
}
// the names of the pages (i, ii, A-1 …): as the first file has them while its pages are all there in order, else written anew, each page with its own (3.13.0)
async function writeLabels(base, final, usedSrc) {
  const own = new Map(); for (const id of usedSrc) own.set(id, await srcById(id).pdf.getPageLabels().catch(() => null)); if (![...own.values()].some(Boolean)) { base.catalog.delete(N('PageLabels')); return; }
  if (usedSrc.length === 1 && final.length === srcById(usedSrc[0]).count && final.every((f, i) => f.e.idx === i)) return;
  const nums = []; let was = null;
  final.forEach(({ e }, i) => { const t = own.get(e.src)?.[e.idx] ?? String(i + 1), m = /^(.*?)([1-9]\d{0,8})$/.exec(t), now = m ? { p: m[1], n: +m[2] } : null; if (!(was && now && now.p === was.p && now.n === was.n + 1)) nums.push(i, now ? { S: 'D', St: now.n, ...(now.p ? { P: PDFHexString.fromText(now.p) } : {}) } : { P: PDFHexString.fromText(t) }); was = now; });
  base.catalog.set(N('PageLabels'), base.context.obj({ Nums: nums }));
}
function createField(doc, page, o, warn) {
  const form = doc.getForm();
  const r = o.rect, turn = ((page.getRotation().angle % 360) + 360) % 360, [w0, h0] = turn % 180 ? [r[3] - r[1], r[2] - r[0]] : [r[2] - r[0], r[3] - r[1]], box = { x: turn === 90 || turn === 180 ? r[2] : r[0], y: turn >= 180 ? r[3] : r[1], width: w0, height: h0, rotate: degrees(turn), /* (upright as the page is shown, 3.13.0: typed words lay on their side on a turned page) */ ...(o.border === false ? { borderWidth: 0, borderColor: undefined, backgroundColor: undefined } : { borderColor: rgb(0.45, 0.5, 0.6), borderWidth: 1 }) };
  const name = uniqueName(form, (o.name || 'Field').replace(/\./g, '_'));
  if (name !== o.name) warn(`Field name "${o.name}" already existed; saved as "${name}".`);
  if (o.sub === 'text' || o.sub === 'multiline') { const f = form.createTextField(name); if (o.sub === 'multiline') f.enableMultiline(); f.addToPage(page, box); if (o.found) f.setFontSize(o.sub === 'multiline' ? 10 : Math.max(7, Math.min(11, Math.round(box.height * 0.62)))); }
  else if (o.sub === 'check') form.createCheckBox(name).addToPage(page, box);
  else if (o.sub === 'dropdown') { const f = form.createDropdown(name); const opts = (o.options || []).filter(Boolean); if (opts.length) f.addOptions(opts); f.addToPage(page, box); }
  else if (o.sub === 'sig') {
    const ctx = doc.context, w = r[2] - r[0], h = r[3] - r[1];
    const ap = ctx.register(ctx.formXObject(o.border === false ? [] : [PL.pushGraphicsState(), strokeRgb('#707a99'), PL.setLineWidth(1), PL.rectangle(0.5, 0.5, w - 1, h - 1), PL.stroke(), PL.popGraphicsState()], { BBox: [0, 0, w, h] }));
    const ref = ctx.register(ctx.obj({ FT: 'Sig', T: PDFHexString.fromText(name), Type: 'Annot', Subtype: 'Widget', Rect: r, F: 4, P: page.ref, MK: { ...(o.border === false ? {} : { BC: [0.44, 0.48, 0.6] }), ...(turn ? { R: turn } : {}) }, AP: { N: ap } }));
    page.node.addAnnot(ref); form.acroForm.addField(ref);
  }
}

// ---------- main build ----------
export class SaveError extends Error { }

// an edited line's cover: the picture built from the page under it (2.46.5, scans and photos) while it is still in its
// place, else the paper's colour
async function drawCover(doc, page, o, imgCache) {
  const r = o.cover, pt = patchOf(o);
  if (pt) {
    try {
      const k = 'cover:' + pt.url.length + ':' + pt.url.slice(-48);
      if (!imgCache.has(k)) imgCache.set(k, doc.embedJpg(dataUrlToBytes(pt.url)));
      page.drawImage(await imgCache.get(k), { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1] }); return;
    } catch (err) { console.warn('cover picture', err); }
  }
  page.drawRectangle({ x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], color: rgb(...hexToRgb(o.coverColor)) });
}
export async function buildPdf(opts = {}) {
  const { flattenAnnots = false, flattenForms = false, compress = null, sanitize = false, progress = () => { }, author, noScanOriginals = false, plainMarks = false } = opts;
  const warnings = [];
  const warn = (m) => { if (!warnings.includes(m)) warnings.push(m); };
  if (!S.pages.length) throw new SaveError('There are no pages to save.');
  if (S.sources.some(s => s.sigs?.length)) warn('This PDF was digitally signed: the copy saved here is rewritten, so its earlier signatures will show as broken. To keep them valid, sign the unchanged file (Fill & Sign → Sign digitally) instead of saving a changed copy.');
  const usedSrc = [...new Set(S.pages.filter(p => p.src).map(p => p.src))];
  await sourcesChecked(); // (protected / readable by the writer: known after opening, 2.46.3)
  await Calc.settled(); // (a total still being worked out)
  for (const id of usedSrc) {
    const s = srcById(id);
    if (s.encrypted === true) throw Object.assign(new SaveError(`“${s.name}” is protected. Unlock it first (Export → Unlock), then save — a password can be added again under Password protection.`), { unlock: s.id });
    if (s.encrypted === 'unparsable') throw new SaveError(`"${s.name}" has a structure the PDF writer cannot parse, so it can only be viewed.`);
  }
  progress('Reading files…');
  const docs = new Map();
  for (const id of usedSrc) {
    const d = await PDFDocument.load(srcById(id).bytes, { updateMetadata: false });
    await applyFormValues(d, id, warn);
    docs.set(id, d);
  }
  const baseId = S.pages.find(p => p.src)?.src;
  const base = baseId ? docs.get(baseId) : await PDFDocument.create();
  const origPages = base.getPages();
  // copy pages from other sources in one batch per source (shares fonts/resources)
  const copies = new Map();
  for (const id of usedSrc) noteLinks(docs.get(id), id === baseId, usedSrc.indexOf(id));
  for (const id of usedSrc) {
    if (id === baseId) continue;
    const d = docs.get(id), idxs = S.pages.filter(p => p.src === id).map(p => p.idx), cp = PL.PDFObjectCopier.for(d.context, base.context); await d.flush(); // (as copyPages does, but its layers and attached files come over with the same copier)
    const had = new Set(); copies.set(id, idxs.map(i => { const node = (had.has(i) ? PL.PDFObjectCopier.for(d.context, base.context) : cp).copy(d.getPage(i).node); had.add(i); /* (a page used twice: comments and fields of its own, 3.13.0) */ return PL.PDFPage.of(node, base.context.register(node), base); }));
    try { mergeLayers(base, d, cp, srcById(id).name); } catch (err) { warn(`The layers of “${srcById(id).name}” could not be brought over: ${err.message}`); }
    try { mergeAttached(base, d, cp); } catch (err) { warn(`The files attached to “${srcById(id).name}” could not be brought over: ${err.message}`); }
    // bring over the other file's form fonts so copied fields keep working
    try {
      const otherAcro = docs.get(id).catalog.lookup(N('AcroForm'));
      const dr = otherAcro?.lookup?.(N('DR'));
      if (dr) {
        const copied = PL.PDFObjectCopier.for(docs.get(id).context, base.context).copy(dr);
        const acro = base.getForm().acroForm.dict;
        let bdr = acro.lookup(N('DR'));
        if (!bdr) { acro.set(N('DR'), copied); }
        else {
          const f1 = bdr.lookup(N('Font')), f2 = copied.lookup(N('Font'));
          if (f2) { if (!f1) bdr.set(N('Font'), f2); else for (const [k, v] of f2.entries()) if (!f1.get(k)) f1.set(k, v); }
        }
      }
    } catch { }
  }
  const copyIter = new Map([...copies].map(([k, v]) => [k, v[Symbol.iterator]()]));
  const usedBase = new Set();
  const final = [];
  for (const e of S.pages) {
    if (!e.src) { final.push({ e, page: base.addPage([e.blank.w, e.blank.h]), copied: false }); continue; }
    if (e.src === baseId) {
      if (!usedBase.has(e.idx)) { usedBase.add(e.idx); final.push({ e, page: origPages[e.idx], copied: false }); }
      else { const [p] = await base.copyPages(base, [e.idx]); final.push({ e, page: p, copied: true }); }
    } else final.push({ e, page: copyIter.get(e.src).next().value, copied: true });
  }
  progress('Arranging pages…');
  for (const p of origPages) for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) { const n = p.node; if (!n.get(N(k))) { const v = n.getInheritableAttribute(N(k)); if (v) n.set(N(k), v); } }
  for (let i = base.getPageCount() - 1; i >= 0; i--) base.removePage(i);
  for (const f of final) base.addPage(f.page);
  if (Object.values(S.delAnnots).some(Boolean)) { const at = []; for (const f of final) at.push(f.e.src ? await deletedPlaces(f.e, (f.e.src === baseId ? origPages : docs.get(f.e.src).getPages())[f.e.idx].node) : new Set()); final.forEach((f, i) => dropAnnots(f.page, at[i])); }
  { const renamed = new Set(); for (const f of final) if (f.copied) registerCopiedFields(base, f.page, f.e.src, renamed); if (renamed.size) warn(`${[...renamed].map(id => `“${srcById(id)?.name}”`).join(', ')} ${renamed.size > 1 ? 'have' : 'has'} form fields with names that were taken: they got a number at the end (name_2), so every form keeps its own entries.`); }
  setLinks(final, usedSrc);
  try { await writeLabels(base, final, usedSrc); } catch (err) { console.warn('page labels', err); base.catalog.delete(N('PageLabels')); }
  cleanOrphanFields(base);

  progress('Writing edits…');
  const fonts = new Map(), imgCache = new Map(); fonts.warn = warn;
  const redactions = [], links = [], stayed = []; let strippedLines = 0, marked = 0;
  pastMarks(final.filter(f => f.e.src).map(f => f.page));
  const keepMarks = !sanitize && !plainMarks && !S.pages.some(e => e.objs.some(o => o.type === 'redact')); // (a redacted page is written anew: what is printed on it stays)
  for (let i = 0; i < final.length; i++) {
    const { e, page } = final[i];
    if (e.rot) page.setRotation(degrees((((page.getRotation().angle + e.rot) % 360) + 360) % 360));
    // crop: the page's boxes all become the crop (MediaBox too), so every viewer and printer shows exactly the crop —
    // some apps ignore a CropBox alone. Content outside stays in the file, hidden (Redact removes content).
    if (e.crop) { const c = e.crop, a = [c[0], c[1], c[2] - c[0], c[3] - c[1]]; page.setMediaBox(...a); page.setCropBox(...a); page.setTrimBox(...a); page.setBleedBox(...a); page.setArtBox(...a); }
    // true edit (2.40): the old letters of the lines retyped here are taken out of the page, not only covered – before
    // anything else is added to the page (a watermark or footer is never touched)
    // Flow (2.41): lines and drawings pushed down or up by an edit are moved in the page itself (the page's own letters and
    // drawing operators, exactly); the lines retyped on screen for them are then not drawn. If that fails, the page is
    // saved as before (moved lines retyped, old letters covered).
    const te = e.src ? printObjs(e).filter(o => o.type === 'textedit' && o.cover && !/^O/.test(o.lineId || '')) : [];
    let flowPlan = null; try { flowPlan = e.src && !e.hiddenText ? await Flow.planFor(e) : null; } catch (err) { console.warn('flow plan', err); } // (a searchable scan: its seen words are in the picture – moved lines retyped over covers, 2.46.4)
    const needCover = new Set(te); let flowMoved = false;
    if (te.length || flowPlan) {
      const fixed = te.filter(o => !(o.moved && flowPlan)), drop = fixed.map(o => { const r = Flow.home(o).slice(); if (o.line && !o.para && !(o.rot || 0) && o.line[0] > r[0] - 1 && o.line[1] < r[2] + 1) { r[0] = Math.max(r[0], o.line[0] - 0.5); r[2] = Math.min(r[2], o.line[1] + 0.5); } return r; }), rows = drop.length ? await textLines(e).catch(() => []) : []; // (the words' own ends, not the cover's: a letter of the next words close by went too, 3.14.0)
      fixed.forEach((o, k) => { const r = drop[k], own = new Set(o.lineIds || [o.lineId]); if (rows.some(L => !L.angle && !own.has(L.id) && L.x > r[2] - 1 && L.y > r[1] && L.y < r[3])) r.shared = true; });
      // lines carried on to the next page (2.43.0): taken out of this one (they are written there)
      if (flowPlan?.offLines?.size) for (const L of flowPlan.ctx.lines) if (flowPlan.offLines.has(L.id)) drop.push(L.rect);
      for (const o of te) if (o.retype && o.home0 && flowPlan) drop.push(o.home0); // (a header split by its columns: its words retyped, part by part)
      if (flowPlan?.offBlocks?.size) for (const L of flowPlan.ctx.lines) if (flowPlan.offBlocks.has(flowPlan.ctx.inBlock.get(L.id))) drop.push(L.rect); // (a table's own words, with it)
      try {
        const TS = await import('./textstrip.js?v=3.13.1');
        const near = (x, y, r, t = 1) => x >= r[0] - t && x <= r[2] + t && y >= r[1] - t && y <= r[3] + t;
        const textDy = flowPlan ? (x, y) => { const L = flowPlan.ctx.lines.find(l => near(x, y, l.rect)); return L ? (flowPlan.lineDy.get(L.id) || 0) : null; } : () => 0;
        const boxDy = flowPlan ? (b) => { const k = flowPlan.ctx.blocks.findIndex(B => b[0] >= B[0] - 1.5 && b[1] >= B[1] - 1.5 && b[2] <= B[2] + 1.5 && b[3] <= B[3] + 1.5); return k >= 0 ? (flowPlan.offBlocks?.has(k) ? -1e5 : flowPlan.blockDy[k]) : 0; } : () => 0; // (gone on to the next page: moved off this one, out of sight)
        // stretched tables: a drawing inside one moves point by point (below the growing row: down; above: stays)
        const warpOf = flowPlan?.stretch?.length ? (b) => { const ws = flowPlan.stretch.filter(w => b[0] >= w.box[0] - 1.5 && b[1] >= w.box[1] - 1.5 && b[2] <= w.box[2] + 1.5 && b[3] <= w.box[3] + 1.5); return ws.length ? (x, y) => ws.reduce((d, w) => [d[0] + (w.bx != null && x > w.bx - 0.5 ? w.dx : 0), d[1] + (w.by != null && y < w.by + 0.5 ? w.dy : 0)], [0, 0]) : null; } : () => null;
        // (sideways: a widened column's cells, by the line each show starts in)
        const textDx = flowPlan?.lineDx?.size ? (x, y) => { const L = flowPlan.ctx.lines.find(l => near(x, y, l.rect)); return L ? (flowPlan.lineDx.get(L.id) || 0) : 0; } : () => 0;
        const r = TS.rewritePage(base, page, { drop, textDy, textDx, boxDy, warpOf });
        if (r) {
          strippedLines += r.removed; flowMoved = !!flowPlan;
          // a cover is needed only where the old letters could not all be taken out (or there were none to take: a
          // picture of text, outlined letters)
          fixed.forEach((o, k) => { if (r.removedIn.has(k) && !r.keptIn.has(k) && !r.invisIn?.has(k)) needCover.delete(o); const fl = r.fillIn?.get(k); if (fl && !e.hiddenText) srcFill.set(o, fl); }); // (a searchable scan's own words are invisible, and black: saved before its look was matched, white words on a black band came out black on black, 3.6.0)
          if (flowMoved) for (const o of te) if (o.moved) needCover.delete(o);
        }
        if (!e.hiddenText) for (const o of fixed) if (needCover.has(o) && o.text !== o.orig && (o.orig || '').trim()) stayed.push([i + 1, o.orig.trim()]); // (never without a word: the cover hides them only from the eye, 3.14.0)
      } catch (err) { console.warn('The page could not be rewritten (old text stays covered, moved lines retyped):', err); flowMoved = false; if (!e.hiddenText) for (const o of fixed) if (o.text !== o.orig && (o.orig || '').trim()) stayed.push([i + 1, o.orig.trim()]); }
    }
    // header & footer and watermark (document settings, numbered by the page's place in the saved file)
    const pm = S.marks?.hf || S.marks?.wm || S.marks?.ctrl ? await pageMeta(e) : null;
    const hf = pm ? Marks.hfObjects(e, i, pm) : [], wm = pm ? Marks.wmGeom(e, i, pm) : null;
    if (e.ocr?.words?.length) {
      // words of a scanned line you retyped are left out of the invisible text (your text is real text now)
      const gone = e.objs.filter(o => o.type === 'textedit' && /^O/.test(o.lineId || '') && o.text !== o.orig).map(o => o.cover);
      const inside = (w) => { const x = (w.a[0] + w.b[0]) / 2, y = (w.a[1] + w.b[1]) / 2; return gone.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]); };
      let words = gone.length ? e.ocr.words.filter(w => !inside(w)) : e.ocr.words;
      // handwriting (3.1.8): most of it is guessed wrong, and that text was found and copied out of the PDF as nonsense – only the words read surely are written
      { const sure = words.filter(w => (w.c ?? 100) >= 75); if (words.length >= 8 && sure.length < words.length * 0.45 && words.reduce((s, w) => s + (w.c ?? 100), 0) / words.length < 70) words = sure; }
      if (words.length) { wrapExisting(base, page); await drawOcrText(base, page, { ...e.ocr, words }, fonts); }
    }
    const objs0 = printObjs(e).filter(o => !(flowMoved && o.moved && !o.retype)); // (moved in the page itself; a split header's parts are retyped)
    const objs = objs0;
    if (!objs.length) { marked += await writeMarks(base, page, hf, wm, fonts, keepMarks); continue; }
    const needContent = objs.some(o => o.measure || !['markup', 'ink', 'shape', 'line', 'note', 'stamp', 'field', 'redact', 'link'].includes(o.type) || (flattenAnnots && ['markup', 'ink', 'shape', 'line', 'note', 'stamp'].includes(o.type)));
    if (needContent) wrapExisting(base, page);
    // the covers of edited lines first, under every text: a line moved down onto the place of the next one (Flow) is not
    // hidden by that one's cover
    // (a photo page's own photo before them: the covers go over it – 2.43.10: they went under it, the old words printed
    //  through the new ones)
    for (const o of objs) if (o.base) await drawContent(base, page, o, fonts, imgCache);
    // a scanned page with nothing on it but its picture: its picture as taken and its look kept in the file, so the look
    // can still be changed when the file is opened here again (2.44.8; Settings can turn this off – smaller files)
    // (a photo page – Photos to PDF – too: its picture, so Adjust still works on it when opened here again, 2.45.3)
    if (!e.src && !e.crop && !wm && !hf.length && objs0.length === 1 && objs0[0].base && objs0[0].type === 'image' && keepScanOriginals() && !noScanOriginals && !sanitize) await markLook(base, page, e, objs0[0], imgCache);
    for (const o of objs) if (o.type === 'textedit' && !o.comb && o.cover && (needCover.has(o) || o.hadUnderline || !te.includes(o))) await drawCover(base, page, o, imgCache);
    for (const o of objs) {
      if (o.base) continue;
      if (o.type === 'redact') { redactions.push({ i, rect: o.rect }); continue; }
      if (o.type === 'link') { links.push({ page, o }); continue; }
      if (o.type === 'field') { try { createField(base, page, o, warn); } catch (err) { warn(`Field "${o.name}" could not be created: ${err.message}`); } continue; }
      if (o.type === 'line' && o.measure) { await drawMeasure(base, page, o, e, fonts); continue; }
      if (['markup', 'ink', 'shape', 'line', 'note', 'stamp'].includes(o.type)) {
        if (flattenAnnots) await flattenMark(base, page, o, fonts); else await addAnnotation(base, page, o, fonts, author);
        continue;
      }
      await drawContent(base, page, o.type === 'textedit' ? { ...o, coverDone: true, srcFill: srcFill.get(o) } : o, fonts, imgCache);
    }
    marked += await writeMarks(base, page, hf, wm, fonts, keepMarks); // (over the pictures, too)
  }
  base.catalog.delete(N('PDFStudioMarks'));
  if (marked && keepMarks) { const b = new TextEncoder().encode(JSON.stringify({ v: 1, n: marked, marks: S.marks })); base.catalog.set(N('PDFStudioMarks'), base.context.register(PDFRawStream.of(base.context.obj({ PDFStudioMarks: true, Length: b.length }), b))); }
  if (stayed.length) warn(`On page ${[...new Set(stayed.map(q => q[0]))].slice(0, 8).join(', ')} the words you changed (${stayed.slice(0, 3).map(q => `“${q[1].length > 40 ? q[1].slice(0, 38) + '…' : q[1]}”`).join(', ')}${stayed.length > 3 ? ' …' : ''}) are covered, but could not be taken out of the file: they can still be found and copied. To remove them, mark the place with Redact.`);
  // "Flatten comments" also covers comments that were already in the opened file (not only the ones added here)
  if (flattenAnnots) { const n = S.pages.reduce((k, e) => k + e.objs.filter(o => o.type === 'note' && (o.text || '').trim()).length, 0); if (n) warn(`Comments are flattened: the words inside ${n} sticky note${n > 1 ? 's are' : ' is'} not in this copy, only ${n > 1 ? 'their icons' : 'its icon'}.`); }
  if (flattenAnnots) { let left = 0; for (const { page } of final) { try { left += flattenExistingAnnots(base, page); } catch (err) { warn('Some existing comments could not be flattened: ' + err.message); } } if (left) warn(`${left} comment${left > 1 ? 's' : ''} made in another program ${left > 1 ? 'have' : 'has'} no drawing of ${left > 1 ? 'their' : 'its'} own in the file and ${left > 1 ? 'stay comments' : 'stays a comment'}.`); }
  if (flattenForms && base.catalog.get(N('AcroForm'))) {
    try { await drawLooks(base, base.getForm(), warn); for (const { page } of final) flattenExistingAnnots(base, page, true); base.catalog.delete(N('AcroForm')); }
    catch (err) { warn('Form could not be flattened: ' + err.message); }
  }
  // bookmarks: written fresh, pointing at each page's place in this file (yours once you changed them, else the files')
  try {
    const bm = S.bmEdited ? S.bookmarks : usedSrc.length === 1 ? null : await DocInfo.deriveBookmarks();
    const refOf = (key) => final.find(x => x.e.key === key)?.page.ref || null;
    if (!S.bmEdited && usedSrc.length === 1) DocInfo.keepOutline(base, new Set(final.map(f => f.page.ref.tag)), destOf(base), PL);
    else if (bm?.length || base.catalog.get(N('Outlines'))) { DocInfo.writeOutline(base, bm || [], refOf, PL); const other = (l) => l.reduce((n, b) => n + (b.other ? 1 : 0) + other(b.children || []), 0), n = other(bm || []); if (n) warn(`${n} bookmark${n > 1 ? 's' : ''} that open${n > 1 ? '' : 's'} another file or a layer could not be carried over.`); }
  } catch (err) { warn('Bookmarks could not be written: ' + err.message); }
  // links you drew (2.48.0): real Link annotations, no border; a page link points at that page's place in this file
  for (const { page, o } of links) {
    try {
      const ctx = base.context, d = { Type: 'Annot', Subtype: 'Link', Rect: o.rect.slice(0, 4), Border: [0, 0, 0], H: N('I'), F: 4, P: page.ref, NM: PDFHexString.fromText(o.id) };
      if (o.url) d.A = { Type: 'Action', S: 'URI', URI: PDFString.of(o.url.replace(/[\\()]/g, '\\$&')) };
      else if (o.toKey) { const ref = final.find(x => x.e.key === o.toKey)?.page.ref; if (!ref) { warn('A link to a page that is no longer in the file was left out.'); continue; } d.A = { Type: 'Action', S: 'GoTo', D: [ref, N('Fit')] }; }
      else { warn('A link with nowhere to go was left out.'); continue; }
      page.node.addAnnot(ctx.register(ctx.obj(d)));
    } catch (err) { warn('A link could not be written: ' + err.message); }
  }
  // document properties you edited (the file's XMP copy would otherwise show the old ones in some apps)
  if (S.docInfo) {
    const d = S.docInfo;
    base.setTitle(d.title || '', { showInWindowTitleBar: !!d.title }); base.setAuthor(d.author || ''); base.setSubject(d.subject || '');
    base.setKeywords([d.keywords || '']);
    base.catalog.delete(N('Metadata'));
  }
  // persist carried-text metadata so shrinking an edited paragraph after save/reopen can pull carried lines back
  try {
    const carryMeta = [];
    for (let pi = 0; pi < final.length; pi++) {
      const e = final[pi].e;
      const cs = (e.objs || []).filter(o => o.carried?.from && !o.block && (o.text || '').trim());
      if (!cs.length) continue;
      const byFrom = new Map();
      for (const o of cs) {
        const fi = final.findIndex(x => x.e.key === o.carried.from);
        if (fi < 0) continue;
        if (!byFrom.has(fi)) byFrom.set(fi, []);
        byFrom.get(fi).push(o);
      }
      for (const [fi, arr] of byFrom) {
        const box = [
          Math.min(...arr.map(o => o.rect[0])) - 2,
          Math.min(...arr.map(o => o.rect[1])) - 2,
          Math.max(...arr.map(o => o.rect[2])) + 2,
          Math.max(...arr.map(o => o.rect[3])) + 2,
        ];
        carryMeta.push({
          from: fi, to: pi,
          box: box.map(v => +v.toFixed(2)),
          y: +(arr[0].carried.y || box[3]).toFixed(2),
          h: +(arr[0].carried.h || (box[3] - box[1])).toFixed(2),
          ...(arr[0].carried.floor != null ? { floor: arr[0].carried.floor } : {}),
          items: arr.map(o => ({
            text: o.text, family: o.family, size: o.size, color: o.color, bold: !!o.bold, italic: !!o.italic,
            rect: o.rect.map(v => +v.toFixed(2)),
            ...(o.spans?.length ? { spans: o.spans } : {}),
            ...(o.wrapW ? { wrapW: o.wrapW } : {}),
            ...(o.lead ? { lead: o.lead } : {}), ...(o.z0 ? { z0: o.z0 } : {}), ...(o.comb ? { comb: o.comb } : {}), ...(o.onScan ? { onScan: true, ...(o.room ? { room: o.room } : {}), ...(o.q ? { q: o.q } : {}), ...(o.wrap0 ? { wrap0: o.wrap0 } : {}) } : {}),
            ...(o.align ? { align: o.align } : {}),
          }))
        });
      }
    }
    // never with redactions: this is a second copy of the text, and the marks only clean the pages (1.6.11)
    if (carryMeta.length && !redactions.length) base.catalog.set(N('VistaCarry'), PDFHexString.fromText(JSON.stringify(carryMeta)));
    else base.catalog.delete(N('VistaCarry'));
  } catch { }
  sweepDangling(base);
  if (sanitize) { // (3.13.0: also what programs and cameras leave elsewhere – own properties such as Company, XMP of pages and pictures, private data, EXIF with its place)
    for (const k of ['Metadata', 'VistaCarry', 'PDFStudioData', 'PieceInfo', 'LastModified']) base.catalog.delete(N(k));
    const { bareJpeg } = await import('./redactclean.js?v=3.13.1');
    for (const [, o] of base.context.enumerateIndirectObjects()) {
      const walk = (d, n) => { for (const k of ['Metadata', 'PieceInfo', 'LastModified', 'PDFStudioScan']) d.delete(N(k)); if (n < 8) for (const v of d.values()) if (v instanceof PDFDict) walk(v, n + 1); }, d = o instanceof PDFDict ? o : o.dict; if (d) walk(d, 0);
      if (o instanceof PDFRawStream && o.dict.get(N('Subtype'))?.toString() === '/Image' && o.dict.lookup(N('Filter'))?.toString() === '/DCTDecode') { const b = bareJpeg(o.contents); if (b.length < o.contents.length) { o.contents = b; o.dict.set(N('Length'), PL.PDFNumber.of(b.length)); } }
    }
    base.context.trailerInfo.Info = undefined;
  } else {
    base.setProducer('PDF Studio (pdf-lib)'); base.setModificationDate(new Date());
  }
  if (compress) { progress('Compressing images…'); for (const im of base.images || []) await im.embed(); /* pictures added in this session reach the file only when it is written: put them in now so they can be made smaller */ await recompressImages(base, compress, warn); }
  progress('Saving…');
  await finishFonts(base, fonts);
  pruneUnused(base);
  let bytes = await base.save({ useObjectStreams: true, updateFieldAppearances: false });
  const check = redactions.length ? {} : null; if (check) bytes = await applyRedactions(bytes, redactions, progress, warn, check);
  return { bytes, warnings, check };
}

// Searchable scans: the words OCR found, written as INVISIBLE text (rendering mode 3) exactly over the picture – each
// word on its own baseline, squeezed to its measured width – so any PDF app can search, select and copy them while the
// page looks the same. Standard Helvetica (WinAnsi): characters it cannot write become '?'.
async function drawOcrText(doc, page, ocr, fonts) {
  fonts.ocr ??= await doc.embedFont(StandardFonts.Helvetica);
  const f = fonts.ocr; page.setFont(f); const key = page.fontKey;
  const ops = [PL.pushGraphicsState(), PL.beginText(), PL.setTextRenderingMode(PL.TextRenderingMode.Invisible)];
  const words = ocr.words;
  for (let i = 0; i < words.length; i++) {
    const w = words[i], t = [...w.t].map(ch => isWinAnsi(ch) ? ch : '?').join('') + (words[i + 1]?.l === w.l ? ' ' : '');
    const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], len = Math.hypot(dx, dy); if (len < 0.5 || !t.trim()) continue;
    const size = Math.max(1, w.h), wide = f.widthOfTextAtSize(t.trimEnd(), size); if (!wide) continue;
    const cs = dx / len, sn = dy / len;
    ops.push(PL.setFontAndSize(key, size), PL.setCharacterSqueeze(Math.max(1, Math.min(1000, 100 * len / wide))), PL.setTextMatrix(cs, sn, -sn, cs, w.a[0], w.a[1]), PL.showText(f.encodeText(t)));
  }
  ops.push(PL.endText(), PL.popGraphicsState());
  page.pushOperators(...ops);
}
// Burn a page's existing comment annotations into its content: each one's own appearance (AP /N) is drawn where the
// annotation sits (BBox·Matrix mapped onto Rect, as the PDF spec places appearances) and the annotation is removed.
// Links stay. An annotation without an appearance is left as it is. (→ how many)
// fields: the form's fields in the same way instead (3.13.0: pdf-lib's own flatten printed hidden fields, stopped at one without a look, and left those of a copied page)
function flattenExistingAnnots(doc, page, fields = false) {
  const ctx = doc.context, annots = page.node.Annots(); if (!annots) return 0;
  const keep = [], ops = []; let left = 0;
  const num = (o) => (o && typeof o.asNumber === 'function') ? o.asNumber() : 0;
  for (let i = 0; i < annots.size(); i++) {
    const ref = annots.get(i), a = ctx.lookup(ref);
    if (!(a instanceof PDFDict)) continue;
    const sub = a.get(N('Subtype'))?.toString();
    if (sub === '/Link' || (sub === '/Widget') !== fields) { keep.push(ref); continue; }
    if (sub === '/Popup') continue; // the pop-up window of a note: dropped with it
    if (num(a.get(N('F'))) & (2 | 32)) continue; // hidden, or not to be shown: nothing to draw
    const stay = () => { if (!fields && !a.get(N('IRT'))) { keep.push(ref); left++; } }; // (an answer goes with its note)
    let ap = a.lookup(N('AP')); let nAp = ap instanceof PDFDict ? ap.get(N('N')) : null;
    let stream = nAp ? ctx.lookup(nAp) : null;
    if (stream instanceof PDFDict && !(stream instanceof PDFRawStream) && !stream.contents) { const as = a.get(N('AS')); stream = as ? ctx.lookup(stream.get(as)) : null; nAp = as ? (ap.get(N('N'))).get?.(as) : nAp; }
    const rect = a.lookup(N('Rect')); if (!stream || !stream.dict || !rect) { stay(); continue; }
    const sd = stream.dict, bb = sd.lookup(N('BBox')); if (!bb) { stay(); continue; }
    const B = [0, 1, 2, 3].map(k => num(bb.lookup(k))), R = [0, 1, 2, 3].map(k => num(rect.lookup(k))); if (fields && (R[0] === R[2] || R[1] === R[3])) continue;
    const mtx = sd.lookup(N('Matrix')), M = mtx ? [0, 1, 2, 3, 4, 5].map(k => num(mtx.lookup(k))) : [1, 0, 0, 1, 0, 0];
    const tp = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
    const pts = [tp(B[0], B[1]), tp(B[2], B[1]), tp(B[0], B[3]), tp(B[2], B[3])];
    const tx0 = Math.min(...pts.map(p => p[0])), tx1 = Math.max(...pts.map(p => p[0])), ty0 = Math.min(...pts.map(p => p[1])), ty1 = Math.max(...pts.map(p => p[1]));
    const rx0 = Math.min(R[0], R[2]), ry0 = Math.min(R[1], R[3]), sx = (Math.abs(R[2] - R[0]) || 1) / ((tx1 - tx0) || 1), sy = (Math.abs(R[3] - R[1]) || 1) / ((ty1 - ty0) || 1);
    sd.set(N('Type'), N('XObject')); sd.set(N('Subtype'), N('Form'));
    const sref = nAp instanceof PDFRef ? nAp : ctx.register(stream);
    const name = page.node.newXObject('FlatA', sref);
    ops.push(PL.pushGraphicsState(), PL.concatTransformationMatrix(sx, 0, 0, sy, rx0 - tx0 * sx, ry0 - ty0 * sy), PL.drawObject(name), PL.popGraphicsState());
  }
  if (!ops.length && keep.length === annots.size()) return left;
  if (ops.length) { wrapExisting(doc, page); page.pushOperators(...ops); }
  if (keep.length) page.node.set(N('Annots'), ctx.obj(keep)); else page.node.delete(N('Annots')); return left;
}

// Redaction (2.46.9): on each page with marks, the letters under them are taken out of the page itself and black boxes
// drawn – the rest stays real text. A page where that cannot be done safely (a picture or a form under a mark, letters
// whose font gives no widths, turned letters touched) is rendered with the marks painted black and replaced by that
// picture, as before. Comments and form fields touching a mark go with it.
// (3.11.0) Everything that repeats the page's words goes too (redactclean.js), and the finished file is read again with a second reader:
// a page where something under a mark is still found is turned into a picture.
async function applyRedactions(bytes, reds, progress, warn, check) { // check: gets where the same words are still found (3.13.0)
  const byPage = new Map();
  for (const r of reds) { if (!byPage.has(r.i)) byPage.set(r.i, []); const q = r.rect.map(Number); byPage.get(r.i).push([Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])]); }
  const [TS, RC] = await Promise.all([import('./textstrip.js?v=3.13.1'), import('./redactclean.js?v=3.13.1')]);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), pageRefs = doc.getPages().map(p => p.ref.tag);
  const toPicture = new Map(), why = new Map(), before = new Map(), runs = []; let cut = 0, gone = 0;
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice() }).promise;
  try {
    for (const [i, rects] of byPage) { const items = await RC.pageItems(pdf, i); before.set(i, items); for (const r of rects) runs.push(...RC.under(items, r)); }
    RC.ownResources(doc);
    for (const [i, rects] of byPage) {
      progress(`Redacting page ${i + 1}…`);
      const page = doc.getPage(i);
      let r = null; try { r = TS.redactPage(doc, page, rects); } catch (e) { console.warn('redact', e); r = { ok: false, why: 'contents' }; }
      if (!r.ok) { toPicture.set(i, rects); why.set(r.why, (why.get(r.why) || 0) + 1); continue; }
      cut += r.cut; gone += r.gone || 0;
      // the black boxes, on top of everything (the page's own state wrapped first, so they land where they should)
      wrapExisting(doc, page);
      page.pushOperators(PL.pushGraphicsState(), PL.setFillingRgbColor(0, 0, 0), ...rects.flatMap(q => [PL.rectangle(q[0] - 0.5, q[1] - 0.5, q[2] - q[0] + 1, q[3] - q[1] + 1), PL.fill()]), PL.popGraphicsState());
    }
    const F = RC.finder(RC.terms(runs)), goneAnnots = RC.dropAnnots(doc, byPage);
    RC.cleanTags(doc, new Set([...byPage.keys()].map(i => pageRefs[i])), goneAnnots); RC.dropPrivate(doc, byPage.keys());
    const did = RC.maskElsewhere(doc, F), hidden = RC.maskHidden(doc, F), balloons = RC.maskBalloons(doc, byPage, F);
    const finish = async () => {
      cleanOrphanFields(doc); RC.cleanFieldOrder(doc); sweepDangling(doc); RC.pruneResources(doc);
      // the page contents, pages, comments and pictures just replaced are still in the file, only no longer used: their old
      // letters could be read out of it. They are deleted before it is written (1.6.11)
      pruneUnused(doc, true);
      return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
    };
    const lostOn = toPicture.size ? await redactAsPictures(doc, pdf, toPicture, progress) : { fields: 0, notes: 0 };
    // read again: is anything that lay under a mark still there? Read with the pages opened wide, so that words outside the part shown are found too (3.13.0)
    progress('Checking that nothing is left under the marks…');
    const failed = new Map(), pages = new Set(), beyond = new Map(), T0 = performance.now(); let looked = 0;
    const nodes = doc.getPages().map(p => p.node), boxes = nodes.map((n, i) => [n.get(N('MediaBox')), n.get(N('CropBox')), (() => { try { const c = doc.getPage(i).getCropBox(), m = doc.getPage(i).getMediaBox(); return [Math.max(c.x, m.x), Math.max(c.y, m.y), Math.min(c.x + c.width, m.x + m.width), Math.min(c.y + c.height, m.y + m.height)]; } catch { return null; } })()]);
    for (const n of nodes) { n.set(N('MediaBox'), doc.context.obj([-14400, -14400, 14400, 14400])); n.delete(N('CropBox')); }
    let wideBytes; try { wideBytes = await finish(); } finally { nodes.forEach((n, i) => { for (const [k, v] of [['MediaBox', boxes[i][0]], ['CropBox', boxes[i][1]]]) if (v) n.set(N(k), v); else n.delete(N(k)); }); }
    const again = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: wideBytes }).promise.catch(() => { throw new Error('The redacted file could not be checked, so nothing was saved.'); }); wideBytes = null;
    try {
      for (const [i, rects] of byPage) if (!toPicture.has(i) && RC.survives(before.get(i), await RC.pageItems(again, i), rects)) failed.set(i, rects);
      if (F) for (; looked < again.numPages && performance.now() - T0 < 25000; looked++) { const i = looked; if (failed.has(i)) continue;
        for (const q of RC.placesOf(await RC.pageItems(again, i), F.find)) { const v = boxes[i][2], x = (q[0] + q[2]) / 2, y = (q[1] + q[3]) / 2; if (v && (x < v[0] || x > v[2] || y < v[1] || y > v[3])) { if (!beyond.has(i)) beyond.set(i, []); beyond.get(i).push(q); } else pages.add(i + 1); } }
    } finally { await again.destroy(); }
    const outside = []; for (const [i, R] of beyond) { let r = null; try { r = TS.redactPage(doc, doc.getPage(i), R); } catch { } if (!r?.ok) outside.push(i + 1); } // (not seen by anybody: simply taken out)
    if (failed.size) { const l = await redactAsPictures(doc, pdf, failed, progress); lostOn.fields += l.fields; lostOn.notes += l.notes; for (const [i, r] of failed) toPicture.set(i, r); why.set('left', failed.size); }
    // the words in the drawings of comments and stamps (a stamp has no words of its own beside its picture)
    const drawn = new Set(); if (F) { const L = await RC.looksOfAnnots(doc, PDFDocument).catch((e) => { console.warn(e); return null; }); if (L) { const lp = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: L.bytes }).promise; try { for (let k = 0; k < L.of.length; k++) if (RC.placesOf(await RC.pageItems(lp, k), F.find).length) drawn.add(L.of[k][1]); } finally { await lp.destroy(); } } }
    const m = RC.mentions(doc, F, drawn), out = await finish();
    if (toPicture.size) {
      const reasons = { picture: 'a picture under a mark', form: 'a drawing group under a mark', drawing: 'a drawing that runs out from under a mark', font: 'letters whose place could not be worked out safely', contents: 'a page that could not be read', left: 'words were still found under a mark' };
      warn(`${toPicture.size} page${toPicture.size > 1 ? 's' : ''} with redactions ${toPicture.size > 1 ? 'were' : 'was'} turned into ${toPicture.size > 1 ? 'pictures' : 'a picture'} (${[...why.keys()].map(k => reasons[k] || k).join(', ')}): ${toPicture.size > 1 ? 'their' : 'its'} text is no longer selectable or searchable.`);
    }
    const n = byPage.size - toPicture.size;
    if (n) warn(`Redacted on ${n} page${n > 1 ? 's' : ''}: ${cut} letter${cut === 1 ? '' : 's'}${gone ? ` and ${gone} drawn line${gone === 1 ? '' : 's'}` : ''} taken out of the page${n > 1 ? 's' : ''} under the black boxes; the rest of the text is still real text.`);
    if (lostOn.fields || lostOn.notes) warn(`On ${toPicture.size > 1 ? 'those pages' : 'that page'} ${[lostOn.fields && `${lostOn.fields} form field${lostOn.fields > 1 ? 's' : ''}`, lostOn.notes && `${lostOn.notes} comment${lostOn.notes > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} ${lostOn.fields + lostOn.notes > 1 ? 'are' : 'is'} part of the picture now.`);
    { const L = [did.info && 'the document’s properties (such as its title)', did.marks && `${did.marks} bookmark${did.marks > 1 ? 's' : ''}`, ...hidden].filter(Boolean); if (L.length) warn(`Redacted words were also blacked out in ${L.length > 1 ? L.slice(0, -1).join(', ') + ' and ' + L[L.length - 1] : L[0]}.`); }
    if (balloons) warn(`The stored texts and values of ${balloons} balloon${balloons > 1 ? 's' : ''} were taken out with the redaction.`);
    if (beyond.size > outside.length) warn(`The same words outside the visible part of ${beyond.size - outside.length} page${beyond.size - outside.length > 1 ? 's' : ''} were taken out too.`);
    const many = (n, one, more) => n ? (n > 1 ? `${n} ${more}` : one) : '', onPages = (k, one, more) => { const P = [...new Set(m.places.filter(x => x.kind === k).map(x => x.page))].sort((a, b) => a - b), n = k === 'comment' ? m.notes : m.fields; return n ? `in ${n > 1 ? `${n} ${more}` : one}${P.length ? ` on page${P.length > 1 ? 's' : ''} ${list(P)}` : ''}` : ''; }, list = (P) => [...P].slice(0, 12).join(', ') + (P.length > 12 ? '…' : '');
    const also = [pages.size && `on page${pages.size > 1 ? 's' : ''} ${list([...pages])}`, outside.length && `outside the visible part of page${outside.length > 1 ? 's' : ''} ${list(outside)}`, onPages('comment', 'a comment', 'comments'), onPages('field', 'a form field', 'form fields'), m.links && `in ${many(m.links, 'a link address', 'link addresses')}`, m.scripts && `in ${many(m.scripts, 'a script', 'scripts')}`, m.fileNames && 'in the name or description of an attached file', m.other && `in ${many(m.other, 'one more place', 'more places')} inside the file that no page shows`, F && S.sources.some(s => F.has(s.name || '')) && 'in the file’s name'].filter(Boolean);
    if (also.length) warn(`Check: words you redacted still appear elsewhere, where nothing was marked: ${also.join('; ')}.`);
    if (F && looked < doc.getPageCount()) warn(`Only pages 1 to ${looked} were looked through for the same words.`);
    if (m.files) warn('This PDF has files attached to it. Redaction does not look inside them.');
    if (check) Object.assign(check, { find: F?.find, pages: [...pages], places: m.places });
    return out;
  } finally { await pdf.destroy(); }
}
async function redactAsPictures(doc, pdf, byPage, progress) { // → fields and comments that are part of the pictures now
  const scale = 200 / 72, gone = { fields: 0, notes: 0 };
  for (const [i, rects] of byPage) {
    progress(`Redacting page ${i + 1} as a picture…`);
    const page = await pdf.getPage(i + 1);
    const u = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: capScale(u.width, u.height, scale) }); // a big drawing must not exceed the canvas limit (it would come out blank)
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
    ctx.fillStyle = '#000';
    for (const r of rects) { const v = vp.convertToViewportRectangle(r); ctx.fillRect(Math.min(v[0], v[2]) - 1, Math.min(v[1], v[3]) - 1, Math.abs(v[2] - v[0]) + 2, Math.abs(v[3] - v[1]) + 2); }
    const jpg = await canvasToBytes(c, 'image/jpeg', 0.9);
    c.width = c.height = 0;
    const img = await doc.embedJpg(jpg);
    const v1 = page.getViewport({ scale: 1 });
    const np = doc.insertPage(i, [v1.width, v1.height]);
    np.drawImage(img, { x: 0, y: 0, width: v1.width, height: v1.height });
    // the page itself stays, with new contents: bookmarks and links go on leading to it (3.13.0); its own links stay, at their place in the picture
    const old = doc.getPage(i + 1).node, look = (v) => v instanceof PDFRef ? doc.context.lookup(v) : v, links = [];
    for (const r of look(old.get(N('Annots')))?.asArray?.() || []) {
      const d = look(r), sub = d?.get?.(N('Subtype'))?.toString(), q = look(d?.get?.(N('Rect')))?.asArray?.().map(x => look(x)?.asNumber?.() ?? 0);
      if (sub !== '/Link') { if (sub === '/Widget') gone.fields++; else if (sub && sub !== '/Popup') gone.notes++; continue; }
      if (q?.length >= 4) { const v = v1.convertToViewportRectangle(q); d.set(N('Rect'), doc.context.obj([Math.min(v[0], v[2]), v1.height - Math.max(v[1], v[3]), Math.max(v[0], v[2]), v1.height - Math.min(v[1], v[3])])); d.delete(N('QuadPoints')); d.delete(N('StructParent')); links.push(r); }
    }
    for (const k of ['Rotate', 'CropBox', 'TrimBox', 'BleedBox', 'ArtBox', 'UserUnit', 'Group', 'Annots', 'StructParents', 'Thumb', 'PieceInfo', 'Metadata', 'AA', 'B', 'PDFStudioScan']) old.delete(N(k));
    for (const k of ['MediaBox', 'Contents', 'Resources']) old.set(N(k), np.node.get(N(k)));
    if (links.length) old.set(N('Annots'), doc.context.obj(links));
    doc.removePage(i);
  }
  return gone;
}

// ---------- image recompression ----------
// Fit for email (2.45.0): steps from light to strong, tried in turn until the file is under the size asked for
export const FIT_STEPS = [{ noOrig: true }, { max: 2400, q: 0.8 }, { max: 1800, q: 0.72 }, { max: 1500, q: 0.65, flate: true, layers: true }, { max: 1200, q: 0.6, flate: true, layers: true }, { max: 1000, q: 0.52, flate: true, layers: true }, { max: 800, q: 0.45, flate: true, layers: true }];
// (layers: a scanned page of print is taken apart into ink and paper, layers.js – smaller than Strong, and its letters stay sharp, 3.6.0)
export const COMPRESS = { medium: { max: 1800, q: 0.72, flate: false, label: 'Balanced' }, strong: { max: 1200, q: 0.6, flate: true, label: 'Strong' }, scan: { max: 1500, q: 0.6, flate: true, layers: true, label: 'Scans' } };
function a85(u8) {
  const s = new TextDecoder('latin1').decode(u8).replace(/\s+/g, '').replace(/^<~/, '').replace(/~>.*$/, '');
  const out = []; let i = 0;
  while (i < s.length) {
    if (s[i] === 'z') { out.push(0, 0, 0, 0); i++; continue; }
    const chunk = s.slice(i, i + 5); i += 5;
    const pad = 5 - chunk.length; const c = chunk + 'u'.repeat(pad);
    let v = 0; for (let j = 0; j < 5; j++) v = v * 85 + (c.charCodeAt(j) - 33);
    const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...b.slice(0, 4 - pad));
  }
  return new Uint8Array(out);
}
function ahx(u8) {
  const s = new TextDecoder('latin1').decode(u8).replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.ceil(s.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt((s.substr(i * 2, 2) + '0').slice(0, 2), 16);
  return out;
}
async function inflate(bytes) {
  const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}
// a picture of a page → a small form that draws it in layers: the paper, what is kept as it was, the faint marks, the ink (layers.js). null: not such a page, or not smaller
async function layered(ctx, bitmap, W, H, was, cs) { // cs: the picture's own colour space, when it has one (3.13.0)
  const { takeApart, jbig2 } = await import('./layers.js?v=3.13.1'), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(bitmap, 0, 0);
  const px = g.getImageData(0, 0, W, H).data, q = takeApart(px, W, H, { sharp: W < 1900 ? 2 : 1 }), free = () => { c.width = c.height = 0; };
  if (!q || q.share > 0.2 || q.share < 0.0004 || q.kept > 0.4 || q.soft > 0.56) { free(); return null; } // (a photo, an empty page, a page out of focus)
  const jpg = async (w, h, put, Q) => { const k = document.createElement('canvas'); k.width = w; k.height = h; put(k.getContext('2d')); const b = await canvasToBytes(k, 'image/jpeg', Q); k.width = k.height = 0; return b; }, pic = (a) => (g) => g.putImageData(new ImageData(a.rgba, a.w, a.h), 0, 0);
  const img = (data, w, h, extra) => ctx.register(PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ...extra }), data)), J = (w, h, data, more = {}) => img(data, w, h, { ColorSpace: cs || 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', ...more }), mask = (bits, w, h) => { const b = jbig2(bits, w, h); size += b.length; return img(b, w, h, { ImageMask: true, BitsPerComponent: 1, Filter: 'JBIG2Decode' }); };
  let size = 900; const X = {}, n = (v) => +v.toFixed(5), ink3 = (v) => { const c = v.map(t => n(t / 255)).join(' '); return cs ? `/C cs ${c} sc` : `${c} rg`; }; let ops = '';
  const bg = await jpg(q.bg.w, q.bg.h, pic(q.bg), 0.55), parts = []; size += bg.length;
  for (const [x0, y0, x1, y1] of q.keep) { const b = await jpg(x1 - x0, y1 - y0, (k) => k.drawImage(c, -x0, -y0), 0.62); size += b.length; parts.push([x0, y0, x1, y1, b]); } free();
  const fg = q.fg && await jpg(q.fg.w, q.fg.h, pic(q.fg), 0.7); if (fg) size += fg.length; if (size > was * 0.7) return null;
  X.P = J(q.bg.w, q.bg.h, bg, { Interpolate: true }); ops += '/P Do\n';
  parts.forEach(([x0, y0, x1, y1, b], i) => { X['K' + i] = J(x1 - x0, y1 - y0, b); ops += `q ${n((x1 - x0) / W)} 0 0 ${n((y1 - y0) / H)} ${n(x0 / W)} ${n(1 - y1 / H)} cm /K${i} Do Q\n`; });
  if (q.faint) { X.F = mask(q.faint, W, H); ops += `${ink3(q.fcol)} /F Do\n`; }
  const ink = mask(q.ink, q.IW, q.IH); if (q.one) { X.I = ink; ops += `${ink3(q.one)} /I Do\n`; } else { X.I = J(q.fg.w, q.fg.h, fg, { Mask: ink }); ops += '/I Do\n'; }
  if (size > was * 0.7) return null; // (what was registered is swept away when the file is written)
  const body = new TextEncoder().encode(ops); return { size, stream: PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: X, ...(cs ? { ColorSpace: { C: cs } } : {}) } }), body) };
}
async function recompressImages(doc, presetKey, warn) {
  const P = typeof presetKey === 'object' ? presetKey : COMPRESS[presetKey]; if (!P) return; // (a level of its own: Fit for email, 2.45.0)
  const ctx = doc.context, { bareJpeg } = await import('./redactclean.js?v=3.13.1');
  let done = 0, saved = 0; const masks = new Set(); for (const [, o] of ctx.enumerateIndirectObjects()) { const m = o.dict?.get(N('SMask')); if (m instanceof PDFRef) masks.add(m.tag); } // (a picture's transparency is gray by rule: made a colour JPEG, the picture vanished, 3.13.0)
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || masks.has(ref.tag)) continue;
    const d = obj.dict;
    if (d.get(N('Subtype'))?.toString() !== '/Image') continue;
    if (d.get(N('ImageMask'))?.toString() === 'true' || d.get(N('Decode')) || d.get(N('Mask'))) continue;
    let filters = d.lookup(N('Filter'));
    filters = filters instanceof PDFArray ? filters.asArray().map(f => f.toString()) : filters ? [filters.toString()] : [];
    const parms = d.lookup(N('DecodeParms'));
    const hasParms = parms && !(parms instanceof PDFArray && parms.asArray().every(x => x?.toString() === 'null'));
    // peel off transport encodings (ASCII85 / ASCIIHex / Flate without predictors) to reach the image data
    let data = obj.contents, k2 = 0;
    while (k2 < filters.length - 1 || (filters[k2] && filters[k2] !== '/DCTDecode' && filters[k2] !== '/FlateDecode')) {
      const f = filters[k2];
      if (f === '/ASCII85Decode' || f === '/A85') data = a85(data);
      else if (f === '/ASCIIHexDecode' || f === '/AHx') data = ahx(data);
      else if ((f === '/FlateDecode' || f === '/Fl') && !hasParms && k2 < filters.length - 1) data = await inflate(data);
      else { data = null; break; }
      k2++;
    }
    if (!data) continue;
    const fname = filters[k2] || 'raw';
    const W = d.lookup(N('Width'))?.asNumber?.(), H = d.lookup(N('Height'))?.asNumber?.();
    if (!W || !H || W * H < 40000) continue;
    if (W * H > (isIOS ? 20e6 : 60e6)) continue; // decoding it would need too much memory on this device: keep as is
    const bpc = d.lookup(N('BitsPerComponent'))?.asNumber?.();
    let cs = d.lookup(N('ColorSpace'));
    let comps = 0;
    if (cs instanceof PDFName) comps = { '/DeviceRGB': 3, '/DeviceGray': 1 }[cs.toString()] || 0;
    else if (cs instanceof PDFArray && cs.lookup(0)?.toString() === '/ICCBased') { const icc = cs.lookup(1); comps = icc?.dict?.lookup(N('N'))?.asNumber?.() ?? 0; if (comps !== 1 && comps !== 3) comps = 0; }
    if (!comps) continue;
    try {
      let bitmap;
      if (fname === '/DCTDecode') bitmap = await createImageBitmap(new Blob([bareJpeg(data, [0xe1, 0xe2])], { type: 'image/jpeg' })); // (without the camera's turning mark and the JPEG's own colour profile: PDF viewers use neither)
      else if ((fname === '/FlateDecode' || fname === 'raw') && P.flate && bpc === 8 && !hasParms && !d.get(N('SMask'))) {
        const raw = fname === 'raw' ? data : await inflate(data);
        if (raw.length < W * H * comps) continue;
        const id = new ImageData(W, H);
        for (let p = 0, q = 0; p < W * H; p++, q += comps) {
          const o4 = p * 4;
          if (comps === 3) { id.data[o4] = raw[q]; id.data[o4 + 1] = raw[q + 1]; id.data[o4 + 2] = raw[q + 2]; }
          else id.data[o4] = id.data[o4 + 1] = id.data[o4 + 2] = raw[q];
          id.data[o4 + 3] = 255;
        }
        bitmap = await createImageBitmap(id);
      } else continue;
      if (P.layers && Math.min(W, H) >= 900 && !d.get(N('SMask'))) { // a page of print: in layers, where it is one and that is smaller
        const F = await layered(ctx, bitmap, W, H, obj.contents.length, comps === 3 && cs instanceof PDFArray ? d.get(N('ColorSpace')) : null).catch((e) => { console.warn('layers', e); return null; });
        if (F) { bitmap.close?.(); saved += obj.contents.length - F.size; done++; ctx.assign(ref, F.stream); await new Promise(r => setTimeout(r)); continue; }
      }
      const k = Math.min(1, P.max / Math.max(W, H));
      const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bitmap, 0, 0, w, h);
      bitmap.close?.();
      const jpg = await canvasToBytes(c, 'image/jpeg', P.q);
      c.width = c.height = 0;
      if (jpg.length >= obj.contents.length * 0.95) continue;
      const nd = { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' };
      const dict = ctx.obj(nd); if (comps === 3) dict.set(N('ColorSpace'), d.get(N('ColorSpace')));
      const sm = d.get(N('SMask')); if (sm) dict.set(N('SMask'), sm);
      const interp = d.get(N('Interpolate')); if (interp) dict.set(N('Interpolate'), interp);
      saved += obj.contents.length - jpg.length; done++;
      ctx.assign(ref, PDFRawStream.of(dict, jpg));
    } catch (e) { /* undecodable image: leave unchanged */ }
  }
  if (!done) warn('No images could be made smaller; the file was only restructured (object streams).');
  return { done, saved };
}

// ---------- helpers on finished bytes ----------
// the app's own notes beside the pages (carried text, PDF Vista's balloons) hold only what belongs to the pages kept, at their new places (3.13.0:
// a part had the texts of all other pages in it, and the balloons of page 1 stood on whatever page came first)
function subsetNotes(doc, L) {
  const cat = doc.catalog, ctx = doc.context, at = new Map(L.map((p, i) => [p, i]));
  try { const v = cat.lookup(N('VistaCarry')); if (v) { const keep = JSON.parse(v.decodeText()).filter(c => at.has(c.from) && at.has(c.to)).map(c => ({ ...c, from: at.get(c.from), to: at.get(c.to) })); if (keep.length) cat.set(N('VistaCarry'), PDFHexString.fromText(JSON.stringify(keep))); else cat.delete(N('VistaCarry')); } } catch { cat.delete(N('VistaCarry')); }
  try { const st = cat.lookup(N('PDFStudioData')); if (st) { const d = JSON.parse(new TextDecoder().decode(PL.decodePDFRawStream(st).decode())); d.pages = d.pages.filter(p => at.has(p.i)).map(p => ({ ...p, i: at.get(p.i) })); if (d.pages.length) cat.set(N('PDFStudioData'), ctx.register(ctx.flateStream(new TextEncoder().encode(JSON.stringify(d)), { Type: 'PDFStudioData' }))); else cat.delete(N('PDFStudioData')); } } catch { cat.delete(N('PDFStudioData')); }
}
export async function subsetPdf(bytes, indices) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const keep = new Set(indices), all = doc.getPageCount();
  if (keep.size < all) noteLinks(doc, false, 0);
  for (let i = doc.getPageCount() - 1; i >= 0; i--) if (!keep.has(i)) doc.removePage(i);
  if (keep.size < all) { const L = [...keep].sort((x, y) => x - y); setLinks(doc.getPages().map((page, i) => ({ page, e: { src: 0, idx: L[i] } })), [0]); }
  cleanOrphanFields(doc); sweepDangling(doc);
  // (2.45.6) what only the pages taken out used is left out: 3 pages of a 202-page manual came out as big as the whole
  // file. The whole file's bookmarks and its reading-order tree point at every page (they would keep them all), and they
  // do not fit a few pages taken out of it: left out too.
  if (doc.getPageCount() < all) { const cat = doc.catalog; for (const k of ['Outlines', 'StructTreeRoot', 'MarkInfo', 'PageLabels']) cat.delete(PL.PDFName.of(k)); const nm = cat.lookupMaybe(PL.PDFName.of('Names'), PL.PDFDict); nm?.delete(PL.PDFName.of('Dests')); cat.delete(PL.PDFName.of('Dests')); subsetNotes(doc, [...keep].sort((x, y) => x - y)); }
  pruneUnused(doc);
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}
export async function renderImages(bytes, indices, dpi, type, onPage) {
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice() }).promise;
  const out = [];
  try {
    for (const i of indices) {
      onPage?.(i);
      const page = await pdf.getPage(i + 1);
      let scale = dpi / 72;
      const v1 = page.getViewport({ scale: 1 });
      scale = capScale(v1.width, v1.height, scale);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width - 0.01); c.height = Math.ceil(vp.height - 0.01); if (scale < dpi / 72 * 0.99) (out.less ??= []).push([i, Math.round(scale * 72)]); // (792 × 150 / 72 is a hair over 1650: one white row too many)
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
      out.push(await canvasToBytes(c, type, 0.9));
      c.width = c.height = 0;
    }
  } finally { await pdf.destroy(); }
  return out;
}
export { bboxOfPoints, stampTextWidth };
// Word → PDF lays its text out with the same fonts and fallbacks as saving does
export const textRunsFor = (doc, cache, st, text) => fontRuns(doc, cache, st, text);

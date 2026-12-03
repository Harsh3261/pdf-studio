// PDF/A-2b (2.38), on the device: an archive copy of the document. Every font embedded (one that is not gets its
// bundled metric twin – Helvetica/Arial → Liberation Sans, Times → Liberation Serif, Courier → Liberation Mono – so
// nothing moves), an sRGB output intent (a profile written here from the published sRGB numbers), XMP metadata
// matching the document properties, a file identifier; comments and form fields flattened; scripts, attachments,
// forbidden actions and comments with no look of their own taken out (and listed). A file that cannot honestly be
// converted here – CMYK colour, a symbol font that is not embedded, a PostScript drawing – is refused with the reason.
// The result is checked against the main rules on the written file; it is not a formal validation (veraPDF is that).
import { PL, fontkit, el, baseName } from './lib.js?v=2.38.0';
import { S, srcById } from './state.js?v=2.38.0';
import { openSheet, closeSheet, toast, busy, deliverFile } from './ui.js?v=2.38.0';
// (generated) sRGB IEC61966-2.1 ICC v2.1 display profile, written by PDF Studio from the published sRGB numbers
const ICC_B64 = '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';
// WinAnsi, Standard and MacRoman encodings (code → Unicode) and the Adobe Glyph List names this needs
const ENC = {"win":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,8364,0,8218,402,8222,8230,8224,8225,710,8240,352,8249,338,0,381,0,0,8216,8217,8220,8221,8226,8211,8212,732,8482,353,8250,339,0,382,376,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203,204,205,206,207,208,209,210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255],"std":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,33,34,35,36,37,38,8217,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,8216,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,161,162,163,8260,165,402,167,164,39,8220,171,8249,8250,0,0,0,8211,8224,8225,183,0,182,8226,8218,8222,8221,187,8230,8240,0,191,0,96,180,710,732,175,728,729,168,0,730,184,0,733,731,711,8212,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,198,0,170,0,0,0,0,321,216,338,186,0,0,0,0,0,230,0,0,0,305,0,0,322,248,339,223,0,0,0,0],"agl":{"A":65,"AE":198,"AEacute":508,"Aacute":193,"Abreve":258,"Acircumflex":194,"Adieresis":196,"Agrave":192,"Amacron":256,"Aogonek":260,"Aring":197,"Aringacute":506,"Atilde":195,"B":66,"C":67,"Cacute":262,"Ccaron":268,"Ccedilla":199,"Ccircumflex":264,"Cdotaccent":266,"D":68,"Dcaron":270,"Dcroat":272,"Delta":8710,"E":69,"Eacute":201,"Ebreve":276,"Ecaron":282,"Ecircumflex":202,"Edieresis":203,"Edotaccent":278,"Egrave":200,"Emacron":274,"Eng":330,"Eogonek":280,"Eth":208,"Euro":8364,"F":70,"G":71,"Gbreve":286,"Gcaron":486,"Gcircumflex":284,"Gdotaccent":288,"H":72,"Hbar":294,"Hcircumflex":292,"I":73,"IJ":306,"Iacute":205,"Ibreve":300,"Icircumflex":206,"Idieresis":207,"Idotaccent":304,"Ifraktur":8465,"Igrave":204,"Imacron":298,"Iogonek":302,"Itilde":296,"J":74,"Jcircumflex":308,"K":75,"L":76,"Lacute":313,"Lcaron":317,"Ldot":319,"Lslash":321,"M":77,"N":78,"Nacute":323,"Ncaron":327,"Ntilde":209,"O":79,"OE":338,"Oacute":211,"Obreve":334,"Ocircumflex":212,"Odieresis":214,"Ograve":210,"Ohorn":416,"Ohungarumlaut":336,"Omacron":332,"Omega":8486,"Oslash":216,"Oslashacute":510,"Otilde":213,"P":80,"Q":81,"R":82,"Racute":340,"Rcaron":344,"Rfraktur":8476,"S":83,"Sacute":346,"Scaron":352,"Scedilla":350,"Scircumflex":348,"T":84,"Tbar":358,"Tcaron":356,"Thorn":222,"U":85,"Uacute":218,"Ubreve":364,"Ucircumflex":219,"Udieresis":220,"Ugrave":217,"Uhorn":431,"Uhungarumlaut":368,"Umacron":362,"Uogonek":370,"Uring":366,"Utilde":360,"V":86,"W":87,"Wcircumflex":372,"X":88,"Y":89,"Yacute":221,"Ycircumflex":374,"Ydieresis":376,"Z":90,"Zacute":377,"Zcaron":381,"Zdotaccent":379,"a":97,"aacute":225,"abreve":259,"acircumflex":226,"acute":180,"adieresis":228,"ae":230,"aeacute":509,"agrave":224,"amacron":257,"ampersand":38,"aogonek":261,"approxequal":8776,"aring":229,"aringacute":507,"asciicircum":94,"asciitilde":126,"asterisk":42,"at":64,"atilde":227,"b":98,"backslash":92,"bar":124,"braceleft":123,"braceright":125,"bracketleft":91,"bracketright":93,"brokenbar":166,"bullet":8226,"c":99,"cacute":263,"ccaron":269,"ccedilla":231,"ccircumflex":265,"cdotaccent":267,"cedilla":184,"cent":162,"colon":58,"colonmonetary":8353,"comma":44,"copyright":169,"currency":164,"d":100,"dagger":8224,"daggerdbl":8225,"dcaron":271,"dcroat":273,"degree":176,"dieresis":168,"divide":247,"dollar":36,"dong":8363,"dotlessi":305,"e":101,"eacute":233,"ebreve":277,"ecaron":283,"ecircumflex":234,"edieresis":235,"edotaccent":279,"egrave":232,"eight":56,"ellipsis":8230,"emacron":275,"emdash":8212,"endash":8211,"eng":331,"eogonek":281,"equal":61,"eth":240,"exclam":33,"exclamdbl":8252,"exclamdown":161,"f":102,"figuredash":8210,"five":53,"florin":402,"four":52,"fraction":8260,"franc":8355,"g":103,"gbreve":287,"gcaron":487,"gcircumflex":285,"gdotaccent":289,"germandbls":223,"grave":96,"greater":62,"greaterequal":8805,"guillemotleft":171,"guillemotright":187,"guilsinglleft":8249,"guilsinglright":8250,"h":104,"hbar":295,"hcircumflex":293,"hyphen":45,"i":105,"iacute":237,"ibreve":301,"icircumflex":238,"idieresis":239,"igrave":236,"ij":307,"imacron":299,"infinity":8734,"integral":8747,"iogonek":303,"itilde":297,"j":106,"jcircumflex":309,"k":107,"kgreenlandic":312,"l":108,"lacute":314,"lcaron":318,"ldot":320,"less":60,"lessequal":8804,"lira":8356,"logicalnot":172,"longs":383,"lozenge":9674,"lslash":322,"m":109,"macron":175,"minus":8722,"minute":8242,"mu":181,"multiply":215,"n":110,"nacute":324,"napostrophe":329,"ncaron":328,"nine":57,"notequal":8800,"ntilde":241,"numbersign":35,"o":111,"oacute":243,"obreve":335,"ocircumflex":244,"odieresis":246,"oe":339,"ograve":242,"ohorn":417,"ohungarumlaut":337,"omacron":333,"one":49,"onedotenleader":8228,"onehalf":189,"onequarter":188,"ordfeminine":170,"ordmasculine":186,"oslash":248,"oslashacute":511,"otilde":245,"p":112,"paragraph":182,"parenleft":40,"parenright":41,"partialdiff":8706,"percent":37,"period":46,"periodcentered":183,"perthousand":8240,"peseta":8359,"plus":43,"plusminus":177,"prescription":8478,"product":8719,"q":113,"question":63,"questiondown":191,"quotedbl":34,"quotedblbase":8222,"quotedblleft":8220,"quotedblright":8221,"quoteleft":8216,"quotereversed":8219,"quoteright":8217,"quotesinglbase":8218,"quotesingle":39,"r":114,"racute":341,"radical":8730,"rcaron":345,"registered":174,"s":115,"sacute":347,"scaron":353,"scedilla":351,"scircumflex":349,"second":8243,"section":167,"semicolon":59,"seven":55,"six":54,"slash":47,"space":32,"sterling":163,"summation":8721,"t":116,"tbar":359,"tcaron":357,"thorn":254,"three":51,"threequarters":190,"trademark":8482,"two":50,"twodotenleader":8229,"u":117,"uacute":250,"ubreve":365,"ucircumflex":251,"udieresis":252,"ugrave":249,"uhorn":432,"uhungarumlaut":369,"umacron":363,"underscore":95,"underscoredbl":8215,"uogonek":371,"uring":367,"utilde":361,"v":118,"w":119,"wcircumflex":373,"weierstrass":8472,"x":120,"y":121,"yacute":253,"ycircumflex":375,"ydieresis":255,"yen":165,"z":122,"zacute":378,"zcaron":382,"zdotaccent":380,"zero":48},"mac":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,196,197,199,201,209,214,220,225,224,226,228,227,229,231,233,232,234,235,237,236,238,239,241,243,242,244,246,245,250,249,251,252,8224,176,162,163,167,8226,182,223,174,169,8482,180,168,8800,198,216,8734,177,8804,8805,165,181,8706,8721,8719,960,8747,170,186,937,230,248,191,161,172,8730,402,8776,8710,171,187,8230,160,192,195,213,338,339,8211,8212,8220,8221,8216,8217,247,9674,255,376,8260,8364,8249,8250,64257,64258,8225,183,8218,8222,8240,194,202,193,203,200,205,206,207,204,211,212,63743,210,218,219,217,305,710,732,175,728,729,730,184,733,731,711]};

const PDFA_NOTE = 'Converted to PDF/A-2b; checked against the main rules';
const enc8 = new TextEncoder();
class PdfAError extends Error { constructor(reasons) { super(reasons.join(' ')); this.reasons = reasons; } }
export { PdfAError, PDFA_NOTE };

// ---------- names, fonts ----------
const AGL = ENC.agl, U2N = new Map(Object.entries(AGL).map(([n, u]) => [u, n]));
const nameToU = (n) => { if (n in AGL) return AGL[n]; let m = /^uni([0-9A-F]{4})$/.exec(n) || /^u([0-9A-F]{4,6})$/.exec(n); return m ? parseInt(m[1], 16) : null; };
// a font that is not embedded → the bundled metric twin (same widths), or null
export function twinOf(baseFont) {
  const raw = String(baseFont || '').replace(/^[A-Z]{6}\+/, ''), k = raw.toLowerCase().replace(/[\s_-]/g, '').replace(/,/g, '');
  const bold = /bold|black|heavy|semibold|demi/.test(k), italic = /italic|oblique|inclined/.test(k);
  let fam = null;
  if (/^(helvetica|arial|arialmt|liberationsans|arimo|nimbussans)/.test(k)) fam = 'Sans';
  else if (/^(times|timesnewroman|timesroman|liberationserif|tinos|nimbusroman)/.test(k)) fam = 'Serif';
  else if (/^(courier|couriernew|liberationmono|cousine|nimbusmono)/.test(k)) fam = 'Mono';
  if (!fam) return null;
  const st = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  return { file: `Liberation${fam}-${st}`, fam, bold, italic, ps: `Liberation${fam}${st === 'Regular' ? '' : '-' + st}` };
}

export async function toPdfA(bytes, { info = {}, fontBytes, onProgress } = {}) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString, PDFNumber, PDFRawStream, PDFStream, PDFHeader } = PL;
  const N = (s) => PDFName.of(s);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context, cat = doc.catalog;
  const refuse = [], notes = [], done = { fonts: [], removed: [] };
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  const nm = (v) => { v = look(v); return v instanceof PDFName ? v.decodeText() : null; };
  const dictOf = (o) => o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
  onProgress?.('Checking colours, fonts and actions…');

  // ---- every object: colours, images, graphics states ----
  const FORBID_S = new Set(['Launch', 'Sound', 'Movie', 'ResetForm', 'ImportData', 'JavaScript', 'Hide', 'Rendition', 'Trans', 'GoTo3DView', 'SetOCGState']);
  let cmyk = false;
  const walk = (v, f, seen = new Set()) => { if (v == null || seen.has(v)) return; seen.add(v); f(v); if (v instanceof PDFArray) for (const x of v.asArray()) if (!(x instanceof PDFRef)) walk(x, f, seen); const d = dictOf(v); if (d) for (const [, x] of d.entries()) if (!(x instanceof PDFRef)) walk(x, f, seen); };
  const fonts = [], forms = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    walk(obj, (v) => { if (v instanceof PDFName && v.decodeText() === 'DeviceCMYK') cmyk = true; });
    const d = dictOf(obj); if (!d) continue;
    const type = nm(d.get(N('Type'))), sub = nm(d.get(N('Subtype')));
    if (obj instanceof PDFStream) {
      for (const k of ['F', 'FFilter', 'FDecodeParms']) d.delete(N(k)); // streams kept in other files: not in PDF/A
      // LZW compression is not allowed: unpacked and packed again with Flate
      const fl = look(d.get(N('Filter'))), fls = fl instanceof PDFArray ? fl.asArray().map(nm) : fl ? [nm(fl)] : [];
      if (fls.includes('LZWDecode')) {
        if (fls.length === 1 && obj instanceof PDFRawStream) { try { const raw = PL.decodePDFRawStream(obj).decode(); d.delete(N('Filter')); d.delete(N('DecodeParms')); const ns = ctx.flateStream(raw); for (const [k, v] of d.entries()) if (!['Length', 'Filter', 'DecodeParms'].includes(k.decodeText())) ns.dict.set(k, v); ctx.assign(ref, ns); } catch { refuse.push('It has LZW-compressed parts that could not be unpacked (PDF/A does not allow LZW).'); } }
        else refuse.push('It has LZW-compressed parts (PDF/A does not allow LZW).');
      }
    }
    if (type === 'FontDescriptor') { d.delete(N('CIDSet')); d.delete(N('CharSet')); } // optional in PDF/A-2, and wrong ones are a fault
    if (type === 'Font' || (sub && ['Type1', 'TrueType', 'Type0', 'Type3', 'MMType1'].includes(sub) && d.has(N('BaseFont')))) fonts.push({ ref, d });
    if (sub === 'Image') { for (const k of ['Interpolate', 'Alternates', 'OPI']) d.delete(N(k)); }
    if (sub === 'Form') { if (d.has(N('Subtype2'))) refuse.push('It contains a PostScript drawing, which PDF/A does not allow.'); if (d.has(N('Ref'))) refuse.push('It contains a reference to another file’s page, which PDF/A does not allow.'); d.delete(N('OPI')); forms.push(obj); }
    if (sub === 'PS') refuse.push('It contains a PostScript drawing, which PDF/A does not allow.');
    if (type === 'ExtGState' || d.has(N('TR')) || d.has(N('HTP'))) { d.delete(N('TR')); if (nm(d.get(N('TR2'))) !== 'Default') d.delete(N('TR2')); d.delete(N('HTP')); }
    // a graphics state's own dictionary inside a page's resources (not indirect) is reached through the resources below
  }
  // direct ExtGState dicts in resources
  const cleanGS = (res) => { const gs = dictOf(look(res?.get(N('ExtGState')))); if (!gs) return; for (const [, v] of gs.entries()) { const g = dictOf(look(v)); if (g) { g.delete(N('TR')); if (nm(g.get(N('TR2'))) !== 'Default') g.delete(N('TR2')); g.delete(N('HTP')); } } };
  // content streams: colours set in DeviceCMYK (k / K), inline CMYK pictures
  const contentCMYK = (st) => {
    let b; try { b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents?.(); } catch { return false; }
    if (!b) return false;
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    s = s.replace(/\((?:\\.|[^\\)])*\)/g, '()'); // strings out of the way
    return /(?:^|[\s\]])(?:[-+]?(?:\d+\.?\d*|\.\d+)\s+){4}[kK](?=[\s/\[]|$)/.test(s) || /\bBI\b[\s\S]*?\/(CS|ColorSpace)\s*\/(CMYK|DeviceCMYK)\b/.test(s);
  };
  const pages = doc.getPages();
  for (const p of pages) {
    const c = p.node.get(N('Contents')), list = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
    for (const r of list) { const st = look(r); if (st instanceof PDFStream && contentCMYK(st)) cmyk = true; }
    cleanGS(dictOf(look(p.node.get(N('Resources')))));
  }
  for (const f of forms) { if (contentCMYK(f)) cmyk = true; cleanGS(dictOf(look(f.dict.get(N('Resources'))))); }
  if (cmyk) refuse.push('It uses CMYK (print) colours. A PDF/A file with CMYK needs a printing-press colour profile, which this app does not have – export it from the program that made it, as PDF/A with sRGB.');

  // ---- fonts: every one embedded; ones that are not get their bundled metric twin ----
  onProgress?.('Embedding fonts…');
  const fileCache = new Map(), kitCache = new Map();
  const fk = await fontkit();
  const twinFile = async (t) => {
    if (!fileCache.has(t.file)) fileCache.set(t.file, (async () => {
      const buf = new Uint8Array(await fontBytes(t.file)), font = fk.create(buf);
      const st = ctx.flateStream(buf, { Length1: buf.length });
      return { font, ref: ctx.register(st) };
    })());
    return fileCache.get(t.file);
  };
  const hasProgram = (fd) => fd && (fd.has(N('FontFile')) || fd.has(N('FontFile2')) || fd.has(N('FontFile3')));
  // which fonts text is actually set in (a symbol font only listed in a form's defaults is never drawn)
  const usedNames = new Set(), namesOf = new Map();
  const textOf = (st) => { let b; try { b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents?.(); } catch { return ''; } let t = ''; for (let i = 0; b && i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return t; };
  // (a font counts once text is shown with it: Tj, TJ, ' or ")
  const scanUse = (st) => { let cur = null; for (const m of textOf(st).matchAll(/\/([^\s\/\[\]<>(){}%]+)\s+[-+]?[\d.]+\s+Tf\b|[)>\]]\s*(?:Tj|TJ|'|")/g)) { if (m[1]) cur = m[1]; else if (cur) usedNames.add(cur); } };
  for (const p of pages) { const c = p.node.get(N('Contents')); for (const r of c instanceof PDFArray ? c.asArray() : c ? [c] : []) { const st = look(r); if (st instanceof PDFStream) scanUse(st); } }
  for (const f of forms) scanUse(f);
  for (const [, obj] of ctx.enumerateIndirectObjects()) { const d = dictOf(obj); if (nm(d?.get(N('Subtype'))) === 'Type3') { const cp = dictOf(look(d.get(N('CharProcs')))); if (cp) for (const [, v] of cp.entries()) { const st = look(v); if (st instanceof PDFStream) scanUse(st); } } }
  const noteRes = (fd) => { fd = dictOf(look(fd)); if (!fd) return; for (const [k, v] of fd.entries()) if (v instanceof PDFRef) { if (!namesOf.has(v)) namesOf.set(v, new Set()); namesOf.get(v).add(k.decodeText()); } };
  for (const [, obj] of ctx.enumerateIndirectObjects()) { const d = dictOf(obj); if (d?.has(N('Font')) && !nm(d.get(N('Type')))) noteRes(d.get(N('Font'))); const r = dictOf(look(d?.get(N('Resources')))); if (r) noteRes(r.get(N('Font'))); }
  for (const p of pages) { const r = dictOf(look(p.node.get(N('Resources')))); if (r) noteRes(r.get(N('Font'))); }
  const isUsed = (ref) => { const ns = namesOf.get(ref); return !ns || [...ns].some(n => usedNames.has(n)); };
  for (const { ref, d } of fonts) {
    const sub = nm(d.get(N('Subtype'))), base = (nm(d.get(N('BaseFont'))) || '').replace(/^[A-Z]{6}\+/, '');
    if (sub === 'Type3') continue;
    if (sub === 'Type0') {
      const df = dictOf(look(look(d.get(N('DescendantFonts')))?.get?.(0))), fd = dictOf(look(df?.get(N('FontDescriptor'))));
      if (!hasProgram(fd)) refuse.push(`The font “${base}” is not embedded and has no free twin here.`);
      continue;
    }
    const fd = dictOf(look(d.get(N('FontDescriptor'))));
    if (hasProgram(fd)) continue;
    const t = twinOf(base);
    if (!t && !isUsed(ref)) continue; // never drawn with: nothing to embed (it goes with the clean-up below if nothing points to it)
    if (!t) { refuse.push(`The font “${base || 'unnamed'}” is not embedded and has no free twin here${/symbol|dingbat/i.test(base) ? ' (symbol fonts cannot be swapped)' : ''}.`); continue; }
    // the codes the text uses → Unicode, through the font's own encoding
    const e = look(d.get(N('Encoding')));
    let baseTab = sub === 'TrueType' ? ENC.win : ENC.std, diffs = null;
    const tabOf = (n) => n === 'WinAnsiEncoding' ? ENC.win : n === 'MacRomanEncoding' ? ENC.mac : n === 'StandardEncoding' ? ENC.std : null;
    if (e instanceof PDFName) baseTab = tabOf(e.decodeText()) || baseTab;
    else if (e instanceof PDFDict) { const be = nm(e.get(N('BaseEncoding'))); if (be) baseTab = tabOf(be) || baseTab; diffs = look(e.get(N('Differences'))); }
    const uni = baseTab.slice(); let bad = null;
    if (diffs instanceof PDFArray) { let code = 0; for (const x of diffs.asArray()) { const v = look(x); if (v instanceof PDFNumber) code = v.asNumber(); else if (v instanceof PDFName) { const u = nameToU(v.decodeText()); if (u == null) bad = v.decodeText(); else uni[code] = u; code++; } } }
    if (bad) { refuse.push(`The font “${base}” is not embedded and uses a character (${bad}) its twin cannot be matched to.`); continue; }
    const { font, ref: fileRef } = await twinFile(t), k = 1000 / font.unitsPerEm;
    const widths = uni.map(u => { if (!u) return 0; const g = font.glyphForCodePoint(u); return g && g.id ? Math.round(g.advanceWidth * k * 1000) / 1000 : 0; });
    // a simple TrueType font: WinAnsi as the base, the codes that differ named from the Glyph List
    const dif = []; let last = -2;
    for (let c = 0; c < 256; c++) { if (!uni[c] || uni[c] === ENC.win[c]) continue; const n = U2N.get(uni[c]); if (!n) continue; if (c !== last + 1) dif.push(PDFNumber.of(c)); dif.push(N(n)); last = c; }
    const bb = font.bbox;
    const fdNew = ctx.obj({ Type: 'FontDescriptor', FontName: t.ps, Flags: 32 | (t.fam === 'Serif' ? 2 : 0) | (t.fam === 'Mono' ? 1 : 0) | (t.italic ? 64 : 0), FontBBox: [bb.minX * k, bb.minY * k, bb.maxX * k, bb.maxY * k].map(Math.round), ItalicAngle: font.italicAngle || 0, Ascent: Math.round(font.ascent * k), Descent: Math.round(font.descent * k), CapHeight: Math.round((font.capHeight || font.ascent * 0.7) * k), StemV: t.bold ? 140 : 80, FontFile2: fileRef });
    const toU = d.get(N('ToUnicode'));
    for (const key of [...d.keys()]) d.delete(key);
    d.set(N('Type'), N('Font')); d.set(N('Subtype'), N('TrueType')); d.set(N('BaseFont'), N(t.ps)); d.set(N('FirstChar'), PDFNumber.of(0)); d.set(N('LastChar'), PDFNumber.of(255));
    d.set(N('Widths'), ctx.obj(widths)); d.set(N('FontDescriptor'), ctx.register(fdNew));
    d.set(N('Encoding'), dif.length ? ctx.obj({ Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: dif }) : N('WinAnsiEncoding'));
    if (toU) d.set(N('ToUnicode'), toU);
    if (!done.fonts.includes(`${base} → ${t.ps}`)) done.fonts.push(`${base} → ${t.ps}`);
  }
  if (refuse.length) throw new PdfAError([...new Set(refuse)]);

  // ---- actions, scripts, attachments, annotations ----
  onProgress?.('Removing what PDF/A does not allow…');
  const badAction = (a) => { a = dictOf(look(a)); for (let i = 0; a && i < 50; i++) { if (FORBID_S.has(nm(a.get(N('S'))))) return true; a = dictOf(look(a.get(N('Next')))); } return false; };
  const dropAct = (d, key, what) => { if (d.has(N(key)) && (key === 'AA' || badAction(d.get(N(key))))) { d.delete(N(key)); done.removed.push(what); } };
  dropAct(cat, 'AA', 'document actions'); dropAct(cat, 'OpenAction', 'a script run on opening');
  const names = dictOf(look(cat.get(N('Names'))));
  if (names?.has(N('JavaScript'))) { names.delete(N('JavaScript')); done.removed.push('document scripts'); }
  if (names?.has(N('EmbeddedFiles'))) { names.delete(N('EmbeddedFiles')); done.removed.push('attached files'); }
  if (cat.has(N('AF'))) { cat.delete(N('AF')); done.removed.push('attached files'); } // associated files (PDF/A-3 has them, PDF/A-2 does not)
  for (const p of pages) p.node.delete(N('AF'));
  for (const k of ['Perms', 'Collection', 'NeedsRendering']) cat.delete(N(k));
  const af = dictOf(look(cat.get(N('AcroForm'))));
  if (af) { af.delete(N('NeedAppearances')); af.delete(N('XFA')); const fl = look(af.get(N('Fields'))); if (!(fl instanceof PDFArray) || !fl.size()) cat.delete(N('AcroForm')); }
  // outline items' actions
  const outl = (it, n = 0) => { for (let i = 0; it && i < 100000; i++) { it = dictOf(look(it)); if (!it) break; dropAct(it, 'A', 'a bookmark’s script'); outl(it.get(N('First')), n + 1); it = it.get(N('Next')); } };
  outl(dictOf(look(cat.get(N('Outlines'))))?.get(N('First')));
  // optional content: every configuration named, no automatic states
  const ocp = dictOf(look(cat.get(N('OCProperties'))));
  if (ocp) { const cfgs = [dictOf(look(ocp.get(N('D')))), ...((look(ocp.get(N('Configs'))) instanceof PDFArray) ? look(ocp.get(N('Configs'))).asArray().map(x => dictOf(look(x))) : [])]; cfgs.forEach((c, i) => { if (!c) return; if (!c.has(N('Name'))) c.set(N('Name'), PDFString.of(i ? 'Layers ' + i : 'Layers')); c.delete(N('AS')); }); }
  const BAN = new Set(['Sound', 'Movie', 'Screen', '3D', 'RichMedia', 'FileAttachment', 'TrapNet']);
  let annDropped = 0;
  for (const p of pages) {
    p.node.delete(N('AA'));
    const an = look(p.node.get(N('Annots'))); if (!(an instanceof PDFArray)) continue;
    const keep = [];
    for (const r of an.asArray()) {
      const a = dictOf(look(r)); if (!a) continue;
      const st = nm(a.get(N('Subtype')));
      if (BAN.has(st)) { annDropped++; continue; }
      if (st !== 'Popup' && st !== 'Link') { const ap = dictOf(look(a.get(N('AP')))); if (!ap || !ap.has(N('N'))) { annDropped++; continue; } }
      if (st !== 'Popup') { const F = look(a.get(N('F'))); let f = F instanceof PDFNumber ? F.asNumber() : 0; f = (f | 4) & ~(1 | 2 | 32 | 256); if (st === 'Text') f |= 8 | 16; a.set(N('F'), PDFNumber.of(f)); }
      // its look: the normal appearance only (no rollover / down states)
      const ap = dictOf(look(a.get(N('AP')))); if (ap && !(st === 'Widget' && nm(a.get(N('FT'))) === 'Btn')) { ap.delete(N('D')); ap.delete(N('R')); }
      a.delete(N('AA')); if (badAction(a.get(N('A')))) a.delete(N('A'));
      keep.push(r);
    }
    if (keep.length !== an.size()) { p.node.set(N('Annots'), ctx.obj(keep)); }
  }
  if (annDropped) done.removed.push(`${annDropped} comment${annDropped > 1 ? 's' : ''} with no look of their own (or of a kind PDF/A does not allow)`);

  // ---- colour: the sRGB output intent ----
  const icc = Uint8Array.from(atob(ICC_B64), ch => ch.charCodeAt(0));
  const iccRef = ctx.register(ctx.flateStream(icc, { N: 3 }));
  cat.set(N('OutputIntents'), ctx.obj([ctx.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'), Info: PDFString.of('sRGB IEC61966-2.1'), RegistryName: PDFString.of('http://www.color.org'), DestOutputProfile: iccRef })]));

  // ---- document information and the matching XMP ----
  const now = new Date(), pad = (n) => String(n).padStart(2, '0');
  const pdfDate = (d) => `D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  const isoDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
  const created = info.created instanceof Date && !isNaN(info.created) ? info.created : now;
  const I = { Title: info.title || '', Author: info.author || '', Subject: info.subject || '', Keywords: info.keywords || '', Creator: 'PDF Studio', Producer: 'PDF Studio (PDF/A-2b)' };
  const infoDict = ctx.obj({}); for (const [k, v] of Object.entries(I)) if (v) infoDict.set(N(k), PDFHexString.fromText(v));
  infoDict.set(N('CreationDate'), PDFString.of(pdfDate(created))); infoDict.set(N('ModDate'), PDFString.of(pdfDate(now)));
  ctx.trailerInfo.Info = ctx.register(infoDict);
  const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>2</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:format>application/pdf</dc:format>${I.Title ? `
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${x(I.Title)}</rdf:li></rdf:Alt></dc:title>` : ''}${I.Author ? `
   <dc:creator><rdf:Seq><rdf:li>${x(I.Author)}</rdf:li></rdf:Seq></dc:creator>` : ''}${I.Subject ? `
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${x(I.Subject)}</rdf:li></rdf:Alt></dc:description>` : ''}
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <xmp:CreatorTool>${x(I.Creator)}</xmp:CreatorTool>
   <xmp:CreateDate>${isoDate(created)}</xmp:CreateDate>
   <xmp:ModifyDate>${isoDate(now)}</xmp:ModifyDate>
   <xmp:MetadataDate>${isoDate(now)}</xmp:MetadataDate>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdf:Producer>${x(I.Producer)}</pdf:Producer>${I.Keywords ? `
   <pdf:Keywords>${x(I.Keywords)}</pdf:Keywords>` : ''}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
  const meta = ctx.stream(enc8.encode(xmp), { Type: 'Metadata', Subtype: 'XML' }); // not compressed (PDF/A)
  cat.set(N('Metadata'), ctx.register(meta));
  // ---- the file's identifier, and a 1.7 header ----
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)]);
  ctx.header = PDFHeader.forVersion(1, 7);
  ctx.trailerInfo.Encrypt = undefined;
  // what nothing points to any more (a removed script, attachment, comment) is not written
  const reach = new Set(), stack = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean);
  const push = (v) => { if (v instanceof PDFRef) stack.push(v); else if (v instanceof PDFArray) v.asArray().forEach(push); else { const d = dictOf(v); if (d) for (const [, x] of d.entries()) push(x); } };
  while (stack.length) { const r = stack.pop(); if (!(r instanceof PDFRef)) { push(r); continue; } const k = r.toString(); if (reach.has(k)) continue; reach.add(k); push(ctx.lookup(r)); }
  for (const [r] of ctx.enumerateIndirectObjects()) if (!reach.has(r.toString())) ctx.delete(r);
  onProgress?.('Writing the PDF/A file…');
  const out = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  const checks = await selfCheck(out);
  if (checks.failed.length) throw new PdfAError(checks.failed.map(f => 'Check failed: ' + f + '.'));
  return { bytes: out, fonts: done.fonts, removed: done.removed, checks };
}

// ---------- the main rules, checked on the written file ----------
export async function selfCheck(bytes) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFNumber } = PL;
  const N = (s) => PDFName.of(s), list = [], failed = [];
  const chk = (ok, what) => { list.push(what); if (!ok) failed.push(what); };
  const head = String.fromCharCode(...bytes.subarray(0, 20));
  chk(/^%PDF-1\.[0-7]\r?\n%[\x80-\xff]{4}/.test(head), 'PDF 1.7 or earlier, with the binary comment line');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), ctx = doc.context, cat = doc.catalog;
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, dictOf = (o) => o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
  const nm = (v) => { v = look(v); return v instanceof PDFName ? v.decodeText() : null; };
  chk(!ctx.trailerInfo.Encrypt, 'not encrypted');
  chk(ctx.trailerInfo.ID instanceof PDFArray || look(ctx.trailerInfo.ID) instanceof PDFArray, 'file identifier (ID) in the trailer');
  const ois = look(cat.get(N('OutputIntents'))), oi = ois instanceof PDFArray ? dictOf(look(ois.get(0))) : null;
  chk(oi && nm(oi.get(N('S'))) === 'GTS_PDFA1' && look(oi.get(N('DestOutputProfile'))) instanceof PDFStream, 'an sRGB output intent with its ICC profile');
  const ms = look(cat.get(N('Metadata'))), mtxt = ms instanceof PDFStream && !ms.dict.has(N('Filter')) ? new TextDecoder().decode(ms.getContents()) : '';
  chk(/<pdfaid:part>2<\/pdfaid:part>/.test(mtxt) && /<pdfaid:conformance>B<\/pdfaid:conformance>/.test(mtxt), 'XMP metadata (not compressed) saying PDF/A-2b');
  const info = dictOf(look(ctx.trailerInfo.Info)), dec = (k) => { const v = look(info?.get(N(k))); return v?.decodeText?.() ?? ''; };
  const xmpOf = (re) => (re.exec(mtxt)?.[1] || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  chk(dec('Title') === xmpOf(/<dc:title><rdf:Alt><rdf:li xml:lang="x-default">([\s\S]*?)<\/rdf:li>/) && dec('Producer') === xmpOf(/<pdf:Producer>([\s\S]*?)<\/pdf:Producer>/) && dec('Author') === xmpOf(/<dc:creator><rdf:Seq><rdf:li>([\s\S]*?)<\/rdf:li>/), 'document properties and XMP agree');
  let fontsOk = true, nFonts = 0, cmyk = false, js = false, annOk = true;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const d = dictOf(obj); if (!d) continue;
    const type = nm(d.get(N('Type'))), sub = nm(d.get(N('Subtype')));
    if (type === 'Font' && sub !== 'Type3') {
      nFonts++;
      const fd = sub === 'Type0' ? dictOf(look(dictOf(look(look(d.get(N('DescendantFonts')))?.get?.(0)))?.get(N('FontDescriptor')))) : dictOf(look(d.get(N('FontDescriptor'))));
      if (!fd || !(fd.has(N('FontFile')) || fd.has(N('FontFile2')) || fd.has(N('FontFile3')))) fontsOk = false;
    }
    if (nm(d.get(N('S'))) === 'JavaScript' || d.has(N('JS'))) js = true;
    for (const [k, v] of d.entries()) { if (nm(v) === 'DeviceCMYK') cmyk = true; if (k.decodeText() === 'ColorSpace' && look(v) instanceof PDFArray && look(v).asArray().some(x => nm(x) === 'DeviceCMYK')) cmyk = true; }
    if (type === 'Annot' || (sub && d.has(N('Rect')) && d.has(N('P')))) {
      const st = sub; if (st === 'Popup') continue;
      const F = look(d.get(N('F'))), f = F instanceof PDFNumber ? F.asNumber() : 0;
      if (!(f & 4) || (f & (1 | 2 | 32 | 256))) annOk = false;
      if (st !== 'Link' && !dictOf(look(d.get(N('AP'))))?.has(N('N'))) annOk = false;
    }
  }
  chk(fontsOk, `every font embedded (${nFonts})`);
  chk(!cmyk, 'no CMYK colour without a CMYK output intent');
  chk(!js && !dictOf(look(cat.get(N('Names'))))?.has(N('JavaScript')), 'no JavaScript');
  chk(!dictOf(look(cat.get(N('Names'))))?.has(N('EmbeddedFiles')) && !cat.has(N('AF')), 'no attached files');
  chk(annOk, 'comments and links: printable, visible, with their own look');
  const af = dictOf(look(cat.get(N('AcroForm'))));
  chk(!af || (!af.has(N('XFA')) && nm(af.get(N('NeedAppearances'))) !== 'true' && String(look(af.get(N('NeedAppearances')))) !== 'true'), 'no XFA form, no NeedAppearances');
  return { list, failed };
}

// ---------- the Export sheet ----------
export function openPdfA(build, fontBytes) {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  openSheet('Save as PDF/A (archive)', (b) => {
    b.append(el('p', { class: 'hint', text: 'An archive copy (PDF/A-2b) that opens the same way for decades: every font embedded, an sRGB colour profile, archive metadata.' }));
    b.append(el('ul', { class: 'hint pdfa-list' }, ...['Comments and form fields are flattened into the page (they can no longer be edited).', 'Scripts, attached files and comments with no look of their own are taken out.', 'Fonts that were not embedded get their free twins (same widths).', 'Your open document is not changed.'].map(t => el('li', { text: t }))));
    const go = el('button', { type: 'button', class: 'btn primary', 'data-act': 'pdfa-make', text: 'Make PDF/A' });
    go.onclick = async () => {
      closeSheet(true);
      const r = await build({ flattenAnnots: true, flattenForms: true }); if (!r) return;
      busy('Making the PDF/A copy…');
      try {
        const first = S.pages.find(p => p.src), src = first && srcById(first.src);
        let meta = {}; try { meta = src ? (await src.pdf.getMetadata()).info || {} : {}; } catch { }
        const di = S.docInfo || { title: meta.Title || '', author: meta.Author || '', subject: meta.Subject || '', keywords: meta.Keywords || '' };
        const res = await toPdfA(r.bytes, { info: { ...di, title: di.title || baseName(S.fileName || 'document') }, fontBytes, onProgress: (m) => busy(m) });
        busy(null);
        const extra = [res.fonts.length ? `Fonts given their twins: ${res.fonts.join(', ')}.` : '', res.removed.length ? `Taken out: ${[...new Set(res.removed)].join(', ')}.` : ''].filter(Boolean).join(' ');
        const note = `${PDFA_NOTE} (${res.checks.list.length} checks passed). For a formal check, run it through veraPDF.${extra ? ' ' + extra : ''}`;
        await deliverFile(res.bytes, baseName(S.fileName || 'document') + ' (PDF-A).pdf', 'application/pdf', note);
        toast(note);
      } catch (e) {
        busy(null);
        if (e instanceof PdfAError) {
          openSheet('Not converted to PDF/A', (bb) => {
            bb.append(el('p', { class: 'hint', text: 'This document cannot be made a true PDF/A file here:' }), el('ul', { class: 'pdfa-why' }, ...e.reasons.map(t => el('li', { text: t }))));
            bb.append(el('button', { type: 'button', class: 'btn primary', text: 'OK', onclick: () => closeSheet() }));
          }, { compact: true, kind: 'pdfa-no' });
        } else { console.error(e); toast('The PDF/A copy could not be made: ' + (e.message || e), true); }
      }
    };
    b.append(el('div', { class: 'row save-actions' }, go, el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => closeSheet() })));
  }, { compact: true, kind: 'pdfa' });
}

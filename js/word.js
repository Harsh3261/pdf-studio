// Word ↔ PDF, on the device. A .docx is read (its XML, styles, theme fonts, numbering, tables, pictures, headers and
// footers) and laid out into real PDF pages with real, searchable text in the bundled fonts that match Word's
// (Calibri → Carlito, Cambria → Caladea, Arial → Arimo …). The other way, a PDF's lines are gathered into paragraphs
// (size, bold / italic, alignment, the font's name) and written as a .docx; pages that are pictures go in as pictures.
import { PL, fontkit, makeZip, pdfjsLib } from './lib.js?v=3.13.1';
import { identifyFont } from './fontid.js?v=3.13.1';
import { textRunsFor } from './save.js?v=3.13.1';

// ---------- zip ----------
export async function readZip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) throw new Error('it is protected with a password (or an old Office file under a new name). Open it in Word or Excel and save a copy without the password');
  let e = u8.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('this is not a Word (.docx) file');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const files = new Map(), dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const lnl = v.getUint16(off + 26, true), lxl = v.getUint16(off + 28, true), data = u8.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    files.set(name, async () => method === 0 ? data.slice() /* (a copy: a picture stored as it is was read from the start of the whole file, and left out) */ : method === 8 ? new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : null);
    p += 46 + nl + xl + cl;
  }
  return files;
}

// ---------- reading the .docx ----------
const kids = (n, name) => n ? [...n.children].filter(c => !name || c.localName === name) : [];
const kid = (n, name) => n ? [...n.children].find(c => c.localName === name) || null : null;
// children of a kind, also inside a content control (w:sdt), custom XML or an accepted insertion: Word wraps whole rows and cells in them
const WRAP = /^(sdt|sdtContent|customXml|smartTag|ins|moveTo)$/;
const deepKids = (n, name) => n ? [...n.children].flatMap(c => c.localName === name ? [c] : WRAP.test(c.localName) ? deepKids(c, name) : []) : [];
const attr = (n, name) => n ? (n.getAttribute('w:' + name) ?? n.getAttribute(name)) : null;
const val = (n) => attr(n, 'val');
const on = (n) => n != null && !/^(0|false|off|none)$/i.test(val(n) || 'true');
const tw = (x) => (x == null || x === '' ? null : +x / 20); // twips → pt

// letters of the Symbol and Wingdings fonts → the signs they show (Insert → Symbol writes them as F0xx; “m” there is µ)
const SYMF = (() => { const m = new Map(), put = (from, t) => [...t].forEach((c, i) => { if (c !== '\u0000') m.set(from + i, c); });
  put(0x20, ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧ∆ΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλµνοπθρστυϖωξψζ{|}∼'); put(0xA0, '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑'); return m; })();
const WINGF = new Map(Object.entries({ 0x6C: '●', 0x6E: '■', 0x6F: '□', 0x70: '❐', 0x71: '❑', 0x72: '❒', 0x75: '◆', 0x76: '❖', 0x77: '◆', 0x9F: '•', 0xA1: '○', 0xA7: '▪', 0xA8: '□', 0xB2: '◇', 0xD8: '➢', 0xDF: '←', 0xE0: '→', 0xE1: '↑', 0xE2: '↓', 0xE8: '➔', 0xF0: '⇨', 0xFB: '✗', 0xFC: '✓', 0xFD: '☒', 0xFE: '☑' }).map(([k, v]) => [+k, v]));
const symText = (font, t) => { const M = /^symbol/i.test(font || '') ? SYMF : /^wingdings$/i.test(font || '') ? WINGF : null; return M ? [...t].map(c => { const u = c.codePointAt(0), k = u >= 0xF000 && u <= 0xF0FF ? u - 0xF000 : u; return k > 0x20 ? M.get(k) ?? c : c; }).join('') : t; };

function runProps(rPr, base = {}) {
  const r = { ...base }; if (!rPr) return r;
  for (const c of rPr.children) {
    switch (c.localName) {
      case 'b': r.bold = on(c); break;
      case 'i': r.italic = on(c); break;
      case 'u': r.underline = val(c) !== 'none'; break;
      case 'strike': case 'dstrike': r.strike = on(c); break;
      case 'sz': r.size = +val(c) / 2; break;
      case 'color': { const v = val(c); if (v && v !== 'auto') r.color = '#' + v; break; }
      case 'highlight': { const v = val(c); r.highlight = v && v !== 'none' ? v : null; break; }
      case 'shd': { const f = attr(c, 'fill'); if (f && f !== 'auto') r.highlight = '#' + f; break; }
      case 'vertAlign': r.vert = val(c); break;
      case 'caps': case 'smallCaps': r.caps = on(c); break;
      case 'vanish': r.hidden = on(c); break;
      case 'rFonts': r.fontRaw = { ascii: attr(c, 'ascii'), hAnsi: attr(c, 'hAnsi'), asciiTheme: attr(c, 'asciiTheme') }; break;
      case 'rStyle': r.rStyle = val(c); break;
    }
  }
  return r;
}
function parProps(pPr, base = {}) {
  const p = { ...base }; if (!pPr) return p;
  for (const c of pPr.children) {
    switch (c.localName) {
      case 'jc': p.align = { both: 'justify', distribute: 'justify', start: 'left', end: 'right' }[val(c)] || val(c); break;
      case 'spacing': {
        if (attr(c, 'before') != null) p.before = tw(attr(c, 'before'));
        if (attr(c, 'after') != null) p.after = tw(attr(c, 'after'));
        if (attr(c, 'line') != null) { p.line = +attr(c, 'line'); p.lineRule = attr(c, 'lineRule') || 'auto'; }
        if (attr(c, 'beforeAutospacing') === '1') p.before = 14; if (attr(c, 'afterAutospacing') === '1') p.after = 14;
        break;
      }
      case 'ind': {
        const l = attr(c, 'left') ?? attr(c, 'start'), r = attr(c, 'right') ?? attr(c, 'end');
        if (l != null) p.left = tw(l); if (r != null) p.right = tw(r);
        if (attr(c, 'firstLine') != null) p.first = tw(attr(c, 'firstLine'));
        if (attr(c, 'hanging') != null) p.first = -tw(attr(c, 'hanging'));
        break;
      }
      case 'tabs': { const m = new Map((p.tabs || []).map(t => [t.pos, t])); for (const t of kids(c, 'tab')) { const pos = tw(attr(t, 'pos')), k = val(t); if (k === 'clear') m.delete(pos); else if (k !== 'bar' && k !== 'num') m.set(pos, { pos, k: { start: 'left', end: 'right' }[k] || k, dots: attr(t, 'leader') }); } p.tabs = [...m.values()].sort((a, b) => a.pos - b.pos); break; }
      case 'pStyle': p.style = val(c); break;
      case 'numPr': p.num = { id: val(kid(c, 'numId')), lvl: +(val(kid(c, 'ilvl')) || 0) }; break;
      case 'pageBreakBefore': p.pageBreak = on(c); break;
      case 'bidi': p.bidi = on(c); break;
      case 'contextualSpacing': p.contextual = on(c); break;
      case 'shd': { const f = attr(c, 'fill'); if (f && f !== 'auto') p.shade = '#' + f; break; }
      case 'pBdr': { const b = {}; for (const k of c.children) { const v = val(k); if (v && !/^(nil|none)$/.test(v)) b[k.localName] = { w: Math.max(0.5, (+attr(k, 'sz') || 4) / 8), color: attr(k, 'color') && attr(k, 'color') !== 'auto' ? '#' + attr(k, 'color') : '#000000', space: +(attr(k, 'space') || 1) }; } p.border = b; break; }
      case 'rPr': break;
    }
  }
  return p;
}

async function readDocx(bytes) {
  const z = await readZip(bytes), dp = new DOMParser();
  const xml = async (name) => { const g = z.get(name); if (!g) return null; const d = dp.parseFromString(new TextDecoder().decode(await g()), 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
  const top = await xml('_rels/.rels'), main = (top ? [...top.getElementsByTagName('Relationship')].find(r => /\/officeDocument$/.test(r.getAttribute('Type') || ''))?.getAttribute('Target') : null)?.replace(/^\//, '') || 'word/document.xml'; // (Word online saves it as word/document2.xml)
  const doc = await xml(main); if (!doc) throw new Error('the file has no Word document inside (word/document.xml)');
  const rels = async (part) => { const d = await xml(part.replace(/([^/]+)$/, '_rels/$1.rels')); const m = new Map(); if (d) for (const r of d.getElementsByTagName('Relationship')) m.set(r.getAttribute('Id'), { target: r.getAttribute('Target'), mode: r.getAttribute('TargetMode') }); return m; };
  // theme fonts (Calibri / Aptos …)
  const theme = await xml('word/theme/theme1.xml'), tf = { major: 'Calibri Light', minor: 'Calibri' };
  if (theme) for (const k of ['major', 'minor']) { const f = theme.getElementsByTagNameNS('*', k + 'Font')[0]; const l = f && kid(f, 'latin'); if (l?.getAttribute('typeface')) tf[k] = l.getAttribute('typeface'); }
  // styles
  const st = await xml('word/styles.xml'), styles = new Map();
  let defR = { size: 10, font: tf.minor }, defP = { after: 0, line: 240, lineRule: 'auto' };
  if (st) {
    const dd = st.getElementsByTagNameNS('*', 'docDefaults')[0];
    if (dd) { defR = runProps(dd.getElementsByTagNameNS('*', 'rPr')[0], defR); defP = parProps(dd.getElementsByTagNameNS('*', 'pPr')[0], defP); }
    for (const s of st.getElementsByTagNameNS('*', 'style')) styles.set(attr(s, 'styleId'), { type: attr(s, 'type'), based: val(kid(s, 'basedOn')), name: val(kid(s, 'name')), r: kid(s, 'rPr'), p: kid(s, 'pPr'), el: s, def: attr(s, 'default') === '1', tbl: kid(s, 'tblPr') });
  }
  const defPStyle = [...styles.entries()].find(([, s]) => s.type === 'paragraph' && s.def)?.[0];
  const sCache = new Map();
  const styleOf = (id, depth = 0) => {
    if (!id || depth > 20 || !styles.has(id)) return { r: {}, p: {} };
    if (sCache.has(id)) return sCache.get(id);
    const s = styles.get(id), b = styleOf(s.based, depth + 1);
    const out = { r: runProps(s.r, b.r), p: parProps(s.p, b.p), name: s.name, tbl: s.tbl || b.tbl };
    sCache.set(id, out); return out;
  };
  // numbering
  const nd = await xml('word/numbering.xml'), abs = new Map(), nums = new Map(), starts = new Map();
  if (nd) {
    for (const a of nd.getElementsByTagNameNS('*', 'abstractNum')) {
      const lv = new Map();
      for (const l of kids(a, 'lvl')) lv.set(+attr(l, 'ilvl'), { fmt: val(kid(l, 'numFmt')) || 'decimal', text: val(kid(l, 'lvlText')) ?? '%1.', start: +(val(kid(l, 'start')) || 1), p: parProps(kid(l, 'pPr')), r: runProps(kid(l, 'rPr')) });
      abs.set(attr(a, 'abstractNumId'), lv);
    }
    for (const nmb of nd.getElementsByTagNameNS('*', 'num')) { nums.set(attr(nmb, 'numId'), val(kid(nmb, 'abstractNumId'))); const o = new Map(); for (const l of kids(nmb, 'lvlOverride')) { const v = val(kid(l, 'startOverride')); if (v != null) o.set(+attr(l, 'ilvl'), +v); } if (o.size) starts.set(attr(nmb, 'numId'), o); }
  }
  return { notes: [], styles, z, doc, main, rels, xml, tf, defR, defP, styleOf, defPStyle, abs, nums, starts };
}

// body XML → blocks: {kind:'p', props, items:[{t, r}|{img}|{br:'line'|'page'}|{tab}|{field}]} | {kind:'tbl', …} | {kind:'pagebreak'}
async function blocksOf(D, container, relMap, partPath, tblP = null, tblR = null) {
  const out = [];
  const imgOf = async (rid, cx, cy) => {
    const rel = relMap.get(rid); if (!rel || rel.mode === 'External') return null;
    const path = new URL(rel.target, 'http://x/' + partPath).pathname.slice(1);
    const g = D.z.get(path); if (!g) return null;
    const bytes = await g(); const png = bytes[0] === 0x89 && bytes[1] === 0x50, jpg = bytes[0] === 0xFF && bytes[1] === 0xD8;
    return { bytes, kind: png ? 'png' : jpg ? 'jpg' : 'other', w: cx / 12700, h: cy / 12700, name: path };
  };
  const hid = (fld) => !!fld.st?.some(f => f.code || f.skip);
  const walkRuns = async (node, p, items, rBase, fld) => {
    for (const c of node.children) {
      const ln = c.localName;
      if (ln === 'r') {
        const rs = runProps(kid(c, 'rPr'), rBase);
        const r = rs.rStyle ? runProps(kid(c, 'rPr'), { ...rBase, ...D.styleOf(rs.rStyle).r }) : rs;
        for (const k of c.children) {
          switch (k.localName) {
            case 't': if (!hid(fld)) items.push({ t: symText(r.fontRaw?.ascii, k.textContent), r }); break;
            case 'tab': if (!hid(fld)) items.push({ tab: true, r }); break;
            case 'ptab': if (!hid(fld)) items.push({ tab: true, to: attr(k, 'alignment') || 'left', dots: attr(k, 'leader'), r }); break; // (the head line of Word's own templates: to the middle, to the right margin)
            case 'br': if (!hid(fld)) items.push({ br: /^(page|column)$/.test(attr(k, 'type') || '') ? attr(k, 'type') : 'line', r }); break;
            case 'cr': items.push({ br: 'line', r }); break;
            case 'noBreakHyphen': items.push({ t: '‑', r }); break;
            case 'softHyphen': break;
            case 'footnoteReference': case 'endnoteReference': { const kind = k.localName.slice(0, -9), id = attr(k, 'id'); let n = D.notes.find(x => x.kind === kind && x.id === id); if (!n) { const c = D.notes.filter(x => x.kind === kind).length + 1; D.notes.push(n = { kind, id, mark: kind === 'footnote' ? String(c) : roman(c) }); } items.push({ t: n.mark, r: { ...r, vert: 'superscript' } }); break; }
            case 'footnoteRef': case 'endnoteRef': if (D.mark) items.push({ t: D.mark, r }); break;
            case 'sym': { const ch = parseInt(attr(k, 'char') || '', 16); if (ch) items.push({ t: symText(attr(k, 'font'), String.fromCharCode(ch)), r }); break; }
            case 'fldChar': { // (a field may stand inside another's code: { IF { PAGE } = 1 … } – one state each)
              const t = attr(k, 'fldCharType'), st = fld.st ??= [];
              if (t === 'begin') { const box = kid(kid(k, 'ffData'), 'checkBox'); if (box && !hid(fld)) items.push({ t: on(kid(box, 'checked') || kid(box, 'default')) ? '☒' : '☐', r }); st.push({ instr: '', code: true }); }
              else if (t === 'separate' && st.length) { const f = st.at(-1); f.code = false; const m = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i.exec(f.instr); if (m) { if (!hid(fld)) items.push({ field: m[1].toUpperCase() === 'PAGE' ? 'PAGE' : 'NUMPAGES', r }); f.skip = true; } }
              else if (t === 'end') st.pop(); break; }
            case 'instrText': if (fld.st?.length) fld.st.at(-1).instr += k.textContent; break;
            case 'drawing': {
              const ext = k.getElementsByTagNameNS('*', 'extent')[0], blip = k.getElementsByTagNameNS('*', 'blip')[0];
              const rid = blip && (blip.getAttribute('r:embed') || blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed'));
              if (ext && rid) { const im = await imgOf(rid, +ext.getAttribute('cx'), +ext.getAttribute('cy')); if (im) items.push({ img: im, r }); }
              break;
            }
            case 'pict': case 'object': {
              const id = k.getElementsByTagNameNS('*', 'imagedata')[0], sh = k.getElementsByTagNameNS('*', 'shape')[0];
              const rid = id && (id.getAttribute('r:id') || id.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
              if (rid) { const sty = sh?.getAttribute('style') || ''; const w = parseFloat(/width:([\d.]+)pt/.exec(sty)?.[1] || '100'), h = parseFloat(/height:([\d.]+)pt/.exec(sty)?.[1] || '100'); const im = await imgOf(rid, w * 12700, h * 12700); if (im) items.push({ img: im, r }); }
              break;
            }
          }
        }
      } else if (ln === 'fldSimple') {
        const m = /^\s*(PAGE|NUMPAGES)\b/i.exec(attr(c, 'instr') || '');
        if (m) items.push({ field: m[1].toUpperCase(), r: rBase }); else await walkRuns(c, p, items, rBase, fld);
      } else if (['hyperlink', 'ins', 'smartTag', 'customXml', 'sdtContent', 'moveTo', 'bdo', 'dir'].includes(ln)) {
        const from = items.length; await walkRuns(c, p, items, rBase, fld);
        const link = ln === 'hyperlink' && relMap.get(c.getAttribute('r:id') || c.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')); if (link?.mode === 'External') for (const it of items.slice(from)) it.href = link.target;
      }
      else if (ln === 'sdt') await walkRuns(kid(c, 'sdtContent') || c, p, items, rBase, fld);
    }
  };
  for (const c of container.children) {
    const ln = c.localName;
    if (ln === 'p') {
      const pPr = kid(c, 'pPr'), sid = val(kid(pPr, 'pStyle')) || D.defPStyle, S0 = D.styleOf(sid);
      const props = parProps(pPr, { ...D.defP, ...(tblP || {}), ...(sid && sid !== D.defPStyle ? S0.p : tblP ? {} : S0.p) });
      const rBase = runProps(kid(pPr, 'rPr') && null, { ...D.defR, ...(tblR || {}), ...S0.r }); // paragraph mark props do not style the text
      const items = []; await walkRuns(c, props, items, rBase, {});
      if (props.pageBreak) out.push({ kind: 'pagebreak' });
      out.push({ kind: 'p', props, items, styleName: S0.name || '' });
      // the words of a text box: under the paragraph it hangs on (they were left out)
      for (const tx of c.getElementsByTagNameNS('*', 'txbxContent')) { let up = tx.parentNode, in2 = false; for (; up && up !== c; up = up.parentNode) if (up.localName === 'Fallback' || up.localName === 'txbxContent') in2 = true; if (!in2) { out.push(...await blocksOf(D, tx, relMap, partPath)); D.boxed = true; } }
      if (kid(pPr, 'sectPr')) out.push({ kind: 'sect', el: kid(pPr, 'sectPr') });
    } else if (ln === 'tbl') {
      const tblPr = kid(c, 'tblPr'), tsid = val(kid(tblPr, 'tblStyle')), TS = D.styleOf(tsid);
      const grid = kids(kid(c, 'tblGrid'), 'gridCol').map(g => tw(attr(g, 'w')) || 0);
      const bordersOf = (n) => { if (!n) return null; const b = {}; for (const k of n.children) { const v = val(k); b[k.localName] = v && !/^(nil|none)$/.test(v) ? Math.max(0.5, (+attr(k, 'sz') || 4) / 8) : 0; } return b; };
      const tb = bordersOf(kid(tblPr, 'tblBorders')) || bordersOf(TS.tbl && kid(TS.tbl, 'tblBorders')) || (/grid/i.test(TS.name || tsid || '') ? { top: .5, bottom: .5, left: .5, right: .5, insideH: .5, insideV: .5 } : {});
      const rows = [], look = kid(tblPr, 'tblLook'), hex = parseInt(val(look) || '04A0', 16), lk = (name, bit) => { const v = attr(look, name); return v != null ? /^(1|true|on)$/.test(v) : !!(hex & bit); };
      // the table style's own look for the head row, the first column, every other row
      const cond = (type) => { for (let id = tsid, n = 0; id && n < 20; n++) { const st = D.styles.get(id), q = st && kids(st.el, 'tblStylePr').find(x => attr(x, 'type') === type); if (q) { const f = attr(kid(kid(q, 'tcPr'), 'shd'), 'fill'); return { shade: f && f !== 'auto' ? '#' + f : null, r: runProps(kid(q, 'rPr')) }; } id = st?.based; } return null; };
      const whole = (() => { for (let id = tsid, n = 0; id && n < 20; n++) { const st = D.styles.get(id), f = attr(kid(kid(st?.el, 'tcPr'), 'shd'), 'fill'); if (f && f !== 'auto') return '#' + f; id = st?.based; } return null; })();
      const C1 = lk('firstRow', 0x20) && cond('firstRow'), CL = lk('lastRow', 0x40) && cond('lastRow'), CF = lk('firstColumn', 0x80) && cond('firstCol'), B1 = !(attr(look, 'noHBand') != null ? /^(1|true|on)$/.test(attr(look, 'noHBand')) : hex & 0x200) && cond('band1Horz'), B2 = B1 && cond('band2Horz');
      const allRows = deepKids(c, 'tr');
      for (const tr of deepKids(c, 'tr')) {
        if (kid(kid(tr, 'trPr'), 'del')) continue; // (a row struck out with tracked changes)
        const cells = [], ri = rows.length, band = (ri - (C1 ? 1 : 0)) % 2 === 0 ? B1 : B2; let ci = 0;
        for (const tc of deepKids(tr, 'tc')) {
          const L = [ci++ === 0 && CF, ri === 0 && C1, ri === allRows.length - 1 && CL].filter(Boolean), sty = [band, ...L].filter(Boolean), sR = Object.assign({}, TS.r, ...sty.map(q => q.r)), sF = sty.reduce((f, q) => q.shade || f, whole);
          const tcPr = kid(tc, 'tcPr'), span = +(val(kid(tcPr, 'gridSpan')) || 1), vm = kid(tcPr, 'vMerge');
          const shd = attr(kid(tcPr, 'shd'), 'fill');
          cells.push({ span, vmerge: vm ? (val(vm) === 'restart' ? 'start' : 'cont') : null, shade: shd && shd !== 'auto' ? '#' + shd : shd ? null : sF, wt: attr(kid(tcPr, 'tcW'), 'type') === 'dxa' ? tw(attr(kid(tcPr, 'tcW'), 'w')) : 0, borders: bordersOf(kid(tcPr, 'tcBorders')), blocks: await blocksOf(D, tc, relMap, partPath, { ...D.styleOf(D.defPStyle).p, ...TS.p }, sR) });
        }
        const trH = kid(kid(tr, 'trPr'), 'trHeight');
        rows.push({ cells, minH: trH ? tw(attr(trH, 'val')) : 0, header: on(kid(kid(tr, 'trPr'), 'tblHeader')), skip: +(val(kid(kid(tr, 'trPr'), 'gridBefore')) || 0) });
      }
      const jc = val(kid(tblPr, 'jc'));
      const marOf = (n) => { const m = kid(n, 'tblCellMar'); if (!m) return null; const g = (k) => tw(attr(kid(m, k), 'w')); return { l: g('left') ?? g('start'), r: g('right') ?? g('end'), t: g('top'), b: g('bottom') }; };
      const mar = marOf(tblPr) || (TS.tbl && marOf(TS.tbl)) || {};
      out.push({ kind: 'tbl', grid, rows, borders: tb, mar: { l: mar.l ?? 5.4, r: mar.r ?? 5.4, t: mar.t ?? 0, b: mar.b ?? 0 }, align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left', indent: tw(attr(kid(tblPr, 'tblInd'), 'w')) || 0 });
    } else if (WRAP.test(ln)) out.push(...await blocksOf(D, ln === 'sdt' ? kid(c, 'sdtContent') || c : c, relMap, partPath, tblP));
  }
  return out;
}

// ---------- layout ----------
const fontCache = new Map();
function famFor(D, r) {
  const raw = r.fontRaw;
  let name = raw?.ascii || raw?.hAnsi || (raw?.asciiTheme ? (/major/i.test(raw.asciiTheme) ? D.tf.major : D.tf.minor) : null) || D.defR.fontName || D.tf.minor;
  if (!fontCache.has(name)) fontCache.set(name, identifyFont(name, {}, ''));
  return { family: fontCache.get(name).family, name };
}
const HL = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' };
const roman = (n) => { const m = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, t] of m) while (n >= v) { s += t; n -= v; } return s; };
const alpha = (n) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } return s; };
function fmtNum(fmt, n) {
  switch (fmt) { case 'lowerLetter': return alpha(n); case 'upperLetter': return alpha(n).toUpperCase(); case 'lowerRoman': return roman(n); case 'upperRoman': return roman(n).toUpperCase(); case 'bullet': return '•'; case 'none': return ''; default: return String(n); }
}

class Layout {
  constructor(doc, D, cache, warn) { this.doc = doc; this.D = D; this.cache = cache; this.warn = warn; this.counters = new Map(); this.begun = new Set(); this.digits = 2; this.images = new Map(); }
  async measure(text, st) { if (!text) return 0; let w = 0; for (const r of await textRunsFor(this.doc, this.cache, st, text)) w += r.font.widthOfTextAtSize(r.text, st.size); return w; }
  styleOf(r) { const f = famFor(this.D, r); const sz = (r.size || 11) * (r.vert && r.vert !== 'baseline' ? 0.65 : 1); return { family: f.family, bold: !!r.bold, italic: !!r.italic, size: sz, color: r.color || '#000000', underline: !!r.underline, strike: !!r.strike, highlight: r.highlight ? HL[r.highlight] || r.highlight : null, rise: r.vert === 'superscript' ? (r.size || 11) * 0.33 : r.vert === 'subscript' ? -(r.size || 11) * 0.14 : 0, caps: !!r.caps }; }
  marker(p) {
    const num = p.props.num; if (!num || num.id === '0') return null;
    const lv = this.D.abs.get(this.D.nums.get(num.id))?.get(num.lvl); if (!lv) return null;
    const key = this.D.nums.get(num.id), c = this.counters.get(key) || [], from = this.D.starts.get(num.id); // (Word counts per list definition: a list taken up again under another number goes on, unless told to start anew)
    if (from && !this.begun.has(num.id)) { this.begun.add(num.id); for (const [l, v] of from) { c[l] = v - 1; if (l < num.lvl) c[l] = v; } }
    c[num.lvl] = (c[num.lvl] ?? lv.start - 1) + 1; c.length = num.lvl + 1; this.counters.set(key, c);
    let text = lv.text.replace(/%(\d)/g, (_, d) => { const L = this.D.abs.get(this.D.nums.get(num.id))?.get(+d - 1); return fmtNum(+d - 1 === num.lvl ? lv.fmt : L?.fmt || 'decimal', c[+d - 1] ?? L?.start ?? 1); });
    if (lv.fmt === 'bullet') text = /[·]/.test(lv.text) || !lv.text.trim() ? '•' : /[o]/.test(lv.text) ? '◦' : lv.text.replace(/[-]/g, '•');
    return { text, p: lv.p, r: lv.r };
  }
  // a paragraph → line boxes of width W: [{h, ops, gapBefore, gapAfter}]
  async para(p, W, ctx = {}) {
    const P = p.props, mk = this.marker(p);
    const ind = { left: P.left ?? mk?.p?.left ?? 0, right: P.right ?? 0, first: P.first ?? mk?.p?.first ?? 0 };
    // words: tokens split after spaces, keeping each run's style
    const toks = [];
    if (mk && mk.text) { const st = this.styleOf({ ...(p.items.find(i => i.r)?.r || this.D.defR), ...mk.r }); toks.push({ marker: true, t: mk.text, st, w: await this.measure(mk.text, st) }, { tab: true, st, w: 0, afterMarker: true }); }
    for (const it of p.items) {
      const r = it.r || this.D.defR; if (r.hidden) continue;
      const st = this.styleOf(r);
      if (it.t != null) { const t = st.caps ? it.t.toUpperCase() : it.t; for (const piece of t.match(/[^\s]+\s*|\s+/g) || []) toks.push({ t: piece, st, href: it.href, w: await this.measure(piece, st) }); }
      else if (it.tab) toks.push({ tab: true, to: it.to, dots: it.dots, st, w: 0 });
      else if (it.br) toks.push({ br: it.br, st, w: 0 });
      else if (it.field) { const t = it.field === 'PAGE' ? '{PAGE}' : '{PAGES}'; toks.push({ t, field: it.field, st, w: await this.measure('9'.repeat(this.digits), st) }); }
      else if (it.img) toks.push({ img: it.img, st, w: it.img.w, h: it.img.h });
    }
    const lines = []; let cur = [], x = 0, first = true, far = 0; // (far: a right tab stop beyond the margin – what follows it still belongs to the line)
    const avail = () => W - ind.left - ind.right - (first ? ind.first : 0);
    const flush = (brk) => { lines.push({ toks: cur, first, brk }); cur = []; x = 0; first = false; far = 0; };
    for (const [ti, tk] of toks.entries()) {
      if (tk.br) { flush(tk.br); continue; }
      if (tk.img) { const s = Math.min(1, avail() / tk.w); tk.w *= s; tk.h *= s; }
      if (tk.tab) { // the paragraph's own stops (left, right, middle, at the decimal point; dots up to them), then every ½ inch; after a list number: the text indent
        const lead = ind.left + (first ? ind.first : 0), here = lead + x, own = tk.to ? { pos: tk.to === 'right' ? W : tk.to === 'center' ? W / 2 : 0, k: tk.to, dots: tk.dots } : (P.tabs || []).find(t => t.pos > here + 0.5);
        if (tk.afterMarker && here < ind.left - 1 && !(own && own.pos < ind.left)) tk.w = Math.max(3, ind.left - here);
        else if (own) {
          let after = 0, point = null; if (own.k !== 'left') for (let q = ti + 1; q < toks.length && !toks[q].tab && !toks[q].br; q++) { const n = toks[q]; if (point === null && n.t) { const d = n.t.search(/[.,](?=\d)/); if (d >= 0) point = after + await this.measure(n.t.slice(0, d), n.st); } after += n.w; }
          const back = own.k === 'right' ? after : own.k === 'center' ? after / 2 : own.k === 'decimal' ? point ?? after : 0;
          tk.w = Math.max(own.k === 'left' ? 1 : 0, own.pos - back - here); far = Math.max(far, own.pos - lead + 0.5); tk.leader = /dot|middleDot/i.test(own.dots || '') ? '.' : /hyphen/i.test(own.dots || '') ? '-' : /underscore|heavy/i.test(own.dots || '') ? '_' : '';
        } else tk.w = Math.max(tk.afterMarker ? 3 : 1, Math.ceil((here + 0.01) / 36) * 36 - here);
      }
      if (cur.length && !tk.tab && x + (await this.trimW(tk)) > Math.max(avail(), far)) flush(null); // the word does not fit: next line
      if (!cur.length && tk.t && tk.w > avail() && tk.t.trim().length > 1) {
        let s = ''; for (const ch of tk.t) { const w2 = await this.measure(s + ch, tk.st); if (w2 > avail() && s) { cur.push({ ...tk, t: s, w: await this.measure(s, tk.st) }); flush(null); s = ''; } s += ch; }
        tk.t = s; tk.w = await this.measure(s, tk.st);
      }
      cur.push(tk); x += tk.w;
    }
    if (cur.length || !lines.length) flush('end');
    // lines → boxes
    const out = [];
    const maxSz = (L) => Math.max(...L.toks.filter(t => !t.img).map(t => t.st.size), (this.styleOf(p.items.find(i => i.r)?.r || this.D.defR)).size);
    for (const [li, L] of lines.entries()) {
      const sz = maxSz(L), imgH = Math.max(0, ...L.toks.filter(t => t.img).map(t => t.h));
      let lh = sz * 1.17; if (P.lineRule === 'auto' && P.line) lh *= P.line / 240; else if (P.lineRule === 'exact' && P.line) lh = P.line / 20; else if (P.lineRule === 'atLeast' && P.line) lh = Math.max(lh, P.line / 20);
      const asc = Math.max(sz * 0.905 + (lh - sz * 1.17) * (P.lineRule === 'auto' ? 0 : 0.5), imgH); const h = Math.max(lh, imgH + sz * 0.25);
      // trailing spaces don't count for alignment
      const toks = L.toks; let used = 0; for (const t of toks) used += t.w; const last = toks[toks.length - 1];
      if (last?.t) used -= last.w - (await this.measure(last.t.trimEnd(), last.st));
      const lead = ind.left + (L.first ? ind.first : 0), room = W - ind.right - lead;
      let x0 = lead, extra = 0;
      if (P.align === 'center') x0 += Math.max(0, (room - used) / 2); else if (P.align === 'right') x0 += Math.max(0, room - used);
      else if (P.align === 'justify' && !L.brk) { const gaps = toks.slice(0, -1).filter(t => t.t && /\s$/.test(t.t)).length; if (gaps) extra = Math.max(0, (room - used) / gaps); }
      // Arabic, Hebrew: the words of a line run from right to left, numbers and Latin words among them from left to right
      const RT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
      if (P.bidi || toks.some(t => t.t && RT.test(t.t))) {
        const dir = toks.map(t => t.t ? RT.test(t.t) ? 'R' : /[\p{L}\p{N}]/u.test(t.t) ? 'L' : null : null), base = P.bidi ?? dir.find(d => d) === 'R' ? 'R' : 'L'; dir.forEach((d, k) => { if (!d) dir[k] = dir[k - 1] || base; });
        const runs = []; toks.forEach((t, k) => { const r = runs.at(-1); r && r.d === dir[k] ? r.ts.push(t) : runs.push({ d: dir[k], ts: [t] }); }); for (const r of runs) if (r.d === 'R') r.ts.reverse();
        if (base === 'R') { runs.reverse(); if (!P.align || P.align === 'left' || P.align === 'justify' && L.brk) x0 = lead + Math.max(0, room - used); }
        toks.splice(0, toks.length, ...runs.flatMap(r => r.ts)); for (const t of toks) if (t.t && RT.test(t.t) && /\s$/.test(t.t)) t.lead = t.w - await this.measure(t.t.trimEnd(), t.st); // (the space after a word stands on its left)
      }
      const ops = []; let xx = x0;
      if (mk && L.first && toks[0]?.marker) { /* the number hangs in the indent */ }
      for (const t of toks) {
        if (t.img) ops.push({ img: t.img, x: xx, y: asc - t.h, w: t.w, h: t.h });
        else if (t.leader && t.w > 8) { const one = await this.measure(t.leader, t.st), n = Math.floor((t.w - 4) / one); if (n > 0) ops.push({ text: t.leader.repeat(n), x: xx + t.w - 2 - n * one, y: asc, st: { ...t.st, underline: false, strike: false, highlight: null }, w: n * one }); }
        else if (t.t) { const tt = t.t; ops.push({ text: tt, field: t.field, href: t.href, x: xx + (t.lead || 0), y: asc - t.st.rise, st: t.st, w: t.w }); }
        xx += t.w + (t.t && /\s$/.test(t.t) && t !== last ? extra : 0);
      }
      out.push({ h, ops, page: L.brk === 'page', col: L.brk === 'column', shade: P.shade, W });
    }
    const before = ctx.prevStyle && P.contextual && ctx.prevStyle === p.props.style ? 0 : (P.before || 0), after = P.contextual && ctx.nextStyle === p.props.style ? 0 : (P.after || 0);
    if (out.length) {
      out[0].gapBefore = before; out[out.length - 1].gapAfter = after;
      const bd = P.border || {};
      for (const [k, x] of [['left', ind.left - (bd.left?.space || 0)], ['right', W - ind.right + (bd.right?.space || 0)]]) if (bd[k]) for (const o of out) o.ops.push({ line: [x, 0, x, o.h], w: bd[k].w, color: bd[k].color });
      if (bd.top) out[0].ops.push({ line: [ind.left, -bd.top.space, W - ind.right, -bd.top.space], w: bd.top.w, color: bd.top.color });
      if (bd.bottom) { const L = out[out.length - 1]; L.ops.push({ line: [ind.left, L.h + bd.bottom.space, W - ind.right, L.h + bd.bottom.space], w: bd.bottom.w, color: bd.bottom.color }); L.gapAfter += bd.bottom.space + bd.bottom.w; }
    }
    return out;
  }
  async trimW(tk) { return tk.t ? this.measure(tk.t.trimEnd(), tk.st) : tk.w; }
  // blocks → boxes (lines and table rows) for a column of width W
  async flow(blocks, W) {
    const out = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind === 'pagebreak') { out.push({ h: 0, ops: [], page: true }); continue; }
      if (b.kind === 'p') out.push(...await this.para(b, W, { prevStyle: blocks[i - 1]?.props?.style, nextStyle: blocks[i + 1]?.props?.style }));
      if (b.kind === 'tbl') out.push(...await this.table(b, W));
    }
    return out;
  }
  async table(t, W) {
    let cols = t.grid.length ? t.grid.slice() : [];
    // no grid, or one that says nothing (some programs write 0 or a token width): the widths the cells ask for
    const need = Math.max(...t.rows.map(r => r.skip + r.cells.reduce((a, c) => a + c.span, 0)), 1), asked = t.rows.find(r => !r.skip && r.cells.length === need && r.cells.every(c => c.wt > 0));
    if (cols.length < need || cols.reduce((a, b) => a + b, 0) < need * 12) cols = asked ? asked.cells.map(c => c.wt) : Array(need).fill(W / need);
    const tot = cols.reduce((a, b) => a + b, 0) || W; if (tot > W) cols = cols.map(c => c * W / tot);
    const tw2 = cols.reduce((a, b) => a + b, 0), x0 = t.align === 'center' ? (W - tw2) / 2 : t.align === 'right' ? W - tw2 : Math.max(0, Math.min(t.indent, W - tw2));
    const B = t.borders || {}, M = t.mar || { l: 5.4, r: 5.4, t: 0, b: 0 }, out = [], laid = [];
    for (const row of t.rows) {
      let gi = row.skip; const cells = [];
      for (const c of row.cells) {
        const w = cols.slice(gi, gi + c.span).reduce((a, b) => a + b, 0), x = x0 + cols.slice(0, gi).reduce((a, b) => a + b, 0);
        const boxes = c.vmerge === 'cont' ? [] : await this.flow(c.blocks, Math.max(10, w - M.l - M.r));
        let h = 0; for (const bx of boxes) h += (bx.gapBefore || 0) + bx.h + (bx.gapAfter || 0);
        cells.push({ c, x, w, gi, boxes, h }); gi += c.span;
      }
      laid.push(cells);
    }
    // a cell merged downwards needs its room over all its rows, not in the first one alone (not for one longer than half a page: it could run off it)
    const goesOn = (ri, cl) => { let n = 1; while (laid[ri + n]?.some(q => q.gi === cl.gi && q.c.vmerge === 'cont')) n++; return n; };
    const rhs = laid.map((cells, ri) => Math.max(t.rows[ri].minH || 0, ...cells.map(cl => (cl.over = cl.c.vmerge === 'start' && cl.h < 330 ? goesOn(ri, cl) : 1) > 1 ? 0 : cl.h + M.t + M.b + 1), 12));
    laid.forEach((cells, ri) => { for (const cl of cells) if (cl.over > 1) { const have = rhs.slice(ri, ri + cl.over).reduce((a, b) => a + b, 0), want = cl.h + M.t + M.b + 1; if (want > have) rhs[ri + cl.over - 1] += want - have; } });
    const paint = (cells, rh, ri, cut0, cut1) => {
      const ops = [], words = [];
      for (const { c, x, w, boxes } of cells) {
        if (c.shade) ops.push({ rect: [x, 0, w, rh], fill: c.shade });
        let y = M.t + 0.5;
        for (const bx of boxes) { y += bx.gapBefore || 0; const dx = x + M.l; if (bx.shade) words.push({ rect: [dx, y, w - M.l - M.r, bx.h], fill: bx.shade }); for (const o of bx.ops) words.push(o.line ? { ...o, line: [o.line[0] + dx, o.line[1] + y, o.line[2] + dx, o.line[3] + y] } : o.rect ? { ...o, rect: [o.rect[0] + dx, o.rect[1] + y, o.rect[2], o.rect[3]] } : { ...o, x: o.x + dx, y: o.y + y }); y += bx.h + (bx.gapAfter || 0); }
        const cb = c.borders || {}, bw = (k, d) => (cb[k] ?? d) || 0;
        const top = bw('top', ri === 0 ? B.top : B.insideH), bot = bw('bottom', ri === t.rows.length - 1 ? B.bottom : B.insideH);
        const lft = bw('left', x <= x0 + 0.1 ? B.left ?? B.start : B.insideV), rgt = bw('right', x + w >= x0 + tw2 - 0.1 ? B.right ?? B.end : B.insideV);
        if (top && c.vmerge !== 'cont' || cut0 && top) ops.push({ line: [x, 0, x + w, 0], w: top });
        if (bot && (cut1 || c.vmerge !== 'start' && !(c.vmerge === 'cont' && laid[ri + 1]?.some(n => n.x === x && n.c.vmerge === 'cont')))) ops.push({ line: [x, rh, x + w, rh], w: bot });
        if (lft) ops.push({ line: [x, 0, x, rh], w: lft });
        if (rgt) ops.push({ line: [x + w, 0, x + w, rh], w: rgt });
      }
      return [ops, words];
    };
    // a row taller than what is left of a page can be cut between two of its lines (what did not fit was written past the foot of the page, and lost)
    const mk = (cells, rh, ri, cut0 = false, cut1 = false) => {
      const [ops, words] = paint(cells, rh, ri, cut0, cut1), b = { h: rh, ops: [...ops, ...words], row: true, under: ops, words };
      b.split = (room) => {
        const a = [], z = []; let got = false;
        for (const cl of cells) { let y = M.t + 0.5, n = 0; for (const bx of cl.boxes) { const e = y + (bx.gapBefore || 0) + bx.h; if (e > room - M.b) break; y = e + (bx.gapAfter || 0); n++; } if (n) got = true; const rest = cl.boxes.slice(n); a.push({ ...cl, boxes: cl.boxes.slice(0, n) }); z.push({ ...cl, boxes: rest, h: rest.reduce((q, bx) => q + (bx.gapBefore || 0) + bx.h + (bx.gapAfter || 0), 0) }); }
        if (!got) return null;
        return [mk(a, room, ri, cut0, true), mk(z, Math.max(12, ...z.map(cl => cl.h + M.t + M.b + 1)), ri, true, cut1)];
      };
      return b;
    };
    let heads = 0; while (heads < t.rows.length - 1 && t.rows[heads].header) heads++;
    laid.forEach((cells, ri) => out.push(mk(cells, rhs[ri], ri)));
    if (heads) for (const b of out.slice(heads)) b.heads = out.slice(0, heads); // (the head rows stand again at the top of each page)
    if (out.length) out[out.length - 1].gapAfter = 6;
    return out;
  }
}

// ---------- drawing ----------
const rgbOf = (hex) => { const h = (hex || '#000000').replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16) || 0; return PL.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
async function drawOps(L, page, ops, ox, oy, info) {
  const { doc, cache } = L;
  for (const o of ops) {
    if (o.rect) page.drawRectangle({ x: ox + o.rect[0], y: oy - o.rect[1] - o.rect[3], width: o.rect[2], height: o.rect[3], color: rgbOf(o.fill) });
    else if (o.line) page.drawLine({ start: { x: ox + o.line[0], y: oy - o.line[1] }, end: { x: ox + o.line[2], y: oy - o.line[3] }, thickness: o.w, color: rgbOf(o.color || '#000000') });
    else if (o.img) {
      let im = L.images.get(o.img.name);
      if (im === undefined) { try { im = o.img.kind === 'png' ? await doc.embedPng(o.img.bytes) : o.img.kind === 'jpg' ? await doc.embedJpg(o.img.bytes) : await rasterEmbed(doc, o.img); } catch { im = null; } L.images.set(o.img.name, im); if (!im) L.warn(`A picture (${o.img.name.split('/').pop()}) could not be placed.`); }
      if (im) page.drawImage(im, { x: ox + o.x, y: oy - o.y - o.h, width: o.w, height: o.h });
    } else if (o.text) {
      let text = o.text; if (o.field) text = o.field === 'PAGE' ? String(info.page) : String(info.pages);
      const st = o.st, base = oy - o.y;
      if (st.highlight) page.drawRectangle({ x: ox + o.x, y: base - st.size * 0.22, width: o.w, height: st.size * 1.1, color: rgbOf(st.highlight) });
      let x = ox + o.x;
      for (const r of await textRunsFor(doc, cache, st, text.replace(/\s+$/, ''))) { if (r.text) page.drawText(r.text, { x, y: base, size: st.size, font: r.font, color: rgbOf(st.color) }); x += r.font.widthOfTextAtSize(r.text, st.size); }
      const tw = x - (ox + o.x);
      if (o.href && tw > 0 && /^(https?|mailto|tel):/i.test(o.href)) page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [ox + o.x, base - st.size * 0.25, ox + o.x + tw, base + st.size * 0.85], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PL.PDFString.of(o.href) } })));
      if (st.underline && tw > 0) page.drawLine({ start: { x: ox + o.x, y: base - st.size * 0.12 }, end: { x: ox + o.x + tw, y: base - st.size * 0.12 }, thickness: Math.max(0.4, st.size * 0.05), color: rgbOf(st.color) });
      if (st.strike && tw > 0) page.drawLine({ start: { x: ox + o.x, y: base + st.size * 0.28 }, end: { x: ox + o.x + tw, y: base + st.size * 0.28 }, thickness: Math.max(0.4, st.size * 0.05), color: rgbOf(st.color) });
    }
  }
}
export async function rasterEmbed(doc, img) { // GIF / BMP / WebP …: through the browser, as PNG
  const bm = await createImageBitmap(new Blob([img.bytes])); const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0);
  const png = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()); c.width = c.height = 0; return doc.embedPng(png);
}

// the notes about single signs, one for every line they were met in, as one
export function tidy(list) {
  const none = new Set(), other = new Set(), rest = []; for (const w of list) { let m; if ((m = /^No bundled font has these characters[^:]*: (.*)$/.exec(w))) for (const c of m[1].split(' ')) { if (c.trim()) none.add(c); } else if ((m = /does not have every character – “(.*?)” w/.exec(w))) for (const c of m[1].replace(/\s/g, '')) other.add(c); else rest.push(w); }
  if (other.size) rest.push(`Set in a similar font: ${[...other].join(' ')}`); if (none.size) rest.push(`No font here has these signs, they may show as boxes: ${[...none].join(' ')}`); return rest;
}
export async function docxToPdf(bytes, { onProgress } = {}) {
  const warnings = []; const warn = (m) => { if (!warnings.includes(m)) warnings.push(m); };
  const D = await readDocx(bytes), RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const body = D.doc.getElementsByTagNameNS('*', 'body')[0];
  const doc = await PL.PDFDocument.create(); doc.registerFontkit(await fontkit());
  const cache = new Map(); cache.warn = warn;
  const L = new Layout(doc, D, cache, warn), docRels = await D.rels(D.main), dir = D.main.replace(/[^/]+$/, '');
  onProgress?.('Reading the document…');
  const blocks = await blocksOf(D, body, docRels, D.main);
  // footnotes and endnotes: their words at the end of the document (they were left out)
  if (D.notes.length) {
    const parts = {}; for (const kind of ['footnote', 'endnote']) parts[kind] = await D.xml(dir + kind + 's.xml');
    blocks.push({ kind: 'p', props: { before: 14, after: 2, border: { top: { w: 0.5, color: '#000000', space: 2 } } }, items: [], styleName: '' });
    for (let n = 0; n < D.notes.length; n++) { const N = D.notes[n], el0 = parts[N.kind] && [...parts[N.kind].getElementsByTagNameNS('*', N.kind)].find(x => attr(x, 'id') === N.id); if (!el0) continue; D.mark = N.mark; const bl = await blocksOf(D, el0, await D.rels(dir + N.kind + 's.xml'), dir + N.kind + 's.xml'); if (!bl.some(b => b.items?.some(i => i.t === N.mark))) bl[0]?.items?.unshift({ t: N.mark + ' ', r: D.defR }); blocks.push(...bl); }
    D.mark = null; if (D.notes.some(n => n.kind === 'footnote')) warn('Footnotes stand at the end of the document.');
  }
  // the sections: each with its own paper, margins, columns, header and footer
  const secs = []; { let cur = []; for (const b of blocks) if (b.kind === 'sect') { secs.push({ blocks: cur, el: b.el }); cur = []; } else cur.push(b); secs.push({ blocks: cur, el: kids(body, 'sectPr').at(-1) || null }); if (secs.length > 1 && !kids(body, 'sectPr').length && !cur.length) secs.pop(); }
  const evenOdd = on(kid((await D.xml(dir + 'settings.xml'))?.documentElement, 'evenAndOddHeaders')), refs = {}, parts = new Map();
  const hfBlocks = async (rid) => { if (!parts.has(rid)) { const rel = docRels.get(rid), part = rel && (rel.target.startsWith('/') ? rel.target.slice(1) : dir + rel.target), x = part && await D.xml(part); parts.set(rid, x ? await blocksOf(D, x.documentElement, await D.rels(part), part) : null); } return parts.get(rid); };
  onProgress?.('Laying out the pages…');
  const pages = []; let P = null, y = 0, col = 0, no = 0;
  for (const [si, S] of secs.entries()) {
    const pg = kid(S.el, 'pgSz'), mar = kid(S.el, 'pgMar'), num = kid(S.el, 'pgNumType'), cl = kid(S.el, 'cols');
    let PW = tw(attr(pg, 'w')) || 612, PH = tw(attr(pg, 'h')) || 792; if (attr(pg, 'orient') === 'landscape' && PW < PH) [PW, PH] = [PH, PW];
    const M = { top: Math.abs(tw(attr(mar, 'top')) ?? 72), bottom: Math.abs(tw(attr(mar, 'bottom')) ?? 72), left: tw(attr(mar, 'left')) ?? 72, right: tw(attr(mar, 'right')) ?? 72, header: tw(attr(mar, 'header')) ?? 36, footer: tw(attr(mar, 'footer')) ?? 36 };
    const W = PW - M.left - M.right, own = kids(cl, 'col'), n = Math.max(1, own.length || +(attr(cl, 'num') || 1)), gap = tw(attr(cl, 'space')) ?? 36;
    const cols = []; { let x = 0; for (let k = 0; k < n; k++) { const w = own.length ? tw(attr(own[k], 'w')) || W / n : (W - gap * (n - 1)) / n; cols.push({ x, w }); x += w + (own.length ? tw(attr(own[k], 'space')) || 0 : gap); } }
    for (const tag of ['header', 'footer']) for (const r of kids(S.el, tag + 'Reference')) refs[tag + (attr(r, 'type') || 'default')] = r.getAttribute('r:id') || r.getAttributeNS(RID, 'id'); // (one not named here is the section's before)
    const title = on(kid(S.el, 'titlePg')), hf = async (tag, type) => { const bl = refs[tag + type] && await hfBlocks(refs[tag + type]); if (!bl) return null; const boxes = await L.flow(bl, W); return { boxes, h: boxes.reduce((h, b) => h + (b.gapBefore || 0) + b.h + (b.gapAfter || 0), 0) }; };
    const G = { PW, PH, M, W, HF: {} }; for (const t of ['default', 'first', 'even']) G.HF[t] = { header: await hf('header', t), footer: await hf('footer', t) };
    G.again = async () => { for (const t of ['default', 'first', 'even']) for (const tag of ['header', 'footer']) if (G.HF[t][tag]) G.HF[t][tag] = await hf(tag, t); };
    const type = val(kid(S.el, 'type')) || 'nextPage', same = P && P.G.PW === PW && P.G.PH === PH;
    let first = true, colTop = 0;
    const limit = () => PH - Math.max(M.bottom, P.hf.footer ? M.footer + P.hf.footer.h + 6 : 0);
    const newPage = () => { const k = first && num && attr(num, 'start') != null ? +attr(num, 'start') : no + 1; no = k; const t = first && title ? 'first' : evenOdd && no % 2 === 0 ? 'even' : 'default'; P = { G, items: [], hf: G.HF[t], no, fmt: attr(num, 'fmt') }; pages.push(P); first = false; col = 0; y = colTop = Math.max(M.top, P.hf.header ? M.header + P.hf.header.h + 6 : 0); };
    if (type === 'continuous' && same) { colTop = y; col = 0; if (title) first = false; } else newPage();
    if (type === 'oddPage' && no % 2 === 0 || type === 'evenPage' && no % 2 === 1) newPage();
    const refsNow = { ...refs }; void refsNow;
    const boxes = n > 1 && !own.length ? await L.flow(S.blocks, cols[0].w) : await L.flow(S.blocks, cols[0].w);
    // columns that end in the middle of a page are of one length, as Word sets them
    let foot = Infinity; if (n > 1 && val(kid(secs[si + 1]?.el, 'type')) === 'continuous') { const tall = (h) => { let c = 1, q = 0; for (const b of boxes) { const g = q ? b.gapBefore || 0 : 0; if (q && q + g + b.h > h) { c++; q = 0; } q += (q ? g : 0) + b.h + (b.gapAfter || 0); if (b.col) { c++; q = 0; } } return c; }; const all = boxes.reduce((h, b) => h + (b.gapBefore || 0) + b.h + (b.gapAfter || 0), 0); let h = all / n; while (h < all && tall(h) > n) h += 6; foot = colTop + h + 0.5; }
    let fresh = true, low = y; const next = () => { low = Math.max(low, y); if (col + 1 < n) { col++; y = colTop; } else { newPage(); foot = Infinity; low = y; } fresh = true; };
    const todo = boxes.slice();
    while (todo.length) {
      const b = todo.shift();
      if (b.page && !b.ops.length) { if (P.items.length) { newPage(); fresh = true; foot = Infinity; low = y; } continue; }
      const gb = fresh ? 0 : b.gapBefore || 0, end = Math.min(limit(), foot);
      if (y + gb + b.h > end) {
        const full = limit() - colTop;
        if (b.split && b.h > full - (b.heads?.reduce((h, q) => h + q.h, 0) || 0) - 1) { const parts = end - y > 60 || fresh ? b.split(Math.floor(end - y)) : null; if (parts) { parts[1].heads = b.heads; parts[1].gapAfter = b.gapAfter; todo.unshift(parts[1]); P.items.push({ b: parts[0], x: cols[col].x, y }); next(); if (b.heads) { for (const q of b.heads) { P.items.push({ b: q, x: cols[col].x, y }); y += q.h; } fresh = false; } continue; } }
        if (!fresh) { next(); if (b.heads) { for (const q of b.heads) { P.items.push({ b: q, x: cols[col].x, y }); y += q.h; } fresh = false; } }
      }
      y += fresh ? 0 : gb;
      P.items.push({ b, x: cols[col].x, y }); y += b.h + (b.gapAfter || 0); fresh = false;
      if (b.page) { if (todo.length || si + 1 < secs.length) { newPage(); fresh = true; foot = Infinity; low = y; } } else if (b.col) next();
    }
    y = Math.max(low, y);
  }
  while (pages.length > 1 && !pages.at(-1).items.length && pages.at(-1).G === pages.at(-2).G) pages.pop();
  L.digits = Math.max(1, String(Math.max(...pages.map(p => p.no))).length); for (const G of new Set(pages.map(p => p.G))) { const old = { ...G.HF }; await G.again(); for (const p of pages) if (p.G === G) for (const t of Object.keys(old)) if (p.hf === old[t]) p.hf = G.HF[t]; } // (room for the page numbers as long as they are)
  onProgress?.('Writing the PDF…');
  for (const P of pages) {
    const { PW, PH, M, W } = P.G, page = doc.addPage([PW, PH]), info = { page: /roman|letter/i.test(P.fmt || '') ? fmtNum(P.fmt, P.no) : P.no, pages: pages.length };
    for (const { b, x, y } of P.items) { if (b.shade) page.drawRectangle({ x: M.left + x, y: PH - y - b.h, width: b.W ?? W, height: b.h, color: rgbOf(b.shade) }); if (b.under) await drawOps(L, page, b.under, M.left + x, PH - y, info); }
    for (const { b, x, y } of P.items) await drawOps(L, page, b.words || b.ops, M.left + x, PH - y, info);
    if (P.hf.header) { let hy = M.header; for (const b of P.hf.header.boxes) { hy += b.gapBefore || 0; await drawOps(L, page, b.ops, M.left, PH - hy, info); hy += b.h + (b.gapAfter || 0); } }
    if (P.hf.footer) { let fy = PH - M.footer - P.hf.footer.h; for (const b of P.hf.footer.boxes) { fy += b.gapBefore || 0; await drawOps(L, page, b.ops, M.left, PH - fy, info); fy += b.h + (b.gapAfter || 0); } }
  }
  doc.setProducer('PDF Studio (Word → PDF)');
  const title = D.doc && (await D.xml('docProps/core.xml'))?.getElementsByTagNameNS('*', 'title')[0]?.textContent; if (title) doc.setTitle(title);
  // what Word has that this does not draw
  const xmlText = new XMLSerializer().serializeToString(D.doc);
  if (D.boxed) warn('Text boxes: their words stand under the paragraph they belong to.');
  if (/<wps:wsp|<v:(line|rect|oval|shape)\b/.test(xmlText)) warn('Shapes are not drawn.');
  if (/<wp:anchor/.test(xmlText)) warn('Floating pictures stand in line with the text.');
  if (/<m:oMath/.test(xmlText)) warn('Equations are not drawn.');
  if (/<c:chart|chart\d*\.xml/.test(xmlText)) warn('Charts are not drawn.');
  return { bytes: await doc.save({ useObjectStreams: true }), warnings: tidy(warnings), pages: pages.length };
}

// ---------- PDF → Word ----------
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// a PDF font name → the name Word knows it by (TimesNewRomanPSMT → Times New Roman, ArialMT → Arial)
export function wordFont(raw, family) {
  let b = String(raw || '').replace(/^[A-Z]{6}\+/, '').split(/[,]/)[0].replace(/[-_]\d+$/, '').replace(/(PSMT|PS|MT)$/, '');
  b = b.replace(/[-_ ](Bold|Italic|Oblique|BoldItalic|BoldOblique|Regular|Roman|Medium|Light|Semibold|SemiBold|Black|Book|It|BdIt|Bd)+$/i, '').replace(/(?<=[a-z])(BoldItalic|BoldOblique|Bold|Italic|Oblique)$/, '');
  b = b.replace(/(PSMT|PS|MT)$/, '').replace(/-/g, ' ');
  const known = { TimesNewRoman: 'Times New Roman', CourierNew: 'Courier New', SegoeUI: 'Segoe UI', BookAntiqua: 'Book Antiqua', CenturyGothic: 'Century Gothic', TrebuchetMS: 'Trebuchet MS', ArialNarrow: 'Arial Narrow', Helvetica: 'Arial', Times: 'Times New Roman', Courier: 'Courier New',
    // the free twins (what Word → PDF and many PDF makers embed) → the Word fonts they stand in for
    Carlito: 'Calibri', Caladea: 'Cambria', Arimo: 'Arial', Tinos: 'Times New Roman', Cousine: 'Courier New', LiberationSans: 'Arial', LiberationSerif: 'Times New Roman', LiberationMono: 'Courier New', LiberationSansNarrow: 'Arial Narrow', Gelasio: 'Georgia', Selawik: 'Segoe UI' };
  const k = b.replace(/\s/g, '');
  if (known[k]) return known[k];
  if (!b || /^(g_d\d|F\d+|T\d|CIDFont)/.test(b)) return family === 'serif' ? 'Times New Roman' : family === 'mono' ? 'Courier New' : 'Arial';
  return b.replace(/([a-z])([A-Z])/g, '$1 $2');
}
async function imageOf(page, id) {
  const store = String(id).startsWith('g_') ? page.commonObjs : page.objs;
  const o = await Promise.race([new Promise((res) => { try { store.get(id, res); } catch { res(null); } }), new Promise(r => setTimeout(() => r(null), 5000))]);
  if (!o) return null;
  const c = document.createElement('canvas'); c.width = o.width; c.height = o.height; const g = c.getContext('2d');
  if (o.bitmap) g.drawImage(o.bitmap, 0, 0);
  else if (o.data) {
    const id2 = g.createImageData(o.width, o.height), d = o.data, n = o.width * o.height;
    if (d.length >= n * 4) id2.data.set(d.subarray(0, n * 4));
    else if (d.length >= n * 3) for (let i = 0, j = 0; i < n; i++, j += 3) { id2.data[i * 4] = d[j]; id2.data[i * 4 + 1] = d[j + 1]; id2.data[i * 4 + 2] = d[j + 2]; id2.data[i * 4 + 3] = 255; }
    else if (d.length >= n) for (let i = 0; i < n; i++) { id2.data[i * 4] = id2.data[i * 4 + 1] = id2.data[i * 4 + 2] = d[i]; id2.data[i * 4 + 3] = 255; }
    else return null;
    g.putImageData(id2, 0, 0);
  } else return null;
  // shrink large photos (Word keeps them at the size shown anyway)
  const k = Math.min(1, 2000 / Math.max(c.width, c.height)); let src = c;
  if (k < 1) { src = document.createElement('canvas'); src.width = Math.round(c.width * k); src.height = Math.round(c.height * k); src.getContext('2d').drawImage(c, 0, 0, src.width, src.height); c.width = c.height = 0; }
  const blob = await new Promise(r => src.toBlob(r, 'image/jpeg', 0.88)); src.width = src.height = 0;
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
// text comments written on the page (FreeText, made in other programs) as words of the page
export async function withComments(tc, page) {
  const items = []; for (const a of await page.getAnnotations().catch(() => [])) {
    const t = a.subtype === 'FreeText' && !a.hidden ? a.contentsObj?.str : ''; if (!t?.trim() || !a.rect) continue; const s = Math.min(24, Math.max(6, a.defaultAppearanceData?.fontSize || 10));
    t.split(/\r\n?|\n/).forEach((str, k) => { if (str.trim()) items.push({ str, dir: 'ltr', width: Math.min(a.rect[2] - a.rect[0], str.length * s * 0.5), height: s, transform: [s, 0, 0, s, a.rect[0] + 2, a.rect[3] - s * (1 + 1.2 * k)], fontName: '', hasEOL: true }); });
  }
  return items.length ? { ...tc, items: [...tc.items, { str: '', dir: 'ltr', width: 0, height: 0, transform: [1, 0, 0, 1, 0, 0], fontName: '', hasEOL: true }, ...items] } : tc;
}
// a page turned by its /Rotate (landscape sheets are often stored so): everything on it as it is seen, y up – its words counted as sideways and were left out
export const uprightM = (page) => { const v = page.getViewport({ scale: 1 }), t = v.transform; return [t[0], -t[1], t[2], -t[3], t[4], v.height - t[5]]; };
const turned = (page) => ((page.rotate || 0) % 360 + 360) % 360 !== 0;
export const upright = (tc, page) => { if (!turned(page)) return tc; const u = uprightM(page); return { ...tc, items: tc.items.map(i => i.transform ? { ...i, transform: pdfjsLib.Util.transform(u, i.transform) } : i) }; };
const toVp = (page, vp, b) => turned(page) ? [b[0] * vp.scale, vp.height - b[1] * vp.scale, b[2] * vp.scale, vp.height - b[3] * vp.scale] : vp.convertToViewportRectangle(b);
// the pictures a page paints, with where they land (page space, y up); and the boxes of its lines / rules
async function pageGraphics(page, m0 = [1, 0, 0, 1, 0, 0]) {
  const { OPS } = await import('../vendor/pdf.min.mjs?v=3.13.1');
  const ol = await page.getOperatorList(), out = [], paths = [];
  let m = m0; const stack = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const boxOf = (x0, y0, x1, y1) => { const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]); const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.save) stack.push(m); else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (a?.[0]) m = mul(m, a[0]); } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.constructPath) {
      // its box from its own points, control points included (2.48.0: the box pdf.js gives a curved path is only where it
      // starts – a circle was a dot, and a drawing of arcs went unseen)
      const ops2 = a?.[0], d = a?.[1]; let mm = null;
      if (Array.isArray(ops2) && d && d.length) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, j = 0;
        const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
        for (const op of ops2) {
          const n = op === OPS.moveTo || op === OPS.lineTo ? 2 : op === OPS.curveTo ? 6 : op === OPS.curveTo2 || op === OPS.curveTo3 ? 4 : op === OPS.rectangle ? 4 : 0;
          if (op === OPS.rectangle) { add(d[j], d[j + 1]); add(d[j] + d[j + 2], d[j + 1] + d[j + 3]); } else for (let k = 0; k < n; k += 2) add(d[j + k], d[j + k + 1]);
          j += n;
        }
        if (isFinite(x0)) mm = [x0, y0, x1, y1];
      }
      mm ||= a?.[2];
      if (mm && mm.length >= 4 && isFinite(mm[0])) paths.push(boxOf(mm[0], mm[1], mm[2], mm[3]));
    }
    else if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject) {
      const box = boxOf(0, 0, 1, 1);
      if (box[2] - box[0] < 8 || box[3] - box[1] < 8) continue; // tiny marks, rules
      out.push({ id: a[0], box });
    }
  }
  return { images: out, paths };
}
// the page's thin lines, each piece of a path by itself (a whole grid is often one path): upright and level → { V, H }, boxes in page space
export function rulesOf(ol, m0 = [1, 0, 0, 1, 0, 0]) {
  const { OPS, Util } = pdfjsLib, V = [], H = [], stack = []; let m = m0;
  const add = (x0, y0, x1, y1) => { const a = Util.applyTransform([x0, y0], m), b = Util.applyTransform([x1, y1], m), r = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], w = r[2] - r[0], h = r[3] - r[1]; if (w < 3 && h > 5) V.push(r); else if (h < 3 && w > 5) H.push(r); };
  ol.fnArray.forEach((fn, i) => {
    const a = ol.argsArray[i];
    if (fn === OPS.save) stack.push(m); else if (fn === OPS.restore) m = stack.pop() || m; else if (fn === OPS.transform) m = Util.transform(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (a?.[0]) m = Util.transform(m, a[0]); } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.constructPath && Array.isArray(a?.[0]) && a[1] && ![OPS.endPath, OPS.clip, OPS.eoClip].includes(ol.fnArray[i + 1])) { // (not the box a page is cut to)
      const d = a[1]; let j = 0, x = 0, y = 0, sx = 0, sy = 0;
      for (const op of a[0]) {
        if (op === OPS.moveTo) { x = sx = d[j++]; y = sy = d[j++]; } else if (op === OPS.lineTo) { const p = d[j++], q = d[j++]; add(x, y, p, q); x = p; y = q; }
        else if (op === OPS.rectangle) { const [p, q, w, h] = [d[j], d[j + 1], d[j + 2], d[j + 3]]; j += 4; if (Math.abs(w) < 3 || Math.abs(h) < 3) add(p, q, p + w, q + h); else { add(p, q, p, q + h); add(p + w, q, p + w, q + h); add(p, q, p + w, q); add(p, q + h, p + w, q + h); } x = p; y = q; }
        else if (op === OPS.closePath) { add(x, y, sx, sy); x = sx; y = sy; } else { j += op === OPS.curveTo ? 6 : 4; x = d[j - 2]; y = d[j - 1]; }
      }
    }
  });
  return { V, H };
}
// tables drawn with rules: lines that touch each other, at least two columns and two rows → { xs, ys (from the top down), box, cells: [{ r, c, rs, cs }] } (cells with no line between them are one)
export function gridsOf({ V, H }, page) {
  const all = [...V.map(b => ({ b, v: 1 })), ...H.map(b => ({ b, v: 0 }))]; if (V.length < 3 || H.length < 3 || all.length > 4000) return [];
  const up = all.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, T = 2.5;
  for (let i = 0; i < V.length; i++) for (let j = V.length; j < all.length; j++) { const a = all[i].b, b = all[j].b; if (a[0] - T < b[2] && a[2] + T > b[0] && a[1] - T < b[3] && a[3] + T > b[1]) up[root(i)] = root(j); }
  const by = new Map(); all.forEach((q, i) => { const r = root(i); (by.get(r) || by.set(r, []).get(r)).push(q); });
  const line = (a) => { const o = []; for (const x of a.sort((p, q) => p - q)) if (!o.length || x - o.at(-1) > 3.5) o.push(x); return o; }, out = [];
  for (const g of by.values()) {
    const vs = g.filter(q => q.v).map(q => q.b), hs = g.filter(q => !q.v).map(q => q.b), xs = line(vs.map(b => (b[0] + b[2]) / 2)), ys = line(hs.map(b => (b[1] + b[3]) / 2)).reverse(); const nx = xs.length - 1, ny = ys.length - 1; if (nx < 2 || ny < 2 || nx > 60) continue;
    // (drawn letters, hatching, a drawing's lines are no table: its cells are of some size, and its outer edge is closed)
    const wall = (x, y0, y1) => { const y = (y0 + y1) / 2; return vs.some(b => Math.abs((b[0] + b[2]) / 2 - x) < 3.5 && b[1] < y && b[3] > y); }, floor = (y, x0, x1) => { const x = (x0 + x1) / 2; return hs.some(b => Math.abs((b[1] + b[3]) / 2 - y) < 3.5 && b[0] < x && b[2] > x); };
    let shut = 0; for (let r = 0; r < ny; r++) shut += wall(xs[0], ys[r + 1], ys[r]) + wall(xs[nx], ys[r + 1], ys[r]); for (let c = 0; c < nx; c++) shut += floor(ys[0], xs[c], xs[c + 1]) + floor(ys[ny], xs[c], xs[c + 1]); if (shut < (nx + ny) * 2 * 0.9) continue;
    const own = Array.from({ length: ny }, () => Array(nx).fill(null)), cells = []; let bad = false;
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { if (own[r][c]) continue; let cs = 1, rs = 1; while (c + cs < nx && !own[r][c + cs] && !wall(xs[c + cs], ys[r + 1], ys[r])) cs++; while (r + rs < ny && !floor(ys[r + rs], xs[c], xs[c + 1]) && Array.from({ length: cs }, (_, k) => k).every(k => !own[r + rs][c + k])) rs++; const q = { r, c, rs, cs }; for (let i = r; i < r + rs; i++) for (let k = c; k < c + cs; k++) own[i][k] = q; cells.push(q); }
    if (cells.length < 4 || cells.some(q => (xs[q.c + q.cs] - xs[q.c]) * (ys[q.r] - ys[q.r + q.rs]) > page * 0.35)) bad = true; /* (a sheet's frame and title block round a drawing) */ for (const q of cells) { for (let r = q.r; r < q.r + q.rs; r++) for (let c = q.c + 1; c < q.c + q.cs; c++) if (wall(xs[c], ys[r + 1], ys[r])) bad = true; for (let r = q.r + 1; r < q.r + q.rs; r++) for (let c = q.c; c < q.c + q.cs; c++) if (floor(ys[r], xs[c], xs[c + 1])) bad = true; } /* (a table inside a cell: not taken apart here) */ if (!bad) out.push({ xs, ys, box: [xs[0], ys[ny], xs[nx], ys[0]], own, cells });
  }
  return out;
}
export const cellAt = (g, x, y) => { if (x < g.box[0] || x > g.box[2] || y < g.box[1] || y > g.box[3]) return null; let c = g.xs.length - 2, r = g.ys.length - 2; while (c && x < g.xs[c]) c--; while (r && y > g.ys[r]) r--; return g.own[r][c]; };
// a drawing in one of the cells (many lines that are not the table's own, over some space): such a page goes the old way, its drawing a picture
const drawnIn = (g, paths) => {
  const by = new Map(), near = (l, v) => l.some(x => Math.abs(x - v) < 3.5); for (const b of paths) { if ((b[2] - b[0] < 3 ? near(g.xs, b[0]) : near(g.xs, b[0]) && near(g.xs, b[2])) || b[3] - b[1] < 3 && near(g.ys, b[1])) continue; const q = cellAt(g, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2); if (!q) continue; const e = by.get(q); if (!e) by.set(q, [b.slice(), 1]); else { const u = e[0]; u[0] = Math.min(u[0], b[0]); u[1] = Math.min(u[1], b[1]); u[2] = Math.max(u[2], b[2]); u[3] = Math.max(u[3], b[3]); e[1]++; } }
  return [...by.values()].some(([u, n]) => n > 6 && u[2] - u[0] > 60 && u[3] - u[1] > 60);
};
// what stands in the cells of such a table: → rows [{ y, h, cells: [{ c, cs, rs, lines: [[item, …], …], L }] }]; a grid row that holds several rows of text (rules only between groups) is taken apart
export function gridRows(g, lines) {
  // cells without a line between them, yet with words well apart in more than one column: cells of their own (a banded table draws no lines in its white rows)
  for (const q of g.cells.filter(q => q.cs > 1 && q.rs === 1)) {
    const its = lines.filter(L => { const y = L.y + L.size * 0.3; return y < g.ys[q.r] && y > g.ys[q.r + 1]; }).flatMap(L => L.items.filter(i => i.str.trim() && i.x + i.w / 2 > g.xs[q.c] && i.x + i.w / 2 < g.xs[q.c + q.cs]).map(i => ({ x: i.x, e: i.x + i.w, s: L.size }))).sort((a, b) => a.x - b.x), col = (i) => { let c = q.c; while (c + 1 < q.c + q.cs && (i.x + i.e) / 2 > g.xs[c + 1]) c++; return c; };
    if (new Set(its.map(col)).size < 2 || its.some((i, k) => k && col(i) !== col(its[k - 1]) && i.x - its[k - 1].e < i.s)) continue;
    g.cells.splice(g.cells.indexOf(q), 1, ...Array.from({ length: q.cs }, (_, k) => g.own[q.r][q.c + k] = { r: q.r, c: q.c + k, rs: 1, cs: 1 }));
  }
  const bag = new Map(); // cell → [{ y, L, items }]
  for (const L of lines) for (const it of L.items) { if (!it.str.trim()) continue; const q = cellAt(g, it.x + it.w / 2, L.y + L.size * 0.3); if (!q) continue; const a = bag.get(q) || bag.set(q, []).get(q), z = a.find(z => Math.abs(z.y - L.y) < L.size * 0.3); z ? z.items.push(it) : a.push({ y: L.y, L, items: [it] }); }
  for (const a of bag.values()) { a.sort((p, q) => q.y - p.y); for (const z of a) z.items.sort((p, q) => p.x - q.x); }
  const rows = [];
  for (let r = 0; r < g.ys.length - 1; r++) {
    const here = g.cells.filter(q => q.r === r).sort((a, b) => a.c - b.c), one = here.filter(q => q.rs === 1), ys = []; for (const q of one) for (const z of bag.get(q) || []) if (!ys.some(y => Math.abs(y - z.y) < z.L.size * 0.3)) ys.push(z.y); ys.sort((a, b) => b - a);
    const first = one.find(q => bag.get(q)?.length), full = ys.filter(y => first && bag.get(first).some(z => Math.abs(z.y - y) < 3) && one.filter(q => bag.get(q)?.some(z => Math.abs(z.y - y) < 3)).length > 1);
    const parts = full.length > 1 && here.every(q => q.rs === 1) ? full : [null];
    parts.forEach((y, k) => rows.push({ r, y: y ?? (g.ys[r] + g.ys[r + 1]) / 2, h: (g.ys[r] - g.ys[r + 1]) / parts.length, cells: here.map(q => ({ c: q.c, cs: q.cs, rs: q.rs, lines: (bag.get(q) || []).filter(z => y == null || z.y <= (k ? y + 2 : Infinity) && z.y > (parts[k + 1] ?? -Infinity) + 2) })) }));
  }
  return rows;
}
export const lineStr = (z) => { let t = '', e = null; for (const it of z.items) { if (e != null && it.x - e > z.L.size * 0.15 && !/\s$/.test(t) && !/^\s/.test(it.str)) t += ' '; t += it.str; e = it.x + it.w; } return t; };
// Symbol / Wingdings bullets come through as private-use letters
const SYM = { 0xF0B7: '•', 0xF0A7: '▪', 0xF0D8: '➢', 0xF0FC: '✓', 0xF0A8: '□', 0xF076: '❖', 0xF0E0: '→', 0xF06E: '■', 0xF071: '❑', 0xF0B2: '◇' };
const fixSym = (t) => t.replace(/[\uF000-\uF0FF]/g, (c) => SYM[c.charCodeAt(0)] || '•');
const LEAD = /\.{4,}/; // dot leaders
const stdCache = new Map();
const stdFont = (fam, bold, italic) => { const name = fam === 'Times' ? (bold && italic ? 'Times-BoldItalic' : bold ? 'Times-Bold' : italic ? 'Times-Italic' : 'Times-Roman') : fam === 'Courier' ? (bold && italic ? 'Courier-BoldOblique' : bold ? 'Courier-Bold' : italic ? 'Courier-Oblique' : 'Courier') : (bold && italic ? 'Helvetica-BoldOblique' : bold ? 'Helvetica-Bold' : italic ? 'Helvetica-Oblique' : 'Helvetica'); if (!stdCache.has(name)) stdCache.set(name, PL.StandardFontEmbedder.for(name)); return stdCache.get(name); };
const extOf = (b) => b[0] === 0x89 && b[1] === 0x50 ? 'png' : 'jpg'; // (a figure is a PNG: line work stays sharp)
// ---- drawings and colours (2.48.0) ----
// the page's drawings: its line work grouped into areas (pieces within a few points of each other); an area with enough
// pieces and little text in it – a technical drawing, a chart, a logo drawn in lines – is a figure: it goes into the
// Word file as a picture of that part of the page, with the words inside it (they are part of the drawing). A grid of
// thin rules full of words is a table, and a single rule or a page frame is neither: those stay as they were.
function figuresOf(paths, lines, PW, PH, vx0, vy0) {
  const near = 10, page = PW * PH; // (hatching, a scale's ticks: pieces some points apart are one drawing)
  // (page structure – frames, header and footer bars, column rules, anything half the page wide or tall – is not part of
  // a drawing: it would chain the whole page into one)
  const boxes = paths.filter(b => { const w = b[2] - b[0], h = b[3] - b[1]; if ((h < 6 && w > PW * 0.45) || (w < 6 && h > PH * 0.45) || w * h > page * 0.45) return false; return w > 0.2 || h > 0.2; });
  const groups = [];
  for (const b of boxes) {
    let g = { box: b.slice(), n: 1, thin: (b[2] - b[0] < 2.5 || b[3] - b[1] < 2.5) ? 1 : 0 };
    for (let k = groups.length - 1; k >= 0; k--) {
      const q = groups[k].box;
      if (g.box[0] - near < q[2] && g.box[2] + near > q[0] && g.box[1] - near < q[3] && g.box[3] + near > q[1]) {
        g = { box: [Math.min(g.box[0], q[0]), Math.min(g.box[1], q[1]), Math.max(g.box[2], q[2]), Math.max(g.box[3], q[3])], n: g.n + groups[k].n, thin: g.thin + groups[k].thin };
        groups.splice(k, 1);
      }
    }
    groups.push(g);
  }
  // merging can make boxes overlap again: settle
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < groups.length && !changed; i++) for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i].box, q = groups[j].box;
      if (a[0] - near < q[2] && a[2] + near > q[0] && a[1] - near < q[3] && a[3] + near > q[1]) { groups[i] = { box: [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])], n: groups[i].n + groups[j].n, thin: groups[i].thin + groups[j].thin }; groups.splice(j, 1); changed = true; break; }
    }
  }
  const out = [];
  for (const g of groups) {
    const [x0, y0, x1, y1] = g.box, w = x1 - x0, h = y1 - y0;
    if (w < 40 || h < 30 || g.n < 2 || (g.n < 6 && w * h < 2500)) continue; // (a schematic can be two long paths)
    const inside = lines.filter(L => { const cx = L.x + L.w / 2, cy = L.y + L.size * 0.3; return cx > x0 && cx < x1 && cy > y0 && cy < y1; });
    const textArea = inside.reduce((s, L) => s + L.w * L.size, 0), ratio = textArea / (w * h);
    const thinShare = g.thin / g.n;
    if (thinShare > 0.85 && ratio > 0.12) continue; // a ruled table: its words stay words
    // running text inside it (a full line of a paragraph): a box around text, a sidebar – not a drawing
    if (inside.some(L => L.w > w * 0.6 && L.str.trim().split(/\s+/).length >= 8)) continue;
    if (ratio > 0.35) continue; // mostly text (a shaded paragraph box)
    // a table whose rows are shaded, with few rules or none (3.7.0): its words stand in rows and columns, and the shaded boxes hold them (a chart's bars hold none)
    { const rows = []; for (const L of [...inside].sort((a, b) => b.y - a.y)) { const r = rows[rows.length - 1]; r && Math.abs(r[0].y - L.y) < L.size * 0.4 ? r.push(L) : rows.push([L]); } const many = rows.filter(r => r.length > 1), xs = many[0]?.map(L => L.x) || [], fat = boxes.filter(b => b[0] >= x0 - 1 && b[2] <= x1 + 1 && b[1] >= y0 - 1 && b[3] <= y1 + 1 && b[2] - b[0] > 20 && b[3] - b[1] > 3);
      if (rows.length >= 2 && many.length >= rows.length * 0.7 && many.filter(r => r.filter(L => xs.some(x => Math.abs(x - L.x) < 8)).length >= 2).length >= many.length * 0.7 && fat.filter(b => inside.some(L => L.x + 4 > b[0] && L.x < b[2] && L.y + L.size * 0.4 > b[1] && L.y < b[3])).length >= fat.length * 0.6) continue; }
    // a label that straddles the edge (a callout with its leader line) is taken in whole – else it showed twice: cut in the
    // picture and again as words
    let bx = [x0 - 2, y0 - 2, x1 + 2, y1 + 2]; const taken = inside.slice();
    for (let pass = 0; pass < 3; pass++) for (const L of lines) {
      if (taken.includes(L)) continue;
      const lb = [L.x, L.y - L.size * 0.25, L.x + L.w, L.y + L.size * 0.85];
      if (lb[0] < bx[2] + 5 && lb[2] > bx[0] - 5 && lb[1] < bx[3] + 5 && lb[3] > bx[1] - 5 && L.str.trim().split(/\s+/).length < 8) { /* (a label just beside it, too) */ taken.push(L); bx = [Math.min(bx[0], lb[0] - 1), Math.min(bx[1], lb[1] - 1), Math.max(bx[2], lb[2] + 1), Math.max(bx[3], lb[3] + 1)]; }
    }
    out.push({ box: bx, inside: taken });
  }
  return out;
}
// an 8-bit greyscale PNG of the canvas when every pixel is grey (r = g = b within a little), else null
async function grayPng(g, w, h) {
  const d = g.getImageData(0, 0, w, h).data, px = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < px.length; i += 4, j++) { const r = d[i], gg = d[i + 1], b = d[i + 2]; if (Math.abs(r - gg) > 14 || Math.abs(r - b) > 14 || Math.abs(gg - b) > 14) return null; px[j] = (r + gg + b) / 3 | 0; } // (a print black shows a hair bluish: still grey)
  if (typeof CompressionStream === 'undefined') return null;
  const raw = new Uint8Array((w + 1) * h); // each row: filter 1 (difference from the pixel to the left) – line work packs small
  for (let y = 0; y < h; y++) { const o = y * (w + 1); raw[o] = 1; for (let x = 0; x < w; x++) raw[o + 1 + x] = (px[y * w + x] - (x ? px[y * w + x - 1] : 0)) & 255; }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const crcT = grayPng.t ||= (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xFFFFFFFF; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer); dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(data, 8); dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out; };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ihdr.set([8, 0, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s2, p) => s2 + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
// a part of the page as a picture (a figure), from the page as the viewer draws it
async function renderPart(page, box, scale = 2) {
  const vp = page.getViewport({ scale }), r = toVp(page, vp, box);
  const x = Math.floor(Math.min(r[0], r[2])), y = Math.floor(Math.min(r[1], r[3])), w = Math.ceil(Math.abs(r[2] - r[0])), h = Math.ceil(Math.abs(r[3] - r[1]));
  if (w < 4 || h < 4 || w * h > 16e6) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  await page.render({ canvasContext: g, viewport: page.getViewport({ scale, offsetX: -x, offsetY: -y }) }).promise;
  // a drawing in black and greys (most technical drawings): an 8-bit grey PNG – a quarter of the colour one's data
  try { const gray = await grayPng(g, w, h); if (gray) { c.width = c.height = 0; return gray; } } catch { }
  // PNG keeps line work sharp; a figure full of shading or photo-like fills is far smaller as JPEG
  const png = await new Promise(res => c.toBlob(res, 'image/png')), jpg = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88)); c.width = c.height = 0;
  const blob = png && jpg && png.size > jpg.size * 2.5 ? jpg : png || jpg;
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
// the colour each line is written in, read off the page as drawn: per line the pixels that differ most from what is
// around them (white words on a dark band read right too) → hex, or null for black / near-black
async function lineColours(page, lines) {
  if (!lines.length) return new Map();
  const scale = 1.5, vp = page.getViewport({ scale });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); if (c.width * c.height > 16e6) return new Map();
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  const out = new Map();
  for (const L of lines) {
    const r = toVp(page, vp, [L.x, L.y - L.size * 0.15, L.x + L.w, L.y + L.size * 0.75]);
    const x = Math.max(0, Math.floor(Math.min(r[0], r[2]))), y = Math.max(0, Math.floor(Math.min(r[1], r[3]))), w = Math.min(c.width - x, Math.ceil(Math.abs(r[2] - r[0]))), h = Math.min(c.height - y, Math.ceil(Math.abs(r[3] - r[1])));
    if (w < 2 || h < 2) continue;
    const d = g.getImageData(x, y, w, h).data;
    // the background: the colour most of the box is (words cover little of it)
    const counts = new Map(); for (let i = 0; i < d.length; i += 16) { const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4); counts.set(k, (counts.get(k) || 0) + 1); }
    let bk = 0, bn = -1; for (const [k, n] of counts) if (n > bn) { bn = n; bk = k; }
    const bg = [((bk >> 8) & 15) * 16 + 8, ((bk >> 4) & 15) * 16 + 8, (bk & 15) * 16 + 8];
    { let n = 0, t = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) if (((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4)) === bk) { n++; for (let q = 0; q < 3; q++) t[q] += d[i + q]; } t = t.map(v => Math.round(v / n)); if (Math.min(...t) < 236) L.bg = t.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(); } // (what it stands on, when that is not white: light words on a dark band vanished on the white Word page)
    // the ink: the pixels farthest from the background (the top fifth of them), averaged
    const px = []; for (let i = 0; i < d.length; i += 4) { const dd = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]); if (dd > 90) px.push([dd, d[i], d[i + 1], d[i + 2]]); }
    if (px.length < 4) continue;
    px.sort((a, b) => b[0] - a[0]); const top = px.slice(0, Math.max(4, Math.round(px.length * 0.2)));
    const m = [1, 2, 3].map(k => Math.round(top.reduce((s, p) => s + p[k], 0) / top.length));
    if (Math.max(...m) < 70 && Math.max(...m) - Math.min(...m) < 30) continue; // black / near-black: no colour needed
    out.set(L, m.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase());
  }
  c.width = c.height = 0;
  return out;
}
// What stands at the head or foot of (nearly) every page – the book's name, “Page 3 of 12” – becomes Word's own header and footer, its number a counting one (3.7.0).
// Before, a page number near the edge made the whole page a set of fixed frames, its lines cut where the PDF had cut them. → { is(page, line), head, foot, … } or null
async function runningLines(pdf, linesOf) {
  const N = pdf.numPages; if (N < 2) return null; const P = [];
  for (let n = 1; n <= N; n++) { const pg = await pdf.getPage(n), v = pg.view, H = v[3] - v[1]; P.push({ n, H, W: v[2] - v[0], L: linesOf(await pg.getTextContent()).filter(L => L.angle === 0 && L.str.trim()).map(L => ({ L, y: L.y - v[1], x: L.x - v[0] })) }); }
  const sz = P.flatMap(p => p.L.map(q => q.L.size)).sort((a, b) => a - b), body = sz[sz.length >> 1] || 11, edge = (p, up) => p.L.filter(q => up ? q.y > p.H * 0.9 : q.y < p.H * 0.1), key = (q) => q.L.str.trim().replace(/\d+/g, '#').replace(/\s+/g, ' '), out = { head: [], foot: [] }, at = new Map();
  for (const up of [true, false]) {
    const G = new Map(); for (const p of P) for (const q of edge(p, up)) { const k = key(q), y = Math.round(q.y), id = [...G.keys()].find(g => g.k === k && Math.abs(g.y - y) < 4 && Math.abs(g.s - q.L.size) < 1); const g = id || { k, y, s: q.L.size }; if (!id) G.set(g, []); if (!G.get(g).some(z => z.n === p.n)) G.get(g).push({ n: p.n, q }); }
    for (const [g, on] of G) { if (on.length < 2 || on.length < (N - 1) * 0.75) continue; const nums = on.map(o => (o.q.L.str.match(/\d+/g) || []).map(Number)), run = nums[0].map((_, i) => nums.every((a, j) => a[i] - on[j].n === nums[0][i] - on[0].n)), still = nums[0].map((_, i) => nums.every(a => a[i] === nums[0][i])); if (nums[0].some((_, i) => !run[i] && !still[i])) continue;
      // (a chapter's heading set near the top of each page – “Section 3: …”, larger than the text – is no running line; nor is the only thing on the page)
      if (g.s > body * 1.25 || run.some((r, i) => r && !still[i]) && !/(^|\bpage\s*|[-–|·•]\s*)#(\s*(of|\/|-|–)\s*#)?(\s*[-–|·•]|\s*$)/i.test(g.k) || on.filter(o => P[o.n - 1].L.length < 4).length > on.length / 4) continue;
      out[up ? 'head' : 'foot'].push({ g, on, run, still, first: on.some(o => o.n === 1), off: nums[0].map((v, i) => v - on[0].n), total: nums[0].map((v, i) => still[i] && v === N) }); for (const o of on) at.set(o.n, (at.get(o.n) || new Set()).add(`${Math.round(o.q.L.x)},${Math.round(o.q.L.y)},${o.q.L.str}`)); }
  }
  // nothing else may stand beyond them at the page's edge (a footnote, a line of text): then they are left as they were
  if (!out.head.length && !out.foot.length) return null;
  const p0 = P[Math.min(1, N - 1)]; return { ...out, skipFirst: ![...out.head, ...out.foot].some(h => h.first), is: (n, L) => !!at.get(n)?.has(`${Math.round(L.x)},${Math.round(L.y)},${L.str}`), headTop: out.head.length ? p0.H - Math.max(...out.head.map(h => h.g.y + h.g.s * 0.8)) : 36, footLow: out.foot.length ? Math.max(12, Math.min(...out.foot.map(h => h.g.y)) - 3) : 24, footHigh: out.foot.length ? Math.max(...out.foot.map(h => h.g.y + h.g.s)) + 4 : 0, W: p0.W };
}
// Is a page, or a stretch of it, set in columns of running text (3.7.0)? → [{ x: [[from, to], …] per column, items: [[…], …] }] from top to bottom, or null.
// A column: lines of words one under the other, and beside them, across an empty strip nothing crosses, another such. Tables have short cells or rules; a
// label beside its value is a line or two.
export function zonesOf(items, rules, PW) {
  const words = (i) => i.kind === 'line' ? i.L.str.trim().split(/\s+/).length : 0, med = (a) => { const q = [...a].sort((x, y) => x - y); return q[q.length >> 1] || 0; };
  const find = (its, deep = 0) => {
    const T = its.filter(i => i.kind === 'line'); if (T.length < 12) return null; const x0 = Math.min(...T.map(i => i.x)), x1 = Math.max(...T.map(i => i.x + i.w)), W = x1 - x0; if (W < 200) return null; let best = null;
    for (let g = x0 + W * 0.24; g < x1 - W * 0.24; g += 2) {
      let run = []; const close = () => {
        const a = run.filter(i => i.x + i.w <= g + 2), b = run.filter(i => i.x >= g - 2), ta = a.filter(i => words(i)), tb = b.filter(i => words(i));
        if (ta.length >= 6 && tb.length >= 6) { const aR = Math.max(...a.map(i => i.x + i.w)), bL = Math.min(...b.map(i => i.x)), aw = aR - x0, bw = x1 - bL, full = (q, w) => q.filter(i => i.w > w * 0.7 && words(i) >= 4).length >= q.length * 0.5, top = Math.min(...run.map(i => i.top)), bot = Math.max(...run.map(i => i.bottom));
          const ruled = rules.filter(r => r[3] - r[1] < 3 && r[2] - r[0] > 30 && r[0] < g && r[2] > g && r[1] > top + 4 && r[3] < bot - 4).length;
          if (bL - aR >= 9 && bot - top > 90 && ruled < 3 && (!best || run.length > best.run.length) && (full(ta, aw) || deep < 2 && find(a, deep + 1)) && (full(tb, bw) || deep < 2 && find(b, deep + 1))) best = { run, g: (aR + bL) / 2, aR, bL, x0, x1, top, bot }; }
        run = [];
      };
      for (const i of its) if (i.x < g - 2 && i.x + i.w > g + 2) close(); else run.push(i); close();
    }
    return best;
  };
  const cut = (its) => {
    if (!its.length) return []; const b = find(its); if (!b) return [{ x: [[Math.min(...its.map(i => i.x)), Math.max(...its.map(i => i.x + i.w))]], items: [its] }];
    // (only what stands within the stretch: a heading line set left above both columns belongs above)
    const inRun = new Set(b.run); let A = b.run.filter(i => i.x + i.w <= b.g), B = b.run.filter(i => i.x >= b.g); const topA = Math.min(...A.map(i => i.top)), topB = Math.min(...B.map(i => i.top)), start = Math.max(topA, topB) - 14; for (const i of b.run) if (i.bottom < start) inRun.delete(i); A = A.filter(i => inRun.has(i)); B = B.filter(i => inRun.has(i));
    const endA = Math.max(...A.map(i => i.bottom)), endB = Math.max(...B.map(i => i.bottom)), low = Math.min(endA, endB); for (const i of [...b.run].reverse()) if (inRun.has(i) && i.top > low + 60) inRun.delete(i); // (a page number far under one of them)
    { const L = b.run.filter(i => i.kind === 'line' && inRun.has(i)), lo = Math.max(...L.map(i => i.bottom)), hi = Math.min(...L.map(i => i.top)); for (const i of b.run) if (i.kind === 'img' && (i.top > lo - 3 || i.bottom < hi + 3)) inRun.delete(i); } // (pictures under the columns, or over them, are not in them)
    A = A.filter(i => inRun.has(i)); B = B.filter(i => inRun.has(i)); const above = its.filter(i => !inRun.has(i) && i.top < Math.max(topA, topB)), below = its.filter(i => !inRun.has(i) && !above.includes(i));
    const parts = [[A, [b.x0, b.aR]], [B, [b.bL, b.x1]]].flatMap(([q, x]) => { const c = find(q); return c && c.run.length > q.length * 0.85 ? [[q.filter(i => i.x + i.w / 2 < c.g), [x[0], c.aR]], [q.filter(i => i.x + i.w / 2 >= c.g), [c.bL, x[1]]]] : [[q, x]]; }); // (three or four columns)
    return [...cut(above), { x: parts.map(p => p[1]), items: parts.map(p => p[0]) }, ...cut(below)];
  };
  const z = cut(items); void PW; return z.some(q => q.x.length > 1) ? z : null;
}
export async function pdfToDocx(pdfBytes, { onProgress, plain = false } = {}) { // plain: words, lists and tables only, in one plain font
  const { pdfjsLib, PDFJS_OPTS } = await import('./lib.js?v=3.13.1');
  const { linesFromContent, readOrder } = await import('./state.js?v=3.13.1');
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: pdfBytes.slice() }).promise;
  const media = [], warnings = [], body = [], extLinks = new Map();
  const linkRelId = (url) => { if (!extLinks.has(url)) extLinks.set(url, `rIdLink${extLinks.size + 1}`); return extLinks.get(url); };
  const listRuns = { nextNumId: 2, numDefs: [] };
  let first = { w: 612, h: 792 }, tables = 0, positioned = 0, columned = 0, wasZones = false, RH = null, side = false; let cur = null; const sectOf = (c, type = '') => `<w:sectPr>${type ? `<w:type w:val="${type}"/>` : ''}<w:pgSz w:w="${Math.round(c.w * 20)}" w:h="${Math.round(c.h * 20)}"${c.w > c.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${Math.round(Math.max(0, c.top - 14) * 20)}" w:right="${Math.round(c.left * 20)}" w:bottom="${Math.round(36 * 20)}" w:left="${Math.round(c.left * 20)}" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr>`, closeSect = (c, type) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sectOf(c, type)}</w:pPr></w:p>`;
  try {
    RH = await runningLines(pdf, linesFromContent).catch((e) => { console.warn('headers', e); return null; });
    for (let pn = 1; pn <= pdf.numPages; pn++) {
      onProgress?.(`Page ${pn} of ${pdf.numPages}…`);
      if (pn % 3 === 0) await new Promise(r => setTimeout(r, 0));
      const page = await pdf.getPage(pn);
      const M0 = turned(page) ? uprightM(page) : undefined, vpU = page.getViewport({ scale: 1 }), [vx0, vy0, vx1, vy1] = M0 ? [0, 0, vpU.width, vpU.height] : page.view, PW = vx1 - vx0, PH = vy1 - vy0; if (pn === 1) first = { w: PW, h: PH };
      const { images: images0, paths: paths0 } = await pageGraphics(page, M0);
      const pageLinks = (await page.getAnnotations().catch(() => [])).filter(a => a.subtype === 'Link' && a.url && a.rect?.length === 4).map(a => M0 ? { ...a, rect: [...pdfjsLib.Util.applyTransform([a.rect[0], a.rect[1]], M0), ...pdfjsLib.Util.applyTransform([a.rect[2], a.rect[3]], M0)] } : a).map(a => ({ url: a.url, rect: [Math.min(a.rect[0], a.rect[2]), Math.min(a.rect[1], a.rect[3]), Math.max(a.rect[0], a.rect[2]), Math.max(a.rect[1], a.rect[3])] }));
      const lines00 = linesFromContent(upright(await withComments(await page.getTextContent(), page), page)).filter(L => L.str.trim() && !RH?.is(pn, L) && (L.angle === 0 || (side = true, false)));
      // tables drawn with rules: cell for cell, merged cells and wrapped words included; the rest of the page goes on as before
      const linesG = lines00, grids = gridsOf(rulesOf(await page.getOperatorList(), M0), PW * PH).filter(g => !drawnIn(g, paths0)).map(g => ({ g, rows: gridRows(g, linesG) })).filter(t => t.rows.filter(r => r.cells.filter(c => c.lines.length).length > 1).length > 1), inGrid = (x, y) => grids.some(({ g }) => x > g.box[0] - 1 && x < g.box[2] + 1 && y > g.box[1] - 1 && y < g.box[3] + 1);
      const paths = grids.length ? paths0.filter(b => !inGrid((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)) : paths0;
      const lines0 = grids.length ? linesG.filter(L => !inGrid(L.x + L.w / 2, L.y + L.size * 0.3)) : linesG;
      // drawings → pictures of those parts of the page (their words in them); the pictures inside them go with them
      const figs = plain ? [] : figuresOf(paths, lines0, PW, PH, vx0, vy0);
      const inFig = (cx, cy) => figs.some(f => cx > f.box[0] && cx < f.box[2] && cy > f.box[1] && cy < f.box[3]);
      const lines = lines0.filter(L => !figs.some(f => f.inside.includes(L)));
      const images = plain ? [] : images0.filter(im => !inFig((im.box[0] + im.box[2]) / 2, (im.box[1] + im.box[3]) / 2));
      for (const f of figs) images.push({ fig: f, box: f.box });
      const colours = plain ? new Map() : await lineColours(page, grids.length ? linesG : lines).catch(() => new Map());
      if (side && !warnings.some(w => /^Turned/.test(w))) warnings.push('Turned (sideways) text was left out.');
      const fcache = new Map();
      const PLAIN = { bold: false, italic: false, font: 'Arial' }, fontOf = (name) => { if (plain) return PLAIN; if (!fcache.has(name)) { let fi = null; try { fi = page.commonObjs.get(name); } catch { } const id = identifyFont(fi?.name || '', fi || {}, ''); fcache.set(name, { bold: !!id.bold, italic: !!id.italic, font: wordFont(fi?.name, id.family || '') }); } return fcache.get(name); };
      // thin horizontal paths that can act as text underlines (y just below a text baseline)
      const uRules = paths.filter(b => { const w = b[2] - b[0], h = b[3] - b[1]; return w >= 4 && h <= 2.4 && w < PW * 0.85; });
      const isUnderlined = (it, L) => {
        if (plain) return false;
        const sz = it.size || L.size || 10, x0 = it.x, x1 = it.x + (it.w || 0);
        if (x1 - x0 < 2) return false;
        return uRules.some(b => {
          const midY = (b[1] + b[3]) / 2;
          if (midY > L.y + sz * 0.08 || midY < L.y - sz * 0.38) return false;
          const ov = Math.min(x1, b[2]) - Math.max(x0, b[0]);
          return ov >= Math.min(x1 - x0, b[2] - b[0]) * 0.65 && (b[2] - b[0]) <= Math.max(L.w + 18, (x1 - x0) * 1.3);
        });
      };
      const linkAt = (it, L) => {
        if (!pageLinks.length || !it.str.trim()) return null;
        const cx = it.x + (it.w || 0) / 2, cy = L.y + (it.size || L.size || 10) * 0.3;
        return pageLinks.find(lk => cx >= lk.rect[0] - 1 && cx <= lk.rect[2] + 1 && cy >= lk.rect[1] - 2 && cy <= lk.rect[3] + 2)?.url || null;
      };
      // a line → styled runs (each piece in its own font: bold words, italic, underline, hyperlinks, a bullet in Symbol …)
      const runsOf = (L) => {
        const out = []; let last = null;
        for (const it of L.items) {
          // a superscript / subscript (2.46.9): Word's own raised / lowered run at the line's size (Word makes it small)
          const v = it.sup ? 'superscript' : it.sub ? 'subscript' : '';
          const f = it.fontName ? fontOf(it.fontName) : last ? last.f : fontOf(L.fontName), size = v ? L.size : it.size || L.size, t = fixSym(it.str);
          const u = !!it.str.trim() && isUnderlined(it, L);
          const href = linkAt(it, L);
          if (last && last.f === f && Math.abs(last.size - size) < 0.3 && last.v === v && !!last.u === u && (last.href || null) === href) last.t += t;
          else { last = { t, f, size, v, u, href, c: L.colour || null, bg: L.bg && L.colour && parseInt(L.colour.slice(2, 4), 16) > 165 ? L.bg : null }; out.push(last); }
        }
        return out;
      };
      const items = [];
      // a "line" spanning table cells or label … value: split where there is a wide gap between words
      const split = (L) => {
        const parts = []; let cur = null, end = -Infinity;
        for (const it of L.items) {
          if (!it.str.trim()) continue;
          if (cur && it.x - end > L.size * 1.5) cur = null;
          if (!cur) { cur = { ...L, items: [], x: it.x, str: '' }; parts.push(cur); }
          if (cur.items.length && it.x - end > L.size * 0.15 && !/\s$/.test(cur.str)) { cur.items.push({ str: ' ', x: end, w: it.x - end }); cur.str += ' '; }
          cur.items.push(it); cur.str += it.str; end = it.x + it.w; cur.w = end - cur.x;
        }
        if (L.order) for (const p of parts) { p.items = readOrder(p.items); p.str = p.items.map(i => i.str).join(''); } // (Arabic, Hebrew: as they are read)
        return parts.length ? parts : [L];
      };
      if (RH) for (const h of [...RH.head, ...RH.foot]) if (h.on[0].n === pn) { h.f = fontOf(h.on[0].q.L.fontName); const up = RH.head.includes(h), y = h.on[0].q.L.y; if (paths.some(b => b[2] - b[0] > PW * 0.4 && b[3] - b[1] < 3 && (up ? b[1] < y && b[1] > y - 18 : b[1] > y + h.g.s * 0.6 && b[1] < y + h.g.s + 16))) h.rule = true; }
      for (const L0 of lines) { L0.colour = colours.get(L0) || null; } // (the colour it is written in, carried into its parts)
      for (const L0 of lines) for (const L of split(L0)) items.push({ kind: 'line', L, top: vy1 - (L.y + L.size * 0.8), bottom: vy1 - (L.y - L.size * 0.2), x: L.x - vx0, w: L.w, size: L.size, base: vy1 - L.y, bold: fontOf(L.fontName).bold });
      for (const im of images) items.push({ kind: 'img', id: im.id, fig: im.fig, top: vy1 - im.box[3], bottom: vy1 - im.box[1], x: im.box[0] - vx0, w: im.box[2] - im.box[0], h: im.box[3] - im.box[1] });
      for (const L of linesG) L.colour ??= colours.get(L) || null;
      for (const t of grids) items.push({ kind: 'gtable', t, top: vy1 - t.g.box[3], bottom: vy1 - t.g.box[1], x: t.g.box[0] - vx0, w: t.g.box[2] - t.g.box[0], h: t.g.box[3] - t.g.box[1] });
      items.sort((a, b) => a.top - b.top || a.x - b.x);
      const left = Math.max(18, Math.min(72, ...items.map(i => i.x)));
      const stripRunsPrefix = (runs, n) => {
        let rem = n;
        for (const r of runs) {
          if (rem <= 0) break;
          if (r.t.length <= rem) { rem -= r.t.length; r.t = ''; }
          else { r.t = r.t.slice(rem); rem = 0; }
        }
        return runs.filter(r => r.t.length > 0);
      };
      // body font size on this page (median of multi-word text lines) for heading detection
      const bodySizes = lines.filter(L => L.str.trim().split(/\s+/).length >= 3).map(L => L.size).sort((a, b) => a - b);
      const bodySize = bodySizes.length ? bodySizes[Math.floor(bodySizes.length * 0.5)] : 11;
      // list marker helpers (bullet or numbered prefix, either inline or as a separate hanging-indent segment)
      const BULLET_ONLY = /^[•◦▪■□❖➢\-–—·]$/;
      const NUM_ONLY = /^(\d+[.)]|[a-zA-Z][.)]|[ivxlcdm]+[.)])$/;
      const BULLET_PRE = /^\s*([•◦▪■□❖➢\-–—·])\s+/;
      const NUM_PRE = /^\s*(\d+[.)]|[a-zA-Z][.)]|[ivxlcdm]+[.)])\s+/;
      const isListMarkerSeg = (s) => { const t = fixSym(s.L.str).trim(); return BULLET_ONLY.test(t) || NUM_ONLY.test(t); };
      // what stands together → rows, tables, paragraphs, lists, headings: for a whole page, or for one column of it (x0: where it begins, W: from there to its end and as much margin again)
      const gather = (items, left, PW, x0 = 0) => {
      // lines on one baseline → a row (table cells, or label … value)
      const rows = [];
      for (const it of items) {
        const r = rows[rows.length - 1];
        if (it.kind === 'line' && r?.kind === 'row' && Math.abs(r.base - it.base) < it.size * 0.3) { r.segs.push(it); r.bottom = Math.max(r.bottom, it.bottom); continue; }
        rows.push(it.kind !== 'line' ? it : { kind: 'row', base: it.base, top: it.top, bottom: it.bottom, size: it.size, segs: [it] });
      }
      rows.forEach(r => r.segs?.sort((a, b) => a.x - b.x));
      // merge hanging-indent list rows (e.g. segs = ["•", "Item text"] or ["1.", "First step"]) into a single segment so they become real list paragraphs, not 2-column tables
      for (const r of rows) {
        if (r.kind === 'row' && r.segs.length === 2 && isListMarkerSeg(r.segs[0]) && r.segs[1].x - (r.segs[0].x + r.segs[0].w) < r.size * 4.5) {
          const m = r.segs[0], bodySeg = r.segs[1];
          const mergedL = { ...bodySeg.L, x: m.L.x, w: (bodySeg.L.x + bodySeg.L.w) - m.L.x, str: fixSym(m.L.str).trim() + ' ' + bodySeg.L.str, items: [...m.L.items, { str: ' ', x: m.L.x + m.L.w, w: 3 }, ...bodySeg.L.items] };
          r.segs = [{ ...bodySeg, L: mergedL, x: m.x, w: (bodySeg.x + bodySeg.w) - m.x }];
        }
      }
      // consecutive multi-part rows whose parts line up → a table
      const blocks = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.kind === 'row' && r.segs.length > 1) {
          const grp = [r]; let cols = r.segs.map(s => s.x);
          for (let j = i + 1; j < rows.length; j++) {
            const q = rows[j]; if (q.kind !== 'row' || q.top - grp[grp.length - 1].bottom > q.size * 2.2) break;
            const fits = q.segs.every(s => cols.some(x => Math.abs(x - s.x) < 6) || s.x > cols[cols.length - 1] + 10);
            if (!fits || (q.segs.length < 2 && q.segs[0].x > cols[0] + 6)) break;
            // (one piece alone: a wrapped or lone first cell, not the heading or the paragraph that follows the table, 3.7.0)
            if (q.segs.length < 2) { const s = q.segs[0], steps = grp.slice(1).map((r, k) => r.base - grp[k].base).sort((a, b) => a - b), step = steps[steps.length >> 1] || s.size * 1.6; if (cols.length > 1 && s.x + s.w > cols[1] + 4 || Math.abs(s.size - grp[grp.length - 1].size) > s.size * 0.12 || q.base - grp[grp.length - 1].base > step * 1.35 || s.bold && !grp[grp.length - 1].segs[0].bold && grp.length > 1 && q.base - grp[grp.length - 1].base > step * 1.1) break; }
            grp.push(q); for (const s of q.segs) if (!cols.some(x => Math.abs(x - s.x) < 6)) cols.push(s.x); cols.sort((a, b) => a - b);
          }
          if (grp.length >= 2) { blocks.push({ kind: 'table', rows: grp, cols, top: grp[0].top, bottom: grp[grp.length - 1].bottom }); i += grp.length - 1; continue; }
        }
        blocks.push(r);
      }
      // single lines → paragraphs
      const paras = []; let P = null;
      for (const bl of blocks) {
        if (bl.kind !== 'row' || bl.segs.length > 1) { P = null; paras.push(bl); continue; }
        const it = bl.segs[0], gap = P ? it.base - P.lastBase : Infinity;
        const itStr = fixSym(it.L.str);
        const isNewList = BULLET_PRE.test(itStr) || NUM_PRE.test(itStr);
        const same = P && !isNewList && !LEAD.test(it.L.str) && !LEAD.test(P.lines[P.lines.length - 1].L.str) && Math.abs(it.size - P.size) < P.size * 0.12 && it.bold === P.bold && gap > 0 && gap < P.size * 1.9 && Math.abs(it.x - P.x) < P.size * 3 && !P.center && P.lastW > (PW - 2 * (left - x0)) * 0.55;
        if (same) { P.lines.push(it); P.lastBase = it.base; P.lastW = it.w; P.gaps.push(gap); continue; }
        // (centred: a short line with its middle at the page's – a full justified line has its middle there too, 2.48.0)
        const mid = it.x - x0 + it.w / 2, inX = it.x - x0, inL = left - x0, center = Math.abs(mid - PW / 2) < PW * 0.03 && inX > inL + 20 && it.w < (PW - 2 * inL) * 0.75;
        const right = !center && inX + it.w > PW - inL - 4 && inX > PW / 2;
        P = { kind: 'para', lines: [it], size: it.size, bold: it.bold, x: it.x, lastBase: it.base, lastW: it.w, gaps: [], center, right, top: it.top };
        paras.push(P);
      }
      // detect list structure (bullet / numbered + nesting level) & heading styles on paragraphs
      const detectList = (p) => {
        if (p.kind !== 'para' || p.center || p.right) return null;
        const s = fixSym(p.lines[0].L.str);
        let m = BULLET_PRE.exec(s);
        if (m) return { kind: 'bullet', prefixLen: m[0].length, marker: m[1] };
        m = NUM_PRE.exec(s);
        if (m) return { kind: 'number', prefixLen: m[0].length, marker: m[1], startsAtOne: /^(1[.)]|a[.)]|i[.)])$/i.test(m[1]) };
        return null;
      };
      const detectHeading = (p) => {
        if (p.kind !== 'para' || p.list || p.lines.length > 2) return null;
        const txt = p.lines.map(l => l.L.str).join(' ').trim();
        if (!txt || txt.length > 140 || LEAD.test(txt)) return null;
        if (p.size >= bodySize * 1.55 || (p.size >= bodySize * 1.38 && p.bold)) return 'Heading1';
        if (p.size >= bodySize * 1.25 || (p.size >= bodySize * 1.15 && p.bold)) return 'Heading2';
        if (p.bold && p.lines.length === 1 && txt.length <= 90 && (p.size >= bodySize * 1.06 || !/[.,;:!?]$/.test(txt))) return 'Heading3';
        return null;
      };
      // assign list metadata & nesting levels across consecutive list paragraphs
      {
        // the numbers stay what they were: a list taken up again after some text goes on at 3, a) stays a), 1) stays 1) (every stretch began anew at 1.)
        const ROM = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }, romVal = (t) => [...t].reduce((n, ch, k) => { const v = ROM[ch], w = ROM[t[k + 1]] || 0; return n + (v < w ? -v : v); }, 0);
        const read = (mk, next) => { const t = mk.slice(0, -1), suf = mk.slice(-1), low = t.toLowerCase(), up = t !== low; if (/^\d+$/.test(t)) return { v: +t, fmt: 'decimal', suf }; const letter = low.length === 1 ? low.charCodeAt(0) - 96 : 0; if (letter && (!/^[ivx]$/.test(low) || next?.v === letter && /Letter/.test(next.fmt))) return { v: letter, fmt: up ? 'upperLetter' : 'lowerLetter', suf }; return { v: romVal(low), fmt: up ? 'upperRoman' : 'lowerRoman', suf }; };
        let curKind = null, baseX = 0, num = null;
        for (const p of paras) {
          const li = detectList(p); if (!li) { curKind = null; num = null; continue; }
          if (curKind !== li.kind) { curKind = li.kind; baseX = p.x; num = null; } else if (p.x < baseX - 2) baseX = p.x;
          const ilvl = Math.max(0, Math.min(3, Math.round((p.x - baseX) / 18))); let id = 1;
          if (li.kind === 'number') {
            const was = num?.lv.get(ilvl), m = read(li.marker, was && { v: was.next, fmt: was.fmt });
            if (!was || was.fmt !== m.fmt || was.suf !== m.suf || m.v !== (was.fresh ? was.start : was.next)) { if (!num || was) { num = { id: listRuns.nextNumId++, lv: new Map() }; listRuns.numDefs.push(num); } num.lv.set(ilvl, { ...m, start: m.v }); }
            const lv = num.lv.get(ilvl); lv.next = m.v + 1; lv.fresh = false; for (const [k, q] of num.lv) if (k > ilvl) q.fresh = true; id = num.id;
          }
          p.list = { ...li, numId: id, ilvl };
        }
        for (const p of paras) if (p.kind === 'para') p.heading = detectHeading(p);
      }
      return paras; };
      const zones = plain ? null : zonesOf(items, paths.map(b => [b[0] - vx0, vy1 - b[3], b[2] - vx0, vy1 - b[1]]), PW), paras = zones ? [] : gather(items, left, PW);
      const rpr = (r) => `<w:rPr><w:rFonts w:ascii="${esc(r.f.font)}" w:hAnsi="${esc(r.f.font)}" w:cs="${esc(r.f.font)}"/>${r.f.bold ? '<w:b/>' : ''}${r.f.italic ? '<w:i/>' : ''}${r.c ? `<w:color w:val="${r.c}"/>` : r.href ? '<w:color w:val="0563C1"/>' : ''}${r.sp ? `<w:spacing w:val="${r.sp}"/>` : ''}${r.sc ? `<w:w w:val="${r.sc}"/>` : ''}<w:sz w:val="${Math.round(r.size * 2)}"/><w:szCs w:val="${Math.round(r.size * 2)}"/>${r.u || r.href ? '<w:u w:val="single"/>' : ''}${r.bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${r.bg}"/>` : ''}${r.v ? `<w:vertAlign w:val="${r.v}"/>` : ''}</w:rPr>`; // (OOXML schema order: rFonts, b, i, color, spacing, w, sz, szCs, u, vertAlign)
      const runsXml = (runs) => runs.map(r => {
        const inner = r.t.split('\t').map((t, k) => (k ? `<w:r>${rpr(r)}<w:tab/></w:r>` : '') + (t ? `<w:r>${rpr(r)}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>` : '')).join('');
        return r.href && inner ? `<w:hyperlink r:id="${linkRelId(r.href)}">${inner}</w:hyperlink>` : inner;
      }).join('');
      // a row with dot leaders (a contents page, a price list – 2.46.9): each run of dots becomes a tab with a dot leader
      // to where the next text starts (the last one right-aligned when it ends the row), so the columns stay lined up
      // whatever font Word shows it in – literal dots in a wider font ran over and wrapped the whole table
      const leaderTabs = (L, runs) => {
        const xAt = (idx) => { let u = 0; for (const it of L.items) { const n = it.str.length; if (idx <= u + n) return it.x + (n ? it.w * (idx - u) / n : 0); u += n; } return L.x + L.w; };
        const stops = []; const re = /\s*\.{4,}\s*/g; let m;
        while ((m = re.exec(L.str))) { const end = m.index + m[0].length, last = !/\.{4,}/.test(L.str.slice(end)); stops.push({ pos: (last ? L.x + L.w : xAt(end)) - vx0 - left, right: last }); }
        for (const r of runs) r.t = r.t.replace(/\s*\.{4,}\s*/g, '\t');
        return stops;
      };
      const tabsXml = (stops) => stops.length ? `<w:tabs>${stops.sort((a, b) => a.pos - b.pos).map(s => `<w:tab w:val="${s.right ? 'right' : 'left'}"${s.dots ?? true ? ' w:leader="dot"' : ''} w:pos="${Math.max(0, Math.round(s.pos * 20))}"/>`).join('')}</w:tabs>` : '';
      // a ruled table as Word's own: its columns as wide, its rows at least as tall as they were
      const gridXml = (p, float = null) => {
        const { g, rows } = p.t, tw = (v) => Math.round(v * 20), n = g.xs.length - 1, heads = rows.length > 2 && rows[0].cells.every(c => !c.lines.length || c.lines.every(z => fontOf(z.L.fontName).bold)) && rows.slice(1).some(r => r.cells.some(c => c.lines.some(z => !fontOf(z.L.fontName).bold)));
        let xml = `<w:tbl><w:tblPr>${float ? `<w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="0" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="${tw(p.x)}" w:tblpY="${tw(p.top)}"/><w:tblOverlap w:val="overlap"/>` : ''}<w:tblW w:w="${tw(p.w)}" w:type="dxa"/>${float ? '' : `<w:tblInd w:w="${tw(Math.max(0, p.x - left))}" w:type="dxa"/>`}<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${Array.from({ length: n }, (_, k) => `<w:gridCol w:w="${tw(g.xs[k + 1] - g.xs[k])}"/>`).join('')}</w:tblGrid>`;
        rows.forEach((r, ri) => {
          xml += `<w:tr><w:trPr>${`<w:trHeight w:val="${tw(r.h)}" w:hRule="atLeast"/>`}${heads && !ri ? '<w:tblHeader/>' : ''}</w:trPr>`;
          for (let c = 0; c < n;) {
            const q = r.cells.find(x => x.c === c), o = q || g.own[r.r][c], w = g.xs[c + o.cs] - g.xs[c]; let inner = '', jc = '';
            if (q?.lines.length) {
              const lf = Math.min(...q.lines.map(z => z.items[0].x)) - g.xs[c], rt = g.xs[c + o.cs] - Math.max(...q.lines.map(z => z.items.at(-1).x + z.items.at(-1).w)); jc = Math.abs(lf - rt) < Math.max(3, w * 0.06) && lf > 8 ? 'center' : rt < 9 && lf > rt * 2.5 && lf > 9 ? 'right' : '';
              let runs = []; q.lines.forEach((z, k) => { const its = []; let e = null; for (const it of z.items) { if (e != null && it.x - e > z.L.size * 0.15 && !/^\s/.test(it.str)) its.push({ str: ' ', x: e, w: it.x - e }); its.push(it); e = it.x + it.w; } const rs = runsOf({ ...z.L, items: its }); if (k && runs.length && rs.length) { const l = runs.at(-1); if (/[a-z]-$/.test(l.t) && /^[a-z]/.test(rs[0].t)) l.t = l.t.slice(0, -1); else l.t += ' '; } runs.push(...rs); }); inner = runsXml(runs);
            }
            xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(w)}" w:type="dxa"/>${o.cs > 1 ? `<w:gridSpan w:val="${o.cs}"/>` : ''}${o.rs > 1 ? `<w:vMerge${q ? ' w:val="restart"' : ''}/>` : ''}${q?.lines[0]?.L.bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${q.lines[0].L.bg}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${jc ? `<w:jc w:val="${jc}"/>` : ''}</w:pPr>${inner}</w:p></w:tc>`; c += o.cs;
          }
          xml += '</w:tr>';
        });
        tables++; return xml + '</w:tbl>';
      };
      // write
      let prevBottom = Math.max(18, Math.min(72, items[0]?.top ?? 72));
      const topMargin = prevBottom;
      if (pn > 1 && !zones && !wasZones && cur && (Math.abs(PW - cur.w) > 2 || Math.abs(PH - cur.h) > 2)) { body.push(closeSect(cur)); cur = null; } // (a landscape sheet among upright ones keeps its shape)
      else if (pn > 1) body.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>');
      if (!zones && (!cur || wasZones)) cur = { w: PW, h: PH, top: topMargin, left };
      // ---- a page with things side by side (columns, drawings beside text, labels in the margin) – 2.48.0 ----
      // Flowing it stacked what sat side by side, and the page ran on over two or three Word pages. Such a page is laid
      // out as it is: each paragraph in a text frame where it was (its lines as they were), tables floating at their
      // place, pictures anchored to the page. The words stay words – editable – and one PDF page is one Word page.
      const extent = (p) => p.kind === 'img' || p.kind === 'gtable' ? [p.x, p.top, p.x + p.w, p.bottom] : p.kind === 'table' ? [p.cols[0] - 6, p.top, Math.max(...p.rows.flatMap(r => r.segs.map(s => s.x + s.w))) + 6, p.bottom]
        : p.kind === 'row' ? [p.segs[0].x, p.top, Math.max(...p.segs.map(s => s.x + s.w)), p.bottom] : [Math.min(...p.lines.map(l => l.x)), p.top, Math.max(...p.lines.map(l => l.x + l.w)), p.lines[p.lines.length - 1].bottom];
      const boxes = paras.map(extent);
      const sideBySide = boxes.some((a, i) => boxes.some((b, j) => j > i && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 4 && (a[2] + 4 < b[0] || b[2] + 4 < a[0])));
      // (content in the bottom margin – a footer – would flow over onto a page of its own: laid out as it is too)
      const lowDown = paras.some((q, k) => q.kind !== 'img' && q.kind !== 'gtable' && boxes[k][3] > PH - 40); // (words there; a full-page scan stays one inline picture)
      if (sideBySide || lowDown) {
        positioned++;
        const tw = (v) => Math.round(v * 20), emu = (v) => Math.round(v * 12700);
        const anchors = [], framed = [];
        // a line that would come out wider in Word than it was (the PDF set it a little tighter): its letters drawn a little
        // closer (Word's own character spacing), so it keeps to one line and does not push into what is below it
        const fit = (rs, width) => {
          let est = 0, n = 0;
          for (const r of rs) { const fam = /times|georgia|garamond|cambria|serif/i.test(r.f.font) ? 'Times' : /courier|mono|consol/i.test(r.f.font) ? 'Courier' : 'Helvetica'; const E = stdFont(fam, r.f.bold, r.f.italic); const t = r.t.replace(/\t/g, ''); try { est += E.widthOfTextAtSize(t.replace(/[^\x20-\x7e]/g, 'o'), r.v ? r.size * 0.65 : r.size); } catch { est += t.length * r.size * 0.5; } n += t.length; }
          if (n > 3 && est > width + 0.5) {
            const ratio = width / est;
            if (ratio < 0.95) { const sc = Math.max(55, Math.floor(ratio * 100)); for (const r of rs) r.sc = sc; } // (a condensed face shown in a normal one: the letters narrowed)
            else { const sp = Math.max(-20, Math.round((width - est) / n * 20)); for (const r of rs) r.sp = sp; } // (a little tighter)
          }
          return rs;
        };
        const frame = (x, y, w, inner, ppr = '') => `<w:p><w:pPr><w:framePr w:w="${tw(Math.max(12, Math.min(w, PW - x)))}" w:hAnchor="page" w:vAnchor="page" w:x="${tw(Math.max(0, x))}" w:y="${tw(Math.max(0, y))}" w:wrap="none"/>${ppr}</w:pPr>${inner}</w:p>`;
        for (const p of paras) {
          if (p.kind === 'img') {
            const bytes = await (p.fig ? renderPart(page, p.fig.box) : imageOf(page, p.id)).catch(() => null);
            if (!bytes) { warnings.push('Some pictures could not be carried over.'); continue; }
            media.push(bytes); const n = media.length, cx = emu(p.w), cy = emu(p.h);
            anchors.push(`<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${n}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(p.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(p.top)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${n}" name="Picture ${n}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.${extOf(bytes)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`);
            continue;
          }
          if (p.kind === 'gtable') { framed.push(gridXml(p, true)); continue; }
          if (p.kind === 'table') {
            const cols = p.cols, textRight = Math.max(...p.rows.flatMap(r => r.segs.map(s => s.x + s.w))) + 6, x0 = cols[0] - 5.4;
            // no rules drawn round it: pieces side by side (two columns, a label in the margin) rather than a table – each
            // piece goes where it was, in a frame of its own
            const tb = [cols[0] - 8 + vx0, vy1 - p.bottom - 3, textRight + vx0, vy1 - p.top + 3];
            const ruled = paths.filter(b => b[0] < tb[2] + 200 && b[2] > tb[0] && b[1] < tb[3] && b[3] > tb[1] && (b[2] - b[0] < 3 || b[3] - b[1] < 3)).length >= p.rows.length;
            if (!ruled) {
              for (const r of p.rows) for (const sg of r.segs) {
                const rs = fit(runsOf(sg.L), sg.w); let stops = [];
                if (LEAD.test(sg.L.str)) stops = leaderTabs(sg.L, rs).map(s => ({ ...s, pos: s.pos + left - sg.x }));
                framed.push(frame(sg.x, sg.top, sg.w * 1.12 + 6, runsXml(rs), `${tabsXml(stops)}<w:spacing w:before="0" w:after="0" w:line="${tw(sg.size * 1.17)}" w:lineRule="exact"/>`));
              }
              continue;
            }
            tables++;
            const widths = cols.map((x, k) => Math.max(18, (k + 1 < cols.length ? cols[k + 1] : textRight) - (k ? x : x0)));
            let xml = `<w:tbl><w:tblPr><w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="0" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="${tw(x0)}" w:tblpY="${tw(p.top)}"/><w:tblOverlap w:val="overlap"/><w:tblW w:w="${tw(widths.reduce((a, b) => a + b, 0))}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${tw(w)}"/>`).join('')}</w:tblGrid>`;
            // each row exactly as tall as it was (Word's own row height ran taller, and the table crept down over what follows)
            const gaps = p.rows.slice(1).map((r, k) => r.base - p.rows[k].base).filter(g => g > 0), rowH = (k) => gaps[k] ?? (gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : p.rows[k].size * 1.2);
            for (const [ri, r] of p.rows.entries()) {
              xml += `<w:tr><w:trPr><w:trHeight w:val="${tw(rowH(ri))}" w:hRule="exact"/></w:trPr>`; const cells = cols.map(() => []);
              for (const sgt of r.segs) { let k = 0; for (let c = 0; c < cols.length; c++) if (sgt.x >= cols[c] - 6) k = c; cells[k].push(sgt); }
              cells.forEach((cs, k) => {
                // (the pieces of a cell together fitted to the cell: a wrapped second line would be cut off by the exact row height)
                const rs = []; cs.forEach((sgt, j) => { if (j) rs.push({ ...runsOf(sgt.L)[0], t: ' ' }); rs.push(...runsOf(sgt.L)); });
                xml += `<w:tc><w:tcPr><w:tcW w:w="${tw(widths[k])}" w:type="dxa"/><w:tcMar><w:top w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${tw(rowH(ri))}" w:lineRule="exact"/></w:pPr>${runsXml(fit(rs, Math.max(6, widths[k] - 11)))}</w:p></w:tc>`; });
              xml += '</w:tr>';
            }
            framed.push(xml + '</w:tbl>');
            continue;
          }
          if (p.kind === 'row') {
            const x = p.segs[0].x, right = Math.max(...p.segs.map(s => s.x + s.w)), runs = p.segs.map(sg => fit(runsOf(sg.L), sg.w));
            const stops = p.segs.slice(1).map(sg => ({ pos: sg.x - x, dots: false }));
            p.segs.forEach((sg, k) => { if (LEAD.test(sg.L.str)) stops.push(...leaderTabs(sg.L, runs[k]).map(s => ({ ...s, pos: s.pos + left - x }))); });
            framed.push(frame(x, p.top, (right - x) * 1.15 + 6, p.segs.map((sg, k) => (k ? '<w:r><w:tab/></w:r>' : '') + runsXml(runs[k])).join(''), `${tabsXml(stops)}<w:spacing w:before="0" w:after="0" w:line="${tw(p.size * 1.17)}" w:lineRule="exact"/>`));
            continue;
          }
          // a paragraph: its lines as they were (a line break each), its line spacing kept exactly – split where the spacing
          // changes (lines going round a picture), as a frame keeps one spacing
          const parts = [[p.lines[0]]];
          for (let k = 1; k < p.lines.length; k++) { const cur = parts[parts.length - 1], g = p.lines[k].base - p.lines[k - 1].base, g0 = cur.length > 1 ? cur[1].base - cur[0].base : g; if (Math.abs(g - g0) > Math.max(0.8, g0 * 0.06) || Math.abs(p.lines[k].x - p.lines[k - 1].x) > p.size * 4) parts.push([p.lines[k]]); else cur.push(p.lines[k]); }
          if (parts.length > 1) { for (const ls of parts) paras.splice(paras.indexOf(p) + 1 + parts.indexOf(ls), 0, { ...p, lines: ls, gaps: ls.slice(1).map((l, k) => l.base - ls[k].base), top: ls[0].top, split: true }); continue; }
          const x = Math.min(...p.lines.map(l => l.x)), right = Math.max(...p.lines.map(l => l.x + l.w));
          const gap = p.gaps.length ? p.gaps.reduce((a, b) => a + b, 0) / p.gaps.length : p.size * 1.17;
          const ind = !p.center && !p.right && !p.list && p.lines.length > 1 && p.lines[0].x - x > p.size * 1.2 ? `<w:ind w:firstLine="${tw(p.lines[0].x - x)}"/>` : '';
          const hStyle = p.heading ? `<w:pStyle w:val="${p.heading}"/>` : '';
          const numPr = p.list ? `<w:numPr><w:ilvl w:val="${p.list.ilvl}"/><w:numId w:val="${p.list.numId}"/></w:numPr>` : '';
          const inner = p.lines.map((ln, k) => {
            let rs = fit(runsOf(ln.L), ln.w);
            if (k === 0 && p.list) rs = stripRunsPrefix(rs, p.list.prefixLen);
            let tabs = ''; if (LEAD.test(ln.L.str)) { const st = leaderTabs(ln.L, rs).map(s => ({ ...s, pos: s.pos + left - x })); tabs = st; }
            return (k ? '<w:r><w:br/></w:r>' : '') + runsXml(rs) + (tabs ? `<!--tabs:${JSON.stringify(tabs)}-->` : '');
          }).join('');
          const tabStops = []; const clean = inner.replace(/<!--tabs:(.*?)-->/g, (_, j) => { tabStops.push(...JSON.parse(j)); return ''; });
          framed.push(frame(x, p.top, (right - x) * 1.12 + 6, clean, `${hStyle}${numPr}${tabsXml(tabStops)}<w:spacing w:before="0" w:after="0" w:line="${tw(gap)}" w:lineRule="exact"/>${ind}`)); // (no alignment: the frame is where the lines were)
        }
        // the page's rules and bars (a header line, a footer bar, a column rule) – not part of any drawing above – drawn too,
        // each as a thin picture where it was
        const tblBoxes = paras.filter(q => q.kind === 'table').map(extent);
        const ruleBoxes = paths.filter(b => { const w = b[2] - b[0], h = b[3] - b[1]; return ((h < 6 && w > PW * 0.45) || (w < 6 && h > PH * 0.45)) && w * h < PW * PH * 0.45; })
          .filter(b => !tblBoxes.some(t => b[0] - vx0 >= t[0] - 8 && b[2] - vx0 <= t[2] + 8 && vy1 - b[3] >= t[1] - 8 && vy1 - b[1] <= t[3] + 8));
        const seenR = new Set();
        for (const b of ruleBoxes.slice(0, 40)) {
          const key = b.map(v => Math.round(v)).join(','); if (seenR.has(key)) continue; seenR.add(key);
          const box = [b[0] - 0.5, b[1] - 0.5, b[2] + 0.5, b[3] + 0.5], bytes = await renderPart(page, box, 3).catch(() => null); if (!bytes) continue;
          media.push(bytes); const n = media.length, x = box[0] - vx0, y = vy1 - box[3], cx = emu(box[2] - box[0]), cy = emu(box[3] - box[1]);
          anchors.push(`<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${n}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(y)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${n}" name="Rule ${n}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="rule${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`);
        }
        body.push(`<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${anchors.join('')}</w:p>`, ...framed);
        if (!lines.length && !images.length && !grids.length) warnings.push(`Page ${pn} is empty.`);
        if (pn === 1) first.margin = { top: topMargin, left };
        page.cleanup();
        continue;
      }
      const flow = async (paras, left, prevBottom) => { let n0 = body.length;
      for (const p of paras) {
        const before = Math.max(0, p.top - prevBottom);
        if (p.kind === 'img') {
          const it = p, bytes = await (it.fig ? renderPart(page, it.fig.box) : imageOf(page, it.id)).catch(() => null);
          if (!bytes) { warnings.push('Some pictures could not be carried over.'); continue; }
          media.push(bytes); const n = media.length, cx = Math.round(it.w * 12700), cy = Math.round(it.h * 12700);
          prevBottom = it.bottom;
          body.push(`<w:p><w:pPr><w:spacing w:before="${Math.round(before * 20)}" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="${Math.max(0, Math.round((it.x - left) * 20))}"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
          continue;
        }
        if (p.kind === 'gtable') { if (before > 2) body.push(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, Math.round(before * 20))}" w:lineRule="exact"/></w:pPr></w:p>`); body.push(gridXml(p)); prevBottom = p.bottom; continue; }
        if (p.kind === 'table') {
          tables++;
          const textRight = Math.max(...p.rows.flatMap(r => r.segs.map(s => s.x + s.w))) + 6, cols = p.cols;
          // ruled? (lines or thin boxes drawn over the table's area) – then the rules give its outer edges
          const tb = [cols[0] - 8 + vx0, vy1 - p.bottom - 3, textRight + vx0, vy1 - p.top + 3];
          const rules = paths.filter(b => b[0] < tb[2] + 200 && b[2] > tb[0] && b[1] < tb[3] && b[3] > tb[1] && (b[2] - b[0] < 3 || b[3] - b[1] < 3)); // rules: thin lines (or thin filled bars)
          const ruled = rules.length >= p.rows.length;
          const right = ruled ? Math.max(textRight, Math.max(...rules.map(b => b[2])) - vx0) : textRight + 12, x0 = ruled ? Math.min(cols[0] - 5.4, Math.min(...rules.map(b => b[0])) - vx0) : cols[0] - 5.4;
          const widths = cols.map((x, k) => Math.max(18, (k + 1 < cols.length ? cols[k + 1] : right) - (k ? x : x0)));
          const B = ruled ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('') + '</w:tblBorders>' : '';
          if (before > 2) body.push(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, Math.round(before * 20))}" w:lineRule="exact"/></w:pPr></w:p>`);
          let xml = `<w:tbl><w:tblPr><w:tblW w:w="${Math.round(widths.reduce((a, b) => a + b, 0) * 20)}" w:type="dxa"/><w:tblInd w:w="${Math.round(Math.max(0, x0 - left) * 20)}" w:type="dxa"/>${B}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${Math.round(w * 20)}"/>`).join('')}</w:tblGrid>`;
          const hasHeader = p.rows.length >= 2 && p.rows[0].segs.every(s => s.bold) && p.rows.slice(1).some(r => r.segs.some(s => !s.bold));
          for (const [ri, r] of p.rows.entries()) {
            const isHdr = hasHeader && ri === 0;
            xml += `<w:tr>${isHdr ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`;
            const cells = cols.map(() => []);
            for (const sgt of r.segs) { let k = 0; for (let c = 0; c < cols.length; c++) if (sgt.x >= cols[c] - 6) k = c; cells[k].push(sgt); }
            cells.forEach((cs, k) => { xml += `<w:tc><w:tcPr><w:tcW w:w="${Math.round(widths[k] * 20)}" w:type="dxa"/>${cs[0]?.L.bg || isHdr ? `<w:shd w:val="clear" w:color="auto" w:fill="${cs[0]?.L.bg || 'F2F2F2'}"/>` : ''}</w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${cs.map(sgt => runsXml(runsOf(sgt.L))).join('<w:r><w:t xml:space="preserve"> </w:t></w:r>')}</w:p></w:tc>`; });
            xml += '</w:tr>';
          }
          body.push(xml + '</w:tbl>'); prevBottom = p.bottom; continue;
        }
        if (p.kind === 'row') { // label … value on one line: tab stops at each part
          const segs = p.segs; prevBottom = p.bottom;
          // (a part with dot leaders inside – a contents row beside a margin label – gets its dot tabs too, 2.46.9)
          const stops = segs.slice(1).map(sg => ({ pos: sg.x - left, dots: false })), runs = segs.map(sg => runsOf(sg.L));
          segs.forEach((sg, k) => { if (LEAD.test(sg.L.str)) stops.push(...leaderTabs(sg.L, runs[k])); });
          body.push(`<w:p><w:pPr>${tabsXml(stops)}<w:spacing w:before="${Math.round(before * 20)}" w:after="0"/><w:ind w:left="${Math.max(0, Math.round((segs[0].x - left) * 20))}"/></w:pPr>${segs.map((sg, k) => (k ? '<w:r><w:tab/></w:r>' : '') + runsXml(runs[k])).join('')}</w:p>`);
          continue;
        }
        const L0 = p.lines[0];
        const avgGap = p.gaps.length ? p.gaps.reduce((a, b) => a + b, 0) / p.gaps.length : p.size * 1.17;
        const line = Math.round(Math.max(200, Math.min(600, avgGap / (p.size * 1.17) * 240)));
        prevBottom = p.lines[p.lines.length - 1].bottom;
        // the lines' runs, joined with a space (or a hyphen taken back when a word was split)
        let runs = [];
        p.lines.forEach((ln, k) => { const rs = runsOf(ln.L); if (k && runs.length) { const lr = runs[runs.length - 1]; if (/[a-z]-$/.test(lr.t) && /^[a-z]/.test(rs[0]?.t || '')) lr.t = lr.t.slice(0, -1); else lr.t += ' '; } runs.push(...rs); });
        if (p.list) runs = stripRunsPrefix(runs, p.list.prefixLen);
        const hStyle = p.heading ? `<w:pStyle w:val="${p.heading}"/>` : '';
        const numPr = p.list ? `<w:numPr><w:ilvl w:val="${p.list.ilvl}"/><w:numId w:val="${p.list.numId}"/></w:numPr>` : '';
        const ind = p.center || p.right || p.list ? '' : `<w:ind w:left="${Math.max(0, Math.round((p.x - left) * 20))}"/>`;
        const tabs = p.lines.length === 1 && LEAD.test(L0.L.str) ? tabsXml(leaderTabs(L0.L, runs)) : '';
        const air = Math.max(0, Math.min(p.size * 0.6, line / 240 * p.size * 1.17 - p.size)), over = Math.max(0, before - air);
        body.push(`<w:p><w:pPr>${hStyle}${numPr}${tabs}<w:spacing w:before="${Math.round(over * 20)}" w:after="0" w:line="${line}" w:lineRule="auto"/>${ind}${p.center ? '<w:jc w:val="center"/>' : p.right ? '<w:jc w:val="right"/>' : ''}</w:pPr>${runsXml(runs)}</w:p>`);
        void L0;
      }
      return body.length > n0; };
      if (!zones) await flow(paras, left, prevBottom);
      else {
        // a page set in columns (3.7.0): each stretch of it a section of its own, the columns real Word columns – its text reads on down one column and into the
        // next, and can be edited as such (before, every paragraph lay in a frame, left and right mixed line by line)
        columned++; const tw = (v) => Math.round(v * 20), L = Math.max(14, Math.min(...zones.flatMap(z => z.x.map(c => c[0])))), R = Math.max(...zones.flatMap(z => z.x.map(c => c[1])));
        // pictures side by side: one picture of them all (one under the other they ran on to the next page)
        const abreast = (part) => { const im = part.filter(i => i.kind === 'img'); if (im.length < 2) return part; const G = []; for (const i of im) { const g = G.find(g => g.some(q => Math.min(q.bottom, i.bottom) - Math.max(q.top, i.top) > Math.min(q.h, i.h) * 0.4)); g ? g.push(i) : G.push([i]); } const out = part.filter(i => i.kind !== 'img' || G.some(g => g.length === 1 && g[0] === i));
          for (const g of G.filter(g => g.length > 1)) { const x = Math.min(...g.map(i => i.x)), r = Math.max(...g.map(i => i.x + i.w)), top = Math.min(...g.map(i => i.top)), bottom = Math.max(...g.map(i => i.bottom)), box = [x + vx0, vy1 - bottom, r + vx0, vy1 - top]; if (out.some(i => i.kind === 'line' && i.x < r && i.x + i.w > x && i.top < bottom && i.bottom > top)) { out.push(...g); continue; } out.push({ kind: 'img', fig: { box, inside: [] }, x, w: r - x, h: bottom - top, top, bottom }); } return out.sort((a, b) => a.top - b.top || a.x - b.x); };
        const end = (z, gap = 0) => `<w:p><w:pPr><w:spacing w:before="${tw(Math.max(0, Math.min(200, gap - 2)))}" w:after="0" w:line="20" w:lineRule="exact"/><w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="${tw(PW)}" w:h="${tw(PH)}"${PW > PH ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(Math.max(0, topMargin - 14))}" w:right="${tw(Math.max(14, PW - R - 2))}" w:bottom="${tw(24)}" w:left="${tw(L)}" w:header="360" w:footer="360" w:gutter="0"/>${z.x.length > 1 ? `<w:cols w:num="${z.x.length}" w:equalWidth="0">${z.x.map((c, k) => `<w:col w:w="${tw((k + 1 < z.x.length ? c[1] : R + 2) - (k ? c[0] : L))}"${k + 1 < z.x.length ? ` w:space="${tw(z.x[k + 1][0] - c[1])}"` : ''}/>`).join('')}</w:cols>` : ''}</w:sectPr></w:pPr></w:p>`;
        if (pn > 1 && !wasZones) body.splice(body.length - 1, 0, closeSect(cur, 'continuous')); // (the pages before: a section of their own)
        for (const [k, z] of zones.entries()) {
          for (const [c, part] of z.items.entries()) {
            if (c) body.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="column"/></w:r></w:p>');
            const [x0, x1] = z.x[c]; if (part.length) await flow(gather(abreast(part), x0, x1 - x0, x0), z.x.length > 1 ? x0 : L, z.x.length > 1 ? Math.min(...z.items.flat().map(i => i.top)) : prevBottom);
          }
          prevBottom = Math.max(prevBottom, ...z.items.flat().map(i => i.bottom)); const nx = zones[k + 1], gap = nx ? Math.min(...nx.items.flat().map(i => i.top)) - Math.max(...z.items.flat().map(i => i.bottom)) : 0; if (gap > 6) body.push(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${tw(Math.min(260, gap - 3))}" w:lineRule="exact"/></w:pPr></w:p>`); body.push(end(z)); if (nx) prevBottom = Math.min(...nx.items.flat().map(i => i.top));
        }
      }
      wasZones = !!zones;
      if (!lines.length && !images.length && !grids.length) warnings.push(`Page ${pn} is empty.`);
      if (pn === 1) first.margin = { top: topMargin, left };
      page.cleanup();
    }
  } finally { await pdf.destroy(); }
  const extraNumIds = listRuns.numDefs;
  const m = first.margin || { top: 72, left: 72 };
  const sect = sectOf(cur || { w: first.w, h: first.h, top: m.top, left: m.left });
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  // the header and the footer: their lines, pieces on one line parted by tabs, the counting number a field
  const hf = (list, tag) => {
    const rows = []; for (const h of [...list].sort((a, b) => b.g.y - a.g.y || a.on[0].q.x - b.on[0].q.x)) { const r = rows[rows.length - 1]; r && Math.abs(r[0].g.y - h.g.y) < 3 ? r.push(h) : rows.push([h]); }
    const part = (h) => { const f = h.f || { font: 'Arial' }, rp = `<w:rPr><w:rFonts w:ascii="${esc(f.font)}" w:hAnsi="${esc(f.font)}" w:cs="${esc(f.font)}"/>${f.bold ? '<w:b/>' : ''}${f.italic ? '<w:i/>' : ''}<w:sz w:val="${Math.round(h.g.s * 2)}"/></w:rPr>`, run = (t) => t ? `<w:r>${rp}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>` : ''; let i = 0; return h.on[0].q.L.str.trim().split(/(\d+)/).map(t => { if (!/^\d+$/.test(t)) return run(t); const k = i++; return h.run[k] && !h.still[k] ? `<w:fldSimple w:instr=" PAGE ">${run(t)}</w:fldSimple>` : h.total[k] && h.run.some((r, j) => r && !h.still[j]) ? `<w:fldSimple w:instr=" NUMPAGES ">${run(t)}</w:fldSimple>` : run(t); }).join(''); };
    const PW = RH.W, left = m.left; return `<w:${tag} ${NS}>${rows.map(r => { const at = (h) => { const x = h.on[0].q.x, w = h.on[0].q.L.w; return Math.abs(x + w / 2 - PW / 2) < PW * 0.04 ? ['center', PW / 2] : x + w > PW - left - 12 && x > PW * 0.55 ? ['right', x + w] : ['left', x]; }, st = r.map(at), tabs = st.filter(([k, x], i) => i || k !== 'left').map(([k, x]) => `<w:tab w:val="${k}" w:pos="${Math.max(0, Math.round((x - left) * 20))}"/>`).join(''); return `<w:p><w:pPr>${r.some(h => h.rule) ? `<w:pBdr><w:${tag === 'hdr' ? 'bottom' : 'top'} w:val="single" w:sz="4" w:space="4" w:color="auto"/></w:pBdr>` : ''}${tabs ? `<w:tabs>${tabs}</w:tabs>` : ''}${st[0][0] === 'left' && st[0][1] > left + 2 ? `<w:ind w:left="${Math.round((st[0][1] - left) * 20)}"/>` : ''}</w:pPr>${r.map((h, i) => (i || st[0][0] !== 'left' ? '<w:r><w:tab/></w:r>' : '') + part(h)).join('')}</w:p>`; }).join('')}</w:${tag}>`;
  };
  const HF = RH ? [RH.head.length && ['header', hf(RH.head, 'hdr')], RH.foot.length && ['footer', hf(RH.foot, 'ftr')]].filter(Boolean) : [];
  const start = RH ? [...RH.foot, ...RH.head].flatMap(h => h.off.filter((_, i) => h.run[i] && !h.still[i]))[0] : null;
  // (every section names them; the first one says where the count begins)
  const withHF = (xml) => { if (!HF.length) return xml; let first = true; return xml.replace(/<w:sectPr>([\s\S]*?)<\/w:sectPr>/g, (_, q) => { q = q.replace(/w:header="\d+" w:footer="\d+"/, `w:header="${Math.round(Math.max(8, RH.headTop) * 20)}" w:footer="${Math.round(RH.footLow * 20)}"`).replace(/w:bottom="(\d+)"/, (a, b) => `w:bottom="${Math.max(+b, Math.round(RH.footHigh * 20))}"`).replace(/(<w:pgMar[^>]*>)/, first && start ? `$1<w:pgNumType w:start="${Math.max(0, 1 + start)}"/>` : '$1'); const o = `<w:sectPr>${HF.map(([k]) => `<w:${k}Reference w:type="default" r:id="rId_${k}"/>`).join('')}${q}${first && RH.skipFirst ? '<w:titlePg/>' : ''}</w:sectPr>`; first = false; return o; }); };
  // the document ends in columns: their section is the document's last one (an empty one after it could start a page of its own)
  let final = columned ? sect.replace('<w:sectPr>', '<w:sectPr><w:type w:val="continuous"/>') : sect; if (wasZones) { const q = /<w:sectPr>[\s\S]*<\/w:sectPr>/.exec(body[body.length - 1] || ''); if (q) { final = q[0]; body.pop(); } }
  const enc = new TextEncoder(), X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const bulletLvls = ['•', '◦', '▪', '•'].map((ch, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${ch}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * 720}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  const numAbs = (n) => `<w:abstractNum w:abstractNumId="${n.id}">` + [0, 1, 2, 3].map(i => { const q = n.lv.get(i) || { start: 1, fmt: ['decimal', 'lowerLetter', 'lowerRoman', 'decimal'][i], suf: '.' }; return `<w:lvl w:ilvl="${i}"><w:start w:val="${q.start}"/><w:numFmt w:val="${q.fmt}"/><w:lvlText w:val="%${i + 1}${q.suf}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * 720}" w:hanging="360"/></w:pPr></w:lvl>`; }).join('') + '</w:abstractNum>';
  const numberingXml = `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0">${bulletLvls}</w:abstractNum>${extraNumIds.map(numAbs).join('')}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${extraNumIds.map(n => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.id}"/></w:num>`).join('')}</w:numbering>`;
  const headingStyles = [
    ['Heading1', 'heading 1', 0, 32],
    ['Heading2', 'heading 2', 1, 26],
    ['Heading3', 'heading 3', 2, 22],
  ].map(([id, name, lvl, sz]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${lvl}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`).join('');
  const stylesXml = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headingStyles}</w:styles>`;
  const files = [
    { name: '[Content_Types].xml', bytes: enc.encode(X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' + HF.map(([k]) => `<Override PartName="/word/${k}1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${k}+xml"/>`).join('') + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>') },
    { name: '_rels/.rels', bytes: enc.encode(X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>') },
    { name: 'docProps/core.xml', bytes: enc.encode(X + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>PDF Studio</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`) },
    { name: 'word/_rels/document.xml.rels', bytes: enc.encode(X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' + HF.map(([k]) => `<Relationship Id="rId_${k}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${k}" Target="${k}1.xml"/>`).join('') + [...extLinks.entries()].map(([url, rid]) => `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(url)}" TargetMode="External"/>`).join('') + media.map((_, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.${extOf(media[i])}"/>`).join('') + '</Relationships>') },
    { name: 'word/styles.xml', bytes: enc.encode(X + stylesXml) },
    { name: 'word/numbering.xml', bytes: enc.encode(X + numberingXml) },
    { name: 'word/document.xml', bytes: enc.encode(X + `<w:document ${NS}><w:body>${withHF(body.join('') + final)}</w:body></w:document>`) },
    ...HF.map(([k, xml]) => ({ name: `word/${k}1.xml`, bytes: enc.encode(X + xml) })),
    ...media.map((b, i) => ({ name: `word/media/image${i + 1}.${extOf(b)}`, bytes: b })),
  ];
  const blob = makeZip(files);
  const wIn = +(first.w / 72).toFixed(2), hIn = +(first.h / 72).toFixed(2);
  const nearSz = (a, b, w, h) => (Math.abs(a - w) < 0.15 && Math.abs(b - h) < 0.15) || (Math.abs(a - h) < 0.15 && Math.abs(b - w) < 0.15);
  const sizeName = nearSz(wIn, hIn, 8.5, 11) ? 'Letter' : nearSz(wIn, hIn, 8.27, 11.69) ? 'A4' : nearSz(wIn, hIn, 8.5, 14) ? 'Legal' : nearSz(wIn, hIn, 11, 17) ? 'Tabloid' : null;
  const pageSize = sizeName ? `${sizeName} (${wIn} × ${hIn} in)` : `${wIn} × ${hIn} in`;
  return { blob: new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), warnings: [...new Set(warnings)], paragraphs: body.length, tables, pages: pdf.numPages, pageSize };
}

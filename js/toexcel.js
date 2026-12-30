// PDF → Excel, on the device. Each page becomes a worksheet laid out as the page is: its text lines are rows,
// pieces of a line set apart (table cells, label … value) go into columns found from where the page's multi-part
// rows line up – so tables land cell for cell. Numbers become real numbers (1,250.50 → 1250.5; (3.20) → −3.2;
// 12.5 % → 12.5; $1,200 → 1200), bold lines stay bold. Pictures, drawings and colours are not carried over.
import { pdfjsLib, PDFJS_OPTS } from './lib.js?v=3.13.1';
import { linesFromContent, readOrder } from './state.js?v=3.13.1';
import { rulesOf, gridsOf, gridRows, lineStr, upright, uprightM, withComments } from './word.js?v=3.13.1';
import { identifyFont } from './fontid.js?v=3.13.1';
import { makeXlsx, S_BOLD, decStyle, colName } from './xlsx.js?v=3.13.1';

// a cell's text → a number when it is one
// alone: the only piece on its line (not a table cell) – a number in brackets there is a reference dimension on a drawing,
// “(1.575)” inches under 40.00 mm, not a negative amount (2.46.9); in a table it stays an accountant's negative
// comma: the document writes its decimals with a comma (25,125 is 25.125 there, not twenty-five thousand)
export function cellValue(t, alone = false, comma = false) {
  if (comma) { const v = cellValue(String(t).replace(/\.(?=\d{3}(?!\d))/g, '').replace(/,(?=\d)/, '.'), alone); return typeof v === 'number' ? v : cellValue(t, alone) === v ? v : String(t).trim(); }
  const s = String(t).replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim(); if (!s) return '';
  if (alone && /^\(\s*[\d.,]+\s*\)$/.test(s) && !/\d[, \u00A0\u202F]\d{3}\b/.test(s)) return s;
  // scientific notation (e.g. 1.5e-3, -2.4E+05)
  if (/^[-+−–]?(?:(?:\d+\.\d*|\.\d+)[eE][-+−]?\d+|\d+[eE][-+−]\d+)$/.test(s)) { // (1E5 and 12E4 are codes, not 100000 and 120000)
    const v = Number(s.replace(/[−–]/g, '-'));
    if (isFinite(v)) return v;
  }
  // engineering fractions (e.g. 7/16, 1-7/16, 1 3/8) with binary denominators (2, 4, 8, 16, 32, 64) so dates stay text
  const fm = /^([-+−–])?\s*(?:([1-9]\d{0,2})[\s\-])?([1-9]\d{0,2})\s*\/\s*(2|4|8|16|32|64)$/.exec(s);
  if (fm) {
    const whole = fm[2] ? +fm[2] : 0, num = +fm[3], den = +fm[4];
    if (!fm[2] || num < den) {
      const v = whole + num / den;
      return fm[1] && fm[1] !== '+' ? -v : v;
    }
  }
  const m = /^(\(?)\s*([-+−–]?)\s*(?:(?:US|CA|AU)?[$€£¥₹])?\s*([-+−–]?)\s*([\d]{1,3}(?:[, \u00A0\u202F]\d{3})+|\d+)?([.,]\d+)?\s*(%?)\s*(\)?)$/.exec(s);
  if (!m || (!m[4] && !m[5])) return s;
  if (m[2] && m[3]) return s; // double sign
  if (!!m[1] !== !!m[7]) return s; // unmatched parenthesis (e.g. "1)")
  if (/^0\d/.test(m[4] || '') && !m[5]) return s; // 007, part numbers: keep as text
  if (/^0,\d{3}$/.test(m[4] || '') && !m[5]) return cellValue(s.replace(',', '.'), alone); // 0,125: nothing but a decimal comma (it came out as 125)
  if ((m[4] || '').replace(/\D/g, '').length + (m[5] || '').length > 16) return s; // (a serial number of 16 and more digits: Excel keeps 15, the rest turned to zeros)
  let int = (m[4] || '0').replace(/[, \u00A0\u202F]/g, ''), dec = m[5] || '';
  // "1,250" with a comma and three digits is a thousands separator; "12,5" (one or two digits) is a decimal comma
  if (dec.startsWith(',')) dec = '.' + dec.slice(1);
  const v = +(int + dec); if (!isFinite(v)) return s;
  const sign = m[2] || m[3];
  return (m[1] && m[7]) || sign === '-' || sign === '−' || sign === '–' ? -v : v;
}
const fixSym = (t) => t.replace(/[\uF000-\uF0FF]/g, (c) => ({ 0xF0B7: '•', 0xF0A7: '▪', 0xF0D8: '➢', 0xF0FC: '✓' })[c.charCodeAt(0)] || '•');
function splitLine(L, parted = () => false, comma = false) {
  const parts = []; let cur = null, end = -Infinity;
  for (const it of L.items) {
    if (!it.str.trim()) continue;
    const gap = cur ? it.x - end : 0;
    const numSplit = cur && gap > L.size * 0.65 && (typeof cellValue(cur.str, false, comma) === 'number' || typeof cellValue(it.str, false, comma) === 'number');
    if (cur && (gap > L.size * 1.2 || numSplit || gap > -1 && parted(end, it.x, L, gap > L.size * 0.45 || /\d$/.test(cur.str.trim()) || /^[-+−–±(]?\d/.test(it.str.trim())))) cur = null;
    if (!cur) { cur = { str: '', x0: it.x, x1: it.x, fontName: it.fontName || L.fontName, size: it.size || L.size }; parts.push(cur); }
    if (cur.str && it.x - end > L.size * 0.15 && !/\s$/.test(cur.str)) cur.str += ' ';
    cur.str += it.str; end = it.x + it.w; cur.x1 = end; (cur.its ??= []).push(it);
  }
  if (L.order) for (const p of parts) p.str = readOrder(p.its.flatMap((it, k) => k && it.x - (p.its[k - 1].x + p.its[k - 1].w) > L.size * 0.15 ? [{ str: ' ', x: it.x, w: 0 }, it] : [it])).map(i => i.str).join('').replace(/ {2,}/g, ' '); // (Arabic, Hebrew: as they are read)
  // dual-unit engineering dimensions: "10.87 (.428)" → two positive numeric cells (10.87 and .428, not accounting negative)
  for (let i = parts.length - 1; i >= 0; i--) {
    const pt = parts[i], raw = pt.str.trim();
    const dm = /^([-+−–]?(?:\d+(?:\.\d+)?|\.\d+))\s*\(\s*(\d+(?:\.\d+)?|\.\d+)\s*\)$/.exec(raw);
    if (!dm) continue;
    const mid = pt.x0 + (pt.x1 - pt.x0) * (dm[1].length / raw.length);
    parts.splice(i, 1, { ...pt, str: dm[1], x1: mid }, { ...pt, str: dm[2], x0: mid });
  }
  // dot leaders (a contents page, a price list – 2.46.9): the pieces either side are cells of their own, not one long
  // cell with the dots in it
  for (let i = parts.length - 1; i >= 0; i--) {
    const pt = parts[i]; if (!/\.{4,}/.test(pt.str)) continue;
    const n = pt.str.length, w = pt.x1 - pt.x0, X = (ch) => pt.x0 + w * ch / n, pcs = []; let at = 0;
    for (const m of pt.str.matchAll(/\s*\.{4,}\s*/g)) { if (m.index > at) pcs.push({ ...pt, str: pt.str.slice(at, m.index), x0: X(at), x1: X(m.index) }); at = m.index + m[0].length; }
    if (at < n) pcs.push({ ...pt, str: pt.str.slice(at), x0: X(at), x1: pt.x1 });
    if (pcs.length > 1) parts.splice(i, 1, ...pcs.filter(q => q.str.trim()));
  }
  // a list's bullet or number belongs with its text
  for (let i = parts.length - 2; i >= 0; i--) if (/^\s*([•▪◦‣\-–*\uF0B7\uF0A7]|\d{1,2}[.)]|[a-zA-Z][.)])\s*$/.test(parts[i].str)) { parts[i].str = parts[i].str.trim() + ' ' + parts[i + 1].str; parts[i].x1 = parts[i + 1].x1; parts.splice(i + 1, 1); }
  // "Inspector: Harsh Patel" → a label cell and a value cell (a short label ending in a colon; not times, not prose)
  for (let i = parts.length - 1; i >= 0; i--) {
    const pt = parts[i], raw = pt.str.trim(), m = /^([^:]{1,60}?):\s+(\S.*)$/.exec(raw);
    if (!m || /^\d+$/.test(m[1].trim()) || m[2].length > 60 || m[2].trim().split(/\s+/).length > 6 || /\.\s|[a-z]\.$/.test(m[2])) continue; // a sentence stays whole
    // a long run before the colon ("Part no. 007 Lot 42 Inspector: …"): the label is its last capitalised word(s),
    // the rest keeps a cell of its own
    let pre = '', lab = m[1].trim();
    const words = lab.split(/\s+/);
    if (words.length > 4) {
      let k = words.length; while (k > 0 && words.length - k < 3 && /^\p{Lu}/u.test(words[k - 1])) k--;
      if (k === words.length || k === 0 || /[.!?]$/.test(words[k - 1]) && words.slice(0, k).join(' ').split(/\s+/).length > 8) continue;
      pre = words.slice(0, k).join(' '); lab = words.slice(k).join(' ');
    }
    const n = pt.str.length, at = (t, from = 0) => pt.str.indexOf(t, from), w = pt.x1 - pt.x0;
    const li = pre ? at(lab, at(pre) + pre.length) : at(lab), vi = at(m[2], li + lab.length);
    const X = (ch) => pt.x0 + w * ch / n;
    parts.splice(i, 1, ...(pre ? [{ ...pt, str: pre, x1: X(at(pre) + pre.length), kv: 'pre' }] : []), { ...pt, str: lab + ':', x0: X(Math.max(0, li)), x1: X(li + lab.length + 1), kv: 'label' }, { ...pt, str: m[2], x0: X(vi), kv: 'value' });
  }
  return parts;
}
// a photographed or crooked page (3.6.0): its words run slightly up or down hill, and not all rows equally – a row came apart into two or three.
// How steep a row is, is learnt from neighbouring words (more and more distant ones), and each word put at the height it would have on a straight page.
// Typed pages have level rows: nothing is changed there.
export function straighten(tc0) {
  const flat = (t) => Math.abs(t[1]) > 1e-6 && Math.abs(t[1]) < Math.abs(t[0]) * 0.07 && t[0] > 0, tc = tc0.items.some(i => i.transform && flat(i.transform)) ? { ...tc0, items: tc0.items.map(i => i.transform && flat(i.transform) ? { ...i, transform: [Math.hypot(i.transform[0], i.transform[1]), 0, 0, Math.hypot(i.transform[2], i.transform[3]), i.transform[4], i.transform[5]] } : i) } : tc0; // (a word a degree or two off level is on a row all the same: it was left out as slanted text)
  const W = tc.items.filter(i => i.str?.trim() && i.transform && Math.abs(i.transform[1]) < Math.abs(i.transform[0]) * 0.12 && i.transform[0] > 0).map(i => ({ i, x0: i.transform[4], x1: i.transform[4] + i.width, y: i.transform[5], s: Math.hypot(i.transform[2], i.transform[3]) || 10 }));
  if (W.length < 12) return tc; const med = (a) => { const q = [...a].sort((p, r) => p - r); return q[q.length >> 1]; }, y0 = med(W.map(w => w.y)), x0 = med(W.map(w => w.x0)), Z = med(W.map(w => w.s)) * 1.4; /* (the size of invisible words is that of their letters, smaller than the type) */ let a = 0, b = 0; // slope at height y: a + b·(y − y0)
  const to = (w, x) => w.y - (a + b * (w.y - y0)) * (x - x0);
  for (const reach of [5, 12, 30, 60]) {
    const P = []; W.sort((p, q) => p.x0 - q.x0);
    for (const w of W) { const y = to(w, w.x1); let best = null; for (const q of W) { if (q === w || q.x0 < w.x1 - Z * 0.3 || q.x0 - w.x1 > Z * reach) continue; if (Math.abs(to(q, q.x0) - y) < Z * 0.42 && (!best || (reach > 12 ? q.x0 > best.x0 : q.x0 < best.x0))) best = q; } if (best && best.x0 - w.x0 > Z * 1.5) P.push([(w.y + best.y) / 2 - y0, (best.y - w.y) / ((best.x0 + best.x1) / 2 - (w.x0 + w.x1) / 2), best.x0 - w.x0]); }
    if (P.length < 8) return tc;
    // weighed by their length, those that fit badly left out
    let use = P; for (let k = 0; k < 3; k++) { let S = 0, Sy = 0, Ss = 0, Syy = 0, Sys = 0; for (const [y, s, d] of use) { S += d; Sy += d * y; Ss += d * s; Syy += d * y * y; Sys += d * y * s; } const D = S * Syy - Sy * Sy; b = D > S * S * 400 ? (S * Sys - Sy * Ss) / D : 0; a = (Ss - b * Sy) / S; const e = med(use.map(([y, s]) => Math.abs(s - a - b * y))) * 3 + 0.0004, n = use.filter(([y, s]) => Math.abs(s - a - b * y) < e); if (n.length < 8) break; use = n; }
  }
  if (Math.abs(a) > 0.1 || Math.abs(b) > 0.0005 || Math.abs(a) < 0.0006 && Math.abs(b) < 0.000002) return tc; // (hardly, or not at all: left as it is)
  for (const w of W) { const t = [...w.i.transform]; t[5] = to(w, (w.x0 + w.x1) / 2); w.t = t; } const by = new Map(W.map(w => [w.i, w.t]));
  return { ...tc, items: tc.items.map(i => by.has(i) ? { ...i, transform: by.get(i) } : i) };
}
export async function pdfToXlsx(pdfBytes, { onProgress, numbers: pageNo = null } = {}) { // pageNo: the pages' own numbers when only some are exported
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: pdfBytes.slice() }).promise;
  const sheets = []; let comma = false;
  { let c = 0, p = 0; for (let n = 1; n <= Math.min(pdf.numPages, 12); n++) for (const it of (await (await pdf.getPage(n)).getTextContent()).items) for (const w of (it.str || '').split(/\s+/)) { if (/^\D?\d+,(\d{1,2}|\d{4,})\D?$|^\D?0,\d+\D?$|\d\.\d{3},\d/.test(w)) c++; else if (/^\D?\d+\.\d+\D?$|\d,\d{3}\.\d/.test(w)) p++; } comma = c > p; }
  let cells = 0, numbers = 0, empty = 0, side = 0;
  try {
    for (let pn = 1; pn <= pdf.numPages; pn++) {
      onProgress?.(`Page ${pn} of ${pdf.numPages}…`);
      if (pn % 4 === 0) await new Promise(r => setTimeout(r, 0));
      const page = await pdf.getPage(pn);
      const ol = await page.getOperatorList(); // its fonts (bold / regular)
      // a scan made searchable: its words are invisible, set in the size of their letters as read – a little different for every word
      let seen = 0, hid = 0, mode = 0; ol.fnArray.forEach((f, i) => { if (f === pdfjsLib.OPS.setTextRenderingMode) mode = ol.argsArray[i][0]; else if (f === pdfjsLib.OPS.showText || f === pdfjsLib.OPS.showSpacedText) mode === 3 ? hid++ : seen++; }); const scan = hid > seen * 4;
      const lines = linesFromContent(straighten(upright(await withComments(await page.getTextContent(), page), page)), scan).filter(L => L.str.trim() && (L.angle === 0 || (side += 1, false)));
      const Z = scan && lines.length ? [...lines.map(L => L.size)].sort((a, b) => a - b)[lines.length >> 1] * 1.3 : 0; for (const L of lines) if (L.size < Z) L.size = Z;
      if (!lines.length) { empty++; sheets.push({ name: `Page ${pageNo?.[pn - 1] ?? pn}`, rows: [['(no text on this page – a picture or scan; use Searchable (OCR) first)']], widths: [60] }); page.cleanup(); continue; }
      const fcache = new Map();
      const bold = (name) => { if (!fcache.has(name)) { let fi = null; try { fi = page.commonObjs.get(name); } catch { } fcache.set(name, !!identifyFont(fi?.name || '', fi || {}, '').bold); } return fcache.get(name); };
      // where one cell ends and the next begins, though they nearly touch (a number set right beside a word set left, as Excel prints them):
      // an upright rule between them, or a place where pieces begin in row after row
      const rules = rulesOf(ol, (page.rotate || 0) % 360 ? uprightM(page) : [1, 0, 0, 1, 0, 0]), up = rules.V, v1 = page.getViewport({ scale: 1 }), grids = gridsOf(rules, v1.width * v1.height), starts = [];
      for (const L of lines) { let e = null; for (const it of L.items) { if (!it.str.trim()) continue; if (e != null) { const q = starts.find(z => Math.abs(z.x - it.x) < 0.8); q ? q.ys.push(L.y) : starts.push({ x: it.x, ys: [L.y] }); } e = it.x + it.w; } }
      const edges = starts.filter(q => q.ys.length >= 3 && q.ys.length >= 0.5 * lines.filter(L => L.x < q.x - 2 && L.x + L.w > q.x + 2 && L.y <= Math.max(...q.ys) + 1 && L.y >= Math.min(...q.ys) - 1).length
        && lines.filter(L => L.y <= Math.max(...q.ys) + 1 && L.y >= Math.min(...q.ys) - 1 && L.items.some(it => it.str.trim() && it.x < q.x - 1.5 && it.x + it.w > q.x + 1.5)).length <= q.ys.length * 0.1); // (no column begins where words of other rows run across: “Port depth” and “Wall thickness” under “Groove width”)
      const parted = (a, b, L, apart) => { const y = L.y + L.size * 0.3; return up.some(r => r[2] > a - 1 && r[0] < b + 1 && r[1] < y && r[3] > y) || apart && edges.some(q => Math.abs(q.x - b) < 0.8 && q.ys.some(v => Math.abs(v - L.y) < 0.5)); };
      // tables drawn with rules: cell for cell; a cell's wrapped words stay in it, merged cells stay merged
      const inG = (L) => grids.some(g => g.used && L.x + L.w / 2 > g.box[0] && L.x + L.w / 2 < g.box[2] && L.y + L.size * 0.3 > g.box[1] && L.y + L.size * 0.3 < g.box[3]);
      for (const g of grids) { const gr = gridRows(g, lines); if (gr.filter(r => r.cells.filter(c => c.lines.length).length > 1).length > 1) { g.used = true; g.rows = gr; } }
      // rows: lines on one baseline, top to bottom
      const rows = [];
      for (const L of lines.filter(L => !inG(L)).sort((a, b) => b.y - a.y || a.x - b.x)) {
        const r = rows[rows.length - 1];
        const segs = splitLine(L, parted, comma).map(s => ({ ...s, y: L.y }));
        if (r && Math.abs(r.y - L.y) < L.size * (scan ? 0.5 : 0.35)) r.segs.push(...segs); else rows.push({ y: L.y, size: L.size, segs });
      }
      rows.forEach(r => r.segs.sort((a, b) => a.x0 - b.x0));
      for (const g of grids) if (g.used) for (const gr of g.rows) rows.push({ y: gr.y, size: 10, segs: [], grid: g, gr });
      rows.sort((a, b) => b.y - a.y);
      // columns: where the pieces of multi-part rows (table rows, label … value) overlap, across the page; a row
      // with a piece as wide as a paragraph line is text, not a table row, and does not count
      const PW = page.getViewport({ scale: 1 }).width;
      const tableish = rows.filter(r => !r.grid && r.segs.length > 1 && r.segs.every(s => s.x1 - s.x0 < PW * 0.4 && !s.kv)); // (label: value pairs place themselves)
      const build0 = (rs) => { const sp = rs.flatMap(r => r.segs.map(s => [s.x0, s.x1])).sort((a, b) => a[0] - b[0]); const cs = []; for (const [a, b] of sp) { const c = cs[cs.length - 1]; if (c && a <= c[1] + 2) c[1] = Math.max(c[1], b); else cs.push([a, b]); } return cs; };
      // rows of three or more pieces set the columns; two-piece rows (label … value) join them unless a piece
      // would bridge two columns
      // (a heading over two columns joins them no more: it stands over two pieces of another row, 3 and more rows agreeing or not)
      const over = new Set(); for (const r of tableish) for (const sg of r.segs) if (tableish.some(q => q !== r && q.segs.filter(z => z.x0 < sg.x1 - 1 && z.x1 > sg.x0 + 1).length > 1)) over.add(sg);
      const build = (rs) => build0(rs.map(r => ({ segs: r.segs.filter(z => !over.has(z)) })));
      let cols = build(tableish.filter(r => r.segs.length > 2));
      const bridges = (sg) => cols.filter(c => sg.x0 < c[1] && sg.x1 > c[0]).length > 1;
      cols = build([...tableish.filter(r => r.segs.length > 2), ...tableish.filter(r => r.segs.length === 2 && !r.segs.some(bridges))]);
      if (!cols.length) cols.push([Math.min(...rows.flatMap(r => r.segs.map(s => s.x0)), page.getViewport({ scale: 1 }).width), Infinity]);
      // a heading set left over right-aligned numbers makes two neighbouring columns that never share a row: one
      const startCol = (cs, sg) => { let k = 0; for (let i = 0; i < cs.length; i++) if (sg.x0 >= cs[i][0] - 3) k = i; return k; };
      const multi = rows.filter(r => !r.grid && r.segs.length > 1);
      for (let i = 0; i < cols.length - 1;) {
        const shared = multi.some(r => { const ks = r.segs.map(sg => startCol(cols, sg)); return ks.includes(i) && ks.includes(i + 1); });
        if (!shared && cols[i + 1][0] - cols[i][1] < 60) { cols[i] = [cols[i][0], Math.max(cols[i][1], cols[i + 1][1])]; cols.splice(i + 1, 1); } else i++;
      }
      // a piece goes in the column it starts in (a right-aligned number: the column it overlaps)
      const colOf = (sg, alone) => { let k = startCol(cols, sg); if (alone) return k; for (let i = k + 1; i < cols.length; i++) if (sg.x0 < cols[i][1] && sg.x1 > cols[i][0] && sg.x1 - sg.x0 < PW * 0.4) k = i; return k; };
      const out = [], widths = cols.map(() => 6), merges = [];
      // (rows equally far apart – a table with tall rows – are not parted by empty ones, 3.6.0)
      const gapAt = (i) => i > 0 && i < rows.length ? rows[i - 1].y - rows[i].y : Infinity, even = (i) => gapAt(i) < 1.4 * Math.min(gapAt(i - 1), gapAt(i + 1));
      let prevY = null;
      for (const r of rows) {
        if (r.gr) {
          if (prevY != null && rows[rows.indexOf(r) - 1]?.grid !== r.grid && prevY - r.y > r.gr.h / 2 + 16) out.push([]);
          prevY = r.y - r.gr.h / 2; const row = [];
          for (const c of r.gr.cells) {
            while (widths.length <= c.c) widths.push(6);
            if (c.cs > 1 || c.rs > 1) merges.push({ r: out.length, c: c.c, rs: r.grid.rows.filter(q => q.r >= r.gr.r && q.r < r.gr.r + c.rs).length, cs: c.cs });
            if (!c.lines.length) continue; const t = fixSym(c.lines.map(lineStr).join(' ')).replace(/(\p{Ll})- (?=\p{Ll})/gu, '$1').trim(), v = cellValue(t, false, comma), b = c.lines.every(z => bold(z.L.fontName));
            row[c.c] = typeof v === 'number' && /%\s*\)?$/.test(t) ? { v: v / 100, s: /[.,]\d/.test(t) ? 11 : 10 } : b ? { v, s: S_BOLD } : typeof v === 'number' && decStyle(t) ? { v, s: decStyle(t) } : v; cells++; if (typeof v === 'number') numbers++;
            if (c.cs === 1) widths[c.c] = Math.max(widths[c.c], Math.min(60, Math.max(...c.lines.map(z => lineStr(z).length)) + 2));
          }
          out.push(Array.from(row, x => x ?? '')); continue;
        }
        // a wide gap between lines: keep an empty row, as on the page
        if (prevY != null && prevY - r.y > r.size * 2.6 && !even(rows.indexOf(r))) out.push([]);
        prevY = r.y;
        const row = [];
        let lastK = -1;
        for (const sg of r.segs) {
          // a value after its "Label:" goes in the next column (labels of different lengths still line up)
          let k = sg.kv === 'value' ? lastK + 1 : sg.kv === 'label' ? Math.max(colOf(sg, true), lastK + 1) : sg.kv === 'pre' ? Math.max(colOf(sg, true), lastK + 1) : Math.max(colOf(sg, r.segs.length === 1), lastK + 1 > 0 && r.segs.some(x => x.kv) ? lastK + 1 : 0);
          const v = cellValue(fixSym(sg.str), r.segs.length === 1, comma), b = bold(sg.fontName);
          const prev = row[k];
          // never concatenate two separate numeric cells into a text string if a column collision occurs
          if (prev != null && prev !== '' && (typeof v === 'number' || typeof (typeof prev === 'object' ? prev.v : prev) === 'number')) k = Math.max(k + 1, lastK + 1);
          lastK = k; while (widths.length <= k) widths.push(6);
          const cur = row[k];
          if (cur != null && cur !== '') { const pv = typeof cur === 'object' ? cur.v : cur; row[k] = { v: String(pv) + ' ' + fixSym(sg.str), s: b ? S_BOLD : 0 }; }
          else if (typeof v === 'number' && /%\s*\)?$/.test(sg.str.trim())) row[k] = { v: v / 100, s: /[.,]\d/.test(sg.str) ? 11 : 10 }; // 12.5 % → 0.125 shown 12.50 %
          else row[k] = b ? { v, s: S_BOLD } : typeof v === 'number' && decStyle(sg.str) ? { v, s: decStyle(sg.str) } : v;
          widths[k] = Math.max(widths[k], Math.min(60, String(sg.str).length + 2));
        }
        const finalRow = Array.from(row, x => x ?? '');
        for (const c of finalRow) {
          const cv = c && typeof c === 'object' ? c.v : c;
          if (cv !== '' && cv != null) { cells++; if (typeof cv === 'number') numbers++; }
        }
        out.push(finalRow);
      }
      sheets.push({ name: `Page ${pageNo?.[pn - 1] ?? pn}`, rows: out, widths, merges: merges.map(m => `${colName(m.c)}${m.r + 1}:${colName(m.c + m.cs - 1)}${m.r + m.rs}`) });
      page.cleanup();
    }
  } finally { await pdf.destroy(); }
  const left = ['Pictures, drawings and colours.']; if (empty) left.push(`${empty} page${empty > 1 ? 's have' : ' has'} no text (pictures or scans): make the PDF searchable first.`); if (side) left.push(`${side} line${side > 1 ? 's' : ''} of sideways text.`);
  return { blob: makeXlsx(sheets), sheets: sheets.length, cells, numbers, empty, left };
}

// PDF → Excel, on the device. Each page becomes a worksheet laid out as the page is: its text lines are rows,
// pieces of a line set apart (table cells, label … value) go into columns found from where the page's multi-part
// rows line up – so tables land cell for cell. Numbers become real numbers (1,250.50 → 1250.5; (3.20) → −3.2;
// 12.5 % → 12.5; $1,200 → 1200), bold lines stay bold. Pictures, drawings and colours are not carried over.
import { pdfjsLib, PDFJS_OPTS } from './lib.js?v=2.46.9';
import { linesFromContent } from './state.js?v=2.46.9';
import { identifyFont } from './fontid.js?v=2.46.9';
import { makeXlsx, S_BOLD, decStyle } from './xlsx.js?v=2.46.9';

// a cell's text → a number when it is one
// alone: the only piece on its line (not a table cell) – a number in brackets there is a reference dimension on a drawing,
// “(1.575)” inches under 40.00 mm, not a negative amount (2.46.9); in a table it stays an accountant's negative
export function cellValue(t, alone = false) {
  const s = String(t).trim(); if (!s) return '';
  if (alone && /^\(\s*[\d.,]+\s*\)$/.test(s) && !/\d[, ]\d{3}\b/.test(s)) return s;
  const m = /^(\(?)\s*([-+−]?)\s*[$€£¥]?\s*([\d]{1,3}(?:[,  ]\d{3})+|\d+)?([.,]\d+)?\s*(%?)\s*(\)?)$/.exec(s);
  if (!m || (!m[3] && !m[4])) return s;
  if (/^0\d/.test(m[3] || '') && !m[4]) return s; // 007, part numbers: keep as text
  if (m[1] && !m[6]) return s;
  let int = (m[3] || '0').replace(/[,  ]/g, ''), dec = m[4] || '';
  // "1,250" with a comma and three digits is a thousands separator; "12,5" (one or two digits) is a decimal comma
  if (dec.startsWith(',')) dec = '.' + dec.slice(1);
  const v = +(int + dec); if (!isFinite(v)) return s;
  return (m[1] && m[6]) || m[2] === '-' || m[2] === '−' ? -v : v;
}
const fixSym = (t) => t.replace(/[\uF000-\uF0FF]/g, (c) => ({ 0xF0B7: '•', 0xF0A7: '▪', 0xF0D8: '➢', 0xF0FC: '✓' })[c.charCodeAt(0)] || '•');
function splitLine(L) {
  const parts = []; let cur = null, end = -Infinity;
  for (const it of L.items) {
    if (!it.str.trim()) continue;
    if (cur && it.x - end > L.size * 1.2) cur = null;
    if (!cur) { cur = { str: '', x0: it.x, x1: it.x, fontName: it.fontName || L.fontName, size: it.size || L.size }; parts.push(cur); }
    if (cur.str && it.x - end > L.size * 0.15 && !/\s$/.test(cur.str)) cur.str += ' ';
    cur.str += it.str; end = it.x + it.w; cur.x1 = end;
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
export async function pdfToXlsx(pdfBytes, { onProgress } = {}) {
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: pdfBytes.slice() }).promise;
  const sheets = []; let cells = 0, numbers = 0, empty = 0;
  try {
    for (let pn = 1; pn <= pdf.numPages; pn++) {
      onProgress?.(`Page ${pn} of ${pdf.numPages}…`);
      const page = await pdf.getPage(pn);
      await page.getOperatorList(); // its fonts (bold / regular)
      const lines = linesFromContent(await page.getTextContent()).filter(L => L.angle === 0 && L.str.trim());
      if (!lines.length) { empty++; sheets.push({ name: `Page ${pn}`, rows: [['(no text on this page – a picture or scan; use Searchable (OCR) first)']], widths: [60] }); page.cleanup(); continue; }
      const fcache = new Map();
      const bold = (name) => { if (!fcache.has(name)) { let fi = null; try { fi = page.commonObjs.get(name); } catch { } fcache.set(name, !!identifyFont(fi?.name || '', fi || {}, '').bold); } return fcache.get(name); };
      // rows: lines on one baseline, top to bottom
      const rows = [];
      for (const L of [...lines].sort((a, b) => b.y - a.y || a.x - b.x)) {
        const r = rows[rows.length - 1];
        const segs = splitLine(L).map(s => ({ ...s, y: L.y }));
        if (r && Math.abs(r.y - L.y) < L.size * 0.35) r.segs.push(...segs); else rows.push({ y: L.y, size: L.size, segs });
      }
      rows.forEach(r => r.segs.sort((a, b) => a.x0 - b.x0));
      // columns: where the pieces of multi-part rows (table rows, label … value) overlap, across the page; a row
      // with a piece as wide as a paragraph line is text, not a table row, and does not count
      const PW = page.view[2] - page.view[0];
      const tableish = rows.filter(r => r.segs.length > 1 && r.segs.every(s => s.x1 - s.x0 < PW * 0.4 && !s.kv)); // (label: value pairs place themselves)
      const build = (rs) => { const sp = rs.flatMap(r => r.segs.map(s => [s.x0, s.x1])).sort((a, b) => a[0] - b[0]); const cs = []; for (const [a, b] of sp) { const c = cs[cs.length - 1]; if (c && a <= c[1] + 2) c[1] = Math.max(c[1], b); else cs.push([a, b]); } return cs; };
      // rows of three or more pieces set the columns; two-piece rows (label … value) join them unless a piece
      // would bridge two columns
      let cols = build(tableish.filter(r => r.segs.length > 2));
      const bridges = (sg) => cols.filter(c => sg.x0 < c[1] && sg.x1 > c[0]).length > 1;
      cols = build([...tableish.filter(r => r.segs.length > 2), ...tableish.filter(r => r.segs.length === 2 && !r.segs.some(bridges))]);
      if (!cols.length) cols.push([Math.min(...rows.flatMap(r => r.segs.map(s => s.x0))), Infinity]);
      // a heading set left over right-aligned numbers makes two neighbouring columns that never share a row: one
      const startCol = (cs, sg) => { let k = 0; for (let i = 0; i < cs.length; i++) if (sg.x0 >= cs[i][0] - 3) k = i; return k; };
      const multi = rows.filter(r => r.segs.length > 1);
      for (let i = 0; i < cols.length - 1;) {
        const shared = multi.some(r => { const ks = r.segs.map(sg => startCol(cols, sg)); return ks.includes(i) && ks.includes(i + 1); });
        if (!shared && cols[i + 1][0] - cols[i][1] < 60) { cols[i] = [cols[i][0], Math.max(cols[i][1], cols[i + 1][1])]; cols.splice(i + 1, 1); } else i++;
      }
      // a piece goes in the column it starts in (a right-aligned number: the column it overlaps)
      const colOf = (sg, alone) => { let k = startCol(cols, sg); if (alone) return k; for (let i = k + 1; i < cols.length; i++) if (sg.x0 < cols[i][1] && sg.x1 > cols[i][0] && sg.x1 - sg.x0 < PW * 0.4) k = i; return k; };
      const out = [], widths = cols.map(() => 6);
      let prevY = null;
      for (const r of rows) {
        // a wide gap between lines: keep an empty row, as on the page
        if (prevY != null && prevY - r.y > r.size * 2.6) out.push([]);
        prevY = r.y;
        const row = [];
        let lastK = -1;
        for (const sg of r.segs) {
          // a value after its "Label:" goes in the next column (labels of different lengths still line up)
          const k = sg.kv === 'value' ? lastK + 1 : sg.kv === 'label' ? Math.max(colOf(sg, true), lastK + 1) : sg.kv === 'pre' ? Math.max(colOf(sg, true), lastK + 1) : Math.max(colOf(sg, r.segs.length === 1), lastK + 1 > 0 && r.segs.some(x => x.kv) ? lastK + 1 : 0);
          lastK = k; while (widths.length <= k) widths.push(6); const v = cellValue(fixSym(sg.str), r.segs.length === 1), b = bold(sg.fontName);
          const prev = row[k];
          if (prev != null && prev !== '') { const pv = typeof prev === 'object' ? prev.v : prev; row[k] = { v: String(pv) + ' ' + fixSym(sg.str), s: b ? S_BOLD : 0 }; }
          else if (typeof v === 'number' && /%\s*\)?$/.test(sg.str.trim())) row[k] = { v: v / 100, s: /[.,]\d/.test(sg.str) ? 11 : 10 }; // 12.5 % → 0.125 shown 12.50 %
          else row[k] = b ? { v, s: S_BOLD } : typeof v === 'number' && decStyle(sg.str) ? { v, s: decStyle(sg.str) } : v;
          if (typeof v === 'number') numbers++; cells++;
          widths[k] = Math.max(widths[k], Math.min(60, String(sg.str).length + 2));
        }
        out.push(Array.from(row, x => x ?? ''));
      }
      sheets.push({ name: `Page ${pn}`, rows: out, widths });
      page.cleanup();
    }
  } finally { await pdf.destroy(); }
  return { blob: makeXlsx(sheets), sheets: sheets.length, cells, numbers, empty };
}

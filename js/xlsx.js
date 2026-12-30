// Spreadsheets on the device: a small .xlsx writer (inline strings, numbers as numbers, a few styles, column
// widths, frozen header) and a reader for the first worksheet of an .xlsx, plus CSV. Used by the exports (the
// table, import measured values) and PDF → Excel.
import { makeZip } from './lib.js?v=3.14.0';
import { readZip } from './word.js?v=3.14.0';

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const colName = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
// styles: 0 normal, 1 bold header (grey fill), 2 PASS (green text), 3 FAIL (red bold, pink fill), 4 bold, 5 wrap
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="0.000"/><numFmt numFmtId="166" formatCode="0.0000"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><color rgb="FF1A7F37"/><b/><sz val="11"/><name val="Calibri"/></font><font><color rgb="FFC62828"/><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8E8EE"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE7E7"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFB0B0B8"/></left><right style="thin"><color rgb="FFB0B0B8"/></right><top style="thin"><color rgb="FFB0B0B8"/></top><bottom style="thin"><color rgb="FFB0B0B8"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="12"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fontId="2" borderId="1" applyFont="1" applyBorder="1"/><xf fontId="3" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fontId="1" applyFont="1"/><xf borderId="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="2" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/><xf numFmtId="10" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
export const S_HEAD = 1, S_PASS = 2, S_FAIL = 3, S_BOLD = 4, S_CELL = 5;
// a number shown with the decimals it was written with (1.250 stays 1.250): style for 1–4 decimals
export const decStyle = (text) => { const d = (/[.,](\d+)\s*%?\)?$/.exec(String(text).trim())?.[1] || '').length; return d >= 1 && d <= 4 ? 5 + d : 0; };
// sheets: [{ name, rows: [[value | {v, s}]], widths: [chars], freeze: rows }]
export function makeXlsx(sheets) {
  const enc = new TextEncoder(), X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const files = [];
  const names = sheets.map((sh, i) => (sh.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  sheets.forEach((sh, si) => {
    let x = `${X}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`;
    if (sh.freeze) x += `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
    if (sh.widths?.length) x += '<cols>' + sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, Math.min(80, w))}" customWidth="1"/>`).join('') + '</cols>';
    x += '<sheetData>';
    sh.rows.forEach((row, ri) => {
      x += `<row r="${ri + 1}">`;
      row.forEach((cell, ci) => {
        if (cell == null || cell === '') return;
        const c = typeof cell === 'object' && !(cell instanceof Date) ? cell : { v: cell }, ref = colName(ci) + (ri + 1), st = c.s ? ` s="${c.s}"` : '';
        if (typeof c.v === 'number' && isFinite(c.v)) x += `<c r="${ref}"${st}><v>${c.v}</v></c>`;
        else if (c.v == null || c.v === '') x += c.s ? `<c r="${ref}"${st}/>` : '';
        else x += `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
      });
      x += '</row>';
    });
    x += '</sheetData>';
    if (sh.merges?.length) x += `<mergeCells count="${sh.merges.length}">` + sh.merges.map(m => `<mergeCell ref="${m}"/>`).join('') + '</mergeCells>';
    x += '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>';
    if (sh.landscape) x += '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
    x += '</worksheet>';
    files.push({ name: `xl/worksheets/sheet${si + 1}.xml`, bytes: enc.encode(x) });
  });
  files.unshift(
    { name: '[Content_Types].xml', bytes: enc.encode(X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>') },
    { name: '_rels/.rels', bytes: enc.encode(X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { name: 'xl/workbook.xml', bytes: enc.encode(X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', bytes: enc.encode(X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', bytes: enc.encode(STYLES) },
  );
  return new Blob([makeZip(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- reading ----------
// → rows of cell values (strings or numbers), first worksheet
export async function readXlsx(bytes) {
  const z = await readZip(bytes), dp = new DOMParser(), dec = new TextDecoder();
  const xml = async (n) => { const g = z.get(n); return g ? dp.parseFromString(dec.decode(await g()), 'application/xml') : null; };
  const shared = [];
  const ss = await xml('xl/sharedStrings.xml');
  if (ss) for (const si of ss.getElementsByTagNameNS('*', 'si')) shared.push([...si.getElementsByTagNameNS('*', 't')].filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join(''));
  // the first sheet in the workbook's order
  let path = 'xl/worksheets/sheet1.xml';
  const wb = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels');
  const first = wb?.getElementsByTagNameNS('*', 'sheet')[0], rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  if (rid && rels) { const r = [...rels.getElementsByTagName('Relationship')].find(r => r.getAttribute('Id') === rid); if (r) path = 'xl/' + r.getAttribute('Target').replace(/^\/?xl\//, ''); }
  const sh = await xml(path); if (!sh) throw new Error('the spreadsheet has no worksheet');
  const rows = [];
  for (const row of sh.getElementsByTagNameNS('*', 'row')) {
    const r = +row.getAttribute('r') - 1, out = [];
    for (const c of row.getElementsByTagNameNS('*', 'c')) {
      const ref = c.getAttribute('r') || '', col = ref.replace(/\d+/g, '').split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const t = c.getAttribute('t'), v = c.getElementsByTagNameNS('*', 'v')[0]?.textContent;
      let val = '';
      if (t === 's') val = shared[+v] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagNameNS('*', 't')].map(x => x.textContent).join('');
      else if (t === 'str' || t === 'e') val = v ?? '';
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else val = v == null ? '' : isFinite(+v) ? +v : v;
      out[col >= 0 ? col : out.length] = val;
    }
    rows[r >= 0 ? r : rows.length] = Array.from(out, x => x ?? '');
  }
  return Array.from(rows, x => x || []);
}
// a .csv as text: UTF-8, or what Excel itself writes on Windows (its own code page, or “Unicode text”) – Ø ± ° came out as �
export function csvText(u8) {
  if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8); if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); }
}
export function readCsv(text, { raw = false } = {}) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '', delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true; else if (ch === delim) { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(v => { const t = v.trim(); return raw ? t : t !== '' && isFinite(+t.replace(',', '.')) && /^[-+]?[\d.,]+([eE][-+]?\d+)?$/.test(t) ? +t.replace(',', '.') : t; }));
}

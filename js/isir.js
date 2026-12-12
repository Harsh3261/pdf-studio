// Balloon / ISIR (PPAP dimensional results), on the device. Tap a dimension → a balloon numbered 1, 2, 3… across the
// whole drawing (deleting one renumbers the rest); each balloon has a spec – typed once: characteristic, nominal and
// ± tolerance (or min / max), basic / reference, or a pass / fail check – and up to 5 measured values that are judged
// against it as they are typed. Export = the ballooned drawing pages followed by ISIR table pages, one PDF.
import { el, $, PL, fontkit, baseName, svgEl } from './lib.js?v=2.46.9';
import { S, checkpoint, emit, onChange, setBalloonLook, bLabel, textLines, ocrLines } from './state.js?v=2.46.9';
import { redrawAll, V } from './viewer.js?v=2.46.9';
import { select } from './tools.js?v=2.46.9';
import { openSheet, closeSheet, toast, deliverFile, swatches } from './ui.js?v=2.46.9';
import { icon } from './icons.js?v=2.46.9';

export const SAMPLES = 5;
const order = (a, b) => (a.free && !/^\d/.test(a.label) ? 1 : 0) - (b.free && !/^\d/.test(b.label) ? 1 : 0) || a.n - b.n || (a.free ? 1 : 0) - (b.free ? 1 : 0) || String(a.sub || a.label || '').localeCompare(String(b.sub || b.label || ''), undefined, { numeric: true });
export const balloons = () => S.pages.flatMap((e, pi) => e.objs.filter(o => o.balloon).map(o => ({ o, pi }))).sort((a, b) => order(a.o, b.o));
// keep the numbers 1…N without gaps (after a balloon is deleted or undone)
export function renumber() {
  // numbers close up (1 2 4 → 1 2 3); sub-balloons follow their number (4a → 3a); Custom balloons stay as typed
  // (a label typed in a numbered balloon's sheet only changes what it shows; it keeps its place in the numbering)
  // A balloon whose number + letter is already taken (a page was duplicated) goes to the end, after the originals.
  const seen = new Set(), keep = [], dup = [];
  S.pages.forEach((e, pi) => e.objs.forEach(o => { if (!o.balloon || o.free) return; const k = o.n + '|' + (o.sub || ''); (seen.has(k) ? dup : keep).push(o); seen.add(k); }));
  const ns = [...new Set(keep.map(o => o.n))].sort((a, b) => a - b), map = new Map(ns.map((n, i) => [n, i + 1]));
  let changed = false, next = ns.length;
  for (const o of keep) { const v = map.get(o.n); if (o.n !== v) { o.n = v; changed = true; } }
  const dmap = new Map(); for (const o of dup) { if (!dmap.has(o.n)) dmap.set(o.n, ++next); const v = dmap.get(o.n); if (o.n !== v) { o.n = v; changed = true; } }
  return changed;
}
// a deleted / undone balloon closes the gap in the numbering; the open table follows at once
let fixing = false, lastBuild = null;
export { bLabel };
onChange((kind) => {
  if (fixing || !['objs', 'all', 'pages'].includes(kind)) return;
  fixing = true;
  try {
    if (renumber()) redrawAll();
    const sh = document.querySelector('#sheet[data-kind="isir"]');
    if (sh && !sh.hidden && !sh.contains(document.activeElement?.closest?.('input') || null)) openIsir(lastBuild);
  } finally { fixing = false; }
});
const num = (v) => { const s = String(v ?? '').trim().replace(',', '.'); return s === '' || isNaN(+s) ? null : +s; };
// the limits a value must fall in (null when the spec has none to judge by)
// decimals written in a value ("4.500" → 3): limits keep them, so 4.500 is not shown as 4.5
const decs = (...v) => Math.min(6, Math.max(0, ...v.map(x => (/[.,](\d+)\s*$/.exec(String(x ?? '').trim())?.[1] || '').length)));
export function limits(sp) {
  if (sp.kind === 'minmax') { const lo = num(sp.min), hi = num(sp.max); return lo == null && hi == null ? null : { lo, hi, d: decs(sp.min, sp.max) }; }
  if (sp.kind !== 'tol') return null;
  const n = num(sp.nom); if (n == null) return null;
  const p = num(sp.plus), m = num(sp.minus);
  // no tolerance typed (a general tolerance applies): nothing to judge against yet – never "exactly the nominal"
  if (p == null && m == null) return null;
  return { lo: n - Math.abs(m ?? p ?? 0), hi: n + Math.abs(p ?? 0), d: decs(sp.nom, sp.plus, sp.minus) };
}
export const fmtL = (v, L) => v == null ? '' : L?.d ? (+v).toFixed(L.d) : fmt(v);
// one measured value → 'pass' | 'fail' | null (not entered / not judged)
export function judge(sp, v) {
  if (sp.kind === 'attr') return v === 'OK' ? 'pass' : v === 'NG' ? 'fail' : null;
  const L = limits(sp), x = num(v); if (!L || x == null) return null;
  const e = 1e-9; return (L.lo == null || x >= L.lo - e) && (L.hi == null || x <= L.hi + e) ? 'pass' : 'fail';
}
export function result(o) {
  if (o.spec.kind === 'ref') return 'ref';
  const r = (o.actual || []).map(v => judge(o.spec, v)).filter(Boolean);
  return !r.length ? 'open' : r.includes('fail') ? 'fail' : 'pass';
}
const fmt = (v) => (v == null ? '' : String(+(+v).toFixed(6)));
export function specText(sp) {
  if (sp.kind === 'ref') return `${sp.nom || ''} ${sp.unit || ''} (basic / ref.)`.trim();
  if (sp.kind === 'attr') return 'Pass / fail check';
  if (sp.kind === 'minmax') return `${sp.min || '–'} … ${sp.max || '–'} ${sp.unit || ''}`.trim();
  const p = num(sp.plus), m = num(sp.minus);
  if (num(sp.nom) == null) return '';
  const tol = p != null && (m == null || Math.abs(m) === Math.abs(p)) ? ` ± ${fmt(Math.abs(p))}` : ` +${fmt(Math.abs(p ?? 0))} / −${fmt(Math.abs(m ?? 0))}`;
  return `${sp.nom}${p == null && m == null ? '' : tol} ${sp.unit || ''}`.trim();
}
const RES = { pass: 'PASS', fail: 'FAIL', open: '—', ref: 'REF' };

// ---------- the dimension under a balloon, read from the drawing's text ----------
const NUM = '[-+]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)';
const n2 = (v) => v == null ? null : +String(v).replace(',', '.');
const clean = (v) => String(v).replace(',', '.').replace(/^\+/, '');
// "Ø25.00 ±0.05", "25 +0.1/-0.05", "24.95-25.05", "(40)", "M12x1.5-6H", "45° ±1°", "2X R3" → a spec (or null)
export function parseDim(raw) {
  let t = String(raw || '').replace(/[−–—]/g, '-').replace(/\+\/-|\+-(?=\s*\d)/g, '±').replace(/\s+/g, ' ').trim();
  if (!t || !/\d/.test(t)) return null;
  const unit = /\b(in|inch)\b|"/.test(t) ? 'in' : /°/.test(t) ? '°' : /\bmm\b/.test(t) ? 'mm' : /(^|[\s±+\-/Ø(])\.\d/.test(t) ? 'in' : null; // .500, ±.005: inch drawings
  const desc = t.replace(/\s*\b(mm|in|inch)\b/g, '').trim(); // (whole words: the "in" of "min" stays)
  // threads: a pass / fail check
  if (/\bM\d+(?:[.,]\d+)?(?:\s*[xX×]\s*\d+(?:[.,]\d+)?)?|\d+\/\d+-\d+\s*UN|\bUN[CFEFS]\b|\bNPT\b|\bG\s?\d\/\d/.test(t)) return { desc, kind: 'attr' };
  let m;
  // reference: (40) or 40 REF
  if ((m = new RegExp('^\\(\\s*[ØR⌀]?\\s*(' + NUM + ')\\s*\\)$').exec(t.replace(/^\d+\s*[xX]\s*/, ''))) || (m = new RegExp('(' + NUM + ')\\s*REF\\b', 'i').exec(t))) return { desc, kind: 'ref', nom: clean(m[1]), unit };
  const body = t.replace(/^\d+\s*[xX×]\s*/, '').replace(/^(Ø|⌀|DIA\.?|R|SR|SØ|CR)\s*/i, '');
  // nominal ± tol
  if ((m = new RegExp('^(' + NUM + ')\\s*°?\\s*±\\s*(' + NUM + ')').exec(body))) return { desc, kind: 'tol', nom: clean(m[1]), plus: clean(m[2]), minus: '', unit };
  // nominal +a / -b (stacked or in a row; a zero side written 0)
  // (a zero side stands on its own – "25 +0.1/0" – never the last digits of the number itself: 4.500/4.505, 3000)
  if ((m = new RegExp('^(' + NUM + ')\\s*°?(?:\\s*(\\+\\s*' + NUM + ')|\\s+(0(?:[.,]0*)?)(?![\\d.,]))\\s*/?\\s*(?:(-\\s*' + NUM + ')|(0(?:[.,]0*)?)(?![\\d.,]))').exec(body))) {
    m = [m[0], m[1], m[2] ?? m[3], m[4] ?? m[5]];
    const a = n2(m[2].replace(/\s/g, '')), b = n2(m[3].replace(/\s/g, ''));
    return { desc, kind: 'tol', nom: clean(m[1]), plus: String(Math.abs(a)), minus: String(Math.abs(b)), unit };
  }
  if ((m = new RegExp('^(' + NUM + ')\\s*°?\\s*(-\\s*' + NUM + ')\\s*/?\\s*(\\+\\s*' + NUM + ')').exec(body))) {
    return { desc, kind: 'tol', nom: clean(m[1]), plus: String(Math.abs(n2(m[3].replace(/\s/g, '')))), minus: String(Math.abs(n2(m[2].replace(/\s/g, '')))), unit };
  }
  // one-sided: 0.025 MIN, MAX 3.2 (a plating thickness, a roughness)
  const rough = /^(Ra|Rz)\s*\d/.test(t), b1 = t.replace(/^(Ra|Rz)\s*/, ''); // (before "R" for a radius is taken off)
  if (rough && (m = new RegExp('^(' + NUM + ')\\s*(µm|um|µin)?\\s*(MAX)?\\.?$', 'i').exec(b1))) return { desc, kind: 'minmax', min: '', max: clean(m[1]), unit: m[2] || 'µm' }; // Ra 0.8: at most 0.8
  if ((m = new RegExp('^(' + NUM + ')\\s*(mm|in|µm|um)?\\s*(MIN|MAX)\\.?$', 'i').exec(body)) || (m = new RegExp('^(MIN|MAX)\\.?\\s*(' + NUM + ')\\s*(mm|in|µm|um)?$', 'i').exec(body))) {
    const [v, u, side] = /^(min|max)/i.test(m[1]) ? [m[2], m[3], m[1]] : [m[1], m[2], m[3]];
    return /min/i.test(side) ? { desc, kind: 'minmax', min: clean(v), max: '', unit: u || unit } : { desc, kind: 'minmax', min: '', max: clean(v), unit: u || unit };
  }
  // a value in a unit that is not a length (test pressure, torque, hardness, speed): the nominal, its unit kept
  const UNITS = 'PSI|psi|bar|kPa|MPa|Pa|N·?m|Nm|lbf?·?ft|ft·?lbf?|in·?lbf?|kN|N|rpm|RPM|°C|°F|kg|g|lb|lbs|µm|um|V|A|W|kW|Hz|s|min|h|l|L|ml|cc|%';
  if ((m = new RegExp('^(' + NUM + ')\\s*[-–]\\s*(' + NUM + ')\\s*(' + UNITS + '|HRC|HRB|HB|HV)\\b').exec(body)) && n2(m[2]) > n2(m[1])) return { desc, kind: 'minmax', min: clean(m[1]), max: clean(m[2]), unit: m[3] };
  if ((m = new RegExp('^(HRC|HRB|HB|HV)\\s*(' + NUM + ')\\s*[-–/]\\s*(' + NUM + ')').exec(body)) && n2(m[3]) > n2(m[2])) return { desc, kind: 'minmax', min: clean(m[2]), max: clean(m[3]), unit: m[1] };
  if ((m = new RegExp('^(' + NUM + ')\\s*(' + UNITS + ')(?![A-Za-z])\\s*$').exec(body))) return { desc, kind: 'tol', nom: clean(m[1]), plus: '', minus: '', unit: m[2], general: true };
  // limits: 24.95-25.05, 24.95 / 25.05 (the smaller first, close together)
  if ((m = new RegExp('^(' + NUM + ')\\s*[-/]\\s*(' + NUM + ')$').exec(body))) { const lo = n2(m[1]), hi = n2(m[2]); if (hi > lo && (hi - lo) < Math.max(1, Math.abs(lo) * 0.2)) return { desc, kind: 'minmax', min: clean(m[1]), max: clean(m[2]), unit }; }
  // an ISO fit (Ø8 H7): its limits come from the fit tables – the nominal now, the limits typed
  if ((m = new RegExp('^(' + NUM + ')\\s*([A-Za-z]{1,2}\\d{1,2})$').exec(body))) return { desc, kind: 'tol', nom: clean(m[1]), plus: '', minus: '', unit, fit: m[2] };
  // a nominal alone (the title block's general tolerance applies)
  if ((m = new RegExp('^(' + NUM + ')\\s*°?$').exec(body))) return { desc, kind: 'tol', nom: clean(m[1]), plus: '', minus: '', unit, general: true };
  return null;
}
// the text nearest a point on the page (its line, and a tolerance stacked just beside it) → { text, spec }
// A scanned drawing has no text to read: the patch around the balloon is read on this device (OCR), upright and turned a
// quarter either way; the line nearest the balloon with a dimension in it wins. → { text, spec, scan: true } | null
async function scanDimension(entry, cx, cy) {
  const Ocr = await import('./ocr.js?v=2.46.9');
  const R = await Ocr.pageRaster(entry); const [px, py] = R.vp.convertToViewportPoint(cx, cy);
  let best = null;
  let cutNow = false, boxNow = null; const consider = (score, text, spec) => { if (!best || score > best.score) best = { score, text, spec, cut: cutNow, box: boxNow }; };
  // close around the balloon first; wider only when nothing clear was found there (a long note line, a far leader)
  // (only close around it: on a crowded drawing a wider read picks up the wrong text – "Pick the text" reads any box exactly)
  // (last: a balloon at the start of a long line – MAX EXTEND PRESSURE: … – the line read on along to the right, 2.43.2)
  for (const [turn, r, ry, ox] of [[0, 70, 70], [90, 70, 70], [-90, 70, 70], [0, 125, 125], [90, 125, 125], [-90, 125, 125], [0, 250, 40, 0.8]].map(([t, k, j, o]) => [t, Math.round(k * R.vp.scale), Math.round(j * R.vp.scale), o || 0])) {
    if (best && !best.cut && best.score > (r > 100 * R.vp.scale ? 45 : 78)) break; // (a line cut at the edge: read wider first)
    for (const L of await Ocr.readPatch(R.canvas, px + ox * r, py, r, turn, ry)) {
      if (ox) { if (L.d > ry) continue; L.cutStart = false; } // (read on along: only the line the balloon is on; its start is left of the balloon, not cut)
      let t = L.text.replace(/[|_—–]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^[^\[]*\]/.test(t)) t = t.replace(/^[^\[]*\]\s*/, ''); // (the end of a bracket cut at the edge: not the dimension)
      // thousands: 4,500 psi · 207,030 lbf (a comma before three digits and a unit of force, pressure, area or a further group)
      t = t.replace(/\b(\d{1,3})((?:,\d{3})+)(?=\s*(?:psi|[lI]bf|lb|kN|N\b|in²|in2|ft|\[|$)|,\d)/gi, (m, a, b) => a + b.replace(/,/g, ''));
      if (!t) continue;
      cutNow = !!L.cut; boxNow = L.box || null;
      const near = ox ? 12 : L.d / r * 70;
      // read badly (stray letters, letters and digits run together) or cut at the patch's edge (its start missing: 53.699 read as 99)
      const junk = t.split(' ').filter(w => /^[a-z]{1,2}$/.test(w) || /^(?=.*\d)(?=.*[a-z])[0-9a-z]{2,3}$/.test(w)).length * 15 + (L.cutStart ? 30 : L.cut ? (/\d\s*[A-Za-z]{0,2}$/.test(L.text.trim()) ? 22 : 8) : 0); // (its end cut just after a number: the unit may be cut off – read wider)
      if (/\d/.test(t)) {
        // the dimension: the line as read, else without its second unit in brackets ([1363.95 MIN]), else the number part
        const plain = psiFix(t.replace(/\s*\[[^\]]*\]?/g, '').replace(/\b(inches|inch|inc)\b\.?/gi, 'in').trim()); // (inch, or its end cut off: inc)
        // a part, drawing or order number (KB-3307, P/N 1234): not a dimension – the line is a marking checked pass / fail (2.43.2)
        if (!/\d/.test(plain)) continue; // (only a number in brackets – the other unit – read: the dimension itself is further on)
        if (/\b[A-Za-z]{2,}[-_/]\d|\b(part|dwg|drawing|order)\s*(no\.?|number|#)|\bP\/N\b/i.test(plain) && !/[±Ø⌀]|\d\.\d/.test(plain.replace(/\b[A-Za-z]{2,}[-_/][\d.-]+/g, ''))) {
          if (L.conf >= 55) consider(L.conf - near - 5 - junk, plain, { desc: plain, kind: 'attr' });
          continue;
        }
        // the number with its sign before it (Ø, R for a radius – a capital R just before the digits, not the r of "diameter")
        const num = (t.match(/(?:[Ø⌀∅]|\bR(?=\s?\d))?\s*\d[\d.,]*\s*(?:(?:\+\/-|±|\+\/−)\s*[\d.,]+|\+\s*[\d.,]+(?:\s*\/?\s*-\s*[\d.,]+)?)?(?:\s*(?:MIN|MAX|[Mm]in|[Mm]ax)\b)?/) || [''])[0].trim();
        // a roughness (Ra 0.8, Rz 6.3) or a limit (MAX 3.2) further along the line: read from there (2.43.2)
        const fromKey = (() => { const k = plain.search(/\b(?:Ra|Rz)\s*\d|\b(?:MIN|MAX)\.?\s*\d/); return k > 0 ? plain.slice(k) : ''; })();
        const spec = [fromKey, t, plain, num].map(x => x && parseDim(x)).find(x => x && !x.general) || parseDim(plain) || parseDim(num);
        if (spec) {
          const q = (/\d\.\d|\.\d/.test(t) ? 10 : 0) + (/[\[±Ø⌀]|MIN|MAX|\+|psi|[lI]bf|kN/.test(t) ? 6 : 0) + (plain.length >= 5 ? 5 : 0) - (/^\D{0,2}\d{1,2}\D{0,2}$/.test(t) || /^\D{0,3}\d\D*$/.test(plain) ? 35 : 0); // (a lone 1–2 digit number is a balloon or a note number)
          // a rating written as a label and its value (MAX EXTEND PRESSURE: 4500 psi): the label is the characteristic
          const named = L.cutStart ? plain.replace(/^\S+\s+/, '') : plain; // (a first word cut at the patch's edge is left off: urface finish)
          const lbl = /^([A-Za-z][A-Za-z .\/-]{3,}):\s*\d/.exec(plain); if (lbl) spec.desc = named;
          else if (/^[A-Za-z]{3,}(?: [A-Za-z]+)* \S*\d/.test(plain) && plain.length <= 60) spec.desc = named; // (Rod diameter 2.250 in: its words name it)
          const v = String(spec.nom ?? spec.max ?? spec.min ?? ''); if (/^\d$/.test(v)) continue; // (a lone digit: noise, a note number)
          // the unit written after the number (4500 psi, 207030 lbf, 12.58 in²): kept, not taken for a length
          if (!spec.unit && spec.kind !== 'attr') { const u = new RegExp(v.replace('.', '\\.') + '\\s*(psi|[lI]bf|kN|MPa|bar|N·?m|Nm|in²|in2|°F|°C|mm|in)\\b', 'i').exec(plain.replace(/,/g, '')); if (u) spec.unit = u[1].replace(/^Ibf$/i, 'lbf').replace('in2', 'in²'); }
          consider(L.conf - near + q - junk, t, spec);
        }
      }
      // a callout label (FRONT PISTON, BARREL, SNAP RING): the characteristic, checked pass / fail
      const lab = t.replace(/[^A-Za-z ."'/-]/g, ' ').replace(/\s+/g, ' ').trim();
      if (lab.replace(/[^A-Za-z]/g, '').length >= 3 && /^[A-Z0-9 ."'/-]+$/.test(lab) && L.conf >= 60) consider(L.conf - near - 12 - junk, lab, { desc: lab, kind: 'attr' });
      // a note in ordinary letters with no number (Visual check PASS), right where the balloon is: checked pass / fail –
      // not the dimension of the line above (2.43.2)
      else if (!/\d/.test(t) && /[A-Za-z]{4,}/.test(t) && /^[A-Za-z][A-Za-z ."'/-]+$/.test(lab) && lab.split(' ').length >= 2 && L.conf >= 65 && near < 22) consider(L.conf - near - 4 - junk, lab, { desc: lab, kind: 'attr' });
    }
  }
  if (best?.cut && best.spec.kind === 'attr') return null; // (a label cut at the edge would be wrong: left for “Pick the text”)
  const pdfBox = (q) => { if (!q) return null; const ps = q.map(([x, y]) => R.vp.convertToPdfPoint(x, y)); return [Math.min(...ps.map(p => p[0])), Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[0])), Math.max(...ps.map(p => p[1]))]; };
  return best && best.score > 40 ? { text: best.text, spec: best.spec, scan: true, box: pdfBox(best.box) } : null;
}
// a pressure as a scan reads it (2.43.10): psi misread (osi, ps1, p5i, psl), and a thousands comma read as a point
// (4.500 psi – a pressure is not written to three decimals: 4500 psi)
export function psiFix(t) {
  t = t.replace(/(\d)\s*[oOpP0][sS5][iIl1!|]\b/g, '$1 psi').replace(/\b[oO0][sS5][iIl1!|]\b/g, 'psi');
  return t.replace(/\b(\d{1,3})[.,](\d{3})(?=\s*(?:psi|kpsi|lbf|lb|N|kN|kPa|bar)\b)/g, (m, a, b) => a + b);
}
export async function readDimension(entry, cx, cy) {
  const lines = entry.src ? await textLines(entry) : (entry.ocr?.words?.length ? ocrLines(entry) : []);
  if (!lines.length) return entry.src ? scanDimension(entry, cx, cy).catch(() => null) : null;
  // words with their boxes, in their own line's direction (dimensions are often written turned 90°)
  const words = [];
  for (const L of lines) {
    if (L.angle % 90) continue;
    const r = L.angle * Math.PI / 180, c = Math.round(Math.cos(r)), sn = Math.round(Math.sin(r));
    for (const it of L.items || [{ str: L.str, x: L.x, w: L.w }]) {
      // items run along the line from its start; for a turned line their x is measured along it
      const along0 = L.angle ? (it.x - L.x) : (it.x - L.x);
      const parts = it.str.split(/(\s+)/); let u = along0; const per = it.w / Math.max(1, it.str.length);
      for (const p of parts) { if (p.trim()) words.push({ t: p, u0: u, u1: u + p.length * per, L, c, sn, size: L.size, ang: L.angle }); u += p.length * per; }
    }
  }
  // a point in a line's own frame: u along the text from its start, v up from its baseline
  const local = (L, c, sn, px, py) => { const dx = px - L.x, dy = py - L.y; return [dx * c + dy * sn, -dx * sn + dy * c]; };
  const dist = (w) => { const [u, v] = local(w.L, w.c, w.sn, cx, cy); const du = u < w.u0 ? w.u0 - u : u > w.u1 ? u - w.u1 : 0; return Math.hypot(du, v - w.size * 0.35); };
  // a part, drawing or order number (HC-2041, PN1234) is not a dimension (one letter before digits is: R5, M12, Ø4)
  const isPartNo = (t) => /^[A-Za-z]{2,}[-_/]?\d/.test(t) || /^\d+-\d+(-\d+)*$/.test(t) && !/^\d+(\.\d+)?-\d+(\.\d+)?$/.test(t.replace(/(\d)-(\d+\.)/, '$1-$2'));
  const near = words.filter(w => /\d/.test(w.t) && !isPartNo(w.t) && dist(w) < Math.max(36, w.size * 3)).sort((a, b) => dist(a) - dist(b));
  // the balloon is on a line with no dimension (a note, a callout): that line is the characteristic, checked pass / fail
  // – not the nearest number of another line (2.41.5: it took the next balloon's dimension)
  const any = words.filter(w => dist(w) < Math.max(36, w.size * 3)).sort((a, b) => dist(a) - dist(b))[0];
  // (the line the balloon is on has a dimension, a little further along it: that is the one – Bore diameter 4.500 inch)
  const onLine = any && words.filter(w => w.L === any.L && /\d/.test(w.t) && !isPartNo(w.t)).sort((a, b) => dist(a) - dist(b))[0];
  if (onLine && !near.some(w => w.L === any.L) && (!near.length || dist(near[0]) > dist(any) + any.size * 0.8) && dist(onLine) < any.size * 12) near.unshift(onLine);
  // (2.46.9) tapped just after “25.00 min”: the nearest word is “min”, on the dimension's own line – that line's number,
  // not a closer-looking number on the line under it
  else if (onLine && near.length && near[0].L !== any.L && dist(any) < dist(near[0]) - any.size * 0.3 && dist(onLine) < any.size * 12) near.unshift(onLine);
  if (any && (!near.length || (any.L !== near[0].L && dist(near[0]) > dist(any) + any.size * 0.8)) && !near.some(w => w.L === any.L)) {
    const t = any.L.str.replace(/\s+/g, ' ').trim();
    if (/[A-Za-z]{2}/.test(t)) return { text: t, spec: { desc: t.length > 60 ? t.slice(0, 60) + '…' : t, kind: 'attr' }, box: any.L.rect ? any.L.rect.slice() : null };
  }
  if (!near.length) return null;
  let w0 = near[0];
  // where a word sits in w0's frame
  const inW0 = (w) => { const [u, v] = local(w0.L, w0.c, w0.sn, w.L.x + w.u0 * w.c, w.L.y + w.u0 * w.sn); return { u0: u, u1: u + (w.u1 - w.u0), v }; };
  // dual dimensions (2.46.9): a value in brackets right under another – 40.00 min over (1.575) – is the same dimension
  // in the other unit; the one above is the dimension, the bracketed one goes with it as a note (it was read as the
  // dimension, in mm)
  let alt = null;
  {
    const under = (top, low) => { const [, vT] = local(low.L, low.c, low.sn, top.L.x + top.u0 * top.c, top.L.y + top.u0 * top.sn); const [uT] = local(low.L, low.c, low.sn, top.L.x + top.u0 * top.c, top.L.y + top.u0 * top.sn); return vT > low.size * 0.6 && vT < low.size * 2 && uT < low.u1 + low.size * 1.5 && uT + (top.u1 - top.u0) > low.u0 - low.size * 1.5; };
    const br = (w) => /^\(\s*[ØR⌀]?\s*\d[\d.,]*\s*\)$/.test(w.t);
    if (br(w0)) { const top = words.filter(w => w.L !== w0.L && w.ang === w0.ang && /\d/.test(w.t) && !br(w) && !isPartNo(w.t) && under(w, w0)).sort((x, y) => dist(x) - dist(y))[0]; if (top) { alt = w0; w0 = top; } }
    else { const low = words.find(w => w.L !== w0.L && w.ang === w0.ang && br(w) && under(w0, w)); if (low) alt = low; }
  }
  // landed on a stacked tolerance (+0.05 over -0.02 in small type)? the dimension is the number before it
  if (/^[+\-−±]/.test(w0.t)) {
    const nom = words.filter(w => w !== w0 && w.ang === w0.ang && /\d/.test(w.t) && !/^[+\-−±]/.test(w.t)).map(w => ({ w, p: inW0(w) }))
      .filter(({ w, p }) => p.u1 <= w0.u0 + 2 && w0.u0 - p.u1 < w0.size * 2.5 && Math.abs(p.v) < Math.max(w.size, w0.size) * 1.1).sort((a, b) => b.p.u1 - a.p.u1)[0];
    if (nom) w0 = nom.w;
  }
  // the run of words on its line around it (gaps under 1.2 × size), then a stacked tolerance just after it
  const row = words.filter(w => w.ang === w0.ang).map(w => ({ w, p: inW0(w) })).filter(({ p }) => Math.abs(p.v) < w0.size * 0.3).sort((a, b) => a.p.u0 - b.p.u0);
  let i = row.findIndex(x => x.w === w0), a = i, b = i;
  const UNITW = /^(inch|inches|in\.?|mm|cm|psi|[lI]bf|lbs?|kN|MPa|bar|deg|degrees?|°)$/i; // (the unit after the number stays: 4.500 inch)
  while (a > 0 && row[a].p.u0 - row[a - 1].p.u1 < w0.size * 1.2 && !/^[A-Za-z]{4,}$/.test(row[a - 1].w.t)) a--;
  while (b < row.length - 1 && row[b + 1].p.u0 - row[b].p.u1 < w0.size * 1.2 && (!/^[A-Za-z]{4,}$/.test(row[b + 1].w.t) || UNITW.test(row[b + 1].w.t))) b++;
  let text = row.slice(a, b + 1).map(x => x.w.t).join(' ').replace(/\b(inches|inch)\b/gi, 'in');
  // where it was read on the page (shown on the drawing while the balloon is chosen, 2.43.6)
  const wbox = (ws) => { const ps = ws.flatMap(w => [[w.u0, 0], [w.u1, 0], [w.u0, w.size], [w.u1, w.size]].map(([u, v]) => [w.L.x + u * w.c - v * w.sn, w.L.y + u * w.sn + v * w.c - w.size * 0.2 * (w.c ? 1 : 0)])); return [Math.min(...ps.map(p => p[0])), Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[0])), Math.max(...ps.map(p => p[1]))]; };
  const readAt = wbox(row.slice(a, b + 1).map(x => x.w));
  const right = row[b].p.u1;
  const stack = words.filter(w => w.L !== w0.L && w.ang === w0.ang && /^[+\-−±]?\s*\d|^0$/.test(w.t)).map(w => ({ w, p: inW0(w) }))
    .filter(({ p }) => p.u0 >= right - 2 && p.u0 - right < w0.size * 1.5 && Math.abs(p.v) < w0.size * 1.1)
    .sort((x, y) => y.p.v - x.p.v); // upper first (+), then lower (−)
  if (stack.length >= 2 && !/±|\+\s*\d/.test(text)) text += ' ' + stack.slice(0, 2).map(x => x.w.t).join(' / ');
  // limits stacked one over the other (4.505 over 4.500), same size, same column: read as min / max
  else if (/^[ØR⌀]?\s*\d/.test(w0.t) && !/[±+\-/]/.test(text.replace(/^[^\d]*/, ''))) {
    const val = (t) => n2(t.replace(/^[ØR⌀]/, ''));
    const v0 = val(w0.t);
    const other = words.filter(w => w.L !== w0.L && w.ang === w0.ang && /^[ØR⌀]?\d/.test(w.t) && Math.abs(w.size - w0.size) < w0.size * 0.2).map(w => ({ w, p: inW0(w), v: val(w.t) }))
      .filter(({ p, v }) => Math.abs(p.u0 - 0) < w0.size * 1.5 + (w0.u1 - w0.u0) && Math.abs(p.u0 - inW0(w0).u0) < w0.size * 1.2 && Math.abs(p.v) > w0.size * 0.6 && Math.abs(p.v) < w0.size * 1.6 && isFinite(v) && v !== v0 && Math.abs(v - v0) < Math.max(1, Math.abs(v0) * 0.2))
      .sort((x, y) => Math.abs(x.p.v) - Math.abs(y.p.v))[0];
    if (other && isFinite(v0)) { const lo = Math.min(v0, other.v) === v0 ? w0.t : other.w.t, hi = lo === w0.t ? other.w.t : w0.t; const pre = /^[ØR⌀]/.exec(text)?.[0] || ''; text = pre + lo.replace(/^[ØR⌀]/, '') + '/' + hi.replace(/^[ØR⌀]/, ''); }
  }
  // a length unit written after it (4.500 in, 12 mm): read without it, then kept as the unit
  const lu = /\s(in|mm|cm)\.?$/i.exec(text), spec = parseDim(text) || (lu && parseDim(text.slice(0, lu.index)));
  if (spec && lu && !spec.unit && spec.kind !== 'attr') spec.unit = lu[1].toLowerCase();
  if (spec && alt) { spec.desc = (spec.desc || text) + ' ' + alt.t; text += ' ' + alt.t; }
  return { text, spec, box: readAt };
}

// placed without its sheet ("Spec sheet: Later"): the dimension it was put on is read and filled in all the same
export function prefill(o) {
  if (o.spec.desc || o.spec.nom) return Promise.resolve(false);
  const e = S.pages.find(p => p.objs.includes(o)), c = [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2];
  return readDimension(e, c[0], c[1]).then((d) => {
    if (!d?.spec || o.spec.desc || o.spec.nom) return false;
    const { general, ...sp } = d.spec; if (!sp.unit) delete sp.unit;
    const { fit, ...sp2 } = sp; Object.assign(o.spec, sp2); o.fromDrawing = d.text; o.fromScan = !!d.scan; if (d.box) o.readAt = d.box.map(v => +v.toFixed(1)); else delete o.readAt; o.generalTol = !!general; o.fitNote = fit || '';
    return true;
  }).catch(() => false);
}
// ---------- "Pick the text on the drawing" (2.41.4): a box dragged over the drawing is read exactly ----------
// The sheet steps aside; a drag over the page draws the box; what is in it is read (a typed PDF: its own text; a scan:
// on this device, upright and turned a quarter either way) and fills the balloon's spec; the sheet comes back.
export function pickText(o) {
  const e = S.pages.find(p => p.objs.includes(o)); if (!e) return;
  closeSheet(true);
  const sc = V.scroller, cover = el('div', { class: 'pick-cover', role: 'application', 'aria-label': 'Drag a box around the text to read' });
  const band = el('div', { class: 'pick-band' }); cover.append(band); document.body.append(cover);
  toast('Drag a box around the dimension or note – exactly that is read. (Tap Escape or the box’s outside to cancel.)');
  let a = null;
  const viewAt = (x, y) => [...V.views.values()].find(v => { const r = v.el.getBoundingClientRect(); return v.entry === e && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  const end = (reopen = true) => { cover.remove(); document.removeEventListener('keydown', key, true); if (reopen) openBalloon(o); };
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); end(); } };
  document.addEventListener('keydown', key, true);
  cover.addEventListener('pointerdown', (ev) => { ev.preventDefault(); if (!viewAt(ev.clientX, ev.clientY)) { end(); return; } a = [ev.clientX, ev.clientY]; try { cover.setPointerCapture(ev.pointerId); } catch { } Object.assign(band.style, { left: a[0] + 'px', top: a[1] + 'px', width: '0px', height: '0px', display: 'block' }); });
  cover.addEventListener('pointermove', (ev) => { if (!a) return; Object.assign(band.style, { left: Math.min(a[0], ev.clientX) + 'px', top: Math.min(a[1], ev.clientY) + 'px', width: Math.abs(ev.clientX - a[0]) + 'px', height: Math.abs(ev.clientY - a[1]) + 'px' }); });
  cover.addEventListener('wheel', (ev) => { sc.scrollTop += ev.deltaY; sc.scrollLeft += ev.deltaX; }, { passive: true });
  cover.addEventListener('pointerup', async (ev) => {
    if (!a) return; const b0 = a; a = null;
    const pv = viewAt(b0[0], b0[1]); let ey = ev.clientY, sy = b0[1]; if (Math.abs(ev.clientX - b0[0]) >= 20 && Math.abs(ey - sy) < 6) { const m = (ey + sy) / 2; sy = m - 10; ey = m + 10; } // (a flat drag along a line: a line's height around it, 2.43.2)
    if (!pv || Math.abs(ev.clientX - b0[0]) < 6 || Math.abs(ey - sy) < 6) { toast('Drag a box around the text (a tap alone does not choose any).'); band.style.display = 'none'; return; }
    const r = pv.el.getBoundingClientRect();
    const p1 = pv.vp.convertToPdfPoint(b0[0] - r.left, sy - r.top), p2 = pv.vp.convertToPdfPoint(ev.clientX - r.left, ey - r.top);
    const box = [Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), Math.max(p1[0], p2[0]), Math.max(p1[1], p2[1])];
    cover.classList.add('busy'); toast('Reading the box…');
    let d = null; try { d = await readBox(e, box); } catch { }
    end(false);
    if (d?.spec) { checkpoint(); const { general, fit, ...sp } = d.spec; if (!sp.unit) delete sp.unit; Object.assign(o.spec, sp); o.fromDrawing = d.text; o.fromScan = !!d.scan; if (d.box) o.readAt = d.box.map(v => +v.toFixed(1)); else delete o.readAt; o.generalTol = !!general; o.fitNote = fit || ''; S.dirty = true; emit('objs', e.key); toast(`Read: “${d.text}”. Check it.`); }
    else toast(d?.text ? `Read “${d.text}” – no dimension in it; type the spec.` : 'Nothing could be read in that box – try a slightly bigger box, or type the spec.', true);
    openBalloon(o);
  });
}
// the text inside a box of the page → { text, spec, scan } (spec: a dimension, else a label as a pass / fail check)
export async function readBox(entry, box) {
  const inside = (x, y) => x >= box[0] - 1 && x <= box[2] + 1 && y >= box[1] - 1 && y <= box[3] + 1;
  const lines = entry.src ? await textLines(entry) : (entry.ocr?.words?.length ? ocrLines(entry) : []);
  const toSpec = (t, scan) => {
    t = t.replace(/[|_—–]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b(\d{1,3})((?:,\d{3})+)(?=\s*(?:psi|[lI]bf|lb|kN|N\b|in²|in2|ft|\[|$)|,\d)/gi, (m, a, b) => a + b.replace(/,/g, ''));
    const plain = psiFix(t.replace(/\s*\[[^\]]*\]?/g, '').replace(/\b(inches|inch)\b\.?/gi, 'in').trim());
    // a part, drawing or order number: a marking, checked pass / fail (2.43.2)
    if (/\b[A-Za-z]{2,}[-_/]\d|\b(part|dwg|drawing|order)\s*(no\.?|number|#)|\bP\/N\b/i.test(plain) && !/[±Ø⌀]|\d\.\d/.test(plain.replace(/\b[A-Za-z]{2,}[-_/][\d.-]+/g, ''))) return { text: t, spec: { desc: plain, kind: 'attr' }, scan, box: box.slice() };
    let spec = parseDim(t) || parseDim(plain);
    if (!spec) { const lab = /^([A-Za-z][A-Za-z .\/-]{3,}):\s*(.+)$/.exec(plain); if (lab) { spec = parseDim(lab[2]); if (spec) spec.desc = plain; } }
    // words before it (Bore diameter 4.500 in, Surface finish Ra 1.6, a cut word – sh Ra 1.6): read from the dimension on;
    // the words name it (2.43.2: before, "no dimension in it")
    if (!spec) { const k = plain.search(/\b(?:Ra|Rz)\s*\d|\b(?:MIN|MAX)\.?\s*\d|[Ø⌀]\s*\d|(?:^|\s)[-+]?\.?\d/); if (k > 0) { const rest = plain.slice(k).trim(), um = /\s*\b(in|mm)\.?$/.exec(rest); spec = parseDim(rest) || (um && parseDim(rest.slice(0, um.index))); if (spec && um && !spec.unit) spec.unit = um[1]; if (spec) spec.desc = /^[a-z]{1,3}\s/.test(plain) ? plain.replace(/^\S+\s+/, '') : plain; } }
    if (spec && !spec.unit && spec.kind !== 'attr') { const v = String(spec.nom ?? spec.max ?? spec.min ?? ''); const u = new RegExp(v.replace('.', '\\.') + '\\s*(psi|[lI]bf|kN|MPa|bar|N·?m|Nm|in²|in2|°F|°C|mm|in)\\b', 'i').exec(plain); if (u) spec.unit = u[1].replace(/^Ibf$/i, 'lbf').replace('in2', 'in²'); }
    if (!spec && /[A-Za-z]{3}/.test(plain) && !/\d/.test(plain)) spec = { desc: plain, kind: 'attr' };
    return { text: t, spec, scan, box: box.slice() };
  };
  const own = lines.filter(L => { const r = L.rect || [L.x, L.y, L.x + L.w, L.y + L.size]; return inside((r[0] + r[2]) / 2, (r[1] + r[3]) / 2); });
  if (own.length) return toSpec(own.sort((p, q) => q.y - p.y || p.x - q.x).map(L => L.str.trim()).join(' '), false);
  if (!entry.src) return null;
  const Ocr = await import('./ocr.js?v=2.46.9');
  const R = await Ocr.pageRaster(entry);
  const q1 = R.vp.convertToViewportPoint(box[0], box[1]), q2 = R.vp.convertToViewportPoint(box[2], box[3]);
  const x0 = Math.min(q1[0], q2[0]), y0 = Math.min(q1[1], q2[1]), x1 = Math.max(q1[0], q2[0]), y1 = Math.max(q1[1], q2[1]);
  let best = null;
  for (const turn of [0, 90, -90]) {
    const ls = await Ocr.readBox(R.canvas, x0, y0, x1, y1, turn); if (!ls.length) continue;
    const t = ls.map(l => l.text).join(' '), conf = ls.reduce((s0, l) => s0 + l.conf, 0) / ls.length, got = toSpec(t, true);
    const score = conf + (got.spec ? 25 : 0) - (t.split(' ').filter(w => /^[a-z]{1,2}$/.test(w)).length * 10);
    if (!best || score > best.score) best = { score, ...got };
    if (best.spec && best.score > 85) break;
  }
  return best && { text: best.text, spec: best.spec, scan: true };
}
// ---------- one balloon's sheet ----------
export function openBalloon(o, fromDrawing) {
  let saved = false;
  // a new balloon: read the dimension it was put on, and fill its spec (if nothing was typed yet)
  if (fromDrawing && !o.spec.desc && !o.spec.nom) {
    const e = S.pages.find(p => p.objs.includes(o)), c = [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2];
    let done = false; setTimeout(() => { if (!done && !saved && $('#sheet[data-kind="balloon"]') && !$('#sheet').hidden) toast('Reading the dimension under the balloon… (a scanned drawing takes a few seconds)'); }, 800);
    readDimension(e, c[0], c[1]).finally(() => { done = true; }).then((d) => {
      if (!d?.spec || saved || o.spec.desc || o.spec.nom || !$('#sheet[data-kind="balloon"]') || $('#sheet').hidden || $('#sheetTitle').textContent !== `Balloon ${bLabel(o)}`) return;
      const { general, ...sp } = d.spec; if (!sp.unit) delete sp.unit;
      const { fit, ...sp2 } = sp; Object.assign(o.spec, sp2); o.fromDrawing = d.text; o.fromScan = !!d.scan; if (d.box) o.readAt = d.box.map(v => +v.toFixed(1)); else delete o.readAt; o.generalTol = !!general; o.fitNote = fit || '';
      openBalloon(o); redrawAll(); // (its read place outlined)
    }).catch(() => { });
  }
  const touch = () => { if (!saved) { checkpoint(); saved = true; } S.dirty = true; };
  if (S.balloonShown !== o.id) { S.balloonShown = o.id; if (o.readAt) setTimeout(redrawAll, 0); } // (its read place outlined while its sheet is open)
  openSheet(`Balloon ${bLabel(o)}`, (b) => {
    const sp = o.spec;
    const f = (label, key, attrs = {}) => { const i = el('input', { class: 'field', value: sp[key] ?? '', 'aria-label': label, 'data-spec': key, autocomplete: 'off', ...attrs }); i.addEventListener('input', () => { touch(); sp[key] = i.value; upd(); }); return el('label', { class: 'pm-f' }, el('span', { text: label }), i); };
    const numA = { inputmode: 'decimal' };
    const desc = el('textarea', { class: 'field', rows: 2, 'aria-label': 'Characteristic', 'data-spec': 'desc', placeholder: 'e.g. Bore diameter, thread M12x1.5, flatness…' }); desc.value = sp.desc || '';
    desc.addEventListener('input', () => { touch(); sp.desc = desc.value; });
    const kinds = el('div', { class: 'seg', role: 'group', 'aria-label': 'Kind' }, ...[['tol', 'Nominal ± tol'], ['minmax', 'Min / max'], ['ref', 'Basic / ref'], ['attr', 'Pass / fail']].map(([k, l]) =>
      el('button', { type: 'button', 'data-kind': k, 'aria-pressed': String(sp.kind === k), text: l, onclick: () => { touch(); sp.kind = k; for (const x of kinds.children) x.setAttribute('aria-pressed', String(x.dataset.kind === k)); show(); upd(); } })));
    const tolBox = el('div', { class: 'pm-bates' }, f('Nominal', 'nom', numA), f('Unit', 'unit'), f('+ tolerance', 'plus', numA), f('− tolerance', 'minus', { ...numA, placeholder: 'same as +' }));
    const mmBox = el('div', { class: 'pm-bates' }, f('Minimum', 'min', numA), f('Maximum', 'max', numA), f('Unit', 'unit'));
    const refBox = el('div', { class: 'pm-bates' }, f('Value', 'nom'), f('Unit', 'unit'));
    const lim = el('p', { class: 'hint', 'data-isir': 'limits' });
    const acts = el('div', { class: 'isir-acts' });
    const show = () => { tolBox.hidden = sp.kind !== 'tol'; mmBox.hidden = sp.kind !== 'minmax'; refBox.hidden = sp.kind !== 'ref'; acts.hidden = sp.kind === 'ref'; buildActs(); };
    const buildActs = () => {
      acts.replaceChildren(el('div', { class: 'lbl', text: 'Measured' }));
      o.actual ||= [];
      for (let k = 0; k < SAMPLES; k++) {
        let ctl;
        if (sp.kind === 'attr') {
          ctl = el('select', { class: 'field', 'aria-label': `Sample ${k + 1}`, 'data-sample': k }, ...['', 'OK', 'NG'].map(v => el('option', { value: v, text: v || '–' })));
          ctl.value = o.actual[k] || '';
          ctl.addEventListener('change', () => { touch(); o.actual[k] = ctl.value; upd(); });
        } else {
          ctl = el('input', { class: 'field', inputmode: 'decimal', 'aria-label': `Sample ${k + 1}`, 'data-sample': k, value: o.actual[k] ?? '', autocomplete: 'off' });
          ctl.addEventListener('input', () => { touch(); o.actual[k] = ctl.value; upd(); });
        }
        acts.append(el('label', { class: 'isir-s' }, el('span', { text: String(k + 1) }), ctl, el('b', { class: 'isir-j', 'data-j': k })));
      }
    };
    const verdict = el('div', { class: 'isir-verdict', 'data-isir': 'verdict', role: 'status' });
    const upd = () => {
      const L = limits(sp);
      lim.textContent = sp.kind === 'ref' ? 'Basic / reference: not measured.' : sp.kind === 'attr' ? 'Each sample: OK or NG.' : L ? `Accept ${L.lo == null ? '…' : fmtL(L.lo, L)} to ${L.hi == null ? '…' : fmtL(L.hi, L)} ${sp.unit || ''}` : sp.kind === 'tol' && num(sp.nom) != null ? 'No tolerance on this dimension yet (a general tolerance applies?): type it to judge the values.' : 'Type the nominal and tolerance (or min / max) to judge the values.';
      acts.querySelectorAll('[data-j]').forEach(j => { const r = judge(sp, o.actual[+j.dataset.j]); j.textContent = r ? RES[r] : ''; j.className = 'isir-j ' + (r || ''); });
      const r = result(o); verdict.textContent = `Balloon ${bLabel(o)}: ${RES[r] === '—' ? 'not measured yet' : RES[r]}`; verdict.className = 'isir-verdict ' + r;
    };
    // the balloon's look: filled disc or see-through ring, outline and number colours; kept for the next balloons
    const PRESETS = [['Red disc', { color: '#d62828', edge: '#ffffff', ink: '#ffffff' }], ['Red ring', { color: null, edge: '#d62828', ink: '#d62828' }], ['Blue ring', { color: null, edge: '#1d4ed8', ink: '#1d4ed8' }], ['Black ring', { color: null, edge: '#111111', ink: '#111111' }], ['See-through', { color: '#d62828', edge: '#d62828', ink: '#7f1010', alpha: 0.25 }]]; // (2.43.9: a fill you see the drawing through)
    const COLS = ['#d62828', '#1d4ed8', '#15803d', '#111111', '#ffffff', '#f59e0b'];
    const look = el('details', { class: 'isir-look' });
    const preview = svgEl('svg', { viewBox: '0 0 30 30', width: 30, height: 30, 'aria-hidden': 'true' });
    const pc = svgEl('circle', { cx: 15, cy: 15, r: 13, 'stroke-width': 2 }, preview), pt = svgEl('text', { x: 15, y: 20, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700, 'font-family': 'Arimo' }, preview);
    const all = el('label', { class: 'chk' }, el('input', { type: 'checkbox', 'data-look': 'all' }), el('span', { text: 'Use for all balloons' }));
    const setLook = (patch) => {
      touch(); Object.assign(o, patch); setBalloonLook(o);
      if (all.firstChild.checked) for (const { o: x } of balloons()) Object.assign(x, { color: o.color, edge: o.edge, ink: o.ink, alpha: o.alpha ?? 1 });
      paintLook(); emit('objs', S.pages.find(e => e.objs.includes(o))?.key);
    };
    const paintLook = () => { pc.setAttribute('fill', o.color || 'none'); pc.setAttribute('fill-opacity', String(o.alpha ?? 1)); if (opRow) { opR.value = Math.round((o.alpha ?? 1) * 100); opOut.textContent = opR.value + '%'; opRow.hidden = !o.color; } pc.setAttribute('stroke', o.edge); pt.setAttribute('fill', o.ink); pt.textContent = bLabel(o); pt.setAttribute('font-size', bLabel(o).length > 2 ? 10 : 14); };
    // how solid the fill is: 100 % hides the drawing under it; lower lets the text behind show through (2.43.9)
    const opOut = el('output', { class: 'look-val' }), opR = el('input', { type: 'range', min: 10, max: 100, step: 5, value: Math.round((o.alpha ?? 1) * 100), 'aria-label': 'Fill strength', 'data-look': 'alpha' });
    let opRow = null;
    opR.addEventListener('input', () => { opOut.textContent = opR.value + '%'; setLook({ alpha: +opR.value / 100 }); });
    opRow = el('div', { class: 'isir-lrow', 'data-look-row': 'alpha' }, el('span', { text: 'Strength' }), opR, opOut);
    const row = (label, key, none) => el('div', { class: 'isir-lrow' }, el('span', { text: label }), swatches(COLS, o[key] ?? null, (c) => setLook({ [key]: c }), none));
    look.append(el('summary', {}, preview, el('span', { text: 'Balloon look' })),
      el('div', { class: 'isir-presets' }, ...PRESETS.map(([l, v]) => el('button', { type: 'button', class: 'cam-chip isir-preset', 'data-preset': l, text: l, onclick: () => { setLook({ alpha: 1, ...v }); look.querySelectorAll('.isir-lrow').forEach(r => r.remove()); look.append(row('Fill', 'color', true), row('Outline', 'edge'), opRow, row('Number', 'ink'), all); } }))),
      row('Fill', 'color', true), row('Outline', 'edge'), row('Number', 'ink'), opRow, all);
    all.firstChild.addEventListener('change', () => { if (all.firstChild.checked) setLook({}); });
    paintLook();
    // its label: the number (3), a sub-balloon (3a), or anything you type (A1, 12-2 …); empty = back to the number
    const auto = String(o.n) + (o.sub || '');
    const lab = el('input', { class: 'field isir-label', value: o.label || '', placeholder: auto, 'aria-label': 'Balloon label', 'data-spec': 'label', autocomplete: 'off', autocapitalize: 'off', maxlength: 8 });
    lab.addEventListener('input', () => { touch(); const v = lab.value.trim(); if (v && v !== auto) o.label = v; else delete o.label; const t = $('#sheetTitle'); if (t) t.textContent = `Balloon ${bLabel(o)}`; paintLook(); upd(); emit('objs', S.pages.find(e => e.objs.includes(o))?.key); });
    const labRow = el('div', { class: 'isir-lrow' }, el('span', { text: 'Label' }), lab, el('span', { class: 'hint', text: 'e.g. 3a, A1 – empty: ' + auto }));
    const fromD = o.fromDrawing ? el('p', { class: 'hint isir-from', 'data-isir': 'from-drawing', text: `${o.fromScan ? 'Read from the scan (on this device – scans can be misread)' : 'Read from the drawing'}: “${o.fromDrawing}”${o.readAt ? ' (outlined in blue on the drawing)' : ''}${o.generalTol ? ' – no tolerance on it: type the title block’s general tolerance' : ''}${o.fitNote ? ` – fit ${o.fitNote}: type its limits from the fit table` : ''}. Check it.` }) : null;
    const pick = el('button', { type: 'button', class: 'btn', 'data-act': 'balloon-pick', title: 'Drag a box around the dimension or note on the drawing: exactly that is read', html: icon('select') + '<span>Pick the text on the drawing</span>', onclick: () => pickText(o) });
    b.append(labRow, el('div', { class: 'lbl', text: 'Characteristic' }), desc, fromD || '', pick, kinds, tolBox, mmBox, refBox, lim, acts, verdict, look,
      el('div', { class: 'save-actions pm-acts' },
        el('button', { type: 'button', class: 'btn primary big', 'data-act': 'balloon-done', html: icon('check') + '<span>Done</span>', onclick: () => { closeSheet(); } }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'isir-open', html: icon('list') + '<span>All balloons</span>', onclick: () => openIsir() })));
    show(); upd();
    if (!sp.desc) setTimeout(() => desc.focus({ preventScroll: true }), 50);
  }, { kind: 'balloon', onClose: () => {
    setTimeout(() => { if (S.balloonShown === o.id && (!$('#sheet[data-kind="balloon"]') || $('#sheet').hidden)) { S.balloonShown = null; redrawAll(); } }, 0); // (not when it opens again at once)
    emit('objs', S.pages.find(e => e.objs.includes(o))?.key);
    // still ballooning: nothing stays selected, so the options show what the next tap puts down (Next / Sub / Custom)
    if (V.tool === 'balloon' && V.selected === o.id) select(null, null);
  } });
}

// ---------- the table ----------
export function openIsir(build) {
  if (build) lastBuild = build; build ||= lastBuild;
  renumber();
  S.isir ||= { part: '', rev: '', drawing: '', supplier: '', lot: '', inspector: '', equipment: '', date: new Date().toISOString().slice(0, 10) };
  openSheet('ISIR – balloons', (b) => {
    const all = balloons(), H = S.isir;
    const counts = { pass: 0, fail: 0, open: 0, ref: 0 }; for (const { o } of all) counts[result(o)]++;
    const head = el('div', { class: 'pm-bates' }, ...[['part', 'Part no.'], ['rev', 'Revision'], ['drawing', 'Drawing no.'], ['supplier', 'Supplier'], ['lot', 'PO / lot'], ['inspector', 'Inspector'], ['equipment', 'Equipment'], ['date', 'Date']].map(([k, l]) => {
      const i = el('input', { class: 'field', value: H[k] || '', 'aria-label': l, 'data-isir-h': k, autocomplete: 'off' }); i.addEventListener('input', () => { H[k] = i.value; S.dirty = true; }); return el('label', { class: 'pm-f' }, el('span', { text: l }), i);
    }));
    const list = el('div', { class: 'isir-list' });
    if (!all.length) list.append(el('p', { class: 'hint', text: 'No balloons yet. Choose Balloon, then tap each dimension on the drawing.' }));
    for (const { o, pi } of all) {
      const r = result(o);
      list.append(el('button', { type: 'button', class: 'isir-row ' + r, 'data-balloon': bLabel(o), onclick: () => openBalloon(o) },
        el('span', { class: 'isir-n', text: bLabel(o) }), el('span', { class: 'isir-d', text: `${o.spec.desc || 'Characteristic'} · ${specText(o.spec) || 'no spec yet'} · p.${pi + 1}` }), el('b', { class: 'isir-r', text: RES[r] })));
    }
    b.append(el('div', { class: 'isir-sum', 'data-isir': 'summary', text: `${all.length} balloon${all.length === 1 ? '' : 's'} · ${counts.pass} pass · ${counts.fail} fail · ${counts.open} not measured${counts.ref ? ` · ${counts.ref} reference` : ''}` }),
      list, el('div', { class: 'lbl', text: 'Report header' }), head,
      el('div', { class: 'save-actions pm-acts' },
        el('button', { type: 'button', class: 'btn primary big', 'data-act': 'isir-export', html: icon('save') + '<span>Export ISIR PDF</span>', onclick: () => exportIsir(build) }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'isir-xlsx', html: icon('list') + '<span>Export Excel</span>', onclick: () => exportIsirXlsx() }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'isir-import', html: icon('open') + '<span>Import measured values</span>', onclick: () => pickImport(build) })),
      el('p', { class: 'hint', text: 'Import: a CMM report or spreadsheet saved as .csv or .xlsx – one row per balloon (its number or label in the first column, or under a “Balloon” / “No.” heading) and the measured values beside it.' }));
  }, { kind: 'isir' });
}

// ---------- export: the ballooned drawing + table pages ----------
export async function tableBytes(drawingBytes) {
  const doc = await PL.PDFDocument.load(drawingBytes, { updateMetadata: false });
  doc.registerFontkit(await fontkit());
  const ttf = async (n) => new Uint8Array(await (await fetch(`fonts/${n}.ttf`)).arrayBuffer());
  const F = await doc.embedFont(await ttf('LiberationSans-Regular'), { subset: true }), FB = await doc.embedFont(await ttf('LiberationSans-Bold'), { subset: true });
  const PW = 792, PH = 612, M = 30, ink = PL.rgb(0.1, 0.1, 0.12), grey = PL.rgb(0.45, 0.45, 0.5), line = PL.rgb(0.7, 0.7, 0.74);
  const col = { pass: PL.rgb(0.1, 0.55, 0.3), fail: PL.rgb(0.78, 0.12, 0.12), open: grey, ref: grey };
  const safe = (s) => [...String(s ?? '')].map(ch => (F.getCharacterSet().includes(ch.codePointAt(0)) ? ch : '?')).join('');
  const fit = (s, f, size, w) => { s = safe(s); if (f.widthOfTextAtSize(s, size) <= w) return s; while (s && f.widthOfTextAtSize(s + '…', size) > w) s = s.slice(0, -1); return s + '…'; };
  const all = balloons(), H = S.isir || {};
  const counts = { pass: 0, fail: 0, open: 0, ref: 0 }; for (const { o } of all) counts[result(o)]++;
  const cols = [['No.', 30], ['Characteristic', 170], ['Specification', 130], ['Min', 48], ['Max', 48], ...Array.from({ length: SAMPLES }, (_, k) => [`#${k + 1}`, 46]), ['Result', 56], ['Page', 32]];
  const rowH = 18, perPage = Math.floor((PH - 2 * M - 120) / rowH);
  const pages = Math.max(1, Math.ceil(all.length / perPage));
  for (let pg = 0; pg < pages; pg++) {
    const p = doc.addPage([PW, PH]); let y = PH - M;
    p.drawText('Dimensional results (ISIR)', { x: M, y: y - 16, size: 16, font: FB, color: ink });
    p.drawText(`Page ${pg + 1} of ${pages}`, { x: PW - M - 70, y: y - 14, size: 9, font: F, color: grey });
    y -= 30;
    const hf = [['Part no.', H.part], ['Revision', H.rev], ['Drawing no.', H.drawing], ['Supplier', H.supplier], ['PO / lot', H.lot], ['Inspector', H.inspector], ['Equipment', H.equipment], ['Date', H.date]];
    hf.forEach(([k, v], i) => { const x = M + (i % 4) * ((PW - 2 * M) / 4), yy = y - Math.floor(i / 4) * 16; p.drawText(k + ':', { x, y: yy - 10, size: 8.5, font: F, color: grey }); p.drawText(fit(v || '—', FB, 9.5, (PW - 2 * M) / 4 - 60), { x: x + 56, y: yy - 10, size: 9.5, font: FB, color: ink }); });
    y -= 40;
    p.drawText(safe(`${all.length} characteristics · ${counts.pass} pass · ${counts.fail} fail · ${counts.open} not measured${counts.ref ? ` · ${counts.ref} reference` : ''}`), { x: M, y: y - 10, size: 10, font: FB, color: counts.fail ? col.fail : ink });
    y -= 26;
    let x = M; for (const [h, w] of cols) { p.drawText(h, { x: x + 3, y: y - 12, size: 8.5, font: FB, color: ink }); x += w; }
    p.drawLine({ start: { x: M, y: y - 16 }, end: { x: PW - M, y: y - 16 }, thickness: 0.8, color: ink }); y -= 16;
    for (const { o, pi } of all.slice(pg * perPage, (pg + 1) * perPage)) {
      const L = limits(o.spec), r = result(o);
      const cells = [bLabel(o), o.spec.desc || '', specText(o.spec), L?.lo == null ? '' : fmtL(L.lo, L), L?.hi == null ? '' : fmtL(L.hi, L), ...Array.from({ length: SAMPLES }, (_, k) => o.spec.kind === 'ref' ? '' : (o.actual?.[k] ?? '')), RES[r], String(pi + 1)];
      x = M;
      cells.forEach((c, k) => {
        const w = cols[k][1], j = k >= 5 && k < 5 + SAMPLES ? judge(o.spec, o.actual?.[k - 5]) : null;
        const color = k === 5 + SAMPLES ? col[r] : j === 'fail' ? col.fail : ink;
        p.drawText(fit(c, k === 5 + SAMPLES ? FB : F, 9, w - 6), { x: x + 3, y: y - 12.5, size: 9, font: k === 5 + SAMPLES || k === 0 ? FB : F, color });
        x += w;
      });
      p.drawLine({ start: { x: M, y: y - rowH }, end: { x: PW - M, y: y - rowH }, thickness: 0.4, color: line }); y -= rowH;
    }
  }
  doc.setTitle(`ISIR ${H.part || ''}`.trim()); doc.setProducer('PDF Studio');
  return doc.save();
}
// ---------- Excel: the table out, measured values in ----------
function isirRows(XL) {
  const H = S.isir || {}, all = balloons();
  const counts = { pass: 0, fail: 0, open: 0, ref: 0 }; for (const { o } of all) counts[result(o)]++;
  const X = { S_HEAD: 1, S_PASS: 2, S_FAIL: 3, S_BOLD: 4 };
  const rows = [[{ v: 'Dimensional results (ISIR)', s: X.S_BOLD }], []];
  const hf = [['Part no.', H.part], ['Revision', H.rev], ['Drawing no.', H.drawing], ['Supplier', H.supplier], ['PO / lot', H.lot], ['Inspector', H.inspector], ['Equipment', H.equipment], ['Date', H.date]];
  for (let i = 0; i < hf.length; i += 2) rows.push([{ v: hf[i][0], s: X.S_BOLD }, hf[i][1] || '', '', { v: hf[i + 1][0], s: X.S_BOLD }, hf[i + 1][1] || '']);
  rows.push([], [{ v: `${all.length} characteristics · ${counts.pass} pass · ${counts.fail} fail · ${counts.open} not measured${counts.ref ? ` · ${counts.ref} reference` : ''}`, s: X.S_BOLD }], []);
  const head = ['No.', 'Characteristic', 'Specification', 'Nominal', '+ tol', '− tol', 'Min', 'Max', 'Unit', ...Array.from({ length: SAMPLES }, (_, k) => `#${k + 1}`), 'Result', 'Page'];
  rows.push(head.map(v => ({ v, s: X.S_HEAD })));
  const nv = (v) => { const x = num(v); return x == null ? (v ?? '') : XL.decStyle(v) ? { v: x, s: XL.decStyle(v) } : x; };
  for (const { o, pi } of all) {
    const L = limits(o.spec), r = result(o), sp = o.spec;
    rows.push([
      bLabel(o), sp.desc || '', specText(sp), sp.kind === 'tol' || sp.kind === 'ref' ? nv(sp.nom) : '', sp.kind === 'tol' ? nv(sp.plus) : '', sp.kind === 'tol' ? nv(sp.minus === '' ? sp.plus : sp.minus) : '',
      L?.lo == null ? '' : (L.d >= 1 && L.d <= 4 ? { v: +fmt(L.lo), s: 5 + L.d } : +fmt(L.lo)), L?.hi == null ? '' : (L.d >= 1 && L.d <= 4 ? { v: +fmt(L.hi), s: 5 + L.d } : +fmt(L.hi)), sp.kind === 'attr' ? '' : sp.unit || '',
      ...Array.from({ length: SAMPLES }, (_, k) => { const v = sp.kind === 'ref' ? '' : (o.actual?.[k] ?? ''); const n = nv(v); return judge(sp, v) === 'fail' ? { v: typeof n === 'object' ? n.v : n, s: X.S_FAIL } : n; }),
      { v: RES[r], s: r === 'fail' ? X.S_FAIL : r === 'pass' ? X.S_PASS : 0 }, pi + 1]);
  }
  return { rows, widths: [7, 30, 22, 10, 8, 8, 10, 10, 6, ...Array(SAMPLES).fill(9), 9, 6], freeze: 0 };
}
async function exportIsirXlsx() {
  if (!balloons().length) { toast('Place at least one balloon first.', true); return; }
  try {
    const { makeXlsx } = await import('./xlsx.js?v=2.46.9');
    const XL = await import('./xlsx.js?v=2.46.9'), sh = isirRows(XL), blob = makeXlsx([{ name: 'ISIR', ...sh, landscape: true }]);
    (await import('./panels.js?v=2.46.9')).offerFile(new Uint8Array(await blob.arrayBuffer()), `${baseName(S.fileName || 'drawing')} - ISIR.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '', 'Save the ISIR workbook');
  } catch (e) { console.error(e); toast('The Excel file could not be made: ' + (e.message || e), true); }
}
function pickImport(build) {
  const inp = el('input', { type: 'file', accept: '.csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true });
  inp.addEventListener('change', async () => { const f = inp.files[0]; inp.remove(); if (f) await importActuals(f, build); });
  document.body.append(inp); inp.click();
}
const LABEL_HEAD = /^(balloon|balloon\s*(no|#|number)\.?|no\.?|#|item|char(acteristic)?\s*(no|#|number)\.?|feature\s*(no|#)?|label|id|ref)$/i;
const VALUE_HEAD = /(actual|meas|value|reading|result|sample|part|piece|^s\d+$|^#\s*\d+$|^\d+$)/i, NOT_VALUE = /(nom|tol|min|max|dev|upper|lower|usl|lsl|limit|spec|unit|desc|name|char|feature|page|status|pass|fail|ok)/i;
// rows of a CSV / Excel (a CMM export) → each balloon's measured values
export async function importActuals(file, build) {
  let rows;
  try {
    const X = await import('./xlsx.js?v=2.46.9');
    rows = /\.xlsx$/i.test(file.name) ? await X.readXlsx(new Uint8Array(await file.arrayBuffer())) : X.readCsv(await file.text(), { raw: true }); // values as written (25.00 stays 25.00)
  } catch (e) { toast(`“${file.name}” could not be read: ${e.message || e}`, true); return null; }
  rows = rows.filter(r => r && r.some(v => v !== '' && v != null));
  // a heading row with a balloon column? (else: the first column is the balloon, numbers beside it are the values)
  let hi = rows.findIndex((r, i) => i < 15 && r.some(v => LABEL_HEAD.test(String(v).trim())));
  let labCol = 0, valCols = null;
  if (hi >= 0) {
    const h = rows[hi].map(v => String(v ?? '').trim());
    labCol = h.findIndex(v => LABEL_HEAD.test(v));
    valCols = h.map((v, i) => i !== labCol && VALUE_HEAD.test(v) && !NOT_VALUE.test(v.replace(/result/i, '')) ? i : -1).filter(i => i >= 0);
    if (!valCols.length) valCols = null;
  }
  const byLabel = new Map(balloons().map(({ o }) => [bLabel(o).toLowerCase(), o]));
  const ok = [], unknown = [];
  let touched = false;
  for (const r of rows.slice(hi + 1)) {
    const lab = String(r[labCol] ?? '').trim().replace(/^balloon\s*/i, '').replace(/\.0+$/, ''); if (!lab) continue;
    const o = byLabel.get(lab.toLowerCase()); if (!o) { if (/^\w{1,6}$/.test(lab)) unknown.push(lab); continue; }
    const cells = (valCols || r.map((_, i) => i).filter(i => i !== labCol)).map(i => r[i]).filter(v => v !== '' && v != null);
    const vals = o.spec.kind === 'attr'
      ? cells.map(v => /^(ok|pass|go|yes|y|1|true|✓)$/i.test(String(v).trim()) ? 'OK' : /^(ng|fail|no.?go|no|n|0|false|✗|x)$/i.test(String(v).trim()) ? 'NG' : null).filter(Boolean)
      : cells.filter(v => typeof v === 'number' || /^[-+]?[\d.,]+$/.test(String(v).trim())).map(v => String(v).trim().replace(',', '.'));
    if (!vals.length) continue;
    if (!touched) { checkpoint(); touched = true; }
    o.actual = vals.slice(0, SAMPLES); ok.push(bLabel(o));
  }
  if (touched) { S.dirty = true; emit('objs'); }
  const missing = balloons().filter(({ o }) => o.spec.kind !== 'ref' && !ok.includes(bLabel(o))).map(({ o }) => bLabel(o));
  const msg = ok.length ? `Measured values filled for ${ok.length} balloon${ok.length > 1 ? 's' : ''} (${ok.join(', ')}).` : 'No rows matched a balloon – the first column (or a “Balloon” / “No.” column) should hold balloon numbers.';
  toast(msg + (unknown.length ? ` Not on this drawing: ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? '…' : ''}.` : '') + (ok.length && missing.length ? ` No values for: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}.` : ''), !ok.length);
  openIsir(build);
  return { ok, unknown, missing };
}
async function exportIsir(build) {
  if (!balloons().length) { toast('Place at least one balloon first.', true); return; }
  closeSheet();
  const r = await build({ skipRedactConfirm: false, compress: null }); if (!r) return;
  try {
    const bytes = await tableBytes(r.bytes);
    (await import('./panels.js?v=2.46.9')).offerFile(bytes, `${baseName(S.fileName || 'drawing')} - ISIR.pdf`, 'application/pdf', '', 'Save the ISIR report');
  } catch (e) { toast('The ISIR PDF could not be made: ' + (e.message || e), true); }
}

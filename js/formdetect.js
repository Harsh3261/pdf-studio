// Find form fields (2.35): on a flat, digital form, find where answers go — runs of underscores or dots, drawn
// answer lines (single, or a stack of lines for notes), empty boxes and empty table cells, boxes with a label at
// their top or left, and checkboxes (drawn squares or ☐ characters) — and propose a field for each, named from its
// label. Nothing is added by itself: the proposals are shown on the pages and listed, and only the ones you keep
// become fields. Scans and photos have no drawn lines or text to read, so they are reported, not guessed at.
import { el, uid, isPhotoPage } from './lib.js?v=3.13.1';
import { S, checkpoint, emit, pageMeta, textLines, pageAnnots, linesFromContent } from './state.js?v=3.13.1';
import { V, redrawAll, scrollToPage } from './viewer.js?v=3.13.1';
import { openSheet, closeSheet, toast, busy } from './ui.js?v=3.13.1';

// ---------- what the page draws: horizontal / vertical rules and rectangles (page space, y up) ----------
export async function pageShapes(page) {
  const { OPS } = await import('../vendor/pdf.min.mjs?v=3.13.1');
  const ol = await page.getOperatorList();
  const PAINT = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const FILL_ONLY = new Set([OPS.fill, OPS.eoFill]);
  const H = [], Vs = [], rects = [];
  let m = [1, 0, 0, 1, 0, 0], inAnnot = 0; const stack = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const tp = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const seg = (p, q) => {
    const dx = q[0] - p[0], dy = q[1] - p[1];
    if (Math.abs(dy) < 0.8 && Math.abs(dx) >= 3) H.push({ y: (p[1] + q[1]) / 2, x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]) });
    else if (Math.abs(dx) < 0.8 && Math.abs(dy) >= 3) Vs.push({ x: (p[0] + q[0]) / 2, y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) });
  };
  const box = (b, fillOnly) => {
    const w = b[2] - b[0], h = b[3] - b[1];
    if (h <= 2.6 && w >= 3) H.push({ y: (b[1] + b[3]) / 2, x0: b[0], x1: b[2] }); // a rule drawn as a thin filled bar
    else if (w <= 2.6 && h >= 3) Vs.push({ x: (b[0] + b[2]) / 2, y0: b[1], y1: b[3] });
    else if (w > 2.6 && h > 2.6) {
      if (fillOnly) b.filled = true;
      rects.push(b);
      if (!fillOnly) {
        H.push({ y: b[1], x0: b[0], x1: b[2] }, { y: b[3], x0: b[0], x1: b[2] });
        Vs.push({ x: b[0], y0: b[1], y1: b[3] }, { x: b[2], y0: b[1], y1: b[3] });
      }
    }
  };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.beginAnnotation) { inAnnot++; continue; } if (fn === OPS.endAnnotation) { inAnnot--; continue; }
    if (inAnnot > 0) continue; // fields' and comments' own appearances are not the page's drawing
    if (fn === OPS.save) stack.push(m); else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (a?.[0]) m = mul(m, a[0]); } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.constructPath) {
      const paintOp = ol.fnArray[i + 1];
      if (!PAINT.has(paintOp)) continue; // clipping paths and paths never painted
      const fillOnly = FILL_ONLY.has(paintOp);
      const ops = a[0], c = a[1]; let k = 0, cur = null, start = null, sub = [], curved = false;
      const endSub = () => {
        // a closed four-sided axis-aligned outline is a box too
        if (!curved && sub.length >= 4 && sub.length <= 5) {
          const xs = sub.map(p => p[0]), ys = sub.map(p => p[1]);
          const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
          const axis = sub.every(p => (Math.abs(p[0] - b[0]) < 0.8 || Math.abs(p[0] - b[2]) < 0.8) && (Math.abs(p[1] - b[1]) < 0.8 || Math.abs(p[1] - b[3]) < 0.8));
          if (axis && b[2] - b[0] > 2.6 && b[3] - b[1] > 2.6) { if (fillOnly) b.filled = true; rects.push(b); }
        }
        sub = []; curved = false;
      };
      for (const op of ops) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = c.slice(k, k + 4); k += 4;
          const pts = [tp(x, y), tp(x + w, y), tp(x + w, y + h), tp(x, y + h)];
          const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
          if (Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 || Math.abs(m[0]) < 1e-6 && Math.abs(m[3]) < 1e-6) box([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], fillOnly);
          cur = start = pts[0];
        } else if (op === OPS.moveTo) { endSub(); cur = start = tp(c[k], c[k + 1]); k += 2; sub = [cur]; }
        else if (op === OPS.lineTo) { const p = tp(c[k], c[k + 1]); k += 2; if (cur && !fillOnly) seg(cur, p); cur = p; sub.push(p); }
        else if (op === OPS.curveTo) { cur = tp(c[k + 4], c[k + 5]); k += 6; curved = true; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { cur = tp(c[k + 2], c[k + 3]); k += 4; curved = true; }
        else if (op === OPS.closePath) { if (cur && start && !fillOnly) seg(cur, start); if (sub.length && start && (Math.abs(sub[sub.length - 1][0] - start[0]) > 0.5 || Math.abs(sub[sub.length - 1][1] - start[1]) > 0.5)) sub.push(start); cur = start; }
      }
      endSub();
    }
  }
  return { H, V: Vs, rects };
}

// ---------- geometry helpers ----------
const area = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const overlapSmall = (a, b) => inter(a, b) / Math.max(1e-6, Math.min(area(a), area(b)));
function cluster(vals, tol) {
  const s = [...vals].sort((a, b) => a - b), out = [];
  for (const v of s) { const l = out[out.length - 1]; if (l && v - l.max <= tol) { l.max = v; l.sum += v; l.n++; } else out.push({ min: v, max: v, sum: v, n: 1 }); }
  return out.map(c => c.sum / c.n);
}
// the union of segments along one line, as sorted intervals
function coverMap(segs, key, a, b, tol) {
  const pos = cluster(segs.map(s => s[key]), tol), map = new Map(pos.map(p => [p, []]));
  for (const s of segs) { let best = pos[0], bd = Infinity; for (const p of pos) { const d = Math.abs(p - s[key]); if (d < bd) { bd = d; best = p; } } map.get(best).push([s[a], s[b]]); }
  for (const [p, iv] of map) {
    iv.sort((x, y) => x[0] - y[0]); const u = [];
    for (const v of iv) { const l = u[u.length - 1]; if (l && v[0] <= l[1] + 2) l[1] = Math.max(l[1], v[1]); else u.push([...v]); }
    map.set(p, u);
  }
  return { pos, map };
}
const covered = (iv, a, b) => iv?.some(v => v[0] <= a + 2 && v[1] >= b - 2);

// Clean a label into a field name: no answer blanks, no trailing colon, no dots (a dot means a field hierarchy)
export function fieldName(label) {
  const s = String(label || '').replace(/[_…]+|\.{2,}/g, ' ').replace(/[\s:*#\-–]+$/g, '').replace(/^[\s\-–•▪☐□❑▢]+/, '').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  return s.slice(0, 40).trim();
}
const SIG = /\bsign(ature|ed|ed by)?\b|\bsignature\b/i, NOTES = /comment|note|remark|description|reason|address|details|explain|observation|disposition|action/i;
const FORMWORD = /\b(name|date|signature|signed|sign|title|phone|tel|e-?mail|address|company|customer|supplier|part|lot|qty|quantity|inspector|inspected|approved|checked|reviewed|by|no\.?|number|rev|revision|serial|order|p\.?o\.?|remarks?|comments?|notes?|result|pass|fail|accept|reject|yes|no)\b/i;
const BOXCH = /[☐□❑▢]/;

// split each text line where there is a wide gap (pdf.js joins far-apart pieces of one baseline with spaces)
export function phrases(lines) {
  const out = [];
  for (const l of lines) {
    let cur = null;
    const flush = () => { if (cur && cur.str.trim()) { cur.str = cur.str.trim(); cur.rect = [cur.x0, l.rect[1], cur.x1, l.rect[3]]; out.push(cur); } cur = null; };
    for (const it of l.items) {
      if (!it.str) continue;
      if (!it.str.trim()) { if (cur && it.w > l.size * 0.9) flush(); else if (cur) cur.str += it.str; continue; }
      if (cur && it.x - cur.x1 > l.size * 0.9) flush();
      if (!cur) cur = { str: '', x0: it.x, x1: it.x, y: l.y, size: l.size, angle: 0, items: [] };
      if (cur.items.length && it.x - cur.x1 > l.size * 0.12 && !cur.str.endsWith(' ')) cur.str += ' ';
      cur.str += it.str; cur.x1 = Math.max(cur.x1, it.x + it.w); cur.items.push(it);
    }
    flush();
  }
  return out;
}

// ---------- the detector (pure: page text lines + shapes in, proposals out) ----------
// lines: from linesFromContent (y-up page space); shapes: from pageShapes; existing: rects of fields already there
export function detectFields({ lines, shapes, view, existing = [] }) {
  // work in phrases, not whole lines: one text line can hold "Part number ____   Heat lot ____" labels far apart
  const L = phrases(lines.filter(l => l.angle === 0 && l.str.trim()));
  const pageW = view[2] - view[0];
  const out = [];
  const textIn = (r, pad = 1) => L.filter(l => { const cx = (l.rect[0] + l.rect[2]) / 2, cy = (l.rect[1] + l.rect[3]) / 2; return cx > r[0] + pad && cx < r[2] - pad && cy > r[1] + pad && cy < r[3] - pad; });
  const textHits = (r) => L.filter(l => inter(l.rect, r) > area(l.rect) * 0.25 && !/^[_.\s…]+$/.test(l.str));
  // the label to the left on the same row (nearest), or the caption just below / just above
  const labelLeft = (r, maxGap = 170) => {
    const cy = (r[1] + r[3]) / 2, h = r[3] - r[1];
    let best = null, bd = Infinity;
    for (const l of L) {
      if (l.rect[2] > r[0] + 3 || r[0] - l.rect[2] > maxGap) continue;
      const lc = (l.rect[1] + l.rect[3]) / 2;
      if (Math.abs(lc - cy) > Math.max(h * 0.75, l.size * 0.9) && !(l.y >= r[1] - 3 && l.y <= r[3])) continue;
      const d = r[0] - l.rect[2]; if (d < bd) { bd = d; best = l; }
    }
    return best;
  };
  const labelBelow = (r) => L.find(l => l.rect[3] <= r[1] + 2 && r[1] - l.rect[3] < 12 && l.rect[0] < r[2] && l.rect[2] > r[0] && l.rect[0] > r[0] - 20);
  const labelAbove = (r) => L.filter(l => l.rect[1] >= r[3] - 2 && l.rect[1] - r[3] < 16 && l.rect[0] < r[2] && l.rect[2] > r[0] && l.rect[0] >= r[0] - 30).sort((a, b) => a.rect[1] - b.rect[1])[0];
  const lastPart = (s) => { const p = s.split(/_{3,}|\.{4,}|…{2,}|\s{3,}/).map(x => x.trim()).filter(Boolean); return p[p.length - 1] || s; };
  const add = (p) => { if (p.rect[2] - p.rect[0] < 6 || p.rect[3] - p.rect[1] < 6) return; out.push(p); };
  const kind = (name, h) => SIG.test(name) ? 'sig' : (h >= 30 && NOTES.test(name)) || h >= 42 ? 'multiline' : 'text';

  // 1) checkbox characters in the text; the label is the text after the box, up to the next box or a wide gap
  for (const l of lines) {
    if (l.angle !== 0 || !BOXCH.test(l.str)) continue;
    const ch = [];
    for (const it of l.items) { if (!it.str) continue; const a = [...it.str]; a.forEach((c, i) => ch.push({ c, x: it.x + it.w * i / a.length, x1: it.x + it.w * (i + 1) / a.length })); }
    ch.forEach((b, k) => {
      if (!BOXCH.test(b.c)) return;
      let lab = '', last = b.x1;
      for (let j = k + 1; j < ch.length; j++) {
        const q = ch[j]; if (BOXCH.test(q.c)) break;
        if (q.c.trim() && q.x - last > l.size * 1.5 && lab.trim()) break;
        lab += q.c; if (q.c.trim()) last = q.x1;
      }
      lab = lab.trim().split(/\s{3,}/)[0];
      // the box drawn in a symbol font often comes as its own line: then the label is the next text on its baseline
      if (!lab) lab = L.filter(q => q.x0 >= b.x1 - 1 && q.x0 - b.x1 < l.size * 2 && Math.abs(q.y - l.y) < l.size * 0.4).sort((x, y) => x.x0 - y.x0)[0]?.str || '';
      const s = l.size * 0.78;
      add({ sub: 'check', rect: [b.x + 0.5, l.y - l.size * 0.08, b.x + 0.5 + s, l.y - l.size * 0.08 + s], label: lab, why: 'box character' });
    });
  }
  // a question to the left of a row of boxes ("Approved: ☐ Yes ☐ No") goes in front of each box's own label
  // (it can also stand in one piece with the boxes: what is before the first of them, 3.14.0)
  const question = (x, y, size) => L.map(q => BOXCH.test(q.str) ? { ...q, str: q.str.split(BOXCH)[0].trim(), x1: Math.min(q.x1, x) } : q).filter(q => q.x0 < x - 1 && q.x1 <= x + 1 && x - q.x1 < 260 && Math.abs(q.y - y) < size * 0.4 && /[:?]$/.test(q.str)).sort((a, b) => b.x0 - a.x0)[0];
  for (const p of out) if (p.sub === 'check') { const q = question(p.rect[0], p.rect[1] + 1, p.rect[3] - p.rect[1] + 3); if (q && p.label && fieldName(q.str) !== fieldName(p.label)) p.label = fieldName(q.str) + ' ' + p.label; }
  // 2) drawn squares (outlined checkboxes only; ignore solid filled swatches/bullets and tiny icons)
  const squares = shapes.rects.filter(b => { if (b.filled) return false; const w = b[2] - b[0], h = b[3] - b[1]; return w >= 7 && w <= 20 && h >= 7 && h <= 20 && w / h > 0.75 && w / h < 1.35; });
  for (const b of squares) {
    if (textIn(b, 0).length) continue;
    const cy = (b[1] + b[3]) / 2;
    const right = L.filter(l => l.rect[0] >= b[2] - 1 && l.rect[0] - b[2] < 40 && Math.abs((l.rect[1] + l.rect[3]) / 2 - cy) < 8).sort((x, y) => x.rect[0] - y.rect[0])[0];
    const lab = right ? right.str.split(BOXCH)[0] : (labelLeft(b, 40)?.str || '');
    const inCol = squares.filter(s => s !== b && Math.abs(s[0] - b[0]) < 2.5).length >= 2;
    if (!fieldName(lastPartLeft(lab, !!right)) && !inCol) continue; // unlabelled standalone square is decoration, not a checkbox
    add({ sub: 'check', rect: [b[0] + 0.5, b[1] + 0.5, b[2] - 0.5, b[3] - 0.5], label: lastPartLeft(lab, !!right), why: 'drawn box' });
  }
  function lastPartLeft(s, isRight) { return isRight ? s.split(/\s{3,}/)[0] : lastPart(s); }
  // 3) runs of underscores / dots in the text
  for (const l of L) {
    let prevEnd = 0;
    for (const it of l.items) {
      if (!it.str) continue;
      const re = /_{3,}|\.{5,}|…{2,}/g; let mt;
      const n = it.str.length;
      while ((mt = re.exec(it.str))) {
        const x0 = it.x + it.w * mt.index / n, x1 = it.x + it.w * (mt.index + mt[0].length) / n;
        if (x1 - x0 < 18) continue;
        // dot leaders followed by a page number / code / price (contents page, catalogue index) are NOT form blanks
        if (/^[.…]+$/.test(mt[0])) {
          const afterInRun = it.str.slice(mt.index + mt[0].length).trim();
          const afterOnLine = L.filter(q => q !== l && Math.abs(q.y - l.y) < l.size * 0.4 && q.rect[0] >= x1 - 4 && q.rect[0] - x1 < 48).sort((a, b) => a.rect[0] - b.rect[0])[0]?.str?.trim() || '';
          const tail = afterInRun || afterOnLine;
          if (/^(?:p(?:g|age)?\.?\s*)?(?:[A-Z]{0,2}\d{1,4}(?:[-–]\d{1,4})?|[ivxlcdm]{1,6}|[$€£¥]\s*\d[\d.,]*)$/i.test(tail)) continue;
        }
        const r = [x0, l.y - l.size * 0.22, x1, l.y + l.size * 0.95];
        const offset = Math.max(0, l.str.indexOf(it.str.trim())) + Math.max(0, mt.index - (it.str.length - it.str.trimStart().length));
        let lab = l.str.slice(prevEnd, Math.max(prevEnd, offset)).trim(); prevEnd = offset + mt[0].length;
        lab = lastPart(lab);
        if (!fieldName(lab)) lab = labelBelow(r)?.str || labelLeft(r)?.str || '';
        add({ sub: kind(fieldName(lab), r[3] - r[1]), rect: r, label: lab, why: 'underscores' });
      }
    }
  }
  // 4) table cells and boxes from the rules
  const tol = 1.6;
  const Hc = coverMap(shapes.H.filter(s => s.x1 - s.x0 >= 6), 'y', 'x0', 'x1', tol), Vc = coverMap(shapes.V.filter(s => s.y1 - s.y0 >= 6), 'x', 'y0', 'y1', tol);
  const cells = [];
  if (Hc.pos.length <= 90 && Vc.pos.length <= 90) {
    const ys = Hc.pos, xs = Vc.pos;
    for (let i = 0; i < ys.length; i++) for (let j = i + 1; j < ys.length; j++) {
      const yb = ys[i], yt = ys[j], h = yt - yb; if (h < 7) continue; if (h > 320) break;
      const hb = Hc.map.get(yb), ht = Hc.map.get(yt);
      for (let a = 0; a < xs.length; a++) {
        const xl = xs[a]; if (!covered(Vc.map.get(xl), yb, yt)) continue;
        for (let b = a + 1; b < xs.length; b++) {
          const xr = xs[b]; if (xr - xl < 9) continue;
          if (!covered(hb, xl, xr) || !covered(ht, xl, xr)) { if (!covered(hb, xl, xl + 4) && !covered(ht, xl, xl + 4)) break; continue; }
          if (!covered(Vc.map.get(xr), yb, yt)) continue;
          // smallest boxes only: no rule crossing it from side to side
          let split = false;
          for (let k = i + 1; k < j && !split; k++) if (covered(Hc.map.get(ys[k]), xl, xr)) split = true;
          for (let k = a + 1; k < b && !split; k++) if (covered(Vc.map.get(xs[k]), yb, yt)) split = true;
          if (!split) cells.push([xl, yb, xr, yt]);
          break; // the nearest right side closes this box
        }
      }
    }
  }
  for (const b of shapes.rects) if (!b.filled && !cells.some(c => overlapSmall(c, b) > 0.9 && Math.abs(area(c) - area(b)) < area(b) * 0.1)) cells.push(b);
  const usedLines = [];
  const rowOf = (c) => cells.filter(d => Math.abs(d[1] - c[1]) < 2 && Math.abs(d[3] - c[3]) < 2).sort((x, y) => x[0] - y[0]);
  const isSquare = (c) => squares.some(s => overlapSmall(s, c) > 0.8);
  for (const c of cells) {
    const w = c[2] - c[0], h = c[3] - c[1];
    if (w > pageW * 0.97 && h > 120) continue; // a page frame
    if (isSquare(c) || h < 9 || w < 14) continue;
    const inside = textIn(c);
    if (!inside.length) {
      if (h > 300) continue;
      // name: the label in the cell to its left, else its column's heading (+ the row's first label)
      const row = rowOf(c), idx = row.findIndex(d => Math.abs(d[0] - c[0]) < 1);
      let left = null; for (let k = idx - 1; k >= 0 && !left; k--) { const t = textIn(row[k]); if (t.length) left = t.map(x => x.str).join(' '); }
      // a heading row: the top row of this column, every cell of it labelled
      let head = null;
      const col = cells.filter(d => Math.abs(d[0] - c[0]) < 2 && Math.abs(d[2] - c[2]) < 2 && d[1] >= c[3] - 2).sort((x, y) => x[1] - y[1]);
      const topCell = col[col.length - 1];
      if (topCell) { const hr = rowOf(topCell); if (hr.length > 1 && hr.every(d => textIn(d).length)) head = textIn(topCell).map(x => x.str).join(' '); }
      const firstText = row.find(d => textIn(d).length);
      const rowLab = firstText && firstText[0] < c[0] ? textIn(firstText).map(x => x.str).join(' ') : '';
      const lab0 = head ? head + (rowLab && rowLab !== head ? ' ' + rowLab : '') : (left || '');
      let lab = lab0;
      if (!lab) lab = labelLeft(c, 120)?.str || labelAbove(c)?.str || '';
      if (!fieldName(lab)) continue; // an empty box with nothing saying what goes in it is more likely decoration
      const r = [c[0] + 1.5, c[1] + 1.5, c[2] - 1.5, c[3] - 1.5];
      add({ sub: kind(fieldName(lab), h), rect: r, label: lab, why: 'empty box', inTable: row.length > 1 });
      continue;
    }
    if (inside.length !== 1 || h > 160) continue;
    const t = inside[0];
    if (/^[_.\s…]+$/.test(t.str) || BOXCH.test(t.str) || t.size >= 13.5) continue; // headings/banners inside boxes are not form fields
    const freeRight = c[2] - t.rect[2], freeBelow = t.rect[1] - c[1];
    const th = t.rect[3] - t.rect[1];
    if (freeBelow >= Math.max(13, th * 1.2) && t.rect[3] > c[3] - Math.max(14, h * 0.45) && t.rect[0] - c[0] < w * 0.5) {
      const r = [c[0] + 1.5, c[1] + 1.5, c[2] - 1.5, t.rect[1] - 1];
      add({ sub: kind(fieldName(t.str), r[3] - r[1]), rect: r, label: t.str, why: 'label in box' });
    } else if (freeRight >= Math.max(50, w * 0.4) && t.rect[0] - c[0] < w * 0.35 && (rowOf(c).length === 1 || /:\s*$/.test(t.str))) {
      const r = [t.rect[2] + 4, c[1] + 1.5, c[2] - 1.5, c[3] - 1.5];
      add({ sub: kind(fieldName(t.str), r[3] - r[1]), rect: r, label: t.str, why: 'label in box' });
    }
  }
  // 5) answer lines drawn under nothing: alone (with a label at the left or a caption below) or stacked (notes)
  const onCell = (s) => cells.some(c => (Math.abs(c[1] - s.y) < 2 || Math.abs(c[3] - s.y) < 2) && Math.min(s.x1, c[2]) - Math.max(s.x0, c[0]) > 4);
  const free = shapes.H.filter(s => s.x1 - s.x0 >= 36 && !onCell(s)).map(s => ({ ...s }));
  // merge pieces of one line
  free.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const lines2 = [];
  for (const s of free) { const p = lines2[lines2.length - 1]; if (p && Math.abs(p.y - s.y) < 1 && s.x0 <= p.x1 + 2) p.x1 = Math.max(p.x1, s.x1); else lines2.push(s); }
  const ok = lines2.filter(s => {
    // underlining text (or a line struck through text) is not a place to write
    return !L.some(l => l.rect[0] < s.x1 - 2 && l.rect[2] > s.x0 + 2 && ((l.y >= s.y - 1 && l.y - s.y < l.size * 0.6) || (l.rect[1] < s.y && l.rect[3] > s.y + 1)) && Math.min(l.rect[2], s.x1) - Math.max(l.rect[0], s.x0) > Math.min(s.x1 - s.x0, l.rect[2] - l.rect[0]) * 0.3);
  });
  const done = new Set();
  ok.sort((a, b) => b.y - a.y);
  for (const s of ok) {
    if (done.has(s)) continue;
    const stack = [s]; done.add(s);
    for (const o of ok) { const last = stack[stack.length - 1]; if (done.has(o)) continue; if (Math.abs(o.x0 - s.x0) < 4 && Math.abs(o.x1 - s.x1) < 4 && last.y - o.y >= 10 && last.y - o.y <= 32) { stack.push(o); done.add(o); } }
    const top = stack[0], bot = stack[stack.length - 1];
    // how high the answer can go: up to the text above, at most one line's height
    const above = L.filter(l => l.rect[0] < top.x1 && l.rect[2] > top.x0 && l.rect[1] >= top.y - 0.5).map(l => l.rect[1]);
    const room = Math.min(stack.length > 1 ? (top.y - bot.y) / (stack.length - 1) : 20, ...above.map(y => y - top.y - 1));
    if (room < 9 && stack.length === 1) continue;
    const r = [top.x0, bot.y + 1, top.x1, top.y + Math.max(9, Math.min(room, 22))];
    let labL = labelLeft([top.x0, top.y, top.x1, top.y + 12], 60);
    let lab = labL ? lastPart(labL.str) : '';
    // a wide section divider rule with no colon/form label on the left is layout chrome, not a form blank
    if (stack.length === 1 && top.x1 - top.x0 >= pageW * 0.7 && !(/:\s*$/.test(lab) || FORMWORD.test(fieldName(lab)))) continue;
    // a caption under the line ("Inspector signature", "Date"): short, no figures, and not under a page-wide rule
    if (!fieldName(lab) && top.x1 - top.x0 < pageW * 0.65) {
      const cp = labelBelow([top.x0, bot.y, top.x1, bot.y + 1]), cap = cp?.str || '';
      // (a rule over a table's heading row has several phrases under it: not a caption)
      const row = cp ? L.filter(q => Math.abs(q.y - cp.y) < 2 && q.rect[0] < top.x1 && q.rect[2] > top.x0) : [];
      if (cap.length <= 32 && !/\d/.test(cap) && row.length === 1 && cp.rect[0] - top.x0 < 20 && (cp.size <= 11 || FORMWORD.test(cap))) lab = cap;
    }
    if (!fieldName(lab) && stack.length > 1) lab = labelAbove(r)?.str || '';
    if (!fieldName(lab)) continue;
    if (stack.length > 1) add({ sub: SIG.test(lab) ? 'sig' : 'multiline', rect: r, label: lab, why: 'lines' });
    else {
      if (SIG.test(fieldName(lab))) r[3] = Math.max(r[3], top.y + Math.min(34, Math.min(...above.map(y => y - top.y - 1), 34)));
      add({ sub: kind(fieldName(lab), r[3] - r[1]), rect: r, label: lab, why: 'line' });
    }
    usedLines.push(s);
  }
  // keep the first of overlapping proposals (characters / boxes, then blanks, then boxes, then lines), drop
  // what is already a field, and anything sitting on text
  // a page of running text (a paper, a report) is not a form: only proposals that look like a form's survive there
  const longP = L.filter(q => q.str.split(/\s+/).length >= 8).length, prose = longP >= 12 && longP >= L.length * 0.3;
  const labelOk = (p) => {
    const t = fieldName(p.label), letters = (t.match(/\p{L}/gu) || []).length;
    if (p.sub === 'check' && p.why === 'box character' && !t) return true; // an explicit Unicode checkbox character
    if (letters < 2 || (t.replace(/[^\p{L}\s]/gu, '').length) / Math.max(1, t.length) < 0.6) return false;
    if (t.split(/\s+/).length > (p.inTable ? 8 : 6)) return false;
    if (prose && !(/:\s*$/.test(String(p.label).trim()) || FORMWORD.test(t) || p.sub === 'check')) return false;
    return true;
  };
  const kept = [];
  for (const p of out) {
    if (!labelOk(p)) continue;
    if (existing.some(e => overlapSmall(e, p.rect) > 0.4)) continue;
    if (kept.some(k => overlapSmall(k.rect, p.rect) > 0.3)) continue;
    if (p.sub !== 'check' && p.why !== 'underscores' && textHits(p.rect).length) continue;
    p.name = fieldName(p.label) || ({ check: 'Check', sig: 'Signature', multiline: 'Notes' }[p.sub] || 'Text');
    kept.push(p);
  }
  return kept;
}

// ---------- whole document, with names made unique ----------
export async function findFields(onProgress) {
  const res = [], taken = new Set(), scanned = [];
  for (const e of S.pages) for (const o of e.objs) if (o.type === 'field') taken.add(o.name);
  // the document as it would be saved: a form built here (text boxes, lines, boxes on a blank page) counts too
  onProgress?.('Reading the pages…');
  const { buildPdf } = await import('./save.js?v=3.13.1'), { pdfjsLib, PDFJS_OPTS } = await import('./lib.js?v=3.13.1');
  const built = await buildPdf({});
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: built.bytes }).promise;
  try {
    for (let i = 0; i < S.pages.length; i++) {
      const e = S.pages[i];
      onProgress?.(`Page ${i + 1} of ${S.pages.length}…`);
      if (isPhotoPage(e) && !e.objs.some(o => o.type === 'text' || o.type === 'line' || o.type === 'shape')) { scanned.push(i + 1); continue; }
      // a scanned page from a file (no text of its own) is not read either, even if made searchable
      if (e.src) { const own = await textLines(e).catch(() => []); const meta = await pageMeta(e); const sh0 = own.some(l => l.str.trim()) ? null : await pageShapes(meta.page); if (sh0 && sh0.H.length + sh0.V.length < 4 && !e.objs.some(o => o.type === 'text')) { scanned.push(i + 1); continue; } }
      const page = await pdf.getPage(i + 1);
      const [tc, shapes, ann] = await Promise.all([page.getTextContent(), pageShapes(page), page.getAnnotations()]);
      const lines = linesFromContent(tc);
      if (!lines.some(l => l.str.trim()) && shapes.H.length + shapes.V.length < 4) continue; // an empty page
      for (const a of ann) if (a.subtype === 'Widget' && a.fieldName) taken.add(a.fieldName);
      const existing = ann.filter(a => a.subtype === 'Widget').map(a => a.rect);
      const props = detectFields({ lines, shapes, view: page.view, existing });
      props.sort((a, b) => (b.rect[3] - a.rect[3]) > 6 ? 1 : (a.rect[3] - b.rect[3]) > 6 ? -1 : a.rect[0] - b.rect[0]);
      for (const p of props) {
        let n = p.name, k = 2; while (taken.has(n)) n = `${p.name} ${k++}`;
        taken.add(n);
        res.push({ ...p, name: n, key: e.key, page: i + 1, on: true, id: uid() });
      }
    }
  } finally { pdf.destroy(); }
  return { props: res, scanned };
}

// ---------- the review sheet ----------
const TYPES = [['text', 'Text'], ['multiline', 'Text box'], ['check', 'Checkbox'], ['sig', 'Signature']];
export async function openFind() {
  if (!S.pages.length) { toast('Open a PDF form first.'); return; }
  busy('Looking for form fields…');
  let found;
  try { found = await findFields((m) => busy('Looking for form fields… ' + m)); }
  catch (err) { busy(); toast('Form fields could not be looked for: ' + err.message, true); return; }
  busy();
  const { props, scanned } = found;
  V.proposals = props; V.propCur = null; redrawAll();
  const done = () => { V.proposals = []; V.propCur = null; redrawAll(); };
  openSheet(props.length ? `Found ${props.length} possible field${props.length > 1 ? 's' : ''}` : 'No form fields found', (b) => {
    if (!props.length) {
      b.append(el('div', { class: 'note info', text: scanned.length === S.pages.length
        ? 'These pages are scans or photos, with no drawn lines or text for the finder to read. Find form fields works on digital PDF forms (made on a computer). Add fields by hand with the field tools in Fill & Sign.'
        : 'No blanks, answer lines, empty boxes or checkboxes were found that aren’t already fields. Add fields by hand with the field tools in Fill & Sign.' }));
      b.append(el('button', { type: 'button', class: 'btn primary', text: 'OK', onclick: () => closeSheet() }));
      return;
    }
    b.append(el('div', { class: 'note info', text: 'Nothing is added yet. Each proposal is outlined on the page (green = keep). Untick what isn’t a field, fix names or types, then add.' + (scanned.length ? ` Page${scanned.length > 1 ? 's' : ''} ${scanned.join(', ')} ${scanned.length > 1 ? 'are scans or photos and were' : 'is a scan or photo and was'} skipped.` : '') }));
    const addBtn = el('button', { type: 'button', class: 'btn primary', id: 'ffAdd' });
    const count = () => { const n = props.filter(p => p.on).length; addBtn.textContent = n ? `Add ${n} field${n > 1 ? 's' : ''}` : 'Nothing ticked'; addBtn.disabled = !n; };
    const list = el('div', { class: 'ff-list' });
    const row = (p) => {
      const cb = el('input', { type: 'checkbox', class: 'ff-on' }); cb.checked = p.on;
      cb.onchange = () => { p.on = cb.checked; count(); focus(); };
      const nm = el('input', { class: 'field ff-name', value: p.name, 'aria-label': 'Field name' });
      nm.onchange = () => { p.name = nm.value.trim().replace(/\./g, ' ') || p.name; nm.value = p.name; };
      nm.onfocus = () => focus();
      const ty = el('select', { class: 'field ff-type', 'aria-label': 'Field type' }, ...TYPES.map(([v, l]) => { const o = el('option', { value: v, text: l }); if (v === p.sub) o.selected = true; return o; }));
      ty.onchange = () => { p.sub = ty.value; if (p.sub === 'check') { const s = Math.min(p.rect[2] - p.rect[0], p.rect[3] - p.rect[1], 14); p.rect = [p.rect[0], p.rect[1], p.rect[0] + s, p.rect[1] + s]; } redrawAll(); };
      const go = el('button', { type: 'button', class: 'btn small ff-show', text: `p${p.page}` });
      const focus = () => { V.propCur = p.id; redrawAll(); scrollToPage(S.pages.findIndex(x => x.key === p.key), p.rect); for (const x of list.children) x.classList.toggle('cur', x.dataset.id === p.id); };
      go.onclick = focus;
      const r = el('div', { class: 'ff-row', 'data-id': p.id }, cb, nm, ty, go);
      return r;
    };
    for (const p of props) list.append(row(p));
    const all = el('button', { type: 'button', class: 'btn small', text: 'Tick all', onclick: () => { props.forEach(p => p.on = true); list.querySelectorAll('.ff-on').forEach(c => c.checked = true); count(); redrawAll(); } });
    const none = el('button', { type: 'button', class: 'btn small', text: 'Untick all', onclick: () => { props.forEach(p => p.on = false); list.querySelectorAll('.ff-on').forEach(c => c.checked = false); count(); redrawAll(); } });
    b.append(el('div', { class: 'row save-actions' }, addBtn, el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => closeSheet() })));
    b.append(el('div', { class: 'row' }, all, none), list);
    addBtn.onclick = () => {
      const pick = props.filter(p => p.on); if (!pick.length) return;
      checkpoint();
      const keys = new Set();
      for (const p of pick) {
        const e = S.pages.find(x => x.key === p.key); if (!e) continue;
        e.objs.push({ id: uid(), type: 'field', sub: p.sub, rect: p.rect.map(v => Math.round(v * 100) / 100), name: p.name, options: [], border: false, found: true });
        keys.add(e.key);
      }
      for (const k of keys) emit('objs', k);
      closeSheet();
      toast(`Added ${pick.length} field${pick.length > 1 ? 's' : ''}. They become fillable when you save. Undo takes them all off.`);
    };
    count();
  }, { compact: true, kind: 'findfields', onClose: done });
}

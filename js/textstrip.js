// True edit (2.40): when a line of the PDF is retyped (an edit, a paragraph, a line moved by Flow), its old letters are
// taken out of the page itself, not only covered. So the saved file holds the new text once: search, copy and
// pdftotext find what you wrote, not the old words underneath.
// Only text-showing operators (Tj, TJ, ', ") whose position is inside the cover of an edited line are removed; nothing
// else on the page changes (drawings, pictures, other text, the text state). A removed operator's own advance does not
// matter when the next text kept in the same text object is placed from the line start again (Td, TD, T*, Tm, ', ");
// when it is not (the next words run on from the removed ones), the operator is kept, and the cover hides it as before.
// Text inside form XObjects is left alone (covered). Any surprise: the page is left exactly as it was.
import { PL } from './lib.js?v=2.41.0';

const WS = new Set([0, 9, 10, 12, 13, 32]), DELIM = new Set([...'()<>[]{}/%'].map(c => c.charCodeAt(0)));
// operators with their operand starts and their end, over a latin-1 string of the content
export function ops(s) {
  const n = s.length, out = []; let i = 0, args = [], argStart = -1;
  const word = () => { const a = i; while (i < n && !WS.has(s.charCodeAt(i)) && !DELIM.has(s.charCodeAt(i))) i++; return s.slice(a, i); };
  const skipLit = () => { let d = 1; while (i < n && d) { const c = s[i++]; if (c === '\\') i++; else if (c === '(') d++; else if (c === ')') d--; } };
  const val = () => { // one operand (returns a light value: numbers, names, strings as { str }, arrays)
    const c = s.charCodeAt(i);
    if (c === 40) { const a = ++i; skipLit(); return { str: s.slice(a, i - 1), lit: true }; }
    if (c === 60) { if (s[i + 1] === '<') { let d = 0; while (i < n) { if (s.startsWith('<<', i)) { d++; i += 2; } else if (s.startsWith('>>', i)) { d--; i += 2; if (!d) break; } else if (s[i] === '(') { i++; skipLit(); } else i++; } return { dict: true }; }
      const a = ++i; while (i < n && s[i] !== '>') i++; i++; return { str: s.slice(a, i - 1), hex: true }; }
    if (c === 91) { i++; const arr = []; for (;;) { while (i < n && WS.has(s.charCodeAt(i))) i++; if (i >= n) break; if (s[i] === ']') { i++; break; } if (s[i] === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; } arr.push(val()); } return arr; }
    if (c === 47) { i++; return { name: word() }; }
    const w = word(); if (!w) { i++; return null; }
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(w) ? +w : { kw: w };
  };
  while (i < n) {
    const c = s.charCodeAt(i);
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    const at = i, v = val();
    if (v && v.kw != null) {
      const k = v.kw;
      if (k === 'true' || k === 'false' || k === 'null') { if (argStart < 0) argStart = at; args.push(k === 'true'); continue; }
      if (k === 'BI') { // an inline picture: up to EI after its data
        const m = /\sID[\s]/g; m.lastIndex = i; const r = m.exec(s); if (!r) throw new Error('inline image');
        const e = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g; e.lastIndex = r.index + 4; const r2 = e.exec(s); if (!r2) throw new Error('inline image');
        i = r2.index + 3; out.push({ op: 'BI', start: at, end: i, args: [] }); args = []; argStart = -1; continue;
      }
      out.push({ op: k, start: argStart < 0 ? at : argStart, end: i, args }); args = []; argStart = -1;
    } else if (v != null) { if (argStart < 0) argStart = at; args.push(v); }
  }
  return out;
}
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const SHOW = new Set(['Tj', 'TJ', "'", '"']), PLACE = new Set(['Td', 'TD', 'T*', 'Tm', "'", '"']);
// which show operators to drop: those starting inside one of the rects (page user space)
export function plan(list, rects) {
  let ctm = [1, 0, 0, 1, 0, 0]; const st = [];
  let tm = null, tlm = null, TL = 0, rise = 0, bt = -1, known = true;
  const drop = new Set(), shows = [];
  const inside = (x, y) => rects.some(r => x >= r[0] - 0.5 && x <= r[2] + 0.5 && y >= r[1] - 0.5 && y <= r[3] + 0.5);
  for (let k = 0; k < list.length; k++) {
    const { op, args: a } = list[k];
    switch (op) {
      case 'q': st.push(ctm); break;
      case 'Q': ctm = st.pop() || ctm; break;
      case 'cm': if (a.length === 6) ctm = mul(a, ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); bt = k; known = true; break;
      case 'ET': tm = tlm = null; break;
      case 'TL': TL = +a[0] || 0; break;
      case 'Ts': rise = +a[0] || 0; break;
      case 'Td': case 'TD': if (tlm) { if (op === 'TD') TL = -(+a[1] || 0); tlm = mul([1, 0, 0, 1, +a[0] || 0, +a[1] || 0], tlm); tm = tlm.slice(); known = true; } break;
      case 'Tm': if (a.length === 6) { tlm = a.map(Number); tm = tlm.slice(); known = true; } break;
      case 'T*': case "'": case '"': if (tlm) { tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm.slice(); known = true; } break;
    }
    if (SHOW.has(op) && tm) {
      // where the text starts (the text space origin, raised by Ts), in the page's user space
      const m = mul(mul([1, 0, 0, 1, 0, rise], tm), ctm);
      const x = m[4], y = m[5];
      // after a show, the position runs on by the text's width (not known here): the next show without placing is "after"
      shows.push({ k, bt, placed: PLACE.has(op) || known, x, y, upright: Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 });
      // a TJ that jumps far along the line (a table row set as one operator) reaches past the edited line: kept
      const jumps = op === 'TJ' && Array.isArray(a[0]) && a[0].some(v => typeof v === 'number' && v < -1500);
      if (inside(x, y) && !jumps) drop.add(k);
      known = false;
    }
  }
  // a dropped show whose next show in the same text object runs on from it (not placed again) is kept
  for (let j = shows.length - 1; j >= 0; j--) {
    const sh = shows[j]; if (!drop.has(sh.k)) continue;
    const nx = shows[j + 1];
    if (nx && nx.bt === sh.bt && !nx.placed && !drop.has(nx.k)) drop.delete(sh.k);
  }
  return drop;
}
// rewrite a page's content without the old text inside rects → { removed } (0: the page is left as it was)
export function stripPage(doc, page, rects) {
  if (!rects.length) return { removed: 0 };
  const { PDFArray, PDFRawStream, PDFStream, PDFName } = PL;
  const ctx = doc.context, N = (k) => PDFName.of(k);
  const c = page.node.get(N('Contents')), refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
  const parts = [];
  for (const r of refs) {
    const st = ctx.lookup(r); if (!(st instanceof PDFStream)) return { removed: 0 };
    const b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents();
    let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    parts.push(t);
  }
  const src = parts.join('\n'), list = ops(src), drop = plan(list, rects);
  if (!drop.size) return { removed: 0 };
  let out = '', at = 0;
  for (const k of [...drop].sort((a, b) => a - b)) {
    const o = list[k];
    out += src.slice(at, o.start);
    // ' and " also move to the next line (and " sets the spacing): that part stays
    if (o.op === "'") out += ' T* ';
    else if (o.op === '"') out += ` ${o.args[0]} Tw ${o.args[1]} Tc T* `;
    else out += ' ';
    at = o.end;
  }
  out += src.slice(at);
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  page.node.set(N('Contents'), ctx.register(ctx.flateStream(bytes)));
  return { removed: drop.size };
}

// ---------- Flow (2.41): the page's own content moved, exactly ----------
// rewritePage(doc, page, { drop, textDy(x, y), boxDy(bbox) }): one pass over the page's content that
// - takes out the text-showing operators of the lines retyped (drop: their places), as stripPage;
// - moves the letters of lines pushed down or up (textDy at the point where a run starts): the text rise (Ts) is
//   raised or lowered around that run only (it does not touch the line positions of what follows);
// - moves drawings (boxDy of a painted or clipping path's box: its coordinates are shifted) and pictures and
//   embedded drawings (boxDy of their box: drawn inside q … cm … Q).
// → { removed, moved, keptIn: Set of drop indexes where some letters stayed (those still need their cover) }
export function rewritePage(doc, page, { drop = [], textDy = () => 0, boxDy = () => 0 }) {
  const { PDFArray, PDFRawStream, PDFStream, PDFName, PDFDict, PDFRef, PDFNumber } = PL;
  const ctx = doc.context, N = (k) => PDFName.of(k);
  const c = page.node.get(N('Contents')), refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
  const parts = [];
  for (const r of refs) {
    const st = ctx.lookup(r); if (!(st instanceof PDFStream)) return null;
    const b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents();
    let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    parts.push(t);
  }
  const src = parts.join('\n'), list = ops(src);
  const dropSet = plan(list, drop);
  // which drop places kept some letters (their show started inside but was kept)
  const keptIn = new Set(), removedIn = new Set();
  // the page's XObjects: images (unit square) and forms (BBox, Matrix)
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  const resX = (() => { try { const res = look(page.node.get(N('Resources'))); return res instanceof PDFDict ? look(res.get(N('XObject'))) : null; } catch { return null; } })();
  const xBox = (name) => {
    const x = resX instanceof PDFDict ? look(resX.get(N(name))) : null; if (!(x instanceof PDFStream)) return null;
    const sub = x.dict.get(N('Subtype'))?.decodeText?.();
    if (sub === 'Image') return { box: [0, 0, 1, 1], m: [1, 0, 0, 1, 0, 0] };
    const bb = look(x.dict.get(N('BBox'))), mt = look(x.dict.get(N('Matrix')));
    const nums = (a) => a instanceof PDFArray ? a.asArray().map(v => { v = look(v); return v instanceof PDFNumber ? v.asNumber() : 0; }) : null;
    return { box: nums(bb) || [0, 0, 0, 0], m: nums(mt) || [1, 0, 0, 1, 0, 0] };
  };
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const bboxOf = (pts) => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const local = (m, dy) => { const det = m[0] * m[3] - m[1] * m[2]; if (Math.abs(det) < 1e-9) return null; return [(-m[2] * dy) / det, (m[0] * dy) / det]; }; // v with v·M = (0, dy)
  const fmt = (v) => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); };
  const CONS = new Set(['m', 'l', 'c', 'v', 'y', 're', 'h']), PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
  const edits = []; // { start, end, text }
  let ctm = [1, 0, 0, 1, 0, 0]; const st = [];
  let tm = null, tlm = null, TL = 0, rise = 0, moved = 0, removed = 0;
  let path = []; // indexes of the current path's construction operators
  const inside = (x, y, r) => x >= r[0] - 0.5 && x <= r[2] + 0.5 && y >= r[1] - 0.5 && y <= r[3] + 0.5;
  for (let k = 0; k < list.length; k++) {
    const o = list[k], a = o.args, op = o.op;
    switch (op) {
      case 'q': st.push([ctm, rise]); break;
      case 'Q': { const p0 = st.pop(); if (p0) ctm = p0[0]; break; }
      case 'cm': if (a.length === 6) ctm = mul(a.map(Number), ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
      case 'ET': tm = tlm = null; break;
      case 'TL': TL = +a[0] || 0; break;
      case 'Ts': rise = +a[0] || 0; break;
      case 'Td': case 'TD': if (tlm) { if (op === 'TD') TL = -(+a[1] || 0); tlm = mul([1, 0, 0, 1, +a[0] || 0, +a[1] || 0], tlm); tm = tlm.slice(); } break;
      case 'Tm': if (a.length === 6) { tlm = a.map(Number); tm = tlm.slice(); } break;
      case 'T*': case "'": case '"': if (tlm) { tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm.slice(); } break;
    }
    if (SHOW.has(op) && tm) {
      const M = mul(mul([1, 0, 0, 1, 0, rise], tm), ctm), x = M[4], y = M[5];
      if (dropSet.has(k)) { removed++; drop.forEach((r, i) => { if (inside(x, y, r)) removedIn.add(i); }); continue; } // (taken out below)
      drop.forEach((r, i) => { if (inside(x, y, r)) keptIn.add(i); });
      const d = textDy(x, y);
      const T = mul(tm, ctm); // (the rise is in text space: a page move of d is a rise of d / T[3] for upright text)
      if (d && Math.abs(T[1]) < 1e-6 && Math.abs(T[2]) < 1e-6 && Math.abs(T[3]) > 1e-6) {
        edits.push({ start: o.start, end: o.start, text: ` ${fmt(rise + d / T[3])} Ts ` }, { start: o.end, end: o.end, text: ` ${fmt(rise)} Ts ` });
        moved++;
      }
      continue;
    }
    if (CONS.has(op)) { path.push(k); continue; }
    if (PAINT.has(op) || op === 'W' || op === 'W*') {
      if (op === 'W' || op === 'W*') continue; // (the clip is set by the n/paint that follows)
      if (path.length) {
        const pts = [];
        for (const j of path) { const pa = list[j].args.map(Number), pp = list[j].op; if (pp === 're') { const [x, y, w, h] = pa; pts.push(ap(ctm, x, y), ap(ctm, x + w, y), ap(ctm, x, y + h), ap(ctm, x + w, y + h)); } else for (let q2 = 0; q2 + 1 < pa.length; q2 += 2) pts.push(ap(ctm, pa[q2], pa[q2 + 1])); }
        const d = pts.length ? boxDy(bboxOf(pts)) : 0, v = d ? local(ctm, d) : null;
        if (v) {
          for (const j of path) {
            const pj = list[j], pa = pj.args.map(Number);
            if (pj.op === 'h') continue;
            const na = pj.op === 're' ? [pa[0] + v[0], pa[1] + v[1], pa[2], pa[3]] : pa.map((val, q2) => val + (q2 % 2 ? v[1] : v[0]));
            edits.push({ start: pj.start, end: pj.end, text: `${na.map(fmt).join(' ')} ${pj.op}` });
          }
          moved++;
        }
      }
      path = []; continue;
    }
    if (op === 'Do' && a[0]?.name) {
      const xb = xBox(a[0].name); if (!xb) continue;
      const fm = mul(xb.m, ctm), b = xb.box, d = boxDy(bboxOf([ap(fm, b[0], b[1]), ap(fm, b[2], b[1]), ap(fm, b[0], b[3]), ap(fm, b[2], b[3])])), v = d ? local(ctm, d) : null;
      if (v) { edits.push({ start: o.start, end: o.start, text: ` q 1 0 0 1 ${fmt(v[0])} ${fmt(v[1])} cm ` }, { start: o.end, end: o.end, text: ' Q ' }); moved++; }
      continue;
    }
    if (op === 'BI') {
      const d = boxDy(bboxOf([ap(ctm, 0, 0), ap(ctm, 1, 0), ap(ctm, 0, 1), ap(ctm, 1, 1)])), v = d ? local(ctm, d) : null;
      if (v) { edits.push({ start: o.start, end: o.start, text: ` q 1 0 0 1 ${fmt(v[0])} ${fmt(v[1])} cm ` }, { start: o.end, end: o.end, text: ' Q ' }); moved++; }
    }
  }
  for (const k of dropSet) { const o = list[k]; edits.push({ start: o.start, end: o.end, text: o.op === "'" ? ' T* ' : o.op === '"' ? ` ${o.args[0]} Tw ${o.args[1]} Tc T* ` : ' ' }); }
  if (!edits.length) return { removed: 0, moved: 0, keptIn, removedIn };
  edits.sort((x, y) => x.start - y.start || x.end - y.end);
  let out = '', at = 0;
  for (const e of edits) { if (e.start < at) continue; out += src.slice(at, e.start) + e.text; at = e.end; }
  out += src.slice(at);
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  page.node.set(N('Contents'), ctx.register(ctx.flateStream(bytes)));
  return { removed, moved, keptIn, removedIn };
}

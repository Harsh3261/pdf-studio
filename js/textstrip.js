// True edit (2.40): when a line of the PDF is retyped (an edit, a paragraph, a line moved by Flow), its old letters are
// taken out of the page itself, not only covered. So the saved file holds the new text once: search, copy and
// pdftotext find what you wrote, not the old words underneath.
// Only text-showing operators (Tj, TJ, ', ") whose position is inside the cover of an edited line are removed; nothing
// else on the page changes (drawings, pictures, other text, the text state). A removed operator's own advance does not
// matter when the next text kept in the same text object is placed from the line start again (Td, TD, T*, Tm, ', ");
// when it is not (the next words run on from the removed ones), the operator is kept, and the cover hides it as before.
// Text inside embedded drawings (form XObjects) is taken out of a copy of them made for this page (3.14.0). Any surprise: the page is left exactly as it was.
import { PL } from './lib.js?v=3.13.0';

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
export function plan(list, rects, ctm = [1, 0, 0, 1, 0, 0]) { // (a rect with .shared: something else stands further on in its row, 3.14.0 – a show whose reach is not known is kept there, and covered)
  const st = [];
  let tm = null, tlm = null, TL = 0, rise = 0, bt = -1, known = true;
  const drop = new Set(), shows = [];
  const inside = (x, y) => rects.some(r => !r.shared && x >= r[0] - 0.5 && x <= r[2] + 0.5 && y >= r[1] - 0.5 && y <= r[3] + 0.5);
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
export function rewritePage(doc, page, { drop = [], textDy = () => 0, textDx = () => 0, boxDy = () => 0, warpOf = () => null }) {
  const { PDFArray, PDFRawStream, PDFStream, PDFName, PDFDict } = PL;
  const ctx = doc.context, N = (k) => PDFName.of(k);
  const c = page.node.get(N('Contents')), refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
  const parts = [];
  for (const r of refs) { const st = ctx.lookup(r); if (!(st instanceof PDFStream)) return null; parts.push(latin(st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getContents())); }
  const said = { keptIn: new Set(), removedIn: new Set(), invisIn: new Set(), fillIn: new Map() }, res = page.node.Resources?.();
  const r = rewrite(doc, parts.join('\n'), res instanceof PDFDict ? res : null, [1, 0, 0, 1, 0, 0], { drop, textDy, textDx, boxDy, warpOf }, said, { g: [0] }, 0);
  if (r) { page.node.set(N('Contents'), ctx.register(ctx.flateStream(bytesOf(r.text)))); if (r.forms.size) page.node.set(N('Resources'), withForms(doc, res, r.forms)); }
  return { removed: r?.removed || 0, moved: r?.moved || 0, ...said };
}
const latin = (b) => { let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return t; };
const bytesOf = (t) => { const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 255; return b; };
// a copy of a list of resources with drawings added to it (other pages may use the same list)
function withForms(doc, res, forms) {
  const { PDFName, PDFDict } = PL, ctx = doc.context, N = (k) => PDFName.of(k), R = res ? res.clone(ctx) : ctx.obj({}), had = R.get(N('XObject')), X0 = had && ctx.lookup(had), X = X0 instanceof PDFDict ? X0.clone(ctx) : ctx.obj({});
  for (const [k, ref] of forms) X.set(N(k), ref); R.set(N('XObject'), X); return R;
}
// one content stream (the page's, or a drawing's in it) → { text, removed, moved, forms: name → drawing } | null: nothing to change
// said: which edited places lost letters or kept some; ctm0, fill0: where it is drawn, and in which colour
function rewrite(doc, src, res, ctm0, moves, said, fill0, depth) {
  const { PDFArray, PDFRawStream, PDFStream, PDFName, PDFDict, PDFRef, PDFNumber } = PL, ctx = doc.context, N = (k) => PDFName.of(k), { drop, textDy, textDx, boxDy, warpOf } = moves, forms = new Map();
  const list = ops(src), dropSet = plan(list, drop, ctm0);
  // which drop places kept some letters (their show started inside but was kept)
  const { keptIn, removedIn, invisIn, fillIn } = said;
  // places whose letters taken out were invisible (render mode 3/7: a scan's searchable text layer – the words seen are
  // in the picture under it, so the place still needs its cover, 2.46.4)
  // the fill colour each removed line was written in, as the PDF has it (2.46.9: CMYK stays CMYK – a print colour turned
  // into screen RGB came out a different blue in every viewer)
  // the page's XObjects: images (unit square) and forms (BBox, Matrix)
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  const resX = res ? look(res.get(N('XObject'))) : null;
  const xBox = (name) => {
    const x = resX instanceof PDFDict ? look(resX.get(N(name))) : null; if (!(x instanceof PDFStream)) return null;
    const sub = x.dict.get(N('Subtype'))?.decodeText?.();
    if (sub === 'Image') return { box: [0, 0, 1, 1], m: [1, 0, 0, 1, 0, 0] };
    const bb = look(x.dict.get(N('BBox'))), mt = look(x.dict.get(N('Matrix')));
    const nums = (a) => a instanceof PDFArray ? a.asArray().map(v => { v = look(v); return v instanceof PDFNumber ? v.asNumber() : 0; }) : null;
    return { box: nums(bb) || [0, 0, 0, 0], m: nums(mt) || [1, 0, 0, 1, 0, 0], form: x };
  };
  // the words of a drawing: the edited ones taken out of a copy of it → the copy's name. A page of some programs is one such drawing, all its text in it
  const inForm = (x, fm, moves) => {
    if (depth > 6) return null; const t = latin(x instanceof PDFRawStream ? PL.decodePDFRawStream(x).decode() : x.getContents()), own = look(x.dict.get(N('Resources'))), R = own instanceof PDFDict ? own : res;
    const r = rewrite(doc, t, R, fm, moves, said, fill, depth + 1); if (!r) return null; const st = ctx.flateStream(bytesOf(r.text)); for (const [k, v] of x.dict.entries()) if (!/^\/(Length|Filter|DecodeParms|DL|F|FFilter|FDecodeParms)$/.test(k.toString())) st.dict.set(k, v);
    if (r.forms.size) st.dict.set(N('Resources'), withForms(doc, R, r.forms));
    if (r.reach) { grow(...r.reach); const bb = look(x.dict.get(N('BBox'))), q = bb instanceof PDFArray ? bb.asArray().map(v => look(v)?.asNumber?.() ?? 0) : null, u = local2(fm, r.reach[0], r.reach[1]), v = local2(fm, r.reach[2], r.reach[3]); if (q && u && v) st.dict.set(N('BBox'), ctx.obj([0, 1].map(z => Math.min(q[z], q[z + 2]) + Math.min(0, u[z], v[z])).concat([0, 1].map(z => Math.max(q[z], q[z + 2]) + Math.max(0, u[z], v[z]))))); } // (its box cuts off what is outside it)
    let n = 1; while (forms.has('Ed' + n) || resX?.get(N('Ed' + n))) n++; forms.set('Ed' + n, ctx.register(st)); removed += r.removed; moved += r.moved; return 'Ed' + n;
  };
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const bboxOf = (pts) => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const local2 = (m, dx, dy) => { const det = m[0] * m[3] - m[1] * m[2]; if (Math.abs(det) < 1e-9) return null; return [(dx * m[3] - dy * m[2]) / det, (dy * m[0] - dx * m[1]) / det]; }; // v with v·M = (dx, dy)
  const local = (m, dy) => { const det = m[0] * m[3] - m[1] * m[2]; if (Math.abs(det) < 1e-9) return null; return [(-m[2] * dy) / det, (m[0] * dy) / det]; }; // v with v·M = (0, dy)
  const fmt = (v) => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); };
  const CONS = new Set(['m', 'l', 'c', 'v', 'y', 're', 'h']), PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
  const edits = []; // { start, end, text }
  let ctm = ctm0; const st = [];
  let tm = null, tlm = null, TL = 0, rise = 0, moved = 0, removed = 0;
  let font = null, fs = 0, Tc = 0, Tw = 0, Th = 1, Tr = 0, lost = false, fill = fill0, fcs = '';
  const fontW = fontWidths(doc, res);
  // a clip around what is moved reaches as far as it goes (3.14.0): each line of a report set in a box of its own was moved out of that box – gone from the saved page
  let clips = [], clipW = false; const grown = new Map(), wider = (g = [0, 0, 0, 0], d) => [Math.min(g[0], d[0]), Math.min(g[1], d[1]), Math.max(g[2], d[2] ?? d[0]), Math.max(g[3], d[3] ?? d[1])];
  let reach = null; const grow = (...d) => { if (!d.some(Boolean) || d.some(v => Math.abs(v) > 5e4)) return; reach = wider(reach || undefined, d); for (const c of clips) grown.set(c, wider(grown.get(c), d)); };
  let path = []; // indexes of the current path's construction operators
  const props = res ? look(res.get(N('Properties'))) : null, tags = markedParts(src, props instanceof PDFDict ? props : null, look, edits);
  const inside = (x, y, r) => x >= r[0] - 0.5 && x <= r[2] + 0.5 && y >= r[1] - 0.5 && y <= r[3] + 0.5;
  for (let k = 0; k < list.length; k++) {
    const o = list[k], a = o.args, op = o.op;
    switch (op) {
      case 'q': st.push([ctm, rise, font, fs, Tc, Tw, Tr, fill, fcs, TL, Th, clips]); break;
      case 'Q': { const p0 = st.pop(); if (p0) [ctm, rise, font, fs, Tc, Tw, Tr, fill, fcs, TL, Th, clips] = p0; break; }
      case 'g': fill = { g: a.map(Number) }; break;
      case 'rg': fill = { rg: a.map(Number) }; break;
      case 'k': fill = { k: a.map(Number) }; break;
      case 'cs': fcs = a[0]?.name || ''; fill = fcs === 'DeviceCMYK' ? { k: [0, 0, 0, 1] } : fcs === 'DeviceRGB' ? { rg: [0, 0, 0] } : fcs === 'DeviceGray' ? { g: [0] } : null; break;
      case 'sc': case 'scn': { const v = a.filter(x => typeof x === 'number' || (x !== null && x !== '' && !isNaN(+x) && typeof x !== 'object')).map(Number); fill = fcs === 'DeviceCMYK' && v.length === 4 ? { k: v } : fcs === 'DeviceRGB' && v.length === 3 ? { rg: v } : fcs === 'DeviceGray' && v.length === 1 ? { g: v } : null; break; }
      case 'Tr': Tr = +a[0] || 0; break;
      case 'Tf': font = a[0]?.name || null; fs = +a[1] || 0; break;
      case 'Tc': Tc = +a[0] || 0; break;
      case 'Tw': Tw = +a[0] || 0; break;
      case 'Tz': Th = (+a[0] || 100) / 100; break;
      case 'cm': if (a.length === 6) ctm = mul(a.map(Number), ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); lost = false; break;
      case 'ET': tm = tlm = null; break;
      case 'BDC': case 'BMC': tags.open(o); break;
      case 'EMC': tags.close(); break;
      case 'TL': TL = +a[0] || 0; break;
      case 'Ts': rise = +a[0] || 0; break;
      case 'Td': case 'TD': lost = false; if (tlm) { if (op === 'TD') TL = -(+a[1] || 0); tlm = mul([1, 0, 0, 1, +a[0] || 0, +a[1] || 0], tlm); tm = tlm.slice(); } break;
      case 'Tm': lost = false; if (a.length === 6) { tlm = a.map(Number); tm = tlm.slice(); } break;
      case 'T*': case "'": case '"': lost = false; if (op === '"') { Tw = +a[0] || 0; Tc = +a[1] || 0; } if (tlm) { tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm.slice(); } break;
    }
    if (SHOW.has(op) && tm) {
      const M = mul(mul([1, 0, 0, 1, 0, rise], tm), ctm), x = M[4], y = M[5];
      const hidden = Tr === 3 || Tr === 7;
      // letter by letter where the widths are known (3.14.0): only those whose middle lies in an edited place go. A row is often written as one string, or runs on from the
      // edited words: taken out whole, the rest of the row was gone from the file; left whole, the old words stayed in it
      const F = fontW(font), all = op === 'TJ' ? (Array.isArray(a[0]) ? a[0] : null) : [op === '"' ? a[2] : a[0]], hit = new Set();
      const flat = Math.abs(M[1]) < 1e-6 && Math.abs(M[3]) > 1e-6 && Math.abs(M[0]) > 1e-6, steps = [];
      const to = flat ? (at, w) => { const X = M[0] * (at + w / 2) + M[4], d = textDy(X, y), s = textDx(X, y); if (d == null) return null; const z = steps[steps.length - 1]; if ((d || s) && !(z && z[0] === (s || 0) && z[1] === d)) steps.push([s || 0, d]); return [((s || 0) - M[2] * d / M[3]) / M[0], d / M[3]]; } : null; // (raised or lowered by Ts; in slanted letters that moves them sideways too: a kern takes it back)
      const by = F && fs && !lost && all ? letters(all, F, fs, Tc, Tw, Th, (at, w) => { const px = at + w / 2, py = fs * 0.2, X = M[0] * px + M[2] * py + M[4], Y = M[1] * px + M[3] * py + M[5]; let is = false; drop.forEach((r, i) => { if (X >= r[0] && X <= r[2] && Y >= r[1] && Y <= r[3]) { hit.add(i); is = true; } }); return is; }, to) : null;
      if (by) {
        dropSet.delete(k); tm = mul([1, 0, 0, 1, by.adv, 0], tm);
        if (hit.size) { removed++; tags.touch(); for (const i of hit) { removedIn.add(i); if (hidden) invisIn.add(i); if (!fillIn.has(i)) fillIn.set(i, fill); } }
        if (!hit.size && !by.moves) continue; steps.forEach(d => grow(...d)); if (by.moves) moved++;
        if (!hit.size && by.runs.length === 1 && by.runs[0].up && !steps.some(d => d[0]) && !M[2]) { edits.push({ start: o.start, end: o.start, text: ` ${fmt(rise + by.runs[0].up)} Ts ` }, { start: o.end, end: o.end, text: ` ${fmt(rise)} Ts ` }); continue; } // (all of it, as it is)
        let now = 0; edits.push({ start: o.start, end: o.end, text: before(o) + by.runs.map(q => { const t = q.up === now ? '' : `${fmt(rise + q.up)} Ts `; now = q.up; return t + q.text; }).join(' ') + (now ? ` ${fmt(rise)} Ts` : '') }); continue;
      }
      lost = true;
      if (dropSet.has(k)) { removed++; drop.forEach((r, i) => { if (inside(x, y, r)) { removedIn.add(i); if (hidden) invisIn.add(i); if (!fillIn.has(i)) fillIn.set(i, fill); } }); continue; } // (taken out below)
      // letters of unknown width: moved whole, by where they start. Right or left (a widened column, 2.42.0): a kern before the letters, and one back after them, so what
      // follows in the line keeps its own place
      const dxAt = (cx, cy) => textDx(cx, cy) || 0;
      let kerned = null;
      if (fs && (op === 'Tj' || op === 'TJ')) {
        const T0 = M, upright = Math.abs(T0[1]) < 1e-6 && Math.abs(T0[2]) < 1e-6 && Math.abs(T0[0]) > 1e-6;
        const arr = op === 'TJ' ? (Array.isArray(a[0]) ? a[0] : null) : [a[0]];
        if (upright && arr) kerned = kernCells(arr, fontW(font), fs, Tc, Tw, T0, dxAt);
      }
      drop.forEach((r, i) => { if (inside(x, y, r)) keptIn.add(i); }); if (kerned) { edits.push({ start: o.start, end: o.end, text: kerned.text }); moved++; }
      const d = textDy(x, y) || 0; grow(dxAt(x, y), d);
      const T = [M[0], M[1], M[2], M[3]]; // (the rise is in text space: a page move of d is a rise of d / T[3] for upright text)
      if (d && Math.abs(T[1]) < 1e-6 && Math.abs(T[3]) > 1e-6) {
        if (Math.abs(T[2]) < 1e-6) {
          edits.push({ start: o.start, end: o.start, text: ` ${fmt(rise + d / T[3])} Ts ` }, { start: o.end, end: o.end, text: ` ${fmt(rise)} Ts ` });
          moved++;
        } else if (Math.abs(T[0]) > 1e-6 && fs && (op === 'Tj' || op === 'TJ')) {
          // synthetic oblique/italic text (T[2] != 0): Ts also shifts x by T[2]*d/T[3]; cancel with symmetric TJ kerns
          const adj = (T[2] * d * 1000) / (T[0] * T[3] * fs);
          const rawOp = src.slice(o.start, o.end);
          const shiftedOp = op === 'TJ'
            ? rawOp.replace(/^\[/, `[${fmt(adj)} `).replace(/\]\s*TJ$/, ` ${fmt(-adj)}] TJ`)
            : `[${fmt(adj)} ${rawOp.replace(/\s*Tj$/, '')} ${fmt(-adj)}] TJ`;
          edits.push({ start: o.start, end: o.end, text: ` ${fmt(rise + d / T[3])} Ts ${shiftedOp} ${fmt(rise)} Ts ` });
          moved++;
        }
      }
      continue;
    }
    if (CONS.has(op)) { path.push(k); continue; }
    if (PAINT.has(op) || op === 'W' || op === 'W*') {
      if (op === 'W' || op === 'W*') { clipW = true; continue; } // (the clip is set by the n/paint that follows)
      const clip = clipW && path.length ? { path, ctm } : null; clipW = false;
      if (path.length) {
        const pts = [];
        for (const j of path) { const pa = list[j].args.map(Number), pp = list[j].op; if (pp === 're') { const [x, y, w, h] = pa; pts.push(ap(ctm, x, y), ap(ctm, x + w, y), ap(ctm, x, y + h), ap(ctm, x + w, y + h)); } else for (let q2 = 0; q2 + 1 < pa.length; q2 += 2) pts.push(ap(ctm, pa[q2], pa[q2 + 1])); }
        // a stretched table (2.42.0): each point moves by its own place – those below the growing row go down, the
        // others stay – so a column line or side border crossing the row grows instead of being cut or moved whole
        const W = pts.length ? warpOf(bboxOf(pts)) : null;
        if (W) {
          let any = false;
          for (const j of path) {
            const pj = list[j], pa = pj.args.map(Number); if (pj.op === 'h') continue;
            let na;
            if (pj.op === 're') {
              const [x, y, w, h] = pa, p0 = ap(ctm, x, y), p1 = ap(ctm, x + w, y + h), d0 = W(p0[0], p0[1]), d1 = W(p1[0], p1[1]);
              if (!d0[0] && !d0[1] && !d1[0] && !d1[1]) continue;
              const v0 = local2(ctm, ...d0) || [0, 0], v1 = local2(ctm, ...d1) || [0, 0];
              na = [x + v0[0], y + v0[1], w + v1[0] - v0[0], h + v1[1] - v0[1]];
            } else {
              let moved0 = false; na = pa.slice();
              for (let q2 = 0; q2 + 1 < pa.length; q2 += 2) { const pp = ap(ctm, pa[q2], pa[q2 + 1]), d = W(pp[0], pp[1]); if (!d[0] && !d[1]) continue; const v = local2(ctm, ...d); if (!v) continue; na[q2] += v[0]; na[q2 + 1] += v[1]; moved0 = true; }
              if (!moved0) continue;
            }
            edits.push({ start: pj.start, end: pj.end, text: `${na.map(fmt).join(' ')} ${pj.op}` }); any = true;
          }
          if (any) moved++; else if (clip) clips = [...clips, clip];
          path = []; continue;
        }
        const d = pts.length ? boxDy(bboxOf(pts)) : 0, v = d ? local(ctm, d) : null; if (clip) { if (!v) clips = [...clips, clip]; } else grow(0, d);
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
      const fm = mul(xb.m, ctm), b = xb.box, bb = bboxOf([ap(fm, b[0], b[1]), ap(fm, b[2], b[1]), ap(fm, b[0], b[3]), ap(fm, b[2], b[3])]);
      // a picture in a stretched table (2.42.1): moved whole by where its middle is – the row's and column's move
      const W = warpOf(bb), wd = W ? W((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2) : null;
      const d = W ? 0 : boxDy(bb); grow(wd?.[0] || 0, d || wd?.[1] || 0); const v = wd ? ((wd[0] || wd[1]) ? local2(ctm, wd[0], wd[1]) : null) : d ? local(ctm, d) : null;
      if (v) { edits.push({ start: o.start, end: o.start, text: ` q 1 0 0 1 ${fmt(v[0])} ${fmt(v[1])} cm ` }, { start: o.end, end: o.end, text: ' Q ' }); moved++; }
      if (xb.form && (!v || drop.length)) { const n = inForm(xb.form, fm, v ? { drop, ...STILL } : moves); if (n) edits.push({ start: o.start, end: o.end, text: `/${n} Do` }); } // (moved whole: its words go with it)
      continue;
    }
    if (op === 'BI') {
      const d = boxDy(bboxOf([ap(ctm, 0, 0), ap(ctm, 1, 0), ap(ctm, 0, 1), ap(ctm, 1, 1)])), v = d ? local(ctm, d) : null; grow(0, d);
      if (v) { edits.push({ start: o.start, end: o.start, text: ` q 1 0 0 1 ${fmt(v[0])} ${fmt(v[1])} cm ` }, { start: o.end, end: o.end, text: ' Q ' }); moved++; }
    }
  }
  for (const [c, g] of grown) for (const j of c.path) { // (a rectangle is made longer; a clip of another shape goes along)
    const { op, start, end, args } = list[j], n = args.map(Number); if (op === 'h') continue; const u = local2(c.ctm, g[0], g[1]) || [0, 0], v = local2(c.ctm, g[2], g[3]) || [0, 0];
    if (op !== 're') { const w = g[0] || g[1] ? u : v; edits.push({ start, end, text: `${n.map((q, z) => fmt(q + w[z % 2])).join(' ')} ${op}` }); continue; }
    const E = [0, 1].map(z => { const p = [n[z], n[z] + n[z + 2]]; return [Math.min(...p) + Math.min(0, u[z], v[z]), Math.max(...p) + Math.max(0, u[z], v[z])]; });
    edits.push({ start, end, text: `${[E[0][0], E[1][0], E[0][1] - E[0][0], E[1][1] - E[1][0]].map(fmt).join(' ')} re` });
  }
  for (const k of dropSet) { const o = list[k]; edits.push({ start: o.start, end: o.end, text: before(o) || ' ' }); }
  tags.end(); if (!edits.length) return null;
  edits.sort((x, y) => x.start - y.start || x.end - y.end);
  let out = '', at = 0;
  for (const e of edits) { if (e.start < at) continue; out += src.slice(at, e.start) + e.text; at = e.end; }
  out += src.slice(at);
  return { text: out, removed, moved, forms, reach };
}
const STILL = { textDy: () => 0, textDx: () => 0, boxDy: () => 0, warpOf: () => null };

// ' and " also move to the next line (and " sets the spacing): that part stays
const before = (o) => o.op === "'" ? ' T* ' : o.op === '"' ? ` ${o.args[0]} Tw ${o.args[1]} Tc T* ` : '';
// a show gone through letter by letter (edited, moved and redacted words alike). gone(x, w): is the letter at x (text space), w wide, taken out? – a kern of its own width takes
// its place, so what follows keeps its own. to(x, w): [right, up], how far it moves (text space; a row in one string holds cells that move each by their own way); null: as the letter before it
// → { runs: [{ up, text }], adv: how far the show goes, cut: letters taken out, any, left: letters that stay, moves }
function letters(arr, F, fs, Tc, Tw, Th, gone, to) {
  const fmt = (v) => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); }, runs = []; let out = [], kept = '', x = 0, cut = 0, any = false, left = 0, dx = 0, up = null, moves = false;
  const put = () => { if (kept) out.push(`<${kept}>`); kept = ''; }, kern = (v) => { put(); if (typeof out[out.length - 1] === 'number') out[out.length - 1] += v; else out.push(v); }, on = (d) => kern(-d * 1000 / (fs * Th || 1));
  const end = () => { put(); if (out.length) runs.push({ up: up || 0, text: '[' + out.map(v => typeof v === 'number' ? fmt(v) : v).join(' ') + '] TJ' }); out = []; };
  for (const e of arr) {
    if (typeof e === 'number') { kern(e); x -= e / 1000 * fs * Th; continue; } if (!e || e.str == null) continue;
    for (const c of codesOf(e, F.two)) {
      const w = F.w(c) / 1000 * fs * Th, adv = w + (Tc + (!F.two && c === 32 ? Tw : 0)) * Th, ink = c !== 32 || F.two;
      if (gone(x, w)) { on(adv); any = true; if (ink) cut++; }
      else {
        const t = ink && to ? to(x, w) : null;
        if (t) { if (t[0] || t[1]) moves = true; if (up != null && Math.abs(t[1] - up) > 1e-6) end(); up = t[1]; if (Math.abs(t[0] - dx) > 1e-6) { on(t[0] - dx); dx = t[0]; } }
        kept += c.toString(16).padStart(F.two ? 4 : 2, '0'); if (ink) left++;
      }
      x += adv;
    }
  }
  if (dx) on(-dx); end(); // (the place after the show as before)
  return { runs, adv: x, cut, any, left, moves };
}
// marked parts of a page (BDC … EMC, 3.11.0): one with something cut out of it loses its hidden words (ActualText, Alt), only its number stays
function markedParts(src, props, look, edits) {
  const N = (k) => PL.PDFName.of(k), open = [], SAID = /\/(ActualText|Alt|E|Contents|T)\b/, nameOf = (x) => (x?.name || '').replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const bare = (o) => { const tag = o.args[0]?.name || 'Span', p = o.args[1]; if (tag === 'OC') return; let id = null, said = false;
    if (p?.name != null) { const d = look(props?.get(N(nameOf(p)))); if (!(d instanceof PL.PDFDict)) return; id = look(d.get(N('MCID')))?.toString(); said = ['ActualText', 'Alt', 'E', 'Contents', 'T'].some(k => d.get(N(k))); }
    else { const t = src.slice(o.start, o.end); said = SAID.test(t); id = /\/MCID\s+(\d+)/.exec(t)?.[1]; }
    if (said) edits.push({ start: o.start, end: o.end, text: o.op === 'DP' ? `/${tag} MP` : id != null ? `/${tag} <</MCID ${id}>> BDC` : `/${tag} BMC` }); };
  return { open: (o) => open.push({ o, hit: false }), close: () => { const m = open.pop(); if (m?.hit && m.o.op === 'BDC') bare(m.o); }, bare, touch: () => { for (const m of open) m.hit = true; }, end: () => { for (const m of open) if (m.hit && m.o.op === 'BDC') bare(m.o); } }; // (end: never closed)
}

// ---------- the letters of a show ----------
// the glyph widths of the page's fonts (simple fonts: /Widths; Type0: /W of the descendant, 2-byte codes): name → fn(codes) | null
function fontWidths(doc, res) {
  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFRef } = PL, N = (k) => PDFName.of(k), ctx = doc.context;
  const look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v, num = (v) => { v = look(v); return v instanceof PDFNumber ? v.asNumber() : null; };
  const cache = new Map();
  const fonts = res instanceof PDFDict ? look(res.get(N('Font'))) : null;
  return (name) => {
    if (!name || !(fonts instanceof PDFDict)) return null;
    if (cache.has(name)) return cache.get(name);
    let fn = null;
    try {
      const f = look(fonts.get(N(name)));
      const sub = f?.get(N('Subtype'))?.decodeText?.();
      if (f instanceof PDFDict && sub === 'Type0') {
        const d = look(look(f.get(N('DescendantFonts')))?.asArray?.()[0]); const enc = f.get(N('Encoding'))?.decodeText?.();
        if (d instanceof PDFDict && enc === 'Identity-H') {
          const dw = num(d.get(N('DW'))) ?? 1000, W = look(d.get(N('W'))), map = new Map();
          const arr = W instanceof PDFArray ? W.asArray().map(look) : [];
          for (let i = 0; i < arr.length;) {
            const c0 = num(arr[i]); if (c0 == null) break;
            if (arr[i + 1] instanceof PDFArray) { arr[i + 1].asArray().forEach((w, j) => map.set(c0 + j, num(w) ?? dw)); i += 2; }
            else { const c1 = num(arr[i + 1]), w = num(arr[i + 2]); if (c1 == null || w == null) break; for (let c = c0; c <= c1 && c - c0 < 65536; c++) map.set(c, w); i += 3; }
          }
          fn = { two: true, w: (c) => map.get(c) ?? dw };
        }
      } else if (f instanceof PDFDict && (sub === 'TrueType' || sub === 'Type1' || sub === 'MMType1')) {
        const W = look(f.get(N('Widths'))), fc = num(f.get(N('FirstChar'))) ?? 0;
        const fd = look(f.get(N('FontDescriptor'))), miss = fd instanceof PDFDict ? num(fd.get(N('MissingWidth'))) ?? 0 : 0;
        if (W instanceof PDFArray) { const ws = W.asArray().map(num); fn = { two: false, w: (c) => ws[c - fc] ?? miss }; }
        else fn = standardWidths(f, look); // (one of the 14 standard fonts, not embedded: no /Widths – their widths are known, 2.47.0)
      } else if (f instanceof PDFDict && sub === 'Type3') { // (its widths are in units of its own)
        const W = look(f.get(N('Widths'))), m = look(f.get(N('FontMatrix'))), k = m instanceof PDFArray ? num(m.asArray()[0]) : 0, fc = num(f.get(N('FirstChar'))) ?? 0;
        if (W instanceof PDFArray && k) { const ws = W.asArray().map(num); fn = { two: false, t3: true, w: (c) => (ws[c - fc] ?? 0) * k * 1000 }; }
      }
    } catch { fn = null; }
    cache.set(name, fn); return fn;
  };
}
// the 14 standard fonts (Helvetica, Times, Courier … not embedded, written without /Widths): widths from their own
// metrics, codes read through the font's encoding (WinAnsi, or its /Differences) → { two: false, w } | null
const STD_ALIAS = { Arial: 'Helvetica', 'Arial,Bold': 'Helvetica-Bold', 'Arial,Italic': 'Helvetica-Oblique', 'Arial,BoldItalic': 'Helvetica-BoldOblique', ArialMT: 'Helvetica', 'Arial-BoldMT': 'Helvetica-Bold', TimesNewRoman: 'Times-Roman', 'TimesNewRoman,Bold': 'Times-Bold', 'TimesNewRoman,Italic': 'Times-Italic', TimesNewRomanPSMT: 'Times-Roman', CourierNew: 'Courier', 'CourierNew,Bold': 'Courier-Bold', CourierNewPSMT: 'Courier' };
const stdCache = new Map();
function standardWidths(f, look) {
  const { PDFName, PDFDict, PDFArray, PDFNumber } = PL, N = (k) => PDFName.of(k);
  let base = f.get(N('BaseFont'))?.decodeText?.() || ''; base = base.replace(/^[A-Z]{6}\+/, ''); base = STD_ALIAS[base] || base;
  if (!PL.isStandardFont?.(base) && !Object.values(PL.StandardFonts).includes(base)) return null;
  let E; try { if (!stdCache.has(base)) stdCache.set(base, PL.StandardFontEmbedder.for(base)); E = stdCache.get(base); } catch { return null; }
  const byCode = new Map(); for (const [, v] of Object.entries(E.encoding.unicodeMappings || {})) if (Array.isArray(v)) byCode.set(v[0], v[1]);
  const enc = look(f.get(N('Encoding')));
  if (enc instanceof PDFDict) { const d = look(enc.get(N('Differences'))); if (d instanceof PDFArray) { let c = 0; for (const v0 of d.asArray()) { const v = look(v0); if (v instanceof PDFNumber) c = v.asNumber(); else if (v instanceof PDFName) byCode.set(c++, v.decodeText()); } } }
  return { two: false, w: (c) => { const g = byCode.get(c); let w = 0; try { w = g ? E.font.getWidthOfGlyph(g) : 0; } catch { } return w || (c === 32 ? 278 : 600); } };
}
// a literal or hex string's codes
function codesOf(e, two) {
  let b = [];
  if (e.hex) { const h = e.str.replace(/[^0-9a-fA-F]/g, ''); for (let i = 0; i < h.length; i += 2) b.push(parseInt((h[i] + (h[i + 1] || '0')), 16)); }
  else { const t = e.str; for (let i = 0; i < t.length; i++) { let c = t[i]; if (c !== '\\') { b.push(c.charCodeAt(0) & 255); continue; } c = t[++i];
    if (c === undefined) break; const m = /^[0-7]{1,3}/.exec(t.slice(i)); if (m) { b.push(parseInt(m[0], 8) & 255); i += m[0].length - 1; continue; }
    if (c === '\r') { if (t[i + 1] === '\n') i++; continue; } if (c === '\n') continue;
    b.push(({ n: 10, r: 13, t: 9, b: 8, f: 12 })[c] ?? (c.charCodeAt(0) & 255)); } }
  if (!two) return b; const out = []; for (let i = 0; i + 1 < b.length; i += 2) out.push(b[i] * 256 + b[i + 1]); return out;
}
// ---------- cells moved sideways (2.42.0: a widened column) ----------
// the show as a TJ with kerns that move each cell (string run between large kerns) by dxAt(its start) and put the
// position back after it → { text, ks: [[index, kern]] } | null when nothing moves. Without the font's widths a show
// moves as a whole, by its start.
export function kernCells(arr, F, fs, Tc, Tw, M, dxAt) {
  const els = arr.map(e => typeof e === 'number' || (e && e.str != null) ? e : null); if (els.some(e => e === null)) return null;
  const sx = M[0]; // (page units per text-space unit along the line)
  let x = 0, cur = 0, any = false; const out = [];
  const kern = (d) => -d / sx * 1000 / fs; // a page move of d as a TJ number
  for (let j = 0; j < els.length; j++) {
    const e = els[j];
    if (typeof e === 'number') { out.push(e); x -= e / 1000 * fs; continue; }
    const startCell = j === 0 || (typeof els[j - 1] === 'number' && els[j - 1] < -1500);
    if (startCell && (F || j === 0)) { const want = dxAt(M[0] * x + M[4], M[5]); if (want !== cur) { out.push(kern(want - cur)); cur = want; any = true; } }
    out.push(e);
    if (F) for (const c of codesOf(e, F.two)) x += F.w(c) / 1000 * fs + Tc + (!F.two && c === 32 ? Tw : 0);
    else x += 0; // (unknown widths: only the first cell is placed; the rest follow it)
  }
  if (!any) return null;
  if (cur) out.push(kern(-cur)); // (the position after the show as before: what follows keeps its own place)
  const fmt = (v) => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); };
  const parts = []; for (const e of out) { if (typeof e === 'number') { if (typeof parts[parts.length - 1] === 'number') parts[parts.length - 1] += e; else parts.push(e); } else parts.push(e); }
  return { text: '[' + parts.map(e => typeof e === 'number' ? fmt(e) : e.hex ? `<${e.str}>` : `(${e.str})`).join(' ') + '] TJ', lead: parts[0], tail: cur };
}

// ---------- redaction that keeps the page as text (2.46.9) ----------
// Every letter whose box touches a mark is taken out of the page itself – replaced by a kern of its own advance, so
// the letters around it keep their places – and the rest of the page stays real text (searchable, selectable, small).
// → { ok: true, cut: letters taken out } or { ok: false, why } when the page cannot be done safely this way: a picture
// or a form under a mark, letters touched whose font gives no widths. (Slanted or turned letters are boxed through
// their own matrix – a box a little too large only takes out more.) The caller
// then turns that page into a picture, as before (nothing under a mark may survive).
// a drawn line cut at the edges of boxes (3.13.0): what lies in a box is gone, with its points. s: a sub-path (its operators), m: the place of
// the drawing on the page. fill: a filled shape stays one shape, its hidden part becomes a straight edge under the box. → null: nothing to
// cut; false: cannot be done; else sub-paths { p: [start, then points or curves], shut }
function cutDrawing(s, m, boxes, fill, lined, shuts) {
  const at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], segs = []; let from = null, cur = null, shut = shuts;
  for (const o of s.ops) {
    const a = o.args.map(Number), to = (...p) => { segs.push([cur, ...p]); cur = p[p.length - 1]; };
    if (o.op === 're') { const [x, y, w, h] = a; from = cur = at(x, y); to(at(x + w, y)); to(at(x + w, y + h)); to(at(x, y + h)); shut = true; }
    else if (o.op === 'm') from = cur = at(a[0], a[1]);
    else if (!cur) return false; // (goes on from a drawing before it)
    else if (o.op === 'l') to(at(a[0], a[1]));
    else if (o.op === 'c') to(at(a[0], a[1]), at(a[2], a[3]), at(a[4], a[5]));
    else if (o.op === 'v') to(cur, at(a[0], a[1]), at(a[2], a[3]));
    else if (o.op === 'y') to(at(a[0], a[1]), at(a[2], a[3]), at(a[2], a[3]));
    else if (o.op === 'h') shut = true;
  }
  if (!segs.length) return null;
  const isIn = (p, r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3], far = (g, r) => [0, 1].some(k => g.every(p => p[k] <= r[k]) || g.every(p => p[k] >= r[k + 2]));
  // a straight line that only passes under a mark tells nothing: left as it is (table rules)
  if (!boxes.some(r => segs.some(g => !far(g, r) && (g.length > 2 || g.some(p => isIn(p, r)))))) return null;
  const mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], point = (g, t) => { while (g.length > 1) g = g.slice(1).map((q, i) => mix(g[i], q, t)); return g[0]; };
  const part = (g, a, b) => { const cutAt = (g, t) => { const L = [], R = []; while (g.length) { L.push(g[0]); R.unshift(g[g.length - 1]); g = g.slice(1).map((q, i) => mix(g[i], q, t)); } return [L, R]; }; const r = a > 0 ? cutAt(g, a)[1] : g; return b < 1 ? cutAt(r, (b - a) / (1 - a))[0] : r; };
  const split = (g, r) => { // one line or curve → its parts, told inside or outside
    if (far(g, r)) return [{ g, i: false }];
    const T = [0, 1], N = g.length > 2 ? 64 : 1;
    for (const [k, v] of [[0, r[0]], [0, r[2]], [1, r[1]], [1, r[3]]]) { const f = (t) => point(g, t)[k] - v; let a = 0, fa = f(0); for (let n = 1; n <= N; n++) { const b = n / N, fb = f(b); if (fa * fb < 0) { let lo = a, hi = b; for (let z = 0; z < 40; z++) { const c = (lo + hi) / 2; if (f(c) * fa > 0) lo = c; else hi = c; } T.push((lo + hi) / 2); } a = b; fa = fb; } }
    T.sort((x, y) => x - y); const out = []; for (let n = 1; n < T.length; n++) if (T[n] - T[n - 1] > 1e-7) out.push({ g: part(g, T[n - 1], T[n]), i: isIn(point(g, (T[n - 1] + T[n]) / 2), r) }); return out;
  };
  const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-4;
  if ((shut || fill && !lined) && !same(cur, from)) segs.push([cur, from]); if (fill && !lined) shut = true;
  let paths = [{ segs, shut }];
  for (const r of boxes) paths = paths.flatMap(p => {
    const L = p.segs.flatMap(g => split(g, r)); if (!L.some(x => x.i)) return [p];
    const runs = []; let open = null; for (const x of L) { if (x.i) { open = null; continue; } if (!open) runs.push(open = []); open.push(x.g); }
    if (!runs.length) return [];
    if (fill) { if (!p.shut && (L[0].i || L[L.length - 1].i)) return [{ bad: true, segs: [] }]; const j = []; runs.forEach((R, k) => { if (k) { const e = j[j.length - 1]; j.push([e[e.length - 1], R[0][0]]); } j.push(...R); }); return [{ segs: j, shut: p.shut }]; }
    if (p.shut && runs.length > 1 && !L[0].i && !L[L.length - 1].i) runs[0] = [...runs.pop(), ...runs[0]];
    return runs.map(segs => ({ segs, shut: false }));
  });
  if (paths.some(p => p.bad)) return false;
  return paths.map(p => ({ p: [p.segs[0][0], ...p.segs.map(g => g.slice(1).flat())], shut: p.shut }));
}
export function redactPage(doc, page, rects) {
  const { PDFArray, PDFRawStream, PDFStream, PDFName, PDFDict, PDFRef, PDFNumber } = PL;
  const ctx = doc.context, N = (k) => PDFName.of(k), look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  const c = page.node.get(N('Contents')), refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
  const parts = [];
  for (const r of refs) {
    const st = look(r); if (!(st instanceof PDFStream)) return { ok: false, why: 'contents' };
    const b = st instanceof PDFRawStream ? PL.decodePDFRawStream(st).decode() : st.getUnencodedContents?.() ?? st.getContents();
    let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    parts.push(t);
  }
  const src = parts.join('\n'), list = ops(src), fontW = fontWidths(doc, page.node.Resources?.());
  const resX = (() => { try { const res = look(page.node.get(N('Resources'))); return res instanceof PDFDict ? look(res.get(N('XObject'))) : null; } catch { return null; } })();
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const boxOf = (m, b) => { const p = [ap(m, b[0], b[1]), ap(m, b[2], b[1]), ap(m, b[0], b[3]), ap(m, b[2], b[3])]; const xs = p.map(q => q[0]), ys = p.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const hits = (b) => rects.some(r => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]);
  const fmt = (v) => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); };
  const hex = (codes, two) => '<' + codes.map(c => c.toString(16).padStart(two ? 4 : 2, '0')).join('') + '>';
  let ctm = [1, 0, 0, 1, 0, 0], tm = null, tlm = null, TL = 0, Tc = 0, Tw = 0, Th = 1, rise = 0, font = null, fs = 0;
  const st = [], edits = []; let cut = 0, gone = 0, clipped = 0;
  const res0 = look(page.node.get(N('Resources'))), group = (k) => { const d = res0 instanceof PDFDict ? look(res0.get(N(k))) : null; return d instanceof PDFDict ? d : null; };
  const props = group('Properties'), states = group('ExtGState'), fontsD = group('Font'), nameOf = (x) => (x?.name || '').replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const marks = markedParts(src, props, look, edits), touch = marks.touch;
  let patF = false, patS = false, lost = false; // painting with a pattern (it can hold words of its own); a place on the line no longer known
  const vertical = (n) => { const f = look(fontsD?.get(N(n || ''))); return /-?V$/.test(f?.get?.(N('Encoding'))?.toString?.() || ''); };
  // drawings (2.47.1): the path being built – its sub-paths, each with its operators and its points on the page
  let path = [], sub = null, clipW = false;
  const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);
  const inside = (b) => rects.some(r => b[0] >= r[0] - 0.01 && b[2] <= r[2] + 0.01 && b[1] >= r[1] - 0.01 && b[3] <= r[3] + 0.01);
  const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2]; if (Math.abs(d) < 1e-12) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
  for (const o of list) {
    const a = o.args, op = o.op;
    // ---- drawings under a mark: a sub-path wholly under one is taken out; one crossing it is clipped there
    if (op === 'm' || op === 're') { sub = { ops: [o], pts: [] }; path.push(sub); }
    if (op === 'm' || op === 'l' || op === 'c' || op === 'v' || op === 'y' || op === 're' || op === 'h') {
      if (!sub) { sub = { ops: [], pts: [] }; path.push(sub); }
      if (op !== 'm' && op !== 're') sub.ops.push(o);
      const n = a.map(Number);
      if (op === 're') { const [x, y, w, h] = n; for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) sub.pts.push(ap(ctm, px, py)); sub = null; }
      else for (let k = 0; k + 1 < n.length; k += 2) sub.pts.push(ap(ctm, n[k], n[k + 1]));
      continue;
    }
    if (op === 'W' || op === 'W*') { clipW = true; continue; }
    if (PAINT.has(op)) {
      const subs = path.filter(s => s.pts.length); path = []; sub = null;
      const wasClip = clipW; clipW = false;
      if (wasClip || op === 'n' || !subs.length) continue; // (a clipping path, or nothing painted)
      const bb = (pts) => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
      const touched = subs.filter(s => hits(bb(s.pts)));
      if (!touched.length) continue;
      if (patF || patS) return { ok: false, why: 'form' };
      touch();
      const under = touched.filter(s => inside(bb(s.pts))), keep = subs.filter(s => !under.includes(s));
      if (under.length === subs.length) { for (const s of subs) for (const x of s.ops) edits.push({ start: x.start, end: x.end, text: '' }); edits.push({ start: o.start, end: o.end, text: 'n' }); gone += under.length; continue; }
      for (const s of under) for (const x of s.ops) edits.push({ start: x.start, end: x.end, text: '' });
      gone += under.length;
      if (keep.some(s => hits(bb(s.pts)))) {
        // what crosses a mark: drawn with the marks cut out of where it can paint (even-odd: everything, less the marks)
        const iv = inv(ctm); if (!iv) return { ok: false, why: 'contents' };
        const dec = Math.min(10, Math.max(4, 3 + Math.ceil(Math.log10(Math.hypot(ctm[0], ctm[1]) || 1)))), num = (v) => { const t = v.toFixed(dec); return t.includes('.') ? t.replace(/\.?0+$/, '') || '0' : t; }, P = (x, y) => { const q = ap(iv, x, y); return `${num(q[0])} ${num(q[1])}`; };
        const box = (r) => `${P(r[0], r[1])} m ${P(r[2], r[1])} l ${P(r[2], r[3])} l ${P(r[0], r[3])} l h`;
        const first = keep[0].ops[0] || o;
        edits.push({ start: first.start, end: first.start, text: `q ${box([-1e5, -1e5, 1e5, 1e5])} ${rects.map(box).join(' ')} W* n ` });
        // and its lines are cut at the mark's edge: a signature with its tail outside was still whole in the file, only not seen (3.13.0)
        let left = keep.length, paint = op;
        for (const s of keep) {
          if (!hits(bb(s.pts))) continue; const last = s === subs[subs.length - 1], fill = /^[fFbB]/.test(op), t = cutDrawing(s, ctm, rects, fill, fill && !/^[fF]/.test(op), last && /^[sb]/.test(op)); if (t == null) continue;
          if (t === false) return { ok: false, why: 'drawing' };
          s.ops.forEach((x, k) => edits.push({ start: x.start, end: x.end, text: k ? '' : t.map(d => { const [h, ...L] = d.p; return `${P(...h)} m ${L.map(q => q.length > 2 ? `${P(q[0], q[1])} ${P(q[2], q[3])} ${P(q[4], q[5])} c` : `${P(...q)} l`).join(' ')}${d.shut ? ' h' : ''}`; }).join(' ') })); gone++;
          if (!t.length) left--; if (last) paint = { s: 'S', b: 'B', 'b*': 'B*' }[op] || op;
        }
        if (!left || paint !== op) edits.push({ start: o.start, end: o.end, text: left ? paint : 'n' });
        edits.push({ start: o.end, end: o.end, text: ' Q' });
        clipped++;
      }
      continue;
    }
    switch (op) {
      case 'q': st.push([ctm, TL, Tc, Tw, Th, rise, font, fs, patF, patS]); continue;
      case 'Q': { const p = st.pop(); if (p) [ctm, TL, Tc, Tw, Th, rise, font, fs, patF, patS] = p; continue; }
      case 'BDC': case 'BMC': marks.open(o); continue;
      case 'EMC': marks.close(); continue;
      case 'DP': marks.bare(o); continue;
      case 'scn': patF = a[a.length - 1]?.name != null; continue;
      case 'SCN': patS = a[a.length - 1]?.name != null; continue;
      case 'g': case 'rg': case 'k': case 'cs': case 'sc': patF = false; continue;
      case 'G': case 'RG': case 'K': case 'CS': case 'SC': patS = false; continue;
      case 'gs': { const g = look(states?.get(N(nameOf(a[0])))); if (g?.get?.(N('Font'))) return { ok: false, why: 'font' }; continue; }
      case 'cm': if (a.length === 6) ctm = mul(a.map(Number), ctm); continue;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); lost = false; continue;
      case 'ET': tm = tlm = null; continue;
      case 'Tf': font = a[0]?.name || null; fs = +a[1] || 0; continue;
      case 'Tc': Tc = +a[0] || 0; continue;
      case 'Tw': Tw = +a[0] || 0; continue;
      case 'Tz': Th = (+a[0] || 100) / 100; continue;
      case 'TL': TL = +a[0] || 0; continue;
      case 'Ts': rise = +a[0] || 0; continue;
      case 'Td': case 'TD': lost = false; if (tlm) { if (op === 'TD') TL = -(+a[1] || 0); tlm = mul([1, 0, 0, 1, +a[0] || 0, +a[1] || 0], tlm); tm = tlm.slice(); } continue;
      case 'Tm': lost = false; if (a.length === 6) { tlm = a.map(Number); tm = tlm.slice(); } continue;
      case 'T*': lost = false; if (tlm) { tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm.slice(); } continue;
      case 'Do': {
        const x = resX instanceof PDFDict ? look(resX.get(N((a[0]?.name || '').replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))))) : null;
        if (!(x instanceof PDFStream)) { if (a[0]?.name && hits(boxOf(ctm, [0, 0, 1, 1]))) return { ok: false, why: 'picture' }; continue; } // (a drawing that cannot be found, under a mark: the safe way)
        const sub = x.dict.get(N('Subtype'))?.decodeText?.();
        if (sub === 'Image') { if (hits(boxOf(ctm, [0, 0, 1, 1]))) return { ok: false, why: 'picture' }; continue; }
        const nums = (v) => { v = look(v); return v instanceof PDFArray ? v.asArray().map(q => { q = look(q); return q instanceof PDFNumber ? q.asNumber() : 0; }) : null; };
        const bb = nums(x.dict.get(N('BBox'))) || [0, 0, 0, 0], mt = nums(x.dict.get(N('Matrix'))) || [1, 0, 0, 1, 0, 0];
        if (hits(boxOf(mul(mt, ctm), bb))) return { ok: false, why: 'form' };
        continue;
      }
      case 'BI': if (hits(boxOf(ctm, [0, 0, 1, 1]))) return { ok: false, why: 'picture' }; continue;
    }
    if (op !== 'Tj' && op !== 'TJ' && op !== "'" && op !== '"') continue;
    if (!tm) continue;
    let pre = '';
    if (op === "'" || op === '"') { lost = false; if (op === '"') { Tw = +a[0] || 0; Tc = +a[1] || 0; pre = `${fmt(Tw)} Tw ${fmt(Tc)} Tc `; } tlm = mul([1, 0, 0, 1, 0, -TL], tlm); tm = tlm.slice(); pre += 'T* '; }
    const arr = op === 'TJ' ? (Array.isArray(a[0]) ? a[0] : []) : [op === '"' ? a[2] : a[0]];
    const F0 = fontW(font), F = F0?.t3 ? null : F0, M = mul([1, 0, 0, 1, 0, rise], mul(tm, ctm)); // (the letters of a Type 3 font are drawings of any height: not to be told by their widths)
    if (vertical(font)) return { ok: false, why: 'font' };
    const upright = Math.abs(M[1]) < 1e-6 && Math.abs(M[2]) < 1e-6;
    // letters of this show: their boxes (from the font's widths); without widths, a generous box for the whole show
    if (!F || lost) {
      // (where the letters after it on the line fall is not known either: any mark across the line's height counts)
      const b = boxOf(M, [0, -0.25 * fs, 1, 0.9 * fs]), band = upright ? [-1e6, b[1], 1e6, b[3]] : [-1e6, -1e6, 1e6, 1e6];
      if (hits(band)) return { ok: false, why: 'font' };
      lost = true; // (what follows on this line starts where these letters end: not known)
      continue; // (untouched: its advance does not matter, nothing of it changes)
    }
    // the letter's box: any letter the mark touches goes (a letter half under the box would still be read out of the file – the safe side is to take a neighbour too); a hair's
    // breadth trimmed so a box drawn exactly to a word's edge does not take the space-less letter next to it. (A space too, and a letter without a width: in some fonts code 32 is a letter, 3.11.0)
    const r = letters(arr, F, fs, Tc, Tw, Th, (at, w) => { const inset = Math.min(w * 0.04, 0.25); return hits(boxOf(M, [at + inset, -0.2 * fs, at + Math.max(inset * 2, w) - inset, 0.85 * fs])); });
    tm = mul([1, 0, 0, 1, r.adv, 0], tm); // (the text position after the show, as before)
    if (!r.any) continue;
    touch(); cut += r.cut; edits.push({ start: o.start, end: o.end, text: pre + r.runs[0].text });
  }
  marks.end();
  if (!edits.length) return { ok: true, cut: 0, gone: 0, clipped: 0 };
  edits.sort((p, q) => p.start - q.start);
  let s2 = '', at = 0; for (const e of edits) { if (e.start < at) continue; s2 += src.slice(at, e.start) + e.text; at = e.end; } s2 += src.slice(at);
  const bytes = new Uint8Array(s2.length); for (let i = 0; i < s2.length; i++) bytes[i] = s2.charCodeAt(i) & 255;
  page.node.set(N('Contents'), ctx.register(ctx.flateStream(bytes)));
  return { ok: true, cut, gone, clipped };
}

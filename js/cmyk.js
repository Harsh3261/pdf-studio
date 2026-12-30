// Print (CMYK) colours → screen colours (sRGB), for PDF/A (2.47.1). A PDF/A file with CMYK needs a printing-press
// colour profile; a copy with its colours turned into sRGB needs none. The conversion is the one the viewer itself uses
// (pdf.js's fitted print-to-screen curve), so the archive copy looks as the document looked here.
// Converted: colours set in CMYK (k / K, or a CMYK colour space + sc / scn), CMYK colour spaces in resources (named,
// ICC-based with 4 components, Indexed over CMYK), Separation and DeviceN colours whose alternate is CMYK (their tint
// transform worked out for each tint used), pictures in CMYK and spot colours, colour gradients, and the colour space a
// transparency group names (3.13.0; Adobe programs write one on every page). Anything else in CMYK is left as it is – PDF/A then still says why it cannot be made.
import { PL, pdfjsLib, PDFJS_OPTS, CANVAS_MAX, bytesOf, freeCanvas } from './lib.js?v=3.12.0';
import { ops as parseOps } from './textstrip.js?v=3.12.0';

const clamp = (v) => Math.min(1, Math.max(0, v));
export function cmykToRgb(c, m, y, k) {
  const s = clamp(c), n = clamp(m), o = clamp(y), g = clamp(k);
  const r = 255 + s * (-4.387332384609988 * s + 54.48615194189176 * n + 18.82290502165302 * o + 212.25662451639585 * g - 285.2331026137004) + n * (1.7149763477362134 * n - 5.6096736904047315 * o + -17.873870861415444 * g - 5.497006427196366) + o * (-2.5217340131683033 * o - 21.248923337353073 * g + 17.5119270841813) + g * (-21.86122147463605 * g - 189.48180835922747);
  const gg = 255 + s * (8.841041422036149 * s + 60.118027045597366 * n + 6.871425592049007 * o + 31.159100130055922 * g - 79.2970844816548) + n * (-15.310361306967817 * n + 17.575251261109482 * o + 131.35250912493976 * g - 190.9453302588951) + o * (4.444339102852739 * o + 9.8632861493405 * g - 24.86741582555878) + g * (-20.737325471181034 * g - 187.80453709719578);
  const b = 255 + s * (.8842522430003296 * s + 8.078677503112928 * n + 30.89978309703729 * o - .23883238689178934 * g - 14.183576799673286) + n * (10.49593273432072 * n + 63.02378494754052 * o + 50.606957656360734 * g - 112.23884253719248) + o * (.03296041114873217 * o + 115.60384449646641 * g - 193.58209356861505) + g * (-22.33816807309886 * g - 180.12613974708367);
  return [clamp(r / 255), clamp(gg / 255), clamp(b / 255)];
}

// ---------- PDF functions (for a Separation's / DeviceN's tint transform): types 0, 2, 3, 4 → fn(inputs) | null ----------
function pdfFunction(doc, f) {
  const { PDFDict, PDFStream, PDFArray, PDFNumber, PDFRef, PDFRawStream } = PL;
  const look = (v) => v instanceof PDFRef ? doc.context.lookup(v) : v;
  f = look(f);
  const d = f instanceof PDFStream ? f.dict : f instanceof PDFDict ? f : null; if (!d) return null;
  const g = (k) => look(d.get(PL.PDFName.of(k)));
  const nums = (k) => { const a = g(k); return a instanceof PDFArray ? a.asArray().map(x => { x = look(x); return x instanceof PDFNumber ? x.asNumber() : 0; }) : null; };
  const type = g('FunctionType')?.asNumber?.(), domain = nums('Domain') || [0, 1], range = nums('Range');
  const clip = (v, i, r) => r ? Math.min(r[2 * i + 1], Math.max(r[2 * i], v)) : v;
  const bytes = () => f instanceof PDFRawStream ? PL.decodePDFRawStream(f).decode() : f.getContents?.();
  if (type === 2) {
    const c0 = nums('C0') || [0], c1 = nums('C1') || [1], n = g('N')?.asNumber?.() ?? 1;
    return (x) => { const t = clip(x[0], 0, domain), p = t ** n; return c0.map((a, i) => clip(a + p * (c1[i] - a), i, range)); };
  }
  if (type === 3) {
    const fs = (g('Functions')?.asArray?.() || []).map(x => pdfFunction(doc, x)); if (fs.some(x => !x)) return null;
    const bounds = nums('Bounds') || [], enc = nums('Encode') || [];
    return (x) => {
      const t = clip(x[0], 0, domain); let k = 0; while (k < bounds.length && t >= bounds[k]) k++;
      const a = k ? bounds[k - 1] : domain[0], b = k < bounds.length ? bounds[k] : domain[1];
      const e0 = enc[2 * k] ?? 0, e1 = enc[2 * k + 1] ?? 1, u = b === a ? e0 : e0 + (t - a) * (e1 - e0) / (b - a);
      return fs[k]([u]).map((v, i) => clip(v, i, range));
    };
  }
  if (type === 0) {
    const size = nums('Size'), bps = g('BitsPerSample')?.asNumber?.() || 8, enc = nums('Encode'), dec = nums('Decode') || range;
    if (!size || size.length !== 1 || !range) return null; // (a one-input sample table: what tint transforms are)
    const data = bytes(); if (!data) return null;
    const nOut = range.length / 2, max = 2 ** bps - 1, n = size[0];
    const sample = (j, o) => { let bit = (j * nOut + o) * bps, v = 0; for (let b = 0; b < bps; b++, bit++) v = (v << 1) | ((data[bit >> 3] >> (7 - (bit & 7))) & 1); return v / max; };
    return (x) => {
      const t = clip(x[0], 0, domain), e0 = enc ? enc[0] : 0, e1 = enc ? enc[1] : n - 1;
      const u = Math.min(n - 1, Math.max(0, e0 + (t - domain[0]) * (e1 - e0) / ((domain[1] - domain[0]) || 1))), j0 = Math.floor(u), j1 = Math.min(n - 1, j0 + 1), w = u - j0;
      const out = []; for (let o = 0; o < nOut; o++) { const s = sample(j0, o) * (1 - w) + sample(j1, o) * w; out.push(clip(dec[2 * o] + s * (dec[2 * o + 1] - dec[2 * o]), o, range)); }
      return out;
    };
  }
  if (type === 4) {
    const data = bytes(); if (!data) return null;
    let src = ''; for (const b of data) src += String.fromCharCode(b);
    const toks = src.replace(/%[^\n]*/g, ' ').match(/[{}]|[^\s{}]+/g) || [];
    let i = 0; const parse = () => { const out = []; while (i < toks.length) { const t = toks[i++]; if (t === '{') out.push(parse()); else if (t === '}') return out; else out.push(isNaN(+t) ? t : +t); } return out; };
    i = 0; const prog = parse(); const body = Array.isArray(prog[0]) ? prog[0] : prog;
    const run = (code, st) => {
      for (let k = 0; k < code.length; k++) {
        const t = code[k];
        if (typeof t === 'number' || Array.isArray(t)) { st.push(t); continue; }
        const b = () => st.pop(), a2 = () => { const y = b(), x = b(); return [x, y]; };
        switch (t) {
          case 'true': st.push(true); break; case 'false': st.push(false); break;
          case 'add': { const [x, y] = a2(); st.push(x + y); break; } case 'sub': { const [x, y] = a2(); st.push(x - y); break; }
          case 'mul': { const [x, y] = a2(); st.push(x * y); break; } case 'div': { const [x, y] = a2(); st.push(y ? x / y : 0); break; }
          case 'idiv': { const [x, y] = a2(); st.push(y ? Math.trunc(x / y) : 0); break; } case 'mod': { const [x, y] = a2(); st.push(y ? x % y : 0); break; }
          case 'neg': st.push(-b()); break; case 'abs': st.push(Math.abs(b())); break; case 'sqrt': st.push(Math.sqrt(b())); break;
          case 'floor': st.push(Math.floor(b())); break; case 'ceiling': st.push(Math.ceil(b())); break; case 'round': st.push(Math.round(b())); break; case 'truncate': st.push(Math.trunc(b())); break;
          case 'exp': { const [x, y] = a2(); st.push(x ** y); break; } case 'ln': st.push(Math.log(b())); break; case 'log': st.push(Math.log10(b())); break;
          case 'sin': st.push(Math.sin(b() * Math.PI / 180)); break; case 'cos': st.push(Math.cos(b() * Math.PI / 180)); break; case 'atan': { const [x, y] = a2(); let r = Math.atan2(x, y) * 180 / Math.PI; if (r < 0) r += 360; st.push(r); break; }
          case 'cvi': st.push(Math.trunc(b())); break; case 'cvr': break;
          case 'dup': st.push(st[st.length - 1]); break; case 'pop': b(); break; case 'exch': { const [x, y] = a2(); st.push(y, x); break; }
          case 'copy': { const n = b(); st.push(...st.slice(st.length - n)); break; } case 'index': { const n = b(); st.push(st[st.length - 1 - n]); break; }
          case 'roll': { const j = b(), n = b(); if (n > 0) { const part = st.splice(st.length - n, n); const s2 = ((j % n) + n) % n; st.push(...part.slice(n - s2), ...part.slice(0, n - s2)); } break; }
          case 'eq': { const [x, y] = a2(); st.push(x === y); break; } case 'ne': { const [x, y] = a2(); st.push(x !== y); break; }
          case 'gt': { const [x, y] = a2(); st.push(x > y); break; } case 'ge': { const [x, y] = a2(); st.push(x >= y); break; }
          case 'lt': { const [x, y] = a2(); st.push(x < y); break; } case 'le': { const [x, y] = a2(); st.push(x <= y); break; }
          case 'and': { const [x, y] = a2(); st.push(typeof x === 'boolean' ? x && y : x & y); break; } case 'or': { const [x, y] = a2(); st.push(typeof x === 'boolean' ? x || y : x | y); break; }
          case 'xor': { const [x, y] = a2(); st.push(typeof x === 'boolean' ? x !== y : x ^ y); break; } case 'not': { const x = b(); st.push(typeof x === 'boolean' ? !x : ~x); break; }
          case 'bitshift': { const [x, y] = a2(); st.push(y >= 0 ? x << y : x >> -y); break; }
          case 'if': { const p = b(), c = b(); if (c) run(p, st); break; }
          case 'ifelse': { const p2 = b(), p1 = b(), c = b(); run(c ? p1 : p2, st); break; }
          default: throw new Error('PostScript operator not known: ' + t);
        }
      }
      return st;
    };
    return (x) => { const st = run(body, x.map((v, k) => clip(v, k, domain))); const n = range ? range.length / 2 : st.length; return st.slice(st.length - n).map((v, k) => clip(+v || 0, k, range)); };
  }
  return null;
}

// ---------- the conversion ----------
// → { converted: number of colours / spaces / pictures changed, left: [what could not be converted] }
export async function convertCmyk(doc) {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFNumber, PDFStream, PDFRawStream, PDFHexString, PDFString } = PL;
  const ctx = doc.context, N = (k) => PDFName.of(k), look = (v) => v instanceof PDFRef ? ctx.lookup(v) : v;
  const nm = (v) => { v = look(v); return v instanceof PDFName ? v.decodeText() : null; };
  const fmt = (v) => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); };
  let converted = 0; const left = new Set();
  // a colour space → { kind: 'cmyk' | 'sep' | 'idx' | 'other', n (components), fn (for sep) }
  const spaceOf = (cs) => {
    const c = look(cs);
    if (c instanceof PDFName) return c.decodeText() === 'DeviceCMYK' ? { kind: 'cmyk', n: 4 } : { kind: 'other' };
    if (!(c instanceof PDFArray)) return { kind: 'other' };
    const a = c.asArray(), fam = nm(a[0]);
    if (fam === 'ICCBased') { const s = look(a[1]); const n = s instanceof PDFStream ? look(s.dict.get(N('N')))?.asNumber?.() : null; return n === 4 ? { kind: 'cmyk', n: 4 } : { kind: 'other' }; }
    if ((fam === 'Separation' || fam === 'DeviceN') && spaceOf(a[2]).kind === 'cmyk') {
      const fn = pdfFunction(doc, a[3]); const n = fam === 'Separation' ? 1 : (look(a[1])?.asArray?.().length || 1);
      return fn ? { kind: 'sep', n, fn } : { kind: 'other', why: 'a spot colour whose colour formula cannot be worked out here' };
    }
    if (fam === 'Indexed') { const base = spaceOf(a[1]); if (base.kind === 'cmyk' || base.kind === 'sep') return { kind: 'idx', arr: c, base }; }
    return { kind: 'other' };
  };
  const toRgbOf = (sp, vals) => sp.kind === 'cmyk' ? cmykToRgb(...vals) : sp.kind === 'sep' ? (() => { const out = sp.fn(vals); return cmykToRgb(out[0] || 0, out[1] || 0, out[2] || 0, out[3] || 0); })() : null;
  // Indexed over CMYK: its colour table turned into RGB
  const fixIndexed = (arr) => {
    const a = arr.asArray(), base = spaceOf(a[1]), hival = look(a[2])?.asNumber?.() ?? 255, t = look(a[3]);
    let bytes = null;
    if (t instanceof PDFStream) bytes = t instanceof PDFRawStream ? PL.decodePDFRawStream(t).decode() : t.getContents();
    else if (t instanceof PDFHexString) bytes = t.asBytes(); else if (t instanceof PDFString) bytes = t.asBytes();
    if (!bytes) return false;
    const out = new Uint8Array((hival + 1) * 3);
    for (let i = 0; i <= hival; i++) { const [r, g, b] = toRgbOf(base, Array.from({ length: base.n }, (_, j) => (bytes[base.n * i + j] || 0) / 255)); out.set([Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)], 3 * i); }
    arr.set(1, N('DeviceRGB')); arr.set(3, PDFHexString.of([...out].map(v => v.toString(16).padStart(2, '0')).join(''))); return true;
  };
  // every resource dictionary (pages, forms, patterns, Type 3 fonts, annotation looks) and every content stream
  const resList = [], streams = []; const seenRes = new Set();
  const addRes = (r) => { r = look(r); if (r instanceof PDFDict && !seenRes.has(r)) { seenRes.add(r); resList.push(r); } return r; };
  for (const p of doc.getPages()) {
    const res = addRes(p.node.get(N('Resources')));
    const c = p.node.get(N('Contents')); for (const r of c instanceof PDFArray ? c.asArray() : c ? [c] : []) { const s = look(r); if (s instanceof PDFStream) streams.push({ s, res, page: p }); }
  }
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFStream)) continue;
    const sub = nm(obj.dict.get(N('Subtype'))), type = nm(obj.dict.get(N('Type'))), pt = look(obj.dict.get(N('PatternType')))?.asNumber?.();
    if (sub === 'Form' || pt === 1) { const res = addRes(obj.dict.get(N('Resources'))); streams.push({ s: obj, res }); }
    void type;
  }
  // Type 3 glyph procedures use their font's resources
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || nm(obj.get(N('Subtype'))) !== 'Type3') continue;
    const res = addRes(obj.get(N('Resources'))), cp = look(obj.get(N('CharProcs')));
    if (cp instanceof PDFDict) for (const [, v] of cp.entries()) { const s = look(v); if (s instanceof PDFStream) streams.push({ s, res }); }
  }
  // the colour spaces each resource dict names (looked up while its streams are rewritten), then replaced
  const spacesIn = new Map();
  for (const res of resList) {
    const csd = look(res.get(N('ColorSpace'))); const m = new Map();
    if (csd instanceof PDFDict) for (const [k, v] of csd.entries()) m.set(k.decodeText(), spaceOf(v));
    spacesIn.set(res, m);
  }
  // ---- content streams ----
  const refOf = new Map(); for (const [r, o] of ctx.enumerateIndirectObjects()) refOf.set(o, r);
  for (const { s, res } of streams) {
    let b; try { b = s instanceof PDFRawStream ? PL.decodePDFRawStream(s).decode() : s.getContents(); } catch { left.add('a part that could not be read'); continue; }
    let src = ''; for (let i = 0; i < b.length; i += 0x8000) src += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    const list = parseOps(src), named = spacesIn.get(res) || new Map(), edits = [];
    let fill = { kind: 'other' }, stroke = { kind: 'other' }; const stack = [];
    const unesc = (n) => n.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); // (/PANTONE#20151#20C)
    const spaceByName = (n) => { n = unesc(n); return n === 'DeviceCMYK' ? { kind: 'cmyk', n: 4 } : named.get(n) || { kind: 'other' }; };
    for (const o of list) {
      const a = o.args, op = o.op;
      if (op === 'q') { stack.push([fill, stroke]); continue; }
      if (op === 'Q') { const t = stack.pop(); if (t) [fill, stroke] = t; continue; }
      if (op === 'k' || op === 'K') { const v = a.map(Number); if (v.length === 4 && v.every(isFinite)) { const [r, g, bb] = cmykToRgb(...v); edits.push({ start: o.start, end: o.end, text: `${fmt(r)} ${fmt(g)} ${fmt(bb)} ${op === 'k' ? 'rg' : 'RG'}` }); converted++; } if (op === 'k') fill = { kind: 'other' }; else stroke = { kind: 'other' }; continue; }
      if (op === 'g' || op === 'rg') { fill = { kind: 'other' }; continue; }
      if (op === 'G' || op === 'RG') { stroke = { kind: 'other' }; continue; }
      if (op === 'cs' || op === 'CS') {
        const n = a[0]?.name || '', sp = spaceByName(n);
        if (op === 'cs') fill = sp; else stroke = sp;
        if (sp.kind === 'cmyk' || sp.kind === 'sep') {
          // the colour starts as black / full tint: set to that, in RGB
          const init = toRgbOf(sp, sp.kind === 'cmyk' ? [0, 0, 0, 1] : new Array(sp.n).fill(1));
          edits.push({ start: o.start, end: o.end, text: `/DeviceRGB ${op} ${init.map(fmt).join(' ')} ${op === 'cs' ? 'sc' : 'SC'}` }); converted++;
        }
        continue;
      }
      if (op === 'sc' || op === 'scn' || op === 'SC' || op === 'SCN') {
        const sp = op === 'sc' || op === 'scn' ? fill : stroke;
        if (sp.kind !== 'cmyk' && sp.kind !== 'sep') continue;
        const v = a.filter(x => typeof x === 'number' || (typeof x === 'string' && x !== '' && !isNaN(+x))).map(Number);
        if (v.length !== sp.n) { left.add('a colour set in a way this conversion does not know'); continue; }
        const rgb = toRgbOf(sp, v); edits.push({ start: o.start, end: o.end, text: `${rgb.map(fmt).join(' ')} ${op === 'sc' || op === 'scn' ? 'sc' : 'SC'}` }); converted++;
        continue;
      }
      if (op === 'BI') { const t = src.slice(o.start, o.end); if (/\/(CS|ColorSpace)\s*\/(CMYK|DeviceCMYK)\b/.test(t)) left.add('a small picture written inside the page in CMYK'); continue; }
    }
    if (!edits.length) continue;
    edits.sort((x, y) => x.start - y.start);
    let out = '', at = 0; for (const e of edits) { if (e.start < at) continue; out += src.slice(at, e.start) + e.text; at = e.end; } out += src.slice(at);
    const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    const ns = ctx.flateStream(bytes);
    for (const [k, v] of s.dict.entries()) { const kk = k.decodeText(); if (!['Length', 'Filter', 'DecodeParms'].includes(kk)) ns.dict.set(k, v); }
    const ref = refOf.get(s);
    if (ref) ctx.assign(ref, ns);
    else left.add('a part that could not be rewritten');
  }
  // ---- the named colour spaces: CMYK ones become RGB (their colours were converted in the streams above) ----
  for (const res of resList) {
    const csd = look(res.get(N('ColorSpace'))); if (!(csd instanceof PDFDict)) continue;
    for (const [k, v] of csd.entries()) {
      const sp = spaceOf(v);
      if (sp.kind === 'cmyk' || sp.kind === 'sep') { csd.set(k, N('DeviceRGB')); converted++; }
      else if (sp.kind === 'idx') { if (fixIndexed(look(v))) converted++; else left.add('an indexed CMYK colour table'); }
      else if (sp.why) left.add(sp.why);
    }
  }
  // ---- colour gradients, soft masks and transparency groups (3.13.0) ----
  const hex = (u) => { let t = ''; for (const v of u) t += v.toString(16).padStart(2, '0'); return PDFHexString.of(t); };
  const gradient = (sh) => {
    const sp = spaceOf(sh.get(N('ColorSpace'))); if (sp.kind !== 'cmyk' && sp.kind !== 'sep') { if (sp.kind === 'idx') left.add('a colour gradient over a colour table'); return; }
    const f = look(sh.get(N('Function'))), fns = f ? (f instanceof PDFArray ? f.asArray() : [f]).map(x => pdfFunction(doc, x)) : [];
    if (!fns.length || fns.some(x => !x) || look(sh.get(N('ShadingType')))?.asNumber?.() === 1) { left.add('a colour gradient in a form this conversion does not read'); return; }
    // the gradient's own colours, at 1024 steps: between two steps the print colours are mixed, not their screen colours
    const f0 = f instanceof PDFArray ? look(f.asArray()[0]) : f, dom = look(sh.get(N('Domain'))) || look((f0 instanceof PDFStream ? f0.dict : f0).get(N('Domain')));
    const [d0, d1] = dom instanceof PDFArray ? dom.asArray().map(v => look(v).asNumber()) : [0, 1], n = 1024, out = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) { const t = d0 + (d1 - d0) * i / (n - 1), v = fns.length > 1 ? fns.map(g => g([t])[0]) : fns[0]([t]); toRgbOf(sp, v).forEach((c, j) => { out[i * 3 + j] = Math.round(c * 255); }); }
    const fs = ctx.flateStream(out, { FunctionType: 0, Domain: [d0, d1], Range: [0, 1, 0, 1, 0, 1], Size: [n], BitsPerSample: 8 });
    sh.set(N('Function'), ctx.register(fs));
    const bg = look(sh.get(N('Background'))); if (bg instanceof PDFArray) sh.set(N('Background'), ctx.obj(toRgbOf(sp, bg.asArray().map(v => look(v).asNumber()))));
    sh.set(N('ColorSpace'), N('DeviceRGB')); converted++;
  };
  const groups = [], seenD = new Set();
  const visit = (v) => {
    if (v instanceof PDFArray) { for (const x of v.asArray()) visit(x); return; }
    const d = v instanceof PDFStream ? v.dict : v instanceof PDFDict ? v : null; if (!d || seenD.has(d)) return; seenD.add(d);
    if (d.has(N('ShadingType'))) gradient(d);
    if (nm(d.get(N('S'))) === 'Transparency' && spaceOf(d.get(N('CS'))).kind === 'cmyk') groups.push(d);
    const bc = nm(d.get(N('S'))) === 'Luminosity' ? look(d.get(N('BC'))) : null; if (bc instanceof PDFArray && bc.size() === 4) d.set(N('BC'), ctx.obj(cmykToRgb(...bc.asArray().map(x => look(x).asNumber()))));
    for (const [, x] of d.entries()) visit(x);
  };
  for (const [, obj] of [...ctx.enumerateIndirectObjects()]) visit(obj);
  // (the space a group is mixed in: everything drawn inside it was converted above. It colours nothing by itself, so a page
  // with no other print colour is not told that its colours changed)
  for (const g of groups) g.set(N('CS'), N('DeviceRGB'));
  // ---- pictures in CMYK ----
  // (3.13.0) a picture this does not unpack itself – a JPEG, one packed with a predictor, 16-bit, JPEG 2000 – is drawn by
  // the viewer's own engine on a page exactly its size and read back. (Browsers were asked before; they take every CMYK
  // JPEG for an inverted one, and a photo saved without that came out white.)
  const asDrawn = async (obj, w, h, lossy) => {
    const d = obj.dict, aside = ['SMask', 'Mask', 'Metadata', 'OC', 'StructParent', 'Alternates', 'OPI'].map(k => [N(k), d.get(N(k))]).filter(([, v]) => v);
    const one = await PL.PDFDocument.create({ updateMetadata: false }); let im;
    for (const [k] of aside) d.delete(k); try { im = one.context.register(PL.PDFObjectCopier.for(ctx, one.context).copy(obj)); } finally { for (const [k, v] of aside) d.set(k, v); }
    const pg = one.addPage([w, h]); pg.node.set(N('Resources'), one.context.obj({ XObject: { I: im } })); pg.node.set(N('Contents'), one.context.register(one.context.stream(`${w} 0 0 ${h} 0 0 cm /I Do`)));
    const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: await one.save() }).promise;
    try {
      const page = await pdf.getPage(1), whole = lossy && w * h <= CANVAS_MAX, rows = whole ? h : Math.max(1, Math.min(h, Math.floor(4e6 / w))), rgb = whole ? null : new Uint8Array(w * h * 3), c = document.createElement('canvas');
      try {
        for (let y = 0; y < h; y += rows) {
          c.width = w; c.height = Math.min(rows, h - y); const g = c.getContext('2d', { willReadFrequently: !whole });
          await page.render({ canvasContext: g, viewport: page.getViewport({ scale: 1, offsetY: -y }) }).promise;
          if (whole) return { jpg: await bytesOf(c, 'image/jpeg', 0.92) };
          const px = g.getImageData(0, 0, w, c.height).data; for (let i = 0, j = y * w * 3; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
        }
        return { rgb };
      } finally { freeCanvas(c); }
    } finally { pdf.destroy(); }
  };
  for (const [ref, obj] of [...ctx.enumerateIndirectObjects()]) {
    if (!(obj instanceof PDFStream) || nm(obj.dict.get(N('Subtype'))) !== 'Image') continue;
    const d = obj.dict, sp = spaceOf(d.get(N('ColorSpace')));
    if (sp.kind === 'idx') { if (fixIndexed(look(d.get(N('ColorSpace'))))) converted++; continue; }
    if (sp.kind !== 'cmyk' && sp.kind !== 'sep') continue;
    const num = (k) => look(d.get(N(k)))?.asNumber?.(), w = num('Width'), h = num('Height'), bpc = num('BitsPerComponent') || 8;
    const fl = look(d.get(N('Filter'))), filters = fl instanceof PDFArray ? fl.asArray().map(nm) : fl ? [nm(fl)] : [], jpeg = filters.some(f => f === 'DCTDecode' || f === 'DCT'), lossy = jpeg || filters.includes('JPXDecode');
    const dec = look(d.get(N('Decode'))), decode = dec instanceof PDFArray ? dec.asArray().map(v => look(v)?.asNumber?.() ?? 0) : null;
    if (sp.kind === 'sep' && sp.n === 1 && bpc <= 8 && !lossy) {
      // one spot colour: each of its tints becomes a line of a colour table, the picture's own data stays (3.13.0)
      const [t0, t1] = decode || [0, 1], m = 2 ** bpc, tab = new Uint8Array(m * 3); for (let i = 0; i < m; i++) toRgbOf(sp, [t0 + (t1 - t0) * i / (m - 1)]).forEach((c, j) => { tab[i * 3 + j] = Math.round(c * 255); });
      d.set(N('ColorSpace'), ctx.obj([N('Indexed'), N('DeviceRGB'), PDFNumber.of(m - 1), hex(tab)])); d.delete(N('Decode')); converted++; continue;
    }
    if (!w || !h || look(d.get(N('Mask'))) instanceof PDFArray) { left.add('a CMYK picture in a form this conversion does not read'); continue; }
    try {
      const nc = sp.n; let px = null, got = null;
      if (bpc === 8 && !d.has(N('DecodeParms')) && !(decode && decode.some((v, i) => v !== decode[i % 2])) && (!filters.length || (filters.length === 1 && filters[0] === 'FlateDecode'))) px = filters.length ? PL.decodePDFRawStream(obj).decode() : obj.getContents();
      if (px && px.length >= w * h * nc) {
        const inverted = decode?.[0] === 1, rgb = new Uint8Array(w * h * 3), known = new Map(); let key = '', c = null; // (a mix met before is not worked out again)
        for (let i = 0, j = 0; i < w * h * nc; i += nc, j += 3) {
          const k = String.fromCharCode(...px.subarray(i, i + nc)); if (k !== key) { key = k; c = known.get(k); if (!c) { c = toRgbOf(sp, Array.from(px.subarray(i, i + nc), v => (inverted ? 255 - v : v) / 255)).map(v => Math.round(v * 255)); if (known.size < 200000) known.set(k, c); } }
          rgb[j] = c[0]; rgb[j + 1] = c[1]; rgb[j + 2] = c[2];
        }
        got = { rgb };
      } else got = await asDrawn(obj, w, h, lossy);
      const ns = got.jpg ? ctx.stream(got.jpg, {}) : ctx.flateStream(got.rgb); for (const [k, v] of d.entries()) { const kk = k.decodeText(); if (!['Length', 'Filter', 'DecodeParms', 'ColorSpace', 'Decode'].includes(kk)) ns.dict.set(k, v); }
      if (got.jpg) ns.dict.set(N('Filter'), N('DCTDecode'));
      ns.dict.set(N('ColorSpace'), N('DeviceRGB')); ns.dict.set(N('BitsPerComponent'), PDFNumber.of(8)); ctx.assign(ref, ns); converted++;
    } catch (e) { console.warn('cmyk picture', e); left.add('a CMYK picture that could not be converted'); }
  }
  return { converted, left: [...left] };
}

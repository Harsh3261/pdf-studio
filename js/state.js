// Document model, history (undo/redo) and per-page metadata (sizes, text runs, existing annotations).
import { pdfjsLib, PDFJS_OPTS, uid, PL } from './lib.js?v=3.14.0';

export const FAMILIES = {
  sans: { label: 'Arimo (Arial / Helvetica widths)', group: 'sans', css: 'Arimo', std: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'], ttf: ['LiberationSans-Regular', 'LiberationSans-Bold', 'LiberationSans-Italic', 'LiberationSans-BoldItalic'] },
  serif: { label: 'Tinos (Times widths)', group: 'serif', css: 'Tinos', std: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'], ttf: ['LiberationSerif-Regular', 'LiberationSerif-Bold', 'LiberationSerif-Italic', 'LiberationSerif-BoldItalic'] },
  mono: { label: 'Cousine (Courier widths)', group: 'mono', css: 'Cousine', std: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'], ttf: ['LiberationMono-Regular', 'LiberationMono-Bold', 'LiberationMono-Italic', 'LiberationMono-BoldItalic'] },
};
// Bundled families (OFL / Apache). files[i]: 0 regular, 1 bold, 2 italic, 3 bold italic (null = style not available).
// [label, fallback for missing glyph runs, file slug, faces present, menu group]
const EXTRA = {
  roboto: ['Roboto', 'sans', 'roboto'], 'open-sans': ['Open Sans', 'sans', 'open-sans'], lato: ['Lato', 'sans', 'lato'], montserrat: ['Montserrat', 'sans', 'montserrat'],
  oswald: ['Oswald (condensed)', 'sans', 'oswald', [1, 1, 0, 0]], merriweather: ['Merriweather', 'serif', 'merriweather'], 'playfair-display': ['Playfair Display', 'serif', 'playfair-display'],
  'source-code-pro': ['Source Code Pro', 'mono', 'source-code-pro'], 'patrick-hand': ['Patrick Hand (handwriting)', 'sans', 'patrick-hand', [1, 0, 0, 0], 'hand'],
  caveat: ['Caveat (handwriting)', 'sans', 'caveat', [1, 1, 0, 0], 'hand'], 'dancing-script': ['Dancing Script', 'serif', 'dancing-script', [1, 1, 0, 0], 'hand'], pacifico: ['Pacifico', 'serif', 'pacifico', [1, 0, 0, 0], 'hand'],
  // 2.8: free twins of common Office fonts (same letter widths) and close look-alikes of common document fonts
  carlito: ['Carlito (Calibri widths)', 'sans', 'carlito'], caladea: ['Caladea (Cambria widths)', 'serif', 'caladea'], gelasio: ['Gelasio (Georgia widths)', 'serif', 'gelasio'],
  inter: ['Inter', 'sans', 'inter'], 'noto-sans': ['Noto Sans', 'sans', 'noto-sans'], 'source-sans-3': ['Source Sans 3', 'sans', 'source-sans-3'], 'pt-sans': ['PT Sans', 'sans', 'pt-sans'],
  'libre-franklin': ['Libre Franklin', 'sans', 'libre-franklin'], jost: ['Jost', 'sans', 'jost'], poppins: ['Poppins', 'sans', 'poppins'], 'roboto-condensed': ['Roboto Condensed', 'sans', 'roboto-condensed'],
  'comic-neue': ['Comic Neue', 'sans', 'comic-neue'], 'eb-garamond': ['EB Garamond', 'serif', 'eb-garamond'], 'crimson-pro': ['Crimson Pro', 'serif', 'crimson-pro'], lora: ['Lora', 'serif', 'lora'],
  inconsolata: ['Inconsolata', 'mono', 'inconsolata', [1, 1, 0, 0]],
  // 2.16: free look-alikes of more fonts that PDFs commonly use (Adobe / Office / Apple defaults)
  'dejavu-sans': ['DejaVu Sans (Verdana / Tahoma style)', 'sans', 'dejavu-sans'], cabin: ['Cabin (Gill Sans style)', 'sans', 'cabin'],
  anton: ['Anton (Impact style)', 'sans', 'anton', [1, 0, 0, 0]], selawik: ['Selawik (Segoe UI style)', 'sans', 'selawik', [1, 1, 0, 0]],
  adventor: ['Adventor (Avant Garde widths, Century Gothic look)', 'sans', 'adventor-ps'], pagella: ['Pagella (Palatino widths)', 'serif', 'pagella-ps'],
  bonum: ['Bonum (Bookman widths)', 'serif', 'bonum-ps'], schola: ['Schola (Century Schoolbook widths)', 'serif', 'schola-ps'],
};
// what a look-alike stands in for, shown in the menu (the font itself is named first)
const LIKE = { 'source-sans-3': 'Myriad style', 'crimson-pro': 'Minion style', inconsolata: 'Consolas style', 'libre-franklin': 'Franklin Gothic style', jost: 'Futura style', 'comic-neue': 'Comic Sans style', montserrat: 'Gotham style', 'roboto-condensed': 'Arial Narrow style' };
for (const [k, v] of Object.entries(LIKE)) if (EXTRA[k] && !/\(/.test(EXTRA[k][0])) EXTRA[k][0] += ` (${v})`;
const STY = ['400-normal', '700-normal', '400-italic', '700-italic'];
for (const [k, [label, fallback, slug, has = [1, 1, 1, 1], group]] of Object.entries(EXTRA)) {
  FAMILIES[k] = { label, css: label.replace(/ \(.*\)$/, ''), fallback, group: group || fallback, woff: STY.map((s, i) => has[i] ? `${slug}-latin-${s}` : null) };
}
// Font menu: grouped, alphabetical inside each group (the three base families first). "Your fonts" (files you added)
// come first, with "＋ Add a font…" – picking that opens the Your fonts window instead of changing the font.
export const FONT_GROUPS = [['doc', 'This PDF’s fonts'], ['user', 'Your fonts'], ['sans', 'Sans serif'], ['serif', 'Serif'], ['mono', 'Monospaced'], ['hand', 'Handwriting & script']];
export const ADD_FONT = '__add-font';
let addFont = null;
export function setAddFont(fn) { addFont = fn; }
export function fontOptions(sel, value) {
  const fill = (v) => {
    sel.replaceChildren();
    for (const [g, label] of FONT_GROUPS) {
      const og = document.createElement('optgroup'); og.label = label;
      const ks = Object.keys(FAMILIES).filter(k => FAMILIES[k].group === g && (g !== 'doc' || k === v || S.pages.some(p => p.src === FAMILIES[k].src))) // (the open document's own fonts only).sort((a, b) => (FAMILIES[a].woff ? 1 : 0) - (FAMILIES[b].woff ? 1 : 0) || FAMILIES[a].label.localeCompare(FAMILIES[b].label));
      for (const k of ks) { const o = document.createElement('option'); o.value = k; o.textContent = FAMILIES[k].label; og.append(o); }
      if (g === 'user' && addFont) { const o = document.createElement('option'); o.value = ADD_FONT; o.textContent = '＋ Add a font…'; og.append(o); }
      if (og.children.length) sel.append(og);
    }
    sel.value = FAMILIES[v] ? v : 'sans';
    sel.dataset.prev = sel.value;
  };
  fill(value);
  // runs before the caller's own onchange (capture listeners on the target fire first) and hides this pick from it
  sel.addEventListener('change', (e) => {
    if (sel.value !== ADD_FONT) { sel.dataset.prev = sel.value; return; }
    e.stopImmediatePropagation();
    sel.value = sel.dataset.prev || 'sans';
    // (the bar may have been rebuilt meanwhile; this select's own handler still applies to the current selection)
    addFont?.({ pick: true }).then((k) => { if (!k || !FAMILIES[k]) return; fill(k); sel.dispatchEvent(new Event('change')); }).catch(() => { });
  }, true);
  return sel;
}
for (const f of Object.values(FAMILIES)) { f.has = f.woff ? f.woff.map(Boolean) : [1, 1, 1, 1]; f.name = f.css; }
// The style actually used (screen and PDF agree): bold-italic → bold → italic → regular when missing.
export function fontIndex(o) {
  const f = FAMILIES[famOf(o)];
  const want = (o.bold ? 1 : 0) + (o.italic ? 2 : 0);
  for (const i of [want, want & 1, want & 2, 0]) if (f.has[i]) return i;
  return Math.max(0, f.has.findIndex(Boolean)); // a family you added may have only, say, its bold
}
// a PDF's own font has only the faces the PDF used (usually just regular): bold or italic asked of it is set in its
// look-alike, which has them (2.41.3: else B on the whole text did nothing to such a font)
export const famOf = (o) => {
  const k = FAMILIES[o.family] ? o.family : 'sans', f = FAMILIES[k], want = (o.bold ? 1 : 0) + (o.italic ? 2 : 0);
  return want && f.doc && !f.has[want] && f.fallback && FAMILIES[f.fallback] ? f.fallback : k;
};
// the look-alike stands in for a style of the PDF's own font: its name (for the notice), else null
export const standIn = (o) => { const k = FAMILIES[o.family] ? o.family : 'sans'; const sp = o.spans?.length ? o.spans : [{ b: o.bold, i: o.italic }]; for (const z of sp) { const own = z.f && FAMILIES[z.f] ? z.f : k, g = segFace(o, z).family; if (z.f ? FAMILIES[own].doc && g !== own : g !== k) return FAMILIES[g].name; } return null; };
export function cssFont(o) { const i = fontIndex(o); return { family: FAMILIES[famOf(o)].css, weight: i & 1 ? 700 : 400, style: i & 2 ? 'italic' : 'normal' }; }
export const ASC = 0.8;        // first baseline sits ASC*size below the box top (same on screen and in the PDF)
export const LINE = 1.2;       // line height factor
// a text's line spacing in points: its own (o.lead: a paragraph keeps the spacing it had in the PDF) or the default
export const lineH = (o) => o.lead || o.size * LINE;
// a paragraph (2.40) opened for editing but not changed: it is not drawn or saved, the PDF's own text stays as it was
const LOOK = ['text', 'family', 'bold', 'italic', 'size', 'color', 'align', 'lead', 'wrapW', 'indent'];
export const lookOf = (o) => JSON.stringify(o.spans?.length ? [...LOOK.map(k => o[k] ?? null), o.spans] : LOOK.map(k => o[k] ?? null));
export const isInert = (o) => o.type === 'textedit' && !!o.para && !o.moved && !o.pinned && o.look0 === lookOf(o) && !o.flowDy;

const mctx = document.createElement('canvas').getContext('2d');
// widths remembered (2.43.6: every letter typed measured the whole text again, word by word – slow on an iPhone);
// forgotten when a font finishes loading (a width measured before it came is the stand-in's)
const MW = new Map(); let MWgen = 0;
try { document.fonts?.addEventListener('loadingdone', () => { MW.clear(); MWgen++; }); } catch { }
// is the face used here (family, weight, style) loaded? (a list kept, read again when fonts are added or finish)
let FL = null, FLat = -1;
const faceLoaded = (f) => {
  const fs = document.fonts; if (!fs) return true;
  if (!FL || FLat !== fs.size) { FL = new Set(); for (const x of fs) if (x.status === 'loaded' && !/^U\+2190/i.test(x.unicodeRange || '')) { const fam = x.family.replace(/["']/g, ''), wt = String(x.weight).replace('normal', '400').replace('bold', '700'), st = x.style === 'oblique' ? 'italic' : x.style; for (const w of / /.test(wt) ? ['400', '700'] : [wt]) FL.add(`${fam}|${w}|${st}`); } FLat = fs.size; }
  const w = String(f.weight) === 'bold' ? '700' : String(f.weight) === 'normal' ? '400' : String(f.weight);
  if (FL.has(`${f.family}|${w}|${f.style}`)) return true;
  // a family not from a font file (a system font): nothing to wait for
  for (const x of fs) if (x.family.replace(/["']/g, '') === f.family) return false;
  return true;
};
try { document.fonts?.addEventListener('loadingdone', () => { FL = null; }); } catch { }
// (o.track, 3.9.0: the space a PDF puts between letters, in sizes – after each of them, as browsers and PDFs do)
export const tracked = (o, str) => o.track ? o.track * o.size * [...str].length : 0;
export function measure(str, o) {
  const f = cssFont(o), font = `${f.style} ${f.weight} 100px "${f.family}"`, fs = document.fonts, k = font + '\u0001' + (fs?.size ?? 0) + '\u0001' + str; // (a font added since: measured again)
  let w = MW.get(k);
  if (w == null) { mctx.font = font; w = mctx.measureText(str).width; let ready = true; try { ready = fs.status !== 'loading' && faceLoaded(f); } catch { } if (ready) { if (MW.size > 20000) MW.clear(); MW.set(k, w); } } // (kept only once its font is here: a stand-in's widths are never kept)
  return w / 100 * o.size + tracked(o, str);
}
// Lines as drawn: explicit line breaks, plus word-wrap when the box has a fixed width (o.wrapW, captions).
const LL = new WeakMap(); // (the lines of a box, kept while its text, width and look stay the same – asked many times a keystroke)
export function layoutLines(o) {
  const k = (o.text || '') + '\u0001' + o.wrapW + '|' + o.indent + '|' + o.size + '|' + o.family + '|' + o.bold + '|' + o.italic + '|' + (o.track || 0) + '|' + (o.spans ? JSON.stringify(o.spans) : '') + '|' + MWgen + '|' + (document.fonts?.size ?? 0) + (document.fonts?.status === 'loading' ? 'L' : '');
  const c = LL.get(o); if (c && c.k === k) return c.v.slice();
  const v = layoutLines0(o); LL.set(o, { k, v }); return v.slice();
}
function layoutLines0(o) {
  if (o.spans) return layoutRich(o).map(l => l.segs.map(s => s.t).join(''));
  const paras = (o.text || '').split('\n');
  if (!o.wrapW) return paras;
  const out = [];
  for (const para of paras) {
    if (!para.trim()) { out.push(''); continue; }
    let line = '';
    const W = () => o.wrapW - (!out.length && o.indent ? o.indent : 0); // (a paragraph's first line can be indented)
    for (const tok of para.split(/(\s+)/)) {
      if (!tok) continue;
      const test = line + tok;
      if (line.trim() && measure(test.trimEnd(), o) > W()) { out.push(line.trimEnd()); line = tok.trimStart(); }
      else line = test;
      while (!o.cell && line.length > 1 && !/\s/.test(line.trim()) && measure(line.trim(), o) > W()) { // a single word longer than the box: break it (a space at the end does not count) – never in a table cell: there it stays whole and runs over, marked (2.43.10)
        let k = line.length - 1;
        while (k > 1 && measure(line.slice(0, k), o) > W()) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}
// (3.3.0) and its own font (f: a family) and size (z: times the box's) – a line of a PDF often mixes them
// Rich text: o.spans = [{t, b, i, c, sup, sub, f, z}] — bold, italic, colour, superscript / subscript (2.46.9) on any part of the text (descriptions; and, 2.41.2, any
// text box or edited line/paragraph); one family and size for the box. A part whose face the family lacks (a PDF's own
// font usually has no bold) is set in the family's look-alike, which has it.
export const richOf = (o) => o.spans && o.spans.length ? o.spans : [{ t: o.text || '', b: !!o.bold, i: !!o.italic, ...(o.underline ? { u: true } : {}) }];
export function segFace(o, sg) {
  const part = (sg.z || 1) * (sg.sup || sg.sub ? SCRIPT.k : 1);
  if (sg.f && FAMILIES[sg.f]) { // a part in a font of its own
    const F = FAMILIES[sg.f], base = { ...o, family: sg.f, bold: !!sg.b, italic: !!sg.i, ...(part !== 1 ? { size: o.size * part } : {}) };
    if (!F.doc) return base;
    // a font of the PDF is one face, bold or not by itself: as it is when that is what is asked, else its look-alike
    if (!!F.look?.bold === !!sg.b && !!F.look?.italic === !!sg.i) return { ...base, bold: false, italic: false };
    return { ...base, family: F.fallback && FAMILIES[F.fallback] ? F.fallback : 'sans' };
  }
  const f = FAMILIES[famOf(o)], want = (sg.b ? 1 : 0) + (sg.i ? 2 : 0);
  let family = famOf(o);
  if (want && !f.has[want] && f.fallback && FAMILIES[f.fallback]) family = f.fallback;
  return { ...o, family, bold: !!sg.b, italic: !!sg.i, ...(part !== 1 ? { size: o.size * part } : {}) };
}
// superscript / subscript: smaller, raised (or lowered) – the proportions word processors use
export const SCRIPT = { k: 0.62, up: 0.34, down: 0.14 };
export const scriptShift = (sg, size) => sg.sup ? size * SCRIPT.up : sg.sub ? -size * SCRIPT.down : 0;
const sameStyle = (a, b) => !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u && (a.c || null) === (b.c || null) && !!a.sup === !!b.sup && !!a.sub === !!b.sub && (a.f || null) === (b.f || null) && (a.z || 1) === (b.z || 1);
export function normSpans(sp) {
  const out = [];
  for (const z of sp) { if (!z.t) continue; const l = out[out.length - 1]; if (l && sameStyle(l, z)) l.t += z.t; else out.push({ t: z.t, ...(z.b ? { b: true } : {}), ...(z.i ? { i: true } : {}), ...(z.u ? { u: true } : {}), ...(z.c ? { c: z.c } : {}), ...(z.sup ? { sup: true } : z.sub ? { sub: true } : {}), ...(z.f ? { f: z.f } : {}), ...(z.z && z.z !== 1 ? { z: z.z } : {}) }); }
  return out;
}
// per-character styles ↔ spans
const charsOf = (sp) => { const a = []; for (const z of sp) for (const ch of z.t) a.push({ t: ch, b: z.b, i: z.i, u: z.u, c: z.c, sup: z.sup, sub: z.sub, f: z.f, z: z.z }); return a; };
// the text was typed over (old → new): what was kept keeps its style; what was typed takes the style of the letter before it
export function spansAfterEdit(sp, oldT, newT) {
  const A = charsOf(sp), o = [...oldT], n = [...newT];
  if (A.length !== o.length) return normSpans([{ ...(sp[0] || {}), t: newT }]);
  let p = 0; while (p < o.length && p < n.length && o[p] === n[p]) p++;
  let q = 0; while (q < o.length - p && q < n.length - p && o[o.length - 1 - q] === n[n.length - 1 - q]) q++;
  const st = (o.length - p - q > 0 ? A[p] : null) || A[p - 1] || A[p + (o.length - p - q)] || A[0] || {}; // (words typed over chosen ones take their look, 3.3.0)
  // (a space typed after a superscript – “4th ” – goes back to the line, and so does what follows it)
  let scr = !!(st.sup || st.sub);
  const mid = n.slice(p, n.length - q).map(ch => { if (/\s/.test(ch)) scr = false; return { t: ch, b: st.b, i: st.i, u: st.u, c: st.c, f: st.f, z: st.z, ...(scr ? { sup: st.sup, sub: st.sub } : {}) }; });
  return normSpans([...A.slice(0, p), ...mid, ...A.slice(o.length - q)]);
}
// the characters [a, z) replaced by words in the look of the first of them
export function spansReplaced(sp, a, z, t) {
  const A = charsOf(sp); let u = 0, st = null; const L = [], R = []; for (const c of A) { if (u < a) L.push(c); else if (u >= z) R.push(c); else st ??= c; u += c.t.length; }
  return normSpans([...L, { ...(st || L.at(-1) || {}), t }, ...R]);
}
// set a style (k: 'b' | 'i' | 'u' | 'c' | 'sup' | 'sub') on the characters [a, z) (code-unit offsets of the text, as a text box's selection)
export function styleRange(o, a, z, k, v) {
  const text = o.text || ''; const A = charsOf(o.spans?.length ? o.spans : [{ t: text, b: !!o.bold, i: !!o.italic, u: !!o.underline, c: null }]);
  const other = k === 'sup' ? 'sub' : k === 'sub' ? 'sup' : null; // (one or the other)
  let u = 0; A.forEach(ch => { const s0 = u; u += ch.t.length; if (s0 >= a && s0 < z) { ch[k] = v || undefined; if (v && other) ch[other] = undefined; if (k === 'f' && FAMILIES[v]?.doc) { ch.b = !!FAMILIES[v].look?.bold || undefined; ch.i = !!FAMILIES[v].look?.italic || undefined; } } }); // (a font of the PDF brings its own look)
  if (!o.spans?.length) A.forEach(ch => { ch.c = ch.c || undefined; });
  o.spans = normSpans(A);
  // the box's own style stays as its default; a single all-plain span in the box colour is no rich text at all
  if (o.spans.length <= 1 && !o.spans.some(x => (x.c && x.c !== o.color) || x.sup || x.sub)) { const x = o.spans[0] || {}; o.bold = !!x.b; o.italic = !!x.i; o.underline = !!x.u; if (x.f) { o.family = x.f; if (FAMILIES[x.f]?.doc) o.bold = o.italic = false; } if (x.z) o.size = +(o.size * x.z).toFixed(2); delete o.spans; }
}
// the font or size (k: 'f' | 'z') of the characters [a, z): its value, undefined for the box's own, null when they differ
export function styleValue(o, a, z, k) {
  let u = 0, got = false, v; for (const ch of charsOf(richOf(o))) { const s0 = u; u += ch.t.length; if (s0 >= a && s0 < z && ch.t.trim()) { if (!got) { got = true; v = ch[k]; } else if ((ch[k] || null) !== (v || null)) return null; } } return v;
}
// is the style on for all of [a, z)?
export function styleAll(o, a, z, k) {
  const A = charsOf(richOf(o)); let u = 0, any = false;
  for (const ch of A) { const s0 = u; u += ch.t.length; if (s0 >= a && s0 < z) { any = true; if (!ch[k]) return false; } }
  return any;
}
// Lines of segments, measured with each segment's real face (same on screen and in the PDF). As layoutLines: wrap at
// o.wrapW, the first line indented by o.indent; each line knows if a paragraph ends there (not stretched when justified).
export function layoutRich(o) {
  const toks = [];
  for (const sp of richOf(o)) for (const part of sp.t.split(/(\n|\s+)/)) if (part) toks.push({ t: part, b: !!sp.b, i: !!sp.i, u: !!sp.u, c: sp.c, sup: !!sp.sup, sub: !!sp.sub, f: sp.f, z: sp.z, nl: part === '\n' });
  const w = (t, sg) => measure(t, segFace(o, sg));
  const lines = []; let cur = [], cw = 0;
  const W = () => o.wrapW - (!lines.length && o.indent ? o.indent : 0);
  const push = (end) => {
    while (cur.length && !cur[cur.length - 1].t.trim()) { cw -= w(cur[cur.length - 1].t, cur[cur.length - 1]); cur.pop(); }
    const segs = [];
    for (const s of cur) { const l = segs[segs.length - 1]; if (l && sameStyle(l, s)) l.t += s.t; else segs.push({ t: s.t, b: s.b, i: s.i, u: s.u, c: s.c, sup: s.sup, sub: s.sub, f: s.f, z: s.z }); }
    lines.push({ segs, w: Math.max(0, cw), end }); cur = []; cw = 0;
  };
  for (const tk of toks) {
    if (tk.nl) { push(true); continue; }
    const tw = w(tk.t, tk);
    if (o.wrapW && cur.length && tk.t.trim() && cw + tw > W()) {
      // a word in two looks (4 + th, a bold part): it goes to the next line whole, not cut where the look changes
      let k = cur.length; while (k > 0 && cur[k - 1].t.trim()) k--;
      if (k > 0 && k < cur.length) { const carry = cur.splice(k); for (const c of carry) cw -= w(c.t, c); push(false); for (const c of carry) { cur.push(c); cw += w(c.t, c); } }
      else push(false);
    }
    if (!cur.length && !tk.t.trim()) continue; // no leading spaces after a wrap
    cur.push(tk); cw += tw;
  }
  push(true);
  return lines;
}
// how far each line lies below the first one: the line spacing, more above a line with clearly larger letters in it
export function lineDrops(o, R = layoutRich(o)) { const lh = lineH(o), z0 = Math.max(1, o.z0 || 1), out = []; // (z0: the largest the PDF's own text had there – its line spacing already fits it)
  let y = 0; R.forEach((l, i) => { const big = Math.max(1, ...l.segs.map(s => s.z || 1)); if (i) y += lh * (big > z0 * 1.15 ? big / z0 : 1); out.push(y); }); return out; }
export function textBoxSize(o) {
  const R = o.spans ? layoutRich(o) : null;
  const lines = R ? R.map(l => l.segs.map(s => s.t).join('')) : layoutLines(o);
  const w = o.wrapW ? o.wrapW : Math.max(o.size * 0.5, ...(R ? R.map((l, k) => l.w + (!k && o.indent ? o.indent : 0)) : lines.map(l => measure(l, o))));
  const n = Math.max(lines.length, o.minLines || 1);
  return { W: w + 1, H: o.size * (ASC + 0.25) + (R && R.length === n ? lineDrops(o, R).at(-1) : (n - 1) * lineH(o)), lines };
}

export const S = {
  sources: [],       // {id, name, bytes, pdf, count, encrypted}
  pages: [],         // {key, src, idx, rot, crop, objs:[], blank:{w,h}}
  formValues: {},    // srcId|fieldName -> value
  delAnnots: {},     // srcId|annotId -> true
  assets: new Map(), // id -> {bytes, mime, url, w, h}
  fileName: '',
  fileHandle: null,
  dirty: false,
  reading: 0,        // pages of a scan still being read (ocr.js)
  marks: {},         // header & footer, watermark (marks.js)
  bookmarks: undefined, bmEdited: false, docInfo: null, // docinfo.js
  leftOut: null,     // what a Word or Excel file had that its PDF has not (said in Save)
};

// ---------- history ----------
const undoStack = [], redoStack = [];
// (the words read from a page are replaced as a whole, never changed in place: every step holds the same ones – copied, 150 steps of a long scan filled the memory, 3.14.0)
const pageCopy = (e) => { if (!e.ocr) return structuredClone(e); const { ocr, ...rest } = e; return { ...structuredClone(rest), ocr }; };
const snap = () => ({ pages: S.pages.map(pageCopy), ...structuredClone({ formValues: S.formValues, delAnnots: S.delAnnots, marks: S.marks, bookmarks: S.bookmarks, bmEdited: S.bmEdited, docInfo: S.docInfo }) });
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
export const offChange = (fn) => listeners.delete(fn);
export function emit(kind = 'objs', detail, same) { if (!same) S.dirty = true; // (same: drawn anew, nothing changed)
  for (const f of listeners) f(kind, detail); }
const before = new WeakMap(); // (a step → was the file unchanged until then, and what Redo held)
export function checkpoint() {
  const s = snap(); before.set(s, { dirty: S.dirty, redo: redoStack.slice() }); undoStack.push(s); if (undoStack.length > 150) undoStack.shift();
  redoStack.length = 0;
}
// the last step came to nothing (3.8.1: a line opened and closed as it was): it is taken back as if it had never been – no Undo for it, Redo as before, and a file that was
// unchanged is unchanged still
export function forgetStep() { const s = undoStack.pop(); if (!s) return false; const b = before.get(s); if (b) { redoStack.push(...b.redo); if (!b.dirty) S.dirty = false; } return true; }
// what a scanned page is read from: its picture and where it lies on the page
export const pictureOf = (e) => { const o = e.objs?.find(x => x.base && x.type === 'image'); return [e.src, e.idx, e.blank?.w, e.blank?.h, o?.asset, o?.rect].join('|'); };
// the pictures that only Undo or Redo still know of (3.14.0: they stayed in memory after the document was closed)
export function historyAssets() { const ids = new Set(); for (const s of [...undoStack, ...redoStack]) for (const e of s.pages) { for (const o of e.objs || []) if (o.asset) ids.add(o.asset); if (e.look?.src) ids.add(e.look.src); if (e.look?.frame) ids.add(e.look.frame.id); } return ids; }
function restore(s) { S.pages = s.pages; S.formValues = s.formValues; S.delAnnots = s.delAnnots; S.marks = s.marks || {}; S.bookmarks = s.bookmarks; S.bmEdited = !!s.bmEdited; S.docInfo = s.docInfo || null; emit('all'); }
// words read by the app itself are no step of the user's: they stay with their page (3.14.0: any Undo took them away, and the saved scan could not be searched)
function withWords(s) { const had = new Map(S.pages.map(e => [e.key, e])); for (const e of s.pages) { const w = had.get(e.key); if (w && !e.ocr && (w.ocr ? w.ocr.auto : w.ocrTried) && pictureOf(w) === pictureOf(e)) { if (w.ocr) e.ocr = w.ocr; e.ocrTried = true; } } return s; }
// Every Undo / Redo must visibly do something: steps recorded by an action that then changed nothing (a tap that drew
// nothing, a value set to what it was) are skipped.
// (a page's properties compared in one order: a copied step holds them in another)
const sameAs = (a, b) => { const k = (x) => JSON.stringify(x, (_, v) => v instanceof Map ? ['M', [...v]] : v instanceof Set ? ['S', [...v]] : ArrayBuffer.isView(v) ? ['U', v.length] : v?.objs && v.key ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v); return k(a) === k(b); };
function step(from, to) {
  const now = snap();
  while (from.length && sameAs(withWords(from.at(-1)), now)) from.pop();
  if (!from.length) return false;
  to.push(now); restore(from.pop()); return true;
}
export function undo() { return step(undoStack, redoStack); }
export function redo() { return step(redoStack, undoStack); }
export const canUndo = () => undoStack.length > 0;
export const undoDepth = () => undoStack.length; // (for the tests)
export const canRedo = () => redoStack.length > 0;
// the document is still the file as it was opened: nothing on screen that is not in its bytes (3.13.0: signing took the opened file for the saved one, without what had been filled in)
export const asOpened = (src) => S.pages.length === src.count && S.pages.every((p, i) => p.src === src.id && p.idx === i && !p.rot && !p.crop && !p.objs.length && !p.ocr?.words?.length && !p.look)
  && !Object.keys(S.formValues).some(k => k.startsWith(src.id + '|')) && !Object.values(S.delAnnots).some(Boolean) && !Object.values(S.marks || {}).some(Boolean) && !S.bmEdited && !S.docInfo;
export function clearHistory() { undoStack.length = 0; redoStack.length = 0; }

// ---------- sources ----------
export async function addSource(bytes, name, askPassword) {
  const copy = bytes; // (3.7.0: the one copy kept; nobody writes into it – a 150 MB scan was held four times while it opened)
  let encrypted = false; // (known once src.checked is done)
  const task = pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice() });
  let usedPw = null; // kept in memory only, to unlock this copy if asked; never stored
  task.onPassword = async (update, reason) => {
    const pw = askPassword ? await askPassword(name, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD) : null;
    if (pw == null) task.destroy(); else { usedPw = pw; update(pw); }
  };
  const pdf = await task.promise;
  const src = { id: uid('s'), name, bytes: copy, pdf, count: pdf.numPages, encrypted, pw: usedPw };
  // whether the PDF writer can read it (protected? too broken to write back?): after the pages show, in slices, so
  // the app stays smooth (2.46.3: this full read came first and was most of the wait – 0.9 of 1.2 s for a 9 MB manual,
  // about 4 s on a phone). What needs the answer waits for it: sourcesChecked().
  src.checked = new Promise((res) => setTimeout(res, 0)).then(() => PL.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, parseSpeed: 150 }))
    .then((d) => { if (!d.isEncrypted && d.getPages().length < pdf.numPages) throw new Error('page list'); src.encrypted = d.isEncrypted; }) // (3.13.0: the page list too – a file that leaves out what kind of thing its pages are was opened, edited, and could not be saved)
    .catch(() => { src.encrypted = 'unparsable'; /* pdf.js may still render it; saving will say */ });
  S.sources.push(src);
  return src;
}
export const srcById = (id) => S.sources.find(s => s.id === id);
// every open file's writer check done (see addSource)
export const sourcesChecked = () => Promise.all(S.sources.map(s => s.checked).filter(Boolean));
// Swap a source's file for an unlocked (decrypted) copy: same id, so its pages, edits and form values stay attached.
export async function replaceSourceBytes(src, bytes) {
  const pdf = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice() }).promise;
  const old = src.pdf;
  Object.assign(src, { bytes: bytes.slice(), pdf, count: pdf.numPages, encrypted: false, pw: null, unlocked: true });
  resetCaches();
  try { await old.destroy(); } catch { }
}
export function newEntry(src, idx) { return { key: uid('p'), src, idx, rot: 0, crop: null, objs: [] }; }

// ---------- page metadata ----------
const metaCache = new Map();
// The file was closed (or another one opened) while one of its pages was still being drawn or read: that work just stops.
export class FileClosed extends Error { constructor() { super('That file was closed.'); this.name = 'AbortError'; this.closed = true; } }
export const unlessClosed = (other) => (e) => { if (e?.closed || e?.name === 'RenderingCancelledException' || /transport destroyed|worker was destroyed/i.test(e?.message || '')) return other; throw e; }; // (the last two: the reader's own words for a file let go meanwhile)
export async function pageMeta(entry) {
  if (!entry.src) { const [w, h] = [entry.blank.w, entry.blank.h]; return { view: [0, 0, w, h], rotate: 0, page: null }; }
  const k = entry.src + ':' + entry.idx;
  if (metaCache.has(k)) return metaCache.get(k);
  const file = srcById(entry.src); if (!file) throw new FileClosed();
  const p = (async () => {
    const page = await file.pdf.getPage(entry.idx + 1);
    return { view: page.view.slice(), rotate: page.rotate || 0, page, unit: page.userUnit > 0 ? page.userUnit : 1 }; // (unit: points in one unit of the page, large drawings)
  })();
  metaCache.set(k, p);
  return p;
}
export const effView = (entry, meta, ignoreCrop) => (!ignoreCrop && entry.crop) ? entry.crop : meta.view;
export const effRot = (entry, meta) => ((meta.rotate + entry.rot) % 360 + 360) % 360;

// Same maths as pdf.js PageViewport (which v4 does not export): maps PDF user space → CSS/canvas pixels.
export class Viewport {
  constructor({ viewBox, scale, rotation, offsetX = 0, offsetY = 0, dontFlip = false }) {
    this.viewBox = viewBox; this.scale = scale; this.rotation = rotation; this.offsetX = offsetX; this.offsetY = offsetY; this.dontFlip = dontFlip;
    const cx = (viewBox[2] + viewBox[0]) / 2, cy = (viewBox[3] + viewBox[1]) / 2;
    let a, b, c, d;
    rotation %= 360; if (rotation < 0) rotation += 360;
    switch (rotation) {
      case 180: a = -1; b = 0; c = 0; d = 1; break;
      case 90: a = 0; b = 1; c = 1; d = 0; break;
      case 270: a = 0; b = -1; c = -1; d = 0; break;
      default: a = 1; b = 0; c = 0; d = -1;
    }
    if (dontFlip) { c = -c; d = -d; }
    let ox, oy, w, h;
    if (a === 0) { ox = Math.abs(cy - viewBox[1]) * scale + offsetX; oy = Math.abs(cx - viewBox[0]) * scale + offsetY; w = (viewBox[3] - viewBox[1]) * scale; h = (viewBox[2] - viewBox[0]) * scale; }
    else { ox = Math.abs(cx - viewBox[0]) * scale + offsetX; oy = Math.abs(cy - viewBox[1]) * scale + offsetY; w = (viewBox[2] - viewBox[0]) * scale; h = (viewBox[3] - viewBox[1]) * scale; }
    this.transform = [a * scale, b * scale, c * scale, d * scale, ox - a * scale * cx - c * scale * cy, oy - b * scale * cx - d * scale * cy];
    this.width = Math.abs(w); this.height = Math.abs(h);
  }
  get rawDims() { const v = this.viewBox; return { pageWidth: v[2] - v[0], pageHeight: v[3] - v[1], pageX: v[0], pageY: v[1] }; }
  clone(o = {}) { return new Viewport({ viewBox: this.viewBox.slice(), scale: o.scale ?? this.scale, rotation: o.rotation ?? this.rotation, offsetX: o.offsetX ?? this.offsetX, offsetY: o.offsetY ?? this.offsetY, dontFlip: o.dontFlip ?? this.dontFlip }); }
  convertToViewportPoint(x, y) { const m = this.transform; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  convertToViewportRectangle(r) { const a = this.convertToViewportPoint(r[0], r[1]), b = this.convertToViewportPoint(r[2], r[3]); return [a[0], a[1], b[0], b[1]]; }
  convertToPdfPoint(x, y) { const m = this.transform, det = m[0] * m[3] - m[1] * m[2]; return [(x * m[3] - y * m[2] + m[2] * m[5] - m[4] * m[3]) / det, (-x * m[1] + y * m[0] + m[4] * m[1] - m[5] * m[0]) / det]; }
}
export function viewport(entry, meta, scale, ignoreCrop) {
  return new Viewport({ viewBox: effView(entry, meta, ignoreCrop), scale, rotation: effRot(entry, meta) });
}

// Text runs merged into lines, in user space. {str, x, y(baseline), w, size, angle, rect, fontName, family, bold, italic, items:[{str,x,w}]}
const textCache = new Map();
export function textLines(entry) {
  if (!entry.src) return Promise.resolve([]);
  const k = entry.src + ':' + entry.idx + (entry.hiddenText ? ':scan' : ''), scan = !!entry.hiddenText;
  if (textCache.has(k)) return textCache.get(k);
  const p = (async () => linesFromContent(await (await pageMeta(entry)).page.getTextContent(), scan))();
  textCache.set(k, p);
  return p;
}
// the reader gives the micro sign as a Greek mu: put back, except inside Greek words (1.7.1 – a search for µ missed it)
export const micro = (s) => s.includes('\u03bc') ? s.replace(/(?<!\p{Script=Greek})\u03bc(?!\p{Script=Greek})/gu, '\u00b5') : s;
// Right-to-left words (Arabic, Hebrew) lie on the line from right to left: the pieces of a line in the order they are read,
// the opposite of visualOrder() in shaper.js. The whole phrase is then found, copied and edited as it was typed (3.1.6).
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, FLIP = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
export const isRTL = (s) => RTL.test(s);
export function readOrder(items) {
  const P = [];
  for (const it of items) {
    if (RTL.test(it.str)) { P.push({ ...it, d: 'R' }); continue; }
    const bits = it.str.split(/(\p{N}[\p{N}.,:/]*(?<=\p{N})|[^\p{L}\p{M}\p{N}\u200c\u200d])/u).filter(Boolean), per = it.w / Math.max(1, it.str.length); let x = it.x;
    for (const t of bits) { P.push({ ...it, str: t, x, w: t.length * per, d: /\p{L}/u.test(t) ? 'L' : /\p{N}/u.test(t) ? 'D' : 'N' }); x += t.length * per; }
  }
  const latin = P.some(p => p.d === 'L'), out = [];
  for (let i = 0; i < P.length;) {
    if (P[i].d === 'L') { out.push(P[i++]); continue; }
    let end = i; while (end < P.length && P[end].d !== 'L') end++; // up to the next left-to-right word
    let a = i, b = end - 1; while (a <= b && P[a].d !== 'R') a++; while (b >= a && P[b].d !== 'R') b--;
    if (a > b) { out.push(...P.slice(i, end)); i = end; continue; }
    if (!latin || i > 0) { let k = a; while (k > i && P[k - 1].d !== 'R' && !(latin && i === 0)) k--; while (k < a && P[k].d !== 'D' && !FLIP[P[k].str]) k++; a = k; } // (a number on their left was written after them; their bracket too)
    const n = P.slice(a, b + 1); for (let j = b + 1; j < end && FLIP[P[j].str] && n.filter(p => p.str === FLIP[P[j].str]).length > n.filter(p => p.str === P[j].str).length; j++) { n.push(P[j]); b = j; }
    out.push(...P.slice(i, a), ...n.reverse().map(p => p.d === 'N' && FLIP[p.str] ? { ...p, str: FLIP[p.str] } : p), ...P.slice(b + 1, end)); i = end;
  }
  return out;
}
// A line whose first sign is in another font than the rest (3.8.3: the “<” before a number, a bullet, a box): its baseline and its kind of letters are those of most of its letters, not
// of the sign – the cover over the old words was a little too high and left their feet, and the number came up in typewriter letters
function byMost(L, styles) {
  if (L.angle !== 0 || L.items.length < 2) return; const own = L.items.filter(i => i.str.trim() && i.fontName && !i.sup && !i.sub); if (!own.length) return;
  const n = new Map(); for (const i of own) n.set(i.fontName, (n.get(i.fontName) || 0) + i.str.trim().length); if (n.size < 2) return; const [most] = [...n].sort((a, b) => b[1] - a[1])[0];
  L.fams = {}; for (const k of n.keys()) L.fams[k] = styles[k]?.fontFamily || ''; if (most === own[0].fontName) return;
  const st = styles[most] || {}, y = own.find(i => i.fontName === most)?.y; L.styleFamily = st.fontFamily || ''; L.asc = st.ascent || 0.8; L.desc = st.descent || -0.2;
  if (y != null && Math.abs(y - L.y) > 0.04) { L.y = y; const dy = own.filter(i => i.y != null).map(i => i.y - y); L.reach = [Math.min(0, ...dy), Math.max(0, ...dy)]; }
}
export const lineFam = (L, fn) => L.fams?.[fn] ?? L.styleFamily ?? '';
// A table's cells set close together (3.8.2): “0.03   wt % | Name” came out as one line wherever the gaps were under a letter and a half – and as three where the number was shorter.
// Retyped, the gaps closed up, and the words slid over the line between the columns and wiped a piece of it. Where a gap wider than a word space ends at the same
// place on three rows or more, a column starts there: each cell is a text of its own. (A list's numbers stay with their words.)
function atColumns(lines, styles = {}) {
  const G = []; for (const L of lines) { if (L.angle !== 0 || L.items.length < 3 || RTL.test(L.str)) continue; const blanks = L.items.filter((it, i) => i && i < L.items.length - 1 && !it.str.trim()).map(it => it.w);
    for (let i = 1; i < L.items.length - 1; i++) { const it = L.items[i], nx = L.items[i + 1]; if (it.str.trim() || !nx.str.trim() || nx.sup || nx.sub) continue; const gap = nx.x - it.x; if (gap < L.size * 0.75) continue;
      const others = blanks.filter((_, k) => blanks[k] !== it.w), usual = others.length ? Math.min(...others) : 0; if (usual && gap < usual * 1.8 && blanks.length > 3) continue; // (a justified line: all its gaps are wide)
      const left = L.items.slice(0, i).map(q => q.str).join('').trim(), right = L.items.slice(i + 1).map(q => q.str).join('').trim(); if (/^(?:\(?[\p{L}\d]{1,4}[.)]|[•●○▪■□–—*·-]|\d{1,2}(?:\.\d{1,2}){0,3}\.?)$/u.test(left) && /^["“‘(]?\p{Lu}\p{L}{2}/u.test(right)) continue;
      G.push({ L, i, x: nx.x, y: L.y }); } }
  if (G.length < 2) return;
  // rows that have a text starting there with another before it on the same line count too: the same column, its gap wide enough to part it already
  const own = lines.filter(L => L.angle === 0 && L.str.trim()), starts = own.filter(L => own.some(M => M !== L && Math.abs(M.y - L.y) < L.size * 0.25 && M.x + M.w < L.x && L.x - M.x - M.w < L.size * 30)), cut = new Map();
  for (const g of G) { const rows = []; for (const q of [...G, ...starts]) if (Math.abs(q.x - g.x) < 0.9 && Math.abs(q.y - g.y) < g.L.size * 24 && !rows.some(y => Math.abs(y - q.y) < 2)) rows.push(q.y); if (rows.length >= 3) { if (!cut.has(g.L)) cut.set(g.L, []); cut.get(g.L).push(g.i); } }
  for (const [L, at] of cut) { const parts = []; let from = 0; for (const i of [...at, L.items.length]) { const its = L.items.slice(from, i); while (its.length && !its.at(-1).str.trim()) its.pop(); while (its.length && !its[0].str.trim()) its.shift(); if (its.length) parts.push(its); from = i + 1; } if (parts.length < 2) continue;
    lines.splice(lines.indexOf(L), 1, ...parts.map(its => { const x = its[0].x, w = Math.max(...its.map(i => i.x + i.w)) - x, n = its.filter(i => i.sup || i.sub).length, main = its.find(i => i.size && !i.sup && !i.sub) || its[0], { scripts, ...rest } = L, st = styles[main.fontName]; return { ...rest, y: main.y ?? L.y, ...(st ? { styleFamily: st.fontFamily || '', asc: st.ascent || 0.8, desc: st.descent || -0.2 } : {}), str: its.map(i => i.str).join(''), x, w, items: its, fontName: main.fontName || L.fontName, size: main.size || L.size, eol: true, ...(n ? { scripts: n } : {}) }; })); }
}
// a sign the line's font does not have (⌀, ⌴, ộ) is written by some programs after the whole line, from another font, into the hole left for it: it belongs to that line (3.14.0).
// A line of its own, it was under the cover of the edited line and gone
function inHoles(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i], mine = m.items.filter(q => q.str.trim()); if (m.angle !== 0 || !mine.length || mine.some(q => !(q.w > 0))) continue;
    const h = lines.find(h => h !== m && h.angle === 0 && h.w > m.w && Math.abs(h.y - m.y) < m.size * 0.25 && Math.abs(h.size - m.size) < m.size * 0.3 && m.x > h.x && m.x + m.w < h.x + h.w
      && mine.every(q => !h.items.some(t => t.str.trim() && Math.min(t.x + t.w, q.x + q.w) - Math.max(t.x, q.x) > m.size * 0.12))); if (!h) continue;
    const over = (t) => mine.reduce((s, q) => s + Math.max(0, Math.min(t.x + t.w, q.x + q.w) - Math.max(t.x, q.x)), 0), its = [...h.items.filter(t => t.str.trim() || over(t) < t.w * 0.4), ...mine.map(q => ({ ...q, y: q.y ?? m.y }))].sort((a, b) => a.x - b.x), out = [];
    for (const t of its) { const l = out[out.length - 1], gap = l ? t.x - l.x - l.w : 0; if (l && gap > m.size * 0.15 && !/\s$/.test(l.str) && !/^\s/.test(t.str)) out.push({ str: ' ', x: l.x + l.w, w: gap }); out.push(t); }
    h.items = out; h.str = out.map(t => t.str).join(''); lines.splice(i, 1);
  }
}
// pdf.js text content → lines (also used by Compare for the other version's pages)
// scan: the invisible words laid over a scanned page (3.4.0). The reader places them one by one, each a hair higher or lower than the last: a
// line came apart into two or three words at a time, and a piece made shorter left a hole before the next
export function linesFromContent(tc, scan = false) {
  {
    const runs = [];
    for (const it of tc.items) {
      if (!it.str || !it.transform) continue;
      const t = it.transform;
      const size = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]);
      const angle = Math.round(Math.atan2(t[1], t[0]) * 180 / Math.PI);
      const st = tc.styles[it.fontName] || {};
      runs.push({ str: micro(it.str), x: t[4], y: t[5], w: it.width, size, angle, fontName: it.fontName, styleFamily: st.fontFamily || '', asc: st.ascent || 0.8, desc: st.descent || -0.2, eol: it.hasEOL });
    }
    // merge runs on the same baseline into lines
    const lines = [];
    const MARK_RE = /^[®™℠©*†‡§]+$/;
    for (const r of runs) {
      if (!r.str.trim() && !lines.length) continue;
      const L = lines[lines.length - 1];
      if (scan && L?.eol && L.angle === 0 && r.angle === 0 && r.str.trim() && Math.abs(L.y + (L.slope || 0) - r.y) < Math.min(L.size, r.size) * 0.14 && Math.abs(L.size - r.size) < r.size * 0.3) { const gap = r.x - (L.x + L.w), boxy = /^[0OD□☐☑✓]$/.test(L.str.trim()); if (gap > -r.size * 0.2 && gap < r.size * (boxy ? 0.4 : 1.05)) { L.eol = false; L.slope = r.y - L.y; } }
      // a "space" as wide as a column gap (tables written as one run per row): the row's cells are separate lines
      if (!r.str.trim() && r.w > r.size * 1.6) { if (L) L.eol = true; continue; }
      // a small run raised or lowered next to the line (the “th” of 4th, ® / ™ marks, a footnote mark, the 2 of H2O):
      // part of the line, marked as superscript / subscript, instead of a line of its own
      const tr = r.str.trim(), isMark = MARK_RE.test(tr);
      const dyS = L ? (r.y - L.y) / L.size : 0;
      const small = L && (isMark ? (r.size < L.size * 0.95 && r.size >= L.size * 0.2) : (r.size < L.size * 0.86 && r.size > L.size * 0.4));
      const scr = L && L.angle === 0 && r.angle === 0 && small && (!L.eol || isMark) && tr && (dyS > (isMark ? -0.08 : 0.12) && dyS < (isMark ? 0.88 : 0.6) ? 'sup' : dyS < -0.06 && dyS > -0.35 ? 'sub' : null);
      if (scr) {
        const gap = r.x - (L.x + L.w);
        if (gap > -L.size * 0.35 && gap < L.size * (isMark ? 0.85 : 0.6)) {
          L.items.push({ str: r.str, x: r.x, w: r.w, fontName: r.fontName, size: r.size, [scr]: true });
          L.str += r.str; L.w = Math.max(L.w, r.x + r.w - L.x); L.eol = isMark ? false : r.eol; L.scripts = (L.scripts || 0) + 1;
          continue;
        }
      }
      if (L && L.angle === r.angle && L.angle === 0 && Math.abs(L.y - r.y) < r.size * 0.25 && Math.abs(L.size - r.size) < r.size * 0.3 && !L.eol) {
        const gap = r.x - (L.x + L.w);
        if (gap > -r.size * 0.5 && gap < r.size * 1.6) {
          let s = r.str;
          if (gap > r.size * 0.15 && !L.str.endsWith(' ') && !s.startsWith(' ')) { L.items.push({ str: ' ', x: L.x + L.w, w: gap }); L.str += ' '; }
          L.items.push({ str: s, x: r.x, y: r.y, w: r.w, fontName: r.fontName, size: r.size });
          L.str += s; L.w = Math.max(L.w, r.x + r.w - L.x); L.eol = r.eol;
          continue;
        }
      }
      // words much larger or smaller than the ones before, on the same baseline and a word space away: the same line (3.3.0).
      // A line can mix sizes – it came apart into two texts that ran into each other when one was edited
      if (L && tr && L.angle === 0 && r.angle === 0 && !L.eol && Math.abs(L.y - r.y) < 0.35) {
        const lz = L.items.findLast(i => i.str.trim() && !i.sup && !i.sub)?.size || L.size, lo = Math.min(lz, r.size), hi = Math.max(lz, r.size), gap = r.x - (L.x + L.w);
        if (hi < lo * 1.85 && gap > -lo * 0.15 && gap < hi * 0.45 && /[\p{L}\p{N}]/u.test(L.str) && /[\p{L}\p{N}]/u.test(tr)) {
          if (gap > lo * 0.15 && !L.str.endsWith(' ') && !r.str.startsWith(' ')) { L.items.push({ str: ' ', x: L.x + L.w, w: gap }); L.str += ' '; }
          L.items.push({ str: r.str, x: r.x, y: r.y, w: r.w, fontName: r.fontName, size: r.size }); L.str += r.str; L.w = Math.max(L.w, r.x + r.w - L.x); L.eol = r.eol; continue;
        }
      }
      if (!tr) { if (L) L.eol = L.eol || r.eol; continue; }
      // the mark written before its word (a running head “Brand®” whose ® comes first): the lone small raised run
      // just before becomes this line's superscript instead of a line of its own
      const lTr = L ? L.str.trim() : '', lMark = L && MARK_RE.test(lTr);
      if (L && L.items.length === 1 && L.angle === 0 && r.angle === 0 && L.size < r.size * (lMark ? 0.95 : 0.86) && L.size >= r.size * (lMark ? 0.2 : 0.4) && !L.scripts && lTr.length <= 3 && tr.length >= 2) { // (a mark – ®, TM, 1 – before a word; not a tolerance next to an asterisk)
        const dy = (L.y - r.y) / r.size, k = dy > (lMark ? -0.08 : 0.12) && dy < (lMark ? 0.88 : 0.6) ? 'sup' : dy < -0.06 && dy > -0.35 ? 'sub' : null;
        const after = L.x - (r.x + r.w), before = r.x - (L.x + L.w);
        if (k && (after > -r.size * 0.35 && after < r.size * (lMark ? 0.85 : 0.6) || before > -r.size * 0.35 && before < r.size * 0.35)) {
          const m = { ...L.items[0], size: L.size, [k]: true }, own = { str: r.str, x: r.x, w: r.w, fontName: r.fontName, size: r.size };
          const x0 = Math.min(r.x, L.x), its = m.x < r.x ? [m, own] : [own, m];
          lines[lines.length - 1] = { str: its.map(i => i.str).join(''), x: x0, y: r.y, w: Math.max(r.x + r.w, L.x + L.w) - x0, size: r.size, angle: 0, fontName: r.fontName, styleFamily: r.styleFamily, asc: r.asc, desc: r.desc, eol: r.eol, items: its, scripts: 1 };
          continue;
        }
      }
      lines.push({ str: r.str, x: r.x, y: r.y, w: r.w, size: r.size, angle: r.angle, fontName: r.fontName, styleFamily: r.styleFamily, asc: r.asc, desc: r.desc, eol: r.eol, items: [{ str: r.str, x: r.x, y: r.y, w: r.w, fontName: r.fontName, size: r.size }] });
    }
    // post-pass: attach orphan ® / ™ / ℠ marks emitted out of stream order to the host line they sit on/beside
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i], mt = m.str.trim();
      if (m.angle !== 0 || m.items.length !== 1 || !/^[®™℠]+$/.test(mt)) continue;
      let best = null, bd = Infinity;
      for (const h of lines) {
        if (h === m || h.angle !== 0 || h.str.trim().length < 2 || m.size >= h.size * 0.98 || m.size < h.size * 0.18) continue;
        const dy = (m.y - h.y) / h.size;
        if (dy < -0.1 || dy > 0.92) continue;
        const gapEnd = m.x - (h.x + h.w), insideX = m.x >= h.x - h.size * 0.2 && m.x <= h.x + h.w + h.size * 0.85;
        if (!insideX) continue;
        const d = Math.abs(gapEnd) + Math.abs(dy - 0.35) * h.size;
        if (d < bd) { bd = d; best = h; }
      }
      if (!best) continue;
      const item = { ...m.items[0], sup: true };
      const idx = best.items.findIndex(it => it.x > m.x);
      if (idx < 0) best.items.push(item); else best.items.splice(idx, 0, item);
      best.str = best.items.map(it => it.str).join('');
      const x0 = Math.min(best.x, m.x);
      best.w = Math.max(best.x + best.w, m.x + m.w) - x0;
      best.x = x0;
      best.scripts = (best.scripts || 0) + 1;
      lines.splice(i, 1);
    }
    if (!scan) { inHoles(lines); atColumns(lines, tc.styles); for (const L of lines) byMost(L, tc.styles); }
    for (const L of lines) {
      if (L.slope && L.w > L.size * 8) { const t = Math.atan2(L.slope, L.w) * 180 / Math.PI; if (Math.abs(t) > 0.05 && Math.abs(t) < 3) L.tilt = +t.toFixed(3); }
      if (L.angle === 0 && RTL.test(L.str)) { L.order = readOrder(L.items); L.str = L.order.map(i => i.str).join(''); }
      L.str = L.str.replace(/\s+$/, '');
      const a = L.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      // sizes mixed in the line: its size is the one most of its letters have, its box as high as the largest (3.3.0)
      let top = L.size; { const own = L.items.filter(i => i.str.trim() && i.size && !i.sup && !i.sub); if (own.some(i => Math.abs(i.size - L.size) > L.size * 0.04)) { const n = new Map(); for (const i of own) n.set(i.size, (n.get(i.size) || 0) + i.str.trim().length); top = Math.max(...own.map(i => i.size)); L.size = [...n].sort((a, b) => b[1] - a[1])[0][0]; } }
      const up = top * Math.min(1, Math.max(0.6, L.asc)), dn = top * Math.min(0.4, Math.abs(L.desc || 0.2));
      if (L.reach) { const [a0, b0] = L.reach; delete L.reach; L.rect = [L.x, L.y - dn + a0, L.x + L.w, L.y + up + b0]; } // (a sign set a little lower or higher is in the line's box too)
      const pts = [L.x - s * -dn, L.y + c * -dn, L.x + c * L.w + s * dn, L.y + s * L.w - c * dn, L.x - s * up, L.y + c * up, L.x + c * L.w - s * up, L.y + s * L.w + c * up];
      L.rect ||= [Math.min(...pts.filter((_, i) => !(i % 2))), Math.min(...pts.filter((_, i) => i % 2)), Math.max(...pts.filter((_, i) => !(i % 2))), Math.max(...pts.filter((_, i) => i % 2))];
      L.id = 'L' + Math.round(L.x * 10) + '_' + Math.round(L.y * 10);
    }
    return lines;
  }
}
// Lines of a scanned / photo page from its OCR words (Searchable (OCR)), shaped like textLines() so Edit text works on
// scans: baseline, size (fitted to the words' width in Arimo), angle (snapped to 0/90/180/270), box, one item per word.
export function ocrLines(entry) {
  const W = entry.ocr?.words || []; if (!W.length) return [];
  const by = new Map(); for (const w of W) { if (!by.has(w.l)) by.set(w.l, []); by.get(w.l).push(w); }
  const out = [];
  for (const [l, ws] of by) {
    const a0 = ws[0].a, b0 = ws[0].b, ang = Math.atan2(b0[1] - a0[1], b0[0] - a0[0]) * 180 / Math.PI, snap = Math.round(ang / 90) * 90;
    if (Math.abs(ang - snap) > 4) continue;
    const angle = ((snap % 360) + 360) % 360, ux = Math.cos(angle * Math.PI / 180), uy = Math.sin(angle * Math.PI / 180);
    const along = (p) => (p[0] - a0[0]) * ux + (p[1] - a0[1]) * uy;
    ws.sort((x, y) => along(x.a) - along(y.a));
    // an icon at either end (a camera symbol before a button's words, a close ×) read as a "letter": left out – it stays
    // part of the picture, not retyped as a dash or an X (2.44.1). Out: a lone mark with no letter or digit, or one
    // unsure character, set apart from the words by a clear gap.
    const lone = (w, nb) => { const gap = along(w.a) < along(nb.a) ? along(nb.a) - along(w.b) : along(w.a) - along(nb.b); const hm = Math.max(w.h, nb.h); return !/[A-Za-z0-9]/.test(w.t) ? (gap > 0.35 * hm || (w.c ?? 100) < 60) : (w.t.length === 1 && ((w.c ?? 100) < 75 && gap > 0.6 * hm || w.h > 1.3 * nb.h && gap > 0.9 * nb.h)); }; // (an icon read as a letter: taller than the words and set apart – a list number '1' beside its line is the words' height, so it stays)
    while (ws.length > 1 && lone(ws[0], ws[1])) ws.shift();
    while (ws.length > 1 && lone(ws[ws.length - 1], ws[ws.length - 2])) ws.pop();
    const a = ws[0].a, end = ws[ws.length - 1].b, w = Math.max(1, along(end) - along(a));
    // a slightly crooked scan: the line's own slant (first word to last), kept as a tilt for a retyped line (2.46.5)
    let tilt = 0; if (ws.length > 1 && angle === 0) { const t = Math.atan2(end[1] - a[1], end[0] - a[0]) * 180 / Math.PI; if (Math.abs(t) >= 0.4 && Math.abs(t) <= 4) tilt = +t.toFixed(2); }
    const str = ws.map(x => x.t).join(' ');
    const hs = ws.map(x => x.h).sort((x, y) => x - y), hMed = hs[Math.floor(hs.length / 2)] || 10, hMax = hs[hs.length - 1] || hMed;
    // the size from the letters' height (what the words reach: descenders g j p q y, capitals and tall letters, or
    // only small letters); matching the width instead would blow a narrow font up
    const em = /[gjpqy,;]/.test(str) ? 1.0 : /[A-Z0-9bdfhklt]/.test(str) ? 0.74 : 0.54;
    const byH = hMax / em, byW = w / (measure(str, { family: 'sans', size: 1 }) || 1);
    // …nudged towards the width (up to 12 %): scans are often wider-set fonts than Arimo, which then looks small
    const size = +Math.min(200, Math.max(4, Math.max(byH, Math.min(byW, byH * 1.12)))).toFixed(1);
    const nx = -uy, ny = ux, up = hMax, dn = size * 0.22, pts = [];
    for (const x of ws) for (const p of [x.a, x.b]) pts.push([p[0] + nx * up, p[1] + ny * up], [p[0] - nx * dn, p[1] - ny * dn]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    out.push({ id: 'O' + l, str, x: a[0], y: a[1], w, size, angle, ...(tilt ? { tilt } : {}), fontName: '', styleFamily: '', asc: 0.8, desc: -0.2, eol: true, ocr: true,
      rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], items: [{ str, x: a[0], w }] });
  }
  return out;
}
// Character x-offsets inside a horizontal line (proportional by measured glyph widths per item).
export function charOffsets(L) {
  if (L._off) return L._off;
  const off = []; // off[i] = x of char i start (its right side in a right-to-left word); off[len] = end
  const fam = /mono|courier/i.test(L.styleFamily) ? 'mono' : /serif|times|roman/i.test(L.styleFamily) && !/sans/i.test(L.styleFamily) ? 'serif' : 'sans';
  let last = null;
  for (const it of L.order || L.items) {
    last = it; const total = measure(it.str, { family: fam, size: 10 }) || 1, right = it.d === 'R' ? it.x + it.w : null;
    let acc = 0;
    for (const ch of it.str) {
      const at = () => right == null ? it.x + it.w * (acc / total) : right - it.w * Math.min(1, acc / total);
      off.push(at());
      acc += measure(ch, { family: fam, size: 10 });
      for (let k = 1; k < ch.length; k++) off.push(at()); // surrogate pairs keep index parity
    }
  }
  off.push(L.order && last ? (last.d === 'R' ? last.x : last.x + last.w) : L.x + L.w);
  L._off = off;
  return off;
}
// where the characters a … b of a line lie: [[left, right], …], left to right (one piece, unless right-to-left words are in it)
export function lineSpans(L, a, b) {
  const off = charOffsets(L); b = Math.min(b, off.length - 1);
  if (!L.order) return [[off[a], off[b]]];
  const out = []; let at = 0;
  for (const it of L.order) {
    const s = Math.max(a, at), e = Math.min(b, at + it.str.length), end = it.d === 'R' ? it.x : it.x + it.w;
    if (e > s) { const p = off[s], q = e === at + it.str.length ? end : off[e]; out.push([Math.min(p, q), Math.max(p, q)]); }
    at += it.str.length;
  }
  out.sort((p, q) => p[0] - q[0]); const one = [];
  for (const r of out) { const l = one.at(-1); if (l && r[0] - l[1] < L.size * 0.5) l[1] = Math.max(l[1], r[1]); else one.push(r); }
  return one;
}

// a comment of the file deleted here: kept with the file, for a duplicated page with that copy (3.13.0)
export const delKey = (e, id) => e.src + '|' + id + (e.copy ? '~' + e.copy : '');
// Existing annotations (from the file) per page.
const annCache = new Map();
export function pageAnnots(entry) {
  if (!entry.src) return Promise.resolve([]);
  const k = entry.src + ':' + entry.idx;
  if (annCache.has(k)) return annCache.get(k);
  const p = pageMeta(entry).then(m => m.page.getAnnotations({ intent: 'display' })).catch(() => []);
  annCache.set(k, p);
  return p;
}
export async function fontInfo(entry, fontName) {
  try { const m = await pageMeta(entry); if (m.page.commonObjs.has(fontName)) return m.page.commonObjs.get(fontName); } catch { }
  return null;
}
export function resetCaches() { metaCache.clear(); textCache.clear(); annCache.clear(); }

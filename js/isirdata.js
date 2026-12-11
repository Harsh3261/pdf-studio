// ISIR balloons that survive Save + reopen (2.36.1). On save the balloons are drawn into the page (every PDF viewer
// shows and prints them) inside an optional-content group, and their data — number / label, spec, measured values,
// look, place — plus the ISIR header go into one small stream the catalog points to (/PDFStudioData). Opening such
// a file brings the balloons back as live, editable balloons, hides the drawn copies (that group) while they are
// live here, and the next save replaces the drawn copies instead of stacking a second set. Nothing leaves the device.
import { PL } from './lib.js?v=2.45.4';
import { S, emit } from './state.js?v=2.45.4';
import { uid } from './lib.js?v=2.45.4';

export const OCG_NAME = 'PDF Studio ISIR balloons';
export const PROP = 'PSBalloons';
const enc = new TextEncoder(), dec = new TextDecoder();
const latin = (u8, a, b) => { let s = ''; for (let i = a; i < b; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(b, i + 0x8000))); return s; };
function allIndexOf(u8, needle) {
  const n = enc.encode(needle), out = [];
  outer: for (let i = 0; i <= u8.length - n.length; i++) { if (u8[i] !== n[0]) continue; for (let k = 1; k < n.length; k++) if (u8[i + k] !== n[k]) continue outer; out.push(i); }
  return out;
}
// the data in a file's bytes (the last copy wins, as in an updated file) → object or null
export async function readData(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const hits = allIndexOf(u8, 'PDFStudioData').reverse();
  for (const at of hits) {
    try {
      const a0 = Math.max(0, at - 300), head = latin(u8, a0, Math.min(u8.length, at + 400)), k = at - a0;
      if (!/\/Type\s*\/$/.test(head.slice(Math.max(0, k - 12), k))) continue; // the stream's own dictionary, not the catalog's pointer
      const open = head.lastIndexOf('<<', k), st = head.indexOf('stream', k); if (open < 0 || st < 0) continue;
      const dict = head.slice(open, st);
      const len = +(/\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict)?.[1] || 0); if (!len) continue;
      let s0 = a0 + st + 6; if (u8[s0] === 13) s0++; if (u8[s0] === 10) s0++;
      let raw = u8.subarray(s0, s0 + len);
      if (/FlateDecode/.test(dict)) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      const d = JSON.parse(dec.decode(raw));
      if (d && d.v === 1 && Array.isArray(d.pages)) return d;
    } catch { }
  }
  return null;
}
// a just-opened source: its saved balloons come back as live objects on its pages
export function restore(src, entries, data) {
  let n = 0;
  for (const pg of data.pages) {
    const e = entries.find(x => x.src === src.id && x.idx === pg.i); if (!e) continue;
    for (const o of pg.objs || []) { if (o?.type !== 'marker' || !o.balloon) continue; e.objs.push({ ...o, id: uid() }); n++; }
  }
  if (n) { src.balloonsLive = true; if (data.isir && !S.isir) S.isir = data.isir; }
  return n;
}
// pdf.js: render this source's pages with the drawn balloons hidden (they are live objects now)
export async function ocConfig(src) {
  if (!src?.balloonsLive) return null;
  if (!src.ocCfg) src.ocCfg = (async () => {
    const cfg = await src.pdf.getOptionalContentConfig();
    for (const [id, g] of Object.entries(cfg.getGroups() || {})) if (g?.name === OCG_NAME) cfg.setVisibility(id, false);
    return cfg;
  })().catch(() => null);
  return src.ocCfg;
}

// ---------- save ----------
const { PDFName, PDFString, PDFArray, PDFDict, PDFRawStream } = PL;
const N = (s) => PDFName.of(s);
// remove the balloons drawn by an earlier save from a page's content (they are drawn again from the live ones)
export function stripOld(doc, page) {
  const ctx = doc.context, c = page.node.Contents?.() ?? page.node.get(N('Contents'));
  const refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
  let changed = 0;
  for (const ref of refs) {
    const st = ctx.lookup(ref); if (!(st instanceof PDFRawStream)) continue;
    let bytes; try { bytes = PL.decodePDFRawStream(st).decode(); } catch { continue; }
    const s = latin(bytes, 0, bytes.length); if (!s.includes('/' + PROP)) continue;
    const t = s.replace(new RegExp('/OC\\s*/' + PROP + '\\s*BDC[\\s\\S]*?EMC', 'g'), '');
    if (t === s) continue;
    const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i) & 255;
    const ns = ctx.flateStream(u);
    if (ref instanceof PL.PDFRef) ctx.assign(ref, ns); else page.node.set(N('Contents'), ctx.register(ns));
    changed++;
  }
  return changed;
}
// the group the drawn balloons belong to (one per file), registered in the catalog's optional-content list
export function ensureOCG(doc, state) {
  if (state.ocg) return state.ocg;
  const ctx = doc.context, cat = doc.catalog;
  const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(OCG_NAME) }));
  let ocp = cat.lookup(N('OCProperties'));
  if (!(ocp instanceof PDFDict)) { ocp = ctx.obj({ OCGs: [], D: { Order: [], ON: [] } }); cat.set(N('OCProperties'), ocp); }
  // an earlier save's group is dropped (its drawing is stripped)
  const keep = (arr) => { if (!(arr instanceof PDFArray)) return; for (let i = arr.size() - 1; i >= 0; i--) { const g = ctx.lookup(arr.get(i)); if (g instanceof PDFDict && g.lookup(N('Name'))?.decodeText?.() === OCG_NAME) arr.remove(i); } };
  const ocgs = ocp.lookup(N('OCGs')); keep(ocgs); (ocgs instanceof PDFArray ? ocgs : (ocp.set(N('OCGs'), ctx.obj([])), ocp.lookup(N('OCGs')))).push(ocg);
  let D = ocp.lookup(N('D')); if (!(D instanceof PDFDict)) { D = ctx.obj({}); ocp.set(N('D'), D); }
  for (const k of ['ON', 'Order']) { let a = D.lookup(N(k)); if (!(a instanceof PDFArray)) { a = ctx.obj([]); D.set(N(k), a); } keep(a); a.push(ocg); }
  keep(D.lookup(N('OFF')));
  state.ocg = ocg;
  return ocg;
}
export function pageProp(doc, page, ocg) {
  const ctx = doc.context, res = page.node.Resources();
  let props = res.lookup(N('Properties')); if (!(props instanceof PDFDict)) { props = ctx.obj({}); res.set(N('Properties'), props); }
  props.set(N(PROP), ocg);
}
export function writeData(doc, pages) {
  const ctx = doc.context, cat = doc.catalog;
  // the earlier save's data goes for good (a writer keeps objects nothing points to: it would come back)
  const old = cat.get(N('PDFStudioData')); if (old instanceof PL.PDFRef) ctx.delete(old);
  cat.delete(N('PDFStudioData'));
  if (!pages.length) return;
  const json = JSON.stringify({ v: 1, app: 'PDF Studio', isir: S.isir || null, pages });
  const st = ctx.flateStream(enc.encode(json), { Type: 'PDFStudioData' });
  cat.set(N('PDFStudioData'), ctx.register(st));
}
export function clean(o) { const { id, ...rest } = o; return structuredClone(rest); }
void emit;

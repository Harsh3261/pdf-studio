// Redacted words must be nowhere in the saved file: not under the box, nor in comments’ pop-up windows and answers, accessibility
// tags, shared or unused drawings, form values, XFA, private data, title, XMP or bookmarks. files/redact/*.pdf (redactleak-fixture.py)
// each hide the word in one more place. Then: ordinary PDFs keep their pages as text (no needless pictures), with random words
// marked; and the last check (survives) tells a page with the word from one without. node tests/redactleak.mjs [base]
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/', SECRET = 'SECRET4471', HERE = new URL('.', import.meta.url), DIR = new URL('files/redact/', HERE);
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function everything(bytes) { // every object and decoded stream of the file, strings as text
  const d = await PL.PDFDocument.load(bytes, { updateMetadata: false }); let t = '';
  const walk = (x) => { if (x instanceof PL.PDFHexString || x instanceof PL.PDFString) { try { t += x.decodeText() + '\n'; } catch { } } else if (x instanceof PL.PDFArray) x.asArray().forEach(walk); else if (x instanceof PL.PDFDict) x.values().forEach(walk); };
  const info = d.context.trailerInfo.Info; walk(info instanceof PL.PDFRef ? d.context.lookup(info) : info);
  for (const [, o] of d.context.enumerateIndirectObjects()) { walk(o instanceof PL.PDFStream ? o.dict : o);
    if (o instanceof PL.PDFRawStream) { try { const s = Buffer.from(PL.decodePDFRawStream(o).decode()).toString('latin1'); t += s + '\n' + s.replace(/<([0-9a-fA-F]+)>/g, (_, h) => Buffer.from(h, 'hex').toString('latin1').replace(/\0/g, '')) + '\n'; } catch { } } }
  return t;
}
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
const open = async (path) => { const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', path); await p.waitForFunction(() => window.__pdfstudio?.S.pages.length > 0, null, { timeout: 30000 }); await p.waitForTimeout(300); return p; };
const build = (p) => p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c); return { b: btoa(t), w: o.warnings }; });
// the saved page as drawn: how black the marked place is, and how much is drawn at the line that must stay (a page turned into a picture came out blank once)
const ink = (p, b64) => p.evaluate(async ([b64]) => { const u = performance.getEntriesByType('resource').map(r => r.name).find(n => /js\/lib\.js/.test(n)), { pdfjsLib, PDFJS_OPTS } = await import(u), d = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) }).promise, q = await d.getPage(1), vp = q.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await q.render({ canvasContext: g, viewport: vp }).promise;
  const dark = (r) => { const v = vp.convertToViewportRectangle(r), x = Math.max(0, Math.round(Math.min(v[0], v[2]))), y = Math.max(0, Math.round(Math.min(v[1], v[3]))), w = Math.round(Math.abs(v[2] - v[0])), h = Math.round(Math.abs(v[3] - v[1])), D = g.getImageData(x, y, w, h).data; let n = 0; for (let i = 0; i < D.length; i += 4) if (D[i] < 128) n++; return [n, w * h]; }; const a = dark([64, 684, 396, 721]), k = dark([60, 290, 250, 320]); await d.destroy(); return { box: a[0] / a[1], rest: k[0] }; }, [b64]);
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.pdf')).sort(); ok(files.length >= 28, `${files.length} files to try`);
for (const f of files) {
  const path = new URL(f, DIR).pathname, src = await everything(fs.readFileSync(path)); if (!src.replace(/\s/g, '').includes(SECRET) && !/24_|32_/.test(f)) ok(false, `${f}: the check does not find the word before redaction (control)`);
  const p = await open(path); await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.push({ id: 'z', type: 'redact', rect: [60, 680, 400, 725] }));
  const r = await build(p), look = await ink(p, r.b), was = await ink(p, fs.readFileSync(path).toString('base64')), t = (await everything(Buffer.from(r.b, 'base64'))).replace(/[\s()]/g, ''); await p.close();
  ok(!/SECRET|4471/.test(t), `${f}: nowhere in the saved file`);
  ok(look.box > 0.97 && look.rest >= was.rest * 0.7, `${f}: a black box, and the rest of the page still there (${look.rest} dark points, ${was.rest} before)`);
  if (/06_|14_/.test(f)) ok(r.w.some(x => /properties/.test(x)), `${f}: the title’s blacking out is told`);
  if (f.startsWith('31_')) ok(/LETTERHEAD/.test(t) && !r.w.some(x => /picture/.test(x)), 'a letterhead the page still draws is kept, the page stays text');
}
for (const f of [['../samples/sample-text.pdf'], ['mixed-fonts.pdf'], ['../samples/sample-form.pdf']].flat()) { // ordinary pages stay text
  const p = await open(new URL(f, HERE).pathname);
  const n = await p.evaluate(async (v) => { const { S } = window.__pdfstudio, RC = await import(v), e = S.pages[0], src = S.sources.find(x => x.id === e.src), it = await RC.pageItems(src.pdf, 0); window.__it = it; let n = 0;
    for (let k = 0; k < it.length && n < 8; k += Math.max(1, Math.floor(it.length / 8))) { const t = it[k]; if (t.w < 20) continue; e.objs.push({ id: 'm' + n++, type: 'redact', rect: [t.x + t.w * 0.3, t.y - 2, t.x + t.w * 0.55, t.y + t.h * 0.9] }); } return n; }, await p.evaluate(() => { const u = performance.getEntriesByType('resource').map(r => r.name).find(n => /js\/save\.js/.test(n)); return u.replace('save.js', 'redactclean.js'); }));
  const r = await build(p); ok(n > 2 && !r.w.some(x => /picture/.test(x)) && r.w.some(x => /still real text/.test(x)), `${f}: ${n} marks across words, the page stays text (${r.w.filter(x => /picture/.test(x)).join('') || 'no pictures'})`); await p.close();
}
{ // the last check itself
  const p = await open(new URL('00_plain.pdf', DIR).pathname), r = await p.evaluate(async () => { const u = performance.getEntriesByType('resource').map(r => r.name).find(n => /js\/save\.js/.test(n)).replace('save.js', 'redactclean.js'), RC = await import(u), it = await RC.pageItems(window.__pdfstudio.S.sources[0].pdf, 0), m = [[60, 680, 400, 725]]; return [RC.survives(it, it, m), RC.survives(it, it.filter(t => !/SECRET/.test(t.s)), m)]; });
  ok(r[0] === true && r[1] === false, 'the check after saving sees a word left under a mark, and passes a clean page'); await p.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);

// 3.13.1: Word, Excel and copied text of a PDF with links, highlights and other notes that are not text boxes (3.13.0 stopped with "t?.trim is not a function").
// node tests/exportnotes.mjs [baseurl]
import { createRequire } from 'module'; import path from 'path'; import { fileURLToPath } from 'url';
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), require = createRequire(R + '/'); let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.resolve(R, '../../deps/node_modules/playwright'))); }
const URL0 = process.argv[2] || 'http://localhost:8080/', b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}); let bad = 0, n = 0; const ok = (c, m) => { n++; if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); await p.goto(URL0); await p.waitForFunction(() => window.__pdfstudio?.S);
const r = await p.evaluate(async () => {
  const A = window.__pdfstudio, M = (k) => import(new URL('js/' + k + '.js?v=' + A.version, document.baseURI).href), { PL } = await M('lib'), out = {};
  for (const kind of ['Link', 'Highlight', 'Text', 'Square', 'Ink', 'Stamp', 'FreeText']) {
    const d = await PL.PDFDocument.create(), pg = d.addPage([400, 300]), f = await d.embedFont('Helvetica'); pg.drawText('Bore 25.013 checked', { x: 40, y: 200, size: 12, font: f }); pg.drawText('Rod 18.250 checked', { x: 40, y: 180, size: 12, font: f });
    const o = { Type: 'Annot', Subtype: kind, Rect: [40, 90, 200, 120], F: 4 }; if (kind === 'Link') o.A = { Type: 'Action', S: 'URI', URI: PL.PDFString.of('https://example.com/') }; else o.Contents = PL.PDFString.of('typed note'); if (kind === 'Highlight') o.QuadPoints = [40, 120, 200, 120, 40, 90, 200, 90]; if (kind === 'Ink') o.InkList = [[50, 100, 90, 110]]; if (kind === 'FreeText') o.DA = PL.PDFString.of('/Helv 12 Tf 0 g');
    pg.node.set(PL.PDFName.of('Annots'), d.context.obj([d.context.register(d.context.obj(o))])); const u = await d.save(), W = await M('word'), X = await M('toexcel'), B = await M('basics'), t = {};
    for (const [k, g] of [['word', () => W.pdfToDocx(u.slice())], ['excel', () => X.pdfToXlsx(u.slice())], ['text', () => B.documentText(u.slice(), [0])]]) try { const v = await g(); t[k] = k === 'text' ? String(Array.isArray(v) ? v.join('\n') : v).replace(/\s+/g, ' ').slice(0, 80) : (v.blob || v).size > 1000; } catch (e) { t[k] = 'stopped: ' + e.message; }
    out[kind] = t;
  } return out;
});
for (const [k, t] of Object.entries(r)) { ok(t.word === true, `${k}: Word is made (${t.word})`); ok(t.excel === true, `${k}: Excel is made (${t.excel})`); ok(/25\.013/.test(t.text) && /18\.250/.test(t.text) && (k !== 'FreeText' || /typed note/.test(t.text)), `${k}: text is copied (${t.text})`); }
await b.close(); console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);

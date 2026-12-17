// 2.48.0, from the stress test: (1) a signature drawn in blue made bolder stays blue (the thickness slider redrew
// it in black); (2) the Merge PDFs tile opens a chooser for several files and opens them as one document in the page
// organizer; (3) the redaction note before saving no longer says the pages become pictures. node tests/fixes2480b.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2480b'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `
from reportlab.pdfgen import canvas
for n, k in (('a', 2), ('b', 3)):
    c = canvas.Canvas('${OUT}/%s.pdf' % n)
    for i in range(k): c.drawString(72, 700, '%s page %d secret' % (n, i + 1)); c.showPage()
    c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
// (2) merge tile
await p.click('.tile[data-tile="merge"]'); await p.waitForSelector('#sheet[data-kind="merge"]'); // (a sheet to order the files in, since 1.6)
const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), p.click('[data-merge="add"]')]);
if (fc) await fc.setFiles([`${OUT}/a.pdf`, `${OUT}/b.pdf`]); await p.waitForTimeout(500); await p.click('#sheet .save-actions .primary');
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 5, null, { timeout: 15000 }).catch(() => { }); await p.waitForTimeout(600);
ok(fc && fc.isMultiple() && await p.evaluate(() => window.__pdfstudio.S.pages.length) === 5 && await p.evaluate(() => document.querySelector('#sheet:not([hidden])')?.dataset.kind) === 'organizer', 'Merge PDFs: a chooser for several files; both open as one document (5 pages) in the organizer');
await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(300);
// (1) a blue signature made bolder
const v = await p.evaluate(() => window.__pdfstudio.version);
const id = await p.evaluate(async (v) => {
  const App = await import(`./js/app.js?v=${v}`), Tools = await import(`./js/tools.js?v=${v}`), { S, setTool } = window.__pdfstudio;
  const c = document.createElement('canvas'); c.width = 600; c.height = 200; const g = c.getContext('2d');
  g.lineWidth = 4; g.lineCap = 'round'; g.strokeStyle = '#1d4ed8'; g.beginPath(); g.moveTo(40, 150); g.bezierCurveTo(120, 20, 180, 190, 260, 80); g.bezierCurveTo(320, 10, 380, 170, 560, 60); g.stroke();
  const blob = await new Promise(r => c.toBlob(r, 'image/png')); const a = await App.fileToAsset(new File([blob], 's.png', { type: 'image/png' }));
  const e = S.pages[0], o = { id: 'sigB', type: 'image', asset: a.id, rot: 0, rect: [100, 500, 400, 600], sig: 'sign' };
  e.objs.push(o); setTool('select'); Tools.select(e.key, o.id); App.renderProps?.(); window.__pdfstudio.state?.emit?.('objs', e.key); return a.id;
}, v);
await p.waitForTimeout(400);
await p.evaluate(() => { const r = [...document.querySelectorAll('#propbar input[type=range]')].find(x => x.max === '3'); r.value = '3'; r.dispatchEvent(new Event('input', { bubbles: true })); });
await p.waitForFunction(() => { const { S } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === 'sigB')?.inkWeight === 3; }, null, { timeout: 8000 }).catch(() => { });
const st = await p.evaluate(async () => { const { S } = window.__pdfstudio; const o = S.pages[0].objs.find(o => o.id === 'sigB'); const a = S.assets.get(o.asset); const img = new Image(); img.src = a.url; await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let r = 0, gg = 0, bb = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; } return { w: o.inkWeight, rgb: [r / n, gg / n, bb / n].map(Math.round), changed: o.asset !== o.inkBase && !!o.inkBase }; });
ok(st.w === 3 && st.changed && st.rgb[2] > 150 && st.rgb[0] < 90, `a blue signature made bolder (+3) stays blue (${JSON.stringify(st.rgb)})`);
// (3) the redaction note
await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[1].objs.push({ id: 'rd', type: 'redact', rect: [70, 695, 200, 712] }); });
await p.click('#btnSave'); await p.waitForTimeout(800);
const note = await p.evaluate(() => (document.querySelector('#sheet:not([hidden])')?.textContent || '') + ' ' + (document.querySelector('#modal:not([hidden])')?.textContent || ''));
ok(!/become images|converted to images/.test(note) && /stays real text/.test(note), `the note before saving says what really happens (“${(note.match(/[^.]*redaction mark[^.]*\./) || note.match(/[^.]*taken out of the file[^.]*\./) || [''])[0].trim().slice(0, 110)}”)`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2480b: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

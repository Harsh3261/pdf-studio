// 2.41.4: a balloon on a scanned drawing (no text layer) reads the dimension it is on from the picture itself (OCR on
// this device): sideways dimensions, a callout label (pass / fail), a rating with a thousands comma and its unit, a
// reference dimension; the sheet says it was read from the scan; “Pick the text on the drawing”: a box dragged over
// exactly what to read (a whole note line, a sideways dimension) fills the balloon.
// node tests/scandim.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/scandim'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./scandim-fixture.py', import.meta.url).pathname, `${OUT}/scan.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/scan.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(1500);
const read = (x, y) => p.evaluate(async ([x, y]) => { const I = await import('./js/isir.js?v=' + window.__pdfstudio.version); const d = await I.readDimension(window.__pdfstudio.S.pages[0], x, y); return d && { text: d.text, scan: d.scan, ...d.spec }; }, [x, y]);
let d = await read(212, 400);
ok(d?.scan && d.kind === 'tol' && d.nom === '41.375' && +d.plus === 0.06, `a dimension written sideways: 41.375 +.060 (${JSON.stringify(d)})`);
d = await read(318, 604);
ok(d?.kind === 'attr' && /FRONT BUSHING/.test(d.desc), `a callout label: “FRONT BUSHING”, pass / fail (${JSON.stringify(d)})`);
d = await read(318, 424);
ok(!d || (d.nom === '4500' && d.unit === 'psi'), `a balloon at the start of a long rating line: read as 4500 psi, or left for “Pick the text” – never a cut-off reading (${JSON.stringify(d)})`);
d = await read(318, 254);
ok(d?.kind === 'ref' && d.nom === '4.18', `a reference dimension: (4.18) (${JSON.stringify(d)})`);
d = await read(560, 700);
ok(!d, `nothing written there: nothing filled in (${JSON.stringify(d)})`);
// Pick the text on the drawing: a box dragged over exactly what to read
const pt = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [x, y]);
await p.evaluate(() => { const { S, V } = window.__pdfstudio; V.scroller.scrollTop = V.views.get(S.pages[0].key).el.offsetTop + 120; });
await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(300);
const [bx, by] = await pt(560, 520); await p.mouse.click(bx, by); await p.waitForSelector('#sheet[data-kind="balloon"]'); await p.waitForTimeout(400);
const pickBox = async (x0, y0, x1, y1) => {
  await p.click('#sheet [data-act="balloon-pick"]'); await p.waitForSelector('.pick-cover');
  const a = await pt(x0, y1), z = await pt(x1, y0); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move((a[0] + z[0]) / 2, (a[1] + z[1]) / 2, { steps: 4 }); await p.mouse.move(...z, { steps: 4 }); await p.mouse.up();
  await p.waitForSelector('.pick-cover', { state: 'detached', timeout: 60000 }); await p.waitForSelector('#sheet[data-kind="balloon"]'); await p.waitForTimeout(300);
  return p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon); return { ...o.spec, from: o.fromDrawing, hint: document.querySelector('#sheet [data-isir="from-drawing"]')?.textContent || '' }; });
};
d = await pickBox(325, 414, 560, 434);
ok(d.nom === '4500' && d.unit === 'psi' && /PRESSURE/.test(d.desc) && /scan/.test(d.hint), `Pick the text: a box over the whole rating line → MAX SUPPLY PRESSURE 4500 psi, marked read from the scan (${JSON.stringify(d)})`);
d = await pickBox(192, 292, 214, 482);
ok(d.nom === '41.375' && +d.plus === 0.06, `Pick the text: a box over the sideways dimension → 41.375 +.060 (${d.nom} +${d.plus})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`scandim: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

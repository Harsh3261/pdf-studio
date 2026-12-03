// ISIR prefill fixes (2.36.1). node tests/isirfix.mjs [base]
// Limits written a/b, spaced, stacked one over the other, or one glyph at a time are min / max (never "4.5 ±0");
// a value in a non-length unit (3000 PSI, 50 bar, 45 Nm, 58-62 HRC) keeps its number and unit; a dimension with no
// tolerance written is not judged (it was judged against "exactly the nominal", turning good parts into FAILs);
// the limits keep the drawing's decimals (4.500, not 4.5) on screen and in the Excel export.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/isirfixtest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r0 = spawnSync('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
pdfmetrics.registerFont(TTFont('DV','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
c=canvas.Canvas('${OUT}/dims.pdf',pagesize=(792,612)); c.setFont('DV',10)
c.drawString(100,500,'Ø4.500/4.505'); c.drawString(100,450,'Ø4.500 / 4.505')
c.drawString(100,400,'Ø'); c.drawString(108,406,'4.505'); c.drawString(108,394,'4.500')
c.drawString(100,350,'3000 PSI'); c.drawString(100,300,'TEST PRESSURE 3000 PSI')
x=100
for ch in 'Ø4.500/4.505': c.drawString(x,250,ch); x+=c.stringWidth(ch,'DV',10)
c.drawString(100,150,'Ø2.248/2.250'); c.drawString(300,500,'125.00 ±0.10'); c.drawString(300,450,'M12 x 1.75')
c.drawString(300,400,'50 bar'); c.drawString(300,300,'45 Nm'); c.drawString(300,250,'58-62 HRC'); c.drawString(300,200,'25 +0.1/0'); c.drawString(300,150,'Ø30'); c.drawString(500,500,'Chrome 0.025 min'); c.drawString(500,450,'Ra 3.2 MAX')
c.save()`], { encoding: 'utf8' });
if (r0.status) { console.log(r0.stderr); process.exit(1); }
const CASES = [
  ['inline a/b', 125, 503, { kind: 'minmax', min: '4.500', max: '4.505' }],
  ['spaced a / b', 125, 453, { kind: 'minmax', min: '4.500', max: '4.505' }],
  ['stacked 4.505 over 4.500', 115, 400, { kind: 'minmax', min: '4.500', max: '4.505' }],
  ['3000 PSI', 115, 353, { kind: 'tol', nom: '3000', unit: 'PSI' }],
  ['TEST PRESSURE 3000 PSI', 190, 303, { kind: 'tol', nom: '3000', unit: 'PSI' }],
  ['one glyph at a time', 125, 253, { kind: 'minmax', min: '4.500', max: '4.505' }],
  ['Ø2.248/2.250', 125, 153, { kind: 'minmax', min: '2.248', max: '2.250' }],
  ['125.00 ±0.10', 320, 503, { kind: 'tol', nom: '125.00', plus: '0.10' }],
  ['M12 x 1.75', 320, 453, { kind: 'attr' }],
  ['50 bar', 310, 403, { kind: 'tol', nom: '50', unit: 'bar' }],
  ['45 Nm', 305, 303, { kind: 'tol', nom: '45', unit: 'Nm' }],
  ['58-62 HRC', 310, 253, { kind: 'minmax', min: '58', max: '62', unit: 'HRC' }],
  ['25 +0.1/0', 305, 203, { kind: 'tol', nom: '25', plus: '0.1', minus: '0' }],
  ['Ø30 (general tolerance)', 305, 153, { kind: 'tol', nom: '30', plus: '' }],
  ['Chrome 0.025 min', 560, 503, { kind: 'minmax', min: '0.025', max: '', desc: '0.025 min' }],
  ['Ra 3.2 MAX', 525, 453, { kind: 'minmax', min: '', max: '3.2', unit: 'µm' }],
];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/dims.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0); await p.waitForTimeout(500);
const got = await p.evaluate(async (cases) => { const I = await import('./js/isir.js?v=' + window.__pdfstudio.version); const e = window.__pdfstudio.S.pages[0]; const out = []; for (const [, x, y] of cases) out.push((await I.readDimension(e, x, y))?.spec || null); return out; }, CASES);
CASES.forEach(([what, , , want], i) => { const g = got[i] || {}; ok(Object.entries(want).every(([k, v]) => String(g[k] ?? '') === v), `${what} → ${JSON.stringify(g)}`); });
const j = await p.evaluate(async () => {
  const I = await import('./js/isir.js?v=' + window.__pdfstudio.version);
  const mm = { kind: 'minmax', min: '4.500', max: '4.505' }, gen = { kind: 'tol', nom: '30', plus: '', minus: '' }, t = { kind: 'tol', nom: '4.500', plus: '0.005', minus: '' };
  const L = I.limits(t);
  return { pass: I.judge(mm, '4.502'), genJudge: I.judge(gen, '30.02'), lo: I.fmtL(L.lo, L), hi: I.fmtL(L.hi, L), mmLo: I.fmtL(I.limits(mm).lo, I.limits(mm)) };
});
ok(j.pass === 'pass', `4.502 against 4.500 / 4.505: ${j.pass}`);
ok(j.genJudge === null, `a dimension with no tolerance typed is not judged (${j.genJudge})`);
ok(j.lo === '4.495' && j.hi === '4.505' && j.mmLo === '4.500', `limits keep the drawing's decimals: 4.500 ± 0.005 → ${j.lo} to ${j.hi}; min ${j.mmLo}`);
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
const fl = results.filter(x => !x).length; console.log(`\nisirfix: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

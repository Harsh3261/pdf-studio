// 2.46.9: balloons on a drawing with dual dimensions (mm over inches in brackets, as on catalogue drawings): the
// balloon reads the dimension – “40.00 min” – with the bracketed inch value kept as a note, not “(1.575)” read as the
// dimension in mm; tapped just after a dimension, its own line wins over a closer-looking number under it.
// node tests/fixes2469e.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2469e'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/d.pdf', pagesize=(612, 792)); c.setFont('Helvetica', 7)
def ctr(x, y, t): c.drawCentredString(x, y, t)
ctr(246, 682, '40.00 min'); ctr(247, 674, '(1.575)')
ctr(223, 662, '25.00 min'); ctr(224, 654, '(0.984)')
ctr(180, 620, '12.70'); ctr(180, 612, '(0.500)')
c.line(150, 685, 340, 685); c.line(150, 665, 300, 665)
c.drawString(400, 620, 'Thread 1.250 inch'); c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/d.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
const r = await p.evaluate(async () => { const { S, state } = window.__pdfstudio; const e = S.pages[0]; const I = await import('./js/isir.js?v=' + window.__pdfstudio.version);
  const L = await state.textLines(e); const at = async (t, dx = 8) => { const l = L.find(x => x.str === t); return (await I.readDimension(e, l.rect[2] + dx, (l.rect[1] + l.rect[3]) / 2)); };
  const o = {}; for (const t of ['40.00 min', '25.00 min', '12.70', '(1.575)']) { const d = await at(t); o[t] = d && { desc: d.spec?.desc, kind: d.spec?.kind, nom: d.spec?.nom, min: d.spec?.min ?? d.spec?.lo }; }
  return o; });
ok(r['40.00 min']?.desc === '40.00 min (1.575)' && r['40.00 min'].kind === 'minmax', `“40.00 min” over “(1.575)”: the minimum, inches as a note (${JSON.stringify(r['40.00 min'])})`);
ok(r['25.00 min']?.desc === '25.00 min (0.984)', `tapped after “25.00 min”: its own line, not the bracketed number under the line above (${JSON.stringify(r['25.00 min'])})`);
ok(r['12.70']?.desc === '12.70 (0.500)' && r['12.70'].nom === '12.70', `a plain dimension with its inch value (${JSON.stringify(r['12.70'])})`);
ok(r['(1.575)']?.desc === '40.00 min (1.575)', `tapped at the bracketed value: the dimension over it (${JSON.stringify(r['(1.575)'])})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2469e: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

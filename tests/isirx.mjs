// ISIR from the drawing + Excel (2.30). node tests/isirx.mjs [base]
// A drawing with dimensions written as a CAD system would: Ø25.00 ±0.05, 40.0 +0.1/-0.0, a stacked tolerance
// (12.00 with +0.05 over -0.02 in small type), limits 24.95-25.05, (60), M12x1.5-6H, 45° ±1°, Ø 8 H7, .500 +.002/-.000.
// Each balloon put on one fills its spec from the drawing (kind, nominal, tolerances, unit) and says so; a balloon
// away from any dimension stays empty. Measured values come in from a CSV and from an Excel sheet (CMM style, with
// headings), matched by balloon label, with a report of what did not match; the ISIR goes out as .xlsx that
// openpyxl and LibreOffice read: numbers as numbers, FAIL marked.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/isirx'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
const DIMS = [ // text, x, y (baseline), expected spec
  ['Ø25.00 ±0.05', 100, 500, { kind: 'tol', nom: '25.00', plus: '0.05' }],
  ['40.0 +0.1/-0.0', 330, 500, { kind: 'tol', nom: '40.0', plus: '0.1', minus: '0' }],
  ['12.00', 100, 400, { kind: 'tol', nom: '12.00', plus: '0.05', minus: '0.02' }],
  ['24.95-25.05', 330, 400, { kind: 'minmax', min: '24.95', max: '25.05' }],
  ['(60)', 100, 300, { kind: 'ref', nom: '60' }],
  ['M12x1.5-6H', 330, 300, { kind: 'attr' }],
  ['45° ±1°', 100, 200, { kind: 'tol', nom: '45', plus: '1', unit: '°' }],
  ['Ø 8 H7', 330, 200, { kind: 'tol', nom: '8' }],
  ['.500 +.002/-.000', 520, 200, { kind: 'tol', nom: '.500', plus: '0.002', minus: '0', unit: 'in' }],
];
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
pdfmetrics.registerFont(TTFont('DV', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
c = canvas.Canvas('${OUT}/dims.pdf', pagesize=(792, 612))
c.setFont('DV', 10)
for t, x, y in ${JSON.stringify(DIMS.map(d => [d[0], d[1], d[2]]))}:
    c.drawString(x, y, t)
c.setFont('DV', 7); c.drawString(131, 404, '+0.05'); c.drawString(131, 396, '-0.02')
c.setFont('DV', 10); c.drawString(100, 120, 'NOTES: BREAK ALL SHARP EDGES')
c.saveState(); c.translate(700, 300); c.rotate(90); c.drawString(0, 0, 'Ø30.00 ±0.10'); c.restoreState()
c.rect(60, 80, 680, 470)
c.save()`]);

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const at = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 90 || r0.top + vy > sr.bottom - 160 || r0.left + vx < sr.left + 10 || r0.left + vx > sr.right - 10) { V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); V.scroller.scrollLeft += r0.left + vx - (sr.left + sr.width / 2); } const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [x, y]);
  const tapAt = async (x, y) => { await at(x, y); await p.waitForTimeout(150); const [qx, qy] = await at(x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(350); };
  const done = async () => { await tap('#sheet [data-act="balloon-done"]'); await p.waitForSelector('#sheet', { state: 'hidden' }); };
  await p.addInitScript(() => { window.showOpenFilePicker = undefined; });
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="isir"]');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('.tile[data-tile="isir"]')]);
  await fc.setFiles(`${OUT}/dims.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(900);
  // balloon each dimension (a tap just right of its text)
  for (const [t, x, y, want] of DIMS) {
    const w = t.length * 5.6;
    await tapAt(x + w + 8, y + 3);
    await p.waitForSelector('#sheet[data-kind="balloon"]');
    await p.waitForFunction(() => document.querySelector('[data-isir="from-drawing"]'), null, { timeout: 3000 }).catch(() => { });
    const got = await p.evaluate(() => { const S = window.__pdfstudio.S; const o = S.pages[0].objs.filter(o => o.balloon).at(-1); return { ...o.spec, from: o.fromDrawing, hint: document.querySelector('[data-isir="from-drawing"]')?.textContent || '', field: document.querySelector('#sheet [data-spec="nom"]:not([hidden])')?.value }; });
    const match = Object.entries(want).every(([k, v]) => String(got[k]) === v);
    ok(match && /Read from the drawing/.test(got.hint), `${tag} “${t}” → ${JSON.stringify(Object.fromEntries(Object.entries(got).filter(([k]) => ['kind', 'nom', 'plus', 'minus', 'min', 'max', 'unit'].includes(k) && got[k] !== '')))} (${got.from})`);
    await done();
  }
  // a dimension written turned 90° (along a vertical dimension line)
  { await tapAt(697, 300 + 12 * 5.6 + 8);
    await p.waitForSelector('#sheet[data-kind="balloon"]'); await p.waitForFunction(() => document.querySelector('[data-isir="from-drawing"]'), null, { timeout: 3000 }).catch(() => { });
    const got = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon).at(-1).spec);
    ok(got.kind === 'tol' && got.nom === '30.00' && got.plus === '0.10', `${tag} a dimension turned 90° is read too: ${got.nom} ± ${got.plus}`);
    await p.evaluate(() => { const { S, state } = window.__pdfstudio; const e = S.pages[0]; const o = e.objs.filter(o => o.balloon).at(-1); e.objs = e.objs.filter(x => x !== o); }); // (keeps the counts below as they were)
    await done(); }
  // a balloon away from any dimension
  await tapAt(400, 120);
  await p.waitForSelector('#sheet[data-kind="balloon"]'); await p.waitForTimeout(700);
  ok(!(await p.$('[data-isir="from-drawing"]')) && await p.evaluate(() => !window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon).at(-1).spec.nom), `${tag} a balloon by a note (no number) stays empty`);
  await done();
  // measured values from a CSV (no headings) …
  fs.writeFileSync(`${OUT}/meas.csv`, '1,25.01,24.99,25.06\n2,40.05,40.12\n3,12.03,11.97\n4,25.00\n6,OK,OK,NG\n7,45.5\n99,1.0\n');
  await p.evaluate(() => window.__pdfstudio.Panels.action('isir')); await p.waitForSelector('#sheet[data-kind="isir"]');
  let [fc2] = await Promise.all([p.waitForEvent('filechooser'), tap('#sheet [data-act="isir-import"]')]);
  await fc2.setFiles(`${OUT}/meas.csv`); await p.waitForTimeout(800);
  const t1 = (await p.textContent('#toast')).trim();
  const st1 = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon).map(o => [o.n, o.actual.join('|')]));
  ok(/filled for 6 balloons/.test(t1) && /Not on this drawing: 99/.test(t1) && JSON.stringify(st1.slice(0, 4)) === JSON.stringify([[1, '25.01|24.99|25.06'], [2, '40.05|40.12'], [3, '12.03|11.97'], [4, '25.00']]) && st1[5][1] === 'OK|OK|NG', `${tag} CSV import: “${t1}”`);
  ok(/1 fail|2 fail|3 fail|4 fail/.test(await p.textContent('[data-isir="summary"]')), `${tag} results judged: ${(await p.textContent('[data-isir="summary"]')).trim()}`);
  // … and from an Excel sheet with headings (CMM style)
  sh('python3', ['-c', `
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['CMM report – part AT582278']); ws.append([])
ws.append(['Char No.', 'Description', 'Nominal', 'Upper tol', 'Lower tol', 'Measured 1', 'Measured 2', 'Deviation'])
ws.append([8, 'Bore', 8, 0.015, 0, 8.007, 8.012, 0.007])
ws.append([9, 'Pin', 0.5, 0.002, 0, 0.5012, 0.5031, 0.0012])
ws.append(['3', 'stacked', 12, 0.05, -0.02, 12.06, None, 0.06])
wb.save('${OUT}/cmm.xlsx')`]);
  [fc2] = await Promise.all([p.waitForEvent('filechooser'), tap('#sheet [data-act="isir-import"]')]);
  await fc2.setFiles(`${OUT}/cmm.xlsx`); await p.waitForTimeout(800);
  const t2 = (await p.textContent('#toast')).trim();
  const st2 = await p.evaluate(() => Object.fromEntries(window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon).map(o => [o.n, o.actual.join('|')])));
  ok(/filled for 3 balloons/.test(t2) && st2[8] === '8.007|8.012' && st2[9] === '0.5012|0.5031' && st2[3] === '12.06', `${tag} Excel import with headings (values from “Measured” columns only, not Nominal / Deviation): ${JSON.stringify({ 3: st2[3], 8: st2[8], 9: st2[9] })}`);
  // type the fit's limits for 8 so it judges, then export Excel
  await tap('.isir-row[data-balloon="8"]'); await p.waitForSelector('#sheet[data-kind="balloon"]');
  for (const [k, v] of [['plus', '0.015'], ['minus', '0']]) { await p.fill(`#sheet [data-spec="${k}"]:visible`, v); await p.dispatchEvent(`#sheet [data-spec="${k}"]:visible`, 'input'); }
  await done();
  await p.evaluate(() => window.__pdfstudio.Panels.action('isir')); await p.waitForSelector('#sheet[data-kind="isir"]');
  const dl = p.waitForEvent('download', { timeout: 40000 }); await tap('#sheet [data-act="isir-xlsx"]');
  const mb = await p.waitForSelector('#sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 30000 }).catch(() => null);
  ok(!!mb, `${tag} 2.39.8: the ISIR workbook is offered in the Save sheet (“${mb ? await p.inputValue('#sheet input[aria-label="File name"]') + await p.textContent('#sheet .ext') : 'not shown'}”)`); if (mb) await mb.click();
  const f = `${OUT}/isir-${mobile ? 't' : 'd'}.xlsx`; await (await dl).saveAs(f);
  const info = JSON.parse(sh('python3', ['-c', `
import openpyxl, json
ws = openpyxl.load_workbook('${f}').active
rows = [[c.value for c in r] for r in ws.iter_rows()]
hi = next(i for i, r in enumerate(rows) if r and r[0] == 'No.')
data = rows[hi + 1:]
fails = [ws.cell(row=hi + 2 + i, column=len(rows[hi]) - 1).font.color.rgb for i, r in enumerate(data) if r[len(rows[hi]) - 2] == 'FAIL']
print(json.dumps({'head': rows[hi], 'data': data, 'part': rows, 'failColor': fails[:1]}, default=str))`]).stdout || '{}');
  const row1 = info.data?.[0] || [];
  ok(info.head?.[0] === 'No.' && info.head.includes('#5') && info.head.includes('Result') && info.data.length === 10, `${tag} Excel: one row per balloon under a heading row (${info.data?.length} rows)`);
  ok(row1[0] === '1' && row1[3] === 25 && row1[6] === 24.95 && row1[7] === 25.05 && row1[9] === 25.01 && row1.includes('FAIL'), `${tag} numbers are numbers, limits worked out, result there: ${JSON.stringify(row1)}`);
  ok(String(info.failColor?.[0]).endsWith('C62828'), `${tag} FAIL is marked red (${info.failColor})`);
  sh('soffice', ['--headless', '--convert-to', 'csv', '--outdir', `${OUT}/lo-${mobile ? 't' : 'd'}`, f], { timeout: 120000 });
  const csv = fs.readFileSync(`${OUT}/lo-${mobile ? 't' : 'd'}/isir-${mobile ? 't' : 'd'}.csv`, 'utf8');
  ok(/Dimensional results/.test(csv) && /Ø25\.00 ±0\.05/.test(csv), `${tag} LibreOffice opens it too`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nisirx: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

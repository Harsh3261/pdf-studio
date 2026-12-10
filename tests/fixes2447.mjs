// 2.44.7: Excel → PDF fits columns to what is in them. A column narrower than its words or numbers was cut ("Characteri…",
// 4.500 shown as 4.5 or ####); it is widened now, and the page scales to fit as before. Text with an empty cell beside it
// still runs on as in Excel (its column is not widened). node tests/fixes2447.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2447'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Plan'
ws.append(['#', 'Characteristic', 'Nominal', 'Big', 'Note', 'Result'])
ws.append([1, 'Bore diameter', 4.5, 1234567.891, 'Runs on into the empty cell beside it', None])
ws.append([2, 'Overall length', 120.25, 98765.4321, None, 'OK'])
for row in ws.iter_rows(min_row=2, min_col=3, max_col=3):
    for c in row: c.number_format = '0.000'
for k, w in zip('ABCDEF', [3, 6, 3, 4, 5, 6]): ws.column_dimensions[k].width = w
wb.save('${OUT}/narrow.xlsx')
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext()).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const conv = async (autofit) => { const bytes = [...fs.readFileSync(`${OUT}/narrow.xlsx`)];
  const out = await p.evaluate(async ([bytes, autofit]) => { const X = await import('./js/xlpdf.js?v=' + window.__pdfstudio.version); const r = await X.xlsxToPdf(new Uint8Array(bytes), { name: 'narrow', autofit }); return { pdf: [...r.bytes], report: r.sheets }; }, [bytes, autofit]);
  const f = `${OUT}/narrow-${autofit}.pdf`; fs.writeFileSync(f, Buffer.from(out.pdf)); return { text: spawnSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }).stdout, report: out.report }; };
const off = await conv(false), on = await conv(true);
const want = ['Characteristic', 'Bore diameter', 'Overall length', '4.500', '120.250', '1234567.891', '98765.4321'];
console.log('without fitting: ' + want.filter(w => !off.text.includes(w)).join(', ') + ' missing');
ok(want.every(w => on.text.includes(w)), `fitted: every header and number whole (${want.filter(w => !on.text.includes(w)).join(', ') || 'all there'})`);
ok(want.some(w => !off.text.includes(w)), 'without fitting the same sheet was cut (the test shows the bug)');
ok(/Runs on into the empty cell beside it/.test(on.text), 'text with an empty cell beside it runs on as in Excel');
ok(on.report?.[0]?.widened >= 3 && on.report[0].widened <= 5, `columns widened: ${on.report?.[0]?.widened} (the note's column left alone)`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2447: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

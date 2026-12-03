// PDF → Excel: "Label: value" lines become two cells (2.36.1). node tests/excelkv.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/excelkvtest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const py = (code) => spawnSync('python3', ['-c', code], { encoding: 'utf8', cwd: OUT });
let r = py(`
from reportlab.pdfgen import canvas
c=canvas.Canvas('kv.pdf'); c.setFont('Helvetica',11)
for i,t in enumerate(['Inspection summary','Inspector: Harsh Patel','Date: 2026-12-03','Part number: AT582278','Quantity: 25','Note: parts were cleaned. Then they were inspected at receiving.','Start 10:30 shift','Part no. 007 Lot 42 Inspector: Harsh Patel']):
    c.drawString(72,760-i*18,t)
c.save()`);
if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const bytes = await p.evaluate(async (data) => { const X = await import('./js/toexcel.js?v=' + window.__pdfstudio.version); const o = await X.pdfToXlsx(new Uint8Array(data)); return Array.from(new Uint8Array(await o.blob.arrayBuffer())); }, [...fs.readFileSync(`${OUT}/kv.pdf`)]);
fs.writeFileSync(`${OUT}/kv.xlsx`, Buffer.from(bytes));
r = py(`
import openpyxl, json
ws = openpyxl.load_workbook('kv.xlsx').active
print(json.dumps([[c for c in row if c not in (None, '')] for row in ws.iter_rows(values_only=True) if any(c not in (None, '') for c in row)]))`);
const rows = JSON.parse(r.stdout || '[]'), find = (k) => rows.find(x => String(x[0]).startsWith(k));
ok(JSON.stringify(find('Inspector')) === '["Inspector:","Harsh Patel"]', `“Inspector: Harsh Patel” → ${JSON.stringify(find('Inspector'))}`);
ok(JSON.stringify(find('Part number')) === '["Part number:","AT582278"]' && JSON.stringify(find('Quantity')) === '["Quantity:",25]', `“Part number: AT582278”, “Quantity: 25” (a number) → ${JSON.stringify(find('Part number'))} ${JSON.stringify(find('Quantity'))}`);
ok(find('Note')?.length === 1 && find('Start')?.length === 1, `a sentence (“Note: … .”) and a time (10:30) stay whole`);
const multi = rows.find(x => String(x[0]).startsWith('Part no. 007'));
ok(JSON.stringify(multi) === '["Part no. 007 Lot 42","Inspector:","Harsh Patel"]', `“Part no. 007 Lot 42 Inspector: Harsh Patel” → ${JSON.stringify(multi)}`);
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
const fl = results.filter(x => !x).length; console.log(`\nexcelkv: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

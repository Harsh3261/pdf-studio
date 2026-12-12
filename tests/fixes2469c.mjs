// 2.46.9: a contents page / price list (rows with dot leaders): one row is edited as a row – not the whole table
// rewrapped as a paragraph – and its dots give way to what is typed, so the page number stays in its column. Edited
// text keeps the colour as the PDF wrote it (CMYK stays CMYK: a print cyan turned into screen RGB showed a different
// blue in every viewer). node tests/fixes2469c.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2469c'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/t.pdf', pagesize=(612, 792))
c.setFillColorCMYK(1, 0, 0, 0)
rows = [('A10-2', 'Gauge set, small', 'P7'), ('A10-3', 'Gauge set, large', 'P8'), ('A12-2', 'Gauge set, 2 Way', 'P9'), ('A12-3', 'Plug, steel', 'P10'), ('A16-2', 'Plug, brass', 'P11'), ('A16-3', 'Ring, steel', 'P12')]
for k, (a, d, pg) in enumerate(rows):
    y = 700 - k * 12; c.setFont('Helvetica', 9)
    def lead(x0, x1):
        w = c.stringWidth('.', 'Helvetica', 9); return '.' * int((x1 - x0) / w)
    s = a + ' ' + lead(72 + c.stringWidth(a + ' ', 'Helvetica', 9), 150) + ' ' + d + ' '
    s += lead(72 + c.stringWidth(s, 'Helvetica', 9), 470) + ' ' + pg
    c.drawString(72, y, s)
c.setFillColorCMYK(0, 0, 0, 1); c.setFont('Helvetica', 9); c.drawString(72, 560, '40.00 min'); c.drawString(72, 548, '(1.575)')
c.save()
`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true, serviceWorkers: 'block' })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
await p.evaluate(() => { window.__pdfstudio.setTab('edit'); window.__pdfstudio.setTool('edittext'); });
await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key)?.lines?.length; });
const r = await p.evaluate(async () => { const { S, V, Panels } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key);
  Panels.editLine(pv, pv.lines.find(l => /^A12-2/.test(l.str))); await new Promise(r => setTimeout(r, 400));
  const o = S.pages[0].objs.find(o => o.type === 'textedit'); return { para: !!o.para, wrap: o.wrapW || 0, text: o.text.slice(0, 40), toast: document.querySelector('#toast')?.textContent || '' }; });
ok(!r.para && !r.wrap && /^A12-2/.test(r.text) && !/Paragraph/.test(r.toast), `one row of a dotted table is edited as a row, not as a paragraph (${r.toast.slice(0, 60)})`);
await p.evaluate(() => { const ta = document.querySelector('textarea'); const i = ta.value.indexOf('2 Way'); ta.focus(); ta.setSelectionRange(i, i + 5); });
await p.keyboard.type('two-way, long body');
const g = await p.evaluate(() => { const { S, state } = window.__pdfstudio; const o = S.pages[0].objs.find(o => o.type === 'textedit'); return { w: state.measure(o.text, o), w0: state.measure(o.orig, o), dot: state.measure('.', o), text: o.text }; });
ok(Math.abs(g.w - g.w0) <= g.dot && /two-way, long body \.{3,} P9$/.test(g.text), `its dots give way: the row keeps its width (${g.w.toFixed(1)} vs ${g.w0.toFixed(1)} pt)`);
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const info = JSON.parse(sh('python3', ['-c', `import pdfplumber,json
p=pdfplumber.open('${OUT}/out.pdf').pages[0]
t=''.join(c['text'] for c in p.chars)
def at(s):
  i=t.find(s); return p.chars[i] if i>=0 else None
a=at('two-way'); p9=at('P9'); p10=at('P10')
print(json.dumps({'col': a and [list(map(float,a['non_stroking_color'])), a.get('ncs')], 'x9': p9 and p9['x0'], 'x10': p10 and p10['x0'], 'n': t.count('A12-2')}))`]).stdout || '{}');
ok(info.col && info.col[1] === 'DeviceCMYK' && JSON.stringify(info.col[0]) === '[1,0,0,0]', `saved in the same CMYK cyan as the rest of the table (${JSON.stringify(info.col)})`);
ok(info.x9 && Math.abs(info.x9 + 0 - (info.x10 + 0)) < 6 && info.n === 1, `the page number stays in its column (P9 at ${info.x9?.toFixed(1)}, P10 at ${info.x10?.toFixed(1)}); the row once`);
// Save as Word: the dots become tabs with a dot leader (columns stay lined up whatever font Word uses); Save as Excel:
// the pieces either side of the dots are cells; a lone “(1.575)” (a drawing's inch value) is not made negative
{
  const b64 = fs.readFileSync(`${OUT}/t.pdf`).toString('base64');
  const conv = (mod, fn) => p.evaluate(async ([b64, mod, fn]) => { const M = await import(`./js/${mod}.js?v=` + window.__pdfstudio.version); const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const d = await M[fn](u); const a = new Uint8Array(await d.blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); }, [b64, mod, fn]);
  fs.writeFileSync(`${OUT}/t.docx`, Buffer.from(await conv('word', 'pdfToDocx'), 'base64'));
  fs.writeFileSync(`${OUT}/t.xlsx`, Buffer.from(await conv('toexcel', 'pdfToXlsx'), 'base64'));
  const dx = sh('unzip', ['-p', `${OUT}/t.docx`, 'word/document.xml']).stdout;
  const tabs = (dx.match(/w:leader="dot"/g) || []).length, dots = /\.{4,}/.test(dx.replace(/<[^>]+>/g, ''));
  ok(tabs >= 12 && !dots && /A12-2/.test(dx), `Word: each row's dots are dot-leader tabs (${tabs} tab stops), no literal dots`);
  const xr = sh('python3', ['-c', `import openpyxl,json
ws=openpyxl.load_workbook('${OUT}/t.xlsx').worksheets[0]
rows=[[c for c in r if c is not None] for r in ws.iter_rows(values_only=True)]
print(json.dumps(rows))`]).stdout;
  const rows = JSON.parse(xr || '[]');
  ok(rows.some(r => JSON.stringify(r) === '["A12-2","Gauge set, 2 Way","P9"]'), `Excel: a dotted row is three cells (${JSON.stringify(rows.find(r => r[0] === 'A12-2'))})`);
  ok(rows.some(r => r[0] === '(1.575)'), `Excel: a lone bracketed dimension stays “(1.575)” (${JSON.stringify(rows.slice(-2))})`);
}
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); if (!results.some(x => !x)) fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2469c: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

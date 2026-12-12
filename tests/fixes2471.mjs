// 2.47.1: (1) Insert PDF says where the pages went and shows them; (2) Batch can be stopped – what was done comes back;
// (3) redaction takes out drawn lines wholly under a black box (a signature drawn as lines) and clips the lines that
// only cross it, so nothing of a drawing shows under a box. node tests/fixes2471.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2471'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
def doc(n, pages):
    c = canvas.Canvas('${OUT}/%s.pdf' % n, pagesize=(612, 792))
    for i in range(pages): c.setFont('Helvetica', 14); c.drawString(72, 700, '%s page %d' % (n, i + 1)); c.showPage()
    c.save()
doc('main', 5); doc('extra', 3)
for k in range(6): doc('b%d' % k, 40)
c = canvas.Canvas('${OUT}/sig.pdf', pagesize=(612, 792))
c.setFont('Helvetica', 12); c.drawString(72, 700, 'Approved by:')
c.setLineWidth(1.2); p = c.beginPath(); p.moveTo(160, 690); p.curveTo(175, 715, 190, 680, 205, 702); p.lineTo(222, 688); p.curveTo(235, 712, 250, 690, 262, 699); c.drawPath(p)
c.setLineWidth(0.8); c.line(60, 650, 560, 650)
c.rect(60, 600, 500, 30)
c.showPage(); c.save()
`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ serviceWorkers: 'block', acceptDownloads: true })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
// (1) insert after page 2
await p.setInputFiles('#fileOpen', `${OUT}/main.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 5); await p.waitForTimeout(500);
await p.evaluate(() => window.__pdfstudio.viewer.scrollToPage(1)); await p.waitForTimeout(600);
await p.setInputFiles('#fileInsert', `${OUT}/extra.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 8);
const t1 = await p.waitForFunction(() => /added/.test(document.querySelector('#toast')?.textContent || '') && document.querySelector('#toast').textContent, null, { timeout: 5000 }).then(h => h.jsonValue());
await p.waitForTimeout(500);
const seen = await p.evaluate(() => window.__pdfstudio.V.current);
ok(/3 pages added after page 2 \(pages 3–5\)/.test(t1) && seen === 2, `the message says where (“${t1}”) and page 3 is shown (${seen + 1})`);
await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
await p.reload(); await p.waitForSelector('.tile');
// (2) batch: stop after the first file
await p.click('.tile[data-tile="batch"]'); await p.waitForSelector('#sheet[data-kind="batch"]');
await p.setInputFiles('#sheet [data-batch="input"]', [0, 1, 2, 3, 4, 5].map(k => `${OUT}/b${k}.pdf`));
await p.click('#sheet [data-job="pagenum"]'); await p.waitForSelector('#sheet [data-slot="fc"]');
const dl = p.waitForEvent('download', { timeout: 120000 }).catch(() => null);
await p.click('#sheet [data-act="batch-run"]');
await p.waitForFunction(() => [...document.querySelectorAll('#sheet [data-batch="progress"] li')].some(l => /✓/.test(l.textContent)), null, { timeout: 60000 });
const stopShown = await p.isVisible('#sheet [data-act="batch-stop"]');
await p.click('#sheet [data-act="batch-stop"]');
await p.waitForFunction(() => document.querySelector('#sheet [data-act="batch-stop"]')?.hidden, null, { timeout: 60000 });
const lines = await p.$$eval('#sheet [data-batch="progress"] li', ls => ls.map(l => l.textContent));
const done = lines.filter(l => /✓/.test(l)).length, left = lines.filter(l => /stopped/.test(l)).length;
const d = await dl; const toast = await p.evaluate(() => document.querySelector('#toast')?.textContent || '');
ok(stopShown && done >= 1 && left >= 1 && done + left === 6 && !!d && /stopped, \d+ left/.test(toast), `Stop: ${done} done and handed back, ${left} left (“${toast.slice(0, 80)}”)`);
await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(300);
// (3) redaction over a drawn signature, and over part of a long rule and a box
await p.setInputFiles('#fileOpen', `${OUT}/sig.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1 && /sig/.test(window.__pdfstudio.S.fileName || '')); await p.waitForTimeout(500);
await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[0].objs.push({ id: 'r1', type: 'redact', rect: [150, 670, 275, 725] }, { id: 'r2', type: 'redact', rect: [280, 590, 340, 660] }); });
await p.click('#btnSave'); const m = await p.waitForSelector('#modal:not([hidden]) .btn.primary', { timeout: 10000 }).catch(() => null); if (m) await m.click();
await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const status = await p.evaluate(() => document.querySelector('#sheet')?.textContent || '');
const [dd] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await dd.saveAs(`${OUT}/out.pdf`);
const content = sh('python3', ['-c', `import pikepdf; p=pikepdf.open('${OUT}/out.pdf'); print(b''.join(s.read_bytes() for s in ([p.pages[0].Contents] if isinstance(p.pages[0].Contents, pikepdf.Stream) else list(p.pages[0].Contents))).decode('latin1'))`]).stdout;
ok(!/\b175 715\b|\b190 680\b|\b235 712\b/.test(content) && /drawn line/.test(status), `the signature’s lines are gone from the file (${(status.match(/[^.]*drawn line[^.]*\./) || [''])[0].trim()})`);
sh('pdftoppm', ['-r', '72', '-gray', '-singlefile', `${OUT}/out.pdf`, `${OUT}/o`]);
const pgm = fs.readFileSync(`${OUT}/o.pgm`); const hdr = pgm.toString('latin1', 0, 40).split(/\s+/); const W = +hdr[1], off = pgm.length - W * +hdr[2];
const px = (x, y) => pgm[off + Math.round(792 - y) * W + Math.round(x)];
ok(/W\* n/.test(content) && px(100, 650) < 128 && px(500, 650) < 128 && px(300, 650) < 40 && px(100, 600) < 128, `the rule and the box outside the mark still drawn (rule left ${px(100, 650)}, right ${px(500, 650)}); under the mark black`);
ok(/Approved by:/.test(sh('pdftotext', [`${OUT}/out.pdf`, '-']).stdout), 'the words beside it are still text');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); if (!results.some(x => !x)) fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2471: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

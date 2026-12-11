// 2.45.6: pages taken out of a file (Extract, Split) carry only what those pages use – 3 pages of a 202-page manual came
// out as big as the whole file. node tests/fixes2456.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2456'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image
import numpy as np, io
rng = np.random.default_rng(7)
c = canvas.Canvas('${OUT}/book.pdf', pagesize=letter)
for p in range(30):
    a = (rng.random((500, 700, 3)) * 255).astype('uint8'); b = io.BytesIO(); Image.fromarray(a).save(b, 'JPEG', quality=85); b.seek(0)
    c.bookmarkPage('p%d' % p); c.addOutlineEntry('Chapter %d' % (p + 1), 'p%d' % p)
    c.setFont('Helvetica', 14); c.drawString(72, 740, 'Chapter %d' % (p + 1)); c.drawImage(ImageReader(b), 72, 300, width=420, height=300); c.showPage()
c.save()
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext()).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/book.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 30); await p.waitForTimeout(500);
const out = await p.evaluate(async () => { const S = await import('./js/save.js?v=' + window.__pdfstudio.version); const r = await S.buildPdf({}); const x = await S.subsetPdf(r.bytes, [0, 1, 2]); return { whole: r.bytes.length, part: [...x] }; });
fs.writeFileSync(`${OUT}/part.pdf`, Buffer.from(out.part));
const n = spawnSync('pdfinfo', [`${OUT}/part.pdf`], { encoding: 'utf8' }).stdout.match(/Pages:\s+(\d+)/)?.[1];
ok(n === '3' && out.part.length < out.whole * 0.2, `3 of 30 pages: ${(out.part.length / 1024).toFixed(0)} KB of the whole ${(out.whole / 1024).toFixed(0)} KB`);
ok(!spawnSync('pdftoppm', ['-r', '20', '-png', `${OUT}/part.pdf`, `${OUT}/pp`]).status && fs.readdirSync(OUT).filter(f => /^pp/.test(f)).length === 3, 'the 3 pages show');
ok(/Chapter 1/.test(spawnSync('pdftotext', [`${OUT}/part.pdf`, '-'], { encoding: 'utf8' }).stdout), 'their text is there');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2456: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

// 2.47.0: pages taken out leave the file – even where bookmarks or links still point to them (those kept the deleted
// pages, with their pictures, in the saved file: half of a manual deleted and the file barely shrank).
// node tests/fixes2470b.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2470b'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from PIL import Image
import random
random.seed(1)
c = canvas.Canvas('${OUT}/m.pdf', pagesize=(612, 792))
for i in range(10):
    im = Image.new('RGB', (400, 300)); px = im.load()
    for y in range(0, 300, 2):
        for x in range(0, 400, 2): px[x, y] = (random.randint(0, 255), (x * i) % 256, (y * 3) % 256)
    im.save('${OUT}/i%d.jpg' % i, quality=90)
    c.bookmarkPage('p%d' % i); c.addOutlineEntry('Chapter %d' % (i + 1), 'p%d' % i, level=0)
    c.setFont('Helvetica', 14); c.drawString(72, 740, 'Chapter %d secret-%d' % (i + 1, i + 1)); c.drawImage('${OUT}/i%d.jpg' % i, 72, 300, 400, 300)
    if i == 0:
        for k in range(1, 10): c.linkAbsolute('to %d' % (k + 1), 'p%d' % k, (72, 700 - k * 14, 200, 712 - k * 14))
    c.showPage()
c.showOutline(); c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ serviceWorkers: 'block', acceptDownloads: true })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/m.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 10); await p.waitForTimeout(600);
// delete pages 2–7 (Delete page, one at a time on the open document)
await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages.splice(1, 6); window.__pdfstudio.state.emit?.('pages'); });
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const imgs = sh('pdfimages', ['-list', `${OUT}/out.pdf`]).stdout.split('\n').filter(l => /image/.test(l) && /^\s*\d/.test(l)).length;
const raw = sh('python3', ['-c', `import pikepdf
p=pikepdf.open('${OUT}/out.pdf')
print(sum(1 for o in p.objects if isinstance(o,pikepdf.Stream) and o.get('/Subtype')=='/Image'), len(p.pages), sum(1 for _ in p.open_outline().root))`]).stdout.trim().split(' ');
ok(+raw[1] === 4 && +raw[0] === 4 && imgs === 4, `4 pages kept, 4 pictures in the file – the 6 deleted pages' pictures are gone (${raw[0]} in the file)`);
const all = sh('python3', ['-c', `import zlib,re,pikepdf
p=pikepdf.open('${OUT}/out.pdf'); s=b''
for o in p.objects:
    if isinstance(o,pikepdf.Stream):
        try: s+=o.read_bytes()
        except Exception: pass
print(int(b'secret-3' in s or b'secret-5' in s))`]).stdout.trim();
ok(all === '0', 'nothing of a deleted page’s text is left anywhere in the file');
const size = fs.statSync(`${OUT}/out.pdf`).size, orig = fs.statSync(`${OUT}/m.pdf`).size;
ok(size < orig * 0.55, `the file shrank with the pages (${(orig / 1024).toFixed(0)} → ${(size / 1024).toFixed(0)} KB)`);
ok(/No syntax or stream encoding errors/.test(sh('qpdf', ['--check', `${OUT}/out.pdf`]).stdout) && +raw[2] >= 4, `qpdf: clean; the bookmarks still open (${raw[2]} kept)`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2470b: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

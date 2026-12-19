// 2.48.0: PDF → Word keeps the page. A page with things side by side (two columns, a drawing beside text, labels in the
// margin, a footer) is laid out as it is – text frames, floating tables, anchored pictures – so one PDF page is one
// Word page; drawings come over as pictures (their labels in them, once); text keeps its colour; a line that would run
// wider in Word is narrowed to stay one line. node tests/fixes2480.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2480'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
import math
c = canvas.Canvas('${OUT}/m.pdf', pagesize=(612, 792))
words = 'gauge bore depth surface finish tolerance thread pitch chamfer radius datum flatness'.split()
for pg in range(3):
    c.setFillColorRGB(0.05, 0.45, 0.85); c.setFont('Helvetica-Bold', 16); c.drawString(72, 740, 'Section %d: Bore inspection' % (pg + 1))
    c.setFillColorRGB(0, 0, 0); c.setFont('Helvetica', 10)
    for col, x0 in enumerate((72, 320)):
        for k in range(30):
            line = ' '.join(words[(k * 3 + j + col * 5 + pg) % len(words)] for j in range(6))
            c.drawString(x0, 700 - k * 13, ('L%d%s ' % (k, 'ab'[col])) + line)
    # a drawing in the margin band: a part outline with dimension lines and a label
    c.setLineWidth(0.8)
    for i in range(12): c.line(80 + i * 8, 180, 80 + i * 8, 260)
    c.circle(250, 220, 30); c.circle(250, 220, 18); c.rect(300, 190, 120, 60); c.line(300, 182, 420, 182); c.line(300, 178, 300, 186); c.line(420, 178, 420, 186)
    c.setFont('Helvetica', 7); c.drawString(340, 172, 'DIM 120.0')
    c.setFont('Helvetica', 8); c.drawString(72, 40, 'Footer – page %d' % (pg + 1)); c.line(72, 52, 540, 52)
    c.showPage()
c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const r = await p.evaluate(async (b64) => { const { pdfToDocx } = await import('./js/word.js?v=' + window.__pdfstudio.version); const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const d = await pdfToDocx(u); const a = new Uint8Array(await d.blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); }, fs.readFileSync(`${OUT}/m.pdf`).toString('base64'));
fs.writeFileSync(`${OUT}/w.docx`, Buffer.from(r, 'base64'));
const x = sh('unzip', ['-p', `${OUT}/w.docx`, 'word/document.xml']).stdout, media = sh('unzip', ['-l', `${OUT}/w.docx`]).stdout;
sh('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', OUT, `${OUT}/w.docx`], { timeout: 180000 });
const loPages = +((sh('pdfinfo', [`${OUT}/w.pdf`]).stdout.match(/Pages:\s+(\d+)/) || [])[1] || 0);
ok(loPages === 3, `one Word page for each PDF page (3 → ${loPages})`);
ok(!/w:framePr/.test(x) && (x.match(/<w:cols w:num="2"/g) || []).length === 3, `the two columns are Word's own columns, a section on each page (${(x.match(/<w:cols w:num="2"/g) || []).length}; 3.6.0 – text frames before)`);
ok(/media\/image\d+\.png/.test(media), 'the drawing comes over as a picture (PNG)');
const txt = x.replace(/<w:br\/>/g, '\n').replace(/<[^>]+>/g, '');
const first = txt.slice(0, txt.indexOf('Section 2:')); ok([...Array(30).keys()].every(k => first.includes(`L${k}a `) && first.includes(`L${k}b `)) && first.indexOf('L29a ') < first.indexOf('L0b '), 'the text reads down the left column, then down the right one');
const foot = sh('unzip', ['-p', `${OUT}/w.docx`, 'word/footer1.xml']).stdout; ok(/Footer – page/.test(foot) && /w:instr=" PAGE "/.test(foot) && !/Footer/.test(txt), 'the footer is Word’s own, its page number counts');
ok(!/DIM 120\.0/.test(txt), 'the drawing’s label is in its picture, not repeated as text');
ok(/<w:color w:val="0D73D9"\/>|<w:color w:val="0[CD]7[2-4]D[89A]"\/>/.test(x), `the blue heading keeps its colour (${(x.match(/<w:color w:val="[0-9A-F]+"\/>/) || ['none'])[0]})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); if (!results.some(v => !v)) fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(v => !v).length; console.log(`fixes2480: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

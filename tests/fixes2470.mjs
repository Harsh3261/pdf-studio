// 2.47.0: redaction keeps the page as text. The letters under a black box are taken out of the page itself; the rest
// of the page stays real text (searchable, selectable, the file stays small). A page where that is not safe – a
// picture under a mark – is turned into a picture as before, with the reason. Comments touching a mark go with it.
// node tests/fixes2470.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2470'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
from PIL import Image
pdfmetrics.registerFont(TTFont('DV', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
Image.new('RGB', (200, 100), (200, 30, 30)).save('${OUT}/red.png')
c = canvas.Canvas('${OUT}/r.pdf', pagesize=(612, 792))
c.setFont('Helvetica', 12); c.drawString(72, 700, 'Account number 4417-2290 belongs to Harsh.')
c.setFont('DV', 12); c.drawString(72, 680, 'Embedded font: secret 9931 stays out.')
t = c.beginText(72, 660); t.setFont('Helvetica', 12); t.textOut('Split '); t.textOut('show 5150 '); t.textOut('after'); c.drawText(t)
c.drawString(72, 640, 'Untouched line stays exactly as it is.')
c.showPage()
c.setFont('Helvetica', 12); c.drawString(72, 700, 'Photo page caption 7777.'); c.drawImage('${OUT}/red.png', 72, 500, 200, 100)
c.showPage(); c.save()
import json
W = lambda t, f='Helvetica': pdfmetrics.stringWidth(t, f, 12)
json.dump({'acct': [72 + W('Account number '), 72 + W('Account number 4417-2290')], 'sec': [72 + W('Embedded font: secret ', 'DV'), 72 + W('Embedded font: secret 9931', 'DV')], 'spl': [72 + W('Split show '), 72 + W('Split show 5150')]}, open('${OUT}/pos.json', 'w'))
`]);
const POS = JSON.parse(fs.readFileSync(`${OUT}/pos.json`, 'utf8'));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ serviceWorkers: 'block', acceptDownloads: true })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/r.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
// marks over: “4417-2290”, “9931” (embedded font), “5150” (in a show that continues), part of the picture on page 2; a note on page 1 under a mark
await p.evaluate(async (POS) => {
  const { S } = window.__pdfstudio; const box = async (pi, word) => { const [x0, x1] = { '4417-2290': POS.acct, '9931': POS.sec, '5150': POS.spl }[word], y = { '4417-2290': 700, '9931': 680, '5150': 660 }[word]; return [x0 - 0.3, y - 3, x1 + 0.3, y + 10]; };
  for (const [pi, w] of [[0, '4417-2290'], [0, '9931'], [0, '5150']]) S.pages[pi].objs.push({ id: 'r' + w, type: 'redact', rect: await box(pi, w) });
  S.pages[1].objs.push({ id: 'rimg', type: 'redact', rect: [100, 520, 160, 560] });
    // (a mark drawn a little short of the last digit, as a hand-drawn box can be: the digit half under it goes too)
  S.pages[0].objs.find(o => o.id === 'r4417-2290').rect[2] -= 2.5;
  const nb = await box(0, '4417-2290'); S.pages[0].objs.push({ id: 'n1', type: 'note', rect: [nb[0] + 4, nb[1] + 2, nb[0] + 22, nb[1] + 20], text: 'number here', color: '#ffd400' });
}, POS);
await p.click('#btnSave');
const m = await p.waitForSelector('#modal:not([hidden]) .btn.primary', { timeout: 10000 }).catch(() => null); if (m) await m.click();
await p.waitForSelector('.save-status.ok', { timeout: 120000 });
const status = await p.evaluate(() => document.querySelector('#sheet')?.textContent || '');
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const t1 = sh('pdftotext', ['-f', '1', '-l', '1', '-layout', `${OUT}/out.pdf`, '-']).stdout, t2 = sh('pdftotext', ['-f', '2', '-l', '2', `${OUT}/out.pdf`, '-']).stdout;
ok(!/4417|2290|\b\d\b|229|22/.test(t1.split('\n').find(l => /Account/.test(l)) || '') && /Account numbe/.test(t1) && /belongs to Harsh\./.test(t1), `the account number is gone, the words around it are still text (“${t1.split('\n').find(l => /Account/.test(l))?.trim()}”)`);
ok(!/9931/.test(t1) && /Embedded font: secret/.test(t1) && /stays out\./.test(t1), 'in an embedded font too');
ok(!/5150/.test(t1) && /Split show/.test(t1) && /after/.test(t1), 'in a show the line continues after');
ok(/Untouched line stays exactly as it is\./.test(t1), 'an untouched line is untouched');
const ra = (f, s) => sh('python3', ['-c', `import pdfplumber
p=pdfplumber.open('${f}').pages[0]
w=[x for x in p.extract_words() if x['text']=='${s}'][0]; print(round(w['x0'],1))`]).stdout.trim();
ok(ra(`${OUT}/out.pdf`, 'belongs') === ra(`${OUT}/r.pdf`, 'belongs'), `the words after a cut keep their place (“belongs” at ${ra(`${OUT}/out.pdf`, 'belongs')} pt, was ${ra(`${OUT}/r.pdf`, 'belongs')})`);
// black boxes drawn where the marks were
sh('pdftoppm', ['-r', '72', '-gray', '-f', '1', '-l', '1', '-singlefile', `${OUT}/out.pdf`, `${OUT}/p1`]);
const pgm = fs.readFileSync(`${OUT}/p1.pgm`); const hdr = pgm.toString('latin1', 0, 40).split(/\s+/); const W = +hdr[1], H = +hdr[2], off = pgm.length - W * H;
const black = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'redact').map(o => o.rect));
const fill = black.map(r => { let n = 0, k = 0; for (let y = Math.round(792 - r[3]) + 1; y < Math.round(792 - r[1]) - 1; y++) for (let x = Math.round(r[0]) + 1; x < Math.round(r[2]) - 1; x++) { k++; if (pgm[off + y * W + x] < 40) n++; } return k ? n / k : 0; });
ok(fill.every(f => f > 0.95), `black boxes where the marks are (${fill.map(f => (f * 100).toFixed(0) + '%').join(', ')})`);
const annots = sh('python3', ['-c', `import pypdf; r=pypdf.PdfReader('${OUT}/out.pdf'); print(len(r.pages[0].get('/Annots') or []))`]).stdout.trim();
ok(annots === '0', `a comment on a mark is taken off (${annots} left)`);
// page 2: a picture under a mark → that page becomes a picture (nothing of it left under the box), with the reason
ok(!/7777/.test(t2) && t2.trim().length < 3 && /picture under a mark/.test(status) && /Redacted on 1 page/.test(status), `a picture under a mark: that page is turned into a picture, and the save says why (${status.match(/[^.]*picture under a mark[^.]*\./)?.[0] || status.slice(0, 120)})`);
ok(fs.statSync(`${OUT}/out.pdf`).size < 400000, `the file stays small (${(fs.statSync(`${OUT}/out.pdf`).size / 1024).toFixed(0)} KB)`);
ok(/No syntax or stream encoding errors/.test(sh('qpdf', ['--check', `${OUT}/out.pdf`]).stdout), 'qpdf: clean');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); if (!results.some(x => !x)) fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2470: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

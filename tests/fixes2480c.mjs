// 2.48.0, there was no way to add a link. Edit → Link: drag a box over words, type a web address, an
// email or a page number; saved as a real Link annotation with no border (opens in any reader); a bad entry is
// explained and asked again; Cancel on a new box removes it. node tests/fixes2480c.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2480c'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/l.pdf')
for i in range(3): c.setFont('Helvetica', 14); c.drawString(72, 700, 'Visit our site for the details, page %d' % (i + 1)); c.showPage()
c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/l.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3); await p.waitForTimeout(800);
await p.evaluate(() => { window.__pdfstudio.setTab('edit'); });
ok(await p.locator('.tool[data-t="link"]').count() > 0, 'Edit has a Link tool');
await p.click('.tool[data-t="link"]'); await p.waitForTimeout(200);
const drag = async (pi) => { await p.evaluate((i) => { const pg = document.querySelectorAll('.page')[i]; pg.scrollIntoView({ block: 'start' }); let sc = pg.parentElement; while (sc && sc.scrollHeight <= sc.clientHeight + 2) sc = sc.parentElement; if (sc) sc.scrollTop -= 160; }, pi); await p.waitForTimeout(400); const box = await p.locator('.page').nth(pi).boundingBox(); const s = box.width / 612; // 72..290 pt across, y 700 baseline
  const x0 = box.x + 70 * s, x1 = box.x + 290 * s, y0 = box.y + (792 - 716) * s, y1 = box.y + (792 - 696) * s;
  await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x1, y1, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(300); };
const answer = async (v) => { await p.waitForSelector('#modal:not([hidden]) input'); await p.fill('#modal input', v); await p.click('#modalActions .primary'); await p.waitForTimeout(300); };
await drag(0);
await answer('not a link at all');
const t1 = await p.evaluate(() => (document.querySelector('#toast')?.textContent || '') + ' ' + (document.querySelector('#modal')?.textContent || ''));
ok(/not a web address or a page number/.test(t1) && await p.locator('#modal:not([hidden])').count() === 1, `a bad entry is explained and asked again (“${t1.trim().slice(0, 90)}”)`);
await answer('9');
ok(/There is no page 9/.test(await p.evaluate(() => (document.querySelector('#toast')?.textContent || '') + ' ' + (document.querySelector('#modal')?.textContent || ''))), 'a page that does not exist is explained');
await answer('example.com/docs');
const o1 = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'link'));
ok(o1?.url === 'https://example.com/docs', `a web address becomes a link (${o1?.url})`);
await p.click('.tool[data-t="link"]'); await p.waitForTimeout(200); await drag(1); await answer('3');
const o2 = await p.evaluate(() => { const S = window.__pdfstudio.S, o = S.pages[1].objs.find(o => o.type === 'link'); return o && S.pages.findIndex(x => x.key === o.toKey); });
ok(o2 === 2, 'a page number becomes a link to that page');
await p.click('.tool[data-t="link"]'); await p.waitForTimeout(200); await drag(2); await p.waitForSelector('#modal:not([hidden]) input'); await p.click('#modalActions button:not(.primary)'); await p.waitForTimeout(300);
ok(await p.evaluate(() => window.__pdfstudio.S.pages[2].objs.filter(o => o.type === 'link').length) === 0 && /No link added/.test(await p.evaluate(() => (document.querySelector('#toast')?.textContent || '') + ' ' + (document.querySelector('#modal')?.textContent || ''))), 'Cancel on a new box removes it and says so');
const bytes = await p.evaluate(async () => { const r = await window.__pdfstudio.save.buildPdf({}); return Array.from(r.bytes); });
fs.writeFileSync(`${OUT}/o.pdf`, Buffer.from(bytes));
const py = spawnSync('python3', ['-c', `
from pypdf import PdfReader
r = PdfReader('${OUT}/o.pdf'); out = []
for i, pg in enumerate(r.pages):
    for a in pg.get('/Annots') or []:
        a = a.get_object()
        if a['/Subtype'] == '/Link':
            t = a['/A']['/URI'] if '/A' in a and '/URI' in a['/A'] else 'page%d' % (r.get_page_number((a['/A']['/D'] if '/A' in a else a['/Dest'])[0].get_object()) + 1)
            out.append('%d:%s:%s' % (i + 1, t, list(a.get('/Border', [1]))))
print(';'.join(out))`]).stdout.toString().trim();
ok(py === '1:https://example.com/docs:[0, 0, 0];2:page3:[0, 0, 0]', `saved as real links with no border (${py})`);
const txt = spawnSync('pdftotext', [`${OUT}/o.pdf`, '-']).stdout.toString();
ok(/Visit our site/.test(txt) && !/https/.test(txt), 'the page itself is unchanged (no box or address printed)');
ok(!errs.length, 'no page errors ' + errs.join('; '));
await b.close(); fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2480c: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

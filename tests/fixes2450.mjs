// 2.45.0: (1) a scan's words are read in the background after it is added – the saved PDF is searchable – and a new scan
// is named from its date and heading; opened here again, the page is still an adjustable scan with its words;
// (2) Fit for email: one tap gets the file under 5 / 10 / 20 MB with the lightest step that does it.
// node tests/fixes2450.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2450'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont
import numpy as np
F = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; FB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
im = Image.new('RGB', (2000, 2600), (85, 80, 75)); d = ImageDraw.Draw(im)
d.rectangle((150, 150, 1850, 2450), fill=(240, 238, 232))
d.text((260, 300), 'Gauge Calibration Record', font=ImageFont.truetype(FB, 72), fill=(20, 20, 20))
f = ImageFont.truetype(F, 40)
for i, t in enumerate(['Instrument: outside micrometer 0-25 mm', 'Reference: gauge block set grade 0', 'Reading at 10 mm: 10.002', 'Reading at 20 mm: 19.998', 'Result: within tolerance, returned to service']):
    d.text((260, 520 + i * 110), t, font=f, fill=(25, 25, 25))
im.save('${OUT}/record.jpg', quality=92)
rng = np.random.default_rng(1)
for k in range(2):
    a = (rng.random((3600, 2700, 3)) * 255).astype('uint8'); Image.fromarray(a).save('${OUT}/noise%d.jpg' % k, quality=95)
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return { f, suggested: dl.suggestedFilename() }; };
await p.goto(BASE); await p.waitForSelector('.tile');
await p.evaluate(() => { localStorage.setItem('pdfstudio.scanMode', 'autocolor'); localStorage.setItem('pdfstudio.scanMode2', '1'); localStorage.removeItem('pdfstudio.keepScanSrc'); });
await p.reload(); await p.waitForSelector('.tile');
await p.setInputFiles('#fileScan', `${OUT}/record.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(300);
await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]'); await p.click('#sheet [data-act="scan-add"]');
await p.waitForSelector('#sheet [data-act="scan-done"]', { timeout: 30000 }); await p.click('#sheet [data-act="scan-done"]');
const read = await p.waitForFunction(() => window.__pdfstudio.S.pages[0]?.ocr?.words?.length > 5, null, { timeout: 120000 }).then(() => true).catch(() => false);
ok(read, 'the scan\'s words read in the background, with no step');
await p.waitForTimeout(800);
const today = new Date(), d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const nm = await p.evaluate(() => window.__pdfstudio.S.fileName);
ok(nm === `${d} Gauge Calibration Record.pdf`, `named from its date and heading: "${nm}"`);
const s1 = await save('rec.pdf');
ok(s1.suggested === nm, `…the file saved under that name (${s1.suggested})`);
const txt = spawnSync('pdftotext', [s1.f, '-'], { encoding: 'utf8' }).stdout;
ok(/micrometer/i.test(txt) && /Calibration/.test(txt), 'the saved PDF is searchable (its words found by another app)');
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', s1.f);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 20000 }); await p.waitForTimeout(1200);
const back = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return { scan: !!e.scan, look: !!e.look?.src, words: e.ocr?.words?.length || 0 }; });
ok(back.scan && back.look && back.words > 5, `opened again: still an adjustable scan, with its words (${JSON.stringify(back)})`);
const s2 = await save('rec2.pdf');
ok(/micrometer/i.test(spawnSync('pdftotext', [s2.f, '-'], { encoding: 'utf8' }).stdout), '…and saved again, still searchable');
// (2) Fit for email
await p.goto(BASE); await p.waitForSelector('.tile');
await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')).catch(() => { });
await p.setInputFiles('#fileImages', [`${OUT}/noise0.jpg`, `${OUT}/noise1.jpg`]); await p.waitForSelector('#sheet[data-kind="photos"]');
await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 60000 }); await p.waitForTimeout(500);
await p.evaluate(() => window.__pdfstudio.Panels.action('compress')); await p.waitForSelector('[data-fit-mb="5"]');
const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 240000 }), p.click('[data-fit-mb="5"]')]);
const f5 = `${OUT}/fit5.pdf`; await dl.saveAs(f5); const z = fs.statSync(f5).size;
const res = await p.textContent('[data-fit="result"]');
ok(z <= 5 * 1024 * 1024, `Under 5 MB: ${(z / 1048576).toFixed(2)} MB ("${res}")`);
ok(!spawnSync('pdftoppm', ['-r', '20', '-f', '1', '-l', '1', '-png', '-singlefile', f5, `${OUT}/fit`]).status, '…and it opens in another app');
const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 240000 }), p.click('[data-fit-mb="20"]')]);
const f20 = `${OUT}/fit20.pdf`; await dl2.saveAs(f20);
ok(/already under 20 MB/.test(await p.textContent('[data-fit="result"]')), `Under 20 MB: already under, left as it is ("${await p.textContent('[data-fit="result"]')}")`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2450: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

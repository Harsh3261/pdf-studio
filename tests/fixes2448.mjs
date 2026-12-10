// 2.44.8: a scanned page's picture as taken and its look are kept in the saved PDF, so opened here again the page is
// still a scanned page and Pages → Adjust scan can change its look. A page written on since shows as saved; Settings
// can turn this off. node tests/fixes2448.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2448'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `from PIL import Image, ImageDraw\nim=Image.new('RGB',(1500,2000),(90,85,80)); d=ImageDraw.Draw(im); d.rectangle((200,200,1300,1800),fill=(235,226,205))\nfor i in range(20): d.rectangle((300,300+i*70,1100,320+i*70),fill=(30,30,30))\nd.rectangle((300,1700,700,1760),fill=(200,40,40))\nim.save('${OUT}/pg.jpg', quality=92)`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const toastText = () => p.evaluate(() => document.querySelector('#toast')?.textContent || '');
const scanOne = async () => { await p.setInputFiles('#fileScan', `${OUT}/pg.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(300);
  await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]'); const n = await p.evaluate(() => window.__pdfstudio.S.pages.length); await p.click('#sheet [data-act="scan-add"]');
  await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n + 1, n, { timeout: 30000 }); await p.waitForTimeout(300); };
const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return f; };
const fresh = async () => { await p.goto(BASE); await p.waitForSelector('.tile'); };
await fresh(); await p.evaluate(() => { localStorage.setItem('pdfstudio.scanMode', 'autocolor'); localStorage.setItem('pdfstudio.scanMode2', '1'); localStorage.removeItem('pdfstudio.keepScanSrc'); }); await fresh();
await scanOne(); await scanOne();
// page 2 gets a note written on it
await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[1].objs.push({ id: 'n1', type: 'text', text: 'Checked', rect: [100, 100, 260, 130], size: 14, color: '#c00000', font: 'sans' }); });
const f1 = await save('kept.pdf');
const txt = fs.readFileSync(f1).toString('latin1');
ok((txt.match(/PDFStudioScan/g) || []).length === 1, `saved: the original kept for the clean page only (${(txt.match(/PDFStudioScan/g) || []).length})`);
const look = spawnSync('pdftoppm', ['-r', '30', '-f', '1', '-l', '1', '-png', '-singlefile', f1, `${OUT}/k1`]); ok(!look.status && fs.existsSync(`${OUT}/k1.png`), 'the saved file still shows normally');
// open it again
await fresh(); await p.setInputFiles('#fileOpen', f1); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 20000 }); await p.waitForTimeout(1200);
const st = await p.evaluate(() => window.__pdfstudio.S.pages.map(e => ({ scan: !!e.scan, look: e.look?.mode || null, src: !!e.src })));
ok(st[0].scan && st[0].look === 'autocolor' && !st[0].src, `reopened: page 1 is a scanned page again (${JSON.stringify(st[0])})`);
ok(!st[1].scan && st[1].src, 'page 2 (written on) shows as saved');
ok(/scanned page can still be adjusted/i.test(await toastText()), `it says so ("${await toastText()}")`);
// change its look
await p.evaluate(() => window.__pdfstudio.V && (window.__pdfstudio.V.current = 0)); await p.evaluate(() => window.__pdfstudio.Panels.action('lookpage'));
ok(await p.waitForSelector('#sheet .look-modes', { timeout: 8000 }).then(() => true).catch(() => false), 'Adjust scan opens on it');
const hint = await p.evaluate(() => document.querySelector('#sheet .hint')?.textContent || '');
ok(/as it was taken/.test(hint), `…from the picture as it was taken ("${hint.slice(0, 60)}…")`);
await p.click('#sheet .look-modes [data-mode="gray"]'); await p.waitForTimeout(300); await p.click('#sheet [data-act="look-apply"]'); await p.waitForTimeout(1500);
const after = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return { mode: e.look?.mode, base: e.objs.find(o => o.base)?.asset }; });
ok(after.mode === 'gray', `the look changed after reopening (${after.mode})`);
const f2 = await save('again.pdf');
ok((fs.readFileSync(f2).toString('latin1').match(/PDFStudioScan/g) || []).length === 1, 'saved again: still kept');
// a black & white page
await fresh(); await p.evaluate(() => localStorage.setItem('pdfstudio.scanMode', 'bw')); await fresh(); await scanOne();
const f3 = await save('bw.pdf'); await fresh(); await p.setInputFiles('#fileOpen', f3); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 20000 }); await p.waitForTimeout(1000);
const bw = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; const a = window.__pdfstudio.S.assets.get(e.objs[0]?.asset); return { scan: !!e.scan, mode: e.look?.mode, bw: !!a?.bw, mime: a?.mime }; });
ok(bw.scan && bw.mode === 'bw' && bw.bw && bw.mime === 'image/png', `black & white: back as a scanned page (${JSON.stringify(bw)})`);
// turned off in the Save sheet (its tick box)
await fresh(); await p.evaluate(() => localStorage.setItem('pdfstudio.scanMode', 'autocolor')); await fresh(); await scanOne();
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
ok(await p.isChecked('#sheet [data-act="keep-scan-src"]'), 'the Save sheet offers keeping the scanned photos (ticked)');
const before = await p.textContent('.save-status'); await p.uncheck('#sheet [data-act="keep-scan-src"]'); await p.waitForTimeout(200); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
console.log('size ticked → unticked:', before.trim(), '→', (await p.textContent('.save-status')).trim());
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f4 = `${OUT}/off.pdf`; await dl.saveAs(f4); await p.click('#sheetClose').catch(() => { });
const s4 = fs.statSync(f4).size, s1 = fs.statSync(f1).size;
ok(!/PDFStudioScan/.test(fs.readFileSync(f4).toString('latin1')) && await p.evaluate(() => localStorage.getItem('pdfstudio.keepScanSrc') === '0'), `unticked (and remembered): no original in the file (${Math.round(s4 / 1024)} KB for 1 page; with originals ${Math.round(s1 / 1024)} KB for 2)`);
await p.evaluate(() => localStorage.removeItem('pdfstudio.keepScanSrc'));
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const fl = results.filter(r => !r).length; console.log(`fixes2448: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

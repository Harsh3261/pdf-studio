// 2.44.5: ?file=<link> opens a PDF or picture from its web address (for test browsers that cannot use the file
// picker). node tests/fixes2445.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2445'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
let r = spawnSync('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
spawnSync('python3', ['-c', `from PIL import Image, ImageDraw\nim=Image.new('RGB',(800,1000),(240,240,240)); ImageDraw.Draw(im).rectangle((100,100,700,200),fill=(20,20,20)); im.save('${OUT}/pic.png')`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext(); const errs = [];
await ctx.route('https://samples.example/**', (rt) => { const n = rt.request().url().split('/').pop(); const f = `${OUT}/${n}`; if (!fs.existsSync(f)) return rt.fulfill({ status: 404, body: 'no', headers: { 'access-control-allow-origin': '*' } }); rt.fulfill({ path: f, headers: { 'access-control-allow-origin': '*', 'content-type': n.endsWith('.pdf') ? 'application/pdf' : 'image/png' } }); });
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
const toastText = () => p.evaluate(() => document.querySelector('#toast,.toast')?.textContent || '');
await p.goto(BASE + '?file=' + encodeURIComponent('https://samples.example/wi.pdf'));
const opened = await p.waitForFunction(() => window.__pdfstudio?.S.pages.length === 1, null, { timeout: 15000 }).then(() => true).catch(() => false);
ok(opened && /wi\.pdf/.test(await p.title()), `a PDF link opens it (${await p.title()})`);
ok(!/file=/.test(p.url()), `the address tidied after (${p.url()})`);
await p.goto(BASE + '?file=' + encodeURIComponent('https://samples.example/pic.png'));
ok(await p.waitForSelector('#sheet[data-kind="photos"]', { timeout: 10000 }).then(() => true).catch(() => false), 'a picture link: the Photos to PDF sheet with it');
await p.goto(BASE + '?file=' + encodeURIComponent('https://samples.example/none.pdf')); await p.waitForTimeout(2000);
ok(/could not be opened.*404/.test(await toastText()), `a missing file: says so ("${await toastText()}")`);
await p.goto(BASE + '?file=' + encodeURIComponent('javascript:alert(1)')); await p.waitForTimeout(1200);
ok(/Only web links/.test(await toastText()), 'not a web link: refused, and says so');
await p.goto(BASE); await p.waitForTimeout(800); ok(await p.evaluate(() => window.__pdfstudio.S.pages.length === 0), 'no ?file: the start screen as usual');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2445: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

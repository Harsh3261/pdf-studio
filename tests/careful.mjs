// 3.5.0 / 1.12.0: careful reading – the stronger reader beside the usual one. A blurred page read both ways; offline the second time; the words to check;
// Undo; switched off by itself when the page was shut down while it read; a download that fails; editing a line of it.
// node tests/careful.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', WK = !!process.env.PW, OUT = `/tmp/careful${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
const FONT = new URL('../fonts/', import.meta.url).pathname;
// a made-up page: sentences, numbers, a dimension with Ø, one line written upwards – sharp, and out of focus in poor light
const TRUE = ['The bearing housing is pressed into the end plate before the seal kit is fitted.', 'Invoice 20418 was paid on 14 March 2025; the balance is $1,286.40 in 30 days.', 'Hold test pressure at 3,000 psi for 60 seconds and note any drop.', 'Bore 101.62 Rod 38.10 Stroke 609.6 Wall 12.70 Depth 0.125'];
const r = spawnSync('python3', ['-c', `
import sys,json,subprocess
from PIL import Image,ImageDraw,ImageFont,ImageFilter
O,F,T=sys.argv[1],sys.argv[2],json.loads(sys.argv[3])
import glob,os
src=[f for f in glob.glob('/usr/share/fonts/**/LiberationSans-Regular.ttf',recursive=True)+glob.glob(F+'LiberationSans-Regular.ttf')]
f=ImageFont.truetype(src[0],30) if src else ImageFont.load_default(30)
im=Image.new('RGB',(1400,1000),(250,249,246));g=ImageDraw.Draw(im)
for i,t in enumerate(T): g.text((110,120+i*110),t,font=f,fill=(35,35,40))
g.text((110,600),'Ø38.10',font=f,fill=(35,35,40))
q=Image.new('RGB',(200,44),(250,249,246));ImageDraw.Draw(q).text((10,4),'76.20',font=f,fill=(35,35,40));im.paste(q.rotate(90,expand=True),(600,620))
im.save(O+'/sharp.jpg',quality=88)
d=im.filter(ImageFilter.GaussianBlur(3.1)).point(lambda v:int(v*.62));d.save(O+'/blur.jpg',quality=75)`, OUT, FONT, JSON.stringify(TRUE)], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const strip = (w) => w.replace(/^[.,;:()"']+|[.,;:()"']+$/g, ''), share = (words) => { const have = words.map(strip), want = TRUE.join(' ').split(/\s+/).map(strip); let n = 0; for (const w of want) { const i = have.indexOf(w); if (i >= 0) { have.splice(i, 1); n++; } } return n / want.length; };
for (const mobile of [false, true]) {
  const T = mobile ? '[phone]' : '[desktop]', ctx = await b.newContext({ ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 900 } }), serviceWorkers: 'block' });
  let cut = false, fetched = 0; if (!WK) await ctx.route(/vendor\/reader\/.*\.gz/, (q) => { if (cut) return q.abort(); fetched++; q.continue(); });
  const fresh = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio); await p.waitForTimeout(300); return p; };
  const photo = async (p, f) => { await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')); await p.setInputFiles('#fileImages', `${OUT}/${f}.jpg`); await p.waitForSelector('#sheet[data-kind="photos"]'); await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400); };
  const read = async (p, careful) => { await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('[data-act="ocr-run"]'); if (careful !== undefined) { const c = p.locator('[data-act="ocr-careful"]'); if ((await c.isChecked()) !== careful) await c.click(); } await p.click('[data-act="ocr-run"]'); await p.waitForSelector('.ocr-result', { timeout: 240000 }); return { words: await p.evaluate(() => window.__pdfstudio.S.pages[0].ocr?.words || []), msg: await p.locator('.ocr-result').innerText() }; };
  let p = await fresh(); await photo(p, 'blur');
  let a = await read(p); const s0 = share(a.words.map(w => w.t)); ok(fetched === 0 && a.words.every(w => !w.d), `${T} as before without it: nothing is fetched, no words are marked (${(s0 * 100).toFixed(0)}% read)`);
  const offer = await p.locator('[data-act="ocr-careful-again"]').count();
  if (!WK && !mobile) { cut = true; if (offer) await p.click('[data-act="ocr-careful-again"]'); else await read(p, true).catch(() => { }); await p.waitForFunction(() => /could not be fetched/.test(document.querySelector('.ocr-result')?.textContent || ''), null, { timeout: 120000 }).catch(() => { }); ok(/could not be fetched/.test(await p.locator('.ocr-result').innerText()) && await p.evaluate(() => window.__pdfstudio.S.pages[0].ocr.words.length > 10), `${T} no connection: says so, and the usual reader does it`); cut = false; }
  ok(offer === 1, `${T} a page read badly offers careful reading`); await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('[data-act="ocr-run"]');
  let c = await read(p, true); const s1 = share(c.words.map(w => w.t)); ok(s1 >= 0.9 && s1 > s0 + 0.15, `${T} careful reading: ${(s1 * 100).toFixed(0)}% of the words right, ${(s0 * 100).toFixed(0)}% without it (“${c.words.slice(0, 12).map(w => w.t).join(' ')}…”)`);
  const nums = ['20418', '$1,286.40', '3,000', '101.62', '38.10', '609.6', '12.70', '0.125'], hit = nums.filter(n => c.words.some(w => strip(w.t) === n)); ok(hit.length >= 7, `${T} …numbers: ${hit.length} of ${nums.length}`);
  ok(c.words.some(w => w.t === 'Ø38.10'), `${T} …Ø38.10 keeps its Ø`); const up = c.words.find(w => strip(w.t) === '76.20'); ok(up && Math.abs(up.b[1] - up.a[1]) > 3 * Math.abs(up.b[0] - up.a[0]), `${T} …a number written upwards is found, and lies upwards (${up?.a} → ${up?.b})`);
  const wrongUnmarked = c.words.filter(w => /\d/.test(w.t) && !w.d && !TRUE.join(' ').split(/\s+/).map(strip).includes(strip(w.t)) && !['Ø38.10', '76.20'].includes(w.t)); ok(!wrongUnmarked.length, `${T} …no wrong number goes unmarked (${wrongUnmarked.map(w => w.t)})`);
  // the words to check
  const left = c.words.filter(w => w.d).length; if (left) {
    await p.click('[data-act="ocr-check"]'); await p.waitForSelector('[data-doubt]'); await p.waitForFunction(() => document.querySelector('.doubt-pic canvas'), null, { timeout: 20000 }); const n = await p.locator('[data-doubt]').count(); ok(n === left, `${T} ${n} words to check, each with its picture`);
    const ink = await p.evaluate(() => { const v = document.querySelector('.doubt-pic canvas'), d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } return hi - lo; }); ok(ink > 60, `${T} …the picture shows the word (${ink})`);
    const inp = p.locator('[data-doubt] input').first(); await inp.fill('Checked-1'); await p.locator('[data-act="doubt-ok"]').first().click(); await p.waitForTimeout(500); const w = await p.evaluate(() => window.__pdfstudio.S.pages[0].ocr.words); ok(w.some(x => x.t === 'Checked-1' && !x.d) && w.filter(x => x.d).length === left - 1, `${T} a word corrected there is the page's word now`);
    await p.click('[data-act="doubts-all"]'); await p.waitForTimeout(300); ok(await p.evaluate(() => !window.__pdfstudio.S.pages[0].ocr.words.some(w => w.d)), `${T} “The rest is right” clears the marks`); await p.evaluate(() => window.__pdfstudio.undo?.()); 
  } else ok(true, `${T} (nothing doubtful on this page)`);
  // the saved copy finds them
  const txt = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (let i = 0; i < o.bytes.length; i += 8192) t += String.fromCharCode(...o.bytes.subarray(i, i + 8192)); return btoa(t); }); fs.writeFileSync(`${OUT}/o.pdf`, Buffer.from(txt, 'base64')); const out = spawnSync('pdftotext', ['-layout', `${OUT}/o.pdf`, '-'], { encoding: 'utf8' }).stdout; ok(/bearing housing/.test(out) && /609\.6/.test(out), `${T} saved: the words are in the PDF`);
  // kept: the next time without a connection
  if (!WK) { const f0 = fetched; cut = true; await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.close(); p = await fresh(); await photo(p, 'sharp'); c = await read(p); const s2 = share(c.words.map(w => w.t)); ok(fetched === f0 && s2 >= 0.97, `${T} the next time it runs without a connection, on by itself (${(s2 * 100).toFixed(0)}%)`); cut = false; }
  // shut down while it read: off the next time, and said
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; const k = Object.keys(localStorage).find(k => /\.reader$/.test(k)); localStorage.setItem(k + '.busy', String(Date.now())); window.addEventListener('pagehide', () => localStorage.setItem(k + '.busy', String(Date.now()))); }); await p.reload(); await p.waitForFunction(() => window.__pdfstudio); await photo(p, 'sharp'); await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('[data-act="ocr-run"]');
  ok(!(await p.locator('[data-act="ocr-careful"]').isChecked()) && /closed the page/.test(await p.locator('#sheetBody').innerText()), `${T} a page shut down while it read: careful reading is off and says why`);
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await ctx.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\ncareful: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);

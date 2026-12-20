// 3.7.0 / 1.14.0: long scans. The page on screen comes first; a fling past many pages draws only where it stops; saving does not unpack the pages' pictures;
// Edit text reads the page in view and the next few, and others when they are turned to; the open file's bytes stay as they were. node tests/bigfile.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/bigfile${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
const r = spawnSync('python3', ['-c', `
import sys,io,glob,numpy as np
from PIL import Image,ImageDraw,ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
f=ImageFont.truetype(glob.glob('/usr/share/fonts/**/LiberationSans-Regular.ttf',recursive=True)[0],34);n=np.random.default_rng(1).normal(0,3,(2200,1700)).astype(np.int16)
c=canvas.Canvas(sys.argv[1]+'/big.pdf',pagesize=(612,792))
for p in range(60):
    im=Image.new('L',(1700,2200),245);d=ImageDraw.Draw(im)
    if p!=3:
        for i in range(12): d.text((170,200+i*90),'Page %d line %d the pump is started with the valve closed'%(p+1,i+1),font=f,fill=30)
    a=np.clip(np.asarray(im).astype(np.int16)+n,0,255).astype(np.uint8);b=io.BytesIO();Image.fromarray(a).convert('RGB').save(b,'JPEG',quality=72);b.seek(0);c.drawImage(ImageReader(b),0,0,612,792);c.showPage()
c.save()`, OUT], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await (await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio); await p.setInputFiles('#fileOpen', `${OUT}/big.pdf`); await p.waitForFunction(() => { const A = window.__pdfstudio; return A.S.pages.length === 60 && document.querySelector('#busy').hidden && A.V.views.get(A.S.pages[0].key)?.drawn; }, null, { timeout: 60000 }); await p.waitForTimeout(3000); // (the pages next to the first are drawn ahead meanwhile)
// count what pdf.js is asked for
await p.evaluate(async () => { const A = window.__pdfstudio, P = Object.getPrototypeOf(await A.S.sources[0].pdf.getPage(1)); window.did = { render: [], getOperatorList: [] }; for (const k in did) { const o = P[k]; P[k] = function (...a) { did[k].push(this.pageNumber); return o.apply(this, a); }; } });
const clear = () => p.evaluate(() => { did.render.length = did.getOperatorList.length = 0; }), drawn = (n) => p.waitForFunction((n) => { const A = window.__pdfstudio; return A.V.views.get(A.S.pages[n].key)?.drawn; }, n, { timeout: 30000 }).then(() => true, () => false);
await p.evaluate(() => document.querySelectorAll('.page')[30].scrollIntoView()); const j = await drawn(30), first = await p.evaluate(() => did.render[0]); ok(j && Math.abs(first - 31) <= 1, `a jump to page 31: the page in view is drawn first (drawn first: page ${first})`);
await p.waitForTimeout(1500); await clear(); for (let i = 30; i < 56; i += 2) { await p.evaluate((i) => document.querySelectorAll('.page')[i].scrollIntoView(), i); await p.waitForTimeout(40); } const s = await drawn(54); await p.waitForTimeout(1200); const list = await p.evaluate(() => did.render); ok(s && list.length <= 14 && list.filter(n => n > 33 && n < 49).length <= 6, `a fling over 26 pages draws where it stops, not what it flew past (${list.join()})`);
const all = await p.evaluate(async () => { const A = window.__pdfstudio, o = []; for (let i = 40; i < 60; i += 3) { document.querySelectorAll('.page')[i].scrollIntoView(); const t = performance.now(); while (!A.V.views.get(A.S.pages[i].key).drawn && performance.now() - t < 9000) await new Promise(r => setTimeout(r, 30)); o.push(A.V.views.get(A.S.pages[i].key).drawn); } return o; }); ok(all.every(Boolean), 'turned to one by one, every page comes');
// saving
await clear(); const sv = await p.evaluate(async () => { const A = window.__pdfstudio, h = async () => [...new Uint8Array(await crypto.subtle.digest('SHA-256', A.S.sources[0].bytes))].join(), a = await h(); A.S.pages[0].rot = 90; const t = performance.now(), r = await A.save.buildPdf(), ms = performance.now() - t; A.S.pages[0].rot = 0; let s = ''; for (let i = 0; i < r.bytes.length; i += 8192) s += String.fromCharCode(...r.bytes.subarray(i, i + 8192)); return { ms, ops: did.getOperatorList.length, same: a === await h(), b: btoa(s) }; }); fs.writeFileSync(`${OUT}/out.pdf`, Buffer.from(sv.b, 'base64'));
ok(sv.ops <= 2, `saving does not unpack the pages' pictures (${sv.ops} asked for; ${Math.round(sv.ms)} ms)`); ok(sv.same, 'the open file itself is left as it was'); const q = spawnSync('qpdf', ['--check', `${OUT}/out.pdf`], { encoding: 'utf8' }); ok(q.error || q.status === 0, 'the saved file is sound');
// Edit text: the page in view, the next few, and others as they are turned to; the empty page 4 is passed over
await p.evaluate(() => { const A = window.__pdfstudio; document.querySelectorAll('.page')[1].scrollIntoView(); }); await p.waitForTimeout(700); await clear(); await p.evaluate(() => { window.__pdfstudio.setTab('edit', true); window.__pdfstudio.setTool('edittext'); });
const read = () => p.evaluate(() => window.__pdfstudio.S.pages.map((e, i) => e.ocr?.words?.length ? i + 1 : 0).filter(Boolean)); await p.waitForFunction(() => window.__pdfstudio.S.pages.some(e => e.ocr?.words?.length), null, { timeout: 90000 }); const r1 = await read(), looked = await p.evaluate(() => new Set(did.render).size); ok(Math.abs(r1[0] - 2) <= 1 && looked < 12, `the page in view is read first (${r1}), not all 60 looked at before (${looked})`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.filter(e => e.ocr?.words?.length).length >= 4, null, { timeout: 120000 }).catch(() => { }); await p.waitForTimeout(9000); const r2 = await read(); ok(r2.length >= 4 && r2.length <= 7 && !r2.includes(4), `then the next few, and no more (${r2})`);
await p.evaluate(() => document.querySelectorAll('.page')[40].scrollIntoView()); await p.waitForFunction(() => window.__pdfstudio.S.pages.slice(39, 43).some(e => e.ocr?.words?.length), null, { timeout: 90000 }).catch(() => { }); const r3 = await read(); ok(r3.some(n => n >= 40 && n <= 43), `turned to page 41: that one is read (${r3})`);
ok(!errs.length, 'no errors ' + errs.slice(0, 2).join(' | ')); console.log(`\n${good} passed, ${bad} failed`); await b.close(); process.exit(bad ? 1 : 0);

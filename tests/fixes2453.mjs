// 2.45.3: (1) unsaved-work recovery: an edit made just before the page closes is kept (what is typed is taken in and
// the copy kept as the page goes); a copy holding no change says so; a scanned page with a number comes back. (2) A
// photo page (Photos to PDF) saved and opened here again is still a photo page – Adjust works, its margins kept.
// (3) Off the iPhone, picking a colour returns to the text. (4) The back gesture steps back inside the app first.
// node tests/fixes2453.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2453'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const here = (f) => new URL(f, import.meta.url).pathname;
let r = spawnSync('python3', [here('./flow-fixture.py'), `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
spawnSync('python3', ['-c', `from PIL import Image, ImageDraw\nim=Image.new('RGB',(1500,2000),(90,85,80)); d=ImageDraw.Draw(im); d.rectangle((200,200,1300,1800),fill=(235,226,205))\nfor i in range(20): d.rectangle((300,300+i*70,1100,320+i*70),fill=(30,30,30))\nim.save('${OUT}/pg.jpg', quality=92)\nim2=Image.new('RGB',(1200,900),(200,210,230)); ImageDraw.Draw(im2).rectangle((100,100,1100,800),outline=(20,20,20),width=8); im2.save('${OUT}/photo.jpg', quality=92)`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
// ---- (1) recovery ----
{ const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); /* (as in a new tab: the copy is offered; the same tab gets it back by itself – slip.mjs) */ const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(400);
  const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /^Clean the gauge/.test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
  await p.mouse.click(...pt); await p.waitForSelector('textarea');
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.value = t.value.replace('gauge', 'fixture'); t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(150); await p.reload(); // (closed a moment after typing, the text still open)
  await p.waitForSelector('[data-act="recover-restore"]', { timeout: 10000 }); await p.click('[data-act="recover-restore"]');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 15000 }); await p.waitForTimeout(500);
  const kept = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.some(o => /Clean the fixture/.test(o.text || '')));
  ok(kept, 'an edit typed a moment before the page closed (the text still open) comes back');
  ok(/with your changes/.test(await p.textContent('#toast')), 'and it says the changes came back');
  // a copy that holds no change: said so, not "with your changes"
  // (made by hand: the copy taken as if the page closed before any change was kept) – changed on the start screen
  await p.goto(BASE); await p.waitForSelector('[data-act="recover-restore"]', { timeout: 10000 });
  await p.evaluate(() => { const key = Object.keys(localStorage).find(k => k.startsWith('pdfstudio.recoverLast')), v = JSON.parse(localStorage.getItem(key) || 'null'); if (v) { v.edits = 0; v.t = Date.now() + 60000; v.state.pages[0].objs = []; localStorage.setItem(key, JSON.stringify(v)); } });
  await p.reload(); await p.waitForSelector('[data-act="recover-restore"]', { timeout: 10000 }); await p.click('[data-act="recover-restore"]'); await p.waitForTimeout(1500);
  ok(/no changes had been kept yet/.test(await p.textContent('#toast')), `a copy with no change says so ("${(await p.textContent('#toast')).slice(0, 70)}…")`);
  await ctx.close(); }
// a scan with a number
{ const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); /* (as in a new tab: the copy is offered; the same tab gets it back by itself – slip.mjs) */ const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileScan', `${OUT}/pg.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(300);
  await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]'); await p.click('#sheet [data-act="scan-add"]');
  await p.waitForSelector('#sheet [data-act="scan-done"]', { timeout: 30000 }); await p.click('#sheet [data-act="scan-done"]');
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[0].objs.push({ id: 'b1', type: 'marker', n: 1, rect: [200, 300, 224, 324], color: '#d00000', text: '1' }); S.dirty = true; window.__pdfstudio.updateChrome?.(); });
  await p.waitForTimeout(2600); await p.reload();
  await p.waitForSelector('[data-act="recover-restore"]', { timeout: 10000 }); await p.click('[data-act="recover-restore"]'); await p.waitForTimeout(2000);
  const back = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return e ? { scan: !!e.scan, number: e.objs.some(o => o.type === 'marker'), base: e.objs.some(o => o.base && window.__pdfstudio.S.assets.get(o.asset)) } : null; });
  ok(back?.scan && back.number && back.base, `a scanned page with a number comes back whole (${JSON.stringify(back)}; ${(await p.textContent('#toast')).slice(0, 60)})`);
  await ctx.close(); }
// ---- (2) a photo page, saved and opened again ----
{ const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); /* (as in a new tab: the copy is offered; the same tab gets it back by itself – slip.mjs) */ const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')).catch(() => { });
  await p.setInputFiles('#fileImages', `${OUT}/photo.jpg`); await p.waitForSelector('#sheet[data-kind="photos"]');
  await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
  const before = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs[0].rect);
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await dl.saveAs(`${OUT}/photo.pdf`);
  await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/photo.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(1200);
  const after = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return { src: !!e.src, rect: e.objs[0]?.rect, base: !!e.objs[0]?.base }; });
  ok(!after.src && after.base && JSON.stringify(after.rect.map(Math.round)) === JSON.stringify(before.map(Math.round)), `a photo page opened again is still a photo page, margins kept (${JSON.stringify(after.rect?.map(Math.round))})`);
  await p.evaluate(() => window.__pdfstudio.Panels.action('lookpage'));
  ok(await p.waitForSelector('#sheet .look-modes', { timeout: 8000 }).then(() => true).catch(() => false), '…and Adjust works on it');
  await ctx.close(); }
// ---- (3) colour, off the iPhone ----
{ const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); /* (as in a new tab: the copy is offered; the same tab gets it back by itself – slip.mjs) */ const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(400);
  const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /^Clean the gauge/.test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
  await p.mouse.click(...pt); await p.waitForSelector('textarea'); await p.waitForTimeout(500);
  const st = await p.evaluate(async () => { const ci = document.querySelector('#propbar input[type=color]'); ci.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); ci.focus(); await new Promise(r => setTimeout(r, 50));
    for (const v of ['#aa0000', '#0000aa']) { ci.value = v; ci.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 40)); }
    ci.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 300)); return { open: !!document.querySelector('textarea'), focus: document.activeElement?.tagName }; });
  ok(st.open && st.focus === 'TEXTAREA', `a computer: after picking a colour the text is open and typing goes on (${JSON.stringify(st)})`);
  await ctx.close(); }
// ---- (4) the back gesture ----
{ const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); /* (as in a new tab: the copy is offered; the same tab gets it back by itself – slip.mjs) */ const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto('about:blank'); await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  const tab = () => p.evaluate(() => document.querySelector('.tab[aria-selected="true"]')?.dataset.tab);
  await p.click('.tab[data-tab="edit"]'); await p.waitForTimeout(200); await p.click('.tab[data-tab="comment"]'); await p.waitForTimeout(200);
  await p.evaluate(() => window.__pdfstudio.Panels.action('compress')); await p.waitForSelector('#sheet:not([hidden])');
  await p.goBack(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.querySelector('#sheet').hidden) && await tab() === 'comment', 'Back: the open sheet closes first (still in the app)');
  await p.goBack(); await p.waitForTimeout(400); ok(await tab() === 'edit', 'Back again: the tab before (Edit)');
  await p.goBack(); await p.waitForTimeout(400); ok(await tab() === 'view', '…and the one before that (View)');
  await p.goBack(); await p.waitForTimeout(800); ok(p.url() === 'about:blank', `with nothing left, Back leaves the app as before (${p.url()})`);
  await ctx.close(); }
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2453: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

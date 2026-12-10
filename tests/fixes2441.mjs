// 2.44.1 fixes. node tests/fixes2441.mjs [base]
// 1) Edit text on a picture page reads its words by itself (no OCR step), so they can be edited and searched;
// 2) dark words on a coloured button are read too (a second look against the colour around each word);
// 3) an icon before a line is left out of the line (it was edited into a "—"); 4) bold words stay bold when edited.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2441'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
let r = spawnSync('python3', [new URL('./fixes2441-fixture.py', import.meta.url).pathname, `${OUT}/app.png`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')).catch(() => { });
await p.setInputFiles('#fileImages', `${OUT}/app.png`); await p.waitForSelector('#sheet[data-kind="photos"]');
await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
ok(await p.evaluate(() => !window.__pdfstudio.S.pages[0].ocr), 'a photo page: no words yet');
await p.evaluate(() => window.__pdfstudio.setTool('edittext'));
const read = await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr?.words?.length > 3, null, { timeout: 120000 }).then(() => true).catch(() => false);
await p.waitForTimeout(1200);
ok(read, 'Edit text: the page is read by itself');
const toast = await p.evaluate(() => [...document.querySelectorAll('.toast,#toast')].map(t => t.textContent).join(' '));
ok(/Text read: \d+ words/.test(toast), `it says so ("${toast}")`);
const lines = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key).lines.filter(l => l.ocr).map(l => l.str); });
console.log(lines.join(' | '));
ok(lines.some(l => /Attach the drawing/.test(l)), 'dark words on a coloured button are read');
ok(lines.some(l => /Write the reading here/.test(l)) && lines.some(l => /Gauge Check Notes/.test(l)), 'grey and white words read');
const bore = lines.find(l => /Measure the bore/.test(l));
ok(bore && /^Measure/.test(bore), `the icon before a line is left out ("${bore}")`);
// edit the bold line
await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /Measure the bore/.test(l.str)); const [, vy] = pv.vp.convertToViewportPoint(L.x, L.rect[1]); document.querySelector('#scroller').scrollTop += pv.el.getBoundingClientRect().top + vy - 400; }); await p.waitForTimeout(500);
const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /Measure the bore/.test(l.str)); if (!L) return null; const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
let o = null;
if (pt) { await p.mouse.click(...pt); if (await p.waitForSelector('textarea', { timeout: 5000 }).catch(() => null)) {
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.value = t.value.replace('bore', 'shaft'); t.dispatchEvent(new Event('input', { bubbles: true })); }); await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  o = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit')); } }
ok(o && o.text === 'Measure the shaft again', `edited without the icon ("${o?.text}")`);
ok(o && o.bold === true, 'the bold line stays bold');
// a regular line is not made bold
const ed = async (re, from, to) => {
  await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); const [, vy] = pv.vp.convertToViewportPoint(L.x, L.rect[1]); document.querySelector('#scroller').scrollTop += pv.el.getBoundingClientRect().top + vy - 400; }, re); await p.waitForTimeout(400);
  const q = await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re);
  await p.mouse.click(...q); if (!(await p.waitForSelector('textarea', { timeout: 5000 }).catch(() => null))) return null;
  await p.evaluate(([a, b]) => { const t = document.querySelector('textarea'); t.value = t.value.replace(a, b); t.dispatchEvent(new Event('input', { bubbles: true })); }, [from, to]); await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  return p.evaluate((to) => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.text.includes(to)), to); };
const o2 = await ed('Pressure held', '3000', '3500'), o3 = await ed('Gauge Check', 'Notes', 'Log');
ok(o2 && !o2.bold, `a regular line stays regular (${o2?.text}, bold ${o2?.bold})`);
ok(o3 && o3.bold, `a bold title stays bold (${o3?.text}, bold ${o3?.bold})`);
ok(errs.length === 0, `no page errors ${JSON.stringify(errs)}`);
await b.close();
const n = results.filter(Boolean).length; console.log(`${n}/${results.length} passed`); process.exit(n === results.length ? 0 : 1);

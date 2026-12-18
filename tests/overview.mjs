// The pages panel: all pages at a glance from the top of a phone, at the side or along the top on a computer. And: long file
// names in Recent never make the start screen wider than the phone.
import fs from 'fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', SHOT = process.env.SHOT;
const OUT = fs.mkdtempSync('/tmp/over-'); let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const make = async (name, n) => { const d = await PL.PDFDocument.create(), f = await d.embedFont('Helvetica'); for (let i = 1; i <= n; i++) { const g = d.addPage([612, 792]); g.drawText(`Page ${i}`, { x: 60, y: 690, size: 48, font: f }); for (let y = 640; y > 80; y -= 22) g.drawText('Some words to fill the page so that it looks like a letter', { x: 60, y, size: 15, font: f }); } fs.writeFileSync(`${OUT}/${name}.pdf`, await d.save()); return `${OUT}/${name}.pdf`; };
const doc = await make('Report', 23), longs = [await make('Air India Web Booking eTicket (ODBFBZ) - A VERY LONG PASSENGER NAME AND ROUTE FOR THE TRIP 2026', 1), await make('averylongnamewithoutanyspacesinitwhatsoeverwhichcannotbewrappedanywhereatall_final_v12_signed', 2), doc];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [w, h] of [[390, 844], [360, 740], [768, 1024], [1280, 800]]) {
  const phone = w < 900, tag = `[${w} px]`, c = await b.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
  const open = async (f, n) => { await p.setInputFiles('#fileOpen', f); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n && document.querySelector('#busy').hidden, n, { timeout: 30000 }); await p.waitForTimeout(400); };
  for (const [i, f] of longs.entries()) { await open(f, [1, 2, 23][i]); await p.evaluate(() => window.__pdfstudio.Panels.action('close')); await p.waitForFunction(() => !window.__pdfstudio.S.pages.length); }
  await p.waitForFunction(() => document.querySelectorAll('.recent-item').length === 3, null, { timeout: 9000 }); await p.waitForTimeout(300);
  const m = await p.evaluate(() => { const s = document.querySelector('#scroller'); return { over: s.scrollWidth - s.clientWidth, right: Math.max(...[...document.querySelectorAll('.home button, .recent-item')].map(e => e.getBoundingClientRect().right)), w: innerWidth }; });
  ok(m.over <= 0 && m.right <= m.w, `${tag} Recent with very long file names: the start screen stays inside the screen (${m.over} px too wide, last button ends at ${Math.round(m.right)} of ${m.w})`); if (SHOT) await p.screenshot({ path: `${SHOT}-${w}-home.png` });
  await open(doc, 23);
  const head = await p.evaluate(() => { const v = [...document.querySelectorAll('#top > *')].filter(e => !e.hidden && e.offsetWidth && !e.classList.contains('spacer')).map(e => e.getBoundingClientRect()); return { right: Math.max(...v.map(r => r.right)), over: v.some((r, i) => i && r.left < v[i - 1].right - 0.5), title: document.querySelector('#docTitle').offsetWidth }; });
  ok(head.right <= w && !head.over && head.title >= 40, `${tag} the top bar fits with its new button (ends at ${Math.round(head.right)}, name ${head.title} px)`);
  const hit = (s) => phone ? p.tap(s) : p.click(s); await hit('#btnSidebar'); await p.waitForSelector('.sb-thumb img'); await p.waitForTimeout(700);
  const g = () => p.evaluate(() => { const s = document.querySelector('#sidebar'), r = s.getBoundingClientRect(), t = document.querySelector('#top').getBoundingClientRect(), T = [...document.querySelectorAll('.sb-thumb')].map(e => e.getBoundingClientRect()); return { btns: Math.max(...[...s.querySelectorAll('.sb-head button')].map(e => e.getBoundingClientRect().right)) - r.left, gap: Math.round(r.top - t.bottom), w: r.width, h: r.height, n: T.length, row: T.filter(x => Math.abs(x.bottom - T[0].bottom) < 3).length, pics: document.querySelectorAll('.sb-thumb img').length, sTop: document.querySelector('#scroller').getBoundingClientRect().top - t.bottom, count: document.querySelector('#sbCount').textContent, over: document.querySelector('#sbBody').scrollWidth - document.querySelector('#sbBody').clientWidth }; });
  let a = await g(); if (SHOT) await p.screenshot({ path: `${SHOT}-${w}-over.png` });
  if (!phone) { ok(a.w < 260 && a.row === 1 && a.btns <= a.w, `${tag} on a computer it opens at the side first (${a.w} px wide)`); await p.click('#sbDock'); await p.waitForTimeout(800); a = await g(); if (SHOT) await p.screenshot({ path: `${SHOT}-${w}-top.png` }); ok(a.w > 1000 && a.row === 23 && a.sTop >= a.h - 1, `${tag} …and one button moves it along the top: all pages in a row, the page itself below it (${Math.round(a.h)} px tall)`); }
  else ok(a.gap <= 1 && a.w === w && a.row >= 4 && a.over <= 0 && a.h <= h * 0.72 && a.pics >= 8, `${tag} it drops from the top bar: ${a.row} pages in each row, ${a.pics} pictures drawn, ${Math.round(a.h)} px tall`);
  ok(a.n === 23 && a.count === '23 pages', `${tag} every page is there, with the count (${a.count})`);
  await hit('.sb-thumb[data-page="6"]'); await p.waitForTimeout(900);
  const j = await p.evaluate(() => ({ cur: window.__pdfstudio.V.current, open: !document.querySelector('#sidebar').hidden })); ok(j.cur === 6 && j.open === !phone, `${tag} a tap on page 7 goes there${phone ? ' and puts the panel away' : ''} (page ${j.cur + 1})`);
  if (phone) { await hit('#btnSidebar'); await p.waitForTimeout(400); const cur = await p.evaluate(() => [...document.querySelectorAll('.sb-thumb')].findIndex(x => x.classList.contains('cur'))); await p.touchscreen.tap(w / 2, h * 0.82); await p.waitForTimeout(250); ok(cur === 6 && await p.evaluate(() => document.querySelector('#sidebar').hidden), `${tag} opened again it marks the page you are on; a tap on the document closes it`); }
  else { await p.reload(); await p.waitForSelector('.tile'); await open(doc, 23); await p.click('#btnSidebar'); await p.waitForTimeout(400); ok((await g()).w > 1000, `${tag} the choice of top is remembered`); await p.click('#sbDock'); await p.waitForTimeout(300); ok((await g()).w < 260, `${tag} …and it goes back to the side`); }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`); await c.close();
}
await b.close(); console.log(`\noverview: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);

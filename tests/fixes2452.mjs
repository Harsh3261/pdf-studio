// 2.45.2: the tools tray on a phone – tools used lately on other tabs one tap away (Recent), and a "More" heading over
// the less common tools of a tab. node tests/fixes2452.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2452'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.evaluate(() => localStorage.removeItem('pdfstudio.recentTools'));
await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
const tab = async (id) => { await p.tap(`.tab[data-tab="${id}"]`); await p.waitForSelector('#tray:not([hidden])'); };
await tab('edit');
ok(!(await p.$('#tray .tray-recent')), 'nothing used yet: no Recent row');
await p.tap('#tray .tool[data-t="text"]'); await p.waitForTimeout(200); // (Add text, on the Edit tab)
await tab('comment'); await p.tap('#tray .tool[data-t="highlight"]'); await p.waitForTimeout(200);
await tab('edit');
const rec = await p.evaluate(() => [...document.querySelectorAll('#tray .tray-recent .tool')].map(b => b.dataset.t));
ok(rec[0] === 'highlight' && !rec.includes('text'), `on the Edit tab, Recent shows Highlight (used on Comment) and not this tab's own tools (${JSON.stringify(rec)})`);
await p.tap('#tray .tray-recent .tool[data-t="highlight"]'); await p.waitForTimeout(300);
const st = await p.evaluate(() => ({ tool: window.__pdfstudio.V.tool, tab: document.querySelector('.tab[aria-selected="true"]')?.dataset.tab, tray: !document.querySelector('#tray').hidden }));
ok(st.tool === 'highlight' && st.tab === 'comment' && !st.tray, `one tap: Highlight on, its tab shown, the tray closed (${JSON.stringify(st)})`);
await tab('sign');
const more = await p.evaluate(() => { const m = document.querySelector('#tray .tray-more'); if (!m) return null; const after = []; let n = m.nextElementSibling; while (n && !n.classList.contains('tray-more')) { if (n.dataset.t) after.push(n.dataset.t); n = n.nextElementSibling; } return after; });
ok(more && more[0] === '@findfields', `Fill & Sign: a "More" heading over the less common tools (${JSON.stringify(more)})`);
const shape = await p.evaluate(() => { const m = document.querySelector('#tray .tray-more').getBoundingClientRect(), g = document.querySelector('#tray .tray-grid').getBoundingClientRect(); return m.width > g.width * 0.9; });
ok(shape, '…the heading spans the whole tray');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2452: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

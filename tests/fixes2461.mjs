// 2.46.0: in two columns whose lines share baselines across a narrow gutter (22 pt), a paragraph opens whole – the line across
// the gutter was taken for a label ("Wi-Fi® is a …", 2.45.8) and the paragraph stopped at the tapped line; letters a
// LaTeX font (CMR10 …) lacks are set in the serif stand-in, not the sans one. node tests/fixes2461.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2461'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./fixes2461-fixture.py', import.meta.url).pathname, `${OUT}/c.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/c.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(700);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key)?.lines?.length; });
const open = (re) => p.evaluate(async (re) => { const { S, V, Panels } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); Panels.editLine(pv, L); await new Promise(r => setTimeout(r, 400)); const ta = document.querySelector('textarea'); const v = ta?.value; ta?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise(r => setTimeout(r, 300)); return v?.replace(/\s+/g, ' '); }, re);
let t = await open('^few lines, each set');
ok(t && t.startsWith('Right column paragraph') && t.endsWith('short closing line.') && !/left column/.test(t), `right column, second line: the whole right paragraph (${JSON.stringify(t?.slice(0, 40))} … ${JSON.stringify(t?.slice(-20))})`);
t = await open('^the page beside');
ok(t && t.startsWith('The left column') && t.endsWith('trouble at all.') && !/Right column/.test(t), 'left column, second line: the whole left paragraph');
const fam = await p.evaluate(async () => { const m = await import('./js/fontid.js'); return ['ABCDEF+CMR10', 'CMBX12', 'CMTI10', 'LMRoman10-Regular', 'SFRM1000', 'CMSS10', 'CMTT10'].map(n => m.identifyFont(n).family).join(' '); });
ok(fam === 'serif serif serif serif serif sans mono', `LaTeX fonts by their style: ${fam}`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2461: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

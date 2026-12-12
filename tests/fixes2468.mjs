// 2.46.7: every markup can be see-through from the bar – numbers and balloons (their fill), underline and strike,
// notes, added text (highlights, drawings, shapes, stamps and pictures had it). The Balloon tool sets new balloons'
// fill in its bar (it was only in the spec sheet, which "Later" never opens). Saved as shown. node tests/fixes2468.mjs
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2468'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `from reportlab.pdfgen import canvas\nc = canvas.Canvas('${OUT}/a.pdf')\nfor i in range(12): c.drawString(72, 720 - 20 * i, 'Drawing note line %d with a dimension 25.4 mm' % i)\nc.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.balloonLook'); localStorage.removeItem('pdfstudio.props'); } catch { } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/a.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
const v = await p.evaluate(() => [...document.querySelectorAll('script[type=module]')].map(s => s.src).find(s => /app\.js/.test(s))?.split('v=')[1] || '');
const setRange = (label, val) => p.evaluate(([label, val]) => { const r = [...document.querySelectorAll('#propbar input[type=range]')].find(x => (x.getAttribute('aria-label') || x.closest('.rng, label, .grp')?.textContent || '').includes(label)); if (!r) return false; r.value = String(val); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [label, val]);
const hasRange = (label) => p.evaluate((label) => [...document.querySelectorAll('#propbar input[type=range]')].some(x => (x.getAttribute('aria-label') || x.closest('.rng, label, .grp')?.textContent || '').includes(label)), label);
const tapAt = async (x, y) => { const pt = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [a, c] = pv.vp.convertToViewportPoint(x, y); const r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + c]; }, [x, y]); await p.mouse.click(...pt); await p.waitForTimeout(250); };
const last = (type) => p.evaluate((type) => { const o = window.__pdfstudio.S.pages[0].objs.filter(o => o.type === type).at(-1); return o && JSON.parse(JSON.stringify(o)); }, type);
const select = (id) => p.evaluate(async ([id, v]) => { const T = await import(`./js/tools.js?v=${v}`), A = await import(`./js/app.js?v=${v}`); window.__pdfstudio.setTool('select'); T.select(window.__pdfstudio.S.pages[0].key, id); A.renderProps(); }, [id, v]);
// Number tool: fill set before placing
await p.evaluate(() => window.__pdfstudio.setTab('comment')); await p.evaluate(() => window.__pdfstudio.setTool('marker')); await p.waitForTimeout(200);
ok(await setRange('Fill', 0.3), 'Number tool: a Fill (see-through) setting before placing');
await tapAt(420, 500); let m = await last('marker');
ok(m && m.alpha === 0.3 && m.ink === m.color, `a new number takes it, faint fill with its figure in its colour (alpha ${m?.alpha}, figure ${m?.ink})`);
await select(m.id); await p.waitForTimeout(200); await setRange('Fill', 0.8); await p.waitForTimeout(200); m = await last('marker');
ok(m.alpha === 0.8 && m.ink === '#ffffff', 'a selected number: its fill from the bar (strong again: white figure)');
// Balloon tool: fill for new balloons, also with "Later" (no sheet)
await p.evaluate(() => { localStorage.setItem('pdfstudio.balloonAsk', 'later'); }); await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(250);
ok(await setRange('Fill', 0.4), 'Balloon tool: a Fill setting in its bar');
ok(await p.evaluate(() => JSON.parse(localStorage.getItem('pdfstudio.balloonLook') || '{}').alpha) === 0.4, '…kept for the next balloons');
await p.evaluate(async (v) => { const st = await import(`./js/state.js?v=${v}`); st.balloonNext.ask = false; }, v);
await tapAt(150, 600); const bl = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon); return o && { alpha: o.alpha, sheet: !document.querySelector('#sheet').hidden }; });
ok(bl && bl.alpha === 0.4 && !bl.sheet, `a balloon placed with "Later": no sheet, and the fill set in the bar (${bl?.alpha})`);
// underline / strike, note, added text: a slider each
const markup = await p.evaluate(async (v) => { const { S } = window.__pdfstudio; const e = S.pages[0], o = { id: 'mk1', type: 'markup', sub: 'underline', color: '#e5383b', quads: [[72, 700, 300, 700, 300, 712, 72, 712]], opacity: 1 }; e.objs.push(o); return o.id; }, v);
await select(markup); ok(await hasRange('Opacity'), 'underline: Opacity in the bar (it was only on highlights)');
await setRange('Opacity', 0.5); ok((await last('markup')).opacity === 0.5, '…and it takes');
const note = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0], o = { id: 'nt1', type: 'note', rect: [500, 700, 520, 720], rot: 0, color: '#ffd84d', text: 'check' }; e.objs.push(o); return o.id; });
await select(note); await setRange('Opacity', 0.5); await p.waitForTimeout(200);
ok((await last('note')).opacity === 0.5 && await p.evaluate(() => document.querySelector('.ovl g[opacity="0.5"]') != null), 'a note: Opacity in the bar, shown see-through on the page');
const txt = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0], o = { id: 'tx1', type: 'text', rect: [72, 300, 300, 320], rot: 0, text: 'Added remark', size: 12, family: 'helvetica', color: '#1d4ed8' }; e.objs.push(o); return o.id; });
await select(txt); ok(await hasRange('Opacity'), 'added text: Opacity in the bar');
await setRange('Opacity', 0.6);
// saved: the see-through values are in the file
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const chk = spawnSync('python3', ['-c', `
import pikepdf, re
p = pikepdf.open('${OUT}/out.pdf'); pg = p.pages[0]
annots = [ (str(a.get('/Subtype')), float(a.get('/CA', 1))) for a in pg.get('/Annots', []) ]
gs = sorted(set(round(float(v.get('/ca', 1)), 2) for v in pg.Resources.get('/ExtGState', {}).values() if '/ca' in v))
print(annots, gs)`], { encoding: 'utf8' }).stdout.trim();
ok(/'\/Text', 0\.5/.test(chk) && /'\/Underline', 0\.5/.test(chk) && /0\.8/.test(chk) && /0\.4/.test(chk) && /0\.6/.test(chk), `saved: note and underline at 50 %, the number's fill 80 %, the balloon's 40 %, the text 60 % (${chk})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2468: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

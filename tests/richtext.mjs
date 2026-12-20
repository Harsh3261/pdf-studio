// 2.41.2: bold, italic and colour on the words chosen while editing (a line, a paragraph, a text box); the rest keeps its
// look. Typing keeps each word's style; with nothing chosen, B styles the whole text. On screen and in the saved file.
// node tests/richtext.mjs [base]   (uses tests/tables-fixture.py's paragraph)
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/richtext'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./tables-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const chars = (f) => JSON.parse(spawnSync('python3', ['-c', `import pdfplumber,json
pg=pdfplumber.open('${f}').pages[0]; ws=pg.extract_words(extra_attrs=['fontname','non_stroking_color'])
print(json.dumps([[w['text'],w['fontname'],w['non_stroking_color'],w['top']] for w in ws]))`], { encoding: 'utf8' }).stdout || '[]');
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(900);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const tap = async (y, x) => { const pt = await p.evaluate(([y, x]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, x]); const go = () => mobile ? p.touchscreen.tap(...pt) : p.mouse.click(...pt); await go(); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await p.waitForTimeout(300); await go(); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); }; // (an edit already there: a first tap selects it)
  const choose = async (word) => { await p.evaluate((w) => { const t = document.querySelector('textarea'); t.focus(); const i = t.value.indexOf(w); t.setSelectionRange(i, i + w.length); t.dispatchEvent(new Event('select')); }, word); await p.waitForTimeout(300); };
  const press = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible' }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(300); };
  const obj = () => p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit'); return { spans: o.spans || null, bold: !!o.bold, text: o.text, open: !!document.querySelector('textarea') }; });
  ok(await tap(472, 100), `${tag} the paragraph opens`);
  await choose('ordinary'); await press('#propbar [aria-label="Bold"]');
  let o = await obj();
  ok(o.open && o.spans?.length === 3 && o.spans[1].t === 'ordinary' && o.spans[1].b && !o.spans[0].b && !o.spans[2].b, `${tag} B on “ordinary”: only that word bold, still typing (${JSON.stringify(o.spans?.map(z => [z.t.slice(0, 12), !!z.b]))})`);
  ok(await p.evaluate(() => document.querySelector('#propbar [aria-label="Bold"]').getAttribute('aria-pressed')) === 'true', `${tag} …B shows pressed for the chosen word`);
  await choose('paragraph'); await press('#propbar [aria-label="Italic"]');
  await choose('running'); await press('#propbar .sw[data-c="#c62828"], #propbar .sw[data-c="#d32f2f"], #propbar .sw[data-c="#e53935"]');
  o = await obj();
  const st = (w) => o.spans?.find(z => z.t === w) || {};
  ok(st('paragraph').i && !st('paragraph').b && st('running').c && !st('running').b, `${tag} I on “paragraph”, a colour on “running” (${JSON.stringify(o.spans?.filter(z => z.b || z.i || z.c))})`);
  const svg = await p.evaluate(() => { const ts = [...document.querySelectorAll('.obj-textedit tspan')]; const f = (w) => ts.find(t => t.textContent.includes(w)); return { b: f('ordinary')?.getAttribute('font-weight'), i: f('paragraph')?.getAttribute('font-style'), c: f('running')?.getAttribute('fill'), plain: f('This')?.getAttribute('font-weight'), ta: getComputedStyle(document.querySelector('textarea')).color, dock: document.querySelector('textarea').classList.contains('inl-dock'), bg: getComputedStyle(document.querySelector('textarea')).backgroundColor, ink: [...document.querySelectorAll('.inl-ink span')].some(q => getComputedStyle(q).color === 'rgb(198, 40, 40)'), inkbg: document.querySelector('.inl-ink') ? getComputedStyle(document.querySelector('.inl-ink')).backgroundColor : '', fs: parseFloat(getComputedStyle(document.querySelector('textarea')).fontSize) }; });
  ok(svg.b === '700' && svg.i === 'italic' && svg.c && svg.plain === '400' && (mobile ? svg.dock && svg.fs >= 16 && svg.ink && svg.inkbg === 'rgb(255, 255, 255)' : !svg.dock && svg.ta === 'rgba(0, 0, 0, 0)'), `${tag} shown on the page while typing${mobile ? ', typed in the large box docked at the top' : ''} (${JSON.stringify(svg)})`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); const i = t.value.indexOf('ordinary') + 'ordinary'.length; t.setSelectionRange(i, i); });
  await p.keyboard.type('ish'); await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' Extra words.');
  o = await obj();
  ok(st('ordinaryish').b && o.text.endsWith('Extra words.') && !o.spans.at(-1).b && st('paragraph').i, `${tag} typing: letters added to the bold word are bold, the rest keeps its look (${JSON.stringify(o.spans?.map(z => [z.t.slice(0, 14), !!z.b, !!z.i, z.c || '']))})`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f = `${OUT}/out-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f); await p.click('#sheetClose').catch(() => { });
  const W = chars(f), fw = (w) => W.find(x => x[3] < 370 && x[0].replace(/[^A-Za-z]/g, '') === w) || [];
  const red = (c) => Array.isArray(c) && c.length === 3 && c[0] > 0.6 && c[1] < 0.35 && c[2] < 0.35;
  ok(/Bold/i.test(fw('ordinaryish')[1]) && fw('text')[1] && !/Bold|Oblique|Italic/i.test(fw('text')[1]) && /Italic|Oblique/i.test(fw('paragraph')[1]) && red(fw('running')[2]) && !red(fw('text')[2]), `${tag} saved: bold, italic and colour on just those words (${JSON.stringify([fw('ordinaryish'), fw('paragraph'), fw('running'), fw('text')])})`);
  ok(W.filter(x => /ordinary/.test(x[0])).length === 1 && W.filter(x => x[0] === 'This' && x[3] < 370).length === 1, `${tag} saved: the old words taken out (one “ordinary”)`);
  // nothing chosen: B makes the whole text bold
  await tap(472, 100); await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(3, 3); t.dispatchEvent(new Event('select')); }); await p.waitForTimeout(300);
  await press('#propbar [aria-label="Bold"]'); o = await obj();
  ok((o.spans ? o.spans.every(z => z.b) : o.bold), `${tag} nothing chosen: B makes the whole text bold`);
  // a PDF's own font (no bold face): the bold word is set in its look-alike's bold, on screen and saved
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const yD = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.moved && /^Embedded/.test(o.text || '')); return o ? 400 + (o.flowDy || 0) : 400; }); // (pushed down by the edit above)
  ok(await tap(yD, 100), `${tag} a paragraph in the PDF's own font opens`);
  const fam = await p.evaluate(() => { const { S, state } = window.__pdfstudio; const o = S.pages[0].objs.at(-1); return { fam: o.family, doc: !!state.FAMILIES[o.family]?.doc }; });
  await choose('enough'); await press('#propbar [aria-label="Bold"]');
  const sv = await p.evaluate(() => { const t = [...document.querySelectorAll('.obj-textedit tspan')].find(t => t.textContent === 'enough'); return t ? [t.getAttribute('font-weight'), t.getAttribute('font-family')] : null; });
  ok(fam.doc && sv && sv[0] === '700', `${tag} …in its own font (${fam.fam}); “enough” shown bold (${JSON.stringify(sv)})`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  if (process.env.DBG && 0) console.log(JSON.stringify(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').map(o => ({ cover: o.cover.map(v => +v.toFixed(1)), dy: o.flowDy, moved: o.moved, para: o.para?.n, sp: !!o.spans, t: o.text.slice(0, 20), lid: o.lineId, lids: o.lineIds })))));
  const dl2 = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f2 = `${OUT}/out2-${mobile ? 't' : 'd'}.pdf`; await (await dl2).saveAs(f2); await p.click('#sheetClose').catch(() => { });
  const W2 = chars(f2), g = (w) => W2.find(x => x[0] === w) || [];
  ok(/Bold/i.test(g('enough')[1]) && g('Embedded')[1] && !/Bold/i.test(g('Embedded')[1]), `${tag} saved: “enough” bold, the rest in the regular face (${JSON.stringify([g('enough'), g('Embedded')])})`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`richtext: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

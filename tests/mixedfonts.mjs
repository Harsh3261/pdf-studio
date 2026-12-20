// 3.3.0: a line that mixes fonts, sizes and colours keeps the mix when it is edited – each part its own – and the words
// chosen while typing can be given another font or size, the rest left alone. On screen, in the saved file, opened again;
// a line pushed down, a paragraph, text carried to the next page, Find & replace. node tests/mixedfonts.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/mixedfonts${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./mixedfonts-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const words = (f, pg = 0) => JSON.parse(spawnSync('python3', ['-c', `import pdfplumber,json
ws=pdfplumber.open('${f}').pages[${pg}].extract_words(extra_attrs=['fontname','size','non_stroking_color'])
print(json.dumps([dict(t=w['text'],f=w['fontname'].split('+')[-1],s=round(w['size'],1),c=[round(float(v),2) for v in w['non_stroking_color']],x=round(w['x0'],1),b=round(w['bottom'],1)) for w in ws]))`], { encoding: 'utf8' }).stdout || '[]');
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }); const errs = [];
const start = async (mobile, file) => {
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, serviceWorkers: 'block', ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
  await p.setInputFiles('#fileOpen', file); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(1200);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(900);
  const at = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [vx, vy] = pv.vp.convertToViewportPoint(x, y); let r = pv.el.getBoundingClientRect(); const h = V.scroller.getBoundingClientRect(); if (r.top + vy < h.top + 130 || r.top + vy > h.bottom - 130) { V.scroller.scrollTop += r.top + vy - (h.top + h.height / 2); r = pv.el.getBoundingClientRect(); } return [r.left + vx, r.top + vy]; }, [x, y]);
  const tap = async (x, y) => { const q = await at(x, y); await p.waitForTimeout(150); mobile ? await p.touchscreen.tap(...q) : await p.mouse.click(...q); await p.waitForTimeout(1100); };
  const st = () => p.evaluate(() => { const A = window.__pdfstudio, o = A.S.pages[0].objs.find(o => o.id === A.S.editingId), ta = document.querySelector('.inl-ed'), F = (k) => (k && document.querySelector(`#propbar select[aria-label=Font] option[value="${k}"]`)?.textContent) || k || ''; return o && { text: o.text, fam: F(o.family), size: o.size, color: o.color, h: o.rect[3] - o.rect[1], sp: (o.spans || []).map(z => ({ t: z.t, f: F(z.f), z: z.z || 1, b: !!z.b, i: !!z.i, c: z.c || null })), sel: ta && ta.value.slice(ta.selectionStart, ta.selectionEnd), pos: ta?.selectionStart, font: document.querySelector('#propbar select[aria-label=Font]')?.selectedOptions[0]?.textContent, pt: document.querySelector('#propbar input[aria-label="Font size"]')?.value }; });
  const choose = async (w) => { await p.evaluate((w) => { const t = document.querySelector('.inl-ed'), i = t.value.indexOf(w); t.focus(); t.setSelectionRange(i, i + w.length); t.dispatchEvent(new Event('select')); }, w); await p.waitForTimeout(350); };
  const font = async (k) => { await p.evaluate(() => document.querySelector('.pb-more[aria-expanded="false"]')?.click()); /* (on a phone under •••) */ const f = p.locator('#propbar select[aria-label=Font]'); await f.focus(); await p.waitForTimeout(300); await f.selectOption(k); await p.waitForTimeout(600); };
  const size = async (v) => { const n = p.locator('#propbar input[aria-label="Font size"]'); await n.focus(); await p.waitForTimeout(300); await n.fill(String(v)); await n.press('Enter'); await p.waitForTimeout(600); };
  const save = async (n) => { const s = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (let i = 0; i < o.bytes.length; i += 8192) t += String.fromCharCode(...o.bytes.subarray(i, i + 8192)); return btoa(t); }); fs.writeFileSync(`${OUT}/${n}.pdf`, Buffer.from(s, 'base64')); return `${OUT}/${n}.pdf`; };
  const end = async () => { await p.evaluate(() => { const t = document.querySelector('.inl-ed'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); };
  return { p, ctx, at, tap, st, choose, font, size, save, end };
};
const part = (o, w) => o?.sp.find(z => z.t.includes(w)) || {}, W = (l, t) => l.find(x => x.t === t) || {};
for (const mobile of [false, true]) {
  const T = mobile ? '[phone]' : '[desktop]', A = await start(mobile, `${OUT}/t.pdf`), { p } = A;
  await A.tap(100, 704); let o = await A.st();
  ok(/Sans/.test(o?.fam) && /Mono/.test(part(o, 'HD-4417-B').f) && part(o, 'HD-4417-B').t.trim() === 'HD-4417-B' && !part(o, 'must').f, `${T} the line opens with each part in its own font (${o?.sp.map(z => z.t + '=' + z.f)})`);
  ok(part(o, 'inspected').b && /^#c/.test(part(o, 'inspected').c || '') && !part(o, 'before').c, `${T} …the red bold word red and bold, the rest not (${part(o, 'inspected').c})`);
  await A.end(); await p.keyboard.type(' OK', { delay: 30 }); o = await A.st();
  ok(o.text.endsWith('use. OK') && !o.sp.at(-1).f && o.sp.length === 5, `${T} typing on at the end keeps the mix`);
  await A.choose('HD-4417-B'); o = await A.st(); ok(/Mono/.test(o.font) && +o.pt === 12, `${T} a word chosen: the bar shows its own font and size (${o.font}, ${o.pt})`);
  await A.font('serif'); o = await A.st(); ok(/Tinos/.test(part(o, 'HD-4417-B').f) && o.sel === 'HD-4417-B' && !part(o, 'Part').f, `${T} another font: only that word, still chosen`);
  await A.size(15); o = await A.st(); ok(part(o, 'HD-4417-B').z === 1.25 && o.size === 12 && +o.pt === 15 && o.sel === 'HD-4417-B', `${T} another size: only that word (${o.size}, ×${part(o, 'HD-4417-B').z})`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  let w = words(await A.save('one' + (mobile ? 'm' : 'd')));
  ok(/Serif|Times/.test(W(w, 'HD-4417-B').f) && W(w, 'HD-4417-B').s === 15 && /Sans/.test(W(w, 'must').f) && W(w, 'must').s === 12 && Math.abs(W(w, 'Part').x - 72) < 0.6, `${T} saved: that word in the new font at 15 pt, its neighbours as they were (${W(w, 'HD-4417-B').f} ${W(w, 'HD-4417-B').s})`);
  ok(/Bold/.test(W(w, 'inspected').f) && W(w, 'inspected').c[0] > 0.7 && W(w, 'OK').x > 0 && w.filter(x => x.t === 'inspected').length === 1, `${T} …the red word still red and bold, once`);
  // undo
  await p.evaluate(() => { window.__pdfstudio.undo?.(); }); if (!mobile) { await p.keyboard.press('Control+z'); } await p.waitForTimeout(400);
  // sizes mixed
  await A.tap(90, 664); o = await A.st();
  if (!o) await p.screenshot({ path: '/tmp/ph.png' });
  ok(o?.text === 'Section 4 Torque limits see drawing' && Math.abs(part(o, 'Section').z * o.size - 16) < 0.1 && /Serif/.test(part(o, 'Section').f) && part(o, 'see').i, `${T} a larger start and smaller rest are one line, each at its size (${JSON.stringify(o?.sp.map(z => [z.t, z.z]))})`);
  await A.end(); await p.keyboard.type('s', { delay: 30 }); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  w = words(await A.save('two' + (mobile ? 'm' : 'd'))); ok(W(w, 'Section').s === 16 && W(w, 'Torque').s === 12 && /Italic/.test(W(w, 'drawings').f) && Math.abs(W(w, 'Torque').x - 135.3) < 1.2 && w.filter(x => x.t === 'Section').length === 1, `${T} saved with both sizes, in their places (${W(w, 'Section').s}, ${W(w, 'Torque').s}, x ${W(w, 'Torque').x})`);
  // the plain line
  await A.tap(90, 624); o = await A.st(); ok(o && !o.sp.length, `${T} a line in one font has nothing to keep apart`);
  await A.font('mono'); o = await A.st(); ok(/Cousine/.test(o?.fam || await p.evaluate(() => { const A = window.__pdfstudio; return A.S.pages[0].objs.find(x => x.text?.startsWith('A plain'))?.family === 'mono' ? 'Cousine' : ''; })), `${T} nothing chosen: the font is the whole line’s`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // the paragraph
  await A.tap(90, 548); o = await A.st();
  ok(o?.text.startsWith('The seal kit SK-90210') && /Mono/.test(part(o, 'SK-').f) && part(o, 'traveller').i && part(o, 'returned').b, `${T} a paragraph opens with its mix`);
  const h0 = o.h; await A.choose('traveller'); await A.size(22); o = await A.st(); ok(o.h > h0 + 8, `${T} a word made twice as large: its line takes more room (${h0.toFixed(0)} → ${o.h.toFixed(0)})`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(900);
  w = words(await A.save('par' + (mobile ? 'm' : 'd'))); ok(W(w, 'traveller').s === 22 && W(w, 'assembly').s === 11 && W(w, 'under').b > 312 + 8, `${T} …and the text below moves down for it (${W(w, 'under').b})`);
  ok(/Mono/.test(W(w, 'SK-90210').f) && /Bold/.test(W(w, 'returned').f), `${T} …the paragraph’s other parts as they were`);
  await A.ctx.close();
  if (!mobile) { // the saved file, opened and edited again
    const B = await start(false, `${OUT}/pard.pdf`); await B.tap(100, 704); o = await B.st();
    ok(part(o, 'inspected').b && part(o, 'inspected').c && o.sp.length >= 3, `the saved file opened again: the line still has its parts (${o?.sp.map(z => z.t)})`); await B.ctx.close();
  }
}
{ // cursor and choice with the mouse, where the letters really are
  const A = await start(false, `${OUT}/t.pdf`), { p } = A; await A.tap(100, 704);
  let q = await A.at(285, 704); await p.mouse.dblclick(...q); await p.waitForTimeout(300); ok((await A.st()).sel === 'inspected', 'double-click chooses the word under the pointer');
  for (const [x, i] of [[141.8, 12], [162.9, 15], [206.6, 21], [256, 30]]) { q = await A.at(x, 704); await p.mouse.click(...q); await p.waitForTimeout(450); const o = await A.st(); ok(Math.abs(o.pos - i) <= 0 && !o.sel, `a click at x ${x} puts the cursor at letter ${i} (${o.pos})`); const c = await p.evaluate(() => document.querySelector('.own-caret')?.getBoundingClientRect().left); ok(Math.abs(c - q[0]) < 6, '…and it is drawn there'); }
  const a = await A.at(141.5, 704), z = await A.at(206.4, 704); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...z, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(300); ok((await A.st()).sel === 'HD-4417-B', 'dragging over the part number chooses just it');
  await p.keyboard.type('XZ'); await p.waitForTimeout(300); ok(/Mono/.test(part(await A.st(), 'XZ').f), 'typed over: the new words take the look of the old'); await p.keyboard.press('Escape'); await A.ctx.close();
}
{ // a line pushed down by the one above, then edited itself; undo
  const A = await start(false, `${OUT}/t.pdf`), { p } = A; await A.tap(100, 704); await A.end(); await p.keyboard.type(' This sentence makes the line long enough to go on to a second one here.', { delay: 4 }); await p.keyboard.press('Escape'); await p.waitForTimeout(900);
  const dy = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.moved && o.text.startsWith('Section'))?.flowDy || 0); ok(dy < -8, `the line below moved down (${dy.toFixed(1)})`);
  await A.tap(90, 664 + dy); await A.tap(90, 664 + dy); let o = await A.st(); // (the first tap selects it)
  ok(/Serif/.test(part(o, 'Section').f) && part(o, 'see').i, 'tapped where it is now: it still has its mix'); await A.end(); await p.keyboard.type('!'); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  const w = words(await A.save('moved')); ok(W(w, 'Section').s === 16 && /Italic/.test(W(w, 'drawing!').f) && /Mono/.test(W(w, 'HD-4417-B').f), 'saved: both lines keep theirs'); await A.ctx.close();
}
{ // carried to the next page
  const A = await start(false, `${OUT}/t.pdf`), { p } = A; await p.evaluate(() => { const { V } = window.__pdfstudio; V.scroller.scrollTop = 600; }); await p.waitForTimeout(300); await A.tap(90, 84); let o = await A.st(); ok(o?.text.startsWith('The seal kit'), 'the paragraph at the foot of the page opens');
  await p.evaluate(() => { const t = document.querySelector('.inl-ed'); t.setSelectionRange(0, 0); }); await p.keyboard.type('One more sentence is put in front here so the paragraph no longer fits on its page at all. And another follows so that the last lines must go on to the next page of it. ', { delay: 2 }); await p.keyboard.press('Escape'); await p.waitForTimeout(1500);
  const c = await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.filter(o => o.carried).map(o => (o.spans || []).map(z => [z.t, !!z.f, !!z.b]))); ok(c.flat().some(z => /returned/.test(z[0]) && z[1] && z[2]), `the part that goes to the next page keeps its looks (${JSON.stringify(c).slice(0, 160)})`);
  const w = words(await A.save('carry'), 1); ok(/Bold/.test(W(w, 'returned').f), '…and in the saved file'); await A.ctx.close();
}
{ // Find & replace
  const A = await start(false, `${OUT}/t.pdf`), { p } = A; await p.evaluate(() => window.__pdfstudio.setTab('edit', true)); await p.waitForTimeout(200); await p.locator('button', { hasText: 'Find & replace' }).first().click(); await p.waitForTimeout(400);
  await p.locator('[data-rep="find"]').fill('must be'); await p.locator('[data-act="rep-find"]').click(); await p.waitForTimeout(900); await p.evaluate(() => { const i = [...document.querySelectorAll('#sheet input.field')][1]; i.value = 'has to be'; i.dispatchEvent(new Event('input')); }); await p.locator('[data-act="rep-apply"]').click(); await p.waitForTimeout(900);
  const w = words(await A.save('rep')); ok(W(w, 'has').x > 0 && /Mono/.test(W(w, 'HD-4417-B').f) && /Bold/.test(W(w, 'inspected').f) && W(w, 'inspected').c[0] > 0.7, 'words replaced in a mixed line: the others keep their look'); await A.ctx.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nmixedfonts: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);

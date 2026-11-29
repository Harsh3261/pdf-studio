// Description formatting in Photo Report: bold / italic on selected words, font + size, real faces in the PDF.
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH1 = process.env.PHOTO1 || 'icons/icon-512.png';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function run(mobile, out) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="report"]');
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(200); };
  await click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Formatting test');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="first-photo"]')]);
  await fc.setFiles([PH1]); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
  // tap the description under the photo
  const dpt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages[1], d = e.objs.find(o => o.description), pv = V.views.get(e.key); const [vx, vy] = pv.vp.convertToViewportPoint((d.rect[0] + d.rect[2]) / 2, d.rect[3] - 5); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; });
  if (mobile) await p.touchscreen.tap(...dpt); else await p.mouse.click(...dpt);
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.activeElement?.classList.contains('desc-ed')), `${tag} description opens its own editor`);
  ok(await p.isVisible('#sheet button[aria-label="Bold"]') && await p.isVisible('#sheet button[aria-label="Italic"]') && await p.isVisible('#sheet select[aria-label="Font"]') && await p.isVisible('#sheet button[aria-label="12 point"]'), `${tag} B / I / font / size controls in the editor`);
  await p.keyboard.type('Bold word and italic word in a serif font.');
  const selectWord = (w) => p.evaluate((w) => { const ed = document.querySelector('.desc-ed'); const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let n; while ((n = walker.nextNode())) { const i = n.nodeValue.indexOf(w); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; } } return false; }, w);
  ok(await selectWord('Bold'), `${tag} select "Bold"`); await click('#sheet button[aria-label="Bold"]');
  ok(await selectWord('italic'), `${tag} select "italic"`); await click('#sheet button[aria-label="Italic"]');
  ok(await p.evaluate(() => document.activeElement?.classList.contains('desc-ed')), `${tag} editor stays open while formatting`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  const spans = await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.find(o => o.description).spans);
  const bold = spans.filter(s => s.b).map(s => s.t.trim()).join('|'), ital = spans.filter(s => s.i).map(s => s.t.trim()).join('|');
  ok(bold === 'Bold' && ital === 'italic', `${tag} only the selected words are formatted (bold: "${bold}", italic: "${ital}")`);
  // a family without italic/bold: honest, no faking
  await p.selectOption('#propbar select[aria-label="Font"]', 'pacifico'); await p.waitForTimeout(250);
  ok(await p.isDisabled('#propbar button[aria-label="Bold"]') && await p.isDisabled('#propbar button[aria-label="Italic"]') && /no bold or italic face/i.test(await p.textContent('#propbar')), `${tag} Pacifico: B/I disabled with a plain note`);
  await p.selectOption('#propbar select[aria-label="Font"]', 'merriweather'); await p.waitForTimeout(250);
  await click('#propbar button[aria-label="12 point"]');
  const d = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[1].objs.find(o => o.description); return { family: o.family, size: o.size }; });
  ok(d.family === 'merriweather' && d.size === 12, `${tag} font Merriweather, 12 pt`);
  // screen uses the real faces
  const faces = await p.evaluate(() => [...document.querySelectorAll('.page .ovl tspan')].filter(t => /Bold|italic/.test(t.textContent)).map(t => `${t.textContent.trim()}:${t.getAttribute('font-family')}:${t.getAttribute('font-weight')}:${t.getAttribute('font-style')}`));
  ok(faces.some(f => f.startsWith('Bold:"Merriweather":700')) && faces.some(f => f.startsWith('italic:"Merriweather":400:italic')), `${tag} screen draws the real faces (${faces.join(', ')})`);
  await click('#reportbar .rb[data-t="@pdf"]'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  await dl.saveAs(out); console.log(`${tag} saved ${out}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false, '/tmp/desc-desk.pdf'); await run(true, '/tmp/desc-touch.pdf');
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);

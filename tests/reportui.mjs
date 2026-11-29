// Photo Report refinements: the description gets its own roomy editor (live under the photo, fit check, undo), the
// title-page summary uses it too, and page navigation: ‹  Page X of N  › always visible + a page list (one tap to any page).
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH = [process.env.PHOTO1 || 'icons/icon-512.png', process.env.PHOTO2 || 'icons/icon-192.png', process.env.PHOTO1 || 'icons/icon-512.png'];
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const LONG = 'This description is deliberately long to check the fit warning. '.repeat(13).trim();
async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="report"]');
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(220); };
  const tapAt = async (x, y) => { if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(300); };
  const label = () => p.textContent('#reportnav .rn-lab');
  const cur = () => p.evaluate(() => window.__pdfstudio.V.current);
  await click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Navigation test');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="first-photo"]')]);
  await fc.setFiles(PH); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 4, null, { timeout: 15000 }); await p.waitForTimeout(700);

  // ---- navigation ----
  ok(await p.isVisible('#reportnav') && /^Page 2 of 4/.test(await label()) && /Photo 1/.test(await label()), `${tag} nav shows "${(await label()).trim()}"`);
  await click('#reportnav [data-act="next"]');
  ok(await cur() === 2 && /^Page 3 of 4/.test(await label()) && /Photo 2/.test(await label()), `${tag} › goes to the next page ("${(await label()).trim()}")`);
  await click('#reportnav [data-act="next"]');
  ok(await cur() === 3 && await p.isDisabled('#reportnav [data-act="next"]'), `${tag} last page: › disabled`);
  await click('#reportnav [data-act="prev"]'); await click('#reportnav [data-act="prev"]'); await click('#reportnav [data-act="prev"]');
  ok(await cur() === 0 && await p.isDisabled('#reportnav [data-act="prev"]') && /^Page 1 of 4/.test(await label()) && /Title/.test(await label()), `${tag} ‹ back to the title page; ‹ disabled there ("${(await label()).trim()}")`);
  await click('#reportnav .rn-lab');
  const cards = await p.$$eval('#sheet[data-kind="rpages"] .rpage', n => n.map(x => x.querySelector('.pl').textContent));
  ok(cards.length === 4 && cards[0] === '1 · Title' && cards[3] === '4 · Photo 3', `${tag} page list: ${cards.join(' | ')}`);
  ok(await p.$$eval('#sheet .rpage img', n => n.length) === 3, `${tag} page list shows each photo`);
  await click('#sheet .rpage[data-page="3"]');
  const vis = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const r = V.views.get(S.pages[3].key).el.getBoundingClientRect(), s = V.scroller.getBoundingClientRect(); return r.top < s.bottom - 100 && r.bottom > s.top + 100; });
  ok(await cur() === 3 && vis && await p.isHidden('#sheet') && /^Page 4 of 4/.test(await label()), `${tag} one tap on page 4 jumps there ("${(await label()).trim()}")`);
  // the label tracks scrolling too
  await p.evaluate(() => { const { S, V } = window.__pdfstudio; V.scroller.scrollTop = V.views.get(S.pages[1].key).el.offsetTop + 30; }); await p.waitForTimeout(400);
  ok(/^Page 2 of 4/.test(await label()), `${tag} scrolling updates it ("${(await label()).trim()}")`);

  // a resize (the iPhone keyboard opening/closing does this) must not switch the report section to another tool
  const vs = p.viewportSize(); await p.setViewportSize({ width: vs.width, height: vs.height - 300 }); await p.waitForTimeout(400); await p.setViewportSize(vs); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.__pdfstudio.V.tool) === 'select', `${tag} after a resize the report section keeps its tool (${await p.evaluate(() => window.__pdfstudio.V.tool)})`);
  // ---- description editor ----
  const descPt = (pi) => p.evaluate((pi) => { const { S, V } = window.__pdfstudio; const e = S.pages[pi], d = e.objs.find(o => o.description), pv = V.views.get(e.key); const [vx, vy] = pv.vp.convertToViewportPoint((d.rect[0] + d.rect[2]) / 2, (d.rect[1] + d.rect[3]) / 2); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, pi);
  await tapAt(...await descPt(1));
  const ed = await p.evaluate(() => { const e = document.querySelector('#sheet[data-kind="desc"] .desc-ed'); if (!e) return null; const r = e.getBoundingClientRect(); return { focus: document.activeElement === e, h: r.height, fs: parseFloat(getComputedStyle(e).fontSize), title: document.querySelector('#sheetTitle').textContent, prop: getComputedStyle(document.querySelector('#propbar')).display }; });
  ok(ed && ed.focus && ed.title === 'Description · photo 1', `${tag} tapping the description opens its own editor ("${ed?.title}"), typing straight away`);
  ok(ed && ed.h >= (mobile ? 300 : 300) && ed.fs >= 16, `${tag} roomy typing area: ${ed?.h.toFixed(0)} px tall, ${ed?.fs}px text`);
  ok(ed && ed.prop === 'none', `${tag} no second set of controls under it (item bar hidden while typing)`);
  await p.keyboard.type('Crack along the weld seam, see marker 1.');
  const live = await p.evaluate(() => { const { S } = window.__pdfstudio; const d = S.pages[1].objs.find(o => o.description); const shown = [...document.querySelectorAll('.page .ovl text, .page .ovl tspan')].some(t => /Crack along the weld seam/.test(t.textContent)); return { text: d.text, shown, open: !document.querySelector('#sheet').hidden }; });
  ok(live.open && live.text === 'Crack along the weld seam, see marker 1.' && live.shown, `${tag} renders under the photo while typing (before Done)`);
  ok(/Fits on the page/.test(await p.textContent('#sheet .desc-fit')), `${tag} fit check: "${(await p.textContent('#sheet .desc-fit')).trim()}"`);
  await click('#sheet [data-act="desc-done"]');
  ok(await p.isHidden('#sheet') && await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.find(o => o.description).text) === 'Crack along the weld seam, see marker 1.', `${tag} Done closes it; the description stays`);
  ok(await p.evaluate(() => !window.__pdfstudio.V.selected) && await p.isHidden('#propbar button[aria-label="Bold"]'), `${tag} after Done nothing stays selected (no leftover toolbar)`);
  // the open editor follows the page arrows
  await tapAt(...await descPt(2)); await p.waitForTimeout(200);
  const t1 = await p.textContent('#sheetTitle');
  if (!mobile) { await click('#reportnav [data-act="prev"]'); await p.waitForTimeout(300); }
  else await p.evaluate(() => document.querySelector('#reportnav [data-act="prev"]').click()); // (the bar hides under the phone keyboard)
  await p.waitForTimeout(300);
  ok(/photo 2/.test(t1) && await p.textContent('#sheetTitle') === 'Description · photo 1' && await p.evaluate(() => document.activeElement?.classList.contains('desc-ed')), `${tag} ‹ while editing photo 2's description → the editor switches to photo 1's ("${t1}" → "${await p.textContent('#sheetTitle')}")`);
  ok(await p.evaluate(() => document.querySelector('.desc-ed').textContent) === 'Crack along the weld seam, see marker 1.', `${tag}   and shows photo 1's text`);
  await click('#sheet [data-act="desc-done"]');
  // a selection left on a page is dropped when you move to another page
  await tapAt(...await descPt(1)); // one tap on a written description selects it
  const selBefore = await p.evaluate(() => window.__pdfstudio.V.selected);
  if (await p.isVisible('#sheet')) await click('#sheet [data-act="desc-done"]');
  await click('#reportnav [data-act="next"]'); await p.waitForTimeout(300);
  ok(selBefore && await p.evaluate(() => !window.__pdfstudio.V.selected) && await p.isHidden('#propbar button[aria-label="Bold"]'), `${tag} changing page clears the selection and its toolbar`);
  await click('#btnUndo');
  ok(await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.find(o => o.description).text) === '', `${tag} one undo removes the whole edit`);
  await click('#btnRedo');
  // long text at 16 pt: honest warning; smaller size fits again
  await tapAt(...await descPt(2));
  await click('#sheet button[aria-label="16 point"]');
  await p.evaluate((t) => { const e = document.querySelector('.desc-ed'); e.focus(); document.execCommand('insertText', false, t); }, LONG); await p.waitForTimeout(300);
  const w16 = await p.textContent('#sheet .desc-fit'), warn = await p.evaluate(() => document.querySelector('#sheet .desc-fit').classList.contains('warn'));
  ok(warn && /Too long for this page/.test(w16), `${tag} too long at 16 pt: "${w16.trim()}"`);
  await click('#sheet button[aria-label="11 point"]');
  ok(/Fits on the page/.test(await p.textContent('#sheet .desc-fit')), `${tag} at 11 pt it fits again`);
  ok(await p.evaluate(() => document.activeElement?.classList.contains('desc-ed')), `${tag} size buttons keep the keyboard/typing focus`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  ok(await p.isHidden('#sheet'), `${tag} Escape closes the editor`);
  // the title-page summary uses the same editor
  await p.evaluate(() => { window.__pdfstudio.V.scroller.scrollTop = 0; }); await p.waitForTimeout(250);
  const spt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages[0], d = e.objs.find(o => o.summary), pv = V.views.get(e.key); const [vx, vy] = pv.vp.convertToViewportPoint((d.rect[0] + d.rect[2]) / 2, (d.rect[1] + d.rect[3]) / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; });
  await tapAt(...spt);
  ok(await p.textContent('#sheetTitle') === 'Report summary' && await p.evaluate(() => document.activeElement?.classList.contains('desc-ed')), `${tag} the summary opens the same editor ("Report summary")`);
  await p.keyboard.type('Three photos from the inspection.');
  await click('#sheet [data-act="desc-done"]');
  ok(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.summary).text) === 'Three photos from the inspection.', `${tag} summary saved`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nreportui: ${results.filter(Boolean).length}/${results.length} passed`);

// Photo Report section: title → add photo → mark it → description under it → add page → make PDF (desktop + phone touch).
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH1 = process.env.PHOTO1 || 'icons/icon-512.png';
const PH2 = process.env.PHOTO2 || 'icons/icon-192.png';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function run(mobile, title, out) {
  const tag = `[${mobile ? 'phone touch' : 'desktop'}${title ? '' : ' · blank title'}]`;
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="report"]');
  const tap = async (x, y) => { if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(250); };
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(150); };
  // point on page pi at fractions of its image object's box (or page if no image)
  const onImg = (pi, fx, fy, noScroll) => p.evaluate(([pi, fx, fy, ns]) => {
    const { S, V } = window.__pdfstudio; const e = S.pages[pi], pv = V.views.get(e.key);
    const im = e.objs.find(o => o.type === 'image'); const r0 = im ? im.rect : [0, 0, e.blank.w, e.blank.h];
    const [vx, vy] = pv.vp.convertToViewportPoint(r0[0] + (r0[2] - r0[0]) * fx, r0[3] - (r0[3] - r0[1]) * fy);
    if (!ns) V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2;
    const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy];
  }, [pi, fx, fy, !!noScroll]);
  const drag = async (pi, a, bb) => {
    await onImg(pi, (a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2); const [x1, y1] = await onImg(pi, ...a, true), [x2, y2] = await onImg(pi, ...bb, true);
    if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [[x1, y1]]); for (let i = 1; i <= 12; i++) await t('touchMove', [[x1 + (x2 - x1) * i / 12, y1 + (y2 - y1) * i / 12]]); await t('touchEnd', []); }
    else { await p.mouse.move(x1, y1); await p.mouse.down(); await p.mouse.move(x2, y2, { steps: 12 }); await p.mouse.up(); }
    await p.waitForTimeout(250);
  };
  const objs = (pi) => p.evaluate((pi) => window.__pdfstudio.S.pages[pi].objs.map(o => ({ type: o.type, sub: o.sub, color: o.color, edge: o.edge, ink: o.ink, n: o.n, text: o.text, outline: o.outline, ph: o.placeholder || '' })), pi);
  // 1) start a report, give it a title
  await click('.tile[data-tile="report"]');
  ok(await p.isVisible('#sheet input[aria-label="Report title"]') && await p.isVisible('#sheet [data-act="first-photo"]'), `${tag} start screen asks for the title, with "Add first photo"`);
  if (title) await p.fill('#sheet input[aria-label="Report title"]', title);
  // 2) add a picture
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="first-photo"]')]);
  await fc.setFiles([PH1]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 15000 }); await p.waitForTimeout(700);
  ok(await p.evaluate(() => document.body.classList.contains('report-mode')) && await p.isVisible('#reportbar') && await p.isHidden('#tabs'),
    `${tag} report section: title page + photo page, one bottom bar (${(await p.$$eval('#reportbar .rb span', n => n.map(x => x.textContent))).join(' · ')})`);
  // 3) mark the picture
  await click('#reportbar .rb[data-t="ellipse"]'); await drag(1, [0.3, 0.3], [0.6, 0.6]);
  await click('#reportbar .rb[data-t="arrow"]'); await drag(1, [0.9, 0.1], [0.62, 0.32]);
  await click('#reportbar .rb[data-t="marker"]'); await tap(...await onImg(1, 0.2, 0.2)); await tap(...await onImg(1, 0.8, 0.8));
  await click('#reportbar .rb[data-t="text"]'); await tap(...await onImg(1, 0.15, 0.9));
  await p.waitForSelector('.inl-ed'); await p.keyboard.type('Label on photo'); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  let o = await objs(1);
  const circle = o.find(x => x.type === 'shape'), arrow = o.find(x => x.type === 'line'), marks = o.filter(x => x.type === 'marker'), label = o.find(x => x.text === 'Label on photo');
  ok(circle?.color === '#ffd400' && circle?.edge === '#1a1a1a' && arrow?.color === '#ffd400' && arrow?.edge, `${tag} circle + arrow default to bright yellow with a dark edge`);
  ok(marks.map(m => m.n).join() === '1,2' && marks[0].ink === '#111111', `${tag} Point places numbers 1, 2 (dark number on yellow)`);
  ok(label && label.outline === '#1a1a1a' && label.color === '#ffd400', `${tag} text on the photo is yellow with a dark outline`);
  // colour is pickable
  await click('#reportbar .rb[data-t="ellipse"]');
  await click('#propbar .sw[data-c="#00e5ff"]');
  await drag(1, [0.05, 0.05], [0.2, 0.2]);
  o = await objs(1); ok(o.filter(x => x.type === 'shape').some(x => x.color === '#00e5ff'), `${tag} markup colour can be changed (cyan circle)`);
  await click('#reportbar .rb[data-t="ellipse"]'); // toggle back to select
  // 4) description directly under the photo
  const dpt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages[1], d = e.objs.find(o => o.description), pv = V.views.get(e.key); const [vx, vy] = pv.vp.convertToViewportPoint((d.rect[0] + d.rect[2]) / 2, d.rect[3] - 5); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; });
  await tap(...dpt);
  ok(await p.evaluate(() => document.activeElement?.classList.contains('desc-ed')) && await p.isVisible('#sheet[data-kind="desc"]'), `${tag} one tap under the photo opens the description editor`);
  await p.keyboard.type('Description written under the photo. It is long enough that it has to wrap onto a second line across the page width.');
  await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  const geo = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[1]; const im = e.objs.find(o => o.type === 'image'), d = e.objs.find(o => o.description); return { gap: im.rect[1] - d.rect[3], lines: window.__pdfstudio.state.layoutLines(d).length }; });
  ok(geo.gap > 0 && geo.gap < 20 && geo.lines >= 2, `${tag} description sits directly under the photo (gap ${geo.gap.toFixed(1)} pt, ${geo.lines} lines)`);
  // 5) add another page
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), click('#reportbar .rb[data-t="@photo"]')]);
  await fc2.setFiles([PH2]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3, null, { timeout: 15000 });
  ok(true, `${tag} Add photo adds page 3`);
  await click('#btnUndo'); const u = await p.evaluate(() => window.__pdfstudio.S.pages.length); await click('#btnRedo');
  ok(u === 2 && (await p.evaluate(() => window.__pdfstudio.S.pages.length)) === 3, `${tag} undo/redo of added page`);
  // 6) make the PDF
  await click('#reportbar .rb[data-t="@pdf"]');
  await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const name = await p.inputValue('#sheet .big-in');
  ok(name === (title || 'Photo report'), `${tag} Make PDF opens the save screen, named "${name}"`);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  await dl.saveAs(out); console.log(`${tag} saved ${out}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false, 'Test report title', '/tmp/report-desk.pdf');
await run(true, 'Test report title', '/tmp/report-touch.pdf');
await run(false, '', '/tmp/report-blank.pdf');
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);

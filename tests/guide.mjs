const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="guide"]');
  const at = (i, fx, fy, noScroll) => p.evaluate(([i, fx, fy, ns]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); if (!ns) V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * fy - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy]; }, [i, fx, fy, !!noScroll]);
  const tap = async (x, y) => { if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(250); };
  const tapAt = async (fx, fy) => tap(...await at(0, fx, fy));
  const drag = async (a, bb) => {
    await at(0, (a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2); const [x1, y1] = await at(0, ...a, true), [x2, y2] = await at(0, ...bb, true);
    if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [[x1, y1]]); for (let i = 1; i <= 12; i++) await t('touchMove', [[x1 + (x2 - x1) * i / 12, y1 + (y2 - y1) * i / 12]]); await t('touchEnd', []); }
    else { await p.mouse.move(x1, y1); await p.mouse.down(); await p.mouse.move(x2, y2, { steps: 12 }); await p.mouse.up(); }
    await p.waitForTimeout(250);
  };
  const pick = async (tab, tool) => { await p.click(`.tab[data-tab="${tab}"]`); if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); } else await p.click(`#toolstrip .tool[data-t="${tool}"]`); await p.waitForTimeout(150); };
  const objs0 = () => p.evaluate(() => window.__pdfstudio.S.pages[0].objs.map(o => ({ type: o.type, text: o.text, n: o.n, wrap: !!o.wrapW, ph: o.placeholder || '' })));
  // 1) guide from 2 photos
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.tile[data-tile="guide"]')]);
  await fc.setFiles([process.env.PHOTO1 || 'icons/icon-192.png', process.env.PHOTO2 || 'icons/icon-512.png']);
  await p.waitForFunction(() => document.querySelectorAll('.pcard img').length === 2);
  ok(await p.isVisible('#sheet .chk:has-text("Title line")'), `${tag} guide options shown (title, step numbers)`);
  await p.click('.save-actions .btn.primary');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
  let o = await objs0();
  ok(o.map(x => x.type).join() === 'text,image,panel,text,text' && o[3].text === 'Step 1' && o[4].ph.startsWith('Tap to write'), `${tag} page layout: ${o.map(x => x.type + (x.text ? '(' + x.text + ')' : '')).join(', ')}`);
  // 2) caption: one tap starts writing, long text wraps
  const cap = await p.evaluate(() => { const { S } = window.__pdfstudio; const c = S.pages[0].objs[4]; return [(c.rect[0] + 20 - 0) / S.pages[0].blank.w, 1 - (c.rect[3] - 4) / S.pages[0].blank.h]; });
  await tapAt(cap[0], cap[1]);
  ok(await p.evaluate(() => document.activeElement?.classList.contains('inl-ed')), `${tag} one tap on the caption opens the editor`);
  const long = 'Check the rod end for burrs after machining. Measure the thread pitch diameter with the master plug and record the result on the inspection sheet before release.';
  await p.keyboard.type(long); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  const lines = await p.evaluate(() => window.__pdfstudio.state.layoutLines(window.__pdfstudio.S.pages[0].objs[4]).length);
  ok(lines >= 2, `${tag} caption wraps inside the band (${lines} lines)`);
  // 3) title
  const tt = await p.evaluate(() => { const { S } = window.__pdfstudio; const c = S.pages[0].objs[0]; return [(c.rect[0] + 20) / S.pages[0].blank.w, 1 - (c.rect[3] - 6) / S.pages[0].blank.h]; });
  await tapAt(tt[0], tt[1]); await p.keyboard.type('Rod end inspection'); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  // 4) markup on the photo
  await pick('comment', 'ellipse'); await drag([0.3, 0.25], [0.5, 0.38]);
  await pick('comment', 'arrow'); await drag([0.75, 0.15], [0.52, 0.3]);
  await pick('comment', 'marker'); await tapAt(0.22, 0.2); await tapAt(0.6, 0.45);
  // banner nit: with the text tool on, a tap on the hint pill must reach the page
  await pick('edit', 'text');
  const bb = await (await p.$('#banner')).boundingBox();
  const onPage = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const r = V.views.get(S.pages[0].key).el.getBoundingClientRect(); return x > r.left && x < r.right && y > r.top && y < r.bottom; }, [bb.x + 20, bb.y + bb.height / 2]);
  if (onPage) { await tap(bb.x + 20, bb.y + bb.height / 2); ok(await p.evaluate(() => document.activeElement?.classList.contains('inl-ed')), `${tag} tap on the hint pill reaches the page`); await p.keyboard.type('Burr'); await p.keyboard.press('Escape'); await p.waitForTimeout(250); }
  else { await tapAt(0.62, 0.12); await p.keyboard.type('Burr'); await p.keyboard.press('Escape'); await p.waitForTimeout(250); console.log(`${tag} (hint pill not over the page at this scroll; banner pass-through checked by CSS)`); }
  o = await objs0();
  const markers = o.filter(x => x.type === 'marker').map(x => x.n);
  ok(markers.join() === '1,2', `${tag} numbered markers count up: ${markers.join(',')}`);
  ok(o.some(x => x.type === 'shape') && o.some(x => x.type === 'line') && o.some(x => x.text === 'Burr'), `${tag} circle, arrow and text label on the photo`);
  const n = o.length; await p.click('#btnUndo'); await p.waitForTimeout(200);
  ok((await objs0()).length === n - 1, `${tag} undo works`); await p.click('#btnRedo'); await p.waitForTimeout(200);
  // 5) save
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  ok((await p.inputValue('#sheet .big-in')) === 'Photo guide', `${tag} file named "Photo guide"`);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const out = `/tmp/guide-${mobile ? 'touch' : 'desk'}.pdf`; await dl.saveAs(out); console.log(`${tag} saved ${out}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);

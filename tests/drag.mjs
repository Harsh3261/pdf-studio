// Drag fix: placed items win the touch; the page photo never moves; drags follow the finger exactly (desktop + touch).
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH1 = process.env.PHOTO1 || 'icons/icon-512.png';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function run(mobile, flow) {
  const tag = `[${mobile ? 'phone touch' : 'desktop'} · ${flow}]`;
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile');
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(150); };
  let pi;
  if (flow === 'Photo Report') {
    await click('.tile[data-tile="report"]');
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="first-photo"]')]);
    await fc.setFiles([PH1]); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); pi = 1;
  } else {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('.tile[data-tile="photos"]')]);
    await fc.setFiles([PH1]); await p.waitForFunction(() => document.querySelectorAll('.pcard img').length === 1); await click('.save-actions .btn.primary');
    await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); pi = 0;
  }
  await p.waitForTimeout(600);
  const onImg = (fx, fy) => p.evaluate(([pi, fx, fy]) => { const { S, V } = window.__pdfstudio; const e = S.pages[pi], pv = V.views.get(e.key); const im = e.objs.find(o => o.type === 'image' && o.base); const [vx, vy] = pv.vp.convertToViewportPoint(im.rect[0] + (im.rect[2] - im.rect[0]) * fx, im.rect[3] - (im.rect[3] - im.rect[1]) * fy); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 60 || r0.top + vy > sr.bottom - 60) V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, fx, fy]);
  await p.evaluate((pi) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); V.scroller.scrollTop = pv.el.offsetTop - 20; }, pi); await p.waitForTimeout(250);
  const tapAt = async (x, y) => { if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(250); };
  // add text on the photo
  if (flow === 'Photo Report') await click('#reportbar .rb[data-t="text"]');
  else { await click('.tab[data-tab="edit"]'); if (mobile) { if (await p.isHidden('#tray')) await click('.tab[data-tab="edit"]'); await click('#tray .tool[data-t="text"]'); } else await click('#toolstrip .tool[data-t="text"]'); }
  await tapAt(...await onImg(0.3, 0.4)); await p.waitForSelector('.inl-ed'); await p.keyboard.type('Drag me'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  if (flow !== 'Photo Report') { await click('.tab[data-tab="edit"]'); if (mobile) { if (await p.isHidden('#tray')) await click('.tab[data-tab="edit"]'); await click('#tray .tool[data-t="select"]'); } else await click('#toolstrip .tool[data-t="select"]'); }
  const get = (pred) => p.evaluate(([pi, pred]) => { const o = window.__pdfstudio.S.pages[pi].objs.find(new Function('o', 'return ' + pred)); return o && o.rect.slice(); }, [pi, pred]);
  const center = async (pred) => p.evaluate(([pi, pred]) => { const { S, V } = window.__pdfstudio; const e = S.pages[pi], o = e.objs.find(new Function('o', 'return ' + pred)), pv = V.views.get(e.key); const [vx, vy] = pv.vp.convertToViewportPoint((o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 120 || r0.top + vy > sr.bottom - 120) V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, pred]);
  // drag with per-step tracking: the item must follow the finger exactly at every step
  const dragItem = async (pred, dx, dy, label) => {
    const imgBefore = await get('o.base');
    const r0 = await get(pred); const [x0, y0] = await center(pred);
    const z = await p.evaluate(() => window.__pdfstudio.V.zoom);
    let worst = 0;
    const step = async (i) => {
      const x = x0 + dx * i / 10, y = y0 + dy * i / 10;
      if (mobile) await cdp.send('Input.dispatchTouchEvent', { type: i === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x, y, id: 1 }] });
      else { if (i === 0) { await p.mouse.move(x, y); await p.mouse.down(); } else await p.mouse.move(x, y); }
      if (i >= 2) { await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); const r = await get(pred); const ex = r0[0] + dx * i / 10 / z, ey = r0[1] - dy * i / 10 / z; worst = Math.max(worst, Math.abs(r[0] - ex), Math.abs(r[1] - ey)); }
    };
    for (let i = 0; i <= 10; i++) await step(i);
    if (mobile) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else await p.mouse.up();
    await p.waitForTimeout(200);
    const r1 = await get(pred), imgAfter = await get('o.base');
    const mx = (r1[0] - r0[0]) * z, my = (r0[1] - r1[1]) * z;
    ok(Math.abs(mx - dx) < 1.5 && Math.abs(my - dy) < 1.5 && worst * z < 1.5 && JSON.stringify(imgBefore) === JSON.stringify(imgAfter),
      `${tag} drag ${label}: moved ${mx.toFixed(1)},${my.toFixed(1)} px for ${dx},${dy} (worst lag ${(worst * z).toFixed(2)} px); photo ${JSON.stringify(imgBefore) === JSON.stringify(imgAfter) ? 'did not move' : 'MOVED'}`);
  };
  await dragItem("o.type === 'text' && o.text === 'Drag me'", 60, 40, 'text on the photo');
  // a drag that starts on bare photo pans the page; the photo itself never moves
  await p.evaluate(() => { const sc = window.__pdfstudio.V.scroller; sc.scrollTop = Math.max(0, sc.scrollTop - 150); }); await p.waitForTimeout(200); // (room to pan)
  const imgB = await get('o.base'), st0 = await p.evaluate(() => window.__pdfstudio.V.scroller.scrollTop);
  const [bx, by] = await onImg(0.8, 0.8);
  if (mobile) { for (let i = 0; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: bx, y: by - i * 15, id: 1 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  else { await p.mouse.move(bx, by); await p.mouse.down(); await p.mouse.move(bx + 40, by - 40, { steps: 8 }); await p.mouse.up(); }
  await p.waitForTimeout(400);
  const st1 = await p.evaluate(() => window.__pdfstudio.V.scroller.scrollTop);
  const canScroll = await p.evaluate(() => window.__pdfstudio.V.scroller.scrollHeight > window.__pdfstudio.V.scroller.clientHeight + 40 && window.__pdfstudio.V.scroller.scrollTop < window.__pdfstudio.V.scroller.scrollHeight - window.__pdfstudio.V.scroller.clientHeight - 40);
  ok(JSON.stringify(imgB) === JSON.stringify(await get('o.base')) && (!mobile || st1 > st0 || st0 === 0 && st1 === 0 && !canScroll), `${tag} drag on bare photo: photo stays put${mobile ? `, page pans (${st0}→${st1})` : ''}`);
  await p.evaluate((pi) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); V.scroller.scrollTop = pv.el.offsetTop - 20; }, pi); await p.waitForTimeout(250);
  // other placed items share the drag code
  if (flow === 'Photo Report') {
    await click('#reportbar .rb[data-t="marker"]'); await tapAt(...await onImg(0.7, 0.3)); await click('#reportbar .rb[data-t="marker"]');
    await dragItem("o.type === 'marker'", -50, 30, 'number marker');
    await click('#reportbar .rb[data-t="ellipse"]');
    const [ex1, ey1] = await onImg(0.55, 0.55), [ex2, ey2] = await onImg(0.75, 0.7);
    if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [[ex1, ey1]]); for (let i = 1; i <= 8; i++) await t('touchMove', [[ex1 + (ex2 - ex1) * i / 8, ey1 + (ey2 - ey1) * i / 8]]); await t('touchEnd', []); }
    else { await p.mouse.move(ex1, ey1); await p.mouse.down(); await p.mouse.move(ex2, ey2, { steps: 8 }); await p.mouse.up(); }
    await click('#reportbar .rb[data-t="ellipse"]');
    // grab the circle on its outline
    const c = await get("o.type === 'shape'"); const cpt = await p.evaluate(([pi, c]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); const [vx, vy] = pv.vp.convertToViewportPoint(c[0], (c[1] + c[3]) / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, c]);
    const z = await p.evaluate(() => window.__pdfstudio.V.zoom);
    if (mobile) { for (let i = 0; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: cpt[0] + i * 5, y: cpt[1] + i * 3, id: 1 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    else { await p.mouse.move(...cpt); await p.mouse.down(); await p.mouse.move(cpt[0] + 40, cpt[1] + 24, { steps: 8 }); await p.mouse.up(); }
    await p.waitForTimeout(200);
    const c2 = await get("o.type === 'shape'");
    ok(Math.abs((c2[0] - c[0]) * z - 40) < 1.5, `${tag} drag circle by its outline: moved ${((c2[0] - c[0]) * z).toFixed(1)} px`);
  } else {
    // stamp + signature on a Photos to PDF page
    await click('.tab[data-tab="comment"]'); if (mobile) { if (await p.isHidden('#tray')) await click('.tab[data-tab="comment"]'); await click('#tray .tool[data-t="stamp"]'); } else await click('#toolstrip .tool[data-t="stamp"]');
    await tapAt(...await onImg(0.5, 0.7));
    await dragItem("o.type === 'stamp'", 30, -40, 'stamp');
    await click('.tab[data-tab="sign"]'); if (mobile) { if (await p.isHidden('#tray')) await click('.tab[data-tab="sign"]'); await click('#tray .tool[data-t="sign"]'); } else await click('#toolstrip .tool[data-t="sign"]');
    await p.waitForSelector('.sigpad'); const pad = await (await p.$('.sigpad')).boundingBox();
    await p.mouse.move(pad.x + 30, pad.y + 100); await p.mouse.down(); for (let i = 0; i <= 15; i++) await p.mouse.move(pad.x + 30 + i * 12, pad.y + 90 + Math.sin(i / 3) * 30); await p.mouse.up();
    await p.click('#sheet .btn.primary:has-text("Use signature")'); await p.waitForTimeout(300);
    await tapAt(...await onImg(0.4, 0.15));
    await dragItem("o.type === 'image' && o.sig", -40, 50, 'signature');
  }
  // nudge arrows move the selected item by 1 pt
  const selId = await p.evaluate(() => window.__pdfstudio.V.selected);
  const before = await get(`o.id === '${selId}'`);
  await click('#propbar button[aria-label="Nudge right"]'); await click('#propbar button[aria-label="Nudge right"]'); await click('#propbar button[aria-label="Nudge up"]');
  const after = await get(`o.id === '${selId}'`);
  ok(Math.abs(after[0] - before[0] - 2) < 0.01 && Math.abs(after[1] - before[1] - 1) < 0.01, `${tag} nudge arrows: +2 pt right, +1 pt up`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
for (const mobile of [false, true]) for (const flow of ['Photo Report', 'Photos to PDF']) await run(mobile, flow);
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);

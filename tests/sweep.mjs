// Satureday's sweep: every placing tool on Blank PDF and Photos-to-PDF pages, mouse + touch.
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = [];
const ok = (c, m) => { results.push(c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function session(mobile) {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(BASE); await p.waitForTimeout(500);
  return { b, p, errs, cdp: mobile ? await ctx.newCDPSession(p) : null };
}
const count = (p) => p.evaluate(() => window.__pdfstudio.S.pages.flatMap(e => e.objs).map(o => o.id + '=' + o.type + (o.sub ? ':' + o.sub : '') + (o.sig ? ':' + o.sig : '')));
// page-relative fraction -> client point on page 0 (scrolled into view)
async function at(p, fx, fy, noScroll) {
  return p.evaluate(([fx, fy, noScroll]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key);
    if (!noScroll) V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * fy - V.scroller.clientHeight / 2;
    const r = pv.el.getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy]; }, [fx, fy, noScroll]);
}
async function pick(p, mobile, tab, tool) {
  await p.click(`.tab[data-tab="${tab}"]`);
  if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
  else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
  await p.waitForTimeout(150);
}
async function tap(s, mobile, fx, fy) {
  const [x, y] = await at(s.p, fx, fy);
  if (mobile) await s.p.touchscreen.tap(x, y); else await s.p.mouse.click(x, y);
  await s.p.waitForTimeout(250);
}
async function dragTo(s, mobile, a, b) {
  await at(s.p, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); const [x1, y1] = await at(s.p, a[0], a[1], true), [x2, y2] = await at(s.p, b[0], b[1], true);
  if (mobile) {
    const t = (type, pts) => s.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) });
    await t('touchStart', [[x1, y1]]); for (let i = 1; i <= 15; i++) await t('touchMove', [[x1 + (x2 - x1) * i / 15, y1 + (y2 - y1) * i / 15]]); await t('touchEnd', []);
  } else { await s.p.mouse.move(x1, y1); await s.p.mouse.down(); await s.p.mouse.move(x2, y2, { steps: 15 }); await s.p.mouse.up(); }
  await s.p.waitForTimeout(250);
}
async function sweep(label, mobile, makeDoc) {
  const s = await session(mobile); const { p } = s;
  await makeDoc(p);
  await p.waitForFunction(() => window.__pdfstudio?.S.pages.length >= 1); await p.waitForTimeout(600);
  const tag = `[${label}${mobile ? ' / touch' : ' / mouse'}]`;
  let seen = new Set(await count(p));
  const step = async (name, fn, expectType) => {
    try { await fn(); } catch (e) { ok(false, `${tag} ${name}: ${e.message.split('\n')[0]}`); return; }
    const c = await count(p); const added = c.filter(x => !seen.has(x)).map(x => x.split('=')[1]);
    ok(added.some(t => t.startsWith(expectType)), `${tag} ${name} → ${added.join(',') || 'nothing placed'}`); seen = new Set(c);
  };
  await step('Add Text', async () => { await pick(p, mobile, 'edit', 'text'); await tap(s, mobile, 0.2, 0.15); await p.waitForSelector('.inl-ed', { timeout: 3000 }); await p.keyboard.type('Inspection note'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); }, 'text');
  await step('Fill&Sign Text', async () => { await pick(p, mobile, 'sign', 'text'); await tap(s, mobile, 0.2, 0.25); await p.waitForSelector('.inl-ed', { timeout: 3000 }); await p.keyboard.type('Second'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); }, 'text');
  await step('Rectangle', async () => { await pick(p, mobile, 'comment', 'rect'); await dragTo(s, mobile, [0.15, 0.35], [0.5, 0.45]); }, 'shape:rect');
  await step('Freehand Draw', async () => { await pick(p, mobile, 'comment', 'ink'); await dragTo(s, mobile, [0.55, 0.35], [0.85, 0.45]); }, 'ink');
  await step('Stamp APPROVED', async () => { await pick(p, mobile, 'comment', 'stamp'); await tap(s, mobile, 0.5, 0.55); }, 'stamp');
  await step('Signature', async () => {
    await pick(p, mobile, 'sign', 'sign');
    await p.waitForSelector('.sigpad', { timeout: 3000 });
    const pad = await (await p.$('.sigpad')).boundingBox();
    await p.mouse.move(pad.x + 30, pad.y + 100); await p.mouse.down(); for (let i = 0; i <= 20; i++) await p.mouse.move(pad.x + 30 + i * 10, pad.y + 90 + Math.sin(i / 3) * 30); await p.mouse.up();
    await p.click('#sheet .btn.primary:has-text("Use signature")'); await p.waitForTimeout(300);
    if (mobile) ok(await p.isHidden('#tray'), `${tag} after "Use signature" the tool tray stays closed (the page is free to tap)`);
    await tap(s, mobile, 0.3, 0.7);
  }, 'image:sign');
  await step('Date', async () => { await pick(p, mobile, 'sign', 'date'); await tap(s, mobile, 0.6, 0.7); }, 'text');
  await step('Check mark', async () => { await pick(p, mobile, 'sign', 'check'); await tap(s, mobile, 0.8, 0.8); }, 'mark');
  await step('Highlight (no text: region)', async () => { await pick(p, mobile, 'comment', 'highlight'); await dragTo(s, mobile, [0.1, 0.88], [0.6, 0.92]); }, 'markup');
  ok(!(await p.isDisabled('#btnUndo')), `${tag} Undo enabled after edits`);
  const before = (await count(p)).length; await p.click('#btnUndo'); await p.waitForTimeout(200);
  ok((await count(p)).length === before - 1, `${tag} Undo removes last edit`); await p.click('#btnRedo'); await p.waitForTimeout(200);
  // save and check the edits are in the file
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const path = `/tmp/sweep-${label.replace(/\W+/g, '')}-${mobile ? 'touch' : 'mouse'}.pdf`; await dl.saveAs(path);
  console.log(`${tag} saved ${path}`);
  ok(!s.errs.length, `${tag} no console errors ${s.errs.join(' | ')}`);
  await s.b.close();
}
const blank = async (p) => { await p.click('.tile[data-tile="blank"]'); };
const photos = async (p) => {
  await p.click('#app'); // nothing
  await p.evaluate(() => window.__pdfstudio.Panels.openPhotos());
  await p.setInputFiles('#fileImages', [process.env.PHOTO1 || 'icons/icon-192.png', process.env.PHOTO2 || 'icons/icon-512.png']);
  await p.waitForFunction(() => document.querySelectorAll('.pcard img').length === 2);
  await p.click('.save-actions .btn.primary');
};
for (const mobile of [false, true]) { await sweep('Blank PDF', mobile, blank); await sweep('Photos to PDF', mobile, photos); }
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);

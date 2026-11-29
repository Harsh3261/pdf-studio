// Cold-open regression suite (permanent).
// Scenario: a device holds an OLD release's service worker + offline cache -> the site is updated ->
// the user cold-opens the app and immediately makes the FIRST document (blank, and photos) and uses
// every placing tool. Passes only if this works with no reload by the user.
// Run: node coldopen.mjs  (env: CHROME, PW, OLD_BUILD, NEW_BUILD, SRV_LINK, PORT, PHOTO1, PHOTO2)
import fs from 'fs';
const PW = process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OLD = process.env.OLD_BUILD || '/home/claude/build210';      // what Harsh's phone has cached (2.1.0)
const NEW = process.env.NEW_BUILD || '/home/claude/pdf-studio';    // the build about to be pushed
const LINK = process.env.SRV_LINK || '/home/claude/srv';           // ghserver.py serves this path (Cache-Control: max-age=600, like GitHub Pages)
const BASE = `http://localhost:${process.env.PORT || 8090}/`;
const PHOTOS = [process.env.PHOTO1 || '/home/claude/test/pc-1.png', process.env.PHOTO2 || '/home/claude/pdf-studio/icons/icon-512.png'];
const WANT = JSON.parse(fs.readFileSync(NEW + '/version.json', 'utf8')).version;
const point = (dir) => { try { fs.unlinkSync(LINK); } catch { } fs.symlinkSync(dir, LINK); };
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };

async function at(p, fx, fy, noScroll) {
  return p.evaluate(([fx, fy, noScroll]) => {
    const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key);
    if (!noScroll) V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * fy - V.scroller.clientHeight / 2;
    const r = pv.el.getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy];
  }, [fx, fy, !!noScroll]);
}
async function pick(p, mobile, tab, tool) {
  await p.click(`.tab[data-tab="${tab}"]`);
  if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
  else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
  await p.waitForTimeout(150);
}
async function tap(s, fx, fy) { const [x, y] = await at(s.p, fx, fy); if (s.mobile) await s.p.touchscreen.tap(x, y); else await s.p.mouse.click(x, y); await s.p.waitForTimeout(250); }
async function dragTo(s, a, b) {
  await at(s.p, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  const [x1, y1] = await at(s.p, a[0], a[1], true), [x2, y2] = await at(s.p, b[0], b[1], true);
  if (s.mobile) {
    const t = (type, pts) => s.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) });
    await t('touchStart', [[x1, y1]]); for (let i = 1; i <= 15; i++) await t('touchMove', [[x1 + (x2 - x1) * i / 15, y1 + (y2 - y1) * i / 15]]); await t('touchEnd', []);
  } else { await s.p.mouse.move(x1, y1); await s.p.mouse.down(); await s.p.mouse.move(x2, y2, { steps: 15 }); await s.p.mouse.up(); }
  await s.p.waitForTimeout(250);
}
const objs = (p) => p.evaluate(() => window.__pdfstudio.S.pages.flatMap(e => e.objs).map(o => o.id + '=' + o.type + (o.sub ? ':' + o.sub : '') + (o.sig ? ':' + o.sig : '')));

async function run({ mobile, recentVisit, doc }) {
  const tag = `[${mobile ? 'phone touch' : 'desktop'} · ${recentVisit ? 'visited <10 min ago' : 'visited >10 min ago'} · first ${doc} doc]`;
  point(OLD);
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  try {
    // 1) earlier visit: the OLD release installs its service worker and offline cache
    let p = await ctx.newPage();
    await p.goto(BASE);
    await p.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active && (await caches.keys()).length > 0, null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    const oldCache = await p.evaluate(async () => (await caches.keys()).join(','));
    if (!recentVisit) { const c = await ctx.newCDPSession(p); await c.send('Network.clearBrowserCache'); } // >10 min later the HTTP cache entry has expired
    await p.close();
    // 2) the update lands
    point(NEW);
    // 3) cold open, no reload by the user
    p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    const s = { p, mobile, cdp: mobile ? await ctx.newCDPSession(p) : null };
    const t0 = Date.now();
    await p.goto(BASE);
    const firstLoad = await p.evaluate(() => window.__pdfstudio?.version || 'old release');
    await p.waitForFunction((w) => window.__pdfstudio?.version === w && !!document.querySelector('.tile'), WANT, { timeout: 20000 }).catch(() => { });
    const ready = await p.evaluate(() => window.__pdfstudio?.version || 'old release');
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    ok(ready === WANT, `${tag} old cache ${oldCache}: first page load ran ${firstLoad}; running ${ready} after ${secs} s with no user reload`);
    if (ready !== WANT) return;
    // 4) the first document
    if (doc === 'blank') await p.click('.tile[data-tile="blank"]');
    else {
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.tile[data-tile="photos"]')]);
      await fc.setFiles(PHOTOS);
      await p.waitForFunction(() => document.querySelectorAll('.pcard img').length === 2, null, { timeout: 15000 });
      await p.click('.save-actions .btn.primary');
    }
    await p.waitForFunction(() => window.__pdfstudio?.S.pages.length >= 1); await p.waitForTimeout(500);
    let seen = new Set(await objs(p));
    const step = async (name, fn, expect) => {
      try { await fn(); } catch (e) { ok(false, `${tag} ${name}: ${e.message.split('\n')[0]}`); return; }
      const c = await objs(p); const added = c.filter(x => !seen.has(x)).map(x => x.split('=')[1]);
      ok(added.some(t => t.startsWith(expect)), `${tag} ${name} → ${added.join(',') || 'NOTHING PLACED'}`); seen = new Set(c);
    };
    await step('Add Text', async () => { await pick(p, mobile, 'edit', 'text'); await tap(s, 0.2, 0.15); await p.waitForSelector('.inl-ed', { timeout: 3000 }); await p.keyboard.type('Cold open text'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); }, 'text');
    await step('Rectangle', async () => { await pick(p, mobile, 'comment', 'rect'); await dragTo(s, [0.15, 0.35], [0.5, 0.45]); }, 'shape:rect');
    await step('Draw', async () => { await pick(p, mobile, 'comment', 'ink'); await dragTo(s, [0.55, 0.35], [0.85, 0.45]); }, 'ink');
    await step('Stamp', async () => { await pick(p, mobile, 'comment', 'stamp'); await tap(s, 0.5, 0.55); }, 'stamp');
    await step('Signature', async () => {
      await pick(p, mobile, 'sign', 'sign'); await p.waitForSelector('.sigpad', { timeout: 3000 });
      const pad = await (await p.$('.sigpad')).boundingBox();
      await p.mouse.move(pad.x + 30, pad.y + 100); await p.mouse.down(); for (let i = 0; i <= 20; i++) await p.mouse.move(pad.x + 30 + i * 10, pad.y + 90 + Math.sin(i / 3) * 30); await p.mouse.up();
      await p.click('#sheet .btn.primary:has-text("Use signature")'); await p.waitForTimeout(300);
      await tap(s, 0.3, 0.7);
    }, 'image:sign');
    const n = (await objs(p)).length;
    const undoOn = !(await p.isDisabled('#btnUndo')); await p.click('#btnUndo'); await p.waitForTimeout(200);
    ok(undoOn && (await objs(p)).length === n - 1, `${tag} Undo enabled and removes the last edit`);
    await p.click('#btnRedo'); await p.waitForTimeout(200);
    await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
    const out = `/tmp/coldopen-${mobile ? 'touch' : 'desk'}-${recentVisit ? 'recent' : 'old'}-${doc}.pdf`; await dl.saveAs(out);
    const size = fs.statSync(out).size;
    ok(size > 3000, `${tag} saved file contains the edits (${size} bytes; empty blank is ~600)`);
    // offline for real: the PDF engine and a font must still load (served by the service worker from its cache)
    await new Promise(r => setTimeout(r, 1500));
    await ctx.setOffline(true);
    const offline = await p.evaluate(async () => {
      const v = window.__pdfstudio.version;
      for (let i = 0; i < 30; i++) { try { const [a, b] = await Promise.all([fetch('vendor/pdf.worker.min.mjs?v=' + v), fetch('fonts/arimo-latin-400-normal.woff2')]); if (a.ok && b.ok && (await a.arrayBuffer()).byteLength > 100000) return true; } catch { } await new Promise(r => setTimeout(r, 500)); }
      return false;
    });
    await ctx.setOffline(false);
    ok(offline, `${tag} offline: the PDF engine and fonts still load (cached in the background)`);
    ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  } finally { await b.close(); }
}
for (const mobile of [false, true]) for (const recentVisit of [false, true]) for (const doc of ['blank', 'photos']) await run({ mobile, recentVisit, doc });
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);

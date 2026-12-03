// Edit text: the retyped line sits exactly on the old one (2.24). node tests/editalign.mjs [base]
// A title in Liberation Sans Bold 18 and Helvetica 11 lines (one of them close under the title). Each is edited in the
// app (a word inserted mid-line, and a line shortened) and saved; then, from the saved file:
//  • the retyped words start where the old line started and sit on the old baseline (pdftotext word boxes, ±0.6 pt);
//  • the cover swallows the old letters whole: where the shortened line no longer reaches, the page is blank – no
//    stray edges of old glyphs – and the line close under the title is left untouched (not eaten by the cover).
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const fontkit = (await import('/home/claude/deps/node_modules/@pdf-lib/fontkit/dist/fontkit.umd.js')).default;
const BASE = process.argv[2] || 'http://localhost:8080/';
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = '/tmp/editalign'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });

const TITLE = 'Issue with Shallow Depth 110 Plugs', BODY = 'Measured with the depth gauge at receiving', TAIL = 'Disposition pending engineering review';
{
  const d = await PL.PDFDocument.create(); d.registerFontkit(fontkit);
  const B = await d.embedFont(fs.readFileSync(`${ROOT}fonts/LiberationSans-Bold.ttf`)), Hv = await d.embedFont(PL.StandardFonts.Helvetica);
  const pg = d.addPage([612, 792]);
  pg.drawText(TITLE, { x: 72, y: 700, size: 18, font: B });
  pg.drawText(TITLE, { x: 306 - B.widthOfTextAtSize(TITLE, 18) / 2, y: 750, size: 18, font: B }); // a centred title (Photo Report)
  pg.drawText(BODY, { x: 72, y: 682, size: 11, font: Hv });   // close under the title (18 pt baseline to baseline)
  pg.drawText(TAIL, { x: 72, y: 640, size: 11, font: Hv });
  fs.writeFileSync(`${OUT}/src.pdf`, await d.save());
}
// words with their boxes (pdftotext -bbox), top-down y
const words = (f) => [...sh('pdftotext', ['-bbox', f, '-']).stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: m[5] }));
const W0 = words(`${OUT}/src.pdf`);
const w0 = (t) => W0.find(w => w.t === t && w.y1 > 70); // the left-aligned lines (the centred title is at the top)
// a page rendered at 4 px/pt: is the box (in PDF points, top-down) blank?
const inkIn = (png, box) => { const r = sh('python3', ['-c', `
from PIL import Image
im = Image.open('${png}').convert('L'); k = 4
x0, y0, x1, y1 = [int(round(v * k)) for v in (${box.join(',')})]
c = im.crop((x0, y0, x1, y1)); print(sum(1 for v in c.getdata() if v < 200))`]); return +r.stdout.trim(); };

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/src.pdf`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  // tap the line whose baseline is at y (PDF points), retype it
  const edit = async (y, x, text) => {
    await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(500);
    const pt = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3);
      V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); const cy = r0.top + vy;
      const bx = [...document.querySelectorAll('.tbox')].map(b => b.getBoundingClientRect()).find(r => r.top - 1 <= cy && r.bottom + 1 >= cy); return bx ? [r0.left + vx, cy] : null; }, [x, y]);
    if (!pt) return false;
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    await p.waitForSelector('textarea', { timeout: 5000 });
    await p.waitForTimeout(250); const hid = await p.evaluate(() => { const b = document.querySelector('#banner'); return !b || b.hidden || getComputedStyle(b).visibility === 'hidden'; });
    bannerAway.push(hid);
    await p.fill('textarea', text); await p.waitForTimeout(150);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    bannerAway.push(await p.evaluate(() => !document.body.classList.contains('inl-open') && getComputedStyle(document.querySelector('#banner')).visibility !== 'hidden'));
    await p.evaluate(() => { const V = window.__pdfstudio.V; window.__pdfstudio.setTool('select'); }); await p.waitForTimeout(150);
    return true;
  };
  const bannerAway = [];
  const NEW_TITLE = 'Issue with Shallow Bore Depth 110 Plugs';
  ok(await edit(700, 100, NEW_TITLE), `${tag} title opened for editing`);
  ok(await edit(640, 100, 'Disposition'), `${tag} last line opened for editing`);
  // Harsh's case: letters added to a centred title stay centred on the page; moving the new text leaves the cover on the old line
  const CT = 'Issue with shallow Depth on HZR1 110 Plugs';
  ok(await edit(750, 306, CT), `${tag} centred title opened for editing`);
  const ce = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.rect[3] > 760); return o && { place: o.place, mid: (o.rect[0] + o.rect[2] - 1) / 2, cov: o.cover.slice() }; });
  ok(ce && ce.place === 'center' && Math.abs(ce.mid - 306) < 1, `${tag} a centred line is retyped centred (place ${ce?.place}, centre ${ce?.mid.toFixed(1)} vs page 306)`);
  if (!mobile) {
    const id = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.rect[3] > 760).id);
    await p.evaluate((id) => window.__pdfstudio.V.selected === id, id);
    const sel = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return V.selected; });
    if (sel !== id) { const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [x, y] = pv.vp.convertToViewportPoint(306, 756); const r = pv.el.getBoundingClientRect(); return [r.left + x, r.top + y]; }); await p.mouse.click(...pt); await p.waitForTimeout(200); }
    for (let k = 0; k < 3; k++) { await p.keyboard.press('Shift+ArrowLeft'); await p.waitForTimeout(60); }
    await p.waitForTimeout(950);
    const mv = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.rect[3] > 760); return { mid: (o.rect[0] + o.rect[2] - 1) / 2, cov: o.cover.slice(), place: o.place }; });
    ok(Math.abs(mv.mid - (ce.mid - 30)) < 1 && JSON.stringify(mv.cov) === JSON.stringify(ce.cov), `${tag} moved 30 pt left: the cover stays on the old line (${ce.cov.map(v => v.toFixed(1))} → ${mv.cov.map(v => v.toFixed(1))})`);
    ok(await p.isVisible('#propbar .line-up [data-place="center"]'), `${tag} options bar offers Start / Centre / End`);
    await p.click('#propbar .line-up [data-place="center"]'); await p.waitForTimeout(300);
    const back = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.rect[3] > 760); return { mid: (o.rect[0] + o.rect[2] - 1) / 2, place: o.place }; });
    ok(back.place === 'center' && Math.abs(back.mid - 306) < 1, `${tag} Centre puts it back centred on the old line`);
    await p.click('#propbar .line-up [data-place="start"]'); await p.waitForTimeout(300);
    const st = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.rect[3] > 760); return { x: o.rect[0], l: o.line[0] }; });
    ok(Math.abs(st.x - st.l) < 0.5, `${tag} Start lines it up with the old line's start`);
    await p.click('#propbar .line-up [data-place="center"]'); await p.waitForTimeout(300);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  }
  const kinds = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit' && o.rect[3] < 740).map(o => o.text));
  ok(kinds.length === 2 && kinds.includes(NEW_TITLE), `${tag} two edits: ${JSON.stringify(kinds)}`);
  console.log('bannerAway', JSON.stringify(bannerAway));
  ok(bannerAway.length === 6 && bannerAway.every(Boolean) && await p.evaluate(() => !document.body.classList.contains('inl-open')), `${tag} the tip banner steps aside while a line is being typed (its frosted glass doubled the letters under it) and comes back after`);
  const cov = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit' && o.rect[3] < 740).map(o => [o.cover[0], o.cover[2], o.size]));
  ok(cov.every(([a, b2, sz]) => a <= 72 - sz * 0.15), `${tag} the cover starts a little before the line (${cov.map(c => (72 - c[0]).toFixed(1) + ' pt').join(', ')})`);
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const f = `${OUT}/saved-${mobile ? 't' : 'd'}.pdf`; await dl.saveAs(f);
  const W1 = words(f);
  { const cw = W1.filter(w => w.y1 < 70); const nw = cw.filter(w => ['on', 'HZR1'].includes(w.t)); // new words; their line's extent
    const lineW = W1.filter(w => Math.abs(w.y1 - (nw[0]?.y1 ?? -9)) < 0.8 && CT.split(' ').includes(w.t));
    const x0 = Math.min(...lineW.map(w => w.x0)), x1 = Math.max(...lineW.map(w => w.x1));
    ok(nw.length === 2 && Math.abs((x0 + x1) / 2 - 306) < 1.5, `${tag} saved: the longer centred title is centred (${x0.toFixed(1)}–${x1.toFixed(1)})`); }
  // the retyped title: same start, same baseline as the old one (the old one stays underneath: take the last drawn)
  const bore = W1.find(w => w.t === 'Bore'), issue = W1.filter(w => w.t === 'Issue' && w.y1 > 70).at(-1), o = w0('Issue');
  ok(bore && issue && Math.abs(issue.x0 - o.x0) < 0.6 && Math.abs(issue.y1 - o.y1) < 0.6 && Math.abs(bore.y1 - o.y1) < 0.6,
    `${tag} retyped title starts at x ${issue?.x0.toFixed(2)} (was ${o.x0.toFixed(2)}) on the same baseline (box bottom ${issue?.y1.toFixed(2)} vs ${o.y1.toFixed(2)}; “Bore” ${bore?.y1.toFixed(2)})`);
  const disp = W1.filter(w => w.t === 'Disposition').at(-1), od = w0('Disposition');
  ok(disp && Math.abs(disp.x0 - od.x0) < 0.6 && Math.abs(disp.y1 - od.y1) < 0.6, `${tag} shortened line on its old start and baseline (${disp?.x0.toFixed(2)}, ${disp?.y1.toFixed(2)} vs ${od.x0.toFixed(2)}, ${od.y1.toFixed(2)})`);
  // render; the old line's place beyond the new, shorter text must be blank – no edges of old letters, including the
  // tops of capitals and descenders and a little past the old line's ends
  sh('pdftoppm', ['-r', '288', '-png', '-singlefile', f, `${OUT}/r-${mobile ? 't' : 'd'}`]);
  const png = `${OUT}/r-${mobile ? 't' : 'd'}.png`;
  const tailEnd = Math.max(...W0.filter(w => Math.abs(w.y1 - od.y1) < 1).map(w => w.x1));
  const lineTop = Math.min(...W0.filter(w => Math.abs(w.y1 - od.y1) < 1).map(w => w.y0));
  const strip = [disp.x1 + 2, lineTop - 1, tailEnd + 1.5, od.y1 + 1];
  const ink = inkIn(png, strip);
  ok(ink === 0, `${tag} nothing of the old words shows past the shortened text (${ink} dark pixels in ${strip.map(v => v.toFixed(1)).join(',')})`);
  // around the whole title: no bits of old glyph edges outside the new text's own letters (top band above the caps)
  const tTop = Math.min(...W0.filter(w => Math.abs(w.y1 - o.y1) < 1).map(w => w.y0));
  const band = [o.x0 - 1, tTop - 1.5, o.x0 + 300, tTop + 0.6];
  const edge = inkIn(png, band);
  ok(edge < 40, `${tag} no old-letter tops peek above the retyped title (${edge} dark pixels in a band along the top)`);
  // the line close under the title is still all there (the cover did not eat into it)
  const bodyW = W1.filter(w => BODY.split(' ').includes(w.t)).map(w => w.t);
  const txt = sh('pdftotext', ['-layout', f, '-']).stdout;
  ok(txt.includes(BODY) && bodyW.length >= BODY.split(' ').length, `${tag} the line just under the title is intact`);
  const bodyTop = Math.min(...W0.filter(w => BODY.split(' ').includes(w.t)).map(w => w.y0));
  const bodyInk = inkIn(png, [72, bodyTop, 300, bodyTop + 3]), srcPng = `${OUT}/src`;
  if (!fs.existsSync(`${srcPng}.png`)) sh('pdftoppm', ['-r', '288', '-png', '-singlefile', `${OUT}/src.pdf`, srcPng]);
  const bodyInk0 = inkIn(`${srcPng}.png`, [72, bodyTop, 300, bodyTop + 3]);
  ok(bodyInk >= bodyInk0 * 0.97, `${tag} …and its letter tops are not covered (${bodyInk} vs ${bodyInk0} dark pixels)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\neditalign: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

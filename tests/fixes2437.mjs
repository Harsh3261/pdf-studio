// 2.43.7: the look of scanned pages, the corner magnifier, business cards. node tests/fixes2437.mjs [base]
// 1) a made-up business card photographed (a picture page): read on this device – name, title, company, phones, email,
//    website, address in their fields; saved as a contact file (.vcf) with them;
// 2) a scanned page adjusted later from its picture as taken: presets and sliders change it, Apply replaces the page's
//    picture, Undo brings the old one back; Before shows the photo as taken;
// 3) dragging a corner of a photo being scanned shows a magnifier above the finger; it goes when the finger lifts;
// 4) the presets each give a different page; adjustments do nothing at 0.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2437'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
// a made-up card (no real person or company) and a made-up page photo
const r = spawnSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont
F = lambda s: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', s)
im = Image.new('RGB', (1750, 1000), 'white'); d = ImageDraw.Draw(im)
d.text((90, 90), 'Jordan Example', fill='black', font=F(92))
d.text((90, 210), 'Quality Engineer', fill=(60, 60, 60), font=F(52))
d.text((90, 330), 'Sample Hydraulics Inc.', fill=(20, 40, 120), font=F(60))
d.text((90, 520), 'Tel: 519 555 0100', fill='black', font=F(48))
d.text((90, 590), 'Mobile: 519 555 0199', fill='black', font=F(48))
d.text((90, 660), 'jordan@samplehydraulics.com', fill='black', font=F(48))
d.text((90, 730), 'www.samplehydraulics.com', fill='black', font=F(48))
d.text((90, 800), '100 Main Street, Kitchener ON N2G 1A1', fill='black', font=F(48))
im.save('${OUT}/card.png')
ph = Image.new('RGB', (1200, 1600), (90, 80, 70)); dp = ImageDraw.Draw(ph); dp.polygon([(180, 160), (1040, 200), (1000, 1450), (150, 1400)], fill=(235, 232, 225))
for k in range(12): dp.text((260, 300 + k * 80), 'Bore check line %d   OK' % k, fill=(30, 30, 30), font=F(40))
ph.save('${OUT}/photo.jpg', quality=92)
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const V = () => p.evaluate(() => window.__pdfstudio.version);

// 4) presets and adjustments (the engine)
const eng = await p.evaluate(async () => { const M = await import('./js/scan.js?v=' + window.__pdfstudio.version);
  const c = document.createElement('canvas'); c.width = 200; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#d8cfc0'; g.fillRect(0, 0, 200, 120); g.fillStyle = '#c0392b'; g.fillRect(20, 20, 60, 30); g.fillStyle = '#333'; g.font = '20px sans-serif'; g.fillText('Text 123', 90, 80);
  const img = g.getImageData(0, 0, 200, 120); const sum = (im) => { let s = 0; for (let i = 0; i < im.data.length; i += 7) s = (s * 31 + im.data[i]) % 1e9; return s; };
  const outs = M.MODES.map(([k]) => sum(M.enhance(img, k, 0.5, 0.5, { adj: M.ADJ0 })));
  const z = sum(M.finish(new ImageData(new Uint8ClampedArray(img.data), 200, 120), M.ADJ0)), z0 = sum(img);
  const warm = M.finish(new ImageData(new Uint8ClampedArray(img.data), 200, 120), { warmth: 0.8 }); const t = M.turnImage(img, 1);
  return { n: M.MODES.length, distinct: new Set(outs).size, zero: z === z0, warmer: warm.data[0] > img.data[0] && warm.data[2] < img.data[2], turned: [t.width, t.height] };
});
ok(eng.n === 7 && eng.distinct === 7, `seven presets, each a different page (${eng.distinct} different)`);
ok(eng.zero && eng.warmer && eng.turned.join() === '120,200', `adjustments at 0 change nothing; warmth warms; a quarter turn turns (${JSON.stringify(eng)})`);

// 1) a business card: a photo page, read
await p.setInputFiles('#fileOpen', `${OUT}/card.png`).catch(() => { });
let pages = await p.waitForFunction(() => window.__pdfstudio.S.pages.length >= 1, null, { timeout: 15000 }).then(() => true).catch(() => false);
if (!pages) { // (the start screen's file box takes PDFs: add it as a photo page)
  await p.evaluate(async () => { const r = await fetch('/__card'); }).catch(() => { });
}
ok(pages, 'the card photo opens as a page');
await p.evaluate(() => window.__pdfstudio.Panels.action('bcard'));
await p.waitForSelector('#sheet[data-kind="bcard"] [data-card="name"]', { timeout: 120000 });
const card = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#sheet [data-card]')].map(i => [i.dataset.card, i.value])));
ok(card.name === 'Jordan Example' && /Quality Engineer/.test(card.title) && /Sample Hydraulics/.test(card.company), `name, title, company read (${card.name} · ${card.title} · ${card.company})`);
ok(card.phone.replace(/\D/g, '') === '5195550100' && card.mobile.replace(/\D/g, '') === '5195550199', `phone and mobile told apart (${card.phone} / ${card.mobile})`);
ok(card.email === 'jordan@samplehydraulics.com' && card.web === 'www.samplehydraulics.com' && /100 Main Street/.test(card.address), `email, website, address (${card.email} · ${card.web} · ${card.address})`);
await p.fill('#sheet [data-card="title"]', 'Senior Quality Engineer');
const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }).catch(() => null), p.click('#sheet [data-act="card-save"]')]);
let vcf = ''; if (dl) { const f = `${OUT}/c.vcf`; await dl.saveAs(f); vcf = fs.readFileSync(f, 'utf8'); } else vcf = await p.evaluate(() => window.__pdfstudio.S.lastCard || '');
ok(/BEGIN:VCARD/.test(vcf) && /FN:Jordan Example/.test(vcf) && /TITLE:Senior Quality Engineer/.test(vcf) && /TEL;TYPE=CELL:519 555 0199/.test(vcf) && /EMAIL;TYPE=WORK:jordan@samplehydraulics.com/.test(vcf), `saved as a contact file, with the fix typed (${vcf.split('\r\n').length} lines)`);
await p.click('#sheetClose').catch(() => { });

// 2) a scanned page adjusted later
const made = await p.evaluate(async () => { const M = await import('./js/scan.js?v=' + window.__pdfstudio.version);
  const c = document.createElement('canvas'); c.width = 850; c.height = 1100; const g = c.getContext('2d'); g.fillStyle = '#cfc6b8'; g.fillRect(0, 0, 850, 1100); g.fillStyle = '#222'; g.font = '30px sans-serif'; for (let k = 0; k < 20; k++) g.fillText('Line of a scanned page ' + k, 80, 100 + k * 45);
  const r = await M.pushScanPage(g.getImageData(0, 0, 850, 1100), 'auto', 0.5, 0.5, { scroll: false });
  const e = window.__pdfstudio.S.pages.find(p => p.key === r.key); return { key: r.key, look: !!e.look?.src, asset: e.objs[0].asset, n: window.__pdfstudio.S.pages.length };
});
ok(made.look, 'a scanned page keeps its picture as taken (to be changed later without loss)');
await p.evaluate((k) => { const { S, V } = window.__pdfstudio; V.current = S.pages.findIndex(p => p.key === k); }, made.key);
await p.evaluate(() => window.__pdfstudio.Panels.action('lookpage'));
await p.waitForSelector('#sheet[data-kind="adjust"] canvas[data-scan="adjust-prev"]', { timeout: 15000 }); await p.waitForTimeout(400);
const mean = () => p.evaluate(() => { const c = document.querySelector('#sheet canvas[data-scan="adjust-prev"]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s / (d.length / 4); });
const m0 = await mean();
await p.click('#sheet [data-act="look-adjust"]'); await p.$eval('#sheet input[aria-label="Brightness"]', (r) => { r.value = -70; r.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(400);
const m1 = await mean();
ok(m1 < m0 - 20, `Adjust: brightness down, the page darker in the preview (${m0.toFixed(0)} → ${m1.toFixed(0)})`);
await p.dispatchEvent('#sheet [data-act="look-before"]', 'pointerdown'); await p.waitForTimeout(150); const mb = await mean(); await p.dispatchEvent('#sheet [data-act="look-before"]', 'pointerup'); await p.waitForTimeout(300);
ok(Math.abs(mb - m0) > 10 && mb < 215, `Before held: the photo as taken (${mb.toFixed(0)}), back on release`);
await p.click('#sheet [data-act="look-apply"]'); await p.waitForTimeout(800);
const after = await p.evaluate((k) => { const e = window.__pdfstudio.S.pages.find(p => p.key === k); return { asset: e.objs[0].asset, b: e.look?.adj?.brightness }; }, made.key);
ok(after.asset !== made.asset && after.b === -0.7, `Apply: the page's picture replaced, its look kept with it (brightness ${after.b})`);
await p.click('#btnUndo'); await p.waitForTimeout(500);
const undone = await p.evaluate((k) => window.__pdfstudio.S.pages.find(p => p.key === k).objs[0].asset, made.key);
ok(undone === made.asset, 'Undo: the page as it was');

// 3) the corner magnifier
const p2 = await ctx.newPage(); p2.on('pageerror', e => errs.push(e.message)); await p2.goto(BASE); await p2.waitForSelector('.tile');
await p2.setInputFiles('#fileScan', `${OUT}/photo.jpg`);
await p2.waitForSelector('#sheet .scan-h', { timeout: 15000, state: 'attached' }); await p2.waitForTimeout(400);
const h = await p2.$eval('#sheet .scan-h', (c) => { const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
await p2.mouse.move(...h); await p2.mouse.down(); await p2.mouse.move(h[0] + 12, h[1] + 9, { steps: 4 });
const lo = await p2.evaluate(() => { const l = document.querySelector('[data-scan="loupe"]'); if (!l || l.hidden) return null; const r = l.getBoundingClientRect(); const g = l.getContext('2d').getImageData(0, 0, l.width, l.height).data; let v = 0; for (let i = 0; i < g.length; i += 4) v += g[i]; return { top: r.top, bottom: r.bottom, mean: v / (g.length / 4) }; });
ok(lo && lo.bottom < h[1] && lo.mean > 30, `dragging a corner: a magnifier above the finger, showing the photo up close (${JSON.stringify(lo)})`);
await p2.mouse.up(); await p2.waitForTimeout(100);
ok(await p2.evaluate(() => document.querySelector('[data-scan="loupe"]')?.hidden !== false), '…gone when the finger lifts');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2437: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);

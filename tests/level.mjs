// Straighten levels the text (2.39.5). node tests/level.mjs [base]
// Photos of a page whose text slopes: taken tight (no page edge to find, so the whole picture is used) at 3°, −4.5°
// and 1.2°, with dirt specks and noise; one straight (must not be turned); one on a dirty, textured desk at 3.5°
// (edges found). Each goes through Scan → Straighten → Add page; the slope of the text on the added page is then
// measured OUTSIDE the app (numpy projection profile) and must be under 0.3°. The look step says when it turned the
// page, and by how much.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/leveltest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
let r = sh('python3', [new URL('./level-photos.py', import.meta.url).pathname, OUT]); if (r.status) { console.log(r.stderr); process.exit(1); }
const SLOPE = `
import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
a=np.asarray(Image.open(sys.argv[1]).convert('L')).astype(float)
k=max(1,int(round(max(a.shape)/1100))); a=a[::k,::k]
bg=nd.uniform_filter(a,51); ys,xs=np.nonzero((a<bg*0.72)&(a<200))
cy,cx=a.shape[0]/2,a.shape[1]/2; best=(-1,0)
for d in np.arange(-8,8.001,0.05):
    r=np.radians(d); y=((xs-cx)*np.sin(r)+(ys-cy)*np.cos(r)).astype(int); h=np.bincount(y-y.min()); s=float((h.astype(float)**2).sum())
    if s>best[0]: best=(s,d)
print(round(best[1],2))`;
fs.writeFileSync(`${OUT}/slope.py`, SLOPE);
const slope = (f) => +sh('python3', [`${OUT}/slope.py`, f]).stdout.trim();

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = undefined; }); // the photo path (the live camera does the same, tests/livescan.mjs)
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const click = async (sel) => { await p.click(sel); await p.waitForTimeout(150); };
for (const [file, ang] of [['tight3', 3], ['tight-4.5', -4.5], ['tight1.2', 1.2], ['tight0', 0], ['desk3.5', 3.5]]) {
  // the slope in the photo itself, measured the same way (to show the check works)
  const before = slope(`${OUT}/${file}.jpg`);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), (await p.isVisible('.tile[data-tile="scan"]')) ? click('.tile[data-tile="scan"]') : p.evaluate(() => window.__pdfstudio.Scan.startScan())]);
  await fc.setFiles(`${OUT}/${file}.jpg`);
  await p.waitForSelector('#sheet[data-kind="scan"] .scan-h', { timeout: 30000 });
  const edges = (await p.textContent('#sheet .hint')).trim();
  await click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet canvas.scan-prev', { timeout: 30000 });
  const hint = await p.evaluate(() => document.querySelector('#sheet [data-scan="level"]')?.textContent || '');
  await click('#sheet [data-act="scan-add"]'); await p.waitForSelector('#sheet[data-kind="scan-done"]', { timeout: 60000 });
  const b64 = await p.evaluate(async () => { const { S } = window.__pdfstudio; const a = S.assets.get(S.pages.at(-1).objs[0].asset); const u = a.bytes || new Uint8Array(await a.blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); });
  const f = `${OUT}/${file}-page.png`; fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  const after = slope(f);
  ok(Math.abs(after) < 0.3, `${file}: text slope ${before}° in the photo → ${after}° on the added page (${/find|Couldn/.test(edges) && !/Page found/.test(edges) ? 'no edge found' : 'edges found'})`);
  if (Math.abs(ang) >= 1 && /Couldn/.test(edges)) ok(new RegExp(`turned ${Math.abs(ang).toFixed(1)}°`).test(hint), `${file}: the look step says so – “${hint}”`);
  if (ang === 0) ok(!hint, `${file}: a straight page is not turned (${hint || 'no note'})`);
  await click('#sheetClose').catch(() => { });
}
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
const fl = results.filter(x => !x).length; console.log(`\nlevel: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

// Save pressed right after a line on a scan was retyped: the save waits until the line is matched to the scan, so the file has it as
// shown, and the panel does not say “Changed since it was saved” about a change nobody made.
import fs from 'fs'; import { execFileSync } from 'child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', OUT = fs.mkdtempSync('/tmp/fast-'); let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import glob
f = ImageFont.truetype((glob.glob('/usr/share/fonts/**/LiberationSans-Regular.ttf', recursive=True) + glob.glob('/usr/share/fonts/**/DejaVuSans.ttf', recursive=True))[0], 40)
im = Image.new('RGB', (1240, 1000), (236, 236, 232)); d = ImageDraw.Draw(im)
for i in range(8): d.text((110, 100 + i * 100), f'Gauge number {i + 1} was checked and passed', font=f, fill=(50, 50, 50))
im.filter(ImageFilter.GaussianBlur(0.8)).save('${OUT}/s.pdf', resolution=150)`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [tag, slow] of [['as fast as it goes', 1], ['a slow phone (6× slower)', 6]]) {
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } }), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/s.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1 && document.querySelector('#busy').hidden);
  await p.evaluate(() => { window.__pdfstudio.setTab('edit', true); window.__pdfstudio.setTool('edittext'); }); await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr?.words?.length > 30 && document.querySelectorAll('.tbox').length > 6, null, { timeout: 60000 }); await p.waitForTimeout(700);
  const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  await p.locator('.tbox').nth(2).click(); await p.waitForSelector('.inl-ed'); await p.keyboard.press('Control+A'); await p.keyboard.type('Gauge number 33 was rejected'); await p.keyboard.press('Escape');
  const early = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit'); document.querySelector('#btnSave').click(); return !!o?.scan; });
  await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 }); const first = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit')?.scan != null); await p.waitForTimeout(3500);
  const st = await p.evaluate(() => ({ t: document.querySelector('.save-status').textContent, ok: document.querySelector('.save-status').classList.contains('ok') }));
  ok(first, `[${tag}] the line was matched to the scan before it was saved (at the tap on Save: ${early ? 'already' : 'not yet'})`); ok(st.ok && !/Changed since/.test(st.t), `[${tag}] the panel stays at “${st.t.slice(0, 60)}”`); ok(!errs.length, `[${tag}] no page errors ${errs.join(' | ')}`); await p.close();
}
await b.close(); console.log(`\nsavefast: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);

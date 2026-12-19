// 3.6.0 / 1.13.0: Safari now and then draws a scanned page without its picture, all white, and a tap at once read that: a white patch over the black band, no
// boxes in a form (Gemini, W-01). Here the picture is left out of the first drawings on purpose. node tests/blankdraw.mjs [base]
import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', F = fileURLToPath(new URL('./files/scan-form.pdf', import.meta.url)), OUT = `/tmp/blankdraw${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
for (const miss of [0, 1, 2, 3]) {
  const open = async () => {
    const ctx = await b.newContext({ viewport: { width: 447, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' }), p = await ctx.newPage(); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
    await p.evaluate((n) => { window.__missed = 0; const P = CanvasRenderingContext2D.prototype, d = P.drawImage; P.drawImage = function (s, ...a) { if (window.__missed < n && (s.width || 0) > 700 && (s.height || 0) > 700) { window.__missed++; return; } return d.call(this, s, ...a); }; }, miss);
    await p.setInputFiles('#fileOpen', F); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => { const A = window.__pdfstudio, v = A.V.views.get(A.S.pages[0].key); return v?.vp && A.S.pages[0].hiddenText; }, null, { timeout: 30000 }); return p;
  };
  const tap = async (p, x, y) => { const at = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y), r = pv.el.getBoundingClientRect(), h = V.scroller; h.scrollTop += r.top + c - h.getBoundingClientRect().top - 200; const q = pv.el.getBoundingClientRect(); return [q.left + a, q.top + c]; }, [x, y]); await p.mouse.click(...at); };
  let p = await open(); await tap(p, 100, 690); const got = await p.waitForSelector('.inl-ed', { timeout: 20000 }).catch(() => null); ok(got, `${miss} drawings without the picture: the line in the black band opens`);
  if (got) {
    await p.evaluate(() => { const t = document.querySelector('.inl-ed'), i = t.value.indexOf('you being'); t.focus(); t.setSelectionRange(i, i + 9); }); await p.keyboard.insertText('certain people being'); await p.keyboard.press('Escape'); await p.waitForTimeout(700);
    const bytes = await p.evaluate(async () => { const r = await window.__pdfstudio.save.buildPdf(); let t = ''; for (let i = 0; i < r.bytes.length; i += 8192) t += String.fromCharCode(...r.bytes.subarray(i, i + 8192)); window.__pdfstudio.S.dirty = false; return btoa(t); }); fs.writeFileSync(`${OUT}/${miss}.pdf`, Buffer.from(bytes, 'base64'));
    const white = +spawnSync('python3', ['-c', `
import subprocess,sys
from PIL import Image
subprocess.run(['pdftoppm','-r','144','-png','-singlefile',sys.argv[1],sys.argv[1][:-4]],check=True,stderr=subprocess.DEVNULL)
im=Image.open(sys.argv[1][:-4]+'.png').convert('L');H=im.height;c=im.crop((2*60,H-2*697,2*420,H-2*683));d=list(c.getdata());print(sum(v>200 for v in d)/len(d))`, `${OUT}/${miss}.pdf`], { encoding: 'utf8' }).stdout;
    ok(white > 0.02 && white < 0.25, `…and the band stays black in the saved file (${(white * 100).toFixed(1)} % white)`);
  }
  await p.context().close(); p = await open(); await tap(p, 66, 513); const ed = await p.waitForSelector('.inl-ed', { timeout: 20000 }).catch(() => null), o = ed && await p.evaluate(() => { const A = window.__pdfstudio, o = A.S.pages[0].objs.find(o => o.id === A.S.editingId); return { orig: o.orig, boxes: o.comb ? (o.comb.b?.length || o.comb.length || 1) : 0, size: o.size }; });
  ok(o?.orig === 'Martina' && o.boxes > 0, `…and a name in boxes is read with its boxes (${JSON.stringify(o)})`); await p.context().close();
}
console.log(`\n${good} passed, ${bad} failed`); await b.close(); process.exit(bad ? 1 : 0);

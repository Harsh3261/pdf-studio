// Photo Report: description typed with live B / I toggles, THEN a circle on the photo and a second photo, THEN Make PDF —
// every run of the description must be drawn in the right face in the PDF (read from the page's text operators).
// Two variants: editor closed with Done before drawing, and editor still open while drawing (desktop side panel).
import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const RUNS = `
import sys, re, json, subprocess
from pypdf import PdfReader
subprocess.run(['qpdf', '--qdf', '--object-streams=disable', sys.argv[1], sys.argv[1] + '.qdf'], check=False)
pg = PdfReader(sys.argv[1] + '.qdf').pages[1]
fonts = {k: str(v.get_object().get('/BaseFont')).lstrip('/') for k, v in pg['/Resources'].get('/Font', {}).items()}
cur, out = None, []
for line in pg.get_contents().get_data().decode('latin1').splitlines():
    m = re.match(r'\\s*(/\\S+)\\s+[\\d.]+\\s+Tf', line)
    if m: cur = fonts.get(m.group(1), m.group(1))
    if 'Tj' in line:
        s = ''.join(bytes.fromhex(h).decode('latin1') if h else p for h, p in re.findall(r'<([0-9A-Fa-f]+)>|\\((.*?)\\)', line))
        if s.strip(): out.append([cur, s])
print(json.dumps(out))`;
async function run(keepOpen) {
  const tag = keepOpen ? '[editor left open]' : '[editor closed with Done]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Sequence');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sheet [data-act="first-photo"]')]); await fc.setFiles('icons/icon-512.png');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
  const at = (pi, fx, fy) => p.evaluate(([pi, fx, fy]) => { const { S, V } = window.__pdfstudio; const e = S.pages[pi], pv = V.views.get(e.key), d = fy === 'desc' ? e.objs.find(o => o.description) : null, im = e.objs.find(o => o.base); const [ux, uy] = d ? [(d.rect[0] + d.rect[2]) / 2, (d.rect[1] + d.rect[3]) / 2] : [im.rect[0] + (im.rect[2] - im.rect[0]) * fx, im.rect[3] - (im.rect[3] - im.rect[1]) * fy]; const [vx, vy] = pv.vp.convertToViewportPoint(ux, uy); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, fx, fy]);
  await p.mouse.click(...await at(1, 0, 'desc')); await p.waitForTimeout(300);
  const B = '#sheet button[aria-label="Bold"]', I = '#sheet button[aria-label="Italic"]';
  await p.keyboard.type('plain start '); await p.click(B); await p.keyboard.type('BOLDWORD'); await p.click(B); await p.keyboard.type(' middle ');
  await p.click(I); await p.keyboard.type('ITALICWORD'); await p.click(I); await p.keyboard.type(' end.');
  if (!keepOpen) await p.click('#sheet [data-act="desc-done"]');
  await p.waitForTimeout(200);
  // circle on the photo, then a second photo
  await p.click('#reportbar .rb[data-t="ellipse"]'); const a = await at(1, 0.3, 0.3); const c = await at(1, 0.6, 0.6, true);
  await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...c, { steps: 10 }); await p.mouse.up(); await p.waitForTimeout(300);
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#reportbar .rb[data-t="@photo"]')]); await fc2.setFiles('icons/icon-192.png');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3); await p.waitForTimeout(400);
  await p.click('#reportbar .rb[data-t="@pdf"]'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const out = `/tmp/exportfmt-${keepOpen ? 'open' : 'done'}.pdf`; await dl.saveAs(out);
  const runs = JSON.parse(execFileSync('python3', ['-c', RUNS, out]).toString());
  const face = (w) => (runs.find(([, s]) => s.includes(w)) || [])[0] || 'missing';
  const want = { 'plain start': /^Helvetica$/, BOLDWORD: /Bold$/, middle: /^Helvetica$/, ITALICWORD: /Oblique$/, 'end.': /^Helvetica$/ };
  const bad = Object.entries(want).filter(([w, re]) => !re.test(face(w)));
  ok(!bad.length && (await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.some(o => o.type === 'shape'))), `${tag} circle + 2nd photo, then Make PDF: ${runs.map(([f, s]) => `"${s.trim()}"=${f}`).join(', ')}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nexportfmt: ${results.filter(Boolean).length}/${results.length} passed`);

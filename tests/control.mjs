// Document control stamps (2.33). node tests/control.mjs [base]
// Pages → Document control: a status (UNCONTROLLED WHEN PRINTED, CONTROLLED COPY … or typed), document no.,
// revision, effective date, approver, "Printed <date>", top or foot of the page, a page range. It previews on the
// pages, is written into every page on save as real text (pdftotext finds it on each page, inside the top margin),
// sits together with a footer's page numbers, the status in its colour in a box; Undo takes it off; Update/Remove.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/controltest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
c = canvas.Canvas('${OUT}/proc.pdf', pagesize=letter)
for i in range(4):
    c.setFont('Helvetica', 12); c.drawString(72, 700, f'Work instruction step {i+1}'); c.showPage()
c.save()`]);
const today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const tool = async (tab, t) => { await p.click(`.tab[data-tab="${tab}"]`); if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await tap(`#tray .tool[data-t="${t}"]`); } else await tap(`#toolstrip .tool[data-t="${t}"]`); };
  const fill = async (sel, v) => { await p.fill(sel, v); await p.dispatchEvent(sel, 'input'); };
  const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return f; };
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/proc.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 4); await p.waitForTimeout(600);
  // a footer with page numbers first
  await tool('pages', '@headfoot'); await p.waitForSelector('#sheet[data-kind="marks-hf"]'); await tap('#sheet [data-act="pm-apply-hf"]');
  // document control
  await tool('pages', '@control'); await p.waitForSelector('#sheet[data-kind="marks-ctrl"]');
  await tap('#sheet [data-status="UNCONTROLLED WHEN PRINTED"]');
  ok(await p.inputValue('#sheet [data-ctrl="eff"]') === iso, `${tag} the effective date starts as today's (${iso}), a real value, not a grey hint`);
  await fill('#sheet [data-ctrl="docNo"]', 'DOC-012'); await fill('#sheet [data-ctrl="rev"]', 'C'); await fill('#sheet [data-ctrl="eff"]', '2026-12-03'); await fill('#sheet [data-ctrl="approver"]', 'H. Test');
  await p.click('#sheet label.chk:has-text("Printed")');
  const shown = await p.evaluate(() => [...document.querySelectorAll('.page .pagemarks text, .page svg text')].map(t => t.textContent).filter(t => /UNCONTROLLED|DOC-012/.test(t)).length);
  ok(shown >= 2, `${tag} previews on the pages while editing (${shown} pieces shown)`);
  await tap('#sheet [data-act="pm-apply-ctrl"]');
  ok(/Document control added on pages 1–4/.test(await p.textContent('#toast')), `${tag} “${(await p.textContent('#toast')).trim().slice(0, 60)}…”`);
  let f = await save(`ctrl-${mobile ? 't' : 'd'}.pdf`);
  const pages = sh('pdftotext', ['-layout', f, '-']).stdout.split('\f').filter(t => t.trim());
  const info = `Doc DOC-012 · Rev C · Effective 2026-12-03 · Approved H. Test · Printed ${iso}`;
  ok(pages.length === 4 && pages.every(t => /UNCONTROLLED WHEN PRINTED/.test(t) && t.replace(/\s+/g, ' ').includes(info)), `${tag} every page carries the status and “${info}”`);
  ok(pages.every((t, i) => new RegExp(`Page ${i + 1} of 4`).test(t)), `${tag} the footer's page numbers are still there`);
  const bb = [...sh('pdftotext', ['-bbox', '-f', '2', '-l', '2', f, '-']).stdout.matchAll(/yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">(UNCONTROLLED|DOC-012)</g)].map(m => +m[2]);
  ok(bb.length === 2 && bb.every(y => y < 40), `${tag} the band sits in the top margin (bottom of words at ${bb.map(y => y.toFixed(1)).join(', ')} pt from the top)`);
  sh('pdftoppm', ['-r', '72', '-f', '1', '-l', '1', '-png', '-singlefile', f, `${OUT}/p1-${mobile ? 't' : 'd'}`]);
  const red = +sh('python3', ['-c', `from PIL import Image\nim=Image.open('${OUT}/p1-${mobile ? 't' : 'd'}.png').convert('RGB')\nprint(sum(1 for x in range(0,300) for y in range(8,40) if (lambda p: p[0]>170 and p[1]<90 and p[2]<90)(im.getpixel((x,y)))))`]).stdout.trim();
  ok(red > 150, `${tag} status in its colour (red) with its box (${red} red pixels in the band)`);
  // update: controlled copy, at the foot, pages 2–3 only
  await tool('pages', '@control'); await p.waitForSelector('#sheet[data-kind="marks-ctrl"]');
  await tap('#sheet [data-status="CONTROLLED COPY"]'); await tap('#sheet .seg button:has-text("Foot of page")');
  await fill('#sheet input[aria-label="From page"]', '2'); await fill('#sheet input[aria-label="To page"]', '3');
  await tap('#sheet [data-act="pm-apply-ctrl"]');
  f = await save(`ctrl2-${mobile ? 't' : 'd'}.pdf`);
  const p2 = sh('pdftotext', ['-layout', f, '-']).stdout.split('\f');
  const yb = [...sh('pdftotext', ['-bbox', '-f', '2', '-l', '2', f, '-']).stdout.matchAll(/yMin="([\d.]+)" xMax="[\d.]+" yMax="[\d.]+">CONTROLLED</g)].map(m => +m[1]);
  ok(!/CONTROLLED/.test(p2[0]) && /CONTROLLED COPY/.test(p2[1]) && /CONTROLLED COPY/.test(p2[2]) && !/CONTROLLED/.test(p2[3]) && !/UNCONTROLLED/.test(p2.join('')) && yb[0] > 740, `${tag} Update: CONTROLLED COPY at the foot of pages 2–3 only (y ${yb[0]?.toFixed(0)})`);
  // undo, then remove
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => /UNCONTROLLED/.test(window.__pdfstudio.S.marks.ctrl?.status || '')), `${tag} Undo brings the previous stamp back`);
  await tool('pages', '@control'); await p.waitForSelector('#sheet[data-kind="marks-ctrl"]'); await tap('#sheet [data-act="pm-remove-ctrl"]');
  f = await save(`ctrl3-${mobile ? 't' : 'd'}.pdf`);
  ok(!/CONTROLLED|DOC-012/.test(sh('pdftotext', [f, '-']).stdout), `${tag} Remove takes it off every page`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\ncontrol: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

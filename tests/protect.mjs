// Protect & unlock (qpdf WebAssembly, on the device). Every output is checked with the system qpdf:
//  protect: password to open + restrictions (AES-256, R6), owner password; restrictions only (opens without password)
//  unlock: a password-protected file (password typed at open) and an owner-restricted file → edit → saves unprotected
//  honest: unknown password → not opened, no cracking; wrong password → asked again; "Just view" → save offers Unlock
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const PW = 'test-Pw 1', OWN = 'owner-pw-9';
const qpdf = (...a) => spawnSync('qpdf', a, { encoding: 'utf8' });

async function plain(path) {
  const doc = await PL.PDFDocument.create(); const f = await doc.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) doc.addPage([612, 792]).drawText(`Protect test page ${i}`, { x: 72, y: 700, size: 18, font: f });
  fs.writeFileSync(path, await doc.save());
}
async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]', T = mobile ? 'touch' : 'desk';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(200); };
  const open = async (path) => {
    const had = await p.evaluate(() => window.__pdfstudio.S.pages.length);
    await p.setInputFiles('#fileOpen', path);
    if (had) { await p.waitForFunction(() => /Open files/.test(document.querySelector('#modalTitle')?.textContent || '') && !document.querySelector('#modal').hidden); await click('#modalActions button:has-text("Open as new")'); }
  };
  const pages = () => p.evaluate(() => window.__pdfstudio.S.pages.length);
  const save = async (out) => {
    await p.waitForSelector('.save-status.ok', { timeout: 60000 });
    const st = await p.textContent('.save-status');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await dl.saveAs(out); return st;
  };
  const exportTool = async (t) => { await p.evaluate((t) => window.__pdfstudio.Panels.action(t), t); await p.waitForTimeout(300); };

  // ---- 1) protect: password to open + no printing + no editing, owner password ----
  await open('/tmp/prot-plain.pdf'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(500);
  await p.evaluate(() => window.__pdfstudio.setTab('export', true)); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !!document.querySelector('.tool[data-t="@protect"]') && !!document.querySelector('.tool[data-t="@unlock"]')), `${tag} Export has Protect and Unlock`);
  await exportTool('protect');
  ok(await p.isVisible('#sheet details.protect[open]') && await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Password to open'), `${tag} Export → Protect opens Save with Password protection ready to type`);
  await p.fill('#sheet input[aria-label="Password to open"]', PW);
  await click('#sheet details.protect label.chk:has-text("Block printing")');
  await click('#sheet details.protect label.chk:has-text("Block editing")');
  ok(await p.isVisible('#sheet input[aria-label="Owner password"]'), `${tag} owner password offered once a restriction is on`);
  await p.fill('#sheet input[aria-label="Owner password"]', OWN);
  await p.waitForTimeout(700);
  const st1 = await save(`/tmp/prot-1-${T}.pdf`);
  ok(/protected: password to open, no printing, no editing/.test(st1), `${tag} status: "${st1.trim()}"`);
  const e1 = qpdf('--show-encryption', `--password=${PW}`, `/tmp/prot-1-${T}.pdf`).stdout;
  ok(/R = 6/.test(e1) && /AESv3/.test(e1) && /print high resolution: not allowed/.test(e1) && /modify other: not allowed/.test(e1) && /extract for any purpose: allowed/.test(e1), `${tag} system qpdf: AES-256 (R6), printing + editing blocked, copying allowed`);
  ok(qpdf('--requires-password', `/tmp/prot-1-${T}.pdf`).status === 0, `${tag} system qpdf: it needs a password to open`);
  ok(qpdf('--check', '--password=wrong', `/tmp/prot-1-${T}.pdf`).status === 2, `${tag} a wrong password does not open it (system qpdf: invalid password)`);
  ok(/Supplied password is owner password/.test(qpdf('--show-encryption', `--password=${OWN}`, `/tmp/prot-1-${T}.pdf`).stdout), `${tag} the owner password works`);
  ok(/Protect test page 1/.test(execFileSync('pdftotext', ['-upw', PW, `/tmp/prot-1-${T}.pdf`, '-']).toString()), `${tag} content intact (read with the password)`);
  await click('#sheetClose');

  // ---- 2) restrictions only: opens without a password ----
  await exportTool('protect');
  await click('#sheet details.protect label.chk:has-text("Block copying text")');
  await p.waitForTimeout(700);
  const st2 = await save(`/tmp/prot-2-${T}.pdf`);
  ok(/protected: no copying/.test(st2) && /can’t be lifted with a password later/.test(st2), `${tag} restrictions only, no owner password: says it plainly ("…can’t be lifted with a password later")`);
  const e2 = qpdf('--show-encryption', `/tmp/prot-2-${T}.pdf`).stdout;
  ok(/R = 6/.test(e2) && /extract for any purpose: not allowed/.test(e2) && qpdf('--requires-password', `/tmp/prot-2-${T}.pdf`).status === 3, `${tag} system qpdf: opens without a password, copying blocked`);
  await click('#sheetClose');

  // ---- 3) unlock a password-protected file (password typed at open) ----
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await open(`/tmp/prot-1-${T}.pdf`);
  await p.waitForSelector('#modal:not([hidden]) input[type="password"]');
  const prompt = await p.textContent('#modalBody');
  ok(/cannot be opened without the password/.test(prompt), `${tag} password prompt is honest: "${prompt.trim().slice(-60)}"`);
  await p.fill('#modal input[type="password"]', 'wrong one'); await click('#modalActions .primary');
  await p.waitForSelector('#modal:not([hidden]) input[type="password"]'); await p.waitForTimeout(200);
  ok(/Incorrect password/.test(await p.textContent('#modalTitle')), `${tag} wrong password: asked again ("Incorrect password")`);
  await p.fill('#modal input[type="password"]', PW); await click('#modalActions .primary');
  await p.waitForFunction(() => /Password-protected PDF/.test(document.querySelector('#modalTitle')?.textContent || '') && !document.querySelector('#modal').hidden, null, { timeout: 15000 });
  ok(/the password you just entered/.test(await p.textContent('#modalBody')), `${tag} after opening: "Password-protected PDF" – unlock this copy?`);
  await click('#modalActions button:has-text("Unlock to edit")');
  await p.waitForFunction(() => window.__pdfstudio.S.sources.some(s => s.unlocked), null, { timeout: 30000 }); await p.waitForTimeout(500);
  ok(/Unlocked/.test(await p.textContent('#toast')), `${tag} unlocked: "${(await p.textContent('#toast')).trim().slice(0, 70)}…"`);
  await p.evaluate(() => window.__pdfstudio.setTool('text'));
  const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); V.scroller.scrollTop = pv.el.offsetTop; const r = pv.el.getBoundingClientRect(); return [r.left + r.width * 0.3, r.top + r.height * 0.3]; });
  if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
  await p.waitForSelector('.inl-ed'); await p.keyboard.type('Added after unlock'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await click('#btnSave');
  await save(`/tmp/prot-3-${T}.pdf`);
  ok(/File is not encrypted/.test(qpdf('--show-encryption', `/tmp/prot-3-${T}.pdf`).stdout), `${tag} saves unprotected (system qpdf: not encrypted)`);
  const t3 = execFileSync('pdftotext', [`/tmp/prot-3-${T}.pdf`, '-']).toString();
  ok(/Added after unlock/.test(t3) && /Protect test page 2/.test(t3), `${tag} edit + original content in the saved copy`);
  await click('#sheetClose');

  // ---- 4) owner-restricted file: remove restrictions ----
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await open(`/tmp/prot-2-${T}.pdf`);
  await p.waitForFunction(() => /PDF with restrictions/.test(document.querySelector('#modalTitle')?.textContent || '') && !document.querySelector('#modal').hidden, null, { timeout: 15000 });
  ok(/Only do this for files you're allowed to change/.test(await p.textContent('#modalBody')), `${tag} restricted file: says plainly what removing restrictions means`);
  await click('#modalActions button:has-text("Just view")');
  ok(/Export → Unlock/.test(await p.textContent('#toast')), `${tag} "Just view" says how to unlock later`);
  await click('#btnSave'); await p.waitForSelector('.save-status.err', { timeout: 30000 });
  ok(/is protected\. Unlock it first/.test(await p.textContent('.save-status')) && await p.isVisible('.save-status [data-act="unlock"]'), `${tag} saving a protected file explains and offers "Unlock it"`);
  await click('.save-status [data-act="unlock"]');
  await p.waitForSelector('#modal:not([hidden])'); await click('#modalActions button:has-text("Remove restrictions")');
  const st4 = await save(`/tmp/prot-4-${T}.pdf`);
  ok(/File is not encrypted/.test(qpdf('--show-encryption', `/tmp/prot-4-${T}.pdf`).stdout) && /Protect test page 1/.test(execFileSync('pdftotext', [`/tmp/prot-4-${T}.pdf`, '-']).toString()), `${tag} restrictions removed, saved unprotected ("${st4.trim().slice(0, 40)}")`);
  await click('#sheetClose');

  // ---- 5) unknown password: stays shut ----
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  const before = await pages();
  await open(`/tmp/prot-1-${T}.pdf`);
  await p.waitForSelector('#modal:not([hidden]) input[type="password"]'); await click('#modalActions button:has-text("Cancel")');
  await p.waitForTimeout(800);
  const tt = await p.textContent('#toast');
  ok(/was not opened: it needs its password/.test(tt), `${tag} no password: not opened ("${tt.trim()}")`);
  ok(await pages() === 0 && await p.isVisible('#empty') && await p.evaluate(() => !window.__pdfstudio.S.sources.length), `${tag} the protected file stays shut (no pages, back on the home screen; had ${before})`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await plain('/tmp/prot-plain.pdf');
await run(false); await run(true);
console.log(`\nprotect: ${results.filter(Boolean).length}/${results.length} passed`);

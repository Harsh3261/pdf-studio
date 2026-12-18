// Appearance: Auto follows the phone's light/dark setting, Light, Dark. node tests/theme.mjs [base]
// The theme is in place before the page's body exists (no flash), status-bar colours follow it, the switch on the start
// screen works and is remembered, Auto follows the phone live, and measured text contrast is ≥ 4.5:1 for every text
// checked in both themes. The camera screen stays dark.
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
// contrast of every visible text element against what is behind it (walking up to the first opaque background)
const CONTRAST = () => {
  const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const bgOf = (el) => { let layers = []; for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0) { layers.push(c); if ((c[3] ?? 1) >= 0.99) break; } } let base = [255, 255, 255]; for (const c of layers.reverse()) { const a = c[3] ?? 1; base = base.map((v, i) => v * (1 - a) + c[i] * a); } return base; };
  const out = [];
  for (const el of document.querySelectorAll('button, p, span, h1, h2, label, .tile *, .hint, .sub, .maker, #themeSw *')) {
    if (!el.offsetParent || !el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const st = getComputedStyle(el); if (st.visibility === 'hidden' || +st.opacity < 0.5) continue;
    const fg = rgb(st.color), bg = bgOf(el), a = fg[3] ?? 1, f = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
    const L1 = lum(f), L2 = lum(bg), cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    out.push({ t: el.textContent.trim().slice(0, 30), cr: +cr.toFixed(2), dis: el.disabled || !!el.closest('[disabled]') });
  }
  return out;
};
for (const scheme of ['light', 'dark']) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
  // record the theme at the moment <body> is created: set before anything is drawn?
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('pdfstudio.theme')) localStorage.setItem('pdfstudio.theme', 'auto'); } catch { } new MutationObserver((ms, o) => { if (document.body) { window.__atBody = document.documentElement.dataset.theme || 'none'; o.disconnect(); } }).observe(document, { childList: true, subtree: true }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile'); await p.waitForTimeout(300);
  const st = await p.evaluate(() => ({ atBody: window.__atBody, now: document.documentElement.dataset.theme, tc: document.querySelector('meta[name="theme-color"]').content, sb: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content, bg: getComputedStyle(document.body).backgroundColor }));
  ok(st.atBody === scheme && st.now === scheme, `[phone ${scheme}] Auto: ${scheme} theme in place before the page body exists (no flash) – ${st.bg}`);
  ok(st.tc === (scheme === 'light' ? '#ffffff' : '#131212') && st.sb === (scheme === 'light' ? 'default' : 'black-translucent'), `[phone ${scheme}] browser bar ${st.tc}, iPhone status bar "${st.sb}" (dark clock on light, light clock on dark)`);
  const low = (await p.evaluate(CONTRAST)).filter(x => !x.dis && x.cr < 4.5);
  const all = await p.evaluate(CONTRAST);
  ok(!low.length, `[phone ${scheme}] start screen: ${all.length} texts checked, all ≥ 4.5:1 contrast (lowest ${Math.min(...all.map(x => x.cr))})${low.length ? ' – low: ' + low.map(x => `"${x.t}" ${x.cr}`).join(', ') : ''}`);
  // inside a document: tray, sheet
  await p.evaluate(() => window.__pdfstudio.Panels.action && 0);
  await p.setInputFiles('#fileOpen', { name: 'blank.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF') });
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('.tab[data-tab="comment"]').click()); await p.waitForTimeout(400);
  const lowTray = (await p.evaluate(CONTRAST)).filter(x => !x.dis && x.cr < 4.5);
  ok(!lowTray.length, `[phone ${scheme}] tools tray (with the selected tool): all texts ≥ 4.5:1${lowTray.length ? ' – low: ' + lowTray.map(x => `"${x.t}" ${x.cr}`).join(', ') : ''}`);
  await p.evaluate(() => { document.querySelector('.tab[data-tab="comment"]').click(); window.__pdfstudio.Panels.action('pagesize'); }); await p.waitForTimeout(500);
  const lowSheet = (await p.evaluate(CONTRAST)).filter(x => !x.dis && x.cr < 4.5);
  ok(!lowSheet.length, `[phone ${scheme}] a panel (Page size): all texts ≥ 4.5:1${lowSheet.length ? ' – low: ' + lowSheet.map(x => `"${x.t}" ${x.cr}`).join(', ') : ''}`);
  if (scheme === 'light') {
    // the camera screen stays dark
    await p.evaluate(() => { document.querySelector('#sheetClose')?.click(); });
    await p.evaluate(() => window.__pdfstudio.Scan.Live.openLive()); await p.waitForSelector('#cam'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('#cam')).backgroundColor.match(/\d+/g).every(v => +v < 16)), `[phone light] the camera screen stays dark`);
    await p.evaluate(() => window.__pdfstudio.Scan.Live.closeLive()); await p.waitForTimeout(300);
    // switch: Dark, remembered over a reload, Auto follows the phone live
    await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#btnHome').click(); }); await p.waitForSelector('#themeSw [data-theme-v="dark"]');
    await p.tap('#themeSw [data-theme-v="dark"]'); await p.waitForTimeout(200);
    const d1 = await p.evaluate(() => ({ t: document.documentElement.dataset.theme, s: localStorage.getItem('pdfstudio.theme'), pressed: document.querySelector('#themeSw [aria-pressed="true"]').dataset.themeV }));
    await p.reload(); await p.waitForSelector('.tile');
    const d2 = await p.evaluate(() => ({ atBody: window.__atBody, t: document.documentElement.dataset.theme }));
    ok(d1.t === 'dark' && d1.s === 'dark' && d1.pressed === 'dark' && d2.atBody === 'dark' && d2.t === 'dark', `[phone light] Dark chosen on a light phone: switches at once, remembered after a reload (no flash: ${d2.atBody})`);
    await p.tap('#themeSw [data-theme-v="auto"]'); await p.waitForTimeout(200);
    const a1 = await p.evaluate(() => document.documentElement.dataset.theme);
    await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300);
    const a2 = await p.evaluate(() => document.documentElement.dataset.theme);
    await p.emulateMedia({ colorScheme: 'light' }); await p.waitForTimeout(300);
    const a3 = await p.evaluate(() => document.documentElement.dataset.theme);
    ok(a1 === 'light' && a2 === 'dark' && a3 === 'light', `[phone] Auto follows the phone live: ${a1} → phone goes dark → ${a2} → light again → ${a3}`);
    await p.tap('#themeSw [data-theme-v="light"]'); await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300);
    ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'light', `[phone] Light stays light when the phone goes dark`);
  }
  ok(!errs.length, `[phone ${scheme}] no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await b.close();
console.log(`\ntheme: ${results.filter(Boolean).length}/${results.length} passed`);

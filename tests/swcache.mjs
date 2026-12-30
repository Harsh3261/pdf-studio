// Updates download only what changed. Release A is installed and cached; the site switches to release B in which ONE
// file changed (css/app.css). After B takes over: fonts, PDF engine, icons are NOT downloaded again; the changed
// file is; the cached copy of the old file is dropped; every file B serves matches B's own content (fingerprints);
// offline, B still opens and its engine loads. Served like GitHub Pages (tests/ghserver.py, max-age=600).
// OLD_BUILD=<release A dir> node tests/swcache.mjs   (release B is made from it in /tmp)
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import crypto from 'node:crypto';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const A = process.env.OLD_BUILD || process.cwd(), B = '/tmp/swcache-B', LINK = process.env.SRV_LINK || '/home/claude/srv';
const BASE = `http://localhost:${process.env.PORT || 8090}/`;
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const point = (dir) => { try { fs.unlinkSync(LINK); } catch { } fs.symlinkSync(dir, LINK); };
// release B = A with one changed file, stamped one version up
fs.rmSync(B, { recursive: true, force: true }); execFileSync('cp', ['-a', A, B]); fs.rmSync(B + '/.git', { recursive: true, force: true });
fs.appendFileSync(B + '/css/app.css', '\n/* swcache test: changed */\n');
const vA = JSON.parse(fs.readFileSync(A + '/version.json', 'utf8')).version, vB = vA.replace(/(\d+)$/, (n) => String(+n + 1));
execFileSync('python3', [B + '/release.py', vB], { cwd: B });
const hashOf = (dir, p) => crypto.createHash('sha256').update(fs.readFileSync(`${dir}/${p}`)).digest('hex').slice(0, 20);

point(A);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const got = []; ctx.on('request', (r) => got.push(new URL(r.url()).pathname.replace(/^\//, '')));
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const cacheState = () => p.evaluate(async () => {
  const a = await caches.open('pdfstudio-assets'), keys = (await a.keys()).map(r => r.url.split('/__file__/')[1]);
  return { caches: await caches.keys(), files: keys.length, css: keys.filter(k => /\/css\/app\.css$/.test(k)) };
});
const settle = async (want) => { for (let i = 0; i < 120; i++) { const s = await cacheState(); if (s.files >= want) return s; await p.waitForTimeout(500); } return cacheState(); };
await p.goto(BASE); await p.waitForSelector('.tile');
await p.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active, null, { timeout: 30000 });
await p.reload(); await p.waitForSelector('.tile'); // controlled by A's worker now; it fills the cache in the background
const nA = (fs.readFileSync(A + '/sw.js', 'utf8').match(/const HASH = (\{.*\});/) ? Object.keys(JSON.parse(fs.readFileSync(A + '/sw.js', 'utf8').match(/const HASH = (\{.*\});/)[1])).filter(k => !k.startsWith('fonts/script/')).length : 0);
const sA = await settle(nA);
ok(sA.files === nA && sA.caches.includes('pdfstudio-assets'), `release ${vA}: all ${sA.files} files kept by fingerprint in the shared cache (${sA.caches.join(', ')})`);
const fontsA = got.filter(u => /\.woff2$/.test(u)).length; // first visit (page + worker requests)

// the site moves to B; reopen (as after a day away). "Downloaded" = requests that reached the server (its access log).
const LOG = process.env.GH_LOG || '/tmp/gh.log', logAt = fs.existsSync(LOG) ? fs.statSync(LOG).size : 0;
got.length = 0; point(B);
await p.goto(BASE + '?r=' + Date.now()); await p.waitForTimeout(1500);
await p.waitForFunction((v) => window.__pdfstudio?.version === v, vB, { timeout: 30000 }).catch(() => { });
const vNow = await p.evaluate(() => window.__pdfstudio?.version);
const nB = Object.keys(JSON.parse(fs.readFileSync(B + '/sw.js', 'utf8').match(/const HASH = (\{.*\});/)[1])).filter(k => !k.startsWith('fonts/script/')).length;
const sB = await settle(nB); await p.waitForTimeout(2500); const sB2 = await cacheState();
const served = fs.readFileSync(LOG, 'utf8').slice(logAt).split('\n').map(l => (/"GET ([^ ?"]+)/.exec(l) || [])[1]).filter(Boolean);
const fontsAgain = served.filter(u => /\.woff2$/.test(u)), engineAgain = served.filter(u => /vendor\/pdf(\.worker)?\.min\.mjs|qpdf\.wasm/.test(u)), cssAgain = served.filter(u => /css\/app\.css$/.test(u));
console.log(`   (${served.length} requests reached the server during the update: ${[...new Set(served)].join(" ")})`);
ok(vNow === vB, `the update to ${vB} took over (${vNow})`);
// the new page loads its own release's code from the server once (an old worker never answers for another release);
// nothing else: no fonts, no PDF worker, no qpdf engine
const bytes = (list) => list.reduce((t, u) => { try { return t + fs.statSync(B + (u === '/' ? '/index.html' : u)).size; } catch { return t; } }, 0);
const total = (() => { let t = 0; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (f.name === '.git' || f.name === 'tests') continue; const q = d + '/' + f.name; if (f.isDirectory()) walk(q); else t += fs.statSync(q).size; } }; walk(B); return t; })();
const heavy = served.filter(u => /\.woff2$|pdf\.worker|qpdf\.wasm|cmaps|\.wasm$/.test(u));
ok(fontsA > 50 && heavy.length === 0 && bytes([...new Set(served)]) < total * 0.15, `update downloaded ${(bytes([...new Set(served)]) / 1e6).toFixed(1)} MB (app code + the changed file) instead of the whole app (${(total / 1e6).toFixed(1)} MB): no fonts, no PDF worker, no engines`);
ok(cssAgain.length >= 1, `the one changed file was downloaded (css/app.css ×${cssAgain.length})`);
ok(sB2.css.length === 1 && sB2.css[0].startsWith(hashOf(B, 'css/app.css')), `only the new css/app.css is kept (fingerprint ${sB2.css[0]?.slice(0, 8)}…), the old one dropped`);
ok(!sB2.caches.includes('pdfstudio-' + vA) && sB2.caches.includes('pdfstudio-' + vB), `the old release's own cache is gone (${sB2.caches.join(', ')})`);
// everything B serves from the cache is B's content
const check = await p.evaluate(async () => { const out = {}; for (const u of ['css/app.css', 'vendor/pdf.worker.min.mjs', 'fonts/arimo-latin-400-normal.woff2']) { const r = await fetch(u + (u.endsWith('.css') || u.endsWith('.mjs') ? '?v=' + window.__pdfstudio.version : '')); const d = await crypto.subtle.digest('SHA-256', await r.arrayBuffer()); out[u] = [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 20); } return out; });
ok(Object.entries(check).every(([u, h]) => h === hashOf(B, u)), `served files match release ${vB} exactly (${Object.keys(check).join(', ')})`);
// offline
await ctx.setOffline(true);
await p.goto(BASE).catch(() => { }); await p.waitForSelector('.tile', { timeout: 15000 }).catch(() => { });
const off = await p.evaluate(async () => ({ v: window.__pdfstudio?.version, engine: (await fetch('vendor/pdf.worker.min.mjs?v=' + window.__pdfstudio?.version).then(r => r.ok).catch(() => false)) }));
await ctx.setOffline(false);
ok(off.v === vB && off.engine, `offline: release ${off.v} opens and its PDF engine loads`);
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close(); point(A);
console.log(`\nswcache: ${results.filter(Boolean).length}/${results.length} passed`);

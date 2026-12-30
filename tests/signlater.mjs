// A signed PDF changed afterwards must be called changed (1.18.0 / 3.11.0): an added update can replace every page and leaves the
// signature itself whole. Cases: signed · changed after · a byte of the signed part changed · signed twice (same pages: fine) · changed, then signed again by someone else · only blank bytes added ·
// a signature that does not start at the first byte. Also: a stray % in a ?file= link, and a certificate’s name shown as plain text.
// node tests/signlater.mjs [base]
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = '/tmp/signlater-' + process.pid; fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
const page = async () => { const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); return p; };
const mod = (p) => p.evaluate(() => performance.getEntriesByType('resource').map(r => r.name).find(n => /js\/save\.js/.test(n)).replace('save.js', 'sign.js'));
const d = await PL.PDFDocument.create(), f = await d.embedFont(PL.StandardFonts.Helvetica); d.addPage([612, 792]).drawText('Amount 100', { x: 72, y: 700, size: 14, font: f }); const plain = Buffer.from(await d.save({ useObjectStreams: false }));
const p0 = await page(), url = await mod(p0);
const sign = (buf, name) => p0.evaluate(async ([u, i, name]) => { const M = await import(u), B = Uint8Array.from(atob(i), c => c.charCodeAt(0)), c = await M.makeCertificate({ name, email: 't@example.com', org: 'X', password: 'pw' }), k = await M.readP12(new Uint8Array(c.p12 || c.bytes || c), 'pw'), o = await M.signPdf(B, k, { reason: 'Approved' }); let t = ''; for (const x of o.bytes || o) t += String.fromCharCode(x); return btoa(t); }, [url, buf.toString('base64'), name]).then(s => Buffer.from(s, 'base64'));
const signed = await sign(plain, 'Test Signer');
const tamper = (S) => { // an update that gives page 1 another content
  let t = S.toString('latin1'); const prev = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(t)[1], root = /\/Root (\d+) 0 R/.exec(t.slice(t.lastIndexOf('trailer')) + t)[1], size = Math.max(...[...t.matchAll(/\/Size (\d+)/g)].map(m => +m[1])), cn = /\/Contents \[?\s*(\d+) 0 R/.exec(t)[1];
  if (!t.endsWith('\n')) t += '\n'; const at = t.length, c = 'BT /F1 14 Tf 72 700 Td (FORGED) Tj ET'; t += `${cn} 0 obj\n<< /Length ${c.length} >>\nstream\n${c}\nendstream\nendobj\n`; const x = t.length;
  t += `xref\n${cn} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size} /Root ${root} 0 R /Prev ${prev} >>\nstartxref\n${x}\n%%EOF\n`; return Buffer.from(t, 'latin1'); };
const flip = Buffer.from(signed); { const i = flip.indexOf('%', 5) + 1; flip[i] ^= 1; }
const cases = { signed: [signed, /unchanged since signing/, 'ok'], changed: [tamper(signed), /changed after signing/, 'changed'], flipped: [flip, /not valid/, 'bad'], twice: [await sign(signed, 'Second Signer'), /2 signatures.*unchanged/, 'ok'], 'changed-between': [await sign(tamper(signed), 'Second Signer'), /changed after signing/, ['changed', 'ok']], blank: [Buffer.concat([signed, Buffer.from('\r\n\0 \n')]), /unchanged since signing/, 'ok'] };
{ // the first bytes left out of what is signed: moved in the file, the signature number for number the same
  const pre = Buffer.from('%PDF-1.7\n% unsigned words\n'), t = signed.toString('latin1'); cases.partial = [Buffer.concat([pre, Buffer.from(t.replace(/\/ByteRange \[([\d ]+)\]/, (m, n) => { const v = n.trim().split(/\s+/).map(Number), r = `/ByteRange [${v[0] + pre.length} ${v[1]} ${v[2] + pre.length} ${v[3]}]`; return r.length <= m.length ? r.slice(0, -1).padEnd(m.length - 1) + ']' : r; }), 'latin1')]), /not valid/, 'bad']; }
for (const [name, [bytes, says, st]] of Object.entries(cases)) {
  const path = `${OUT}/${name}.pdf`; fs.writeFileSync(path, bytes); const p = await page();
  await p.evaluate(() => { window.__said = []; setInterval(() => { for (const n of document.querySelectorAll('#toast, .notice span')) { const t = n.textContent; if (t && !window.__said.includes(t)) window.__said.push(t); } }, 50); });
  await p.setInputFiles('#fileOpen', path); await p.waitForFunction(() => window.__pdfstudio.S.sources[0]?.sigs, null, { timeout: 30000 }); await p.waitForTimeout(1600);
  const r = await p.evaluate(async (u) => { const M = await import(u), L = window.__pdfstudio.S.sources[0].sigs; M.openSignatures(); return { said: window.__said, st: L.map(M.standing), text: L.map(M.describe), rows: [...document.querySelectorAll('.sig-row')].map(e => e.className) }; }, url);
  ok(r.said.some(t => says.test(t)), `${name}: on opening it says “${r.said.find(t => /sign/i.test(t)) || r.said.join(' / ')}”`);
  ok(r.st.length && r.st.every((s, i) => s === [st].flat()[Math.min(i, [st].flat().length - 1)] && r.rows[i].includes(s)), `${name}: Check signatures shows ${r.st.join(', ')}`);
  if (st !== 'ok') ok(!r.text[0].startsWith('✓'), `${name}: no tick`); await p.close();
}
{ const p = await b.newPage(), e2 = []; p.on('pageerror', e => e2.push(e.message)); await p.goto(BASE); await p.evaluate(() => { localStorage.setItem('pdfvista.cert', JSON.stringify({ name: '<img src=x onerror="window.__bad=1">', p12: btoa('x') })); localStorage.setItem('pdfstudio.cert', localStorage.getItem('pdfvista.cert')); }); await p.reload(); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/signed.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0); await p.evaluate(async (u) => { const M = await import(u); M.openCertSign(async () => null); }, url); await p.waitForTimeout(800);
  const r = await p.evaluate(() => ({ bad: !!window.__bad, t: document.querySelector('[data-act="cert-saved"]')?.innerText || '' })); ok(!r.bad && r.t.includes('<img'), 'a certificate’s name is shown as text, never run');
  await p.goto(BASE + '?file=' + encodeURIComponent(BASE + 'nothing%zz.pdf')); await p.waitForTimeout(2500); ok(!e2.length && await p.evaluate(() => /could not be opened/.test(document.querySelector('#toast')?.textContent || '')), 'a stray % in a file link: a message, no error'); await p.close(); }
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); fs.rmSync(OUT, { recursive: true, force: true }); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);

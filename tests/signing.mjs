// Digital signatures (2.34). node tests/signing.mjs [base]
// Fill & Sign → Sign digitally with a .p12 made by OpenSSL (legacy RC2/3DES and modern AES): a visible box on the
// page, reason / location; the signed copy is checked by poppler (pdfsig) and pyHanko (intact, valid, whole file).
// The signed file opened again says it is signed and unchanged; signing it again unchanged (with a certificate made
// on the device) keeps the first signature valid (incremental); a wrong password is refused with a reason; a
// changed copy warns that earlier signatures break; a tampered file and a pyHanko-signed file are checked right.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/signtest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
// fixtures: a 3-page PDF, OpenSSL certificates (.p12 legacy + modern), a pyHanko-signed PDF
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/doc.pdf')
for i in range(3): c.drawString(72, 720, f'Procedure DOC-012 page {i+1}'); c.showPage()
c.save()`]);
sh('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', `${OUT}/key.pem`, '-out', `${OUT}/cert.pem`, '-days', '365', '-nodes', '-subj', '/CN=Harsh Test/O=Sample QA']);
sh('openssl', ['pkcs12', '-export', '-inkey', `${OUT}/key.pem`, '-in', `${OUT}/cert.pem`, '-out', `${OUT}/legacy.p12`, '-passout', 'pass:secret', '-legacy']);
sh('openssl', ['pkcs12', '-export', '-inkey', `${OUT}/key.pem`, '-in', `${OUT}/cert.pem`, '-out', `${OUT}/modern.p12`, '-passout', 'pass:secret']);
sh('python3', ['-c', `
from pyhanko.sign import signers
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
s = signers.SimpleSigner.load('${OUT}/key.pem', '${OUT}/cert.pem')
with open('${OUT}/doc.pdf', 'rb') as f:
    out = signers.sign_pdf(IncrementalPdfFileWriter(f), signers.PdfSignatureMetadata(field_name='ExtSig', reason='External'), signer=s)
    open('${OUT}/ext.pdf', 'wb').write(out.getbuffer())`]);
const pdfsig = (f) => sh('pdfsig', [f]).stdout;
const hanko = (f, roots) => sh('python3', ['-c', `
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko_certvalidator import ValidationContext
from pyhanko.keys import load_cert_from_pemder
vc = ValidationContext(trust_roots=[load_cert_from_pemder(p) for p in ${JSON.stringify(roots)}])
with open('${f}', 'rb') as fh:
    for s in PdfFileReader(fh).embedded_signatures:
        st = validate_pdf_signature(s, vc); print(s.field_name, st.intact, st.valid, st.coverage.name)`]).stdout.trim();

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.addInitScript(() => { addEventListener('DOMContentLoaded', () => { const t = document.querySelector('#toast'); if (t) new MutationObserver(() => { if (t.textContent.trim()) window.__lastToast = t.textContent.trim(); }).observe(t, { childList: true, characterData: true, subtree: true }); }); }); // (a message fades and its text goes: keep the last one)
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const tool = async (t) => { await p.click('.tab[data-tab="sign"]'); if (mobile) { if (await p.isHidden('#tray')) await p.click('.tab[data-tab="sign"]'); await tap(`#tray .tool[data-t="${t}"]`); } else await tap(`#toolstrip .tool[data-t="${t}"]`); };
  const modalPick = async (re, ms = 4000) => { const ok2 = await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: ms }).then(() => true).catch(() => false); if (!ok2) return false; for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); await p.waitForTimeout(150); return true; } return false; };
  const fill = async (sel, v) => { await p.fill(sel, v); await p.dispatchEvent(sel, 'input'); };
  const open = async (f) => { await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.evaluate(() => { document.querySelector('#toast').textContent = ''; document.querySelector('#notices')?.remove(); window.__lastToast = ''; }); await p.setInputFiles('#fileOpen', f); await modalPick(/Open as new/, 1500); await p.waitForFunction((n) => window.__pdfstudio.S.fileName === n, f.split('/').pop()); await p.waitForTimeout(1500); return p.evaluate(() => ([...document.querySelectorAll('.notice span')].pop() || document.querySelector('#toast')).textContent.trim()); };
  // sign; returns the saved path (and the toast)
  const sign = async (name, { file, pass, create, reason, keep = /Not now/ } = {}) => {
    await tool('@certsign'); await p.waitForSelector('#sheet[data-kind="certsign"]');
    if (file) await p.setInputFiles('#sheet [data-cert="file"]', file);
    if (create) {
      await tap('#sheet [data-act="cert-create"]'); await p.waitForFunction(() => !document.querySelector('#modal').hidden);
      await fill('#modal [data-cert="cn"]', create); await fill('#modal [data-cert="newpw"]', 'pw1234'); await fill('#modal [data-cert="newpw2"]', 'pw1234');
      const dlc = p.waitForEvent('download', { timeout: 30000 }); await modalPick(/^Create$/); if (mobile) await modalPick(/Download/, 8000); await (await dlc).saveAs(`${OUT}/made-${mobile ? 't' : 'd'}.p12`);
      await p.waitForTimeout(300);
    }
    if (pass != null) await fill('#sheet [data-cert="password"]', pass);
    if (reason) await fill('#sheet [data-cert="reason"]', reason);
    await fill('#sheet [data-cert="location"]', 'Kitchener');
    const dl = p.waitForEvent('download', { timeout: 30000 }).catch(() => null);
    await tap('#sheet [data-act="cert-sign"]');
    await modalPick(/Sign the changed copy/, 1500);
    await modalPick(keep, 3000);
    if (mobile) await modalPick(/Download/, 8000);
    const d = await dl; if (!d) return { toast: await p.evaluate(() => window.__lastToast || '') };
    const f = `${OUT}/${name}`; await d.saveAs(f); await p.waitForTimeout(400);
    return { f, toast: await p.evaluate(() => window.__lastToast || ''), name: d.suggestedFilename() };
  };
  await p.goto(BASE); await p.waitForSelector('.tile');
  await open(`${OUT}/doc.pdf`);
  // wrong password
  let r = await sign('x.pdf', { file: `${OUT}/legacy.p12`, pass: 'nope' });
  ok(!r.f && /password is not right/.test(r.toast), `${tag} wrong password refused: “${r.toast}”`);
  await p.click('#sheetClose').catch(() => { });
  // sign with the legacy .p12 (visible box on page 1)
  r = await sign(`s1-${mobile ? 't' : 'd'}.pdf`, { file: `${OUT}/legacy.p12`, pass: 'secret', reason: 'Approved' });
  ok(r.f && r.name === 'doc (signed).pdf' && /✓ Signed by Harsh Test.*Approved.*unchanged/.test(r.toast), `${tag} signed with an OpenSSL .p12 (legacy): ${r.name} – “${r.toast.slice(0, 90)}…”`);
  let ps = pdfsig(r.f);
  ok(/Signature is Valid/.test(ps) && /Total document signed/.test(ps) && /Harsh Test/.test(ps) && /SHA-256/.test(ps), `${tag} pdfsig: valid, total document, SHA-256`);
  ok(hanko(r.f, [`${OUT}/cert.pem`]) === 'Signature1 True True ENTIRE_FILE', `${tag} pyHanko: ${hanko(r.f, [`${OUT}/cert.pem`])}`);
  sh('pdftoppm', ['-r', '150', '-f', '1', '-l', '1', '-png', '-singlefile', r.f, `${OUT}/box-${mobile ? 't' : 'd'}`]);
  const blue = +sh('python3', ['-c', `from PIL import Image;im=Image.open('${OUT}/box-${mobile ? 't' : 'd'}.png').convert('RGB');w,h=im.size;print(sum(1 for x in range(w-560,w) for y in range(h-220,h) if (lambda q: q[2]>150 and q[0]<120)(im.getpixel((x,y)))))`]).stdout.trim();
  ok(blue > 100, `${tag} the visible signature box is on the page (bottom right)`);
  // reopen it: signed and unchanged
  let t = await open(r.f);
  ok(/digitally signed \(by Harsh Test\) – unchanged/.test(t), `${tag} opening the signed file: “${t.slice(0, 80)}…”`);
  await tool('@sigcheck'); await p.waitForSelector('#sheet[data-kind="signatures"]');
  ok(/✓ Signed by Harsh Test/.test(await p.textContent('#sheet')), `${tag} Check signatures lists it ✓`);
  await p.click('#sheetClose');
  // second signer, unchanged file, with a certificate made on the device (modern .p12 flow)
  const s1 = r.f;
  r = await sign(`s2-${mobile ? 't' : 'd'}.pdf`, { create: 'Second Approver', reason: 'Reviewed' });
  ps = pdfsig(r.f);
  ok(r.f && (ps.match(/Signature is Valid/g) || []).length === 2 && /Second Approver/.test(ps), `${tag} second signature added to the unchanged file: both valid (pdfsig)`);
  ok(fs.existsSync(`${OUT}/made-${mobile ? 't' : 'd'}.p12`) && /Second Approver/.test(sh('openssl', ['pkcs12', '-in', `${OUT}/made-${mobile ? 't' : 'd'}.p12`, '-passin', 'pass:pw1234', '-nokeys', '-legacy']).stdout + sh('openssl', ['pkcs12', '-in', `${OUT}/made-${mobile ? 't' : 'd'}.p12`, '-passin', 'pass:pw1234', '-nokeys']).stdout), `${tag} the certificate made here is a real .p12 (OpenSSL opens it)`);
  // a changed copy: warned, the new signature valid, the old one broken
  await open(s1);
  await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs.push({ id: 'zz', type: 'text', rect: [72, 600, 200, 620], text: 'added', family: 'sans', size: 12, color: '#000000' }); S.dirty = true; });
  r = await sign(`s3-${mobile ? 't' : 'd'}.pdf`, { file: `${OUT}/modern.p12`, pass: 'secret' });
  ps = pdfsig(r.f);
  ok(r.f && /Signature is Valid/.test(ps) && /(Digest Mismatch|Invalid|not valid|Signature is Invalid)/i.test(ps), `${tag} signing a changed copy (modern AES .p12): warned; new signature valid, the earlier one shows broken`);
  // tampered file
  const tb = fs.readFileSync(s1); tb[300] ^= 1; fs.writeFileSync(`${OUT}/tampered-${mobile ? 't' : 'd'}.pdf`, tb);
  t = await open(`${OUT}/tampered-${mobile ? 't' : 'd'}.pdf`);
  ok(/not valid/.test(t), `${tag} a tampered signed file: “${t.slice(0, 90)}…”`);
  // signed elsewhere (pyHanko)
  t = await open(`${OUT}/ext.pdf`);
  ok(/digitally signed \(by Harsh Test\) – unchanged/.test(t), `${tag} a pyHanko-signed file is checked ✓`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nsigning: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);

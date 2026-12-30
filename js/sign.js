// Digital signatures (PAdES-style, adbe.pkcs7.detached), on the device. Signing uses your own certificate (.p12 /
// .pfx, with its password) – or one made here – and is added as an incremental update, so earlier signatures stay
// valid; the signature covers the whole file. Checking reads every signature in a PDF: who signed, when, whether
// the signed bytes are unchanged and the signature is mathematically valid, and whether anything was added after.
// Trust (is the signer's certificate issued by an authority you trust?) is not checked here – said so plainly.
import { findBytes, rectFromAnchor, PL, el, pdfjsLib, PDFJS_OPTS } from './lib.js?v=3.14.0';
import { openSheet, closeSheet, toast, deliverFile, busy, seg, modal } from './ui.js?v=3.14.0';
import { S, Viewport, asOpened } from './state.js?v=3.14.0';
import { V } from './viewer.js?v=3.14.0';
import { icon } from './icons.js?v=3.14.0';

let forgeP = null;
export function loadForge() {
  return forgeP ??= new Promise((res, rej) => {
    if (window.forge?.pkcs7) return res(window.forge);
    const s = document.createElement('script');
    s.src = new URL('../vendor/forge/forge.min.js?v=3.14.0', import.meta.url).href;
    s.onload = () => window.forge ? res(window.forge) : rej(new Error('the signing tool did not start'));
    s.onerror = () => { forgeP = null; rej(new Error('the signing tool could not be loaded')); };
    document.head.append(s);
  });
}
const bin = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };
const u8of = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
const latin1 = (s) => u8of(s);
const cn = (subj) => subj.getField('CN')?.value || subj.getField('O')?.value || subj.getField('E')?.value || subj.attributes.map(a => a.value).join(', ') || 'Unknown';

// ---------- certificates ----------
export async function readP12(bytes, password) {
  const forge = await loadForge();
  let p12;
  try { p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin(bytes)), false, password || ''); }
  catch (e) {
    if (/mac|password|Invalid/i.test(String(e.message))) throw new Error('the password is not right for this certificate file');
    if (/OID|not supported|unsupported/i.test(String(e.message))) throw new Error('this certificate file uses encryption this app cannot read – export it again from your certificate store as .p12 with “3DES” / “TripleDES”');
    throw new Error('this is not a certificate file (.p12 / .pfx), or it is damaged');
  }
  const keys = [...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []), ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])];
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map(b => b.cert).filter(Boolean);
  const key = keys.find(k => k.key)?.key;
  if (!key) throw new Error(keys.length ? 'this certificate’s key is an elliptic-curve key; only RSA keys can sign here' : 'there is no private key in this file – it must be the .p12 / .pfx that includes your key');
  const cert = certs.find(c => c.publicKey?.n && c.publicKey.n.equals(key.n)) || certs[0];
  if (!cert) throw new Error('there is no certificate in this file');
  const chain = certs.filter(c => c !== cert);
  const now = new Date();
  return { key, cert, chain, name: cn(cert.subject), issuer: cn(cert.issuer), email: cert.subject.getField('E')?.value || '', notAfter: cert.validity.notAfter, notBefore: cert.validity.notBefore, expired: now > cert.validity.notAfter || now < cert.validity.notBefore, selfSigned: cert.isIssuer(cert) };
}
// a signing certificate made on this device: RSA-2048 (WebCrypto), self-signed, 3DES .p12 (opens in Acrobat, Windows, macOS)
export async function makeCertificate({ name, email, org, years = 3, password }) {
  const forge = await loadForge();
  let keys;
  if (crypto?.subtle) {
    const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const pk = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
    const privateKey = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(bin(pk)));
    keys = { privateKey, publicKey: forge.pki.setRsaPublicKey(privateKey.n, privateKey.e) };
  } else keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  const sn = new Uint8Array(12); crypto.getRandomValues(sn); sn[0] &= 0x7f; cert.serialNumber = [...sn].map(b => b.toString(16).padStart(2, '0')).join('');
  cert.validity.notBefore = new Date(Date.now() - 60000); cert.validity.notAfter = new Date(); cert.validity.notAfter.setFullYear(cert.validity.notAfter.getFullYear() + years);
  const attrs = [{ name: 'commonName', value: name }, ...(org ? [{ name: 'organizationName', value: org }] : []), ...(email ? [{ name: 'emailAddress', value: email }] : [])];
  cert.setSubject(attrs); cert.setIssuer(attrs);
  cert.setExtensions([{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, nonRepudiation: true }, { name: 'extKeyUsage', emailProtection: true, codeSigning: false }, { name: 'subjectKeyIdentifier' }]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des', friendlyName: name });
  return u8of(forge.asn1.toDer(asn).getBytes());
}

// ---------- signing ----------
const pdfDate = (d) => { const p = (n) => String(n).padStart(2, '0'), o = -d.getTimezoneOffset(); return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${o >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(o) / 60))}'${p(Math.abs(o) % 60)}'`; };
const hexText = (s) => { let h = 'FEFF'; for (const ch of String(s)) { const c = ch.codePointAt(0); if (c > 0xFFFF) { const v = c - 0x10000; h += (0xD800 + (v >> 10)).toString(16).padStart(4, '0') + (0xDC00 + (v & 0x3FF)).toString(16).padStart(4, '0'); } else h += c.toString(16).padStart(4, '0'); } return `<${h.toUpperCase()}>`; };
const winAnsi = (s) => String(s).replace(/[^\x20-\x7e\xa0-\xff]/g, '?').replace(/[\\()]/g, (c) => '\\' + c);
const SIG_HEX = 32768; // room for the signature (hex digits): certificate chain + signature + attributes
// appearance: a box with "Digitally signed by …", date, reason, location
function appearance(w, h, lines) {
  const size = Math.max(5, Math.min(9, (h - 6) / (lines.length * 1.25))), lead = size * 1.25;
  let s = `q 1 1 1 rg 0 0 ${w.toFixed(2)} ${h.toFixed(2)} re f Q q 0.12 0.37 0.84 RG 0.8 w 0.4 0.4 ${(w - 0.8).toFixed(2)} ${(h - 0.8).toFixed(2)} re S Q BT 0.1 0.1 0.12 rg`;
  lines.forEach((t, i) => { s += ` /F1 ${(i ? size : size + 0.5).toFixed(2)} Tf 1 0 0 1 4 ${(h - 4 - size - i * lead).toFixed(2)} Tm (${winAnsi(t)}) Tj`; });
  return s + ' ET';
}
export async function signPdf(input, cred, { reason = '', location = '', contact = '', visible = null, fieldName } = {}) {
  const forge = await loadForge();
  const B = input instanceof Uint8Array ? input : new Uint8Array(input);
  const doc = await PL.PDFDocument.load(B, { updateMetadata: false, ignoreEncryption: false });
  const ctx = doc.context, { PDFName: N, PDFDict, PDFArray, PDFRef } = PL;
  const tail = bin(B.subarray(Math.max(0, B.length - 2048)));
  const prevM = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail) || [...tail.matchAll(/startxref\s+(\d+)/g)].at(-1);
  if (!prevM) throw new Error('the file has no cross-reference table to add a signature to');
  const prev = +prevM[1];
  const now = new Date();
  const objs = new Map(); // num → text (or Uint8Array)
  // new object numbers after every one in use (also those of earlier incremental updates)
  const sizes = [...tail.matchAll(/\/Size\s+(\d+)/g)].map(m => +m[1]);
  let nextNum = Math.max(ctx.largestObjectNumber + 1, ...sizes, 1);
  const alloc = () => PL.PDFRef.of(nextNum++, 0);
  // the signature value (placeholders filled in below)
  const sigRef = alloc();
  const BR = '[0 ********** ********** **********]';
  objs.set(sigRef.objectNumber, `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange ${BR} /Contents <${'0'.repeat(SIG_HEX)}> /M (${pdfDate(now)}) /Name ${hexText(cred.name)}${reason ? ' /Reason ' + hexText(reason) : ''}${location ? ' /Location ' + hexText(location) : ''}${contact ? ' /ContactInfo ' + hexText(contact) : ''} /Prop_Build << /App << /Name /PDF#20Studio >> >> >>`);
  // the field + widget (one object), on a page: visible with a box, or invisible (zero size)
  const pages = doc.getPages(), pi = Math.min(pages.length - 1, Math.max(0, visible?.page ?? pages.length - 1)), page = pages[pi];
  const rect = visible?.rect || [0, 0, 0, 0];
  // field names already in the form (walked by hand: getForm() would change the file)
  const cat = doc.catalog, afRaw = cat.get(N.of('AcroForm')), af = cat.lookup(N.of('AcroForm'));
  const existing = [];
  const walk = (arr, depth = 0) => { if (!(arr instanceof PDFArray) || depth > 8) return; for (const r of arr.asArray()) { const d = ctx.lookup(r); if (!(d instanceof PDFDict)) continue; const t = d.lookup(N.of('T')); if (t?.decodeText) existing.push(t.decodeText()); walk(d.lookup(N.of('Kids')), depth + 1); } };
  if (af instanceof PDFDict) walk(af.lookup(N.of('Fields')));
  let fname = fieldName || 'Signature1'; for (let k = 2; existing.includes(fname); k++) fname = `Signature${k}`;
  const wRef = alloc();
  let ap = '';
  if (visible) {
    const rot = visible.rot || 0, dx = Math.abs(rect[2] - rect[0]), dy = Math.abs(rect[3] - rect[1]), [w, h] = rot % 180 ? [dy, dx] : [dx, dy], turn = { 90: `0 1 -1 0 ${h.toFixed(2)} 0`, 180: `-1 0 0 -1 ${w.toFixed(2)} ${h.toFixed(2)}`, 270: `0 -1 1 0 0 ${w.toFixed(2)}` }[rot];
    const lines = [`Digitally signed by ${cred.name}`, `Date: ${now.toLocaleString()}`, ...(reason ? [`Reason: ${reason}`] : []), ...(location ? [`Location: ${location}`] : [])];
    const content = appearance(w, h, lines), apRef = alloc();
    objs.set(apRef.objectNumber, latin1(`<< /Type /XObject /Subtype /Form /BBox [0 0 ${w.toFixed(2)} ${h.toFixed(2)}]${turn ? ` /Matrix [${turn}]` : ''} /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> >> >> /Length ${content.length} >>\nstream\n${content}\nendstream`));
    ap = ` /AP << /N ${apRef.objectNumber} 0 R >>${rot ? ` /MK << /R ${rot} >>` : ''}`;
  }
  objs.set(wRef.objectNumber, `<< /Type /Annot /Subtype /Widget /FT /Sig /T ${hexText(fname)} /V ${sigRef.objectNumber} 0 R /F 132 /Rect [${rect.map(v => (+v).toFixed(2)).join(' ')}] /P ${page.ref.objectNumber} ${page.ref.generationNumber} R${ap} >>`);
  // the page lists the widget
  const pnode = page.node, annots = pnode.lookup(N.of('Annots'));
  const list = annots instanceof PDFArray ? annots.asArray().slice() : [];
  const annotsRef = pnode.get(N.of('Annots'));
  if (annotsRef instanceof PDFRef && annots instanceof PDFArray) objs.set(annotsRef.objectNumber, `[${[...list.map(r => r.toString()), `${wRef.objectNumber} 0 R`].join(' ')}]`);
  else { pnode.set(N.of('Annots'), ctx.obj([...list, wRef])); objs.set(page.ref.objectNumber, pnode.toString()); }
  // the form lists the field; SigFlags 3 (signatures exist, append only)
  const rootNum = ctx.trailerInfo.Root.objectNumber;
  if (af instanceof PDFDict) {
    const fRaw = af.get(N.of('Fields')), fields = af.lookup(N.of('Fields'));
    const arr = fields instanceof PDFArray ? fields.asArray().slice() : [];
    if (fRaw instanceof PDFRef && fields instanceof PDFArray) objs.set(fRaw.objectNumber, `[${[...arr.map(r => r.toString()), `${wRef.objectNumber} 0 R`].join(' ')}]`);
    else af.set(N.of('Fields'), ctx.obj([...arr, wRef]));
    af.set(N.of('SigFlags'), ctx.obj(3));
    if (afRaw instanceof PDFRef) objs.set(afRaw.objectNumber, af.toString()); else objs.set(rootNum, cat.toString());
  } else {
    const afRef = alloc();
    objs.set(afRef.objectNumber, `<< /Fields [${wRef.objectNumber} 0 R] /SigFlags 3 >>`);
    cat.set(N.of('AcroForm'), afRef);
    objs.set(rootNum, cat.toString());
  }
  // the incremental update: objects, a cross-reference table, the trailer pointing back at the previous one
  const nums = [...objs.keys()].sort((a, b) => a - b);
  const offs = new Map(); let pos = B.length + 1;
  const parts = [];
  for (const n of nums) {
    const body = objs.get(n), head = `${n} 0 obj\n`, foot = '\nendobj\n';
    const bodyBytes = typeof body === 'string' ? latin1(body) : body;
    offs.set(n, pos); parts.push(latin1(head), bodyBytes, latin1(foot)); pos += head.length + bodyBytes.length + foot.length;
  }
  let xref = 'xref\n', i = 0;
  while (i < nums.length) { let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++; xref += `${nums[i]} ${j - i + 1}\n` + nums.slice(i, j + 1).map(n => `${String(offs.get(n)).padStart(10, '0')} 00000 n\r\n`).join(''); i = j + 1; }
  const T = ctx.trailerInfo, size = Math.max(nextNum, nums.at(-1) + 1);
  const trailer = `trailer\n<< /Size ${size} /Root ${T.Root.toString()}${T.Info ? ' /Info ' + T.Info.toString() : ''}${T.ID ? ' /ID ' + T.ID.toString() : ''} /Prev ${prev} >>\nstartxref\n${pos}\n%%EOF\n`;
  const total = B.length + 1 + parts.reduce((a, p) => a + p.length, 0) + xref.length + trailer.length;
  const F = new Uint8Array(total); F.set(B); F[B.length] = 10; let o = B.length + 1;
  for (const p of parts) { F.set(p, o); o += p.length; }
  F.set(latin1(xref + trailer), o);
  // where the placeholders are
  const sigAt = offs.get(sigRef.objectNumber), seg = bin(F.subarray(sigAt, sigAt + 200 + SIG_HEX));
  const brAt = sigAt + seg.indexOf(BR), cAt = sigAt + seg.indexOf('/Contents <') + 10, cEnd = cAt + SIG_HEX + 2;
  const br = [0, cAt, cEnd, F.length - cEnd];
  const brText = `[${br.join(' ')}]`.padEnd(BR.length, ' ');
  if (brText.length > BR.length) throw new Error('the file is too large to sign here');
  F.set(latin1(brText), brAt);
  // the signature: SHA-256 over the file minus the gap, CMS SignedData (detached), signer's chain included
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(bin(F.subarray(0, cAt)) + bin(F.subarray(cEnd)));
  p7.addCertificate(cred.cert); for (const c of cred.chain || []) p7.addCertificate(c);
  p7.addSigner({ key: cred.key, certificate: cred.cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: now }] });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes(), hex = forge.util.bytesToHex(der).toUpperCase();
  if (hex.length > SIG_HEX) throw new Error('the certificate chain is too long to fit');
  F.set(latin1(hex.padEnd(SIG_HEX, '0')), cAt + 1);
  return F;
}

// ---------- checking ----------
const OID = { '2.16.840.1.101.3.4.2.1': 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512', '1.3.14.3.2.26': 'sha1' };
export async function checkSignatures(bytes) {
  const forge = await loadForge(), B = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let doc; try { doc = await PL.PDFDocument.load(B, { updateMetadata: false, ignoreEncryption: true }); } catch { return []; }
  const { PDFName: N, PDFDict, PDFArray, PDFHexString, PDFString } = PL;
  const out = [];
  // signature fields (walked by hand through the form's field tree)
  const ctx = doc.context, fields = [];
  const walk = (arr, depth = 0, inhFT = null) => { if (!(arr instanceof PDFArray) || depth > 8) return; for (const ref of arr.asArray()) { const d = ctx.lookup(ref); if (!(d instanceof PDFDict)) continue; const ft = d.lookup(N.of('FT'))?.toString() || inhFT; const t = d.lookup(N.of('T')); if (ft === '/Sig' && d.lookup(N.of('V')) instanceof PDFDict) fields.push({ d, name: t?.decodeText?.() || 'Signature' }); walk(d.lookup(N.of('Kids')), depth + 1, ft); } };
  const af = doc.catalog.lookup(N.of('AcroForm')); if (af instanceof PDFDict) walk(af.lookup(N.of('Fields')));
  for (const f of fields) {
    const v = f.d.lookup(N.of('V'));
    const r = { field: f.name, name: '', time: null, reason: '', location: '', intact: false, valid: false, coversAll: false, later: false, partial: false, selfSigned: false, issuer: '', notes: [] };
    try {
      const txt = (k) => { const x = v.lookup(N.of(k)); return x instanceof PDFHexString || x instanceof PDFString ? x.decodeText() : ''; };
      r.reason = txt('Reason'); r.location = txt('Location'); r.name = txt('Name');
      const brA = v.lookup(N.of('ByteRange')); const br = brA instanceof PDFArray ? brA.asArray().map(x => x.asNumber()) : [];
      const c = v.lookup(N.of('Contents')); const cbytes = c instanceof PDFHexString ? c.asBytes() : c instanceof PDFString ? c.asBytes() : null;
      if (br.length !== 4 || !cbytes) { r.notes.push('the signature has no byte range or value'); out.push(r); continue; }
      // (3.11.0) the signed bytes must be the whole file but for the signature's own value: from the first byte, with a gap that holds that value and
      // nothing else. After them only blank bytes may follow – anything more was added after signing, and can change every page.
      const end = br[2] + br[3], gap = bin(B.subarray(br[1], br[2])), hexOf = forge.util.bytesToHex(bin(cbytes));
      r.partial = br[0] !== 0 || br[2] < br[1] || end > B.length || !/^<[0-9a-fA-F\s]*>$/.test(gap) || gap.replace(/[<>\s]/g, '').toLowerCase() !== hexOf;
      let last = B.length; while (last > end && (B[last - 1] === 0 || B[last - 1] === 10 || B[last - 1] === 13 || B[last - 1] === 32)) last--;
      r.later = last > end; r.end = end; r.coversAll = !r.partial && !r.later;
      const signed = bin(B.subarray(br[0], br[0] + br[1])) + bin(B.subarray(br[2], br[2] + br[3]));
      const asn = forge.asn1.fromDer(bin(cbytes), { strict: false, parseAllBytes: false });
      // ContentInfo → SignedData
      const sd = asn.value[1].value[0], items = sd.value;
      const certsNode = items.find(x => x.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && x.type === 0);
      const sis = items[items.length - 1].value[0].value; // first SignerInfo
      const certs = (certsNode?.value || []).map(cn2 => { try { return forge.pki.certificateFromAsn1(cn2); } catch { return null; } }).filter(Boolean);
      const digOid = forge.asn1.derToOid(sis[2].value[0].value), alg = OID[digOid];
      const attrsNode = sis.find(x => x.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && x.type === 0);
      const sigVal = sis.find(x => x.type === forge.asn1.Type.OCTETSTRING && x.tagClass === forge.asn1.Class.UNIVERSAL)?.value;
      // the signer: matched by issuer + serial (or the first certificate)
      const sid = sis[1], serial = forge.util.bytesToHex(sid.value?.[1]?.value || '');
      const cert = certs.find(c2 => c2.serialNumber.replace(/^0+/, '') === serial.replace(/^0+/, '')) || certs[0];
      if (cert) { r.name = cn(cert.subject) || r.name; r.issuer = cn(cert.issuer); r.selfSigned = cert.isIssuer(cert); r.notAfter = cert.validity.notAfter; }
      if (!alg) { r.notes.push('it uses a digest this app does not know'); out.push(r); continue; }
      const md = forge.md[alg].create(); md.update(signed); const digest = md.digest().bytes();
      if (attrsNode) {
        const md2 = attrsNode.value.find(a => forge.asn1.derToOid(a.value[0].value) === forge.pki.oids.messageDigest);
        const st = attrsNode.value.find(a => forge.asn1.derToOid(a.value[0].value) === forge.pki.oids.signingTime);
        r.intact = md2 && md2.value[1].value[0].value === digest;
        if (st) { try { r.time = forge.asn1.utcTimeToDate?.(st.value[1].value[0].value) || null; } catch { } }
        // the signature is over the attributes, re-tagged as a SET
        const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrsNode.value);
        const mdA = forge.md[alg].create(); mdA.update(forge.asn1.toDer(set).getBytes());
        try { r.valid = !!cert?.publicKey?.verify && cert.publicKey.verify(mdA.digest().bytes(), sigVal); } catch { r.valid = false; if (cert && !cert.publicKey?.n) r.notes.push('its key type could not be checked here'); }
      } else {
        r.intact = true;
        try { r.valid = !!cert?.publicKey?.verify && cert.publicKey.verify(digest, sigVal); } catch { r.valid = false; }
      }
      if (!r.time) { const m = v.lookup(N.of('M')); const s = m instanceof PDFString || m instanceof PDFHexString ? m.decodeText() : ''; const mm = /D:(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(s); if (mm) r.time = new Date(+mm[1], mm[2] - 1, +mm[3], +mm[4], +mm[5], +mm[6]); }
    } catch (e) { r.notes.push('its signature could not be read (' + (e.message || e) + ')'); }
    out.push(r);
  }
  // something was added after a signature: often harmless (another signature, a time stamp) – told by drawing the file as it was signed beside the file as it is
  for (const r of out) if (r.later && r.intact && r.valid && !r.partial) r.same = await samePages(B.slice(0, r.end), B);
  return out;
}
// (3.11.0) do the pages look the same as when they were signed? Both are drawn by the engine that shows them here, comments and fields too; only the
// place of a signature field added since may differ. Unsure (cannot be read, very long) counts as no.
async function samePages(was, now) {
  const docs = []; let c1 = null, c2 = null;
  try {
    for (const d of [was, now]) docs.push(await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: d.slice() }).promise);
    const [A, Z] = docs; if (A.numPages !== Z.numPages || A.numPages > 300) return false;
    const draw = async (p, c) => { const u = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: Math.min(1.5, 1400 / Math.max(u.width, u.height)) }); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: g, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise; return { g, vp }; };
    c1 = document.createElement('canvas'); c2 = document.createElement('canvas');
    for (let i = 1; i <= A.numPages; i++) {
      const p = await A.getPage(i), q = await Z.getPage(i), before = await p.getAnnotations(), after = await q.getAnnotations(), key = (a) => JSON.stringify([a.id, a.subtype, a.rect, a.fieldValue ?? null, a.contentsObj?.str ?? '', a.url ?? '']);
      const had = new Set(before.map(a => a.id)), added = after.filter(a => !had.has(a.id)), sigs = added.filter(a => a.fieldType === 'Sig'); if (sigs.length !== added.length) return false;
      const sum = (l) => l.filter(a => had.has(a.id)).map(key).sort().join(); if (sum(before) !== sum(after)) return false;
      const x = await draw(p, c1), y = await draw(q, c2); if (c1.width !== c2.width || c1.height !== c2.height) return false;
      for (const a of sigs) { const v = y.vp.convertToViewportRectangle(a.rect), b = [Math.min(v[0], v[2]) - 2, Math.min(v[1], v[3]) - 2, Math.abs(v[2] - v[0]) + 4, Math.abs(v[3] - v[1]) + 4]; for (const g of [x.g, y.g]) { g.fillStyle = '#fff'; g.fillRect(...b); } }
      const m = x.g.getImageData(0, 0, c1.width, c1.height).data, n = y.g.getImageData(0, 0, c2.width, c2.height).data; for (let o = 0; o < m.length; o++) if (m[o] !== n[o]) return false;
      p.cleanup(); q.cleanup();
    }
    return true;
  } catch { return false; } finally { if (c1) c1.width = c1.height = 0; if (c2) c2.width = c2.height = 0; for (const d of docs) d.destroy().catch(() => { }); }
}
// 'ok' | 'changed' (what was signed is whole, but the pages are not the ones that were signed) | 'bad'
export const standing = (r) => !r.intact || !r.valid || r.partial ? 'bad' : !r.later || r.same ? 'ok' : 'changed';
export function describe(r) {
  const who = r.name || 'someone', when = r.time ? ` on ${r.time.toLocaleString()}` : '';
  if (r.notes.length && !r.intact) return `Signature by ${who}${when}: ${r.notes.join('; ')}.`;
  if (r.partial && r.intact && r.valid) return `✗ Signature by ${who}${when} does not cover the whole file: parts of it can be changed without breaking the signature. Do not rely on it.`;
  if (!r.intact || !r.valid) return `✗ Signature by ${who}${when} is not valid: the signed content was changed afterwards, or the signature itself is wrong.`;
  const after = r.later ? ' Something was added to the file after this signature (such as another signature or a time stamp); its pages are the same as when it was signed.' : '';
  const trust = r.selfSigned ? ' The certificate is self-signed: it proves the file is unchanged since signing, not who signed – check that the name is what you expect.' : ` Issued by ${r.issuer}; whether you trust that issuer is not checked here.`;
  if (standing(r) === 'changed') return `⚠ Signed by ${who}${when}${r.reason ? ` – ${r.reason}` : ''}, but the file was changed after this signature. What you see now is not what ${who} signed. Ask the signer for the original if it matters.${trust}`;
  return `✓ Signed by ${who}${when}${r.reason ? ` – ${r.reason}` : ''}. The signed content is unchanged and the signature is valid.${after}${trust}`;
}

// ---------- the window: sign with a certificate ----------
const KEEP = 'pdfstudio.cert';
const saved = () => { try { return JSON.parse(localStorage.getItem(KEEP) || 'null'); } catch { return null; } };
const b64 = (u8) => btoa(bin(u8)), unb64 = (s) => u8of(atob(s));
// a signed PDF just opened: which signatures, and are they intact? (kept on the source; shown on request)
export async function checkSource(src) {
  if (!src?.bytes || findBytes(src.bytes, '/ByteRange') < 0) return null; // (the whole file, by the engine's byte search, 2.46.6)
  const list = await checkSignatures(src.bytes).catch(() => []);
  src.sigs = list;
  return list;
}
export function openSignatures() {
  const all = S.sources.flatMap(s => (s.sigs || []).map(r => ({ r, file: s.name })));
  openSheet('Signatures', (b) => {
    if (!all.length) b.append(el('p', { class: 'hint', text: 'This document has no digital signatures.' }));
    for (const { r, file } of all) b.append(el('div', { class: 'sig-row ' + standing(r), 'data-sig': r.field }, el('b', { text: `${r.field} · ${file}` }), el('p', { text: describe(r) })));
    b.append(el('p', { class: 'hint', text: 'Checked here: that each signature is mathematically valid, covers the whole file, and that the pages still look as they did when it was signed. Not checked: whether the signer’s certificate comes from an authority you trust (that needs your organization’s trust list).' }));
  }, { kind: 'signatures' });
}
export function openCertSign(build) {
  if (!S.pages.length) { toast('Open a PDF first.', true); return; }
  let cred = null, fileBytes = null, fileName = '', reason = 'Approved', location = '', place = 'br', pw = '';
  const keep = saved();
  openSheet('Sign with a certificate', (b) => {
    const status = el('p', { class: 'hint', 'data-cert': 'status' });
    const showCert = () => { status.textContent = fileBytes ? `Certificate: ${fileName}${keep && fileBytes === unb64(keep.p12) ? '' : ''} – type its password, then Sign.` : 'Choose your certificate file (.p12 / .pfx), or create one on this device.'; };
    const pick = el('input', { type: 'file', hidden: true, accept: '.p12,.pfx,application/x-pkcs12', 'data-cert': 'file' });
    pick.addEventListener('change', async () => { const f = pick.files[0]; pick.value = ''; if (!f) return; fileBytes = new Uint8Array(await f.arrayBuffer()); fileName = f.name; cred = null; showCert(); pwI.focus(); });
    const certBtns = el('div', { class: 'row wrap' },
      keep ? el('button', { type: 'button', class: 'btn', 'data-act': 'cert-saved', html: icon('lock') + `<span>${String(keep.name).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</span>`, onclick: () => { fileBytes = unb64(keep.p12); fileName = keep.name + ' (kept on this device)'; showCert(); pwI.focus(); } }) : null,
      el('button', { type: 'button', class: 'btn', 'data-act': 'cert-file', html: icon('open') + '<span>Certificate file…</span>', onclick: () => pick.click() }),
      el('button', { type: 'button', class: 'btn', 'data-act': 'cert-create', html: icon('insert') + '<span>Create one</span>', onclick: () => createCert((bytes, name) => { fileBytes = bytes; fileName = name + ' (new)'; showCert(); }) }), pick);
    const pwI = el('input', { class: 'field', type: 'password', 'aria-label': 'Certificate password', 'data-cert': 'password', autocomplete: 'current-password', placeholder: 'Certificate password' });
    pwI.addEventListener('input', () => { pw = pwI.value; });
    const rI = el('input', { class: 'field', value: reason, 'aria-label': 'Reason', 'data-cert': 'reason', list: 'sig-reasons' });
    rI.addEventListener('input', () => { reason = rI.value; });
    const dl = el('datalist', { id: 'sig-reasons' }, ...['Approved', 'Reviewed', 'I am the author of this document', 'Verified', 'Released for production'].map(v => el('option', { value: v })));
    const lI = el('input', { class: 'field', 'aria-label': 'Location', 'data-cert': 'location', placeholder: 'Location (optional)' });
    lI.addEventListener('input', () => { location = lI.value; });
    const where = seg([['br', 'Box bottom right'], ['bl', 'Box bottom left'], ['none', 'Invisible']], place, (v) => { place = v; });
    const go = el('button', { type: 'button', class: 'btn primary big', 'data-act': 'cert-sign', html: icon('sign') + '<span>Sign & save</span>', onclick: () => doSign() });
    b.append(el('div', { class: 'lbl', text: 'Certificate' }), certBtns, status, pwI,
      el('div', { class: 'lbl', text: 'Signature' }), rI, dl, lI, el('div', { class: 'lbl', text: `Where (page ${V.current + 1})` }), where,
      el('div', { class: 'save-actions' }, go),
      el('p', { class: 'hint', text: 'Signing is the last step: the signed copy is saved now, and any later change to that copy shows the signature as broken. A signature already in this PDF stays valid when you sign it unchanged.' }));
    showCert();
  }, { kind: 'certsign' });
  async function doSign() {
    if (!fileBytes) { toast('Choose your certificate first.', true); return; }
    try { cred = await readP12(fileBytes, pw); }
    catch (e) { toast('The certificate could not be used: ' + e.message + '.', true); return; }
    if (cred.expired && !(await modal('Certificate out of date', `This certificate is valid until ${cred.notAfter.toLocaleDateString()} – signatures made with it will show as made with an expired certificate.`, [{ label: 'Cancel', value: false }, { label: 'Sign anyway', value: true }]))) return;
    // unchanged and already signed: add to the file itself (the earlier signatures stay valid); else the saved copy
    const src = S.sources.length === 1 ? S.sources[0] : null;
    const untouched = src && !S.dirty && asOpened(src);
    let base;
    if (untouched) await src.checked;
    if (untouched && !src.encrypted) base = src.bytes;
    else {
      if (S.sources.some(s => s.sigs?.length) && !(await modal('Earlier signatures will break', 'This PDF already carries a signature, and it has been changed here – the signed copy you save now will show that earlier signature as broken. Sign the unchanged file to keep it valid.', [{ label: 'Cancel', value: false }, { label: 'Sign the changed copy', value: true, danger: true }]))) return;
      const r = await build({}); if (!r) return; base = r.bytes;
    }
    busy('Signing…');
    try {
      const pages = await PL.PDFDocument.load(base, { updateMetadata: false }).then(d => d.getPages());
      const pi = Math.min(V.current, pages.length - 1), pg = pages[pi], rot = ((pg.getRotation().angle % 360) + 360) % 360, cb = pg.getCropBox(), mb = pg.getMediaBox();
      // in the corner of the page as it is shown, upright (3.13.0: turned pages had it in another corner on its side, cropped ones beside the page)
      const vp = new Viewport({ viewBox: [Math.max(cb.x, mb.x), Math.max(cb.y, mb.y), Math.min(cb.x + cb.width, mb.x + mb.width), Math.min(cb.y + cb.height, mb.y + mb.height)], scale: 1, rotation: rot }), m = Math.min(28, vp.width / 12), w = Math.min(200, vp.width - 2 * m), h = Math.min(56, vp.height / 4);
      const visible = place === 'none' ? null : { page: pi, rot, rect: rectFromAnchor(...vp.convertToPdfPoint(place === 'bl' ? m : vp.width - m - w, vp.height - m - h), w, h, rot) };
      const out = await signPdf(base, cred, { reason, location, visible });
      const check2 = await checkSignatures(out);
      const mine = check2.at(-1);
      busy(null);
      if (!mine?.intact || !mine?.valid) throw new Error('the signature did not check out after signing');
      closeSheet();
      if (!saved() && fileName && !/kept on this device/.test(fileName) && await modal('Keep this certificate here?', `Keep “${cred.name}” on this device for next time? It stays protected by its password, which is never stored.`, [{ label: 'Not now', value: false }, { label: 'Keep it', value: true, primary: true }]))
        try { localStorage.setItem(KEEP, JSON.stringify({ name: cred.name, p12: b64(fileBytes), notAfter: cred.notAfter })); } catch { }
      const name = (S.fileName || 'document').replace(/\.pdf$/i, '') + ' (signed).pdf';
      await deliverFile(out, name, 'application/pdf', `Signed by ${cred.name}${check2.length > 1 ? ` – ${check2.length} signatures in the file, all checked` : ''}.`);
      toast(describe(mine));
    } catch (e) { busy(null); console.error(e); toast('Signing did not work: ' + (e.message || e), true); }
  }
}
function createCert(done) {
  let name = '', email = '', org = '', p1 = '', p2 = '';
  const f = (label, set, attrs = {}) => { const i = el('input', { class: 'field', 'aria-label': label, placeholder: label, ...attrs }); i.addEventListener('input', () => set(i.value)); return i; };
  const body = el('div', { class: 'col' },
    f('Your name (as it will show)', v => { name = v; }, { 'data-cert': 'cn' }), f('Email (optional)', v => { email = v; }, { type: 'email' }), f('Company (optional)', v => { org = v; }),
    f('Password for the certificate', v => { p1 = v; }, { type: 'password', 'data-cert': 'newpw', autocomplete: 'new-password' }), f('Password again', v => { p2 = v; }, { type: 'password', 'data-cert': 'newpw2', autocomplete: 'new-password' }),
    el('p', { class: 'hint', text: 'Made on this device and valid 3 years. It is self-signed: it proves a file is unchanged since you signed it; to prove who you are to others, use a certificate from your company or a certificate authority. You get a copy of the file to keep safe.' }));
  modal('Create a signing certificate', body, [{ label: 'Cancel', value: null }, { label: 'Create', value: 'ok', primary: true }]).then(async (v) => {
    if (v !== 'ok') return;
    if (!name.trim()) { toast('Type your name first.', true); return; }
    if (p1.length < 6 || p1 !== p2) { toast(p1 !== p2 ? 'The two passwords are not the same.' : 'Use a password of at least 6 characters.', true); return; }
    busy('Creating the certificate…');
    try {
      const bytes = await makeCertificate({ name: name.trim(), email: email.trim(), org: org.trim(), password: p1 });
      busy(null); done(bytes, name.trim());
      const pwField = document.querySelector('[data-cert="password"]'); if (pwField) { pwField.value = p1; pwField.dispatchEvent(new Event('input')); }
      try { localStorage.setItem(KEEP, JSON.stringify({ name: name.trim(), p12: b64(bytes), notAfter: null })); } catch { }
      await deliverFile(bytes, name.trim().replace(/[^\w .-]+/g, '') + ' - signing certificate.p12', 'application/x-pkcs12', 'Keep this file and its password safe – it is your signing certificate.');
    } catch (e) { busy(null); toast('The certificate could not be made: ' + (e.message || e), true); }
  });
}

// qpdf on the device (WebAssembly, in a worker; loaded only when protect/unlock is used): AES-256 encryption with an
// open password and/or permissions, removing an owner's restrictions, decrypting with a known password.
// An unknown open password stays unknown: nothing here guesses or cracks passwords.
const JS = new URL('../vendor/qpdf/qpdf.js?v=2.46.3', import.meta.url).href;
const WASM = new URL('../vendor/qpdf/qpdf.wasm', import.meta.url).href;
const WORKER = new URL('../vendor/qpdf/worker.js?v=2.46.3', import.meta.url).href;
let worker = null, seq = 0; const pending = new Map();
function getWorker() {
  if (worker) return worker;
  worker = new Worker(WORKER);
  worker.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.error ? p.reject(Object.assign(new Error(e.data.error), { code: e.data.code })) : p.resolve(e.data); };
  worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error('The protection tool could not start on this device.')); pending.clear(); worker = null; e.preventDefault?.(); };
  return worker;
}
export function runQpdf(bytes, args) {
  return new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject });
    const copy = bytes.slice();
    getWorker().postMessage({ id, js: JS, wasm: WASM, bytes: copy, args }, [copy.buffer]);
  });
}
// p: { open: '', owner: '', noPrint, noCopy, noEdit }
export async function protectPdf(bytes, p) {
  const restrict = p.noPrint || p.noCopy || p.noEdit;
  if (!p.open && !restrict) return { bytes, owner: null };
  // restrictions need an owner password that differs from the open one; if none is given, a random one (never shown)
  let owner = p.owner || '';
  if (!owner || owner === p.open) { const a = new Uint8Array(18); crypto.getRandomValues(a); owner = btoa(String.fromCharCode(...a)); }
  const perms = [];
  if (p.noPrint) perms.push('--print=none');
  if (p.noCopy) perms.push('--extract=n');
  if (p.noEdit) perms.push('--modify=none');
  const r = await runQpdf(bytes, ['@in', '--encrypt', p.open || '', owner, '256', ...perms, '--', '@out']);
  return { bytes: r.bytes, ownerGenerated: !p.owner || p.owner === p.open };
}
// Remove protection: with the open password when there is one; owner-only restrictions need no password.
export async function decryptPdf(bytes, password) {
  const r = await runQpdf(bytes, [...(password ? ['--password=' + password] : []), '--decrypt', '@in', '@out']);
  return r.bytes;
}

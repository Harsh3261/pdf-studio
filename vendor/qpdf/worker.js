// PDF Studio — qpdf (WebAssembly) in a worker: encrypt / decrypt on the device, off the main thread.
// Message in: { id, js, wasm, bytes, args }  ("@in" / "@out" in args are replaced by the virtual file paths)
// Message out: { id, bytes } or { id, error }
let mod = null, out = [], err = [];
self.onmessage = async (e) => {
  const { id, js, wasm, bytes, args } = e.data;
  try {
    if (!mod) {
      importScripts(js);
      mod = await self.Module({ locateFile: () => wasm, print: (s) => out.push(s), printErr: (s) => err.push(s), noInitialRun: true });
    }
    out = []; err = [];
    try { mod.FS.unlink('/out.pdf'); } catch { }
    mod.FS.writeFile('/in.pdf', bytes);
    let rc;
    try { rc = mod.callMain(args.map(a => a === '@in' ? '/in.pdf' : a === '@out' ? '/out.pdf' : a)); } catch (x) { rc = typeof x?.status === 'number' ? x.status : -1; if (rc === -1) err.push(String(x?.message || x)); }
    if (rc !== 0 && rc !== 3) { // 3 = done with warnings
      const msg = (err.join('\n') || out.join('\n')).replace(/^[^:]*qpdf[^:]*: /m, '').trim();
      self.postMessage({ id, error: msg || (rc === 2 ? 'wrong password, or the file is damaged' : `qpdf stopped (code ${rc})`), code: rc }); return;
    }
    if (!args.includes('@out')) { /* checks and --version write no file */ try { mod.FS.unlink('/in.pdf'); } catch { } self.postMessage({ id, bytes: null, warnings: err.join('\n'), out: out.join('\n') }); return; }
    const res = mod.FS.readFile('/out.pdf');
    try { mod.FS.unlink('/in.pdf'); mod.FS.unlink('/out.pdf'); } catch { }
    self.postMessage({ id, bytes: res, warnings: err.join('\n') }, [res.buffer]);
  } catch (x) {
    self.postMessage({ id, error: 'The protection tool could not start on this device: ' + (x?.message || x) });
  }
};

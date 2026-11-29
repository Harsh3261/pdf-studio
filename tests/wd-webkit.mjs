// Minimal W3C WebDriver client for WebKitGTK (WebKitWebDriver + MiniBrowser).
export async function session(port = 4444, w = 1280, h = 900) {
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json(); if (j.value?.error) throw new Error(j.value.error + ': ' + j.value.message); return j.value;
  };
  const s = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } });
  const id = s.sessionId, sp = (p) => `/session/${id}${p}`;
  const api = {
    id, call,
    go: (url) => call('POST', sp('/url'), { url }),
    js: (script, ...args) => call('POST', sp('/execute/sync'), { script, args }),
    jsAsync: (script, ...args) => call('POST', sp('/execute/async'), { script, args }),
    shot: async () => Buffer.from(await call('GET', sp('/screenshot')), 'base64'),
    rect: (r) => call('POST', sp('/window/rect'), r),
    actions: (actions) => call('POST', sp('/actions'), { actions }),
    release: () => call('DELETE', sp('/actions')),
    upload: async (sel, path) => { const e = await call('POST', sp('/element'), { using: 'css selector', value: sel }); const k = Object.values(e)[0]; return call('POST', sp(`/element/${k}/value`), { text: path }); },
    quit: () => call('DELETE', sp('')),
  };
  try { await api.rect({ width: w, height: h }); } catch { }
  return api;
}

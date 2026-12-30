// Recent files: the last PDFs opened or saved, kept on this device only (in the browser's own storage), so they reopen
// with one tap. The copy is the file as it was opened or saved – unsaved changes are not kept. Remove one, clear all, or
// turn the list off (that also deletes it).
import { el, $, pdfjsLib, PDFJS_OPTS, idbTx, idbReq } from './lib.js?v=3.14.0';
import { icon } from './icons.js?v=3.14.0';
import { toast, modal } from './ui.js?v=3.14.0';
import { docKey } from './recover.js?v=3.14.0';

const MAX = 8, MAX_FILE = 60e6, MAX_TOTAL = 200e6, OFF = 'pdfstudio.recent.off';
export const recentOn = () => { try { return localStorage.getItem(OFF) !== '1'; } catch { return true; } };
let failed = false; // this browser would not store the last file (private browsing, storage full)
const tx = (mode, fn) => idbTx('recent', mode, fn), req = idbReq;
export async function list() { try { const all = await tx('readonly', st => req(st.getAll())); return all.sort((a, b) => b.when - a.when); } catch { return []; } }
export async function get(id) { return tx('readonly', st => req(st.get(id))); }
export async function remove(id) { await tx('readwrite', st => req(st.delete(id))); }
export async function clear() { await tx('readwrite', st => req(st.clear())); }
// remember a PDF (bytes) under its name; newest first, at most MAX files / MAX_TOTAL bytes
// one at a time, and the start screen waits for the last one (else the file just opened could be missing from it)
let chain = Promise.resolve();
// → whether the file is really kept now (3.13.0: the panel said so without knowing); its small picture is made after that
export function remember(bytes, name, pages, pdf, work = false) { const key = docKey(); return new Promise((res) => { chain = chain.then(() => rememberNow(res, bytes, name, pages, pdf, work && key, key)).catch(() => { }).then(() => res(false)); }); }
const same = (a, b) => { const x = new Uint8Array(a), y = new Uint8Array(b); if (x.length !== y.length) return false; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
async function rememberNow(kept, bytes, name, pages, pdf, work, key) { // work: made here, by the document with this key – not replaced by another file of the same name (3.13.0: opening the original again put it over the edited copy)
  if (!recentOn() || !bytes || bytes.length > MAX_FILE || !/\.pdf$/i.test(name)) return;
  try {
    let id = name.toLowerCase(), prev = null; const base = name;
    // plain bytes, not a Blob: Safari cannot store Blobs in private browsing (nor do some WebKit builds)
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    for (let n = 2; ; n++) { prev = await get(id).catch(() => null); if (!prev?.work || prev.work === work) break; if (!work && same(prev.data, data)) { work = key; break; } if (n > 50) break; name = base.replace(/\.pdf$/i, ` (${n})$&`); id = name.toLowerCase(); } // (the kept copy itself, opened again: this document goes on with it)
    const entry = { id, ...(work ? { work } : {}), name, size: bytes.length, pages: pages || prev?.pages || 0, when: Date.now(), data, thumb: prev?.thumb || '' };
    await tx('readwrite', st => req(st.put(entry)));
    failed = false; kept(true);
    const all = await list(); let total = 0;
    for (const [i, r] of all.entries()) { total += r.size; if (i >= MAX || total > MAX_TOTAL) await remove(r.id); }
    let thumb = '';
    if (pdf) thumb = await thumbOf(pdf).catch(() => '');
    else { const d = await pdfjsLib.getDocument({ ...PDFJS_OPTS, data: bytes.slice() }).promise.catch(() => null); if (d) { entry.pages = entry.pages || d.numPages; thumb = await thumbOf(d).catch(() => ''); d.destroy(); } }
    if (thumb && thumb !== entry.thumb) {
      entry.thumb = thumb;
      await tx('readwrite', st => req(st.put(entry))).catch(() => { });
    }
  } catch (e) { console.warn('recent files:', e); failed = true; }
}
async function thumbOf(pdf) {
  const page = await pdf.getPage(1), vp0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 96 / Math.max(vp0.width, vp0.height) });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  const url = c.toDataURL('image/jpeg', 0.7); c.width = c.height = 0; return url;
}
const when = (t) => { const d = new Date(t), now = new Date(), same = (a, b) => a.toDateString() === b.toDateString(), y = new Date(now); y.setDate(now.getDate() - 1); const hm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return same(d, now) ? `Today ${hm}` : same(d, y) ? `Yesterday ${hm}` : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }); };
const size = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
// the Recent section of the start screen
const sure = (what, yes = 'Remove') => modal(what, 'The copies kept here are deleted. Your own files are not touched.', [{ label: 'Cancel', value: false }, { label: yes, value: true, danger: true }]);
export async function render(open) {
  const box = $('#recent'); if (!box) return;
  if (!recentOn()) {
    box.hidden = false;
    box.replaceChildren(el('p', { class: 'recent-off' }, el('span', { text: 'Recent files are off (none are kept on this device). ' }), el('button', { type: 'button', class: 'linkbtn', 'data-act': 'recent-on', text: 'Turn on', onclick: () => { try { localStorage.removeItem(OFF); } catch { } render(open); toast('Recent files on – files you open from now on are kept here (on this device only).'); } })));
    return;
  }
  await Promise.race([chain, new Promise(r => setTimeout(r, 3000))]);
  const items = await list();
  if (!items.length && failed) { box.hidden = false; box.replaceChildren(el('p', { class: 'recent-off', text: 'Recent files cannot be kept in this browser mode (private browsing, or storage is full).' })); return; }
  box.hidden = !items.length; if (!items.length) { box.replaceChildren(); return; }
  box.replaceChildren(
    el('div', { class: 'recent-head' }, el('h2', { text: 'Recent' }), el('span', { class: 'recent-note', text: 'Kept on this device only' }),
      el('button', { type: 'button', class: 'linkbtn', 'data-act': 'recent-clear', text: 'Clear', onclick: async () => { if (!await sure('Remove all files from Recent?')) return; await clear(); render(open); } }),
      el('button', { type: 'button', class: 'linkbtn', 'data-act': 'recent-off', text: 'Turn off', title: 'Stop keeping recent files – the list is deleted from this device', onclick: async () => { if (!await sure('Turn off Recent?', 'Turn off')) return; try { localStorage.setItem(OFF, '1'); } catch { } await clear(); render(open); toast('Recent files off – the list was deleted from this device. Turn on starts a new list.'); } })),
    el('ul', { class: 'recent-list' }, ...items.map(r => el('li', { class: 'recent-item' },
      el('button', { type: 'button', class: 'recent-open', 'data-id': r.id, 'aria-label': `Open ${r.name}`, onclick: async () => { const x = await get(r.id).catch(() => null); if (x?.data || x?.blob) open(new File([x.data || x.blob], x.name, { type: 'application/pdf' })); else { toast(`“${r.name}” is no longer in Recent (removed, or the list was cleared in another tab). Open it from your files.`, true); render(open); } } },
        r.thumb ? el('img', { class: 'recent-thumb', src: r.thumb, alt: '' }) : el('span', { class: 'recent-thumb blank', html: icon('open') }),
        el('span', { class: 'recent-text' }, el('span', { class: 'recent-name', text: r.name }), el('span', { class: 'recent-meta', text: `${r.pages ? r.pages + ' page' + (r.pages > 1 ? 's' : '') + ' · ' : ''}${size(r.size)} · ${when(r.when)}` }))),
      el('button', { type: 'button', class: 'recent-x', 'data-act': 'recent-remove', 'aria-label': `Remove ${r.name} from Recent`, html: icon('close'), onclick: async () => { await remove(r.id); render(open); } })))));
}

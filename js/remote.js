// Open or add files from direct URLs (PDF, Word, Excel, CSV, images) or Google Drive (OAuth 2.0 + Drive v3 API).
// 100% client-side — no backend server; works with direct CORS URLs, ?url= deep links, and Google Drive.
import { $, el, fmtBytes } from './lib.js?v=3.12.0';
import { icon } from './icons.js?v=3.12.0';
import { openSheet, closeSheet, toast, busy, stoppable, isStopped } from './ui.js?v=3.12.0';

const GDRIVE_CID_KEY = 'pdfstudio.gdriveClientId';
const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
let gdriveToken = null;
let gdriveTokenExp = 0;
let gisLoaded = null, stopSignal = null;

export const getDriveClientId = () => {
  try { return (localStorage.getItem(GDRIVE_CID_KEY) || '').trim(); } catch { return ''; }
};
export const setDriveClientId = (id) => {
  try {
    const v = (id || '').trim();
    if (v) localStorage.setItem(GDRIVE_CID_KEY, v);
    else localStorage.removeItem(GDRIVE_CID_KEY);
  } catch { }
};
export const isDriveSignedIn = () => !!(gdriveToken && Date.now() < gdriveTokenExp - 30000);

// ---------- URL parsing & normalization ----------
export function parseRemoteUrl(raw) {
  let s = (raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(s)) s = 'https://' + s;
    else return null;
  }
  let u;
  try { u = new URL(s); } catch { return null; }

  // Google Drive / Docs / Sheets / Slides
  if (/(^|\.)drive\.google\.com$/i.test(u.hostname)) {
    const m = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) || u.pathname.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
    const id = m?.[1] || u.searchParams.get('id');
    if (id) return { kind: 'gdrive', id, gtype: 'file', original: s, downloadUrl: `https://drive.google.com/uc?export=download&id=${id}` };
  }
  if (/(^|\.)docs\.google\.com$/i.test(u.hostname)) {
    const m = u.pathname.match(/\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{10,})/);
    if (m) {
      const gtype = m[1], id = m[2];
      const exportFmt = gtype === 'document' ? 'docx' : gtype === 'spreadsheets' ? 'xlsx' : 'pdf';
      const downloadUrl = gtype === 'document'
        ? `https://docs.google.com/document/d/${id}/export?format=docx`
        : gtype === 'spreadsheets'
          ? `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`
          : `https://docs.google.com/presentation/d/${id}/export/pdf`;
      return { kind: 'gdrive', id, gtype, exportFmt, original: s, downloadUrl };
    }
  }

  // GitHub blob -> raw.githubusercontent.com
  if (/^github\.com$/i.test(u.hostname)) {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) return { kind: 'direct', original: s, fetchUrl: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` };
  }

  // Dropbox share link -> dl.dropboxusercontent.com
  if (/(^|\.)dropbox\.com$/i.test(u.hostname)) {
    const dl = new URL(u.toString());
    dl.hostname = 'dl.dropboxusercontent.com';
    dl.searchParams.delete('dl');
    dl.searchParams.set('dl', '1');
    return { kind: 'direct', original: s, fetchUrl: dl.toString() };
  }

  return { kind: 'direct', original: s, fetchUrl: u.toString() };
}

function sniffNameAndType(bytes, headerName, headerType, fallbackUrl) {
  const b = new Uint8Array(bytes.slice(0, 16));
  const starts = (...sig) => sig.every((v, i) => b[i] === v);
  let ext = '', mime = (headerType || '').split(';')[0].trim().toLowerCase();

  // Magic-byte sniffing overrides vague octet-stream
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) { mime = 'application/pdf'; ext = '.pdf'; }
  else if (starts(0x89, 0x50, 0x4e, 0x47)) { mime = 'image/png'; ext = '.png'; }
  else if (starts(0xff, 0xd8, 0xff)) { mime = 'image/jpeg'; ext = '.jpg'; }
  else if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) { mime = 'image/webp'; ext = '.webp'; }
  else if (starts(0x47, 0x49, 0x46, 0x38)) { mime = 'image/gif'; ext = '.gif'; }
  else if (starts(0x50, 0x4b, 0x03, 0x04) && !/openxmlformats/.test(mime)) { const t = new TextDecoder('latin1').decode(new Uint8Array(bytes)); if (/word\/document\d*\.xml/.test(t)) { ext = '.docx'; mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; } else if (/xl\/workbook\.xml/.test(t)) { ext = '.xlsx'; mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; } }
  else if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') ext = '.docx';
  else if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') ext = '.xlsx';
  else if (mime === 'text/csv') ext = '.csv';
  else if (mime === 'application/pdf') ext = '.pdf';

  let name = headerName || '';
  if (!name && fallbackUrl) {
    try {
      const seg = decodeURIComponent(new URL(fallbackUrl).pathname.split('/').filter(Boolean).pop() || '');
      if (seg && seg.length < 140) name = seg;
    } catch { }
  }
  name = (name || 'document').replace(/[\\/:*?"<>|]+/g, '_');
  if (ext && !/\.[a-z0-9]{2,5}$/i.test(name)) name += ext;
  if (!mime) {
    if (/\.pdf$/i.test(name)) mime = 'application/pdf';
    else if (/\.docx$/i.test(name)) mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (/\.xlsx$/i.test(name)) mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    else if (/\.csv$/i.test(name)) mime = 'text/csv';
    else if (/\.png$/i.test(name)) mime = 'image/png';
    else if (/\.jpe?g$/i.test(name)) mime = 'image/jpeg';
    else if (/\.webp$/i.test(name)) mime = 'image/webp';
    else mime = 'application/octet-stream';
  }
  return { name, mime };
}

function filenameFromDisposition(cd) {
  if (!cd) return '';
  const mStar = cd.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
  if (mStar) { try { return decodeURIComponent(mStar[1].trim().replace(/^["']|["']$/g, '')); } catch { } }
  const m = cd.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
  return m ? m[1].trim() : '';
}

// ---------- Google Identity Services (OAuth 2.0, client-side) ----------
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoaded) return gisLoaded;
  gisLoaded = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true; s.defer = true;
    s.onload = () => res();
    s.onerror = () => { gisLoaded = null; rej(new Error('Could not load Google Sign-In script (check your internet connection).')); };
    document.head.append(s);
  });
  return gisLoaded;
}

export async function connectGoogleDrive({ prompt = 'consent' } = {}) {
  const clientId = getDriveClientId();
  if (!clientId) throw new Error('Set your Google OAuth Client ID first.');
  await loadGis();
  return new Promise((res, rej) => {
    const tc = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GDRIVE_SCOPE,
      callback: (resp) => {
        if (resp?.error) return rej(new Error(resp.error_description || resp.error));
        gdriveToken = resp.access_token;
        gdriveTokenExp = Date.now() + (Number(resp.expires_in || 3500) * 1000);
        res(gdriveToken);
      },
      error_callback: (err) => rej(new Error(err?.message || 'Google Sign-In was cancelled.')),
    });
    tc.requestAccessToken({ prompt });
  });
}

export function disconnectGoogleDrive() {
  if (gdriveToken && window.google?.accounts?.oauth2?.revoke) {
    try { window.google.accounts.oauth2.revoke(gdriveToken); } catch { }
  }
  gdriveToken = null; gdriveTokenExp = 0;
}

const GDOC_EXPORT = {
  'application/vnd.google-apps.document': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: '.docx' },
  'application/vnd.google-apps.spreadsheet': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx' },
  'application/vnd.google-apps.presentation': { mime: 'application/pdf', ext: '.pdf' },
};

async function driveApiJson(url) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${gdriveToken}` } });
  if (r.status === 401) { gdriveToken = null; gdriveTokenExp = 0; throw new Error('Google Drive session expired — please sign in again.'); }
  if (!r.ok) throw new Error(`Google Drive error (${r.status}).`);
  return r.json();
}

export async function listDriveFiles({ query = '', accept = 'all' } = {}) {
  if (!isDriveSignedIn()) await connectGoogleDrive({ prompt: '' });
  const parts = ['trashed = false'];
  if (accept === 'images') {
    parts.push("mimeType contains 'image/'");
  } else if (accept === 'pdf') {
    parts.push("(mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.presentation')");
  } else {
    parts.push("(mimeType = 'application/pdf' or mimeType contains 'image/' or mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' or mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' or mimeType = 'text/csv' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.google-apps.presentation')");
  }
  if (query.trim()) {
    const q = query.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    parts.push(`name contains '${q}'`);
  }
  const url = 'https://www.googleapis.com/drive/v3/files?' + new URLSearchParams({
    q: parts.join(' and '),
    pageSize: '40',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name,mimeType,size,modifiedTime)',
  });
  const data = await driveApiJson(url);
  return data.files || [];
}

export async function downloadDriveFile(fileId, metaHint = null) {
  if (!isDriveSignedIn()) await connectGoogleDrive({ prompt: '' });
  const meta = metaHint || await driveApiJson(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,name,mimeType,size`);
  const exp = GDOC_EXPORT[meta.mimeType];
  const url = exp
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exp.mime)}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${gdriveToken}` } });
  if (r.status === 401) { gdriveToken = null; gdriveTokenExp = 0; throw new Error('Google Drive session expired — please sign in again.'); }
  if (!r.ok) throw new Error(`Could not download “${meta.name || fileId}” from Google Drive (${r.status}).`);
  const buf = await r.arrayBuffer();
  const base = meta.name || 'drive-file';
  const targetName = exp && !base.toLowerCase().endsWith(exp.ext) ? base + exp.ext : base;
  const { name, mime } = sniffNameAndType(buf, targetName, exp ? exp.mime : (meta.mimeType || r.headers.get('content-type')), '');
  return new File([buf], name, { type: mime });
}

// ---------- Direct URL fetcher ----------
export async function fetchRemoteFile(rawUrl) {
  const parsed = parseRemoteUrl(rawUrl);
  if (!parsed) throw new Error(`Invalid URL: “${rawUrl}”`);

  if (parsed.kind === 'gdrive') {
    if (isDriveSignedIn()) return downloadDriveFile(parsed.id);
    if (getDriveClientId()) {
      await connectGoogleDrive({ prompt: '' });
      return downloadDriveFile(parsed.id);
    }
    const err = new Error('Google Drive links require Google Drive sign-in (or downloading the file directly) because Google blocks anonymous browser fetches.');
    err.code = 'GDRIVE_AUTH';
    err.downloadUrl = parsed.downloadUrl;
    throw err;
  }

  let r;
  try {
    r = await fetch(parsed.fetchUrl, { mode: 'cors', credentials: 'omit', signal: stopSignal?.signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    const err = new Error('This website blocks direct browser downloads (CORS). Open the link to download it, then drop it into PDF Studio.');
    err.code = 'CORS';
    err.downloadUrl = parsed.fetchUrl;
    throw err;
  }
  if (!r.ok) throw new Error(`Download failed (HTTP ${r.status}).`);
  const ct = (r.headers.get('content-type') || '').toLowerCase();
  const buf = await r.arrayBuffer();
  if (!buf.byteLength) throw new Error('The link returned an empty file.');
  if (ct.includes('text/html') && !(buf.byteLength >= 5 && new Uint8Array(buf.slice(0, 5)).every((v, i) => v === [0x25, 0x50, 0x44, 0x46, 0x2d][i]))) {
    const err = new Error('That link returned a web page instead of a file (it may require sign-in).');
    err.code = 'HTML';
    err.downloadUrl = parsed.original;
    throw err;
  }
  const cdName = filenameFromDisposition(r.headers.get('content-disposition'));
  const { name, mime } = sniffNameAndType(buf, cdName, ct, parsed.fetchUrl);
  return new File([buf], name, { type: mime });
}

export async function fetchRemoteUrls(rawUrls) {
  const list = (Array.isArray(rawUrls) ? rawUrls : String(rawUrls || '').split(/\r?\n/)).map(s => s.trim()).filter(Boolean);
  if (!list.length) return [];
  const out = [], bad = []; stopSignal = new AbortController();
  stoppable(list.length > 1 ? `Downloading ${list.length} files…` : 'Downloading from link…', () => stopSignal?.abort()); // (a server that never ends kept the whole app behind the card)
  try {
    for (let i = 0; i < list.length; i++) {
      if (list.length > 1) busy(`Downloading ${i + 1} of ${list.length}…`);
      try { out.push(await fetchRemoteFile(list[i])); } catch (e) { if (list.length === 1 || e?.name === 'AbortError' || isStopped(e)) throw e?.name === 'AbortError' ? new Error('Stopped.') : e; bad.push(`${list[i]}: ${e.message}`); }
    }
  } finally { busy(null); stopSignal = null; }
  if (bad.length) { if (!out.length) throw new Error(bad.join(' ')); setTimeout(() => toast(`Not opened: ${bad.join(' ')}`, true), 600); } // (one bad link no longer costs the good ones)
  return out;
}

// ---------- Samples (3.0.0): small files that come with the app, so it can be tried without a file of your own ----------
export const SAMPLES = [['sample-text.pdf', 'Text PDF', 'Five pages with coloured text, a table and headings'], ['sample-form.pdf', 'Form PDF', 'A form to fill in: text, tick boxes, a list'], ['sample-word.docx', 'Word file', 'Opens as a PDF: headings, a list and a table']];
export async function sampleFile(name) {
  const r = await fetch(new URL('../samples/' + name, import.meta.url)); if (!r.ok) throw new Error(`it is not there (${r.status})`);
  return new File([await r.arrayBuffer()], name, { type: /\.docx$/.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf' });
}

// ---------- Unified "From Link / Google Drive" Sheet ----------
export function openRemoteSheet({ title = 'Add from Link or Google Drive', accept = 'all', multiple = true, onFiles, onBack } = {}) {
  let tab = 'link'; // 'link' | 'drive'
  openSheet(title, (b) => {
    const seg = el('div', { class: 'seg', role: 'tablist', style: 'margin-bottom:10px' },
      el('button', { type: 'button', role: 'tab', 'data-rtab': 'link', 'aria-pressed': 'true', text: 'Paste Link(s)' }),
      el('button', { type: 'button', role: 'tab', 'data-rtab': 'drive', 'aria-pressed': 'false', text: 'Google Drive' }));
    const pane = el('div', { class: 'col', style: 'gap:10px' });
    b.append(seg, pane);

    const switchTab = (next) => {
      tab = next;
      seg.querySelectorAll('button').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.rtab === tab)));
      if (tab === 'link') renderLinkPane();
      else renderDrivePane();
    };
    seg.querySelectorAll('button').forEach(btn => { btn.onclick = () => switchTab(btn.dataset.rtab); });

    const samples = accept === 'images' ? [] : accept === 'pdf' ? SAMPLES.filter(x => /\.pdf$/.test(x[0])) : SAMPLES;
    const openSample = async (f) => { try { const file = await sampleFile(f); closeSheet(true); await onFiles?.([file]); } catch (e) { toast('The sample could not be opened: ' + e.message, true); } };
    const renderLinkPane = () => {
      pane.innerHTML = '';
      const acceptHint = accept === 'images'
        ? 'Direct image links (.jpg, .png, .webp), Dropbox, GitHub, or Google Drive links.'
        : 'Direct PDF, Word (.docx), Excel (.xlsx/.csv), image, Dropbox, GitHub, or Google Drive links.';
      const ta = el('textarea', {
        class: 'field', rows: multiple ? 4 : 2, 'data-remote': 'url',
        placeholder: multiple ? 'https://example.com/file.pdf\n(Paste one or more links, one per line)' : 'https://example.com/file.pdf',
        'aria-label': 'File URL', spellcheck: 'false', autocapitalize: 'off',
      });
      const errBox = el('div', { class: 'remote-err', hidden: '' });
      const goBtn = el('button', { type: 'button', class: 'btn primary big wide', 'data-remote': 'fetch', html: icon('open') + `<span>${multiple ? 'Open / Add from Link' : 'Fetch from Link'}</span>` });
      const run = async () => {
        const lines = ta.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (!lines.length) { toast('Paste a link first.', true); ta.focus(); return; }
        errBox.hidden = true; errBox.innerHTML = '';
        try {
          const files = await fetchRemoteUrls(multiple ? lines : [lines[0]]);
          if (!files.length) return;
          closeSheet(true);
          await onFiles?.(files);
        } catch (e) {
          errBox.hidden = false;
          errBox.append(el('p', { text: e.message }));
          const row = el('div', { class: 'row', style: 'margin-top:6px;gap:6px;flex-wrap:wrap' });
          if (e.code === 'GDRIVE_AUTH') {
            row.append(el('button', { type: 'button', class: 'btn small primary', text: 'Connect Google Drive', onclick: () => switchTab('drive') }));
          }
          if (e.downloadUrl) {
            row.append(el('a', { class: 'btn small', href: e.downloadUrl, target: '_blank', rel: 'noopener', text: 'Open link to download' }));
          }
          if (row.children.length) errBox.append(row);
        }
      };
      goBtn.onclick = run;
      ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); } });
      pane.append(
        el('p', { class: 'hint', text: acceptHint }),
        ta,
        errBox,
        goBtn,
        ...(samples.length ? [el('div', { class: 'sample-row', role: 'group', 'aria-label': 'Try a sample' }, el('span', { class: 'lbl2', text: 'Try a sample:' }), ...samples.map(([f, l, t]) => el('button', { type: 'button', class: 'btn small', 'data-sample': f, title: t, text: l, onclick: () => openSample(f) })))] : []),
        el('p', { class: 'hint', text: 'Tip: You can also open any PDF directly by visiting this site with ?url=https://… in the address bar.' }));
      setTimeout(() => ta.focus({ preventScroll: true }), 0);
    };

    const renderDrivePane = () => {
      pane.innerHTML = '';
      const cid = getDriveClientId();
      if (!cid) {
        const cidIn = el('input', { class: 'field', 'data-remote': 'cid', placeholder: '1234567890-xxxx.apps.googleusercontent.com', 'aria-label': 'Google OAuth Client ID', autocomplete: 'off', spellcheck: 'false' });
        const saveBtn = el('button', { type: 'button', class: 'btn primary wide', 'data-remote': 'save-cid', text: 'Save Client ID & Connect Google Drive', onclick: async () => {
          const v = cidIn.value.trim();
          if (!v || !v.includes('.apps.googleusercontent.com')) { toast('Enter a valid Google OAuth Web Client ID (ending in .apps.googleusercontent.com).', true); return; }
          setDriveClientId(v);
          try { await connectGoogleDrive({ prompt: 'consent' }); renderDrivePane(); }
          catch (e) { toast(e.message, true); renderDrivePane(); }
        } });
        const help = el('details', { class: 'remote-help' },
          el('summary', { text: 'How to get a free Google OAuth Client ID (3 minutes, one-time)' }),
          el('ol', {},
            el('li', { text: 'Open Google Cloud Console → create or pick a project → enable the "Google Drive API".' }),
            el('li', { text: 'Go to Credentials → Create Credentials → OAuth client ID → Web application.' }),
            el('li', { text: `Add Authorized JavaScript origin: ${location.origin}` }),
            el('li', { text: 'Copy the Client ID and paste it above. It stays saved on this device.' })));
        pane.append(
          el('p', { class: 'hint', text: 'Browse your private Google Drive files and open Drive links directly — 100% client-side with zero server.' }),
          el('div', { class: 'col' }, el('label', { text: 'Google OAuth Client ID' }), cidIn),
          saveBtn, help);
        return;
      }

      if (!isDriveSignedIn()) {
        pane.append(
          el('p', { class: 'hint', text: 'Sign in with Google to browse your Drive files and unlock Google Drive links.' }),
          el('button', { type: 'button', class: 'btn primary big wide', 'data-remote': 'gdrive-signin', html: icon('open') + '<span>Sign in to Google Drive</span>', onclick: async () => {
            try { await connectGoogleDrive({ prompt: 'consent' }); renderDrivePane(); }
            catch (e) { toast(e.message, true); }
          } }),
          el('button', { type: 'button', class: 'btn small', text: 'Change Client ID', onclick: () => { setDriveClientId(''); renderDrivePane(); } }));
        return;
      }

      // Signed in: live Drive browser
      const searchIn = el('input', { class: 'field', type: 'search', placeholder: 'Search Google Drive files…', 'aria-label': 'Search Google Drive' });
      const list = el('div', { class: 'gdrive-list' });
      const selected = new Map();
      const addBtn = el('button', { type: 'button', class: 'btn primary big wide', disabled: true, text: 'Open selected' });
      const syncBtn = () => {
        const n = selected.size;
        addBtn.disabled = !n;
        addBtn.textContent = n ? `Open ${n} file${n > 1 ? 's' : ''} from Drive` : 'Select file(s) to open';
      };
      const load = async (q = '') => {
        list.innerHTML = '<p class="hint" style="padding:12px">Loading Google Drive files…</p>';
        try {
          const files = await listDriveFiles({ query: q, accept });
          list.innerHTML = '';
          if (!files.length) { list.append(el('p', { class: 'hint', style: 'padding:12px', text: 'No matching files found in Google Drive.' })); return; }
          for (const f of files) {
            const cb = el('input', { type: multiple ? 'checkbox' : 'radio', name: 'gdfile' });
            cb.checked = selected.has(f.id);
            const row = el('label', { class: 'gdrive-row' },
              cb,
              el('span', { class: 'gd-name', text: f.name }),
              el('span', { class: 'hint gd-meta', text: f.size ? fmtBytes(Number(f.size)) : (GDOC_EXPORT[f.mimeType] ? 'Google Doc' : '') }));
            cb.onchange = () => {
              if (!multiple) selected.clear();
              if (cb.checked) selected.set(f.id, f); else selected.delete(f.id);
              syncBtn();
            };
            list.append(row);
          }
        } catch (e) {
          list.innerHTML = '';
          list.append(el('p', { class: 'hint', style: 'padding:12px;color:#ff6b6b', text: e.message }));
        }
      };
      let st = 0;
      searchIn.oninput = () => { clearTimeout(st); st = setTimeout(() => load(searchIn.value), 300); };
      addBtn.onclick = async () => {
        if (!selected.size) return;
        const items = [...selected.values()];
        busy(`Downloading ${items.length} file${items.length > 1 ? 's' : ''} from Google Drive…`);
        try {
          const files = [];
          for (const it of items) files.push(await downloadDriveFile(it.id, it));
          closeSheet(true);
          await onFiles?.(files);
        } catch (e) { toast(e.message, true); }
        finally { busy(null); }
      };
      const foot = el('div', { class: 'row', style: 'justify-content:space-between;margin-top:4px' },
        el('button', { type: 'button', class: 'linkbtn', text: 'Sign out', onclick: () => { disconnectGoogleDrive(); renderDrivePane(); } }),
        el('button', { type: 'button', class: 'linkbtn', text: 'Change Client ID', onclick: () => { disconnectGoogleDrive(); setDriveClientId(''); renderDrivePane(); } }));
      pane.append(searchIn, list, addBtn, foot);
      load();
    };

    renderLinkPane();
  }, { kind: 'remote', onClose: (silent) => { if (!silent) onBack?.(); } }); // (put away without a file: back to where it was opened from)
}

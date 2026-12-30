// Batch: one job on many files, on the device, one file at a time (so a phone's memory holds only one): compress,
// watermark, header & footer, document control, password, page size, rotate, searchable text, PDF/A, PDF → Word,
// PDF → Excel, Word → PDF. Each job offers the same choices as the tool for one open document – the watermark,
// header & footer and document-control boxes are the very same controls (marks.js), so the two cannot drift apart. Damaged files are repaired on the way;
// a file that cannot be done is listed with the reason and the rest carry on. The results come back as one ZIP
// (or the file itself when there is only one).
import { el, readFile, makeZip, baseName, fmtBytes, isIOS, isTouch } from './lib.js?v=3.12.0';
import { S, addSource, newEntry } from './state.js?v=3.12.0';
import { openSheet, closeSheet, toast, deliverFile, modal } from './ui.js?v=3.12.0';
import { icon } from './icons.js?v=3.12.0';
import { startDoc } from './app.js?v=3.12.0';
import * as Remote from './remote.js?v=3.12.0';

export const JOBS = [
  ['compress', 'Compress', 'Make each PDF smaller, or fit each under a size for email.'],
  ['watermark', 'Watermark', 'The same text across the pages – size, angle, color, position as you choose.'],
  ['pagenum', 'Header & footer', 'Page numbers, Bates numbers, date or your own text.'],
  ['control', 'Document control', 'A status stamp with document no., revision and approver.'],
  ['protect', 'Password', 'A password to open, and/or no printing, copying or editing.'],
  ['pagesize', 'Page size', 'Every page to Letter, A4 or another size.'],
  ['rotate', 'Rotate', 'Turn the pages a quarter or half turn.'],
  ['ocr', 'Searchable text', 'Read the scanned pages so their text can be found and copied.'],
  ['pdfa', 'PDF/A', 'An archive copy (PDF/A-2b) of each PDF.'],
  ['word', 'PDF → Word', 'Each PDF as a Word file (.docx).'],
  ['excel', 'PDF → Excel', 'Each PDF as an Excel file (.xlsx).'],
  ['topdf', 'Word → PDF', 'Each Word file (.docx) as a PDF.'],
  ['xltopdf', 'Excel → PDF', 'Each spreadsheet (.xlsx, .csv) as a PDF.'],
];
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isDocx = (f) => /\.do[ct][xm]$/i.test(f.name);
const isSheet = (f) => /\.(xlsx|xlsm|xltx|xltm|csv)$/i.test(f.name);
let files = [], job = 'compress', running = false, stopAsked = false;
// the choices, kept while the app is open (like the single-file tools' last settings)
const opts = { preset: 'medium', fitMb: 0, password: '', prot: { open: '', owner: '', noPrint: false, noCopy: false, noEdit: false },
  wm: null, hf: null, ctrl: null, size: 'letter', sizeMode: 'fit', turn: 90, rotWhich: 'all' };
let Marks = null;

export function openBatch(preset) {
  if (preset) files = preset;
  openSheet('Batch – many files at once', (b) => {
    const list = el('ul', { class: 'batch-files', 'data-batch': 'files' });
    const listFiles = () => {
      list.replaceChildren(...(files.length ? files.map((f, i) => el('li', {}, el('span', { text: f.name }), el('span', { class: 'hint', text: fmtBytes(f.size) }),
        el('button', { type: 'button', class: 'linkbtn', 'aria-label': `Remove ${f.name}`, html: icon('close'), onclick: () => { files.splice(i, 1); listFiles(); } }))) : [el('li', { class: 'hint', text: 'No files yet.' })]));
      run.disabled = false; count.textContent = files.length ? `${files.length} file${files.length > 1 ? 's' : ''}` : '';
    };
    const pick = el('input', { type: 'file', multiple: true, hidden: true, accept: 'application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docm,.dotx,.xlsx,.xlsm,.xltx,.csv,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', 'data-batch': 'input' });
    pick.addEventListener('change', () => { files.push(...pick.files); pick.value = ''; listFiles(); });
    const count = el('span', { class: 'hint' });
    const jobs = el('div', { class: 'batch-jobs', role: 'radiogroup', 'aria-label': 'What to do' }, ...JOBS.map(([id, label, sub]) => el('label', { class: 'batch-job' },
      el('input', { type: 'radio', name: 'batchjob', value: id, checked: job === id, 'data-job': id, onchange: () => { job = id; optsBox(); } }), el('b', { text: label }), el('span', { class: 'hint', text: sub }))));
    const ob = el('div', { class: 'batch-opts' });
    const optsBox = () => {
      ob.replaceChildren();
      const seg = (key, list, onPick) => el('div', { class: 'seg wrap', role: 'group' }, ...list.map(([k, l]) => el('button', { type: 'button', 'data-opt': key, 'data-v': String(k), 'aria-pressed': String(opts[key] === k), text: l, onclick: (ev) => {
        opts[key] = k; for (const x of ev.currentTarget.parentNode.children) x.setAttribute('aria-pressed', String(x === ev.currentTarget)); onPick?.(k); } })));
      const lbl = (t) => el('div', { class: 'lbl', text: t }), hint = (t) => el('p', { class: 'hint', text: t });
      if (job === 'compress') {
        ob.append(lbl('Compress'), seg('preset', [['medium', 'Balanced'], ['strong', 'Strong'], ['scan', 'Scans'], ['fit', 'Fit for email']], () => optsBox()));
        if (opts.preset === 'fit') { if (!opts.fitMb) opts.fitMb = 10; ob.append(lbl('Each file under'), seg('fitMb', [[5, '5 MB'], [10, '10 MB'], [20, '20 MB']]), hint('Each file gets the lightest step that brings it under the size, so its pictures lose no more than they must.')); }
        else ob.append(hint(opts.preset === 'scan' ? 'Scans: a scanned page of print is taken apart into ink and paper: the smallest, with sharp letters. Other pictures as in Strong.' : opts.preset === 'strong' ? 'Strong: pictures to at most 1200 px at lower quality; large uncompressed pictures re-saved too.' : 'Balanced: large photos re-saved at most 1800 px.'));
        ob.append(hint('A file that does not get smaller is kept as it was.'));
      }
      // the same controls as Watermark / Header & footer / Document control for one document
      const marks = (kind, build, def) => {
        if (!Marks) { ob.append(hint('Loading…')); import('./marks.js?v=3.12.0').then(m => { Marks = m; if (job === kind0) optsBox(); }).catch(e => toast('Could not load the options: ' + e.message, true)); return; }
        opts[kind] ??= def();
        Marks[build](ob, opts[kind], () => { });
        ob.append(hint('The pages are counted in each file; leave “to” blank to go to the last page of every file.'));
      };
      const kind0 = job;
      if (job === 'watermark') marks('wm', 'wmControls', () => Marks.WM_DEF());
      if (job === 'pagenum') marks('hf', 'hfControls', () => Marks.HF_DEF());
      if (job === 'control') marks('ctrl', 'ctrlControls', () => Marks.CTRL_DEF());
      if (job === 'protect') {
        const P = opts.prot;
        const pw = (label, key, act) => { const i = el('input', { class: 'field', type: 'password', value: P[key], 'aria-label': label, 'data-batch': act, autocomplete: 'new-password' }); i.addEventListener('input', () => { P[key] = i.value; if (key === 'open') opts.password = i.value; }); return i; };
        const box = (label, key) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: P[key], 'data-perm': key, onchange: (e) => { P[key] = e.target.checked; own.hidden = !(P.noPrint || P.noCopy || P.noEdit); } }), el('span', { text: label }));
        const own = el('div', { class: 'col' }, el('label', { text: 'Owner password (lifts the restrictions; optional)' }), pw('Owner password', 'owner', 'owner'));
        own.hidden = !(P.noPrint || P.noCopy || P.noEdit);
        ob.append(lbl('Password to open (optional)'), pw('Password', 'open', 'password'), lbl('Restrictions'), box('Block printing', 'noPrint'), box('Block copying text', 'noCopy'), box('Block editing', 'noEdit'), own,
          hint('Set a password to open, restrictions, or both. With no owner password the restrictions cannot be lifted later – keep the originals.'));
      }
      if (job === 'pagesize') {
        import('./basics.js?v=3.12.0').then(Bm => { if (job !== 'pagesize') return;
          ob.append(lbl('New size'), seg('size', Bm.SIZES.map(([k, l]) => [k, l])), lbl('Content'), seg('sizeMode', [['fit', 'Scale to fit'], ['keep', 'Keep its size']]),
            hint('Content is centered and keeps its proportions; landscape pages stay landscape. “Keep its size” can cut off content on a smaller page.')); });
      }
      if (job === 'rotate') ob.append(lbl('Turn'), seg('turn', [[90, 'Right ↻'], [-90, 'Left ↺'], [180, 'Upside down']]), lbl('Pages'), seg('rotWhich', [['all', 'All pages'], ['odd', 'Odd pages'], ['even', 'Even pages'], ['land', 'Landscape pages']]));
      if (job === 'ocr') ob.append(hint('Pages that already have text are left as they are; only pictures and scans are read. On a phone this takes a while per page – keep the app open.'));
      if (job === 'pdfa') ob.append(hint('A file that cannot be made PDF/A (for example one with transparency the standard does not allow) is listed with the reason; the rest carry on.'));
    };
    const prog = el('ol', { class: 'batch-prog', 'data-batch': 'progress' });
    const run = el('button', { type: 'button', class: 'btn primary big', 'data-act': 'batch-run', html: icon('check') + '<span>Run</span>', onclick: () => runBatch(prog) });
    // Stop (2.47.1): the file being done is finished off at its next step, the rest are left; what was done comes back
    const stop = el('button', { type: 'button', class: 'btn', 'data-act': 'batch-stop', hidden: true, text: 'Stop', onclick: () => { stopAsked = true; stop.disabled = true; stop.textContent = 'Stopping…'; } });
    b.append(
      el('div', { class: 'row', style: 'flex-wrap:wrap;gap:6px' },
        el('button', { type: 'button', class: 'btn', 'data-act': 'batch-add', html: icon('insert') + '<span>Add files</span>', onclick: () => pick.click() }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'batch-link', html: icon('link') + '<span>Link or Drive</span>', onclick: () => { const had = [...files], back = (fs) => { files = [...had, ...fs]; openBatch(); }; Remote.openRemoteSheet({ title: 'Add to Batch from a link or Google Drive', accept: 'all', multiple: true, onFiles: back, onBack: () => back([]) }); } }),
        count, pick), list,
      el('div', { class: 'lbl', text: 'What to do with them' }), jobs, ob,
      el('div', { class: 'save-actions' }, run, stop), prog,
      el('p', { class: 'hint', text: 'Done here, one file at a time; nothing is uploaded. A damaged PDF is repaired on the way; a file that cannot be done is listed with the reason.' }));
    listFiles(); optsBox();
  }, { kind: 'batch', onClose: () => { if (!running) files = []; } });
}

// one file → [{ name, bytes, mime }] (throws with a reason)
async function doOne(f, step) {
  const bytes = await readFile(f), base = f.name.replace(/\.(pdf|do[ct][xm]|xlsx|xlsm|xltx|xltm|csv)$/i, '') || baseName(f.name);
  if (job === 'xltopdf') {
    if (/\.xls$/i.test(f.name)) throw new Error('an old Excel file (.xls) – save it as .xlsx first');
    if (!isSheet(f)) throw new Error('not a spreadsheet (.xlsx or .csv)');
    const X = await import('./xlpdf.js?v=3.12.0');
    let r;
    if (/\.csv$/i.test(f.name)) { const { readCsv, csvText } = await import('./xlsx.js?v=3.12.0'); r = await X.xlsxToPdf(null, { name: base, csv: readCsv(csvText(bytes), { raw: true }), onProgress: step }); }
    else r = await X.xlsxToPdf(bytes, { name: base, onProgress: step });
    return { name: base + '.pdf', bytes: r.bytes, mime: 'application/pdf', note: `${r.pages} page${r.pages > 1 ? 's' : ''}${r.warnings.length ? ' – ' + r.warnings.join(' ') : ''}` };
  }
  if (job === 'topdf') {
    if (!isDocx(f)) throw new Error('not a Word file (.docx)');
    const W = await import('./word.js?v=3.12.0'); const r = await W.docxToPdf(bytes, { onProgress: step });
    return { name: base + '.pdf', bytes: r.bytes, mime: 'application/pdf', note: `${r.pages} page${r.pages > 1 ? 's' : ''}${r.warnings.length ? ' – ' + r.warnings.join(' ') : ''}` };
  }
  if (!isPdf(f)) throw new Error('not a PDF');
  // the file, as a document of its own (the open document is closed for the batch)
  startDoc(f.name, true);
  let src, repaired = '';
  try { src = await addSource(bytes, f.name, null); }
  catch (e) {
    if (e?.name === 'PasswordException' || /password|destroy/i.test(e?.message || '')) throw new Error('it is password-protected');
    step('Repairing…');
    const { repairPdf } = await import('./repair.js?v=3.12.0');
    const r = await repairPdf(bytes).catch((x) => { throw new Error(/not a PDF/.test(x.message) ? 'not a PDF' : 'damaged beyond repair'); });
    src = await addSource(r.bytes, f.name, null); repaired = ' (repaired)';
  }
  await src.checked; if (src.encrypted === true) throw new Error('it is password-protected');
  for (let i = 0; i < src.count; i++) S.pages.push(newEntry(src.id, i));
  const { buildPdf, FIT_STEPS } = await import('./save.js?v=3.12.0');
  const pages = `${src.count} page${src.count > 1 ? 's' : ''}`, pdf = (b, note) => ({ name: base + '.pdf', bytes: b, mime: 'application/pdf', note: note + repaired });
  const mk = { watermark: 'wm', pagenum: 'hf', control: 'ctrl' }[job];
  if (mk) {
    const m = structuredClone(opts[mk]); if (mk === 'hf' && !m.date) m.date = Marks.dateStr();
    if ((m.from || 1) > src.count) return pdf(bytes, `only ${pages} – starts after its last page, left as it was`);
    S.marks = { [mk]: m };
  }
  if (job === 'pagesize') {
    const Bm = await import('./basics.js?v=3.12.0'), [, label, W, H] = Bm.SIZES.find(s => s[0] === opts.size);
    step('Changing page size…'); await Bm.applyPageSize(S.pages.slice(), W, H, opts.sizeMode);
    return pdf((await buildPdf({ progress: step })).bytes, `${pages} → ${label}`);
  }
  if (job === 'rotate') {
    let n = 0;
    for (const [i, e] of S.pages.entries()) {
      let hit = opts.rotWhich === 'all' || (opts.rotWhich === 'odd' && i % 2 === 0) || (opts.rotWhich === 'even' && i % 2 === 1);
      if (opts.rotWhich === 'land') { const vp = (await src.pdf.getPage(e.idx + 1)).getViewport({ scale: 1 }); hit = vp.width > vp.height; }
      if (hit) { e.rot = ((e.rot + opts.turn) % 360 + 360) % 360; n++; }
    }
    if (!n) return pdf(bytes, 'no pages matched – left as it was');
    return pdf((await buildPdf({ progress: step })).bytes, `${n} of ${pages} turned`);
  }
  if (job === 'ocr') {
    const O = await import('./ocr.js?v=3.12.0'), todo = await O.picturePages();
    if (!todo.length) return pdf(bytes, 'already has text – left as it was');
    let words = 0;
    for (const [k, e] of todo.entries()) { step(`Reading page ${k + 1} of ${todo.length}…`); const r = await O.readPage(e, () => { }); e.ocr = { words: r.words, conf: r.conf, n: r.words.length }; words += r.words.length; }
    return pdf((await buildPdf({ progress: step })).bytes, `${todo.length} page${todo.length > 1 ? 's' : ''} read, ${words} words`);
  }
  if (job === 'pdfa') {
    const A = await import('./pdfa.js?v=3.12.0'), built = await buildPdf({ progress: step, plainMarks: true });
    const font = (name) => fetch(new URL(`../fonts/${name}.ttf`, import.meta.url)).then(r => { if (!r.ok) throw new Error('font file missing (open the app online once so it can keep its fonts)'); return r.arrayBuffer(); });
    let res; try { res = await A.toPdfA(built.bytes, { info: { title: base }, fontBytes: font, onProgress: step }); }
    catch (e) { throw new Error(e?.message || 'could not be made PDF/A'); }
    return { name: base + '-PDFA.pdf', bytes: res.bytes, mime: 'application/pdf', note: 'PDF/A-2b' + repaired };
  }
  if (job === 'compress' && opts.preset === 'fit') {
    const lim = opts.fitMb * 1024 * 1024; let best = (await buildPdf({ progress: step })).bytes;
    if (best.length <= lim) return pdf(best, `${fmtBytes(best.length)} – already under ${opts.fitMb} MB`);
    for (const [i, st] of FIT_STEPS.entries()) {
      step(`Making it smaller (step ${i + 1} of ${FIT_STEPS.length})…`);
      const r = (await buildPdf({ compress: st.noOrig ? null : st, noScanOriginals: true, progress: () => { } })).bytes;
      if (r.length < best.length) best = r; if (r.length <= lim) break;
    }
    if (best.length > lim) throw new Error(`could only get it to ${fmtBytes(best.length)}, not under ${opts.fitMb} MB (it is mostly text or drawings, not pictures)`);
    return pdf(best, `${fmtBytes(bytes.length)} → ${fmtBytes(best.length)}`);
  }
  const built = await buildPdf({ compress: job === 'compress' ? opts.preset : null, flattenForms: job === 'word' || job === 'excel', progress: step });
  const out = built.bytes;
  if (job === 'compress') return out.length < bytes.length || repaired ? pdf(out, `${fmtBytes(bytes.length)} → ${fmtBytes(out.length)}`) : pdf(bytes, `no reduction – kept as it was (${fmtBytes(bytes.length)})`);
  if (mk) return pdf(out, pages);
  if (job === 'protect') { const Q = await import('./qpdf.js?v=3.12.0'); const r = await Q.protectPdf(out, opts.prot); return pdf(r.bytes, [opts.prot.open && 'password to open', opts.prot.noPrint && 'no printing', opts.prot.noCopy && 'no copying', opts.prot.noEdit && 'no editing'].filter(Boolean).join(', ')); }
  if (job === 'word') { const W = await import('./word.js?v=3.12.0'); const d = await W.pdfToDocx(out, { onProgress: step }); return { name: base + '.docx', bytes: new Uint8Array(await d.blob.arrayBuffer()), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', note: [d.warnings.join(' '), repaired.trim()].filter(Boolean).join(' ') }; }
  if (job === 'excel') { const X = await import('./toexcel.js?v=3.12.0'); const d = await X.pdfToXlsx(out, { onProgress: step }); return { name: base + '.xlsx', bytes: new Uint8Array(await d.blob.arrayBuffer()), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', note: `${d.sheets} sheet${d.sheets > 1 ? 's' : ''}${d.left.length > 1 ? ' – ' + d.left.slice(1).join(' ') : ''}${repaired}` }; }
  throw new Error('unknown job');
}
async function runBatch(prog) {
  if (running) return;
  if (!files.length) { toast('Add the files first (Add files).', true); return; }
  { const P = opts.prot; if (job === 'protect' && !P.open && !P.noPrint && !P.noCopy && !P.noEdit) { toast('Type a password or tick a restriction first.', true); return; } }
  const mk = { watermark: 'wm', pagenum: 'hf', control: 'ctrl' }[job];
  if (mk) { if (!Marks || !opts[mk]) { toast('The options are still loading – try again.', true); return; } const pr = Marks.marksProblem(mk, opts[mk]); if (pr) { toast(pr, true); return; } }
  if (S.pages.length && S.dirty) {
    const okClose = await modal('Close the open document?', 'Batch works on the files you picked; the document that is open now has changes that are not saved.', [{ label: 'Cancel', value: false }, { label: 'Discard and run', value: true, danger: true }]);
    if (!okClose) return;
  }
  running = true; stopAsked = false;
  const run = document.querySelector('[data-act="batch-run"]'); if (run) run.disabled = true;
  const stopB = document.querySelector('[data-act="batch-stop"]'); if (stopB) { stopB.hidden = false; stopB.disabled = false; stopB.textContent = 'Stop'; }
  let stopped = 0;
  const outs = [], fails = [], label = JOBS.find(j => j[0] === job)[1];
  prog.replaceChildren(...files.map(f => el('li', { 'data-file': f.name }, el('span', { text: f.name }), el('span', { class: 'hint batch-st', text: 'waiting' }))));
  const rowOf = (i) => prog.children[i]?.querySelector('.batch-st');
  const used = new Set();
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i], st = rowOf(i);
      if (stopAsked) { st.textContent = 'not done (stopped)'; st.className = 'hint batch-st'; stopped++; continue; }
      st.textContent = 'working…'; st.className = 'hint batch-st';
      try {
        const r = await doOne(f, (m) => { if (stopAsked) throw Object.assign(new Error('stopped'), { name: 'Stopped' }); st.textContent = m; });
        let name = r.name; for (let k = 2; used.has(name.toLowerCase()); k++) name = r.name.replace(/(\.\w+)$/, ` (${k})$1`); used.add(name.toLowerCase());
        outs.push({ ...r, name }); st.textContent = '✓ ' + (r.note || 'done'); st.className = 'batch-st ok';
      } catch (e) {
        if (e?.name === 'Stopped') { st.textContent = 'not done (stopped)'; st.className = 'hint batch-st'; stopped++; continue; }
        console.warn(e); fails.push(`${f.name}: ${e.message || e}`); st.textContent = '✗ ' + (e.message || e); st.className = 'batch-st bad';
      }
      finally { startDoc('', true); } // let the file go before the next one
    }
  } finally { running = false; if (run) run.disabled = false; if (stopB) stopB.hidden = true; }
  if (!outs.length) { toast(stopped ? 'Stopped – no file was finished.' : `Nothing could be done: ${fails.join('; ')}`, !stopped); return; }
  const summary = `${label}: ${outs.length} of ${files.length} file${files.length > 1 ? 's' : ''} done${stopped ? ` – stopped, ${stopped} left` : ''}${fails.length ? ` – not done: ${fails.join('; ')}` : ''}.`;
  let res;
  if (outs.length === 1) res = { bytes: outs[0].bytes, name: outs[0].name, mime: outs[0].mime };
  else { const zip = makeZip(outs.map(o => ({ name: o.name, bytes: o.bytes }))); res = { bytes: new Uint8Array(await zip.arrayBuffer()), name: `PDF Studio - ${job} - ${outs.length} files.zip`, mime: 'application/zip', many: { files: outs, what: 'files' } }; }
  // the result stays in the panel with its own button: some browsers block a download that no tap started
  document.querySelector('.batch-result')?.remove();
  const again = el('div', { class: 'row batch-result' }, el('button', { type: 'button', class: 'btn primary', 'data-act': 'batch-download', text: `Download ${res.name} (${fmtBytes(res.bytes.length)})`, onclick: () => deliverFile(res.bytes, res.name, res.mime, summary, res.many) }));
  prog.after(again);
  await deliverFile(res.bytes, res.name, res.mime, summary, res.many);
  toast(summary + (isIOS || isTouch ? '' : ' If the download did not start, use the Download button in the panel.'), !!fails.length);
}

// Batch: one job on many files, on the device, one file at a time (so a phone's memory holds only one): compress,
// watermark, page numbers, password, PDF → Word, PDF → Excel, Word → PDF. Damaged files are repaired on the way;
// a file that cannot be done is listed with the reason and the rest carry on. The results come back as one ZIP
// (or the file itself when there is only one).
import { el, readFile, makeZip, baseName, fmtBytes, isIOS, isTouch } from './lib.js?v=2.46.7';
import { S, addSource, newEntry } from './state.js?v=2.46.7';
import { openSheet, closeSheet, toast, deliverFile, modal } from './ui.js?v=2.46.7';
import { icon } from './icons.js?v=2.46.7';
import { startDoc } from './app.js?v=2.46.7';

export const JOBS = [
  ['compress', 'Compress', 'Make each PDF smaller (pictures re-saved).'],
  ['watermark', 'Watermark', 'The same text across every page of every file.'],
  ['pagenum', 'Page numbers', '“Page 1 of 9” at the foot of every page.'],
  ['protect', 'Password', 'Each PDF opens only with the password you type.'],
  ['word', 'PDF → Word', 'Each PDF as a Word file (.docx).'],
  ['excel', 'PDF → Excel', 'Each PDF as an Excel file (.xlsx).'],
  ['topdf', 'Word → PDF', 'Each Word file (.docx) as a PDF.'],
  ['xltopdf', 'Excel → PDF', 'Each spreadsheet (.xlsx, .csv) as a PDF.'],
];
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isDocx = (f) => /\.docx$/i.test(f.name);
const isSheet = (f) => /\.(xlsx|xlsm|csv)$/i.test(f.name);
let files = [], job = 'compress', opts = { preset: 'medium', text: 'CONFIDENTIAL', password: '' }, running = false;

export function openBatch(preset) {
  if (preset) files = preset;
  openSheet('Batch – many files at once', (b) => {
    const list = el('ul', { class: 'batch-files', 'data-batch': 'files' });
    const listFiles = () => {
      list.replaceChildren(...(files.length ? files.map((f, i) => el('li', {}, el('span', { text: f.name }), el('span', { class: 'hint', text: fmtBytes(f.size) }),
        el('button', { type: 'button', class: 'linkbtn', 'aria-label': `Remove ${f.name}`, html: icon('close'), onclick: () => { files.splice(i, 1); listFiles(); } }))) : [el('li', { class: 'hint', text: 'No files yet.' })]));
      run.disabled = false; count.textContent = files.length ? `${files.length} file${files.length > 1 ? 's' : ''}` : '';
    };
    const pick = el('input', { type: 'file', multiple: true, hidden: true, accept: 'application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.xlsx,.xlsm,.csv,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', 'data-batch': 'input' });
    pick.addEventListener('change', () => { files.push(...pick.files); pick.value = ''; listFiles(); });
    const count = el('span', { class: 'hint' });
    const jobs = el('div', { class: 'batch-jobs', role: 'radiogroup', 'aria-label': 'What to do' }, ...JOBS.map(([id, label, sub]) => el('label', { class: 'batch-job' },
      el('input', { type: 'radio', name: 'batchjob', value: id, checked: job === id, 'data-job': id, onchange: () => { job = id; optsBox(); } }), el('b', { text: label }), el('span', { class: 'hint', text: sub }))));
    const ob = el('div', { class: 'batch-opts' });
    const optsBox = () => {
      ob.replaceChildren();
      if (job === 'compress') ob.append(el('div', { class: 'seg', role: 'group' }, ...[['medium', 'Balanced'], ['strong', 'Strong']].map(([k, l]) => el('button', { type: 'button', 'data-preset': k, 'aria-pressed': String(opts.preset === k), text: l, onclick: () => { opts.preset = k; optsBox(); } }))));
      if (job === 'watermark') { const i = el('input', { class: 'field', value: opts.text, 'aria-label': 'Watermark text', 'data-batch': 'wmtext', maxlength: 60 }); i.addEventListener('input', () => { opts.text = i.value; }); ob.append(i); }
      if (job === 'protect') { const i = el('input', { class: 'field', type: 'password', value: opts.password, 'aria-label': 'Password', 'data-batch': 'password', autocomplete: 'new-password' }); i.addEventListener('input', () => { opts.password = i.value; }); ob.append(i, el('p', { class: 'hint', text: 'Keep this password safe: nothing can open the files without it.' })); }
    };
    const prog = el('ol', { class: 'batch-prog', 'data-batch': 'progress' });
    const run = el('button', { type: 'button', class: 'btn primary big', 'data-act': 'batch-run', html: icon('check') + '<span>Run</span>', onclick: () => runBatch(prog) });
    b.append(
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', 'data-act': 'batch-add', html: icon('insert') + '<span>Add files</span>', onclick: () => pick.click() }), count, pick), list,
      el('div', { class: 'lbl', text: 'What to do with them' }), jobs, ob,
      el('div', { class: 'save-actions' }, run), prog,
      el('p', { class: 'hint', text: 'Done here, one file at a time; nothing is uploaded. A damaged PDF is repaired on the way; a file that cannot be done is listed with the reason.' }));
    listFiles(); optsBox();
  }, { kind: 'batch', onClose: () => { if (!running) files = []; } });
}

// one file → [{ name, bytes, mime }] (throws with a reason)
async function doOne(f, step) {
  const bytes = await readFile(f), base = f.name.replace(/\.(pdf|docx|xlsx|xlsm|csv)$/i, '') || baseName(f.name);
  if (job === 'xltopdf') {
    if (/\.xls$/i.test(f.name)) throw new Error('an old Excel file (.xls) – save it as .xlsx first');
    if (!isSheet(f)) throw new Error('not a spreadsheet (.xlsx or .csv)');
    const X = await import('./xlpdf.js?v=2.46.7');
    let r;
    if (/\.csv$/i.test(f.name)) { const { readCsv } = await import('./xlsx.js?v=2.46.7'); r = await X.xlsxToPdf(null, { name: base, csv: readCsv(new TextDecoder().decode(bytes), { raw: true }), onProgress: step }); }
    else r = await X.xlsxToPdf(bytes, { name: base, onProgress: step });
    return { name: base + '.pdf', bytes: r.bytes, mime: 'application/pdf', note: `${r.pages} page${r.pages > 1 ? 's' : ''}${r.warnings.length ? ' – ' + r.warnings.join(' ') : ''}` };
  }
  if (job === 'topdf') {
    if (!isDocx(f)) throw new Error('not a Word file (.docx)');
    const W = await import('./word.js?v=2.46.7'); const r = await W.docxToPdf(bytes, { onProgress: step });
    return { name: base + '.pdf', bytes: r.bytes, mime: 'application/pdf', note: `${r.pages} page${r.pages > 1 ? 's' : ''}` };
  }
  if (!isPdf(f)) throw new Error('not a PDF');
  // the file, as a document of its own (the open document is closed for the batch)
  startDoc(f.name);
  let src, repaired = '';
  try { src = await addSource(bytes, f.name, null); }
  catch (e) {
    if (e?.name === 'PasswordException' || /password|destroy/i.test(e?.message || '')) throw new Error('it is password-protected');
    step('Repairing…');
    const { repairPdf } = await import('./repair.js?v=2.46.7');
    const r = await repairPdf(bytes).catch((x) => { throw new Error(/not a PDF/.test(x.message) ? 'not a PDF' : 'damaged beyond repair'); });
    src = await addSource(r.bytes, f.name, null); repaired = ' (repaired)';
  }
  await src.checked; if (src.encrypted === true) throw new Error('it is password-protected');
  for (let i = 0; i < src.count; i++) S.pages.push(newEntry(src.id, i));
  const Marks = await import('./marks.js?v=2.46.7'), { buildPdf } = await import('./save.js?v=2.46.7');
  if (job === 'watermark') S.marks = { wm: { ...Marks.WM_DEF(), text: opts.text || 'CONFIDENTIAL' } };
  if (job === 'pagenum') S.marks = { hf: Marks.HF_DEF() };
  const built = await buildPdf({ compress: job === 'compress' ? opts.preset : null, progress: step });
  const out = built.bytes;
  if (job === 'compress') return { name: base + '.pdf', bytes: out, mime: 'application/pdf', note: `${fmtBytes(bytes.length)} → ${fmtBytes(out.length)}${repaired}` };
  if (job === 'watermark' || job === 'pagenum') return { name: base + '.pdf', bytes: out, mime: 'application/pdf', note: `${src.count} page${src.count > 1 ? 's' : ''}${repaired}` };
  if (job === 'protect') { const Q = await import('./qpdf.js?v=2.46.7'); const r = await Q.protectPdf(out, { open: opts.password }); return { name: base + '.pdf', bytes: r.bytes, mime: 'application/pdf', note: 'protected' + repaired }; }
  if (job === 'word') { const W = await import('./word.js?v=2.46.7'); const d = await W.pdfToDocx(out, { onProgress: step }); return { name: base + '.docx', bytes: new Uint8Array(await d.blob.arrayBuffer()), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', note: repaired.trim() }; }
  if (job === 'excel') { const X = await import('./toexcel.js?v=2.46.7'); const d = await X.pdfToXlsx(out, { onProgress: step }); return { name: base + '.xlsx', bytes: new Uint8Array(await d.blob.arrayBuffer()), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', note: `${d.sheets} sheet${d.sheets > 1 ? 's' : ''}${repaired}` }; }
  throw new Error('unknown job');
}
async function runBatch(prog) {
  if (running) return;
  if (!files.length) { toast('Add the files first (Add files).', true); return; }
  if (job === 'protect' && !opts.password) { toast('Type the password first.', true); return; }
  if (job === 'watermark' && !opts.text.trim()) { toast('Type the watermark text first.', true); return; }
  if (S.pages.length && S.dirty) {
    const okClose = await modal('Close the open document?', 'Batch works on the files you picked; the document that is open now has changes that are not saved.', [{ label: 'Cancel', value: false }, { label: 'Discard and run', value: true, danger: true }]);
    if (!okClose) return;
  }
  running = true;
  const run = document.querySelector('[data-act="batch-run"]'); if (run) run.disabled = true;
  const outs = [], fails = [], label = JOBS.find(j => j[0] === job)[1];
  prog.replaceChildren(...files.map(f => el('li', { 'data-file': f.name }, el('span', { text: f.name }), el('span', { class: 'hint batch-st', text: 'waiting' }))));
  const rowOf = (i) => prog.children[i]?.querySelector('.batch-st');
  const used = new Set();
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i], st = rowOf(i);
      st.textContent = 'working…'; st.className = 'hint batch-st';
      try {
        const r = await doOne(f, (m) => { st.textContent = m; });
        let name = r.name; for (let k = 2; used.has(name.toLowerCase()); k++) name = r.name.replace(/(\.\w+)$/, ` (${k})$1`); used.add(name.toLowerCase());
        outs.push({ ...r, name }); st.textContent = '✓ ' + (r.note || 'done'); st.className = 'batch-st ok';
      } catch (e) { console.warn(e); fails.push(`${f.name}: ${e.message || e}`); st.textContent = '✗ ' + (e.message || e); st.className = 'batch-st bad'; }
      finally { startDoc(''); } // let the file go before the next one
    }
  } finally { running = false; if (run) run.disabled = false; }
  if (!outs.length) { toast(`Nothing could be done: ${fails.join('; ')}`, true); return; }
  const summary = `${label}: ${outs.length} of ${files.length} file${files.length > 1 ? 's' : ''} done${fails.length ? ` – not done: ${fails.join('; ')}` : ''}.`;
  let res;
  if (outs.length === 1) res = { bytes: outs[0].bytes, name: outs[0].name, mime: outs[0].mime };
  else { const zip = makeZip(outs.map(o => ({ name: o.name, bytes: o.bytes }))); res = { bytes: new Uint8Array(await zip.arrayBuffer()), name: `PDF Studio - ${job} - ${outs.length} files.zip`, mime: 'application/zip' }; }
  // the result stays in the panel with its own button: some browsers block a download that no tap started
  document.querySelector('.batch-result')?.remove();
  const again = el('div', { class: 'row batch-result' }, el('button', { type: 'button', class: 'btn primary', 'data-act': 'batch-download', text: `Download ${res.name} (${fmtBytes(res.bytes.length)})`, onclick: () => deliverFile(res.bytes, res.name, res.mime, summary) }));
  prog.after(again);
  await deliverFile(res.bytes, res.name, res.mime, summary);
  toast(summary + (isIOS || isTouch ? '' : ' If the download did not start, use the Download button in the panel.'), !!fails.length);
}
